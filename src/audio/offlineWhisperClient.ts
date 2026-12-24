export type BuiltinWhisperModelKey = 'builtin-whisper-tiny-en' | 'builtin-whisper-base-en';

export interface OfflineWhisperStatusSnapshot {
  status: 'idle' | 'loading' | 'ready' | 'error';
  modelKey: BuiltinWhisperModelKey;
  device?: 'native' | 'webgpu' | 'wasm';
  cachedOnDisk?: boolean;
  progressPercent: number;
  detail: string;
  error: string | null;
}

type StatusListener = (snapshot: OfflineWhisperStatusSnapshot) => void;

class OfflineWhisperManager {
  private listeners = new Set<StatusListener>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private activeRequestSeq = 0;
  private state: OfflineWhisperStatusSnapshot = {
    status: 'idle',
    modelKey: 'builtin-whisper-tiny-en',
    device: 'native',
    progressPercent: 0,
    detail: '',
    error: null,
  };

  private emit() {
    const snap = { ...this.state };
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // ignore listener errors
      }
    }
  }

  private stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private startPolling(modelKey: BuiltinWhisperModelKey, reqSeq: number) {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    const fetchOnce = async () => {
      if (reqSeq !== this.activeRequestSeq) {
        this.stopPolling();
        return;
      }
      try {
        const res = await fetch(
          `/api/offline-whisper/status?modelKey=${encodeURIComponent(modelKey)}`
        );
        if (!res.ok) return;
        const snap = (await res.json()) as OfflineWhisperStatusSnapshot;
        if (reqSeq !== this.activeRequestSeq || snap.modelKey !== this.state.modelKey) return;
        this.state = snap;
        this.emit();
        if (snap.status === 'ready' || snap.status === 'error') {
          this.stopPolling();
        }
      } catch {
        // ignore transient poll error
      }
    };
    this.pollTimer = setInterval(() => {
      void fetchOnce();
    }, 350);
  }

  getState(): OfflineWhisperStatusSnapshot {
    return { ...this.state };
  }

  subscribe(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  preload(modelKey: BuiltinWhisperModelKey, options?: { force?: boolean }) {
    // If already ready in server RAM for this exact model, zero reload / zero re-download!
    if (!options?.force) {
      if (this.state.status === 'ready' && this.state.modelKey === modelKey) return;
      if (this.state.status === 'loading' && this.state.modelKey === modelKey) return;
    }

    this.stopPolling();
    const reqSeq = ++this.activeRequestSeq;

    this.state = {
      status: 'loading',
      modelKey,
      device: 'native',
      progressPercent: this.state.modelKey === modelKey && !options?.force ? this.state.progressPercent : 5,
      detail: `Loading bundled ${getBuiltinOfflineWhisperLabel(modelKey)}…`,
      error: null,
    };
    this.emit();

    const attemptPreload = (attempt: number) => {
      if (reqSeq !== this.activeRequestSeq) return;
      void fetch('/api/offline-whisper/preload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modelKey }),
      })
        .then(async (res) => {
          if (reqSeq !== this.activeRequestSeq) return;
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          const snap = (await res.json()) as OfflineWhisperStatusSnapshot;
          if (reqSeq !== this.activeRequestSeq || snap.modelKey !== modelKey) return;
          this.state = snap;
          this.emit();
          if (snap.status === 'loading') {
            this.startPolling(modelKey, reqSeq);
          } else {
            this.stopPolling();
          }
        })
        .catch((err) => {
          if (reqSeq !== this.activeRequestSeq) return;
          const rawMsg = err instanceof Error ? err.message : 'Unable to initialize offline Whisper';
          const isTransientNetwork = /failed to fetch|networkerror|load failed|abort/i.test(rawMsg);
          if (isTransientNetwork && attempt < 2) {
            this.state = {
              status: 'loading',
              modelKey,
              device: 'native',
              progressPercent: 10,
              detail: `Connecting to local offline Whisper engine (attempt ${attempt + 2}/3)…`,
              error: null,
            };
            this.emit();
            this.retryTimer = setTimeout(() => {
              this.retryTimer = null;
              attemptPreload(attempt + 1);
            }, attempt === 0 ? 900 : 1800);
            return;
          }
          const friendlyMsg = isTransientNetwork
            ? 'Could not reach the local GloryFlow engine. Make sure the app finished starting, then click Retry.'
            : rawMsg;
          this.state = {
            status: 'error',
            modelKey,
            device: 'native',
            progressPercent: 0,
            detail: `Offline Whisper load failed: ${friendlyMsg}`,
            error: friendlyMsg,
          };
          this.emit();
          this.stopPolling();
        });
    };

    attemptPreload(0);
  }

  retry(modelKey?: BuiltinWhisperModelKey) {
    this.preload(modelKey || this.state.modelKey, { force: true });
  }

  async transcribePcm16(
    samples: Int16Array,
    modelKey: BuiltinWhisperModelKey,
    _onPartial?: (partialText: string) => void
  ): Promise<{ text: string; latencyMs: number; device?: 'native' | 'webgpu' | 'wasm' }> {
    const bytes = new Uint8Array(samples.byteLength);
    bytes.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength));
    const res = await fetch(
      `/api/offline-whisper/transcribe?modelKey=${encodeURIComponent(modelKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: bytes,
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      text?: string;
      latencyMs?: number;
      device?: 'native';
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || `Offline Whisper HTTP ${res.status}`);
    }
    if (this.state.status !== 'ready' || this.state.modelKey !== modelKey) {
      this.state = {
        status: 'ready',
        modelKey,
        device: 'native',
        cachedOnDisk: true,
        progressPercent: 100,
        detail: `${getBuiltinOfflineWhisperLabel(modelKey)} ready offline (Local Native CPU · Cached)`,
        error: null,
      };
      this.emit();
    }
    return {
      text: data.text || '',
      latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : 0,
      device: data.device || 'native',
    };
  }
}

export const offlineWhisperManager = new OfflineWhisperManager();

export function isBuiltinOfflineWhisperId(id: string): id is BuiltinWhisperModelKey {
  return id === 'builtin-whisper-tiny-en' || id === 'builtin-whisper-base-en';
}

export function getBuiltinOfflineWhisperLabel(id: BuiltinWhisperModelKey): string {
  return id === 'builtin-whisper-base-en'
    ? 'OpenAI Whisper Base EN (Offline)'
    : 'OpenAI Whisper Tiny EN (Offline)';
}
