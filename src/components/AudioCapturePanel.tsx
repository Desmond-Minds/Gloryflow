import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import type {
  AIEngineMode,
  AudioChannelRole,
  ProviderModelOption,
} from '../../shared/types.ts';
import { deduplicateOverlapText, RollingAudioBuffer } from '../audio/rollingAudioBuffer.ts';

export interface TranscriptSegmentMeta {
  startMs?: number;
  endMs?: number;
  engineId?: string;
  confidence?: number;
  latencyMs?: number;
}

export type VoiceEngineType =
  | 'auto_online'
  | 'gemini-3.5-transcribe-live'
  | 'gemini-4-live'
  | 'gemini-3.5-transcribe'
  | 'openai-whisper'
  | 'deepgram-nova'
  | 'assemblyai-streaming'
  | 'azure-ai-speech'
  | 'instant_local'
  | 'local_whisper';

const ONLINE_STREAM_ENGINES = new Set<VoiceEngineType>([
  'gemini-3.5-transcribe-live',
  'gemini-4-live',
]);

const ONLINE_CHUNK_ENGINES = new Set<VoiceEngineType>([
  'gemini-3.5-transcribe',
  'openai-whisper',
  'deepgram-nova',
  'assemblyai-streaming',
  'azure-ai-speech',
]);

const ONLINE_FAILOVER_ORDER: VoiceEngineType[] = [
  'gemini-3.5-transcribe-live',
  'gemini-4-live',
  'openai-whisper',
  'deepgram-nova',
  'assemblyai-streaming',
  'azure-ai-speech',
  'gemini-3.5-transcribe',
];

const ENGINE_LABELS: Record<VoiceEngineType, string> = {
  auto_online: 'Auto Online Failover',
  'gemini-3.5-transcribe-live': 'Gemini 3.5 Live',
  'gemini-4-live': 'Gemini 4 Live',
  'gemini-3.5-transcribe': 'Gemini 3.5 Transcribe',
  'openai-whisper': 'OpenAI Whisper',
  'deepgram-nova': 'Deepgram Nova-3',
  'assemblyai-streaming': 'AssemblyAI',
  'azure-ai-speech': 'Azure AI Speech',
  instant_local: 'Browser / OS Speech',
  local_whisper: 'Offline Whisper',
};

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: BrowserSpeechRecognitionResult;
  };
}

interface BrowserSpeechRecognitionErrorEvent extends Event {
  error: string;
}

interface BrowserSpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  }
}

const CHANNELS: AudioChannelRole[] = [
  'Pastor',
  'Worship leader',
  'Choir',
  'Announcer',
  'Instruments',
  'Congregational microphone',
  'Master sound mixer',
];

const SAMPLE_RATE = 16000;
const VAD_SPEECH_RMS = 0.011;
const VAD_STALL_RMS = 0.022;
const VAD_SILENCE_MS = 550;
const VAD_MAX_CHUNK_SAMPLES = SAMPLE_RATE * 5;
const VAD_MIN_CHUNK_SAMPLES = Math.floor(SAMPLE_RATE * 0.45);
const WS_MAX_BUFFERED_BYTES = 512 * 1024;
const SPEECH_STALL_FAILOVER_MS = 18_000;

interface AudioCapturePanelProps {
  activeChannel: AudioChannelRole;
  engineMode: AIEngineMode;
  providers: ProviderModelOption[];
  selectedLiveModel?: string;
  onSelectLiveModel?: (id: string) => void;
  onSwitchToOffline?: () => void;
  onChannelChange: (channel: AudioChannelRole) => void;
  onTranscriptReceived: (
    text: string,
    channel: AudioChannelRole,
    isFinal: boolean,
    refinementId?: string,
    meta?: TranscriptSegmentMeta
  ) => void;
  onInterimTranscript?: (text: string, channel: AudioChannelRole, runCueCheck?: boolean) => void;
  onRefineTranscript?: (
    text: string,
    channel: AudioChannelRole,
    refinementId: string,
    meta?: { engineId?: string; confidence?: number }
  ) => void;
  onListeningStateChange?: (listening: boolean) => void;
  onErrorChange?: (err: { message: string; showOfflineOffer: boolean } | null) => void;
  onAudioSignal?: (signal: {
    kind: 'singing_detected' | 'singing_stopped';
    confidence: number;
    intensity: number;
  }) => void;
  dictionaryTerms?: string[];
  externalToggleSignal?: number;
}

function mapSelectedModelToEngine(
  engineMode: AIEngineMode,
  selectedLiveModel?: string
): VoiceEngineType {
  if (engineMode === 'offline') return 'local_whisper';
  if (!selectedLiveModel || selectedLiveModel === 'auto') return 'auto_online';
  if (selectedLiveModel === 'local-phonetic-dtw' || selectedLiveModel === 'local_whisper') {
    return 'local_whisper';
  }
  if (
    ONLINE_STREAM_ENGINES.has(selectedLiveModel as VoiceEngineType) ||
    ONLINE_CHUNK_ENGINES.has(selectedLiveModel as VoiceEngineType)
  ) {
    return selectedLiveModel as VoiceEngineType;
  }
  return 'auto_online';
}

function floatToInt16(float32Array: Float32Array): Int16Array {
  const out = new Int16Array(float32Array.length);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function encodeWavBase64(samples: Int16Array, sampleRate: number): string {
  const dataBytes = samples.byteLength;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  new Int16Array(buffer, 44).set(samples);
  return bytesToBase64(new Uint8Array(buffer));
}

function downsampleTo16k(input: Float32Array, inputRate: number): Float32Array {
  if (!inputRate || inputRate === SAMPLE_RATE) return input;
  const ratio = inputRate / SAMPLE_RATE;
  const outLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    out[i] = count > 0 ? sum / count : input[Math.min(start, input.length - 1)];
  }
  return out;
}

/**
 * Lightweight normalized autocorrelation harmonicity estimator on 16kHz PCM.
 * Returns { rMax, freqHz } when a clear musical/sung fundamental pitch lies in 110–680 Hz.
 */
function estimateHarmonicity(samples: Float32Array, sampleRate: number): { rMax: number; freqHz: number } {
  const n = samples.length;
  if (n < 320) return { rMax: 0, freqHz: 0 };
  let energy = 0;
  for (let i = 0; i < n; i++) energy += samples[i] * samples[i];
  if (energy < 1e-5) return { rMax: 0, freqHz: 0 };

  const minLag = Math.max(16, Math.floor(sampleRate / 680));
  const maxLag = Math.min(Math.floor(n * 0.55), Math.floor(sampleRate / 110));
  let bestR = 0;
  let bestLag = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0;
    let d1 = 0;
    let d2 = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i++) {
      const a = samples[i];
      const b = samples[i + lag];
      num += a * b;
      d1 += a * a;
      d2 += b * b;
    }
    const denom = Math.sqrt(d1 * d2);
    if (denom > 1e-8) {
      const r = num / denom;
      if (r > bestR) {
        bestR = r;
        bestLag = lag;
      }
    }
  }
  return { rMax: bestR, freqHz: bestLag > 0 ? sampleRate / bestLag : 0 };
}

export function AudioCapturePanel({
  activeChannel,
  engineMode,
  providers,
  selectedLiveModel,
  onSelectLiveModel,
  onSwitchToOffline,
  onChannelChange,
  onTranscriptReceived,
  onInterimTranscript,
  onRefineTranscript,
  onListeningStateChange,
  onErrorChange,
  onAudioSignal,
  dictionaryTerms = [],
  externalToggleSignal = 0,
}: AudioCapturePanelProps) {
  const onAudioSignalRef = useRef(onAudioSignal);
  onAudioSignalRef.current = onAudioSignal;
  const singingStateRef = useRef<{
    lastEvalMs: number;
    history: Array<{ voiced: boolean; freq: number; r: number }>;
    active: boolean;
    lastEmitMs: number;
    nonSingingSinceMs: number;
  }>({
    lastEvalMs: 0,
    history: [],
    active: false,
    lastEmitMs: 0,
    nonSingingSinceMs: 0,
  });
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngineType>(() =>
    mapSelectedModelToEngine(engineMode, selectedLiveModel)
  );
  const [activeEngineLabel, setActiveEngineLabel] = useState<string>('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const [autoGain] = useState(true);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isClipping, setIsClipping] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showOfflineOffer, setShowOfflineOffer] = useState(false);
  const [failoverNote, setFailoverNote] = useState<string | null>(null);
  const [manualCue, setManualCue] = useState('');

  const configuredMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const p of providers) {
      map.set(p.id, p.configured);
    }
    return map;
  }, [providers]);

  const configuredMapRef = useRef(configuredMap);
  configuredMapRef.current = configuredMap;

  const engineModeRef = useRef(engineMode);
  engineModeRef.current = engineMode;

  const voiceEngineRef = useRef(voiceEngine);
  voiceEngineRef.current = voiceEngine;

  const activeEngineRef = useRef<VoiceEngineType>(voiceEngine);

  const activeChannelRef = useRef(activeChannel);
  activeChannelRef.current = activeChannel;

  const onTranscriptRef = useRef(onTranscriptReceived);
  onTranscriptRef.current = onTranscriptReceived;

  const onInterimRef = useRef(onInterimTranscript);
  onInterimRef.current = onInterimTranscript;

  const onRefineRef = useRef(onRefineTranscript);
  onRefineRef.current = onRefineTranscript;

  const dictionaryTermsRef = useRef(dictionaryTerms);
  dictionaryTermsRef.current = dictionaryTerms;

  const onErrorChangeRef = useRef(onErrorChange);
  onErrorChangeRef.current = onErrorChange;

  const selectedDeviceIdRef = useRef(selectedDeviceId);
  selectedDeviceIdRef.current = selectedDeviceId;

  const isStreamingRef = useRef(false);
  const isStartingRef = useRef(false);
  const sessionTokenRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const wsConnectedAtRef = useRef(0);
  const wsReconnectAttemptsRef = useRef(0);
  const wsReconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wsConnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wsHeartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastWsActivityRef = useRef(0);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const recRestartAttemptsRef = useRef(0);
  const recRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const osSpeechUnsubRef = useRef<(() => void) | null>(null);
  const osSpeechActiveRef = useRef(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const watchdogTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const trackRecoveringRef = useRef(false);

  // VAD-chunked online HTTP STT state
  const vadChunksRef = useRef<Int16Array[]>([]);
  const vadSamplesRef = useRef(0);
  const vadSpeakingRef = useRef(false);
  const vadLastSpeechAtRef = useRef(0);
  const vadInFlightRef = useRef(false);
  const vadQueuedRef = useRef<Int16Array | null>(null);
  const chunkAbortRef = useRef<AbortController | null>(null);

  // Online-to-online cooldown & speech-stall detection
  const onlineCooldownRef = useRef<Map<VoiceEngineType, number>>(new Map());
  const activeSpeechMsRef = useRef(0);

  const finalBufferRef = useRef<string>('');
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastDispatchedRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const lastInterimSentRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const interimThrottleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestInterimRef = useRef<string>('');
  const rollingBufferRef = useRef<RollingAudioBuffer>(
    new RollingAudioBuffer({ sampleRate: SAMPLE_RATE, maxRetentionMs: 30_000, targetChunkMs: 2000 })
  );
  const lastConfirmedAudioMsRef = useRef<number>(0);
  const lastSupervisorSyncRef = useRef<number>(0);
  const lastTailWordsRef = useRef<string>('');
  const lastFragmentMetaRef = useRef<TranscriptSegmentMeta | null>(null);
  const pendingOnlineReplayRef = useRef<Int16Array | null>(null);
  const whisperFailoverActiveRef = useRef<boolean>(false);
  const prevSignalRef = useRef<number>(externalToggleSignal);
  const prevEngineModeRef = useRef<AIEngineMode>(engineMode);
  const prevSelectedLiveModelRef = useRef<string | undefined>(selectedLiveModel);

  // Surface errors upward so Director's top Start Auto-Listen strip shows them immediately
  useEffect(() => {
    onErrorChangeRef.current?.(errorMsg ? { message: errorMsg, showOfflineOffer } : null);
  }, [errorMsg, showOfflineOffer]);

  // Sync voice engine automatically when switching into/out of Offline mode
  useEffect(() => {
    if (prevEngineModeRef.current !== engineMode) {
      prevEngineModeRef.current = engineMode;
      const next: VoiceEngineType =
        engineMode === 'offline' ? 'local_whisper' : mapSelectedModelToEngine(engineMode, selectedLiveModel);
      setVoiceEngine(next);
      setErrorMsg(null);
      setShowOfflineOffer(false);
      setFailoverNote(null);
      if (isStreamingRef.current) {
        stopCapture();
        setTimeout(() => void startCapture(next), 120);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineMode]);

  // Sync voice engine if Live Audio Intelligence model is changed in Settings
  useEffect(() => {
    if (prevSelectedLiveModelRef.current !== selectedLiveModel) {
      prevSelectedLiveModelRef.current = selectedLiveModel;
      const mapped = mapSelectedModelToEngine(engineModeRef.current, selectedLiveModel);
      if (mapped !== voiceEngineRef.current) {
        setVoiceEngine(mapped);
        setErrorMsg(null);
        setShowOfflineOffer(false);
        if (isStreamingRef.current) {
          stopCapture();
          setTimeout(() => void startCapture(mapped), 120);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLiveModel]);

  useEffect(() => {
    if (externalToggleSignal !== prevSignalRef.current) {
      prevSignalRef.current = externalToggleSignal;
      if (isStreamingRef.current) stopCapture();
      else void startCapture();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalToggleSignal]);

  useEffect(() => {
    const refreshDevices = () => {
      navigator.mediaDevices
        ?.enumerateDevices()
        .then((list) => {
          const inputs = list.filter((d) => d.kind === 'audioinput');
          setDevices(inputs);
          // Keep default ('') as System Default Microphone; only reset if a chosen device was unplugged
          const cur = selectedDeviceIdRef.current;
          if (cur && !inputs.some((d) => d.deviceId === cur)) {
            setSelectedDeviceId('');
          }
        })
        .catch(() => {});
    };

    refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);

    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
      stopCapture();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function isEngineConfigured(eng: VoiceEngineType): boolean {
    if (eng === 'auto_online' || eng === 'instant_local' || eng === 'local_whisper') return true;
    return Boolean(configuredMapRef.current.get(eng));
  }

  function getConfiguredOnlineEngines(): VoiceEngineType[] {
    return ONLINE_FAILOVER_ORDER.filter((eng) => isEngineConfigured(eng));
  }

  function markEngineCooldown(eng: VoiceEngineType, ms = 90_000) {
    if (!ONLINE_STREAM_ENGINES.has(eng) && !ONLINE_CHUNK_ENGINES.has(eng)) return;
    onlineCooldownRef.current.set(eng, Date.now() + ms);
  }

  function pickNextOnlineEngine(
    preferred?: VoiceEngineType,
    exclude?: VoiceEngineType
  ): VoiceEngineType | null {
    const configured = getConfiguredOnlineEngines().filter((e) => e !== exclude);
    if (configured.length === 0) return null;
    const now = Date.now();
    const ordered =
      preferred && preferred !== 'auto_online' && configured.includes(preferred)
        ? [preferred, ...configured.filter((e) => e !== preferred)]
        : configured;
    const ready = ordered.filter((e) => (onlineCooldownRef.current.get(e) || 0) <= now);
    if (ready.length > 0) return ready[0];
    // All configured engines are cooling down; if we explicitly excluded the one that just failed, pick soonest-to-recover if another exists
    return null;
  }

  function isDuplicateRecent(text: string): boolean {
    const clean = text.trim();
    if (!clean) return true;
    const prev = lastDispatchedRef.current;
    return prev.text === clean && Date.now() - prev.at < 1500;
  }

  function reportSupervisor(payload: Record<string, unknown>) {
    void fetch('/api/supervisor/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {});
  }

  function flushTranscriptBuffer() {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const raw = finalBufferRef.current.trim();
    finalBufferRef.current = '';
    const text = deduplicateOverlapText(lastTailWordsRef.current, raw);
    if (text && !isDuplicateRecent(text)) {
      lastDispatchedRef.current = { text, at: Date.now() };
      lastTailWordsRef.current = `${lastTailWordsRef.current} ${text}`.trim().split(/\s+/).slice(-24).join(' ');
      const meta = lastFragmentMetaRef.current || undefined;
      lastFragmentMetaRef.current = null;
      const endMs =
        typeof meta?.endMs === 'number'
          ? meta.endMs
          : rollingBufferRef.current.getStats().lastAudioMs;
      lastConfirmedAudioMsRef.current = Math.max(lastConfirmedAudioMsRef.current, endMs);
      onTranscriptRef.current(text, activeChannelRef.current, true, undefined, {
        ...meta,
        engineId: meta?.engineId || activeEngineRef.current,
        endMs: endMs || undefined,
      });
    } else {
      lastFragmentMetaRef.current = null;
    }
  }

  function queueFinalFragment(fragment: string, refinementId?: string, meta?: TranscriptSegmentMeta) {
    const clean = fragment.trim();
    if (!clean) return;
    activeSpeechMsRef.current = 0;

    if (refinementId) {
      flushTranscriptBuffer();
      const deduped = deduplicateOverlapText(lastTailWordsRef.current, clean);
      if (deduped && !isDuplicateRecent(deduped)) {
        lastDispatchedRef.current = { text: deduped, at: Date.now() };
        lastTailWordsRef.current = `${lastTailWordsRef.current} ${deduped}`.trim().split(/\s+/).slice(-24).join(' ');
        const endMs =
          typeof meta?.endMs === 'number'
            ? meta.endMs
            : rollingBufferRef.current.getStats().lastAudioMs;
        if (endMs > 0) {
          lastConfirmedAudioMsRef.current = Math.max(lastConfirmedAudioMsRef.current, endMs);
        }
        onTranscriptRef.current(deduped, activeChannelRef.current, true, refinementId, {
          ...meta,
          engineId: meta?.engineId || activeEngineRef.current,
          endMs: endMs || undefined,
        });
      }
      return;
    }

    if (meta) {
      lastFragmentMetaRef.current = {
        ...lastFragmentMetaRef.current,
        ...meta,
      };
    }

    finalBufferRef.current = `${finalBufferRef.current} ${clean}`.trim();
    if (flushTimerRef.current) clearTimeout(flushTimerRef.current);

    const looksComplete =
      /[.?!]$/.test(clean) ||
      /\b\d{1,3}[:\s]+\d{1,3}\b/.test(finalBufferRef.current) ||
      /\bchapter\s+\w+\s*,?\s*(?:from\s+)?verse\s+\w+/i.test(finalBufferRef.current) ||
      /\b(?:next\s+(?:verse|stanza)|previous\s+(?:verse|stanza)|stanza\s+\w+|refrain|chorus|hymn(?:book|al)?\s+(?:number\s+)?\w+|ss&s\s+\w+|s\.?\s*s\.?\s*(?:&|and)\s*s\.?\s+\w+|sacred\s+songs\s+(?:and\s+)?solos?\s+\w+|baptist\s+(?:hymnal\s+)?\w+|methodist\s+(?:hymnal\s+)?\w+|advent\s+(?:hymnal\s+)?\w+)\b/i.test(
        finalBufferRef.current
      ) ||
      finalBufferRef.current.split(/\s+/).length >= 7;

    if (looksComplete) {
      flushTranscriptBuffer();
    } else {
      flushTimerRef.current = setTimeout(flushTranscriptBuffer, 180);
    }
  }

  function emitLiveInterim(interim: string) {
    const clean = interim.trim();
    latestInterimRef.current = clean;
    if (!clean) {
      onInterimRef.current?.('', activeChannelRef.current, false);
      return;
    }
    activeSpeechMsRef.current = 0;

    const now = Date.now();
    const isUrgentCue =
      /\b(?:\d+:\d+|chapter\s+\w+|verse\s+\w+|next\s+(?:verse|stanza)|previous\s+(?:verse|stanza)|stanza\s+\w+|ss&s|sacred\s+songs|blackout|unblank)\b/i.test(
        clean
      );
    const elapsed = now - lastInterimSentRef.current.at;
    const isDifferent = clean !== lastInterimSentRef.current.text;

    if (clean.length >= 4 && isDifferent && (isUrgentCue || elapsed >= 140)) {
      if (interimThrottleTimerRef.current) {
        clearTimeout(interimThrottleTimerRef.current);
        interimThrottleTimerRef.current = null;
      }
      lastInterimSentRef.current = { text: clean, at: now };
      onInterimRef.current?.(clean, activeChannelRef.current, true);
      return;
    }

    onInterimRef.current?.(clean, activeChannelRef.current, false);
    if (clean.length >= 4 && isDifferent && !interimThrottleTimerRef.current) {
      const waitMs = Math.max(25, 140 - elapsed);
      interimThrottleTimerRef.current = setTimeout(() => {
        interimThrottleTimerRef.current = null;
        const latest = latestInterimRef.current;
        if (latest && latest !== lastInterimSentRef.current.text) {
          lastInterimSentRef.current = { text: latest, at: Date.now() };
          onInterimRef.current?.(latest, activeChannelRef.current, true);
        }
      }, waitMs);
    }
  }

  function closeTransportOnly() {
    if (wsReconnectTimerRef.current) {
      clearTimeout(wsReconnectTimerRef.current);
      wsReconnectTimerRef.current = null;
    }
    if (wsConnectTimeoutRef.current) {
      clearTimeout(wsConnectTimeoutRef.current);
      wsConnectTimeoutRef.current = null;
    }
    if (wsHeartbeatTimerRef.current) {
      clearInterval(wsHeartbeatTimerRef.current);
      wsHeartbeatTimerRef.current = null;
    }
    if (recRestartTimerRef.current) {
      clearTimeout(recRestartTimerRef.current);
      recRestartTimerRef.current = null;
    }
    if (osSpeechUnsubRef.current) {
      try {
        osSpeechUnsubRef.current();
      } catch {
        // ignore
      }
      osSpeechUnsubRef.current = null;
    }
    if (osSpeechActiveRef.current) {
      osSpeechActiveRef.current = false;
      void window.gloryflowDesktop?.stopOsSpeech?.().catch(() => {});
    }
    if (wsRef.current) {
      const old = wsRef.current;
      wsRef.current = null;
      try {
        old.onopen = null;
        old.onmessage = null;
        old.onerror = null;
        old.onclose = null;
        old.close();
      } catch {
        // ignore
      }
    }
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop();
      } catch {
        // ignore
      }
    }
    chunkAbortRef.current?.abort();
    chunkAbortRef.current = null;
    vadChunksRef.current = [];
    vadSamplesRef.current = 0;
    vadSpeakingRef.current = false;
    vadQueuedRef.current = null;
    vadInFlightRef.current = false;
    setWsConnected(false);
  }

  function handleAllOnlineExhausted(reason: string) {
    // STRICT online-only rule: never silently switch to Offline Whisper
    stopCapture();
    setErrorMsg(
      `${reason} Staying in online mode — retry shortly, or switch to Offline Mode manually.`
    );
    setShowOfflineOffer(Boolean(onSwitchToOffline));
  }

  function failoverToAnotherOnline(
    failedEngine: VoiceEngineType,
    reason: string,
    cooldownMs = 90_000
  ) {
    if (!isStreamingRef.current) return;
    markEngineCooldown(failedEngine, cooldownMs);
    activeSpeechMsRef.current = 0;

    const next = pickNextOnlineEngine(undefined, failedEngine);
    if (!next) {
      handleAllOnlineExhausted(
        `${ENGINE_LABELS[failedEngine]} is unavailable (${reason}) and no other online listening model is ready.`
      );
      return;
    }

    const replayWin = rollingBufferRef.current.getReplayWindow(
      lastConfirmedAudioMsRef.current,
      2000,
      12_000
    );
    const bufStats = rollingBufferRef.current.getStats();
    reportSupervisor({
      kind: 'failover',
      fromEngine: failedEngine,
      toEngine: next,
      reason,
      recoveredFromMs: replayWin.fromMs,
      replayedChunks: replayWin.chunks.length,
      durationMs: replayWin.durationMs,
      bufferDurationSec: bufStats.durationSec,
      bufferChunkCount: bufStats.chunkCount,
    });

    setErrorMsg(null);
    setShowOfflineOffer(false);
    setFailoverNote(
      `Switched from ${ENGINE_LABELS[failedEngine]} to ${ENGINE_LABELS[next]} (${reason})${
        replayWin.merged.length >= VAD_MIN_CHUNK_SAMPLES ? ' · replaying buffered audio.' : '.'
      }`
    );
    closeTransportOnly();
    if (ONLINE_STREAM_ENGINES.has(next)) {
      pendingOnlineReplayRef.current =
        replayWin.merged.length >= VAD_MIN_CHUNK_SAMPLES ? replayWin.merged : null;
      attachTransport(next, sessionTokenRef.current);
    } else {
      pendingOnlineReplayRef.current = null;
      attachTransport(next, sessionTokenRef.current);
      if (ONLINE_CHUNK_ENGINES.has(next) && replayWin.merged.length >= VAD_MIN_CHUNK_SAMPLES) {
        const tok = sessionTokenRef.current;
        setTimeout(() => void dispatchVadChunk(replayWin.merged, tok, true), 120);
      }
    }
  }

  async function dispatchVadChunk(samples: Int16Array, token: number, isReplay = false) {
    if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
    if (vadInFlightRef.current) {
      if (!isReplay) vadQueuedRef.current = samples;
      return;
    }
    const engine = activeEngineRef.current;
    if (!ONLINE_CHUNK_ENGINES.has(engine)) return;

    vadInFlightRef.current = true;
    const reqStartedAt = Date.now();
    const chunkEndMs = rollingBufferRef.current.getStats().lastAudioMs;
    const controller = new AbortController();
    chunkAbortRef.current = controller;
    const timer = setTimeout(() => controller.abort(), 20_000);

    try {
      const wavB64 = encodeWavBase64(samples, SAMPLE_RATE);
      const modelId = voiceEngineRef.current === 'auto_online' ? 'auto' : engine;
      const resp = await fetch('/api/ai/transcribe-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          audioBase64: wavB64,
          mimeType: 'audio/wav',
          channel: activeChannelRef.current,
          modelId,
        }),
      });
      if (!isStreamingRef.current || token !== sessionTokenRef.current) return;

      const rawText = await resp.text();
      let data: {
        transcript?: string;
        providerUsed?: string;
        providerId?: string;
        failoverNote?: string;
        failedFromProviderId?: string;
        latencyMs?: number;
        error?: string;
        allOnlineFailed?: boolean;
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = { error: `HTTP ${resp.status}` };
      }

      if (!resp.ok) {
        if (data.allOnlineFailed) {
          // Server already tried all configured HTTP STT models; try Gemini Live WS if configured and ready
          const wsAlt = (['gemini-3.5-transcribe-live', 'gemini-4-live'] as VoiceEngineType[]).find(
            (e) =>
              isEngineConfigured(e) &&
              (onlineCooldownRef.current.get(e) || 0) <= Date.now()
          );
          if (wsAlt) {
            markEngineCooldown(engine, 120_000);
            const replayWin = rollingBufferRef.current.getReplayWindow(
              lastConfirmedAudioMsRef.current,
              2000,
              12_000
            );
            const bufStats = rollingBufferRef.current.getStats();
            reportSupervisor({
              kind: 'failover',
              fromEngine: engine,
              toEngine: wsAlt,
              reason: data.error || 'HTTP speech API exhausted',
              recoveredFromMs: replayWin.fromMs,
              replayedChunks: replayWin.chunks.length,
              durationMs: replayWin.durationMs,
              bufferDurationSec: bufStats.durationSec,
              bufferChunkCount: bufStats.chunkCount,
            });
            setFailoverNote(
              `Switched from ${ENGINE_LABELS[engine]} to ${ENGINE_LABELS[wsAlt]} after HTTP speech error.`
            );
            pendingOnlineReplayRef.current =
              replayWin.merged.length >= VAD_MIN_CHUNK_SAMPLES ? replayWin.merged : null;
            closeTransportOnly();
            attachTransport(wsAlt, token);
            return;
          }
          handleAllOnlineExhausted(data.error || 'All configured online speech models failed.');
          return;
        }
        failoverToAnotherOnline(engine, data.error || `HTTP ${resp.status}`, 90_000);
        return;
      }

      const latencyMs = typeof data.latencyMs === 'number' ? data.latencyMs : Date.now() - reqStartedAt;
      const usedEngine = data.providerId || engine;
      const bufStats = rollingBufferRef.current.getStats();
      reportSupervisor({
        kind: 'heartbeat',
        activeEngine: usedEngine,
        standbyEngine: pickNextOnlineEngine(undefined, engine) || null,
        latencyMs,
        lastConfirmedAudioMs: chunkEndMs || undefined,
        bufferDurationSec: bufStats.durationSec,
        bufferChunkCount: bufStats.chunkCount,
      });

      setWsConnected(true);
      setErrorMsg(null);
      if (data.providerUsed) {
        setActiveEngineLabel(data.providerUsed);
      }
      if (data.failoverNote) {
        setFailoverNote(data.failoverNote);
      }
      if (data.transcript && data.transcript.trim()) {
        setInterimText('');
        emitLiveInterim('');
        queueFinalFragment(data.transcript.trim(), undefined, {
          engineId: usedEngine,
          endMs: chunkEndMs || undefined,
          latencyMs,
        });
      }
    } catch (err) {
      if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
      if ((err as { name?: string })?.name === 'AbortError') {
        failoverToAnotherOnline(engine, 'request timed out', 90_000);
      } else {
        failoverToAnotherOnline(
          engine,
          err instanceof Error ? err.message : 'network error',
          90_000
        );
      }
    } finally {
      clearTimeout(timer);
      vadInFlightRef.current = false;
      chunkAbortRef.current = null;
      const queued = vadQueuedRef.current;
      vadQueuedRef.current = null;
      if (queued && isStreamingRef.current && token === sessionTokenRef.current) {
        void dispatchVadChunk(queued, token);
      }
    }
  }

  function flushVadBuffer(token: number) {
    const chunks = vadChunksRef.current;
    const total = vadSamplesRef.current;
    vadChunksRef.current = [];
    vadSamplesRef.current = 0;
    vadSpeakingRef.current = false;
    if (total < VAD_MIN_CHUNK_SAMPLES) return;
    const merged = new Int16Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    void dispatchVadChunk(merged, token);
  }

  function connectWebSocketEngine(engine: VoiceEngineType, token: number, attempt = 0) {
    if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl =
      engine === 'local_whisper'
        ? 'ws://127.0.0.1:8765'
        : `${wsProto}//${window.location.host}/ws/live-audio?model=${encodeURIComponent(engine)}`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    wsReconnectAttemptsRef.current = attempt;
    let opened = false;
    let ready = false;
    let intentionalReconnect = false;
    let switchedAway = false;
    lastWsActivityRef.current = Date.now();

    if (wsConnectTimeoutRef.current) clearTimeout(wsConnectTimeoutRef.current);
    const connectLimitMs = engine === 'local_whisper' ? 8_000 : 16_000;
    wsConnectTimeoutRef.current = setTimeout(() => {
      if (ready || wsRef.current !== ws || !isStreamingRef.current || token !== sessionTokenRef.current) {
        return;
      }
      switchedAway = true;
      try {
        ws.close(4001, 'connect_timeout');
      } catch {
        // ignore
      }
      if (ONLINE_STREAM_ENGINES.has(engine)) {
        failoverToAnotherOnline(engine, 'connection timed out', 90_000);
      } else {
        setErrorMsg(
          'Offline Whisper sidecar did not respond at ws://127.0.0.1:8765. Wait a few seconds if it is still loading, or verify the desktop app sidecar is running.'
        );
      }
    }, connectLimitMs);

    if (wsHeartbeatTimerRef.current) clearInterval(wsHeartbeatTimerRef.current);
    wsHeartbeatTimerRef.current = setInterval(() => {
      if (!isStreamingRef.current || token !== sessionTokenRef.current || wsRef.current !== ws) {
        return;
      }
      const idleMs = Date.now() - lastWsActivityRef.current;
      if (ws.readyState === WebSocket.OPEN) {
        if (idleMs > 40_000) {
          intentionalReconnect = false;
          try {
            ws.close(4000, 'heartbeat_timeout');
          } catch {
            // ignore
          }
          return;
        }
        try {
          ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          // ignore
        }
      }
    }, 15_000);

    ws.onopen = () => {
      if (wsRef.current !== ws || token !== sessionTokenRef.current) {
        ws.close();
        return;
      }
      opened = true;
      wsConnectedAtRef.current = Date.now();
      lastWsActivityRef.current = Date.now();
      if (engine === 'local_whisper') {
        ready = true;
        if (wsConnectTimeoutRef.current) {
          clearTimeout(wsConnectTimeoutRef.current);
          wsConnectTimeoutRef.current = null;
        }
        setWsConnected(true);
        setErrorMsg(null);
        setShowOfflineOffer(false);
        wsReconnectAttemptsRef.current = 0;
        try {
          ws.send(
            JSON.stringify({
              type: 'config',
              dictionary: dictionaryTermsRef.current || [],
            })
          );
          if (lastConfirmedAudioMsRef.current > 0) {
            ws.send(
              JSON.stringify({
                type: 'replay_from',
                audioMs: lastConfirmedAudioMsRef.current,
              })
            );
          }
        } catch {
          // ignore transient close
        }
        const bufStats = rollingBufferRef.current.getStats();
        reportSupervisor({
          kind: 'heartbeat',
          activeEngine: 'faster-whisper-base',
          standbyEngine: 'windows-os-speech',
          bufferDurationSec: bufStats.durationSec,
          bufferChunkCount: bufStats.chunkCount,
        });
      }
    };

    ws.onmessage = (event) => {
      if (wsRef.current !== ws || token !== sessionTokenRef.current) return;
      lastWsActivityRef.current = Date.now();
      try {
        const msg = JSON.parse(String(event.data)) as {
          type: string;
          text?: string;
          message?: string;
          code?: string;
          reason?: string;
          refinementId?: string;
        };
        if (msg.type === 'pong') {
          return;
        }
        if (msg.type === 'connected') {
          ready = true;
          if (wsConnectTimeoutRef.current) {
            clearTimeout(wsConnectTimeoutRef.current);
            wsConnectTimeoutRef.current = null;
          }
          setWsConnected(true);
          setErrorMsg(null);
          setShowOfflineOffer(false);
          wsConnectedAtRef.current = Date.now();
          wsReconnectAttemptsRef.current = 0;

          if (ONLINE_STREAM_ENGINES.has(engine)) {
            const bufStats = rollingBufferRef.current.getStats();
            reportSupervisor({
              kind: 'heartbeat',
              activeEngine: engine,
              standbyEngine: pickNextOnlineEngine(undefined, engine) || null,
              bufferDurationSec: bufStats.durationSec,
              bufferChunkCount: bufStats.chunkCount,
            });
            // Replay any rolling-buffer PCM captured during online failover into the new stream
            const replayPcm = pendingOnlineReplayRef.current;
            pendingOnlineReplayRef.current = null;
            if (replayPcm && replayPcm.length > 0 && ws.readyState === WebSocket.OPEN) {
              const FRAME = 4096;
              for (let off = 0; off < replayPcm.length; off += FRAME) {
                if (ws.bufferedAmount > WS_MAX_BUFFERED_BYTES) break;
                const slice = replayPcm.subarray(off, Math.min(replayPcm.length, off + FRAME));
                const b64 = bytesToBase64(new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength));
                try {
                  ws.send(JSON.stringify({ audio: b64 }));
                } catch {
                  break;
                }
              }
            }
          }
        } else if (msg.type === 'reconnect') {
          // Proactive 9-min Gemini Live session refresh or clean upstream recycle
          intentionalReconnect = true;
          if (ONLINE_STREAM_ENGINES.has(engine)) {
            const replayWin = rollingBufferRef.current.getReplayWindow(
              lastConfirmedAudioMsRef.current,
              2000,
              6000
            );
            pendingOnlineReplayRef.current =
              replayWin.merged.length >= VAD_MIN_CHUNK_SAMPLES ? replayWin.merged : null;
          }
          try {
            ws.close(1000, msg.reason || 'reconnect');
          } catch {
            // ignore
          }
          wsReconnectTimerRef.current = setTimeout(() => {
            connectWebSocketEngine(engine, token, 0);
          }, 250);
        } else if (msg.type === 'interim' && msg.text) {
          const interim = msg.text.trim();
          setInterimText(interim);
          emitLiveInterim(interim);
        } else if (msg.type === 'final' && msg.text) {
          setInterimText('');
          emitLiveInterim('');
          const msgAny = msg as {
            type: string;
            text?: string;
            message?: string;
            code?: string;
            reason?: string;
            refinementId?: string;
            startMs?: number;
            endMs?: number;
            confidence?: number;
            latencyMs?: number;
            engineId?: string;
          };
          const fallbackEndMs = rollingBufferRef.current.getStats().lastAudioMs;
          queueFinalFragment(msgAny.text || msg.text, msg.refinementId, {
            startMs: msgAny.startMs,
            endMs: typeof msgAny.endMs === 'number' ? msgAny.endMs : fallbackEndMs || undefined,
            confidence: msgAny.confidence,
            latencyMs: msgAny.latencyMs,
            engineId: msgAny.engineId || engine,
          });
        } else if (msg.type === 'refine' && msg.text && msg.refinementId) {
          const msgRef = msg as { engineId?: string; confidence?: number };
          onRefineRef.current?.(msg.text.trim(), activeChannelRef.current, msg.refinementId, {
            engineId: msgRef.engineId,
            confidence: msgRef.confidence,
          });
        } else if (msg.type === 'error' && msg.message) {
          if (ONLINE_STREAM_ENGINES.has(engine)) {
            const isKey = msg.code === 'NO_GEMINI_KEY' || /api key|401|403|permission/i.test(msg.message);
            const isQuota = /429|quota|exhausted|rate/i.test(msg.message);
            switchedAway = true;
            if (isKey) {
              // Both Gemini live endpoints share GEMINI_API_KEY
              markEngineCooldown('gemini-3.5-transcribe-live', 300_000);
              markEngineCooldown('gemini-4-live', 300_000);
            }
            failoverToAnotherOnline(engine, msg.message, isKey ? 300_000 : isQuota ? 180_000 : 90_000);
          } else {
            setErrorMsg(msg.message);
          }
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      // Handled cleanly in onclose with backoff or online failover
    };

    ws.onclose = () => {
      if (wsRef.current !== ws) return;
      wsRef.current = null;
      setWsConnected(false);
      if (wsConnectTimeoutRef.current) {
        clearTimeout(wsConnectTimeoutRef.current);
        wsConnectTimeoutRef.current = null;
      }
      if (wsHeartbeatTimerRef.current) {
        clearInterval(wsHeartbeatTimerRef.current);
        wsHeartbeatTimerRef.current = null;
      }
      if (!isStreamingRef.current || token !== sessionTokenRef.current || intentionalReconnect || switchedAway) {
        return;
      }

      const wasStable = opened && Date.now() - wsConnectedAtRef.current > 30_000;
      const nextAttempt = wasStable ? 0 : attempt + 1;

      if (ONLINE_STREAM_ENGINES.has(engine) && nextAttempt >= 2) {
        const alt = pickNextOnlineEngine(undefined, engine);
        if (alt) {
          failoverToAnotherOnline(engine, 'connection closed', 90_000);
          return;
        }
      }

      const delayMs = Math.min(15_000, 1000 * Math.pow(2, Math.min(nextAttempt, 4)));
      if (engine === 'local_whisper' && !opened && nextAttempt >= 2) {
        const hasOsOrWebSpeech = Boolean(
          (typeof window !== 'undefined' && window.gloryflowDesktop?.startOsSpeech) ||
            (typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition))
        );
        if (hasOsOrWebSpeech && !whisperFailoverActiveRef.current) {
          whisperFailoverActiveRef.current = true;
          const replayWin = rollingBufferRef.current.getReplayWindow(
            lastConfirmedAudioMsRef.current,
            2000
          );
          reportSupervisor({
            kind: 'failover',
            fromEngine: 'faster-whisper-base',
            toEngine: 'windows-os-speech',
            reason: 'Offline Whisper sidecar unreachable — activated warm secondary speech engine',
            recoveredFromMs: replayWin.fromMs,
            replayedChunks: replayWin.chunks.length,
            bufferDurationSec: rollingBufferRef.current.getStats().durationSec,
            bufferChunkCount: rollingBufferRef.current.getStats().chunkCount,
          });
          setFailoverNote(
            'Offline Whisper sidecar unavailable — seamlessly switched to secondary OS/Browser Speech while keeping the rolling audio buffer active.'
          );
          closeTransportOnly();
          attachTransport('instant_local', token);
          return;
        }
        setErrorMsg(
          'Reconnecting to Offline Whisper sidecar at ws://127.0.0.1:8765… Make sure the desktop app (or desktop/whisper-sidecar.py) is running.'
        );
      } else if (ONLINE_STREAM_ENGINES.has(engine)) {
        setFailoverNote(
          `Reconnecting to ${ENGINE_LABELS[engine]} in ${Math.round(delayMs / 1000)}s…`
        );
      }

      wsReconnectTimerRef.current = setTimeout(() => {
        connectWebSocketEngine(engine, token, nextAttempt);
      }, delayMs);
    };
  }

  function startBrowserSpeech(token: number) {
    // On the installed Windows desktop app (Electron), Chromium lacks Google's proprietary Web Speech key.
    // Use our built-in Windows OS Speech (System.Speech) bridge over IPC instead.
    const desktopBridge = typeof window !== 'undefined' ? window.gloryflowDesktop : undefined;
    if (desktopBridge?.startOsSpeech && desktopBridge?.onOsSpeechEvent) {
      osSpeechActiveRef.current = true;
      setActiveEngineLabel('Windows OS Speech');
      setWsConnected(false);
      osSpeechUnsubRef.current = desktopBridge.onOsSpeechEvent((ev) => {
        if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
        if (ev.type === 'connected') {
          setWsConnected(true);
          setErrorMsg(null);
          setShowOfflineOffer(false);
          setActiveEngineLabel(
            ev.recognizer ? `Windows OS Speech (${ev.recognizer})` : 'Windows OS Speech'
          );
        } else if (ev.type === 'interim' && ev.text) {
          const interim = ev.text.trim();
          setInterimText(interim);
          emitLiveInterim(interim);
        } else if (ev.type === 'final' && ev.text) {
          setInterimText('');
          emitLiveInterim('');
          queueFinalFragment(ev.text);
        } else if (ev.type === 'error') {
          osSpeechActiveRef.current = false;
          stopCapture();
          setErrorMsg(
            ev.message ||
              'Windows OS Speech could not start. Switch to Offline Whisper or Auto Online Failover.'
          );
          setShowOfflineOffer(Boolean(onSwitchToOffline));
        }
      });

      void desktopBridge
        .startOsSpeech()
        .then((res) => {
          if (!res.ok && isStreamingRef.current && token === sessionTokenRef.current) {
            osSpeechActiveRef.current = false;
            stopCapture();
            setErrorMsg(
              res.error ||
                'Windows OS Speech could not start. Switch to Offline Whisper or Auto Online Failover.'
            );
            setShowOfflineOffer(Boolean(onSwitchToOffline));
          }
        })
        .catch((err) => {
          if (isStreamingRef.current && token === sessionTokenRef.current) {
            osSpeechActiveRef.current = false;
            stopCapture();
            setErrorMsg(
              err instanceof Error
                ? `Windows OS Speech error: ${err.message}`
                : 'Windows OS Speech failed to start.'
            );
            setShowOfflineOffer(Boolean(onSwitchToOffline));
          }
        });
      return;
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      if (engineModeRef.current === 'offline') {
        setErrorMsg('Browser Speech Recognition is unavailable. Select Offline Whisper instead.');
        stopCapture();
        return;
      }
      handleAllOnlineExhausted('Browser Speech Recognition is not supported in this browser window.');
      return;
    }

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    recognitionRef.current = rec;
    recRestartAttemptsRef.current = 0;
    setWsConnected(true);
    setActiveEngineLabel(ENGINE_LABELS.instant_local);

    rec.onresult = (event) => {
      if (token !== sessionTokenRef.current) return;
      recRestartAttemptsRef.current = 0;
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript?.trim() || '';
        if (!transcript) continue;
        if (res.isFinal) {
          setInterimText('');
          emitLiveInterim('');
          queueFinalFragment(transcript);
        } else {
          interimChunk = `${interimChunk} ${transcript}`.trim();
        }
      }
      if (interimChunk) {
        setInterimText(interimChunk);
        emitLiveInterim(interimChunk);
      }
    };

    rec.onerror = (ev) => {
      if (token !== sessionTokenRef.current) return;
      if (ev.error === 'network') {
        // Never silently switch to offline Whisper when in online mode
        const alt = engineModeRef.current !== 'offline' ? pickNextOnlineEngine() : null;
        if (alt) {
          setFailoverNote(`Browser speech network error; switched to ${ENGINE_LABELS[alt]}.`);
          closeTransportOnly();
          attachTransport(alt, token);
          return;
        }
        handleAllOnlineExhausted('Browser speech service could not reach the network.');
      } else if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        stopCapture();
        setErrorMsg('Microphone or speech permission was denied.');
      } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setErrorMsg(`Voice recognition notice: ${ev.error}`);
      }
    };

    rec.onend = () => {
      if (!isStreamingRef.current || token !== sessionTokenRef.current || recognitionRef.current !== rec) {
        return;
      }
      const attempt = recRestartAttemptsRef.current++;
      const delay = Math.min(3000, 200 * Math.pow(2, Math.min(attempt, 4)));
      recRestartTimerRef.current = setTimeout(() => {
        if (!isStreamingRef.current || token !== sessionTokenRef.current || recognitionRef.current !== rec) {
          return;
        }
        try {
          rec.start();
        } catch {
          // ignore restart race
        }
      }, delay);
    };

    try {
      rec.start();
    } catch {
      // retry shortly via onend or show error
    }
  }

  function attachTransport(resolvedEngine: VoiceEngineType, token: number) {
    activeEngineRef.current = resolvedEngine;
    activeSpeechMsRef.current = 0;
    setActiveEngineLabel(ENGINE_LABELS[resolvedEngine] || resolvedEngine);

    if (resolvedEngine === 'instant_local') {
      startBrowserSpeech(token);
      return;
    }

    if (ONLINE_CHUNK_ENGINES.has(resolvedEngine)) {
      vadChunksRef.current = [];
      vadSamplesRef.current = 0;
      vadSpeakingRef.current = false;
      setWsConnected(true);
      setErrorMsg(null);
      return;
    }

    connectWebSocketEngine(resolvedEngine, token, 0);
  }

  async function acquireMicStream(deviceId: string): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        'Microphone access is unavailable in this browser context. Open the desktop app or use localhost / HTTPS.'
      );
    }
    const baseConstraints: MediaTrackConstraints = {
      noiseSuppression,
      autoGainControl: autoGain,
      echoCancellation: true,
    };
    if (deviceId) {
      baseConstraints.deviceId = { ideal: deviceId };
    }
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: baseConstraints });
    } catch (err) {
      const name = (err as { name?: string })?.name || '';
      if (name === 'OverconstrainedError' || name === 'NotFoundError' || name === 'AbortError') {
        // Gracefully fall back to the system default microphone with plain constraints
        return await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      throw err;
    }
  }

  async function bindAudioStream(stream: MediaStream, token: number) {
    streamRef.current = stream;
    const track = stream.getAudioTracks()[0];
    if (track) {
      track.onended = () => {
        if (!isStreamingRef.current || token !== sessionTokenRef.current || trackRecoveringRef.current) {
          return;
        }
        trackRecoveringRef.current = true;
        setFailoverNote('Audio device disconnected briefly — re-acquiring microphone…');
        void acquireMicStream(selectedDeviceIdRef.current)
          .then(async (newStream) => {
            trackRecoveringRef.current = false;
            if (!isStreamingRef.current || token !== sessionTokenRef.current) {
              newStream.getTracks().forEach((t) => t.stop());
              return;
            }
            try {
              sourceRef.current?.disconnect();
              processorRef.current?.disconnect();
            } catch {
              // ignore
            }
            await audioCtxRef.current?.close().catch(() => {});
            await bindAudioStream(newStream, token);
            setFailoverNote('Microphone reconnected.');
          })
          .catch(() => {
            trackRecoveringRef.current = false;
            stopCapture();
            setErrorMsg('Audio input device stopped. Check your microphone connection and click Start Listening.');
          });
      };
    }

    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) {
      throw new Error('Web Audio API is not available in this window.');
    }
    let audioCtx: AudioContext;
    try {
      audioCtx = new AudioCtxCtor({ sampleRate: SAMPLE_RATE });
    } catch {
      // Some Windows audio drivers reject non-native sample rates; downsampleTo16k handles resampling.
      audioCtx = new AudioCtxCtor();
    }
    audioCtxRef.current = audioCtx;
    audioCtx.onstatechange = () => {
      if (isStreamingRef.current && audioCtxRef.current === audioCtx && audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
    };
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => {});
    }

    const source = audioCtx.createMediaStreamSource(stream);
    sourceRef.current = source;

    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
      analyser.getByteTimeDomainData(dataArray);
      let peak = 0;
      for (let i = 0; i < dataArray.length; i++) {
        const v = Math.abs(dataArray[i] - 128) / 128;
        if (v > peak) peak = v;
      }
      setAudioLevel(Math.min(100, Math.round(peak * 140)));
      setIsClipping(peak > 0.96);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    // 1024 samples @ 16kHz = 64ms ultra-low-latency frames.
    // Stored in processorRef & sourceRef so Chromium/Electron never garbage-collects it during 3+ hour services.
    const processor = audioCtx.createScriptProcessor(1024, 1, 1);
    processorRef.current = processor;
    source.connect(processor);
    processor.connect(audioCtx.destination);

    processor.onaudioprocess = (e) => {
      if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
      const raw = e.inputBuffer.getChannelData(0);
      const samples16k = downsampleTo16k(raw, audioCtx.sampleRate);

      // Continuously push 16kHz PCM into the engine-independent circular rolling buffer (30s)
      const pcmAll = floatToInt16(samples16k);
      rollingBufferRef.current.push(pcmAll, Date.now());
      const nowBuf = Date.now();
      if (nowBuf - lastSupervisorSyncRef.current >= 5000) {
        lastSupervisorSyncRef.current = nowBuf;
        const stats = rollingBufferRef.current.getStats();
        reportSupervisor({
          kind: 'buffer',
          activeEngine: activeEngineRef.current,
          bufferDurationSec: stats.durationSec,
          bufferChunkCount: stats.chunkCount,
          lastConfirmedAudioMs: lastConfirmedAudioMsRef.current || undefined,
        });
      }

      // Compute RMS for VAD and speech-stall failover detection
      let sumSq = 0;
      for (let i = 0; i < samples16k.length; i++) sumSq += samples16k[i] * samples16k[i];
      const rms = Math.sqrt(sumSq / samples16k.length);
      const frameMs = (samples16k.length / SAMPLE_RATE) * 1000;
      const eng = activeEngineRef.current;

      // Real-time melodic singing detector (every ~250ms, 145–720 Hz autocorrelation)
      const nowEval = Date.now();
      const sState = singingStateRef.current;
      if (onAudioSignalRef.current && nowEval - sState.lastEvalMs >= 250) {
        sState.lastEvalMs = nowEval;
        let voiced = false;
        let freq = 0;
        let rMax = 0;
        if (rms >= 0.025) {
          const est = estimateHarmonicity(samples16k, SAMPLE_RATE);
          rMax = est.rMax;
          freq = est.freqHz;
          voiced = rMax >= 0.68 && freq >= 145 && freq <= 720;
        }
        sState.history.push({ voiced, freq, r: rMax });
        if (sState.history.length > 14) sState.history.shift(); // ~3.5s rolling window
        if (sState.history.length >= 12) {
          const voicedFrames = sState.history.filter((h) => h.voiced);
          const ratio = voicedFrames.length / sState.history.length;
          let stablePairs = 0;
          for (let i = 1; i < voicedFrames.length; i++) {
            const diffRatio = Math.abs(voicedFrames[i].freq - voicedFrames[i - 1].freq) / Math.max(1, voicedFrames[i - 1].freq);
            if (diffRatio <= 0.08) stablePairs++;
          }
          const isMelodic = ratio >= 0.78 && stablePairs >= Math.max(4, voicedFrames.length - 3);
          if (isMelodic) {
            sState.nonSingingSinceMs = 0;
            const avgR = voicedFrames.reduce((acc, h) => acc + h.r, 0) / voicedFrames.length;
            const intensity = Math.min(100, Math.max(35, Math.round(rms * 650)));
            if (!sState.active || nowEval - sState.lastEmitMs >= 8_000) {
              sState.active = true;
              sState.lastEmitMs = nowEval;
              onAudioSignalRef.current({
                kind: 'singing_detected',
                confidence: Math.min(0.99, Number(avgR.toFixed(2))),
                intensity,
              });
            }
          } else if (sState.active) {
            if (!sState.nonSingingSinceMs) sState.nonSingingSinceMs = nowEval;
            if (nowEval - sState.nonSingingSinceMs >= 7_000) {
              sState.active = false;
              sState.nonSingingSinceMs = 0;
              onAudioSignalRef.current({ kind: 'singing_stopped', confidence: 0.9, intensity: 0 });
            }
          }
        }
      }

      if (rms >= VAD_STALL_RMS && (ONLINE_STREAM_ENGINES.has(eng) || ONLINE_CHUNK_ENGINES.has(eng))) {
        activeSpeechMsRef.current += frameMs;
        if (activeSpeechMsRef.current >= SPEECH_STALL_FAILOVER_MS) {
          activeSpeechMsRef.current = 0;
          const alt = pickNextOnlineEngine(undefined, eng);
          if (alt) {
            failoverToAnotherOnline(eng, 'no transcript received during speech', 90_000);
            return;
          }
        }
      }

      if (ONLINE_CHUNK_ENGINES.has(eng)) {
        const now = Date.now();
        if (rms >= VAD_SPEECH_RMS) {
          vadSpeakingRef.current = true;
          vadLastSpeechAtRef.current = now;
        }
        if (vadSpeakingRef.current) {
          const pcm = floatToInt16(samples16k);
          vadChunksRef.current.push(pcm);
          vadSamplesRef.current += pcm.length;
          if (
            vadSamplesRef.current >= VAD_MAX_CHUNK_SAMPLES ||
            now - vadLastSpeechAtRef.current >= VAD_SILENCE_MS
          ) {
            flushVadBuffer(token);
          }
        }
        return;
      }

      if (eng === 'local_whisper' || ONLINE_STREAM_ENGINES.has(eng)) {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN && ws.bufferedAmount < WS_MAX_BUFFERED_BYTES) {
          const pcm = floatToInt16(samples16k);
          const b64 = bytesToBase64(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength));
          try {
            ws.send(JSON.stringify({ audio: b64 }));
          } catch {
            // ignore transient close
          }
        }
      }
    };
  }

  async function startCapture(overrideEngine?: VoiceEngineType, overrideDeviceId?: string) {
    if (isStartingRef.current) return;
    isStartingRef.current = true;
    const requested = overrideEngine || voiceEngineRef.current;
    const targetDeviceId = overrideDeviceId !== undefined ? overrideDeviceId : selectedDeviceIdRef.current;
    setErrorMsg(null);
    setShowOfflineOffer(false);
    setFailoverNote(null);

    try {
      // Resolve engine under strict online-only policy
      let resolved: VoiceEngineType = requested;
      if (requested === 'local_whisper') {
        resolved = 'local_whisper';
      } else if (requested === 'instant_local') {
        resolved = 'instant_local';
      } else if (requested === 'auto_online') {
        const configured = getConfiguredOnlineEngines();
        if (configured.length === 0) {
          setErrorMsg(
            'No online listening API key is configured. Add a Gemini, OpenAI, Deepgram, AssemblyAI, or Azure Speech key in Settings (.env), or switch to Offline Mode.'
          );
          setShowOfflineOffer(Boolean(onSwitchToOffline));
          return;
        }
        const next = pickNextOnlineEngine();
        resolved = next || configured[0];
      } else {
        // Explicit online model selected
        if (!isEngineConfigured(requested)) {
          setErrorMsg(
            `${ENGINE_LABELS[requested]} is not configured (API key missing in .env). Add the key in Settings, choose Auto Online Failover, or switch to Offline Mode.`
          );
          setShowOfflineOffer(Boolean(onSwitchToOffline));
          return;
        }
        resolved = requested;
      }

      const token = ++sessionTokenRef.current;
      const usesDesktopOsSpeech =
        resolved === 'instant_local' &&
        typeof window !== 'undefined' &&
        Boolean(window.gloryflowDesktop?.startOsSpeech);

      let stream: MediaStream | null = null;
      try {
        stream = await acquireMicStream(targetDeviceId);
      } catch (micErr) {
        if (!usesDesktopOsSpeech) {
          throw micErr;
        }
        // Windows OS Speech accesses the system default mic directly; proceed even if level-meter capture fails.
      }

      if (token !== sessionTokenRef.current) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      navigator.mediaDevices
        ?.enumerateDevices()
        .then((list) => setDevices(list.filter((d) => d.kind === 'audioinput')))
        .catch(() => {});

      isStreamingRef.current = true;
      setIsStreaming(true);
      onListeningStateChange?.(true);

      if (stream) {
        await bindAudioStream(stream, token);
      }
      attachTransport(resolved, token);

      if (watchdogTimerRef.current) clearInterval(watchdogTimerRef.current);
      watchdogTimerRef.current = setInterval(() => {
        if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
        if (audioCtxRef.current?.state === 'suspended') {
          void audioCtxRef.current.resume().catch(() => {});
        }
      }, 10_000);
    } catch (err) {
      stopCapture();
      const name = (err as { name?: string })?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg(
          'Microphone permission was denied. Allow microphone access for this app in your browser or Windows Privacy settings, then click Start Listening.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMsg(
          'No microphone or audio input device was found. Connect a microphone or sound mixer and try again.'
        );
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setErrorMsg(
          'Your microphone is currently in use by another app. Close the other app or pick a different Input Device.'
        );
      } else {
        setErrorMsg(
          err instanceof Error
            ? `Audio capture failed: ${err.message}`
            : 'Could not access microphone or audio interface.'
        );
      }
    } finally {
      isStartingRef.current = false;
    }
  }

  function stopCapture() {
    sessionTokenRef.current++;
    isStreamingRef.current = false;
    flushTranscriptBuffer();
    if (interimThrottleTimerRef.current) clearTimeout(interimThrottleTimerRef.current);
    interimThrottleTimerRef.current = null;
    if (watchdogTimerRef.current) clearInterval(watchdogTimerRef.current);
    watchdogTimerRef.current = null;
    latestInterimRef.current = '';
    setInterimText('');
    onInterimRef.current?.('', activeChannelRef.current, false);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;

    closeTransportOnly();

    if (processorRef.current) {
      try {
        processorRef.current.onaudioprocess = null;
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (sourceRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch {
        // ignore
      }
      sourceRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      streamRef.current = null;
    }
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    activeSpeechMsRef.current = 0;
    if (singingStateRef.current.active) {
      onAudioSignalRef.current?.({ kind: 'singing_stopped', confidence: 1, intensity: 0 });
    }
    singingStateRef.current = {
      lastEvalMs: 0,
      history: [],
      active: false,
      lastEmitMs: 0,
      nonSingingSinceMs: 0,
    };

    setIsStreaming(false);
    setWsConnected(false);
    setAudioLevel(0);
    setIsClipping(false);
    setActiveEngineLabel('');
    whisperFailoverActiveRef.current = false;
    onListeningStateChange?.(false);
  }

  function handleDeviceChange(nextId: string) {
    setSelectedDeviceId(nextId);
    selectedDeviceIdRef.current = nextId;
    if (isStreamingRef.current) {
      const curEngine = voiceEngineRef.current;
      stopCapture();
      setTimeout(() => void startCapture(curEngine, nextId), 120);
    }
  }

  function handleEngineDropdownChange(nextEng: VoiceEngineType) {
    setVoiceEngine(nextEng);
    setErrorMsg(null);
    setShowOfflineOffer(false);
    setFailoverNote(null);

    if (onSelectLiveModel) {
      if (nextEng === 'auto_online') onSelectLiveModel('auto');
      else if (nextEng === 'local_whisper') onSelectLiveModel('local-phonetic-dtw');
      else if (nextEng !== 'instant_local') onSelectLiveModel(nextEng);
    }

    if (isStreamingRef.current) {
      stopCapture();
      setTimeout(() => void startCapture(nextEng), 100);
    }
  }

  async function handleFileUpload(file: File) {
    setErrorMsg(null);
    setShowOfflineOffer(false);
    setFailoverNote(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const result = String(reader.result || '');
      const base64 = result.split(',')[1];
      if (!base64) return;
      try {
        const modelId =
          voiceEngineRef.current === 'auto_online' || voiceEngineRef.current === 'instant_local'
            ? 'auto'
            : voiceEngineRef.current;
        setInterimText(`Transcribing ${file.name}…`);
        const resp = await fetch('/api/ai/transcribe-audio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(45_000),
          body: JSON.stringify({
            audioBase64: base64,
            mimeType: file.type || 'audio/mp3',
            channel: activeChannel,
            modelId,
          }),
        });
        const data = (await resp.json()) as {
          transcript?: string;
          error?: string;
          failoverNote?: string;
          allOnlineFailed?: boolean;
        };
        setInterimText('');
        if (!resp.ok) {
          setErrorMsg(data.error || 'Audio file transcription failed');
          if (data.allOnlineFailed && onSwitchToOffline) setShowOfflineOffer(true);
          return;
        }
        if (data.failoverNote) setFailoverNote(data.failoverNote);
        if (data.transcript) {
          onTranscriptRef.current(data.transcript, activeChannel, true);
        }
      } catch (err) {
        setInterimText('');
        setErrorMsg(err instanceof Error ? err.message : 'Upload failed');
      }
    };
    reader.readAsDataURL(file);
  }

  function submitManualUtterance(e: React.FormEvent) {
    e.preventDefault();
    if (!manualCue.trim()) return;
    onTranscriptRef.current(manualCue.trim(), activeChannel, true);
    setManualCue('');
  }

  const isDesktopApp = typeof window !== 'undefined' && Boolean(window.gloryflowDesktop?.isDesktop);
  const onlineEngineOptions: Array<{ value: VoiceEngineType; label: string; requiresOnline?: boolean }> = [
    { value: 'auto_online', label: 'Auto Online Failover (Recommended)' },
    { value: 'gemini-3.5-transcribe-live', label: 'Gemini 3.5 Live Transcribe (Streaming)', requiresOnline: true },
    { value: 'gemini-4-live', label: 'Gemini 4 Live (Multimodal Native Audio)', requiresOnline: true },
    { value: 'gemini-3.5-transcribe', label: 'Gemini 3.5 Transcribe (Chunked)', requiresOnline: true },
    { value: 'openai-whisper', label: 'OpenAI Whisper (whisper-1)', requiresOnline: true },
    { value: 'deepgram-nova', label: 'Deepgram Nova-3', requiresOnline: true },
    { value: 'assemblyai-streaming', label: 'AssemblyAI Universal', requiresOnline: true },
    { value: 'azure-ai-speech', label: 'Azure AI Speech', requiresOnline: true },
  ];
  const localEngineOptions: Array<{ value: VoiceEngineType; label: string }> = [
    {
      value: 'instant_local',
      label: isDesktopApp ? 'Windows OS Speech (Built-In Fast)' : 'Browser / OS Speech (Fast)',
    },
    { value: 'local_whisper', label: 'Offline Dual-Stage Whisper (Local .exe)' },
  ];

  // Keep Default — System Microphone (Auto) as the primary option; avoid duplicate empty/raw 'default' rows
  const namedDevices = useMemo(() => {
    const seen = new Set<string>();
    const out: MediaDeviceInfo[] = [];
    for (const d of devices) {
      if (!d.deviceId || d.deviceId === 'default') continue;
      if (seen.has(d.deviceId)) continue;
      seen.add(d.deviceId);
      out.push(d);
    }
    return out;
  }, [devices]);

  return (
    <div className="bg-[#12151D] border border-white/10 rounded-lg p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Volume2 className="w-4 h-4 text-[#D4A853] shrink-0" />
          <h3 className="text-xs font-semibold text-white truncate">
            Live Audio &amp; Voice Recognition
          </h3>
          {isStreaming && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <Mic className="w-3 h-3" />
              {wsConnected
                ? `Listening${activeEngineLabel ? ` · ${activeEngineLabel}` : ''}`
                : 'Connecting…'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,video/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileUpload(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded text-xs bg-white/5 hover:bg-white/10 text-neutral-200 border border-white/10 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Audio File
          </button>
          <button
            type="button"
            onClick={isStreaming ? stopCapture : () => void startCapture()}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              isStreaming
                ? 'bg-red-600/20 text-red-300 border border-red-500/30 hover:bg-red-600/30'
                : 'bg-[#D4A853] text-[#0B0D11] hover:bg-[#e1b96b]'
            }`}
          >
            {isStreaming ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            {isStreaming ? 'Stop Mic' : 'Start Listening'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
        <div>
          <label className="block text-[11px] text-neutral-400 mb-1">Listening Model</label>
          <select
            aria-label="Listening Model"
            value={voiceEngine}
            onChange={(e) => handleEngineDropdownChange(e.target.value as VoiceEngineType)}
            className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-[#D4A853] font-medium"
          >
            <optgroup label="Online Cloud AI">
              {onlineEngineOptions.map((opt) => {
                const missingKey = Boolean(opt.requiresOnline && !configuredMap.get(opt.value));
                return (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                    {missingKey ? ' (Key not set)' : ''}
                  </option>
                );
              })}
            </optgroup>
            <optgroup label="Built-In / Offline (Local)">
              {localEngineOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-neutral-400 mb-1">Input Device</label>
          <select
            aria-label="Input Device"
            value={selectedDeviceId}
            onChange={(e) => handleDeviceChange(e.target.value)}
            className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-neutral-200"
          >
            <option value="">Default — System Microphone (Auto)</option>
            {namedDevices.map((d, i) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || `Microphone / Audio Device ${i + 1}`}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-neutral-400 mb-1">Channel Role</label>
          <select
            value={activeChannel}
            onChange={(e) => onChannelChange(e.target.value as AudioChannelRole)}
            className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-neutral-200"
          >
            {CHANNELS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-neutral-400">
            <span className="font-mono-tabular">
              Level {audioLevel}% {isClipping ? '· CLIP' : ''}
            </span>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={noiseSuppression}
                onChange={(e) => setNoiseSuppression(e.target.checked)}
                className="accent-[#D4A853]"
              />
              <span>Denoise</span>
            </label>
          </div>
          <div className="h-2 w-full bg-[#0B0D11] rounded-sm overflow-hidden border border-white/5">
            <div
              className={`h-full transition-all duration-75 ${
                isClipping ? 'bg-red-500' : audioLevel > 75 ? 'bg-amber-400' : 'bg-emerald-500'
              }`}
              style={{ width: `${audioLevel}%` }}
            />
          </div>
        </div>
      </div>

      {(isStreaming || interimText) && (
        <div className="text-xs bg-[#0B0D11] px-3 py-2 rounded border border-[#D4A853]/30 flex items-start gap-2 w-full">
          <Zap className="w-3.5 h-3.5 text-[#D4A853] shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 mr-2">
              {interimText ? 'Live Speech:' : 'Mic Ready:'}
            </span>
            <span className="text-[#D4A853] leading-relaxed break-words">
              {interimText || 'Listening continuously… speak normally.'}
            </span>
          </div>
        </div>
      )}

      {failoverNote && !errorMsg && (
        <div className="flex items-center gap-2 text-xs text-amber-200 bg-amber-950/35 border border-amber-500/30 rounded px-2.5 py-1.5">
          <RefreshCw className="w-3.5 h-3.5 shrink-0 text-amber-400" />
          <span className="flex-1 min-w-0">{failoverNote}</span>
          <button
            type="button"
            onClick={() => setFailoverNote(null)}
            className="text-[11px] text-amber-300 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="flex flex-wrap items-start justify-between gap-2 text-xs text-red-300 bg-red-950/40 border border-red-500/30 rounded px-2.5 py-2">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          {showOfflineOffer && onSwitchToOffline && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setShowOfflineOffer(false);
                setVoiceEngine('local_whisper');
                onSwitchToOffline();
              }}
              className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[11px] font-semibold whitespace-nowrap shrink-0"
            >
              Switch to Offline Mode
            </button>
          )}
        </div>
      )}

      <form onSubmit={submitManualUtterance} className="flex gap-2">
        <input
          type="text"
          value={manualCue}
          onChange={(e) => setManualCue(e.target.value)}
          placeholder={`Speak or type a cue as ${activeChannel} (e.g. "Romans 8:28", "Plans I have to prosper you", or "SS&S 120 stanza 2")`}
          className="flex-1 min-w-0 bg-[#0B0D11] border border-white/10 rounded-md px-3 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853]"
        />
        <button
          type="submit"
          className="px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15 text-xs font-medium text-white whitespace-nowrap shrink-0"
        >
          Send Cue
        </button>
        <span className="hidden lg:inline-flex items-center gap-1 text-[11px] text-neutral-500 pl-1">
          <Radio className="w-3 h-3" /> Fast Trigger
        </span>
      </form>
    </div>
  );
}
