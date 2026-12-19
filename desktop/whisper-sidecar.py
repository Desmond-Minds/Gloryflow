"""
GLORYFLOW AI — Dual-Stage Accent-Sensitive Offline Faster-Whisper Sidecar (ws://127.0.0.1:8765)
Streams 16kHz 16-bit mono PCM audio frames from AudioCapturePanel ("Offline Whisper (.exe Sidecar)").

Architecture:
1. Fast Draft Model (faster-whisper-base, ~145 MB): streams live interim words every ~220ms
   and immediately commits finalized drafts on brief pauses so Bible/song suggestions appear in milliseconds.
2. Accurate Accent-Sensitive Model (faster-whisper-large-v3-turbo / medium, ~1.6 GB, 99 languages):
   loads lazily in the background (so the app is ready immediately) and upgrades every completed phrase
   with high accuracy on Nigerian/African, UK, US, Caribbean, Indian, and international accents,
   using the church's live Pronunciation Dictionary as prompt context.
"""

import asyncio
import base64
from collections import deque
from concurrent.futures import ThreadPoolExecutor
import gc
import json
import os
import threading
import time
from typing import Deque, Optional, Set, Tuple
import uuid
import numpy as np
import websockets
from faster_whisper import WhisperModel

try:
    import ctranslate2
    HAS_CUDA = ctranslate2.get_cuda_device_count() > 0
except Exception:
    HAS_CUDA = False

USE_CUDA = os.environ.get("GLORYFLOW_USE_CUDA") == "1" or (
    os.environ.get("GLORYFLOW_USE_CUDA") != "0" and HAS_CUDA
)
DEVICE = "cuda" if USE_CUDA else "cpu"
COMPUTE_TYPE = "float16" if DEVICE == "cuda" else "int8"

import ctypes
import sys

TOTAL_CPUS = os.cpu_count() or 4
FAST_THREADS = max(1, min(2, TOTAL_CPUS // 2 or 1)) if DEVICE == "cpu" else max(1, min(3, TOTAL_CPUS // 2 or 1))
ACCURATE_THREADS = max(1, min(3, TOTAL_CPUS // 2 or 1)) if DEVICE == "cpu" else max(1, min(4, TOTAL_CPUS // 2 or 2))

# Keep the offline AI sidecar at below-normal OS priority on CPU so it never starves
# the Windows desktop UI, scrolling, button clicks, or local Express API routes.
try:
    if sys.platform == "win32":
        BELOW_NORMAL_PRIORITY_CLASS = 0x00004000
        handle = ctypes.windll.kernel32.GetCurrentProcess()
        ctypes.windll.kernel32.SetPriorityClass(handle, BELOW_NORMAL_PRIORITY_CLASS)
    elif hasattr(os, "nice"):
        os.nice(5)
except Exception:
    pass

SELECTED_MODEL_DIR = os.environ.get("GLORYFLOW_SELECTED_MODEL_DIR", "").strip()
ACCURATE_MODEL_PATH = os.environ.get("GLORYFLOW_WHISPER_MODEL_DIR", "large-v3-turbo")
FAST_MODEL_PATH = os.environ.get("GLORYFLOW_WHISPER_FAST_MODEL_DIR", "base")
VOSK_MODEL_PATH = os.environ.get("GLORYFLOW_VOSK_MODEL_DIR", "").strip()
PREFERRED_STT_ID = os.environ.get("GLORYFLOW_PREFERRED_OFFLINE_STT", "").strip().lower()
DEFAULT_LANG = os.environ.get("GLORYFLOW_WHISPER_LANG", "en").strip()

BASE_CHURCH_PROMPT = (
    "Open your Bibles to John chapter 3 verse 16, Romans 8:28, Psalms 23, Jeremiah 29:11, Isaiah 54:17, "
    "Philippians 4:6, Second Chronicles 7:14. The Lord is my shepherd I shall not want. "
    "No weapon formed against you shall prosper. Sacred Songs and Solos, SS&S number 120, "
    "Baptist Hymnal, Advent Hymnal, Amazing Grace, Blessed Assurance, How Great Thou Art, "
    "Way Maker, Hallelujah, Amen, stanza 2, refrain, next verse, go back, back to verse, "
    "previous verse, next chapter, key point, write this down, blackout, "
    "switch translation, read it in, KJV, King James Version, NKJV, NIV, New International Version, "
    "ESV, English Standard Version, NLT, New Living Translation, AMP, Amplified Bible, "
    "BSB, Berean Standard Bible, ASV, NASB, RSV, CSB, NET, The Message, YLT, BBE."
)


def _find_nested_ct2_dir(candidate: str) -> str:
    """Resolve a CTranslate2 Faster-Whisper folder even if user extracted into a nested subfolder."""
    if not candidate or not os.path.isdir(candidate):
        return candidate
    if os.path.isfile(os.path.join(candidate, "model.bin")):
        return candidate
    for root, dirs, files in os.walk(candidate):
        depth = root[len(candidate):].count(os.sep)
        if depth > 2:
            dirs[:] = []
            continue
        if "model.bin" in files:
            return root
    return candidate


def _find_nested_vosk_dir(candidate: str) -> str:
    """Resolve a Vosk model folder (containing am/final.mdl or conf/model.conf) up to 2 levels deep."""
    if not candidate or not os.path.isdir(candidate):
        return ""
    for root, dirs, files in os.walk(candidate):
        depth = root[len(candidate):].count(os.sep)
        if depth > 2:
            dirs[:] = []
            continue
        if (
            os.path.isfile(os.path.join(root, "am", "final.mdl"))
            or os.path.isfile(os.path.join(root, "conf", "model.conf"))
            or "final.mdl" in files
        ):
            return root
    return ""


# If the user explicitly selected a custom/uploaded model folder, auto-detect its engine type first!
PREFER_VOSK_ENGINE = PREFERRED_STT_ID == "vosk-lightweight-stt" or "vosk" in PREFERRED_STT_ID
selected_model_unsupported = False
if SELECTED_MODEL_DIR and os.path.isdir(SELECTED_MODEL_DIR):
    _sel_vosk = _find_nested_vosk_dir(SELECTED_MODEL_DIR)
    _sel_ct2 = _find_nested_ct2_dir(SELECTED_MODEL_DIR)
    if _sel_vosk:
        VOSK_MODEL_PATH = _sel_vosk
        PREFER_VOSK_ENGINE = True
    elif os.path.isfile(os.path.join(_sel_ct2, "model.bin")):
        FAST_MODEL_PATH = _sel_ct2
        ACCURATE_MODEL_PATH = _sel_ct2
        PREFER_VOSK_ENGINE = False
    else:
        selected_model_unsupported = True

FAST_MODEL_PATH = _find_nested_ct2_dir(FAST_MODEL_PATH)
ACCURATE_MODEL_PATH = _find_nested_ct2_dir(ACCURATE_MODEL_PATH)
RESOLVED_VOSK_DIR = _find_nested_vosk_dir(VOSK_MODEL_PATH) if VOSK_MODEL_PATH else ""

# Load fast streaming model synchronously first (~0.5-1s) so WebSocket is instantly responsive
fast_model: Optional[WhisperModel] = None
accurate_model: Optional[WhisperModel] = None
vosk_model = None
vosk_available = False
accurate_loading_in_bg = False
accurate_ready_label = os.path.basename(ACCURATE_MODEL_PATH) or ACCURATE_MODEL_PATH
same_model = os.path.abspath(FAST_MODEL_PATH) == os.path.abspath(ACCURATE_MODEL_PATH)

print(
    f"[GLORYFLOW Whisper] Starting sidecar on {DEVICE}/{COMPUTE_TYPE} "
    f"(fast={FAST_MODEL_PATH}, accurate={ACCURATE_MODEL_PATH}, vosk={RESOLVED_VOSK_DIR or 'none'}, "
    f"preferred={PREFERRED_STT_ID or 'auto'}, unsupported_selected={selected_model_unsupported}, lang={DEFAULT_LANG or 'auto'})"
)

if RESOLVED_VOSK_DIR and not selected_model_unsupported:
    try:
        import vosk as _vosk_mod  # type: ignore

        _vosk_mod.SetLogLevel(-1)
        vosk_model = _vosk_mod.Model(RESOLVED_VOSK_DIR)
        vosk_available = True
        print(f"[GLORYFLOW Whisper] Vosk offline speech model ready: {RESOLVED_VOSK_DIR}")
    except Exception as exc:
        print(f"[GLORYFLOW Whisper] Vosk model folder found but Vosk runtime unavailable ({exc}).")

# Only load Faster-Whisper when Vosk is not explicitly active and the selected folder is supported
_should_load_whisper = not (PREFER_VOSK_ENGINE and vosk_available) and not selected_model_unsupported
_fast_is_local_ct2 = _should_load_whisper and os.path.isdir(FAST_MODEL_PATH) and os.path.isfile(
    os.path.join(FAST_MODEL_PATH, "model.bin")
)
_accurate_is_local_ct2 = _should_load_whisper and os.path.isdir(ACCURATE_MODEL_PATH) and os.path.isfile(
    os.path.join(ACCURATE_MODEL_PATH, "model.bin")
)

if _should_load_whisper:
    try:
        fast_model = WhisperModel(
            FAST_MODEL_PATH,
            device=DEVICE,
            compute_type=COMPUTE_TYPE,
            cpu_threads=FAST_THREADS,
            num_workers=1,
            local_files_only=not _fast_is_local_ct2 and os.environ.get("GLORYFLOW_ALLOW_HF_DOWNLOAD") != "1",
        )
        print(f"[GLORYFLOW Whisper] Fast streaming model ready: {FAST_MODEL_PATH}")
    except Exception as exc:
        print(f"[GLORYFLOW Whisper] Fast model unavailable ({exc}); will try accurate/Vosk model if present.")

    if same_model and fast_model is not None:
        accurate_model = fast_model
    elif (
        (DEVICE == "cuda" or os.environ.get("GLORYFLOW_ENABLE_DUAL_STAGE") == "1" or fast_model is None)
        and (_accurate_is_local_ct2 or os.environ.get("GLORYFLOW_ALLOW_HF_DOWNLOAD") == "1")
    ):
        accurate_loading_in_bg = True

        def _load_accurate_bg():
            global accurate_model, fast_model, accurate_loading_in_bg
            try:
                loaded = WhisperModel(
                    ACCURATE_MODEL_PATH,
                    device=DEVICE,
                    compute_type=COMPUTE_TYPE,
                    cpu_threads=ACCURATE_THREADS,
                    num_workers=1,
                    local_files_only=not _accurate_is_local_ct2 and os.environ.get("GLORYFLOW_ALLOW_HF_DOWNLOAD") != "1",
                )
                accurate_model = loaded
                if fast_model is None:
                    fast_model = loaded
                print(f"[GLORYFLOW Whisper] Accent-sensitive model ready: {ACCURATE_MODEL_PATH}")
            except Exception as exc:
                print(f"[GLORYFLOW Whisper] Could not load accurate model ({exc}); staying on fast model.")
            finally:
                accurate_loading_in_bg = False

        threading.Thread(target=_load_accurate_bg, daemon=True).start()

fast_executor = ThreadPoolExecutor(max_workers=1)
accurate_executor = ThreadPoolExecutor(max_workers=1)

SAMPLE_RATE = 16000
BYTES_PER_SEC = SAMPLE_RATE * 2
SPEECH_RMS_THRESHOLD = 0.011
SILENCE_COMMIT_SEC = 0.36
SHADOW_SILENCE_COMMIT_SEC = 0.58
MIN_INTERIM_SEC = 0.42
INTERIM_INTERVAL_SEC = 0.22 if DEVICE == "cuda" else 0.45
MAX_UTTERANCE_SEC = 4.2
MAX_BUFFER_BYTES = int(BYTES_PER_SEC * (MAX_UTTERANCE_SEC + 1.0))
RING_BUFFER_MAX_SEC = 30.0
RING_BUFFER_MAX_BYTES = int(BYTES_PER_SEC * RING_BUFFER_MAX_SEC)
TAIL_OVERLAP_BYTES = int(BYTES_PER_SEC * 0.24)
FAST_TIMEOUT_SEC = 12.0
ACCURATE_TIMEOUT_SEC = 25.0


def transcribe_sync(
    target_model: WhisperModel,
    audio_np: np.ndarray,
    prompt: str,
    lang: str,
    is_accurate: bool = False,
) -> Tuple[str, float]:
    if audio_np.size < int(SAMPLE_RATE * 0.24):
        return "", 0.0
    language_arg = None if (not lang or lang.lower() == "auto") else lang
    segments, _ = target_model.transcribe(
        audio_np,
        language=language_arg,
        task="transcribe",
        beam_size=2 if (is_accurate and DEVICE == "cuda") else 1,
        best_of=1,
        temperature=0.0,
        vad_filter=False,
        without_timestamps=True,
        condition_on_previous_text=False,
        no_speech_threshold=0.62,
        repetition_penalty=1.08,
        initial_prompt=prompt,
    )
    texts = []
    logprobs = []
    for seg in segments:
        if seg.text and seg.text.strip():
            texts.append(seg.text.strip())
            lp = getattr(seg, "avg_logprob", None)
            if isinstance(lp, (int, float)):
                logprobs.append(float(lp))
    text = " ".join(texts).strip()
    # Filter common single-token Whisper silence hallucinations
    if text.lower() in {"thank you.", "thanks for watching.", "you", "bye.", "thank you for watching."}:
        return "", 0.0
    if logprobs:
        avg_lp = sum(logprobs) / len(logprobs)
        conf = max(0.35, min(0.99, float(np.exp(avg_lp))))
    else:
        conf = 0.86 if is_accurate else 0.78
    return text, round(conf, 2)


def transcribe_vosk_sync(pcm_bytes: bytes) -> Tuple[str, float]:
    if vosk_model is None or len(pcm_bytes) < int(BYTES_PER_SEC * 0.24):
        return "", 0.0
    try:
        import vosk as _vosk_mod  # type: ignore

        rec = _vosk_mod.KaldiRecognizer(vosk_model, SAMPLE_RATE)
        rec.AcceptWaveform(pcm_bytes)
        final_json = json.loads(rec.FinalResult() or "{}")
        text = str(final_json.get("text") or "").strip()
        return text, 0.82 if text else 0.0
    except Exception:
        return "", 0.0


async def handle_audio_stream(websocket):
    models_loaded = bool(fast_model is not None or accurate_model is not None or vosk_available)
    active_model_label = (
        f"vosk:{os.path.basename(RESOLVED_VOSK_DIR)}"
        if (PREFER_VOSK_ENGINE or (fast_model is None and accurate_model is None))
        and vosk_available
        else f"dual:{os.path.basename(FAST_MODEL_PATH)}+{accurate_ready_label}"
    )
    await websocket.send(
        json.dumps(
            {
                "type": "connected",
                "model": active_model_label,
                "device": DEVICE,
                "ringBufferMaxSec": RING_BUFFER_MAX_SEC,
                "accurateReady": accurate_model is not None,
                "voskReady": vosk_available,
                "modelsLoaded": models_loaded,
                "loadingInBackground": accurate_loading_in_bg,
            }
        )
    )
    if not models_loaded and not accurate_loading_in_bg:
        err_msg = (
            "The uploaded model folder is saved, but the desktop sidecar natively executes Faster-Whisper (CTranslate2 with model.bin) and Vosk folders/ZIPs — listening immediately with built-in OS Speech."
            if selected_model_unsupported
            else "No offline Whisper or Vosk model files are installed yet — activating built-in OS Speech."
        )
        await websocket.send(
            json.dumps(
                {
                    "type": "error",
                    "code": "NO_LOCAL_WHISPER_MODEL",
                    "message": err_msg,
                }
            )
        )

    pcm_buffer = bytearray()
    ring_buffer: Deque[Tuple[int, int, bytes]] = deque()
    ring_buffer_bytes = 0
    session_audio_ms = 0
    utterance_start_ms = 0
    state_lock = asyncio.Lock()
    speech_active = False
    last_speech_at = 0.0
    closed = False
    session_prompt = BASE_CHURCH_PROMPT
    session_lang = DEFAULT_LANG
    verification_enabled = True
    pending_refinements = 0
    refinement_tasks: Set[asyncio.Task] = set()
    last_fast_ms = 0.0
    max_pending_refinements = 2 if DEVICE == "cuda" else 1

    shadow_mode = False

    async def reader_loop():
        nonlocal speech_active, last_speech_at, closed, session_prompt, session_lang
        nonlocal verification_enabled, ring_buffer_bytes, session_audio_ms, utterance_start_ms, shadow_mode
        try:
            async for raw in websocket:
                try:
                    payload = json.loads(raw)
                except Exception:
                    continue
                if not isinstance(payload, dict):
                    continue
                msg_type = payload.get("type")
                if msg_type == "ping":
                    try:
                        await websocket.send(
                            json.dumps(
                                {
                                    "type": "pong",
                                    "ts": int(time.time() * 1000),
                                    "audioMs": session_audio_ms,
                                    "ringBufferSec": round(ring_buffer_bytes / float(BYTES_PER_SEC), 1),
                                    "accurateReady": accurate_model is not None,
                                    "lastFastMs": round(last_fast_ms, 1),
                                }
                            )
                        )
                    except Exception:
                        break
                    continue
                if msg_type == "config":
                    terms = payload.get("dictionary")
                    if isinstance(terms, list) and terms:
                        joined = ", ".join(str(t).strip() for t in terms[:60] if str(t).strip())
                        session_prompt = f"{BASE_CHURCH_PROMPT} Vocabulary: {joined}."
                    lang_override = payload.get("language")
                    if isinstance(lang_override, str) and lang_override.strip():
                        session_lang = lang_override.strip()
                    if isinstance(payload.get("backgroundVerification"), bool):
                        verification_enabled = payload["backgroundVerification"]
                    if isinstance(payload.get("shadowMode"), bool):
                        shadow_mode = payload["shadowMode"]
                    continue
                if msg_type == "replay_from":
                    # Retrieve buffered audio starting at audioMs (minus 1.5s overlap) for crash/failover recovery
                    req_ms = payload.get("audioMs")
                    if isinstance(req_ms, (int, float)):
                        target_start = max(0, int(req_ms) - 1500)
                        replay_bytes = bytearray()
                        replay_start_ms = None
                        async with state_lock:
                            for c_start, c_end, c_data in ring_buffer:
                                if c_end >= target_start:
                                    if replay_start_ms is None:
                                        replay_start_ms = c_start
                                    replay_bytes.extend(c_data)
                        if replay_bytes and (
                            (PREFER_VOSK_ENGINE and vosk_available)
                            or accurate_model
                            or fast_model
                            or vosk_available
                        ):
                            loop = asyncio.get_running_loop()
                            try:
                                if vosk_available and (PREFER_VOSK_ENGINE or (accurate_model is None and fast_model is None)):
                                    r_text, r_conf = await asyncio.wait_for(
                                        loop.run_in_executor(fast_executor, transcribe_vosk_sync, bytes(replay_bytes)),
                                        timeout=FAST_TIMEOUT_SEC,
                                    )
                                    r_engine = f"vosk:{os.path.basename(RESOLVED_VOSK_DIR)}"
                                else:
                                    target_m = accurate_model or fast_model
                                    replay_np = np.frombuffer(bytes(replay_bytes), dtype=np.int16).astype(np.float32) / 32768.0
                                    r_text, r_conf = await asyncio.wait_for(
                                        loop.run_in_executor(
                                            accurate_executor if accurate_model else fast_executor,
                                            transcribe_sync,
                                            target_m,
                                            replay_np,
                                            session_prompt,
                                            session_lang,
                                            accurate_model is not None,
                                        ),
                                        timeout=ACCURATE_TIMEOUT_SEC,
                                    )
                                    r_engine = accurate_ready_label if accurate_model else os.path.basename(FAST_MODEL_PATH)
                                if r_text and not closed:
                                    await websocket.send(
                                        json.dumps(
                                            {
                                                "type": "final",
                                                "text": r_text,
                                                "confidence": r_conf,
                                                "startMs": replay_start_ms or target_start,
                                                "endMs": session_audio_ms,
                                                "engineId": r_engine,
                                                "replayed": True,
                                                "refinementId": f"replay-{uuid.uuid4().hex[:8]}",
                                            }
                                        )
                                    )
                            except Exception:
                                pass
                    continue
                audio_b64 = payload.get("audio")
                if not isinstance(audio_b64, str) or not audio_b64:
                    continue
                try:
                    pcm_bytes = base64.b64decode(audio_b64, validate=False)
                except Exception:
                    continue
                if len(pcm_bytes) < 2 or len(pcm_bytes) % 2 != 0:
                    pcm_bytes = pcm_bytes[: len(pcm_bytes) - (len(pcm_bytes) % 2)]
                    if not pcm_bytes:
                        continue
                samples = np.frombuffer(pcm_bytes, dtype=np.int16).astype(np.float32) / 32768.0
                rms = float(np.sqrt(np.mean(samples * samples))) if samples.size else 0.0
                chunk_ms = int(round((len(pcm_bytes) / float(BYTES_PER_SEC)) * 1000.0))
                now = time.monotonic()

                async with state_lock:
                    c_start = session_audio_ms
                    c_end = session_audio_ms + chunk_ms
                    session_audio_ms = c_end
                    ring_buffer.append((c_start, c_end, pcm_bytes))
                    ring_buffer_bytes += len(pcm_bytes)
                    while ring_buffer and ring_buffer_bytes > RING_BUFFER_MAX_BYTES:
                        _, _, old = ring_buffer.popleft()
                        ring_buffer_bytes -= len(old)

                    if rms >= SPEECH_RMS_THRESHOLD:
                        if not speech_active:
                            utterance_start_ms = c_start
                        speech_active = True
                        last_speech_at = now
                        pcm_buffer.extend(pcm_bytes)
                    elif speech_active:
                        pcm_buffer.extend(pcm_bytes)
                    else:
                        pcm_buffer.extend(pcm_bytes)
                        max_preroll = int(BYTES_PER_SEC * 0.22)
                        if len(pcm_buffer) > max_preroll:
                            del pcm_buffer[:-max_preroll]
                    # Hard cap prevents unbounded backlog growth during temporary CPU spikes
                    if len(pcm_buffer) > MAX_BUFFER_BYTES:
                        del pcm_buffer[:-MAX_BUFFER_BYTES]
        except websockets.ConnectionClosed:
            pass
        except Exception as exc:
            print(f"[GLORYFLOW Whisper] Reader error: {exc}", flush=True)
        finally:
            closed = True

    async def run_refinement(
        loop: asyncio.AbstractEventLoop,
        audio_np: np.ndarray,
        refinement_id: str,
        draft_text: str,
        prompt_snap: str,
        lang_snap: str,
    ):
        nonlocal pending_refinements
        target = accurate_model
        if target is None or target is fast_model or closed or not verification_enabled or shadow_mode:
            return
        if pending_refinements >= max_pending_refinements:
            # Drop stale refinement when CPU is saturated so live latency stays sub-second
            return
        if DEVICE == "cpu" and last_fast_ms > 900.0:
            # CPU is busy keeping up with fast draft pass; skip refinement for this chunk
            return
        pending_refinements += 1
        try:
            refined, r_conf = await asyncio.wait_for(
                loop.run_in_executor(
                    accurate_executor,
                    transcribe_sync,
                    target,
                    audio_np,
                    prompt_snap,
                    lang_snap,
                    True,
                ),
                timeout=ACCURATE_TIMEOUT_SEC,
            )
            if (
                refined
                and refined.strip()
                and refined.strip().lower() != draft_text.strip().lower()
                and not closed
            ):
                await websocket.send(
                    json.dumps(
                        {
                            "type": "refine",
                            "text": refined.strip(),
                            "refinementId": refinement_id,
                            "model": accurate_ready_label,
                            "engineId": f"faster-whisper-{accurate_ready_label}",
                            "confidence": r_conf,
                        }
                    )
                )
        except asyncio.TimeoutError:
            print("[GLORYFLOW Whisper] Accurate refinement timed out; skipping chunk.", flush=True)
        except (websockets.ConnectionClosed, asyncio.CancelledError):
            pass
        except Exception:
            pass
        finally:
            pending_refinements = max(0, pending_refinements - 1)

    async def inference_loop():
        nonlocal pcm_buffer, speech_active, last_fast_ms
        loop = asyncio.get_running_loop()
        last_interim_sent = ""
        last_infer_at = 0.0
        last_gc_at = time.monotonic()
        utterance_count = 0
        consecutive_timeouts = 0

        while not closed:
            await asyncio.sleep(0.05)
            use_vosk_primary = (
                vosk_available
                and (PREFER_VOSK_ENGINE or (fast_model is None and accurate_model is None))
            )
            active_fast = fast_model or accurate_model
            if active_fast is None and not use_vosk_primary:
                continue

            now = time.monotonic()
            if utterance_count >= 500 or (now - last_gc_at) > 600.0:
                gc.collect()
                utterance_count = 0
                last_gc_at = now

            async with state_lock:
                buf_len = len(pcm_buffer)
                active = speech_active
                silent_for = now - last_speech_at if last_speech_at > 0 else 0.0

                is_shadow = shadow_mode
                effective_silence_sec = SHADOW_SILENCE_COMMIT_SEC if is_shadow else SILENCE_COMMIT_SEC
                should_commit = active and (
                    silent_for >= effective_silence_sec or buf_len >= int(BYTES_PER_SEC * MAX_UTTERANCE_SEC)
                )
                # In shadow standby mode (while online primary is healthy), skip repeated interim
                # inferences to save ~85% CPU while still keeping full audio buffered and committing
                # completed phrases silently for instant zero-gap failover.
                should_interim = (
                    not is_shadow
                    and active
                    and not should_commit
                    and buf_len >= int(BYTES_PER_SEC * MIN_INTERIM_SEC)
                    and (now - last_infer_at) >= INTERIM_INTERVAL_SEC
                )

                snapshot: Optional[bytes] = None
                snap_start_ms = utterance_start_ms
                snap_end_ms = session_audio_ms
                if should_commit:
                    snapshot = bytes(pcm_buffer)
                    if buf_len >= int(BYTES_PER_SEC * MAX_UTTERANCE_SEC):
                        pcm_buffer = pcm_buffer[-TAIL_OVERLAP_BYTES:]
                        utterance_start_ms = max(0, session_audio_ms - 240)
                    else:
                        pcm_buffer.clear()
                    speech_active = False
                elif should_interim:
                    snapshot = bytes(pcm_buffer)

            if snapshot is None:
                continue

            last_infer_at = time.monotonic()
            audio_np = np.frombuffer(snapshot, dtype=np.int16).astype(np.float32) / 32768.0
            prompt_snap = session_prompt
            lang_snap = session_lang

            t0 = time.monotonic()
            try:
                if use_vosk_primary:
                    use_direct_accurate = False
                    text, seg_conf = await asyncio.wait_for(
                        loop.run_in_executor(fast_executor, transcribe_vosk_sync, snapshot),
                        timeout=FAST_TIMEOUT_SEC,
                    )
                else:
                    # On CUDA GPU, accurate large-v3-turbo finalizes in ~120ms directly;
                    # on CPU, commit immediately via fast model and refine asynchronously with accurate model.
                    use_direct_accurate = (
                        should_commit and DEVICE == "cuda" and accurate_model is not None
                    )
                    model_for_pass = accurate_model if use_direct_accurate else active_fast
                    exec_for_pass = accurate_executor if use_direct_accurate else fast_executor
                    timeout_s = ACCURATE_TIMEOUT_SEC if use_direct_accurate else FAST_TIMEOUT_SEC
                    text, seg_conf = await asyncio.wait_for(
                        loop.run_in_executor(
                            exec_for_pass,
                            transcribe_sync,
                            model_for_pass,
                            audio_np,
                            prompt_snap,
                            lang_snap,
                            use_direct_accurate,
                        ),
                        timeout=timeout_s,
                    )
                elapsed_ms = (time.monotonic() - t0) * 1000.0
                if not use_direct_accurate:
                    last_fast_ms = elapsed_ms
                consecutive_timeouts = 0
            except asyncio.TimeoutError:
                consecutive_timeouts += 1
                print(
                    f"[GLORYFLOW Whisper] Inference timed out ({consecutive_timeouts}x); flushing buffer.",
                    flush=True,
                )
                async with state_lock:
                    pcm_buffer.clear()
                    speech_active = False
                last_interim_sent = ""
                try:
                    await websocket.send(json.dumps({"type": "heartbeat", "status": "recovered"}))
                except Exception:
                    break
                if consecutive_timeouts >= 3:
                    # Exit cleanly so Electron's auto-restart respawns a fresh worker
                    print("[GLORYFLOW Whisper] Repeated timeouts; restarting sidecar process.", flush=True)
                    os._exit(1)
                continue
            except Exception as exc:
                try:
                    await websocket.send(json.dumps({"type": "error", "message": str(exc)}))
                except Exception:
                    break
                continue

            if not text:
                if should_commit:
                    last_interim_sent = ""
                continue

            try:
                if should_commit:
                    utterance_count += 1
                    last_interim_sent = ""
                    ref_id = f"ref-{uuid.uuid4().hex[:10]}"
                    final_engine_id = (
                        f"vosk:{os.path.basename(RESOLVED_VOSK_DIR)}"
                        if use_vosk_primary
                        else accurate_ready_label
                        if use_direct_accurate
                        else os.path.basename(FAST_MODEL_PATH)
                    )
                    await websocket.send(
                        json.dumps(
                            {
                                "type": "final",
                                "text": text,
                                "refinementId": ref_id,
                                "startMs": snap_start_ms,
                                "endMs": snap_end_ms,
                                "confidence": seg_conf,
                                "latencyMs": round(elapsed_ms, 1),
                                "engineId": final_engine_id,
                            }
                        )
                    )
                    if (
                        not use_vosk_primary
                        and verification_enabled
                        and not use_direct_accurate
                        and accurate_model is not None
                        and accurate_model is not active_fast
                    ):
                        task = asyncio.create_task(
                            run_refinement(loop, audio_np, ref_id, text, prompt_snap, lang_snap)
                        )
                        refinement_tasks.add(task)
                        task.add_done_callback(refinement_tasks.discard)
                elif text != last_interim_sent:
                    last_interim_sent = text
                    await websocket.send(
                        json.dumps({"type": "interim", "text": text, "confidence": seg_conf})
                    )
            except websockets.ConnectionClosed:
                break

    try:
        await asyncio.gather(reader_loop(), inference_loop())
    finally:
        closed = True
        for t in list(refinement_tasks):
            t.cancel()
        refinement_tasks.clear()


async def main():
    async with websockets.serve(
        handle_audio_stream,
        "127.0.0.1",
        8765,
        ping_interval=15,
        ping_timeout=45,
        close_timeout=5,
        max_size=4 * 1024 * 1024,
    ):
        print(
            "[GLORYFLOW Whisper] Dual-stage streaming server listening on ws://127.0.0.1:8765",
            flush=True,
        )
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
