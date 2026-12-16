"""
GLORYFLOW AI — Offline Faster-Whisper Sidecar (ws://127.0.0.1:8765)
Streams 16kHz 16-bit mono PCM audio frames from AudioCapturePanel ("Offline Whisper (.exe Sidecar)")
and returns low-latency transcripts using a bundled offline Whisper model (~1.5 GB medium / large-v3-turbo).
"""

import asyncio
import base64
import json
import os
import numpy as np
import websockets
from faster_whisper import WhisperModel

MODEL_PATH = os.environ.get("GLORYFLOW_WHISPER_MODEL_DIR", "medium.en")
DEVICE = "cuda" if os.environ.get("GLORYFLOW_USE_CUDA") == "1" else "cpu"
COMPUTE_TYPE = "float16" if DEVICE == "cuda" else "int8"

print(f"[GLORYFLOW Whisper] Loading offline model from: {MODEL_PATH} ({DEVICE}/{COMPUTE_TYPE})")
model = WhisperModel(MODEL_PATH, device=DEVICE, compute_type=COMPUTE_TYPE)


async def handle_audio_stream(websocket):
    await websocket.send(json.dumps({"type": "connected"}))
    pcm_buffer = bytearray()
    sample_rate = 16000
    chunk_bytes = sample_rate * 2 * 2  # transcribe every ~2.0 seconds of audio

    async for raw in websocket:
        try:
            payload = json.loads(raw)
            if "audio" not in payload:
                continue
            pcm_bytes = base64.b64decode(payload["audio"])
            pcm_buffer.extend(pcm_bytes)

            if len(pcm_buffer) >= chunk_bytes:
                audio_np = np.frombuffer(bytes(pcm_buffer), dtype=np.int16).astype(np.float32) / 32768.0
                # Keep 0.35s overlap for unbroken Bible reference boundaries
                pcm_buffer = pcm_buffer[-int(sample_rate * 2 * 0.35):]

                # Skip near-silent chunks
                if np.max(np.abs(audio_np)) < 0.015:
                    continue

                segments, _ = model.transcribe(
                    audio_np,
                    beam_size=1,
                    vad_filter=True,
                    initial_prompt="Open your Bibles to John chapter 3 verse 16, Romans 8:28, Psalms 23. Sacred Songs and Solos, SS&S number 120, Baptist Hymnal 200, Advent Hymnal, Amazing Grace, Blessed Assurance, How Great Thou Art, stanza 2, refrain, Way Maker."
                )
                text = " ".join(seg.text.strip() for seg in segments).strip()
                if text:
                    await websocket.send(json.dumps({"type": "final", "text": text}))
        except Exception as exc:
            await websocket.send(json.dumps({"type": "error", "message": str(exc)}))


async def main():
    async with websockets.serve(handle_audio_stream, "127.0.0.1", 8765):
        print("[GLORYFLOW Whisper] Listening on ws://127.0.0.1:8765")
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
