"""
GLORYFLOW AI — Ultra-Low-Latency Offline Faster-Whisper Sidecar (ws://127.0.0.1:8765)
Streams 16kHz 16-bit mono PCM audio frames from AudioCapturePanel ("Offline Whisper (.exe Sidecar)").
Uses non-blocking ring-buffered audio + RMS energy VAD + background thread inference
to stream live interim words every ~250ms and trigger Bible/song suggestions in milliseconds.
"""

import asyncio
from concurrent.futures import ThreadPoolExecutor
import base64
import json
import os
import time
import numpy as np
import websockets
from faster_whisper import WhisperModel

MODEL_PATH = os.environ.get("GLORYFLOW_WHISPER_MODEL_DIR", "base.en")
DEVICE = "cuda" if os.environ.get("GLORYFLOW_USE_CUDA") == "1" else "cpu"
COMPUTE_TYPE = "float16" if DEVICE == "cuda" else "int8"
CPU_THREADS = max(2, min(8, os.cpu_count() or 4))

print(
    f"[GLORYFLOW Whisper] Loading fast offline model from: {MODEL_PATH} "
    f"({DEVICE}/{COMPUTE_TYPE}, threads={CPU_THREADS})"
)
model = WhisperModel(
    MODEL_PATH,
    device=DEVICE,
    compute_type=COMPUTE_TYPE,
    cpu_threads=CPU_THREADS,
    num_workers=1,
)

CHURCH_PROMPT = (
    "Open your Bibles to John chapter 3 verse 16, Romans 8:28, Psalms 23, Jeremiah 29:11, Isaiah 54:17. "
    "The Lord is my shepherd I shall not want. No weapon formed against you shall prosper. "
    "Sacred Songs and Solos, SS&S number 120, Baptist Hymnal, Advent Hymnal, Amazing Grace, "
    "Blessed Assurance, How Great Thou Art, Way Maker, stanza 2, refrain, next verse, blackout."
)

# Dedicated single-thread executor so model inference never blocks WebSocket audio ingestion
executor = ThreadPoolExecutor(max_workers=1)

SAMPLE_RATE = 16000
BYTES_PER_SEC = SAMPLE_RATE * 2
SPEECH_RMS_THRESHOLD = 0.012
SILENCE_COMMIT_SEC = 0.34
MIN_INTERIM_SEC = 0.45
INTERIM_INTERVAL_SEC = 0.24
MAX_UTTERANCE_SEC = 4.2
TAIL_OVERLAP_BYTES = int(BYTES_PER_SEC * 0.22)


def transcribe_pcm_sync(audio_np: np.ndarray) -> str:
    if audio_np.size < int(SAMPLE_RATE * 0.25):
        return ""
    segments, _ = model.transcribe(
        audio_np,
        beam_size=1,
        best_of=1,
        temperature=0.0,
        vad_filter=False,
        without_timestamps=True,
        condition_on_previous_text=False,
        no_speech_threshold=0.6,
        initial_prompt=CHURCH_PROMPT,
    )
    return " ".join(seg.text.strip() for seg in segments if seg.text).strip()


async def handle_audio_stream(websocket):
    await websocket.send(json.dumps({"type": "connected", "model": MODEL_PATH}))

    pcm_buffer = bytearray()
    state_lock = asyncio.Lock()
    speech_active = False
    last_speech_at = 0.0
    closed = False

    async def reader_loop():
        nonlocal speech_active, last_speech_at, closed
        try:
            async for raw in websocket:
                try:
                    payload = json.loads(raw)
                except Exception:
                    continue
                if "audio" not in payload:
                    continue
                pcm_bytes = base64.b64decode(payload["audio"])
                samples = np.frombuffer(pcm_bytes, dtype=np.int16).astype(np.float32) / 32768.0
                rms = float(np.sqrt(np.mean(samples * samples))) if samples.size else 0.0
                now = time.monotonic()

                async with state_lock:
                    if rms >= SPEECH_RMS_THRESHOLD:
                        speech_active = True
                        last_speech_at = now
                        pcm_buffer.extend(pcm_bytes)
                    elif speech_active:
                        # Keep trailing silence for natural phrase boundary until SILENCE_COMMIT_SEC
                        pcm_buffer.extend(pcm_bytes)
                    else:
                        # Keep tiny rolling pre-roll (0.2s) so opening consonants are never clipped
                        pcm_buffer.extend(pcm_bytes)
                        max_preroll = int(BYTES_PER_SEC * 0.2)
                        if len(pcm_buffer) > max_preroll:
                            del pcm_buffer[:-max_preroll]
        except websockets.ConnectionClosed:
            pass
        finally:
            closed = True

    async def inference_loop():
        nonlocal pcm_buffer, speech_active
        loop = asyncio.get_running_loop()
        last_interim_sent = ""
        last_infer_at = 0.0

        while not closed:
            await asyncio.sleep(0.06)
            now = time.monotonic()

            async with state_lock:
                buf_len = len(pcm_buffer)
                active = speech_active
                silent_for = now - last_speech_at if last_speech_at > 0 else 0.0

                should_commit = active and (
                    silent_for >= SILENCE_COMMIT_SEC or buf_len >= int(BYTES_PER_SEC * MAX_UTTERANCE_SEC)
                )
                should_interim = (
                    active
                    and not should_commit
                    and buf_len >= int(BYTES_PER_SEC * MIN_INTERIM_SEC)
                    and (now - last_infer_at) >= INTERIM_INTERVAL_SEC
                )

                snapshot: bytes | None = None
                if should_commit:
                    snapshot = bytes(pcm_buffer)
                    # Keep brief overlap only on max-length split; clear cleanly on pause commit
                    if buf_len >= int(BYTES_PER_SEC * MAX_UTTERANCE_SEC):
                        pcm_buffer = pcm_buffer[-TAIL_OVERLAP_BYTES:]
                    else:
                        pcm_buffer.clear()
                    speech_active = False
                elif should_interim:
                    snapshot = bytes(pcm_buffer)

            if snapshot is None:
                continue

            last_infer_at = time.monotonic()
            audio_np = np.frombuffer(snapshot, dtype=np.int16).astype(np.float32) / 32768.0
            try:
                text = await loop.run_in_executor(executor, transcribe_pcm_sync, audio_np)
            except Exception as exc:
                try:
                    await websocket.send(json.dumps({"type": "error", "message": str(exc)}))
                except Exception:
                    pass
                continue

            if not text:
                if should_commit:
                    last_interim_sent = ""
                continue

            try:
                if should_commit:
                    last_interim_sent = ""
                    await websocket.send(json.dumps({"type": "final", "text": text}))
                elif text != last_interim_sent:
                    last_interim_sent = text
                    await websocket.send(json.dumps({"type": "interim", "text": text}))
            except websockets.ConnectionClosed:
                break

    await asyncio.gather(reader_loop(), inference_loop())


async def main():
    async with websockets.serve(handle_audio_stream, "127.0.0.1", 8765):
        print("[GLORYFLOW Whisper] Fast streaming server listening on ws://127.0.0.1:8765")
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
