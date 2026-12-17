"""
Downloads the dual-stage offline Faster-Whisper models for the GLORYFLOW AI Windows installer:
1. Systran/faster-whisper-base (~145 MB, multilingual) — 220ms live interim captions & millisecond suggestions
2. mobiuslabsgmbh/faster-whisper-large-v3-turbo (~1.62 GB, 99-language accent-sensitive) — final refinement
   (automatically falls back to Systran/faster-whisper-medium if the turbo mirror is unreachable)
"""

import os
import shutil
from huggingface_hub import snapshot_download

BASE_DIR = os.path.join("desktop", "models", "faster-whisper-base")
TURBO_DIR = os.path.join("desktop", "models", "faster-whisper-large-v3-turbo")
MEDIUM_DIR = os.path.join("desktop", "models", "faster-whisper-medium")


def clean_cache(folder: str) -> None:
    cache_path = os.path.join(folder, ".cache")
    if os.path.exists(cache_path):
        shutil.rmtree(cache_path, ignore_errors=True)


def main() -> None:
    os.makedirs(BASE_DIR, exist_ok=True)
    print("[GLORYFLOW] Downloading fast streaming model: Systran/faster-whisper-base...")
    snapshot_download("Systran/faster-whisper-base", local_dir=BASE_DIR)
    clean_cache(BASE_DIR)

    os.makedirs(TURBO_DIR, exist_ok=True)
    print("[GLORYFLOW] Downloading accent-sensitive model: mobiuslabsgmbh/faster-whisper-large-v3-turbo...")
    try:
        snapshot_download("mobiuslabsgmbh/faster-whisper-large-v3-turbo", local_dir=TURBO_DIR)
        clean_cache(TURBO_DIR)
    except Exception as exc:
        print(f"[GLORYFLOW] Turbo download failed ({exc}); falling back to Systran/faster-whisper-medium...")
        shutil.rmtree(TURBO_DIR, ignore_errors=True)
        os.makedirs(MEDIUM_DIR, exist_ok=True)
        snapshot_download("Systran/faster-whisper-medium", local_dir=MEDIUM_DIR)
        clean_cache(MEDIUM_DIR)

    print("[GLORYFLOW] Dual-stage offline Whisper models ready.")


if __name__ == "__main__":
    main()
