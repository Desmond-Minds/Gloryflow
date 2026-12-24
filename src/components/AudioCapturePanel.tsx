import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AppWindow,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  FolderOpen,
  Headphones,
  Mic,
  MicOff,
  Monitor,
  MonitorSpeaker,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import type {
  AIEngineMode,
  AudioChannelRole,
  OfflineModelRegistryEntry,
  ProviderModelOption,
} from '../../shared/types.ts';
import { deduplicateOverlapText, RollingAudioBuffer } from '../audio/rollingAudioBuffer.ts';
import {
  getBuiltinOfflineWhisperLabel,
  isBuiltinOfflineWhisperId,
  offlineWhisperManager,
  type BuiltinWhisperModelKey,
  type OfflineWhisperStatusSnapshot,
} from '../audio/offlineWhisperClient.ts';
import type { DesktopAudioSource } from '../desktopBridge.ts';

export interface TranscriptSegmentMeta {
  startMs?: number;
  endMs?: number;
  engineId?: string;
  confidence?: number;
  latencyMs?: number;
}

export type VoiceEngineType =
  | 'auto_online'
  | 'gemini-transcribe-live-1'
  | 'gemini-3.5-transcribe-live'
  | 'gemini-4-live'
  | 'gemini-4-live-translate'
  | 'gemini-3.5-transcribe'
  | 'gemini-helium'
  | 'gemini-3.5-flash-lite'
  | 'deepgram-nova'
  | 'assemblyai-streaming'
  | 'groq-whisper'
  | 'cloudflare-whisper'
  | 'mistral-voxtral'
  | 'openai-whisper'
  | 'azure-ai-speech'
  | 'instant_local'
  | 'offline_whisper_wasm'
  | 'local_whisper';

const ONLINE_STREAM_ENGINES = new Set<VoiceEngineType>([
  'gemini-transcribe-live-1',
  'gemini-3.5-transcribe-live',
  'gemini-4-live',
  'gemini-4-live-translate',
]);

const ONLINE_CHUNK_ENGINES = new Set<VoiceEngineType>([
  'gemini-3.5-transcribe',
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'deepgram-nova',
  'assemblyai-streaming',
  'groq-whisper',
  'cloudflare-whisper',
  'mistral-voxtral',
  'openai-whisper',
  'azure-ai-speech',
]);

const ONLINE_FAILOVER_ORDER: VoiceEngineType[] = [
  'gemini-transcribe-live-1',
  'gemini-3.5-transcribe-live',
  'deepgram-nova',
  'gemini-4-live',
  'gemini-4-live-translate',
  'groq-whisper',
  'cloudflare-whisper',
  'mistral-voxtral',
  'assemblyai-streaming',
  'gemini-3.5-transcribe',
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'openai-whisper',
  'azure-ai-speech',
];

const ONLINE_MODEL_IDS = new Set<string>([
  'gemini-transcribe-live-1',
  'gemini-3.5-transcribe-live',
  'gemini-4-live',
  'gemini-4-live-translate',
  'gemini-3.5-transcribe',
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'deepgram-nova',
  'assemblyai-streaming',
  'groq-whisper',
  'cloudflare-whisper',
  'mistral-voxtral',
  'openai-whisper',
  'azure-ai-speech',
]);

const ENGINE_LABELS: Record<VoiceEngineType, string> = {
  auto_online: 'Cloud STT Auto-Failover',
  'gemini-transcribe-live-1': 'Gemini Transcribe Live 1',
  'gemini-3.5-transcribe-live': 'Gemini 3.5 Live STT',
  'gemini-4-live': 'Gemini 4 Live',
  'gemini-4-live-translate': 'Gemini 4 Live Translate',
  'gemini-3.5-transcribe': 'Gemini 3.5 Transcribe',
  'gemini-helium': 'Gemini Flash (Helium)',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
  'deepgram-nova': 'Deepgram Nova-3',
  'assemblyai-streaming': 'AssemblyAI Universal',
  'groq-whisper': 'Groq Whisper V3 Turbo',
  'cloudflare-whisper': 'Cloudflare Workers AI',
  'mistral-voxtral': 'Mistral Voxtral',
  'openai-whisper': 'OpenAI Whisper',
  'azure-ai-speech': 'Azure AI Speech',
  instant_local: 'Lightweight Offline Fallback',
  offline_whisper_wasm: 'OpenAI Whisper (Offline)',
  local_whisper: 'Lightweight Offline Fallback',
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
const VAD_SPEECH_RMS = 0.0045;
const VAD_STALL_RMS = 0.018;
const VAD_SILENCE_MS = 550;
const VAD_MAX_CHUNK_SAMPLES = Math.floor(SAMPLE_RATE * 3.2);
const WHISPER_LOCAL_SILENCE_MS = 260;
const WHISPER_LOCAL_MAX_CHUNK_SAMPLES = Math.floor(SAMPLE_RATE * 1.4);
const WHISPER_LOCAL_MAX_QUEUE_SAMPLES = Math.floor(SAMPLE_RATE * 2.8);
const VAD_MIN_CHUNK_SAMPLES = Math.floor(SAMPLE_RATE * 0.35);
const WS_MAX_BUFFERED_BYTES = 512 * 1024;
const ONLINE_LAG_TAKEOVER_MS = 3_000;
const CHUNK_LAG_TAKEOVER_MS = 9_000;
const SPEECH_STALL_FAILOVER_MS = 22_000;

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
  if (engineMode === 'offline') return 'offline_whisper_wasm';
  if (!selectedLiveModel || selectedLiveModel === 'auto') return 'auto_online';
  if (
    isBuiltinOfflineWhisperId(selectedLiveModel) ||
    selectedLiveModel === 'local-phonetic-dtw' ||
    selectedLiveModel === 'local_whisper'
  ) {
    return 'offline_whisper_wasm';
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
  const [offlineSttModels, setOfflineSttModels] = useState<OfflineModelRegistryEntry[]>([]);
  const [selectedOfflineModelId, setSelectedOfflineModelId] = useState<string>(() => {
    if (selectedLiveModel && isBuiltinOfflineWhisperId(selectedLiveModel)) {
      return selectedLiveModel;
    }
    try {
      const saved = localStorage.getItem('gloryflow.selectedOfflineSttModelId') || '';
      return /^faster-whisper-base$/i.test(saved) ? '' : saved;
    } catch {
      return '';
    }
  });
  const selectedOfflineModelIdRef = useRef<string>(selectedOfflineModelId);
  selectedOfflineModelIdRef.current = selectedOfflineModelId;
  const offlineSttModelsRef = useRef<OfflineModelRegistryEntry[]>(offlineSttModels);
  offlineSttModelsRef.current = offlineSttModels;
  const [shadowOfflineLabel, setShadowOfflineLabel] = useState<string>('');
  const [showOfflineUploadDrawer, setShowOfflineUploadDrawer] = useState(false);
  const [customSttName, setCustomSttName] = useState('');
  const [uploadingSttProgress, setUploadingSttProgress] = useState<{ label: string; percent: number } | null>(null);
  const [sttUploadMsg, setSttUploadMsg] = useState<string | null>(null);
  const [sttUploadErr, setSttUploadErr] = useState<string | null>(null);
  const sttFilesInputRef = useRef<HTMLInputElement | null>(null);
  const sttFolderInputRef = useRef<HTMLInputElement | null>(null);
  const [activeEngineLabel, setActiveEngineLabel] = useState<string>('');
  const [hybridStatus, setHybridStatus] = useState<
    'idle' | 'offline_warmup' | 'online_active' | 'offline_takeover' | 'offline_only'
  >('idle');
  const [isStreaming, setIsStreaming] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const [autoGain] = useState(true);
  // Zero-re-render DOM refs for live audio meters & 14-band spectrum visualizer (avoids 18fps React reconciliations)
  const micLevelSpanRef = useRef<HTMLSpanElement | null>(null);
  const sysLevelSpanRef = useRef<HTMLSpanElement | null>(null);
  const clipBadgeRef = useRef<HTMLSpanElement | null>(null);
  const spectrumBarRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [micEnabled, setMicEnabled] = useState(true);
  const [systemAudioActive, setSystemAudioActive] = useState(false);
  const [systemAudioLabel, setSystemAudioLabel] = useState('');
  const [isAcquiringSystemAudio, setIsAcquiringSystemAudio] = useState(false);
  const [showSystemAudioDrawer, setShowSystemAudioDrawer] = useState(false);
  const [systemAudioBlockedByFrame, setSystemAudioBlockedByFrame] = useState(false);
  const [loopbackDeviceId, setLoopbackDeviceId] = useState('');
  const [mediaDeckUrl, setMediaDeckUrl] = useState<string | null>(null);
  const [mediaDeckName, setMediaDeckName] = useState('');
  const [mediaDeckKey, setMediaDeckKey] = useState(0);
  const [showDesktopSourcePicker, setShowDesktopSourcePicker] = useState(false);
  const [desktopSources, setDesktopSources] = useState<DesktopAudioSource[]>([]);
  const [loadingDesktopSources, setLoadingDesktopSources] = useState(false);
  const [desktopPickerTab, setDesktopPickerTab] = useState<'windows' | 'screens' | 'devices'>('windows');
  const [desktopSourceSearch, setDesktopSourceSearch] = useState('');
  const [desktopPickerError, setDesktopPickerError] = useState<string | null>(null);
  const selectedDesktopSourceLabelRef = useRef<string>('');
  const [interimText, setInterimText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showOfflineOffer, setShowOfflineOffer] = useState(false);
  const [failoverNote, setFailoverNote] = useState<string | null>(null);
  const [manualCue, setManualCue] = useState('');
  const [builtinWhisperStatus, setBuiltinWhisperStatus] = useState<OfflineWhisperStatusSnapshot>(() =>
    offlineWhisperManager.getState()
  );

  useEffect(() => {
    // If the user previously selected a built-in offline Whisper model, warm it from browser cache on load
    if (isBuiltinOfflineWhisperId(selectedOfflineModelIdRef.current)) {
      offlineWhisperManager.preload(selectedOfflineModelIdRef.current);
    }
    return offlineWhisperManager.subscribe((snap) => {
      setBuiltinWhisperStatus(snap);
      // As soon as local Whisper finishes warming up while listening, promote it to primary
      // while keeping the OS/Browser speech bridge silently feeding sub-150ms live interims for instant scripture cues!
      if (
        snap.status === 'ready' &&
        isStreamingRef.current &&
        activeEngineRef.current === 'offline_whisper_wasm'
      ) {
        const accelTag =
          snap.device === 'native' ? 'Local Native' : snap.device === 'webgpu' ? 'WebGPU' : 'WASM';
        const instantTag = offlineShieldActiveRef.current ? ' · Instant Cue' : '';
        setActiveEngineLabel(`${getBuiltinOfflineWhisperLabel(snap.modelKey)} · ${accelTag}${instantTag}`);
        setHybridStatus('offline_only');
        setFailoverNote(null);
      }
    });
  }, []);

  const hasDesktopWindowPicker = Boolean(
    typeof window !== 'undefined' && window.gloryflowDesktop?.getDesktopAudioSources
  );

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

  // Always-on Simultaneous Dual-Mode: Parallel Shadow Offline Whisper/Vosk + OS/Browser Speech
  const offlineShieldRecRef = useRef<BrowserSpeechRecognition | null>(null);
  const offlineShieldRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const offlineShieldOsUnsubRef = useRef<(() => void) | null>(null);
  const offlineShieldOsActiveRef = useRef(false);
  const offlineShieldActiveRef = useRef(false);
  const shadowWhisperWsRef = useRef<WebSocket | null>(null);
  const shadowWhisperReadyRef = useRef(false);
  const shadowWhisperRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shadowOfflineBufferRef = useRef<Array<{ text: string; atMs: number; engineId: string }>>([]);
  const shadowOfflineLastInterimRef = useRef<{ text: string; atMs: number }>({ text: '', atMs: 0 });
  const onlinePrimaryReadyRef = useRef(false);
  const onlineSpeechPendingSinceRef = useRef(0);
  const onlineReqStartedMsRef = useRef(0);
  const onlineDisconnectedSinceRef = useRef(0);
  const lagWatchdogTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onlineRecoveryTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sidecarWarmupTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sidecarWarmupProbeWsRef = useRef<WebSocket | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const mixerBusRef = useRef<GainNode | null>(null);
  const micGainRef = useRef<GainNode | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const systemGainRef = useRef<GainNode | null>(null);
  const systemAnalyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const systemSourceRef = useRef<MediaStreamAudioSourceNode | MediaElementAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const systemStreamRef = useRef<MediaStream | null>(null);
  const mediaDeckInputRef = useRef<HTMLInputElement | null>(null);
  const mediaDeckElRef = useRef<HTMLAudioElement | null>(null);
  const mediaDeckBoundElRef = useRef<HTMLAudioElement | null>(null);
  const mediaDeckSourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const micEnabledRef = useRef<boolean>(true);
  micEnabledRef.current = micEnabled;
  const systemAudioActiveRef = useRef<boolean>(false);
  systemAudioActiveRef.current = systemAudioActive;
  const watchdogTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const trackRecoveringRef = useRef(false);

  // VAD-chunked online HTTP & local offline Whisper STT state
  const vadPreRollRef = useRef<Int16Array[]>([]);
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
  const interimCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastInterimCommittedRef = useRef<string>('');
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
        engineMode === 'offline'
          ? 'offline_whisper_wasm'
          : mapSelectedModelToEngine(engineMode, selectedLiveModel);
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

  // Sync voice engine if Live Audio Intelligence / A1 Transcription model is changed in Settings or 3-Agent Bar
  useEffect(() => {
    if (prevSelectedLiveModelRef.current !== selectedLiveModel) {
      prevSelectedLiveModelRef.current = selectedLiveModel;
      let offlineVariantChanged = false;
      if (selectedLiveModel && isBuiltinOfflineWhisperId(selectedLiveModel)) {
        if (selectedOfflineModelIdRef.current !== selectedLiveModel) {
          offlineVariantChanged = true;
        }
        setSelectedOfflineModelId(selectedLiveModel);
        selectedOfflineModelIdRef.current = selectedLiveModel;
        try {
          localStorage.setItem('gloryflow.selectedOfflineSttModelId', selectedLiveModel);
        } catch {
          // ignore storage errors
        }
        offlineWhisperManager.preload(selectedLiveModel);
      }
      const mapped = mapSelectedModelToEngine(engineModeRef.current, selectedLiveModel);
      if (mapped !== voiceEngineRef.current || offlineVariantChanged) {
        setVoiceEngine(mapped);
        voiceEngineRef.current = mapped;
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

  async function refreshOfflineSttRegistry() {
    try {
      const resp = await fetch('/api/ai/models/registry');
      if (!resp.ok) return;
      const json = (await resp.json()) as { models?: OfflineModelRegistryEntry[] };
      if (!Array.isArray(json.models)) return;
      const localStt = json.models.filter(
        (m) => m.type === 'stt' && !ONLINE_MODEL_IDS.has(m.id)
      );
      setOfflineSttModels(localStt);
      // If user hasn't explicitly chosen one yet, prefer an installed primary offline STT model
      const curId = selectedOfflineModelIdRef.current;
      if (!localStt.some((m) => m.id === curId) && localStt.length > 0) {
        const best =
          localStt.find((m) => m.role === 'primary' && (m.installedFilesCount || 0) > 0) ||
          localStt.find((m) => (m.installedFilesCount || 0) > 0) ||
          localStt.find((m) => m.id === 'windows-os-speech') ||
          localStt[0];
        if (best) setSelectedOfflineModelId(best.id);
      }
    } catch {
      // ignore transient fetch errors
    }
  }

  useEffect(() => {
    void refreshOfflineSttRegistry();
    const onModelsUpdated = () => void refreshOfflineSttRegistry();
    window.addEventListener('gloryflow:models-updated', onModelsUpdated);
    return () => {
      window.removeEventListener('gloryflow:models-updated', onModelsUpdated);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function isEngineConfigured(eng: VoiceEngineType): boolean {
    if (
      eng === 'auto_online' ||
      eng === 'instant_local' ||
      eng === 'offline_whisper_wasm' ||
      eng === 'local_whisper'
    ) {
      return true;
    }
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

    if (payload.kind === 'heartbeat' || payload.kind === 'buffer') {
      void fetch('/api/stt/standby/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: payload.activeEngine,
          bufferDurationSec: payload.bufferDurationSec,
          receivedTranscript: payload.kind === 'heartbeat',
        }),
      }).catch(() => {});
    }
  }

  function flushTranscriptBuffer() {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const raw = finalBufferRef.current.trim();
    finalBufferRef.current = '';
    const hasExplicitScriptureCue = /\b(?:\d{1,3}\s*[:\s]\s*\d{1,3}|chapter\s+\w+\s*,?\s*(?:from\s+)?verse\s+\w+)\b/i.test(raw);
    const dedupedRaw = deduplicateOverlapText(lastTailWordsRef.current, raw);
    const text = dedupedRaw || (hasExplicitScriptureCue ? raw : '');
    if (text && !isDuplicateRecent(text)) {
      lastDispatchedRef.current = { text, at: Date.now() };
      lastTailWordsRef.current = `${lastTailWordsRef.current} ${text}`.trim().split(/\s+/).slice(-40).join(' ');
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
        lastTailWordsRef.current = `${lastTailWordsRef.current} ${deduped}`.trim().split(/\s+/).slice(-40).join(' ');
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
      /\b(?:next\s+(?:verse|stanza)|previous\s+(?:verse|stanza)|stanza\s+\w+|refrain|chorus|hymn(?:[\s-]*book|al)?\s+(?:number\s+)?\w+|ss&s\s+\w+|s\.?\s*s\.?\s*(?:&|and)\s*s\.?\s+\w+|s\.?\s*(?:&|and)\s*s\.?\s+\w+|(?:sacred\s+)?songs?\s+(?:and|on|&)\s+solos?'?s?\s*\w*|baptist\s+(?:hymn(?:al|\s*book)?\s+)?\w+|methodist\s+(?:hymn(?:al|\s*book)?\s+)?\w+|advent\s+(?:hymn(?:al|\s*book)?\s+)?\w+|redemption\s+(?:hymn(?:al|\s*book)?\s+)?\w+|anglican\s+(?:hymn(?:al|\s*book)?\s+)?\w+|sankey\s+\w+|christ\s+in\s+song\s+\w+)\b/i.test(
        finalBufferRef.current
      ) ||
      finalBufferRef.current.split(/\s+/).length >= 7;

    if (looksComplete) {
      flushTranscriptBuffer();
    } else {
      flushTimerRef.current = setTimeout(flushTranscriptBuffer, 180);
    }
  }

  function commitUnfinalizedInterimIfNeeded() {
    if (interimCommitTimerRef.current) {
      clearTimeout(interimCommitTimerRef.current);
      interimCommitTimerRef.current = null;
    }
    // When local OpenAI Whisper is ready, let Whisper commit final transcript lines (every ~1.4s)
    // so Turbo Instant Cue interims never create duplicate final entries.
    if (
      activeEngineRef.current === 'offline_whisper_wasm' &&
      offlineWhisperManager.getState().status === 'ready'
    ) {
      return;
    }
    const latest = latestInterimRef.current.trim();
    if (!latest || latest.split(/\s+/).length < 4) return;
    const prevCommitted = lastInterimCommittedRef.current;
    const delta = prevCommitted
      ? deduplicateOverlapText(prevCommitted, latest)
      : latest;
    if (delta && delta.split(/\s+/).length >= 3) {
      lastInterimCommittedRef.current = latest;
      queueFinalFragment(delta, undefined, { engineId: activeEngineRef.current });
    }
  }

  function emitLiveInterim(interim: string) {
    const clean = interim.trim();
    latestInterimRef.current = clean;
    if (!clean) {
      if (interimCommitTimerRef.current) {
        clearTimeout(interimCommitTimerRef.current);
        interimCommitTimerRef.current = null;
      }
      lastInterimCommittedRef.current = '';
      onInterimRef.current?.('', activeChannelRef.current, false);
      return;
    }
    activeSpeechMsRef.current = 0;

    // Continuous-speech safety net: if an STT engine streams long stretches of interim text
    // without emitting a `final` boundary (common during rapid preaching), auto-commit ONLY
    // newly spoken deltas into the full instant + deep Bible detection pipeline every ~2.8s or 14+ new words.
    const uncommittedDelta = lastInterimCommittedRef.current
      ? deduplicateOverlapText(lastInterimCommittedRef.current, clean)
      : clean;
    const uncommittedWords = uncommittedDelta ? uncommittedDelta.split(/\s+/).filter(Boolean).length : 0;
    if (uncommittedWords >= 14) {
      commitUnfinalizedInterimIfNeeded();
    } else if (uncommittedWords >= 4 && !interimCommitTimerRef.current) {
      interimCommitTimerRef.current = setTimeout(() => {
        commitUnfinalizedInterimIfNeeded();
      }, 2_800);
    }

    // For very long cumulative interim strings (>24 words), analyze the fresh trailing window
    // so old scripture references from 30s ago never drown out newly spoken quotes or paraphrases.
    const cleanWords = clean.split(/\s+/).filter(Boolean);
    const interimForCueCheck =
      cleanWords.length > 24
        ? (uncommittedDelta && uncommittedWords >= 5
            ? uncommittedDelta.split(/\s+/).slice(-24).join(' ')
            : cleanWords.slice(-24).join(' '))
        : clean;

    const now = Date.now();
    const isUrgentCue =
      /\b(?:\d+:\d+|chapter\s+\w+|verse\s+\w+|next\s+(?:verse|stanza)|previous\s+(?:verse|stanza)|stanza\s+\w+|genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|samuel|kings|chronicles|psalms?|proverbs?|isaiah|jeremiah|ezekiel|daniel|matthew|mark|luke|john|acts|romans|corinthians|galatians|ephesians|philippians|colossians|thessalonians|timothy|hebrews|james|peter|revelation|hymn(?:[\s-]*book|al)?|ss&s|s\.?\s*(?:&|and)\s*s|sacred\s+songs|songs?\s+(?:and|on|&)\s+solos?|baptist\s+hymn|methodist\s+hymn|advent\s+hymn|redemption\s+hymn|sankey|christ\s+in\s+song|blackout|unblank)\b/i.test(
        interimForCueCheck
      );
    const elapsed = now - lastInterimSentRef.current.at;
    const isDifferent = interimForCueCheck !== lastInterimSentRef.current.text;

    if (interimForCueCheck.length >= 4 && isDifferent && (isUrgentCue || elapsed >= 120)) {
      if (interimThrottleTimerRef.current) {
        clearTimeout(interimThrottleTimerRef.current);
        interimThrottleTimerRef.current = null;
      }
      lastInterimSentRef.current = { text: interimForCueCheck, at: now };
      onInterimRef.current?.(interimForCueCheck, activeChannelRef.current, true);
      return;
    }

    onInterimRef.current?.(clean, activeChannelRef.current, false);
    if (interimForCueCheck.length >= 4 && isDifferent && !interimThrottleTimerRef.current) {
      const waitMs = Math.max(25, 120 - elapsed);
      interimThrottleTimerRef.current = setTimeout(() => {
        interimThrottleTimerRef.current = null;
        const latest = latestInterimRef.current;
        const latestWords = latest.split(/\s+/).filter(Boolean);
        const latestSlice = latestWords.length > 24 ? latestWords.slice(-24).join(' ') : latest;
        if (latestSlice && latestSlice !== lastInterimSentRef.current.text) {
          lastInterimSentRef.current = { text: latestSlice, at: Date.now() };
          onInterimRef.current?.(latestSlice, activeChannelRef.current, true);
        }
      }, waitMs);
    }
  }

  function stopSidecarWarmupProbe() {
    if (sidecarWarmupTimerRef.current) {
      clearInterval(sidecarWarmupTimerRef.current);
      sidecarWarmupTimerRef.current = null;
    }
    if (sidecarWarmupProbeWsRef.current) {
      const probe = sidecarWarmupProbeWsRef.current;
      sidecarWarmupProbeWsRef.current = null;
      try {
        probe.onopen = null;
        probe.onmessage = null;
        probe.onerror = null;
        probe.onclose = null;
        probe.close();
      } catch {
        // ignore
      }
    }
  }

  function startSidecarWarmupProbe(_token: number) {
    // Cloud-first architecture: heavy local Whisper sidecars are removed to guarantee zero lag.
    stopSidecarWarmupProbe();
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
    vadPreRollRef.current = [];
    vadChunksRef.current = [];
    vadSamplesRef.current = 0;
    vadSpeakingRef.current = false;
    vadQueuedRef.current = null;
    vadInFlightRef.current = false;
    setWsConnected(false);
  }

  function stopOfflineShield() {
    offlineShieldActiveRef.current = false;
    shadowWhisperReadyRef.current = false;
    shadowOfflineBufferRef.current = [];
    shadowOfflineLastInterimRef.current = { text: '', atMs: 0 };
    setShadowOfflineLabel('');
    if (shadowWhisperRetryTimerRef.current) {
      clearTimeout(shadowWhisperRetryTimerRef.current);
      shadowWhisperRetryTimerRef.current = null;
    }
    if (shadowWhisperWsRef.current) {
      const sws = shadowWhisperWsRef.current;
      shadowWhisperWsRef.current = null;
      try {
        sws.onopen = null;
        sws.onmessage = null;
        sws.onerror = null;
        sws.onclose = null;
        sws.close();
      } catch {
        // ignore
      }
    }
    if (offlineShieldRestartTimerRef.current) {
      clearTimeout(offlineShieldRestartTimerRef.current);
      offlineShieldRestartTimerRef.current = null;
    }
    if (offlineShieldOsUnsubRef.current) {
      try {
        offlineShieldOsUnsubRef.current();
      } catch {
        // ignore
      }
      offlineShieldOsUnsubRef.current = null;
    }
    if (offlineShieldOsActiveRef.current) {
      offlineShieldOsActiveRef.current = false;
      void window.gloryflowDesktop?.stopOsSpeech?.().catch(() => {});
    }
    if (offlineShieldRecRef.current) {
      const rec = offlineShieldRecRef.current;
      offlineShieldRecRef.current = null;
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop();
      } catch {
        // ignore
      }
    }
  }

  function handleShadowOfflineInterim(text: string) {
    const interim = text.trim();
    if (!interim) return;
    shadowOfflineLastInterimRef.current = { text: interim, atMs: Date.now() };
    // In Offline Whisper mode, ALWAYS forward sub-150ms live interims so scripture cues project before the sentence ends!
    const isLocalWhisperTurbo = activeEngineRef.current === 'offline_whisper_wasm';
    if (onlinePrimaryReadyRef.current && !isLocalWhisperTurbo) return;
    setInterimText(interim);
    emitLiveInterim(interim);
  }

  function handleShadowOfflineFinal(text: string, engineId: string) {
    const clean = text.trim();
    if (!clean) return;
    const now = Date.now();
    shadowOfflineLastInterimRef.current = { text: '', atMs: 0 };
    // Once local OpenAI Whisper is ready, let Whisper emit the accurate final transcript (avoid duplicate lines)
    // while still running an instant scripture cue check on this completed phrase.
    if (
      activeEngineRef.current === 'offline_whisper_wasm' &&
      offlineWhisperManager.getState().status === 'ready'
    ) {
      emitLiveInterim(clean);
      return;
    }
    if (onlinePrimaryReadyRef.current) {
      // Buffer silently for instant zero-gap flush if Online glitches/lags within the next few seconds
      shadowOfflineBufferRef.current.push({ text: clean, atMs: now, engineId });
      const cutoff = now - 8_000;
      shadowOfflineBufferRef.current = shadowOfflineBufferRef.current.filter((item) => item.atMs >= cutoff);
      return;
    }
    setInterimText('');
    emitLiveInterim('');
    queueFinalFragment(clean, undefined, { engineId });
  }

  function flushRecentShadowOfflineTranscripts() {
    const now = Date.now();
    const recent = shadowOfflineBufferRef.current.filter((item) => now - item.atMs <= 3_800);
    shadowOfflineBufferRef.current = [];
    for (const item of recent) {
      const deduped = deduplicateOverlapText(lastTailWordsRef.current, item.text);
      if (deduped && deduped.length >= 2) {
        queueFinalFragment(deduped, undefined, { engineId: item.engineId });
      }
    }
    const lastInt = shadowOfflineLastInterimRef.current;
    if (lastInt.text && now - lastInt.atMs <= 2_500) {
      setInterimText(lastInt.text);
      emitLiveInterim(lastInt.text);
    }
  }

  function syncShadowWhisperMode(isShadowStandby: boolean) {
    const sws = shadowWhisperWsRef.current;
    if (!sws || sws.readyState !== WebSocket.OPEN) return;
    try {
      sws.send(JSON.stringify({ type: 'config', shadowMode: isShadowStandby }));
    } catch {
      // ignore transient socket errors
    }
  }

  function startShadowWhisperConnection(_token: number, _attempt = 0) {
    // Cloud-first architecture: do not run continuous heavy local Whisper shadow sidecars.
    shadowWhisperReadyRef.current = false;
  }

  function startOfflineShield(token: number): boolean {
    if (!isStreamingRef.current || token !== sessionTokenRef.current) return false;

    // 1. Always try connecting the local Offline Whisper/Vosk sidecar in parallel shadow mode
    // (works with BOTH Mic AND System Audio, even when Mic is OFF!)
    startShadowWhisperConnection(token);

    if (offlineShieldActiveRef.current) return true;
    if (!micEnabledRef.current) {
      // Even with Mic OFF, shadow Whisper WebSocket handles System Audio in parallel
      return true;
    }

    const desktopBridge = typeof window !== 'undefined' ? window.gloryflowDesktop : undefined;
    if (desktopBridge?.startOsSpeech && desktopBridge?.onOsSpeechEvent) {
      offlineShieldActiveRef.current = true;
      offlineShieldOsActiveRef.current = true;
      setShadowOfflineLabel((prev) => prev || 'Windows OS Speech');
      offlineShieldOsUnsubRef.current = desktopBridge.onOsSpeechEvent((ev) => {
        if (!isStreamingRef.current || token !== sessionTokenRef.current || !offlineShieldActiveRef.current) {
          return;
        }
        // If local Whisper/Vosk shadow is already loaded & running, let it lead so we don't duplicate
        if (shadowWhisperReadyRef.current) return;
        if (ev.type === 'interim' && ev.text) {
          handleShadowOfflineInterim(ev.text);
        } else if (ev.type === 'final' && ev.text) {
          handleShadowOfflineFinal(ev.text, 'offline-os-shield');
        }
      });
      void desktopBridge.startOsSpeech().catch(() => {
        offlineShieldActiveRef.current = false;
        offlineShieldOsActiveRef.current = false;
      });
      return true;
    }

    const SpeechRec =
      typeof window !== 'undefined'
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : undefined;
    if (!SpeechRec) return Boolean(shadowWhisperWsRef.current);

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    offlineShieldRecRef.current = rec;
    offlineShieldActiveRef.current = true;
    setShadowOfflineLabel((prev) => prev || 'Offline Speech');

    rec.onresult = (event) => {
      if (!isStreamingRef.current || token !== sessionTokenRef.current || !offlineShieldActiveRef.current) {
        return;
      }
      if (shadowWhisperReadyRef.current) return;
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript?.trim() || '';
        if (!transcript) continue;
        if (res.isFinal) {
          handleShadowOfflineFinal(transcript, 'offline-browser-shield');
        } else {
          interimChunk = `${interimChunk} ${transcript}`.trim();
        }
      }
      if (interimChunk) {
        handleShadowOfflineInterim(interimChunk);
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        offlineShieldActiveRef.current = false;
      }
    };

    rec.onend = () => {
      if (
        !isStreamingRef.current ||
        token !== sessionTokenRef.current ||
        !offlineShieldActiveRef.current ||
        offlineShieldRecRef.current !== rec
      ) {
        return;
      }
      offlineShieldRestartTimerRef.current = setTimeout(() => {
        if (
          !isStreamingRef.current ||
          token !== sessionTokenRef.current ||
          !offlineShieldActiveRef.current ||
          offlineShieldRecRef.current !== rec
        ) {
          return;
        }
        try {
          rec.start();
        } catch {
          // ignore restart race
        }
      }, 260);
    };

    try {
      rec.start();
      return true;
    } catch {
      offlineShieldActiveRef.current = false;
      offlineShieldRecRef.current = null;
      return Boolean(shadowWhisperWsRef.current);
    }
  }

  function promoteOnlineReady(engine: VoiceEngineType, labelOverride?: string) {
    if (!isStreamingRef.current) return;
    const wasOfflineTakingOver = !onlinePrimaryReadyRef.current;
    onlinePrimaryReadyRef.current = true;
    onlineSpeechPendingSinceRef.current = 0;
    onlineDisconnectedSinceRef.current = 0;
    // Put parallel offline sidecar into low-CPU shadow standby (commits on pauses, skips 4.5x/s interims)
    syncShadowWhisperMode(true);
    // Clear hidden shadow buffer on promote so already-spoken words won't replay later
    shadowOfflineBufferRef.current = [];
    setWsConnected(true);
    setErrorMsg(null);
    setShowOfflineOffer(false);
    const label = labelOverride || ENGINE_LABELS[engine] || engine;
    setActiveEngineLabel(label);
    setHybridStatus('online_active');
    if (wasOfflineTakingOver) {
      setFailoverNote(
        `Online priority active (${label}) — Offline engine running silently in parallel for instant takeover.`
      );
    }
  }

  function triggerOfflineLagTakeover(token: number, reason: string) {
    if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
    const alreadyTakenOver = !onlinePrimaryReadyRef.current && hybridStatus === 'offline_takeover';
    onlinePrimaryReadyRef.current = false;
    onlineSpeechPendingSinceRef.current = 0;
    const shieldStarted = startOfflineShield(token);
    // Wake parallel offline sidecar into full live interim mode immediately
    syncShadowWhisperMode(false);
    setHybridStatus('offline_takeover');
    setWsConnected(true);
    // Immediately flush any words captured by the parallel shadow offline engine during the glitch!
    flushRecentShadowOfflineTranscripts();
    if (!alreadyTakenOver) {
      setFailoverNote(
        shieldStarted
          ? `Online paused (${reason}) — parallel Offline transcription is now live on screen. Online will resume automatically once ready.`
          : `Online paused (${reason}) — keeping capture alive while online reconnects.`
      );
    }
  }

  function handleAllOnlineExhausted(reason: string) {
    // Keep Auto-Listen alive via the instant offline shield while probing for online recovery!
    const token = sessionTokenRef.current;
    if (isStreamingRef.current && startOfflineShield(token)) {
      onlinePrimaryReadyRef.current = false;
      syncShadowWhisperMode(false);
      setHybridStatus('offline_takeover');
      setWsConnected(true);
      setActiveEngineLabel('Offline Speech (Auto-Takeover)');
      setFailoverNote(
        `${reason} Offline model took over automatically — will switch back once an online model is ready.`
      );
      if (!onlineRecoveryTimerRef.current) {
        onlineRecoveryTimerRef.current = setInterval(() => {
          if (!isStreamingRef.current || token !== sessionTokenRef.current) {
            if (onlineRecoveryTimerRef.current) {
              clearInterval(onlineRecoveryTimerRef.current);
              onlineRecoveryTimerRef.current = null;
            }
            return;
          }
          const recovered = pickNextOnlineEngine();
          if (recovered) {
            if (onlineRecoveryTimerRef.current) {
              clearInterval(onlineRecoveryTimerRef.current);
              onlineRecoveryTimerRef.current = null;
            }
            attachTransport(recovered, token);
          }
        }, 12_000);
      }
      return;
    }
    stopCapture();
    setErrorMsg(
      `${reason} Retry shortly, or switch to Offline Mode manually.`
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
      10_000
    );
    const bufStats = rollingBufferRef.current.getStats();
    const classifiedReason = reason.toLowerCase().includes('timeout')
      ? 'timeout'
      : reason.toLowerCase().includes('no transcript')
      ? 'no_transcript_progress'
      : reason.toLowerCase().includes('session')
      ? 'session_expired'
      : reason.toLowerCase().includes('401') || reason.toLowerCase().includes('key')
      ? 'auth_failure'
      : reason.toLowerCase().includes('429') || reason.toLowerCase().includes('rate')
      ? 'rate_limited'
      : 'websocket_disconnect';

    // Notify Hot-Standby Orchestrator to execute 13-step promotion & replenish standby pool
    void fetch('/api/stt/standby/failover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        failedProviderId: failedEngine,
        reason: classifiedReason,
        detail: reason,
        bufferedAudioSec: bufStats.durationSec,
      }),
    }).catch(() => {});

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
      `Hot-Standby Failover: ${ENGINE_LABELS[failedEngine]} → ${ENGINE_LABELS[next]} (${reason})${
        replayWin.merged.length >= VAD_MIN_CHUNK_SAMPLES ? ' · replaying rolling audio buffer.' : '.'
      }`
    );
    closeTransportOnly();
    if (ONLINE_STREAM_ENGINES.has(next)) {
      pendingOnlineReplayRef.current =
        replayWin.merged.length >= VAD_MIN_CHUNK_SAMPLES ? replayWin.merged : null;
      attachTransport(next, sessionTokenRef.current);
    } else if (next === 'deepgram-nova') {
      // Claim genuine pre-warmed Deepgram Hot-Standby WebSocket with zero cold-start & replay buffer
      pendingOnlineReplayRef.current =
        replayWin.merged.length >= VAD_MIN_CHUNK_SAMPLES ? replayWin.merged : null;
      activeEngineRef.current = next;
      setActiveEngineLabel(`${ENGINE_LABELS[next]} (Hot Standby)`);
      connectWebSocketEngine(next, sessionTokenRef.current, 0);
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
      if (!isReplay) {
        const prev = vadQueuedRef.current;
        const maxQueued =
          activeEngineRef.current === 'offline_whisper_wasm'
            ? WHISPER_LOCAL_MAX_QUEUE_SAMPLES
            : SAMPLE_RATE * 6;
        if (prev && prev.length > 0) {
          const totalLen = Math.min(maxQueued, prev.length + samples.length);
          const merged = new Int16Array(totalLen);
          const prevKeep = Math.max(0, totalLen - samples.length);
          if (prevKeep > 0) merged.set(prev.subarray(prev.length - prevKeep), 0);
          merged.set(samples.subarray(0, totalLen - prevKeep), prevKeep);
          vadQueuedRef.current = merged;
        } else {
          vadQueuedRef.current =
            samples.length > maxQueued ? samples.subarray(samples.length - maxQueued) : samples;
        }
      }
      return;
    }
    const engine = activeEngineRef.current;
    const isLocalWhisperWasm = engine === 'offline_whisper_wasm';
    if (!ONLINE_CHUNK_ENGINES.has(engine) && !isLocalWhisperWasm) return;

    vadInFlightRef.current = true;
    const reqStartedAt = Date.now();
    if (!isLocalWhisperWasm) {
      onlineReqStartedMsRef.current = reqStartedAt;
    }
    const chunkEndMs = rollingBufferRef.current.getStats().lastAudioMs;

    if (isLocalWhisperWasm) {
      const modelKey: BuiltinWhisperModelKey = isBuiltinOfflineWhisperId(selectedOfflineModelIdRef.current)
        ? selectedOfflineModelIdRef.current
        : 'builtin-whisper-tiny-en';
      // While Whisper is still downloading/compiling on first run, let the instant OS Speech bridge handle live speech
      const curState = offlineWhisperManager.getState();
      if (curState.status !== 'ready' || curState.modelKey !== modelKey) {
        vadInFlightRef.current = false;
        return;
      }
      try {
        const result = await offlineWhisperManager.transcribePcm16(
          samples,
          modelKey,
          (partialText) => {
            if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
            setInterimText(partialText);
            emitLiveInterim(partialText);
          }
        );
        if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
        setWsConnected(true);
        setErrorMsg(null);
        activeSpeechMsRef.current = 0;
        const accelTag =
          result.device === 'native' ? 'Local Native' : result.device === 'webgpu' ? 'WebGPU' : 'WASM';
        const instantTag = offlineShieldActiveRef.current ? ' · Instant Cue' : '';
        setActiveEngineLabel(`${getBuiltinOfflineWhisperLabel(modelKey)} · ${accelTag}${instantTag}`);
        if (result.text && result.text.trim()) {
          setInterimText('');
          emitLiveInterim('');
          queueFinalFragment(result.text.trim(), undefined, {
            engineId: modelKey,
            endMs: chunkEndMs || undefined,
            latencyMs: result.latencyMs,
          });
        }
      } catch (err) {
        if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
        setErrorMsg(
          `Offline OpenAI Whisper error: ${err instanceof Error ? err.message : 'Unable to transcribe locally.'}`
        );
      } finally {
        vadInFlightRef.current = false;
        const queued = vadQueuedRef.current;
        vadQueuedRef.current = null;
        if (queued && isStreamingRef.current && token === sessionTokenRef.current) {
          void dispatchVadChunk(queued, token);
        }
      }
      return;
    }

    const controller = new AbortController();
    chunkAbortRef.current = controller;
    const timer = setTimeout(() => controller.abort(), 16_000);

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
          const wsAlt = (['gemini-transcribe-live-1', 'gemini-3.5-transcribe-live', 'gemini-4-live', 'gemini-4-live-translate'] as VoiceEngineType[]).find(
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
      activeSpeechMsRef.current = 0;
      onlineSpeechPendingSinceRef.current = 0;
      onlineReqStartedMsRef.current = 0;
      if (data.providerUsed) {
        setActiveEngineLabel(data.providerUsed);
      }
      // Promote chunked online engine as active on any healthy HTTP 200 response so it never sticks in Offline Warm-Up
      promoteOnlineReady(engine, data.providerUsed || ENGINE_LABELS[engine]);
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
      onlineReqStartedMsRef.current = 0;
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
        : engine === 'deepgram-nova'
        ? `${wsProto}//${window.location.host}/ws/hot-standby?provider=deepgram-nova3`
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
    const connectLimitMs = engine === 'local_whisper' ? 2_200 : 16_000;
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
        const hasOsOrWebSpeech = Boolean(
          (typeof window !== 'undefined' && window.gloryflowDesktop?.startOsSpeech) ||
            (typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition))
        );
        if (hasOsOrWebSpeech) {
          setFailoverNote(
            'Offline Whisper/Vosk model is warming up — transcribing immediately with built-in OS Speech and auto-switching once ready.'
          );
          closeTransportOnly();
          attachTransport('instant_local', token);
          startSidecarWarmupProbe(token);
        } else {
          setErrorMsg(
            'Offline Whisper/Vosk sidecar did not respond at ws://127.0.0.1:8765. Upload or download an offline STT model in Settings or verify the desktop sidecar is running.'
          );
        }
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
          model?: string;
          modelsLoaded?: boolean;
          loadingInBackground?: boolean;
        };
        if (msg.type === 'pong') {
          return;
        }
        if (msg.type === 'connected') {
          if (engine === 'local_whisper' && msg.modelsLoaded === false && !msg.loadingInBackground) {
            switchedAway = true;
            try {
              ws.close(1000, 'no_local_model');
            } catch {
              // ignore
            }
            const hasOsOrWebSpeech = Boolean(
              (typeof window !== 'undefined' && window.gloryflowDesktop?.startOsSpeech) ||
                (typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition))
            );
            if (hasOsOrWebSpeech) {
              setFailoverNote(
                'Selected offline model files are not installed yet — listening immediately with built-in OS Speech. Upload your model files in Settings to activate Whisper/Vosk.'
              );
              closeTransportOnly();
              attachTransport('instant_local', token);
              return;
            }
            setErrorMsg(
              'No offline Whisper or Vosk model files are installed yet. Upload or download a speech model in Settings.'
            );
            return;
          }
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
          if (engine === 'local_whisper') {
            stopSidecarWarmupProbe();
            const chosenEntry = offlineSttModelsRef.current.find(
              (m) => m.id === selectedOfflineModelIdRef.current
            );
            const activeLabel =
              chosenEntry?.name ||
              (msg.model?.startsWith('vosk:') ? 'Vosk Offline Speech' : ENGINE_LABELS.local_whisper);
            setActiveEngineLabel(activeLabel);
          }
          if (ONLINE_STREAM_ENGINES.has(engine)) {
            const connectedModel = msg.model as VoiceEngineType | undefined;
            if (connectedModel && ENGINE_LABELS[connectedModel]) {
              setActiveEngineLabel(ENGINE_LABELS[connectedModel]);
            }
            promoteOnlineReady(engine);
          }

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
        } else if (msg.type === 'session_expiring') {
          // Server detected approaching session limit (goAway or 8-min mark) — warm standby models early
          const msgExp = msg as { secondsRemaining?: number; model?: string; reason?: string };
          const secs = typeof msgExp.secondsRemaining === 'number' ? msgExp.secondsRemaining : 60;
          setFailoverNote(
            `Session limit approaching (~${secs}s left) — warming fresh ${ENGINE_LABELS[engine] || engine} & backup models in background…`
          );
          void fetch('/api/stt/standby/prewarm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ activeProviderId: 'gemini-live' }),
          }).catch(() => {});
        } else if (msg.type === 'status' && msg.message) {
          // Non-intrusive live transcription status update (e.g., Gemini backup model switch)
          setFailoverNote(msg.message);
        } else if (msg.type === 'session_rolled_over') {
          // Zero-gap rollover or seamless backup switch succeeded on server — keep live captions intact
          const msgRoll = msg as { model?: string; previousModel?: string; latencyMs?: number; message?: string };
          wsConnectedAtRef.current = Date.now();
          onlineDisconnectedSinceRef.current = 0;
          const rolledModel = msgRoll.model as VoiceEngineType | undefined;
          if (rolledModel && ENGINE_LABELS[rolledModel]) {
            setActiveEngineLabel(ENGINE_LABELS[rolledModel]);
          }
          setFailoverNote(
            msgRoll.message ||
              `Seamless zero-gap rollover to ${
                (rolledModel && ENGINE_LABELS[rolledModel]) || msgRoll.model || ENGINE_LABELS[engine]
              } complete${typeof msgRoll.latencyMs === 'number' ? ` (${msgRoll.latencyMs} ms)` : ''}.`
          );
        } else if (msg.type === 'session_expiring_failover') {
          // Replacement Gemini Live stream couldn't warm in time — switch cleanly BEFORE current stream drops
          switchedAway = true;
          try {
            ws.close(1000, 'proactive_failover');
          } catch {
            // ignore
          }
          failoverToAnotherOnline(
            engine,
            msg.message || 'session nearing timeout — switched early to backup model',
            60_000
          );
        } else if (msg.type === 'reconnect') {
          // Proactive Gemini Live session refresh or clean upstream recycle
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
          if (ONLINE_STREAM_ENGINES.has(engine)) {
            onlineSpeechPendingSinceRef.current = 0;
            if (!onlinePrimaryReadyRef.current) promoteOnlineReady(engine);
          }
          const interim = msg.text.trim();
          setInterimText(interim);
          emitLiveInterim(interim);
        } else if (msg.type === 'final' && msg.text) {
          if (ONLINE_STREAM_ENGINES.has(engine)) {
            onlineSpeechPendingSinceRef.current = 0;
            if (!onlinePrimaryReadyRef.current) promoteOnlineReady(engine);
          }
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
              // All Gemini endpoints share GEMINI_API_KEY
              markEngineCooldown('gemini-transcribe-live-1', 300_000);
              markEngineCooldown('gemini-3.5-transcribe-live', 300_000);
              markEngineCooldown('gemini-4-live', 300_000);
              markEngineCooldown('gemini-4-live-translate', 300_000);
              markEngineCooldown('gemini-3.5-transcribe', 300_000);
              markEngineCooldown('gemini-helium', 300_000);
              markEngineCooldown('gemini-3.5-flash-lite', 300_000);
            }
            failoverToAnotherOnline(engine, msg.message, isKey ? 300_000 : isQuota ? 180_000 : 90_000);
          } else if (engine === 'local_whisper' && msg.code === 'NO_LOCAL_WHISPER_MODEL') {
            switchedAway = true;
            const hasOsOrWebSpeech = Boolean(
              (typeof window !== 'undefined' && window.gloryflowDesktop?.startOsSpeech) ||
                (typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition))
            );
            if (hasOsOrWebSpeech) {
              setFailoverNote(msg.message);
              closeTransportOnly();
              attachTransport('instant_local', token);
            } else {
              setErrorMsg(msg.message);
            }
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

      if (ONLINE_STREAM_ENGINES.has(engine)) {
        if (!onlineDisconnectedSinceRef.current) {
          onlineDisconnectedSinceRef.current = Date.now();
        }
        // Immediately engage offline takeover on disconnect so zero speech is missed while reconnecting
        triggerOfflineLagTakeover(token, 'online stream reconnecting');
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
      if (engine === 'local_whisper' && !opened && nextAttempt >= 1) {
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
            fromEngine: selectedOfflineModelIdRef.current || 'faster-whisper-base',
            toEngine: 'windows-os-speech',
            reason: 'Offline Whisper/Vosk sidecar unreachable — activated instant OS/Browser speech engine',
            recoveredFromMs: replayWin.fromMs,
            replayedChunks: replayWin.chunks.length,
            bufferDurationSec: rollingBufferRef.current.getStats().durationSec,
            bufferChunkCount: rollingBufferRef.current.getStats().chunkCount,
          });
          setFailoverNote(
            'Offline Whisper/Vosk model is starting up — transcribing live immediately with built-in OS Speech and upgrading automatically once ready.'
          );
          closeTransportOnly();
          attachTransport('instant_local', token);
          startSidecarWarmupProbe(token);
          return;
        }
        setErrorMsg(
          'Reconnecting to Offline Whisper/Vosk sidecar at ws://127.0.0.1:8765… Make sure the desktop app (or desktop/whisper-sidecar.py) is running.'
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

    if (resolvedEngine === 'offline_whisper_wasm') {
      const modelKey: BuiltinWhisperModelKey = isBuiltinOfflineWhisperId(selectedOfflineModelIdRef.current)
        ? selectedOfflineModelIdRef.current
        : 'builtin-whisper-tiny-en';
      vadPreRollRef.current = [];
      vadChunksRef.current = [];
      vadSamplesRef.current = 0;
      vadSpeakingRef.current = false;
      setWsConnected(true);
      setErrorMsg(null);
      onlinePrimaryReadyRef.current = false;
      // Always start the instant OS/Browser Speech bridge alongside Whisper when mic is active:
      // • While Whisper loads: handles live interims + finals with 0ms startup wait.
      // • Once Whisper is ready: feeds <150ms live interims for instant scripture detection while Whisper produces accurate finals!
      const bridged = startOfflineShield(token);
      const st = offlineWhisperManager.getState();
      if (st.status === 'ready' && st.modelKey === modelKey) {
        const accelTag =
          st.device === 'native' ? 'Local Native' : st.device === 'webgpu' ? 'WebGPU' : 'WASM';
        const instantTag = bridged ? ' · Instant Cue' : '';
        setActiveEngineLabel(`${getBuiltinOfflineWhisperLabel(modelKey)} · ${accelTag}${instantTag}`);
        setHybridStatus('offline_only');
      } else {
        setActiveEngineLabel(
          bridged
            ? `Instant Speech → ${getBuiltinOfflineWhisperLabel(modelKey)}`
            : getBuiltinOfflineWhisperLabel(modelKey)
        );
        if (bridged) {
          setHybridStatus('offline_warmup');
          setFailoverNote(
            `Transcribing instantly with OS Speech while ${getBuiltinOfflineWhisperLabel(modelKey)} finishes warming up…`
          );
        }
        offlineWhisperManager.preload(modelKey);
      }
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

  async function acquireSystemAudioStream(): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error(
        'Browser Tab / System Audio sharing is unavailable in this browser. Use the Live Audio Deck or a Loopback Input Device below.'
      );
    }
    let displayStream: MediaStream;
    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
        systemAudio: 'include',
        selfBrowserSurface: 'exclude',
      } as DisplayMediaStreamOptions);
    } catch (firstErr) {
      const firstName = (firstErr as { name?: string })?.name || '';
      if (firstName === 'TypeError' || firstName === 'OverconstrainedError') {
        displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
      } else {
        throw firstErr;
      }
    }
    const audioTracks = displayStream.getAudioTracks();
    if (audioTracks.length === 0) {
      displayStream.getTracks().forEach((t) => t.stop());
      throw new Error(
        'No system/tab audio track was shared. In the browser picker, select a Tab or Entire Screen and tick "Also share tab/system audio".'
      );
    }
    // Disable video track rather than stopping it outright — stopping video kills the companion audio track in several Chromium builds.
    displayStream.getVideoTracks().forEach((vt) => {
      try {
        vt.enabled = false;
      } catch {
        // ignore
      }
    });
    return displayStream;
  }

  async function acquireLoopbackDeviceStream(deviceId: string): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Audio device capture is unavailable in this browser context.');
    }
    const constraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    };
    return await navigator.mediaDevices.getUserMedia({ audio: constraints });
  }

  function connectMediaDeckToMixer(
    audioEl: HTMLAudioElement,
    audioCtx: AudioContext,
    mixerBus: GainNode,
    label: string
  ) {
    disconnectSystemInput(false);
    let mediaSrc: MediaElementAudioSourceNode;
    if (mediaDeckBoundElRef.current === audioEl && mediaDeckSourceNodeRef.current) {
      mediaSrc = mediaDeckSourceNodeRef.current;
    } else {
      mediaSrc = audioCtx.createMediaElementSource(audioEl);
      mediaDeckBoundElRef.current = audioEl;
      mediaDeckSourceNodeRef.current = mediaSrc;
    }
    const sysGain = audioCtx.createGain();
    sysGain.gain.value = 1.15;
    const sysAnalyser = audioCtx.createAnalyser();
    sysAnalyser.fftSize = 256;
    mediaSrc.connect(sysGain);
    sysGain.connect(sysAnalyser);
    sysGain.connect(mixerBus);
    // Also route directly to speakers so the user hears the audio player cleanly while AI transcribes it!
    mediaSrc.connect(audioCtx.destination);
    systemSourceRef.current = mediaSrc;
    systemGainRef.current = sysGain;
    systemAnalyserRef.current = sysAnalyser;
    setSystemAudioLabel(label || 'Live Media Deck');
    setSystemAudioActive(true);
    systemAudioActiveRef.current = true;
  }

  function disconnectMicInput() {
    if (sourceRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch {
        // ignore
      }
      sourceRef.current = null;
    }
    if (micGainRef.current) {
      try {
        micGainRef.current.disconnect();
      } catch {
        // ignore
      }
      micGainRef.current = null;
    }
    micAnalyserRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      streamRef.current = null;
    }
    if (micLevelSpanRef.current) micLevelSpanRef.current.textContent = '0%';
  }

  function disconnectSystemInput(pauseDeck = true) {
    if (systemSourceRef.current) {
      try {
        systemSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      systemSourceRef.current = null;
    }
    if (systemGainRef.current) {
      try {
        systemGainRef.current.disconnect();
      } catch {
        // ignore
      }
      systemGainRef.current = null;
    }
    systemAnalyserRef.current = null;
    if (systemStreamRef.current) {
      systemStreamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      systemStreamRef.current = null;
    }
    if (pauseDeck && mediaDeckElRef.current && !mediaDeckElRef.current.paused) {
      try {
        mediaDeckElRef.current.pause();
      } catch {
        // ignore
      }
    }
    setSystemAudioActive(false);
    systemAudioActiveRef.current = false;
    setSystemAudioLabel('');
    selectedDesktopSourceLabelRef.current = '';
    if (sysLevelSpanRef.current) sysLevelSpanRef.current.textContent = '0%';
  }

  function connectMicToMixer(stream: MediaStream, audioCtx: AudioContext, mixerBus: GainNode, token: number) {
    disconnectMicInput();
    streamRef.current = stream;
    const track = stream.getAudioTracks()[0];
    if (track) {
      track.onended = () => {
        if (!isStreamingRef.current || token !== sessionTokenRef.current || !micEnabledRef.current || trackRecoveringRef.current) {
          return;
        }
        trackRecoveringRef.current = true;
        setFailoverNote('Microphone disconnected briefly — re-acquiring microphone…');
        void acquireMicStream(selectedDeviceIdRef.current)
          .then((newStream) => {
            trackRecoveringRef.current = false;
            if (!isStreamingRef.current || token !== sessionTokenRef.current || !micEnabledRef.current) {
              newStream.getTracks().forEach((t) => t.stop());
              return;
            }
            if (audioCtxRef.current && mixerBusRef.current) {
              connectMicToMixer(newStream, audioCtxRef.current, mixerBusRef.current, token);
              setFailoverNote('Microphone reconnected.');
            }
          })
          .catch(() => {
            trackRecoveringRef.current = false;
            if (systemStreamRef.current) {
              setMicEnabled(false);
              setFailoverNote('Microphone disconnected — continuing seamlessly on System Audio.');
            } else {
              stopCapture();
              setErrorMsg('Audio input device stopped. Check your microphone connection and click Start Listening.');
            }
          });
      };
    }

    const micSource = audioCtx.createMediaStreamSource(stream);
    const micGain = audioCtx.createGain();
    micGain.gain.value = micEnabledRef.current ? 1 : 0;
    const micAnalyser = audioCtx.createAnalyser();
    micAnalyser.fftSize = 256;
    micSource.connect(micGain);
    micGain.connect(micAnalyser);
    micGain.connect(mixerBus);
    sourceRef.current = micSource;
    micGainRef.current = micGain;
    micAnalyserRef.current = micAnalyser;
  }

  function connectSystemToMixer(stream: MediaStream, audioCtx: AudioContext, mixerBus: GainNode, token: number) {
    const preferredLabel = selectedDesktopSourceLabelRef.current;
    disconnectSystemInput();
    selectedDesktopSourceLabelRef.current = preferredLabel;
    systemStreamRef.current = stream;
    const track = stream.getAudioTracks()[0];
    const label = preferredLabel || track?.label || 'Browser / System Audio';
    setSystemAudioLabel(label);
    setSystemAudioActive(true);
    systemAudioActiveRef.current = true;
    if (track) {
      track.onended = () => {
        if (token !== sessionTokenRef.current) return;
        disconnectSystemInput();
        if (isStreamingRef.current && !micEnabledRef.current && !streamRef.current) {
          stopCapture();
          setFailoverNote('System audio share ended. Click Start Listening or System Audio to resume.');
        } else if (isStreamingRef.current) {
          setFailoverNote('System audio share ended — continuing on Microphone.');
        }
      };
    }

    const sysSource = audioCtx.createMediaStreamSource(stream);
    const sysGain = audioCtx.createGain();
    sysGain.gain.value = 1.15;
    const sysAnalyser = audioCtx.createAnalyser();
    sysAnalyser.fftSize = 256;
    sysSource.connect(sysGain);
    sysGain.connect(sysAnalyser);
    sysGain.connect(mixerBus);
    systemSourceRef.current = sysSource;
    systemGainRef.current = sysGain;
    systemAnalyserRef.current = sysAnalyser;
  }

  async function bindAudioMixer(
    micStream: MediaStream | null,
    sysStream: MediaStream | null,
    token: number,
    mediaDeckEl?: HTMLAudioElement | null,
    mediaDeckTitle?: string
  ) {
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

    const mixerBus = audioCtx.createGain();
    mixerBus.gain.value = 1;
    mixerBusRef.current = mixerBus;

    const masterAnalyser = audioCtx.createAnalyser();
    masterAnalyser.fftSize = 256;
    masterAnalyser.smoothingTimeConstant = 0.72;
    mixerBus.connect(masterAnalyser);

    if (micStream) {
      connectMicToMixer(micStream, audioCtx, mixerBus, token);
    }
    if (sysStream) {
      connectSystemToMixer(sysStream, audioCtx, mixerBus, token);
    } else if (mediaDeckEl) {
      connectMediaDeckToMixer(mediaDeckEl, audioCtx, mixerBus, mediaDeckTitle || 'Live Media Deck');
    }

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    const timeData = new Uint8Array(masterAnalyser.frequencyBinCount);
    const freqData = new Uint8Array(masterAnalyser.frequencyBinCount);
    const chData = new Uint8Array(128);
    let lastUiDraw = 0;

    const readPeak = (an: AnalyserNode | null): number => {
      if (!an) return 0;
      an.getByteTimeDomainData(chData);
      let p = 0;
      for (let i = 0; i < chData.length; i++) {
        const v = Math.abs(chData[i] - 128) / 128;
        if (v > p) p = v;
      }
      return Math.min(100, Math.round(p * 145));
    };

    const tick = (nowTs: number) => {
      if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
      if (nowTs - lastUiDraw >= 80) {
        lastUiDraw = nowTs;
        masterAnalyser.getByteTimeDomainData(timeData);
        let peak = 0;
        for (let i = 0; i < timeData.length; i++) {
          const v = Math.abs(timeData[i] - 128) / 128;
          if (v > peak) peak = v;
        }
        const clipping = peak > 0.96;
        const micPct = micEnabledRef.current ? readPeak(micAnalyserRef.current) : 0;
        const sysPct = systemAudioActiveRef.current ? readPeak(systemAnalyserRef.current) : 0;

        if (micLevelSpanRef.current) {
          micLevelSpanRef.current.textContent = micEnabledRef.current ? `${micPct}%` : 'OFF';
        }
        if (sysLevelSpanRef.current) {
          sysLevelSpanRef.current.textContent = systemAudioActiveRef.current ? `${sysPct}%` : 'OFF';
        }
        if (clipBadgeRef.current) {
          clipBadgeRef.current.style.display = clipping ? 'inline' : 'none';
        }

        masterAnalyser.getByteFrequencyData(freqData);
        const binSpan = 3;
        const useSky = systemAudioActiveRef.current && !micEnabledRef.current;
        for (let b = 0; b < 14; b++) {
          let sum = 0;
          const start = 2 + b * binSpan;
          for (let k = 0; k < binSpan; k++) {
            sum += freqData[Math.min(freqData.length - 1, start + k)] || 0;
          }
          const val = Math.min(100, Math.round((sum / binSpan / 255) * 115));
          const barEl = spectrumBarRefs.current[b];
          if (barEl) {
            barEl.style.height = `${Math.max(8, val)}%`;
            barEl.style.backgroundColor =
              val > 82
                ? 'rgb(251 191 36)'
                : useSky
                ? 'rgb(56 189 248)'
                : 'rgba(52, 211, 153, 0.9)';
          }
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    // 2048 samples (~42ms @ 48kHz): halves main-thread audio callback frequency while staying ultra-responsive.
    // Processor reads the merged Mic + System Audio bus (outputs silence so zero echo/feedback!).
    const processor = audioCtx.createScriptProcessor(2048, 1, 1);
    processorRef.current = processor;
    mixerBus.connect(processor);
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
        // For streaming engines, start response-lag clock on speech; for chunked engines, lag is measured once HTTP request fires
        if (ONLINE_STREAM_ENGINES.has(eng) && onlinePrimaryReadyRef.current && !onlineSpeechPendingSinceRef.current) {
          onlineSpeechPendingSinceRef.current = Date.now();
        }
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

      // Feed the parallel Shadow Offline Whisper/Vosk WebSocket simultaneously whenever online is active!
      const shadowWs = shadowWhisperWsRef.current;
      let sharedB64: string | null = null;
      if (
        shadowWs &&
        shadowWs.readyState === WebSocket.OPEN &&
        shadowWs.bufferedAmount < WS_MAX_BUFFERED_BYTES &&
        eng !== 'local_whisper'
      ) {
        sharedB64 = bytesToBase64(new Uint8Array(pcmAll.buffer, pcmAll.byteOffset, pcmAll.byteLength));
        try {
          shadowWs.send(JSON.stringify({ audio: sharedB64 }));
        } catch {
          // ignore transient close
        }
      }

      if (ONLINE_CHUNK_ENGINES.has(eng) || eng === 'offline_whisper_wasm') {
        const now = Date.now();
        const isLocalWasm = eng === 'offline_whisper_wasm';
        const maxChunk = isLocalWasm ? WHISPER_LOCAL_MAX_CHUNK_SAMPLES : VAD_MAX_CHUNK_SAMPLES;
        const silenceGap = isLocalWasm ? WHISPER_LOCAL_SILENCE_MS : VAD_SILENCE_MS;
        if (rms >= VAD_SPEECH_RMS) {
          if (!vadSpeakingRef.current && vadPreRollRef.current.length > 0) {
            // Prepend ~160ms pre-roll so the opening syllable of Bible books ("John", "Psalm") is never clipped
            for (const pre of vadPreRollRef.current) {
              vadChunksRef.current.push(pre);
              vadSamplesRef.current += pre.length;
            }
            vadPreRollRef.current = [];
          }
          vadSpeakingRef.current = true;
          vadLastSpeechAtRef.current = now;
        }
        if (vadSpeakingRef.current) {
          vadChunksRef.current.push(pcmAll);
          vadSamplesRef.current += pcmAll.length;
          if (
            vadSamplesRef.current >= maxChunk ||
            now - vadLastSpeechAtRef.current >= silenceGap
          ) {
            flushVadBuffer(token);
          }
        } else {
          // Maintain a 2-frame (~160ms) pre-roll ring buffer while waiting for speech onset
          vadPreRollRef.current.push(pcmAll);
          if (vadPreRollRef.current.length > 2) {
            vadPreRollRef.current.shift();
          }
        }
        return;
      }

      if (eng === 'local_whisper' || ONLINE_STREAM_ENGINES.has(eng)) {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN && ws.bufferedAmount < WS_MAX_BUFFERED_BYTES) {
          const b64 =
            sharedB64 || bytesToBase64(new Uint8Array(pcmAll.buffer, pcmAll.byteOffset, pcmAll.byteLength));
          try {
            ws.send(JSON.stringify({ audio: b64 }));
          } catch {
            // ignore transient close
          }
        }
      }
    };
  }

  function resolvePcmFriendlyEngine(requested: VoiceEngineType, needsSystemAudio: boolean): VoiceEngineType | null {
    // Browser SpeechRecognition ("instant_local") only hears physical mics, not Web Audio system streams.
    // When System Audio is active, automatically route through an active PCM streaming/chunk engine!
    if (needsSystemAudio && requested === 'instant_local') {
      const configured = getConfiguredOnlineEngines();
      if (configured.length > 0) {
        return pickNextOnlineEngine() || configured[0];
      }
      return 'offline_whisper_wasm';
    }
    if (requested === 'offline_whisper_wasm') return 'offline_whisper_wasm';
    if (requested === 'local_whisper') return 'local_whisper';
    if (requested === 'instant_local') return 'instant_local';
    if (requested === 'auto_online') {
      const configured = getConfiguredOnlineEngines();
      if (configured.length === 0) return null;
      return pickNextOnlineEngine() || configured[0];
    }
    if (!isEngineConfigured(requested)) return null;
    return requested;
  }

  async function startCapture(
    overrideEngine?: VoiceEngineType,
    overrideDeviceId?: string,
    opts?: {
      includeSystemAudio?: boolean;
      preAcquiredSystemStream?: MediaStream | null;
      mediaDeckEl?: HTMLAudioElement | null;
      mediaDeckTitle?: string;
      useMic?: boolean;
    }
  ) {
    if (isStartingRef.current) return;
    isStartingRef.current = true;
    const requested = overrideEngine || voiceEngineRef.current;
    const targetDeviceId = overrideDeviceId !== undefined ? overrideDeviceId : selectedDeviceIdRef.current;
    const wantMediaDeck = Boolean(opts?.mediaDeckEl);
    const wantSystem = Boolean(
      opts?.includeSystemAudio || opts?.preAcquiredSystemStream || wantMediaDeck || systemAudioActiveRef.current
    );
    const wantMic = opts?.useMic !== undefined ? opts.useMic : micEnabledRef.current;
    setErrorMsg(null);
    setShowOfflineOffer(false);
    setFailoverNote(null);

    try {
      let resolved = resolvePcmFriendlyEngine(requested, wantSystem);
      if (!resolved) {
        // Always allow instant offline transcription even if no online key is configured!
        resolved = 'instant_local';
        setFailoverNote(
          'No online listening API key is configured — transcribing live with built-in Offline Speech.'
        );
      }

      if (wantSystem && requested === 'instant_local' && resolved !== 'instant_local') {
        setFailoverNote(
          `System Audio active — routed through ${ENGINE_LABELS[resolved]} so browser/player audio transcribes even with Mic OFF.`
        );
      }

      const token = ++sessionTokenRef.current;
      const isOnlineTarget = ONLINE_STREAM_ENGINES.has(resolved) || ONLINE_CHUNK_ENGINES.has(resolved);
      const usesDesktopOsSpeech =
        resolved === 'instant_local' &&
        !wantSystem &&
        typeof window !== 'undefined' &&
        Boolean(window.gloryflowDesktop?.startOsSpeech);

      let sysStream: MediaStream | null = opts?.preAcquiredSystemStream || null;
      if (wantSystem && !sysStream && !wantMediaDeck) {
        sysStream = await acquireSystemAudioStream();
      }

      let micStream: MediaStream | null = null;
      if (wantMic) {
        try {
          micStream = await acquireMicStream(targetDeviceId);
        } catch (micErr) {
          if (!usesDesktopOsSpeech && !sysStream && !wantMediaDeck) {
            throw micErr;
          }
          if (sysStream || wantMediaDeck) {
            setMicEnabled(false);
            micEnabledRef.current = false;
            setFailoverNote('Microphone unavailable — listening seamlessly via System Audio.');
          }
        }
      }

      if (!micStream && !sysStream && !wantMediaDeck && !usesDesktopOsSpeech) {
        throw new Error('Enable Microphone or System Audio to start listening.');
      }

      if (token !== sessionTokenRef.current) {
        micStream?.getTracks().forEach((t) => t.stop());
        sysStream?.getTracks().forEach((t) => t.stop());
        return;
      }

      navigator.mediaDevices
        ?.enumerateDevices()
        .then((list) => setDevices(list.filter((d) => d.kind === 'audioinput')))
        .catch(() => {});

      isStreamingRef.current = true;
      setIsStreaming(true);
      onListeningStateChange?.(true);

      // Reset hybrid warm-up & 3-second lag shield timers
      onlinePrimaryReadyRef.current = false;
      onlineSpeechPendingSinceRef.current = 0;
      onlineReqStartedMsRef.current = 0;
      onlineDisconnectedSinceRef.current = 0;

      if (micStream || sysStream || wantMediaDeck) {
        await bindAudioMixer(micStream, sysStream, token, opts?.mediaDeckEl, opts?.mediaDeckTitle);
      }

      // 1. ALWAYS start instant offline transcription IMMEDIATELY before online models finish warming up!
      if (isOnlineTarget) {
        const shieldStarted = startOfflineShield(token);
        if (shieldStarted) {
          setHybridStatus('offline_warmup');
          setWsConnected(true);
          setActiveEngineLabel(`Offline Warm-Up → ${ENGINE_LABELS[resolved]}`);
        } else {
          setHybridStatus('online_active');
          onlinePrimaryReadyRef.current = true;
        }
      } else {
        stopOfflineShield();
        setHybridStatus('offline_only');
      }

      // 2. Connect / warm up primary engine in parallel + trigger background Hot-Standby pre-warming
      attachTransport(resolved, token);
      if (isOnlineTarget) {
        void fetch('/api/stt/standby/prewarm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            activeProviderId:
              resolved === 'deepgram-nova'
                ? 'deepgram-nova3'
                : resolved === 'assemblyai-streaming'
                ? 'assemblyai-universal'
                : resolved === 'groq-whisper'
                ? 'groq-whisper'
                : resolved === 'cloudflare-whisper'
                ? 'cloudflare-whisper'
                : resolved === 'mistral-voxtral'
                ? 'mistral-voxtral'
                : 'gemini-live',
          }),
        }).catch(() => {});
      }

      // 3. Fast 400ms Lag Watchdog: offline takes over automatically if online stream stalls >= 3s (or chunk API >= 9s)
      if (lagWatchdogTimerRef.current) clearInterval(lagWatchdogTimerRef.current);
      if (isOnlineTarget) {
        lagWatchdogTimerRef.current = setInterval(() => {
          if (!isStreamingRef.current || token !== sessionTokenRef.current) return;
          if (!onlinePrimaryReadyRef.current) return;
          const now = Date.now();
          const isChunkMode = ONLINE_CHUNK_ENGINES.has(activeEngineRef.current);
          const reqLag = onlineReqStartedMsRef.current > 0 ? now - onlineReqStartedMsRef.current : 0;
          const speechLag =
            onlineSpeechPendingSinceRef.current > 0 ? now - onlineSpeechPendingSinceRef.current : 0;
          const discLag =
            onlineDisconnectedSinceRef.current > 0 ? now - onlineDisconnectedSinceRef.current : 0;

          if (reqLag >= (isChunkMode ? CHUNK_LAG_TAKEOVER_MS : ONLINE_LAG_TAKEOVER_MS)) {
            triggerOfflineLagTakeover(token, isChunkMode ? '9s chunk API lag' : '3s API lag');
          } else if (discLag >= ONLINE_LAG_TAKEOVER_MS) {
            triggerOfflineLagTakeover(token, '3s disconnect');
          } else if (!isChunkMode && speechLag >= ONLINE_LAG_TAKEOVER_MS) {
            triggerOfflineLagTakeover(token, '3s response lag');
          }
        }, 400);
      }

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
          'Audio capture permission was cancelled or denied. Allow Microphone or System/Tab Audio sharing and try again.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMsg(
          'No microphone or audio input device was found. Connect a microphone or use System Audio capture.'
        );
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setErrorMsg(
          'Your microphone is currently in use by another app. Close the other app, pick another Input Device, or use System Audio.'
        );
      } else {
        setErrorMsg(
          err instanceof Error
            ? `Audio capture failed: ${err.message}`
            : 'Could not access microphone or system audio.'
        );
      }
    } finally {
      isStartingRef.current = false;
    }
  }

  async function toggleMicInput() {
    const nextMic = !micEnabledRef.current;
    setErrorMsg(null);
    if (!isStreamingRef.current) {
      setMicEnabled(nextMic);
      micEnabledRef.current = nextMic;
      return;
    }

    if (!nextMic) {
      // Turn Mic OFF without stopping listening if System Audio is active!
      if (!systemAudioActiveRef.current) {
        setFailoverNote('Turn on System Audio first if you want listening to keep running with Mic OFF.');
      }
      setMicEnabled(false);
      micEnabledRef.current = false;
      disconnectMicInput();
      stopOfflineShield();
      if (systemAudioActiveRef.current) {
        onlinePrimaryReadyRef.current = true;
        // If browser speech recognition was running, seamlessly switch transport to PCM mixer so System Audio continues!
        if (activeEngineRef.current === 'instant_local') {
          const pcmEng = resolvePcmFriendlyEngine('instant_local', true);
          if (pcmEng && pcmEng !== 'instant_local') {
            closeTransportOnly();
            attachTransport(pcmEng, sessionTokenRef.current);
          }
        }
        setFailoverNote('Microphone muted & released — continuing live listening from System Audio.');
      }
      return;
    }

    // Turn Mic ON live and mix it right into the active Web Audio bus
    try {
      const micStream = await acquireMicStream(selectedDeviceIdRef.current);
      setMicEnabled(true);
      micEnabledRef.current = true;
      if (audioCtxRef.current && mixerBusRef.current) {
        connectMicToMixer(micStream, audioCtxRef.current, mixerBusRef.current, sessionTokenRef.current);
        const curEng = activeEngineRef.current;
        if (ONLINE_STREAM_ENGINES.has(curEng) || ONLINE_CHUNK_ENGINES.has(curEng)) {
          startOfflineShield(sessionTokenRef.current);
        }
        setFailoverNote(
          systemAudioActiveRef.current
            ? 'Microphone re-enabled and mixed live with System Audio.'
            : 'Microphone active.'
        );
      } else {
        micStream.getTracks().forEach((t) => t.stop());
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? `Could not enable microphone: ${err.message}` : 'Could not enable microphone.');
    }
  }

  function upgradeLiveTransportForSystemAudio(note: string) {
    if (activeEngineRef.current === 'instant_local') {
      const pcmEng = resolvePcmFriendlyEngine('instant_local', true);
      if (pcmEng && pcmEng !== 'instant_local') {
        closeTransportOnly();
        attachTransport(pcmEng, sessionTokenRef.current);
        setFailoverNote(
          `${note} Switched to ${ENGINE_LABELS[pcmEng]} so system/player audio transcribes live even with Mic OFF.`
        );
        return;
      }
    }
    setFailoverNote(note);
  }

  async function loadDesktopAudioSources() {
    setLoadingDesktopSources(true);
    setDesktopPickerError(null);
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        const inputs = list.filter((d) => d.kind === 'audioinput');
        if (inputs.length > 0) setDevices(inputs);
      }
      if (window.gloryflowDesktop?.getDesktopAudioSources) {
        const res = await window.gloryflowDesktop.getDesktopAudioSources();
        if (res.ok && Array.isArray(res.sources)) {
          setDesktopSources(res.sources);
          const hasWindows = res.sources.some((s) => s.type === 'window');
          if (!hasWindows && res.sources.some((s) => s.type === 'screen')) {
            setDesktopPickerTab('screens');
          }
        } else {
          setDesktopSources([]);
          setDesktopPickerError(res.error || 'Could not list open Windows.');
        }
      }
    } finally {
      setLoadingDesktopSources(false);
    }
  }

  async function openDesktopAudioSourcePicker() {
    setShowDesktopSourcePicker(true);
    setDesktopSourceSearch('');
    setDesktopPickerTab(hasDesktopWindowPicker ? 'windows' : 'devices');
    await loadDesktopAudioSources();
  }

  async function handleSelectDesktopSource(source: DesktopAudioSource) {
    if (isAcquiringSystemAudio) return;
    setErrorMsg(null);
    setDesktopPickerError(null);
    setIsAcquiringSystemAudio(true);
    try {
      if (window.gloryflowDesktop?.selectDesktopAudioSource) {
        const sel = await window.gloryflowDesktop.selectDesktopAudioSource({
          sourceId: source.id,
          sourceName: source.name,
          sourceType: source.type,
        });
        if (!sel.ok) {
          setDesktopPickerError(sel.error || 'Could not select audio source.');
          return;
        }
      }
      selectedDesktopSourceLabelRef.current = `${source.type === 'window' ? 'Window' : 'Screen'}: ${source.name}`;
      const sysStream = await acquireSystemAudioStream();
      setShowDesktopSourcePicker(false);
      setSystemAudioBlockedByFrame(false);
      if (!isStreamingRef.current) {
        await startCapture(undefined, undefined, {
          includeSystemAudio: true,
          preAcquiredSystemStream: sysStream,
          useMic: micEnabledRef.current,
        });
        return;
      }
      if (audioCtxRef.current && mixerBusRef.current) {
        connectSystemToMixer(sysStream, audioCtxRef.current, mixerBusRef.current, sessionTokenRef.current);
        upgradeLiveTransportForSystemAudio(
          `Listening to "${source.name}" — turn Mic OFF anytime and audio keeps transcribing.`
        );
      } else {
        sysStream.getTracks().forEach((t) => t.stop());
      }
    } catch (err) {
      selectedDesktopSourceLabelRef.current = '';
      const msg = err instanceof Error ? err.message : String(err || 'Could not capture selected window audio.');
      setDesktopPickerError(msg);
      setErrorMsg(msg);
    } finally {
      setIsAcquiringSystemAudio(false);
    }
  }

  async function toggleSystemAudioCapture(forceBrowserPicker = false) {
    if (isAcquiringSystemAudio) return;
    setErrorMsg(null);
    if (systemAudioActiveRef.current && !forceBrowserPicker) {
      disconnectSystemInput();
      if (isStreamingRef.current && !micEnabledRef.current && !streamRef.current) {
        stopCapture();
      } else if (isStreamingRef.current) {
        setFailoverNote('System audio disconnected — continuing on Microphone.');
      }
      return;
    }

    if (hasDesktopWindowPicker && !forceBrowserPicker) {
      await openDesktopAudioSourcePicker();
      return;
    }

    setIsAcquiringSystemAudio(true);
    const startedAt = Date.now();
    try {
      selectedDesktopSourceLabelRef.current = '';
      const sysStream = await acquireSystemAudioStream();
      setSystemAudioBlockedByFrame(false);
      if (!isStreamingRef.current) {
        await startCapture(undefined, undefined, {
          includeSystemAudio: true,
          preAcquiredSystemStream: sysStream,
          useMic: micEnabledRef.current,
        });
        return;
      }

      if (audioCtxRef.current && mixerBusRef.current) {
        connectSystemToMixer(sysStream, audioCtxRef.current, mixerBusRef.current, sessionTokenRef.current);
        upgradeLiveTransportForSystemAudio(
          'System Audio connected live — you can turn Mic OFF anytime and listening will continue.'
        );
      } else {
        sysStream.getTracks().forEach((t) => t.stop());
      }
    } catch (err) {
      const name = (err as { name?: string })?.name || '';
      const rawMsg = err instanceof Error ? err.message : String(err || '');
      const elapsedMs = Date.now() - startedAt;
      let inEmbeddedFrame = false;
      try {
        inEmbeddedFrame = window.self !== window.top;
      } catch {
        inEmbeddedFrame = true;
      }
      const isPolicyBlocked =
        /permissions?\s*policy|disallowed|not\s+allowed\s+in\s+this\s+document/i.test(rawMsg) ||
        name === 'SecurityError' ||
        (inEmbeddedFrame && elapsedMs < 450 && (name === 'NotAllowedError' || name === 'AbortError'));

      if (isPolicyBlocked) {
        setSystemAudioBlockedByFrame(true);
        setShowSystemAudioDrawer(true);
        setFailoverNote(
          'This embedded preview blocks browser Tab/Screen sharing. Use the System Audio panel below (Live Audio Deck, Loopback Input Device, or Open Full Window).'
        );
      } else if (name === 'NotAllowedError' || name === 'AbortError') {
        setShowSystemAudioDrawer(true);
        setFailoverNote(
          'Browser tab/screen picker was cancelled. Retry above, or use the Live Audio Deck / Loopback Input Device below.'
        );
      } else {
        setShowSystemAudioDrawer(true);
        setErrorMsg(rawMsg || 'Could not capture system audio.');
      }
    } finally {
      setIsAcquiringSystemAudio(false);
    }
  }

  async function connectLoopbackDevice(deviceId: string) {
    if (!deviceId) {
      setErrorMsg('Choose an audio loopback / mixer input device first (e.g., Stereo Mix, VB-Cable, BlackHole, or USB Line-In).');
      return;
    }
    setErrorMsg(null);
    setIsAcquiringSystemAudio(true);
    try {
      const loopStream = await acquireLoopbackDeviceStream(deviceId);
      if (!isStreamingRef.current) {
        await startCapture(undefined, undefined, {
          includeSystemAudio: true,
          preAcquiredSystemStream: loopStream,
          useMic: micEnabledRef.current,
        });
        return;
      }
      if (audioCtxRef.current && mixerBusRef.current) {
        connectSystemToMixer(loopStream, audioCtxRef.current, mixerBusRef.current, sessionTokenRef.current);
        upgradeLiveTransportForSystemAudio(
          'Loopback audio device connected live — turn Mic OFF anytime and system audio keeps transcribing.'
        );
      } else {
        loopStream.getTracks().forEach((t) => t.stop());
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Could not connect loopback input: ${err.message}`
          : 'Could not connect loopback audio device.'
      );
    } finally {
      setIsAcquiringSystemAudio(false);
    }
  }

  function handleLoadMediaDeckFile(file: File) {
    setErrorMsg(null);
    if (mediaDeckUrl) {
      try {
        URL.revokeObjectURL(mediaDeckUrl);
      } catch {
        // ignore
      }
    }
    const url = URL.createObjectURL(file);
    setMediaDeckUrl(url);
    setMediaDeckName(file.name);
    setShowSystemAudioDrawer(true);
    setFailoverNote(`Loaded "${file.name}" in Live Audio Deck — press Play to stream straight into the AI listener (works with Mic OFF).`);
  }

  async function handleMediaDeckPlay() {
    const el = mediaDeckElRef.current;
    if (!el) return;
    setErrorMsg(null);
    try {
      if (!isStreamingRef.current) {
        await startCapture(undefined, undefined, {
          includeSystemAudio: true,
          mediaDeckEl: el,
          mediaDeckTitle: mediaDeckName || 'Live Media Deck',
          useMic: micEnabledRef.current,
        });
        return;
      }
      if (audioCtxRef.current && mixerBusRef.current) {
        if (audioCtxRef.current.state === 'suspended') {
          await audioCtxRef.current.resume().catch(() => {});
        }
        connectMediaDeckToMixer(el, audioCtxRef.current, mixerBusRef.current, mediaDeckName || 'Live Media Deck');
        upgradeLiveTransportForSystemAudio(
          `Listening live to "${mediaDeckName || 'Media Deck'}" — you can mute Mic anytime.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? `Live Media Deck error: ${err.message}` : 'Could not route media deck audio.');
    }
  }

  function stopCapture() {
    sessionTokenRef.current++;
    isStreamingRef.current = false;
    flushTranscriptBuffer();
    if (interimThrottleTimerRef.current) clearTimeout(interimThrottleTimerRef.current);
    interimThrottleTimerRef.current = null;
    if (interimCommitTimerRef.current) clearTimeout(interimCommitTimerRef.current);
    interimCommitTimerRef.current = null;
    lastInterimCommittedRef.current = '';
    if (watchdogTimerRef.current) clearInterval(watchdogTimerRef.current);
    watchdogTimerRef.current = null;
    if (lagWatchdogTimerRef.current) clearInterval(lagWatchdogTimerRef.current);
    lagWatchdogTimerRef.current = null;
    if (onlineRecoveryTimerRef.current) clearInterval(onlineRecoveryTimerRef.current);
    onlineRecoveryTimerRef.current = null;
    stopSidecarWarmupProbe();
    stopOfflineShield();
    onlinePrimaryReadyRef.current = false;
    onlineSpeechPendingSinceRef.current = 0;
    onlineReqStartedMsRef.current = 0;
    onlineDisconnectedSinceRef.current = 0;
    setHybridStatus('idle');
    latestInterimRef.current = '';
    setInterimText('');
    onInterimRef.current?.('', activeChannelRef.current, false);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;

    closeTransportOnly();
    // Release any idle pre-warmed standby sockets cleanly when stopping live capture
    void fetch('/api/stt/standby/stop', { method: 'POST' }).catch(() => {});

    if (processorRef.current) {
      try {
        processorRef.current.onaudioprocess = null;
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    disconnectMicInput();
    disconnectSystemInput();
    if (mixerBusRef.current) {
      try {
        mixerBusRef.current.disconnect();
      } catch {
        // ignore
      }
      mixerBusRef.current = null;
    }
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    mediaDeckBoundElRef.current = null;
    mediaDeckSourceNodeRef.current = null;
    setMediaDeckKey((k) => k + 1);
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
    if (micLevelSpanRef.current) micLevelSpanRef.current.textContent = micEnabledRef.current ? '0%' : 'OFF';
    if (sysLevelSpanRef.current) sysLevelSpanRef.current.textContent = systemAudioActiveRef.current ? '0%' : 'OFF';
    if (clipBadgeRef.current) clipBadgeRef.current.style.display = 'none';
    for (let b = 0; b < 14; b++) {
      const barEl = spectrumBarRefs.current[b];
      if (barEl) {
        barEl.style.height = '14%';
        barEl.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
      }
    }
    setActiveEngineLabel('');
    whisperFailoverActiveRef.current = false;
    onListeningStateChange?.(false);
  }

  function handleDeviceChange(nextId: string) {
    setSelectedDeviceId(nextId);
    selectedDeviceIdRef.current = nextId;
    if (isStreamingRef.current && micEnabledRef.current) {
      void acquireMicStream(nextId)
        .then((newStream) => {
          if (audioCtxRef.current && mixerBusRef.current && isStreamingRef.current) {
            connectMicToMixer(newStream, audioCtxRef.current, mixerBusRef.current, sessionTokenRef.current);
          } else {
            newStream.getTracks().forEach((t) => t.stop());
          }
        })
        .catch(() => {});
    }
  }

  function handleEngineDropdownChange(rawValue: string, opts?: { skipSidecarRestart?: boolean }) {
    if (rawValue === 'offline:__upload__') {
      setShowOfflineUploadDrawer(true);
      setSttUploadErr(null);
      setSttUploadMsg(null);
      return;
    }
    stopSidecarWarmupProbe();
    setErrorMsg(null);
    setShowOfflineOffer(false);
    setFailoverNote(null);

    let nextEng: VoiceEngineType;
    if (rawValue.startsWith('offline:')) {
      const offlineId = rawValue.slice('offline:'.length);
      setSelectedOfflineModelId(offlineId);
      selectedOfflineModelIdRef.current = offlineId;
      try {
        localStorage.setItem('gloryflow.selectedOfflineSttModelId', offlineId);
      } catch {
        // ignore storage errors
      }
      if (offlineId === 'windows-os-speech') {
        nextEng = 'instant_local';
      } else if (isBuiltinOfflineWhisperId(offlineId)) {
        nextEng = 'offline_whisper_wasm';
        offlineWhisperManager.preload(offlineId);
      } else {
        nextEng = 'local_whisper';
        whisperFailoverActiveRef.current = false;
        // Persist this offline STT model as primary in the registry & restart desktop sidecar with it
        void fetch(`/api/ai/models/registry/${encodeURIComponent(offlineId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: true, role: 'primary' }),
        })
          .then(() => refreshOfflineSttRegistry())
          .catch(() => {});
        if (!opts?.skipSidecarRestart) {
          void window.gloryflowDesktop?.restartWhisperSidecar?.(offlineId).catch(() => {});
        }
      }
    } else {
      nextEng = rawValue as VoiceEngineType;
    }

    voiceEngineRef.current = nextEng;
    onlineCooldownRef.current.delete(nextEng);
    setVoiceEngine(nextEng);

    if (onSelectLiveModel) {
      if (nextEng === 'auto_online') {
        onSelectLiveModel('auto');
      } else if (nextEng === 'offline_whisper_wasm') {
        const chosenBuiltin = isBuiltinOfflineWhisperId(selectedOfflineModelIdRef.current)
          ? selectedOfflineModelIdRef.current
          : 'builtin-whisper-tiny-en';
        onSelectLiveModel(chosenBuiltin);
      } else if (nextEng === 'local_whisper' || nextEng === 'instant_local') {
        onSelectLiveModel('local-phonetic-dtw');
      } else {
        onSelectLiveModel(nextEng);
      }
    }

    if (isStreamingRef.current) {
      const hadSystem = systemAudioActiveRef.current;
      const isNextOnline =
        nextEng === 'auto_online' ||
        ONLINE_STREAM_ENGINES.has(nextEng) ||
        ONLINE_CHUNK_ENGINES.has(nextEng);
      const resolved = resolvePcmFriendlyEngine(nextEng, hadSystem);
      if (resolved) {
        closeTransportOnly();
        if (isNextOnline) {
          onlinePrimaryReadyRef.current = false;
          const shieldOk = startOfflineShield(sessionTokenRef.current);
          setHybridStatus(shieldOk ? 'offline_warmup' : 'online_active');
          if (!shieldOk) onlinePrimaryReadyRef.current = true;
        } else {
          stopOfflineShield();
          setHybridStatus('offline_only');
        }
        // Brief delay when switching local sidecar models so restart finishes cleanly
        const delay = rawValue.startsWith('offline:') && nextEng === 'local_whisper' && window.gloryflowDesktop?.restartWhisperSidecar ? 450 : 0;
        if (delay > 0) {
          setTimeout(() => {
            if (isStreamingRef.current) attachTransport(resolved, sessionTokenRef.current);
          }, delay);
        } else {
          attachTransport(resolved, sessionTokenRef.current);
        }
      } else {
        stopCapture();
        setTimeout(() => void startCapture(nextEng), 100);
      }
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

  async function uploadOfflineSttFiles(files: File[], inferredLabel?: string) {
    if (!files.length) return;
    setSttUploadErr(null);
    setSttUploadMsg(null);
    const firstFile = files[0];
    const relRoot =
      (firstFile as File & { webkitRelativePath?: string }).webkitRelativePath?.split('/')[0] || '';
    const autoBase =
      inferredLabel ||
      relRoot ||
      firstFile.name.replace(/\.(zip|tar\.gz|tgz|bin|gguf|ggml|onnx|safetensors|pt|pth|mdl|json)$/i, '');
    const friendlyName = (customSttName.trim() || autoBase || 'Offline Speech Model').slice(0, 80);
    const slug = friendlyName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28);
    const slotId = `custom-stt-${slug || 'model'}-${Date.now().toString(36)}`;

    const totalBytes = Math.max(
      1,
      files.reduce((sum, f) => sum + (f.size || 0), 0)
    );
    let uploadedBytesSoFar = 0;
    let lastError: string | null = null;
    let savedCount = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
        // Skip hidden OS junk files like .DS_Store / Thumbs.db during folder uploads
        if (file.name.startsWith('.') || /^thumbs\.db$/i.test(file.name)) {
          uploadedBytesSoFar += file.size || 0;
          continue;
        }
        const params = new URLSearchParams({
          modelId: slotId,
          filename: file.name,
          customName: friendlyName,
          customType: 'stt',
        });
        if (relPath) params.set('relativePath', relPath);

        setUploadingSttProgress({
          label:
            files.length > 1
              ? `Uploading ${friendlyName} (${i + 1}/${files.length}: ${file.name})…`
              : `Uploading ${file.name}…`,
          percent: Math.min(99, Math.round((uploadedBytesSoFar / totalBytes) * 100)),
        });

        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', `/api/ai/models/upload?${params.toString()}`);
          xhr.setRequestHeader('Content-Type', 'application/octet-stream');
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable) {
              const overall = Math.min(99, Math.round(((uploadedBytesSoFar + ev.loaded) / totalBytes) * 100));
              setUploadingSttProgress({
                label:
                  files.length > 1
                    ? `Uploading ${friendlyName} (${i + 1}/${files.length})…`
                    : `Uploading ${file.name}…`,
                percent: overall,
              });
            }
          };
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              savedCount += 1;
              resolve();
            } else {
              let errText = `Upload failed (HTTP ${xhr.status})`;
              try {
                const parsed = JSON.parse(xhr.responseText || '{}') as { error?: string };
                if (parsed.error) errText = parsed.error;
              } catch {
                // ignore
              }
              reject(new Error(errText));
            }
          };
          xhr.onerror = () => reject(new Error('Network error while uploading model file.'));
          xhr.send(file);
        }).catch((err) => {
          lastError = err instanceof Error ? err.message : 'Upload failed';
        });

        uploadedBytesSoFar += file.size || 0;
        if (lastError && files.length === 1) break;
      }

      setUploadingSttProgress(null);
      if (savedCount === 0) {
        setSttUploadErr(lastError || 'No model files were saved.');
        return;
      }

      setCustomSttName('');
      await refreshOfflineSttRegistry();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gloryflow:models-updated'));
      }
      setSttUploadMsg(
        `"${friendlyName}" uploaded (${savedCount} file${savedCount === 1 ? '' : 's'}) and added to Built-In / Offline listening models.`
      );
      handleEngineDropdownChange(`offline:${slotId}`);
    } catch (err) {
      setUploadingSttProgress(null);
      setSttUploadErr(err instanceof Error ? err.message : 'Failed to upload offline speech model.');
    }
  }

  async function handleDesktopOfflineModelImport(mode: 'file' | 'folder') {
    const bridge = typeof window !== 'undefined' ? window.gloryflowDesktop : undefined;
    if (!bridge?.selectOfflineModelPath || !bridge?.importOfflineModelPath) {
      if (mode === 'folder') sttFolderInputRef.current?.click();
      else sttFilesInputRef.current?.click();
      return;
    }
    setSttUploadErr(null);
    setSttUploadMsg(null);
    const picked = await bridge.selectOfflineModelPath(mode);
    if (!picked.ok || !picked.paths?.length) {
      if (!picked.canceled && picked.error) setSttUploadErr(picked.error);
      return;
    }
    const firstPath = picked.paths[0];
    const baseName =
      firstPath
        .replace(/[\\/]+$/, '')
        .split(/[\\/]/)
        .pop()
        ?.replace(/\.(zip|bin|gguf|ggml|onnx|safetensors|pt|pth|mdl)$/i, '') || 'Offline Speech Model';
    const friendlyName = (customSttName.trim() || baseName).slice(0, 80);
    const slug = friendlyName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28);
    const slotId = `custom-stt-${slug || 'model'}-${Date.now().toString(36)}`;

    setUploadingSttProgress({ label: `Importing "${friendlyName}" into local offline models…`, percent: 45 });
    try {
      const regResp = await fetch('/api/ai/models/registry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: slotId,
          name: friendlyName,
          type: 'stt',
          runtime: 'Uploaded Offline Speech Model (Local)',
          enabled: true,
          role: 'primary',
        }),
      });
      if (!regResp.ok) {
        const j = (await regResp.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || 'Could not register custom speech model slot.');
      }
      const imported = await bridge.importOfflineModelPath(slotId, picked.paths);
      if (!imported.ok) {
        throw new Error(imported.error || 'Could not import offline model files.');
      }
      setUploadingSttProgress(null);
      setCustomSttName('');
      await refreshOfflineSttRegistry();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gloryflow:models-updated'));
      }
      setSttUploadMsg(
        imported.message || `"${friendlyName}" imported and ready under Built-In / Offline listening models.`
      );
      handleEngineDropdownChange(`offline:${slotId}`, { skipSidecarRestart: true });
    } catch (err) {
      setUploadingSttProgress(null);
      setSttUploadErr(err instanceof Error ? err.message : 'Desktop model import failed.');
    }
  }

  async function handleRemoveCustomOfflineStt(modelId: string) {
    setSttUploadErr(null);
    try {
      const resp = await fetch(`/api/ai/models/registry/${encodeURIComponent(modelId)}`, {
        method: 'DELETE',
      });
      if (!resp.ok) return;
      await refreshOfflineSttRegistry();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gloryflow:models-updated'));
      }
      if (selectedOfflineModelIdRef.current === modelId) {
        handleEngineDropdownChange('offline:windows-os-speech');
      }
    } catch {
      // ignore
    }
  }

  const isDesktopApp = typeof window !== 'undefined' && Boolean(window.gloryflowDesktop?.isDesktop);
  const onlineEngineOptions: Array<{ value: VoiceEngineType; label: string; requiresOnline?: boolean }> = [
    { value: 'auto_online', label: 'Auto Online Failover (Recommended)' },
    { value: 'gemini-transcribe-live-1', label: 'Gemini Transcribe Live 1 (Primary · Auto-Backup to 3.5)', requiresOnline: true },
    { value: 'gemini-3.5-transcribe-live', label: 'Gemini 3.5 Live Transcribe (Backup Streaming)', requiresOnline: true },
    { value: 'gemini-4-live', label: 'Gemini 4 Live (Native Audio · Free Tier)', requiresOnline: true },
    { value: 'gemini-4-live-translate', label: 'Gemini 4 Live Translate (Streaming + English · Free Tier)', requiresOnline: true },
    { value: 'gemini-3.5-transcribe', label: 'Gemini 3.5 Transcribe (Chunked · Free Tier)', requiresOnline: true },
    { value: 'gemini-helium', label: 'Gemini Flash / Helium (Audio · Free Tier)', requiresOnline: true },
    { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (Ultra-Fast Audio · Free Tier)', requiresOnline: true },
    { value: 'cloudflare-whisper', label: 'Cloudflare Workers AI (Whisper)', requiresOnline: true },
    { value: 'groq-whisper', label: 'Groq Whisper V3 Turbo', requiresOnline: true },
    { value: 'deepgram-nova', label: 'Deepgram Nova-3', requiresOnline: true },
    { value: 'assemblyai-streaming', label: 'AssemblyAI Universal', requiresOnline: true },
    { value: 'mistral-voxtral', label: 'Mistral Voxtral', requiresOnline: true },
    { value: 'openai-whisper', label: 'OpenAI Whisper (whisper-1)', requiresOnline: true },
    { value: 'azure-ai-speech', label: 'Azure AI Speech', requiresOnline: true },
  ];

  // Show ONLY user-uploaded offline STT models that are available and assigned to Speech-to-Text
  const installedOfflineSttModels = useMemo(() => {
    return offlineSttModels.filter((m) => {
      if (m.id === 'windows-os-speech') return false;
      if (m.availability && m.availability !== 'available') return false;
      if (m.assignedFunction && m.assignedFunction !== 'speech_to_text') return false;
      return m.enabled !== false && (m.isCustom === true || (typeof m.installedFilesCount === 'number' && m.installedFilesCount > 0));
    });
  }, [offlineSttModels]);

  const localEngineOptions: Array<{ value: string; label: string }> = useMemo(() => {
    const tinyStatus =
      builtinWhisperStatus.modelKey === 'builtin-whisper-tiny-en'
        ? builtinWhisperStatus.status === 'ready'
          ? 'Cached Offline · Ready'
          : builtinWhisperStatus.status === 'loading'
          ? `Caching ${builtinWhisperStatus.progressPercent}%…`
          : 'Built-In Offline · Fast ~40 MB'
        : 'Built-In Offline · Fast ~40 MB';
    const baseStatus =
      builtinWhisperStatus.modelKey === 'builtin-whisper-base-en'
        ? builtinWhisperStatus.status === 'ready'
          ? 'Cached Offline · Ready'
          : builtinWhisperStatus.status === 'loading'
          ? `Caching ${builtinWhisperStatus.progressPercent}%…`
          : 'Built-In Offline · Higher Accuracy ~75 MB'
        : 'Built-In Offline · Higher Accuracy ~75 MB';

    const opts: Array<{ value: string; label: string }> = [
      {
        value: 'offline:builtin-whisper-tiny-en',
        label: `OpenAI Whisper Tiny EN (${tinyStatus})`,
      },
      {
        value: 'offline:builtin-whisper-base-en',
        label: `OpenAI Whisper Base EN (${baseStatus})`,
      },
      {
        value: 'offline:windows-os-speech',
        label: isDesktopApp
          ? 'Windows OS Speech (Built-In · Ready)'
          : 'Browser / OS Speech (Built-In · Ready)',
      },
    ];
    for (const m of installedOfflineSttModels) {
      const runtimeTag = /vosk/i.test(m.runtime || m.id)
        ? 'Vosk'
        : /whisper\.cpp|ggml/i.test(m.runtime || m.id)
        ? 'Whisper.cpp'
        : /whisper/i.test(m.runtime || m.id)
        ? 'Whisper'
        : /onnx/i.test(m.runtime || '')
        ? 'ONNX'
        : 'Local';
      opts.push({
        value: `offline:${m.id}`,
        label: `${m.name} (${runtimeTag} · Ready)`,
      });
    }
    opts.push({
      value: 'offline:__upload__',
      label: '+ Upload Any Offline Speech Model (Whisper, Vosk, ZIP, Folder)…',
    });
    return opts;
  }, [installedOfflineSttModels, isDesktopApp, builtinWhisperStatus]);

  const dropdownSelectValue = useMemo(() => {
    if (voiceEngine === 'instant_local') return 'offline:windows-os-speech';
    if (voiceEngine === 'offline_whisper_wasm') {
      return isBuiltinOfflineWhisperId(selectedOfflineModelId)
        ? `offline:${selectedOfflineModelId}`
        : 'offline:builtin-whisper-tiny-en';
    }
    if (voiceEngine === 'local_whisper') {
      const hasSelected = installedOfflineSttModels.some((m) => m.id === selectedOfflineModelId);
      if (hasSelected) return `offline:${selectedOfflineModelId}`;
      if (installedOfflineSttModels.length > 0) return `offline:${installedOfflineSttModels[0].id}`;
      return 'offline:windows-os-speech';
    }
    return voiceEngine;
  }, [voiceEngine, selectedOfflineModelId, installedOfflineSttModels]);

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
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <Volume2 className="w-4 h-4 text-[#D4A853] shrink-0" />
          <h3 className="text-xs font-semibold text-white whitespace-nowrap">
            Live Audio &amp; Dual-Source Mixer
          </h3>
          {isStreaming && (
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                hybridStatus === 'offline_takeover'
                  ? 'text-amber-300'
                  : hybridStatus === 'offline_warmup'
                  ? 'text-sky-300'
                  : 'text-emerald-400'
              }`}
            >
              {hybridStatus === 'offline_warmup'
                ? `Offline Active · ${shadowOfflineLabel || 'Offline Speech'} (Warming ${activeEngineLabel.replace(/^Offline Warm-Up → /, '')}…)`
                : hybridStatus === 'offline_takeover'
                ? `Offline Takeover · ${shadowOfflineLabel || 'Offline Speech'} (Online Reconnecting…)`
                : hybridStatus === 'online_active'
                ? `Online · ${activeEngineLabel} + Offline Shadow${shadowOfflineLabel ? ` (${shadowOfflineLabel})` : ''}`
                : wsConnected
                ? `Listening${activeEngineLabel ? ` · ${activeEngineLabel}` : ''}`
                : 'Connecting…'}
            </span>
          )}
          {systemAudioActive && (
            <span className="text-[11px] text-sky-300 truncate max-w-[220px]">
              · System: {systemAudioLabel || 'Tab / Player Audio'}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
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

          {/* Independent Microphone Mute / Enable Toggle (keeps System Audio listening even when Mic is OFF!) */}
          <button
            type="button"
            onClick={() => void toggleMicInput()}
            title="Toggle Microphone independently — turn Mic OFF while keeping System/Browser Audio listening"
            className={`px-2.5 py-1.5 rounded text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              micEnabled
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25'
                : 'bg-white/5 text-neutral-400 border-white/10 hover:text-white'
            }`}
          >
            {micEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            {micEnabled ? 'Mic: ON' : 'Mic: OFF'}
          </button>

          {/* System / Windows Window / Browser Tab / Media Player Audio Capture Button + Source Options Toggle */}
          <div className="inline-flex items-center">
            <button
              type="button"
              disabled={isAcquiringSystemAudio}
              onClick={() => void toggleSystemAudioCapture()}
              title={
                hasDesktopWindowPicker
                  ? 'Choose which Windows app, window, screen, or audio device to listen to — works even with Mic OFF'
                  : 'Listen directly to browser tab, YouTube, Zoom, or desktop audio player — works even with Mic OFF'
              }
              className={`px-2.5 py-1.5 rounded-l text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-60 ${
                systemAudioActive
                  ? 'bg-sky-500/20 text-sky-200 border-sky-400/45 hover:bg-sky-500/30'
                  : 'bg-white/5 text-neutral-200 border-white/15 hover:bg-white/10'
              }`}
            >
              <MonitorSpeaker className="w-3.5 h-3.5" />
              {isAcquiringSystemAudio
                ? 'Connecting…'
                : systemAudioActive
                ? 'System Audio: ON'
                : hasDesktopWindowPicker
                ? '+ Choose Window / Audio'
                : '+ System Audio'}
            </button>
            {hasDesktopWindowPicker && systemAudioActive && (
              <button
                type="button"
                disabled={isAcquiringSystemAudio}
                onClick={() => void openDesktopAudioSourcePicker()}
                title="Switch which Window, Screen, or Windows audio device to listen to"
                className="px-2 py-1.5 border-y border-r border-sky-400/45 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-[11px] font-medium whitespace-nowrap"
              >
                Switch Source
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSystemAudioDrawer((v) => !v)}
              title="Open System Audio options: Choose Window/Screen, Live Media Player Deck, or Loopback Device"
              aria-label="Open System Audio source options"
              className={`px-1.5 py-1.5 rounded-r border-y border-r text-xs transition-colors ${
                showSystemAudioDrawer
                  ? 'bg-sky-500/25 border-sky-400/45 text-sky-200'
                  : 'bg-white/5 border-white/15 text-neutral-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showSystemAudioDrawer ? 'rotate-180' : ''}`}
              />
            </button>
          </div>

          <button
            type="button"
            onClick={isStreaming ? stopCapture : () => void startCapture()}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              isStreaming
                ? 'bg-red-600/20 text-red-300 border border-red-500/30 hover:bg-red-600/30'
                : 'bg-[#D4A853] text-[#0B0D11] hover:bg-[#e1b96b]'
            }`}
          >
            {isStreaming ? <Square className="w-3 h-3" /> : <Mic className="w-3.5 h-3.5" />}
            {isStreaming ? 'Stop Listening' : 'Start Listening'}
          </button>
        </div>
      </div>

      {/* System Audio Source Drawer (Browser Tab/Screen + Live Media Player Loopback + Virtual Audio Device) */}
      {showSystemAudioDrawer && (
        <div className="bg-[#0B0D11] border border-sky-400/30 rounded-md p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Headphones className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="font-semibold text-white">System Audio Sources</span>
              <span className="text-[11px] text-neutral-400">
                · Turn Mic OFF anytime and listening continues
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowSystemAudioDrawer(false)}
              aria-label="Close System Audio sources"
              className="p-1 text-neutral-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {systemAudioBlockedByFrame && (
            <div className="bg-sky-950/35 border border-sky-400/30 rounded px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-sky-100">
              <span className="leading-snug flex-1 min-w-[200px]">
                Browser Tab / Screen audio capture is restricted inside embedded preview frames.
                Open GloryFlow in a standalone tab for native Tab/YouTube/Zoom capture, OR use the
                built-in Live Audio Deck / Loopback Input below right now.
              </span>
              <a
                href={typeof window !== 'undefined' ? window.location.href : '/'}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded bg-sky-400 hover:bg-sky-300 text-[#0B0D11] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3 h-3" />
                Open Full Window
              </a>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {/* Path 1: Built-In Live Media Player Deck (Direct Web Audio Loopback — works inside iframes & with Mic OFF!) */}
            <div className="bg-[#12151D] border border-white/10 rounded p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-white">
                  1. Live Audio / Sermon Player (Loopback)
                </span>
                <input
                  ref={mediaDeckInputRef}
                  type="file"
                  accept="audio/*,video/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleLoadMediaDeckFile(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => mediaDeckInputRef.current?.click()}
                  className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-[10px] font-semibold whitespace-nowrap"
                >
                  {mediaDeckUrl ? 'Change File' : 'Load Audio/Video'}
                </button>
              </div>
              {mediaDeckUrl ? (
                <div className="space-y-1.5">
                  <p className="text-[10px] text-sky-300 truncate">{mediaDeckName}</p>
                  <audio
                    key={mediaDeckKey}
                    ref={mediaDeckElRef}
                    src={mediaDeckUrl}
                    controls
                    onPlay={() => void handleMediaDeckPlay()}
                    className="w-full h-8"
                  />
                </div>
              ) : (
                <p className="text-[10px] text-neutral-400 leading-relaxed">
                  Load any MP3, WAV, M4A, or MP4 sermon/media recording and press Play. It plays out
                  loud while streaming straight into GloryFlow&apos;s live AI listener — even with Mic OFF.
                </p>
              )}
            </div>

            {/* Path 2: Virtual Loopback / Mixer Input Device (Stereo Mix, VB-Cable, BlackHole, Soundboard USB) */}
            <div className="bg-[#12151D] border border-white/10 rounded p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-white">
                  2. Loopback / Soundboard Input
                </span>
                <div className="flex items-center gap-1.5">
                  {hasDesktopWindowPicker ? (
                    <button
                      type="button"
                      disabled={isAcquiringSystemAudio}
                      onClick={() => void openDesktopAudioSourcePicker()}
                      className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-[10px] font-semibold whitespace-nowrap"
                    >
                      Choose Window / Screen
                    </button>
                  ) : !systemAudioBlockedByFrame ? (
                    <button
                      type="button"
                      disabled={isAcquiringSystemAudio}
                      onClick={() => void toggleSystemAudioCapture(true)}
                      className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 text-neutral-200 text-[10px] font-medium whitespace-nowrap"
                    >
                      Pick Tab / Window / Screen
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="flex gap-1.5">
                <select
                  aria-label="System Loopback Input Device"
                  value={loopbackDeviceId}
                  onChange={(e) => setLoopbackDeviceId(e.target.value)}
                  className="flex-1 min-w-0 bg-[#0B0D11] border border-white/10 rounded px-2 py-1 text-[11px] text-neutral-200"
                >
                  <option value="">Select Stereo Mix / VB-Cable / Line-In…</option>
                  {namedDevices.map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Audio Input ${i + 1}`}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!loopbackDeviceId || isAcquiringSystemAudio}
                  onClick={() => void connectLoopbackDevice(loopbackDeviceId)}
                  className="px-2.5 py-1 rounded bg-sky-400 hover:bg-sky-300 text-[#0B0D11] text-[10px] font-bold whitespace-nowrap disabled:opacity-40"
                >
                  Connect
                </button>
              </div>
              <p className="text-[10px] text-neutral-400 leading-relaxed">
                Route desktop/browser sound via Windows <strong>Stereo Mix</strong>,{' '}
                <strong>VB-Cable</strong>, <strong>BlackHole</strong>, or your church mixer USB
                output as an independent System Audio channel.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="block text-[11px] text-neutral-400">Listening Model</label>
            <button
              type="button"
              onClick={() => {
                setShowOfflineUploadDrawer((v) => !v);
                setSttUploadErr(null);
              }}
              title="Upload any offline speech-to-text model (Whisper, Vosk, Whisper.cpp, ONNX, ZIP, or folder)"
              className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border transition-colors ${
                showOfflineUploadDrawer
                  ? 'bg-[#D4A853]/20 text-[#D4A853] border-[#D4A853]/45'
                  : 'bg-white/5 text-neutral-300 border-white/10 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Plus className="w-2.5 h-2.5" />
              Upload Offline Model
              {installedOfflineSttModels.length > 0 ? ` (${installedOfflineSttModels.length})` : ''}
            </button>
          </div>
          <select
            aria-label="Listening Model"
            value={dropdownSelectValue}
            onFocus={() => void refreshOfflineSttRegistry()}
            onChange={(e) => handleEngineDropdownChange(e.target.value)}
            className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-[#D4A853] font-medium"
          >
            <optgroup label="Online Cloud AI (+ Parallel Offline Shadow)">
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
          <label className="block text-[11px] text-neutral-400 mb-1">Microphone Device</label>
          <select
            aria-label="Input Device"
            value={selectedDeviceId}
            onChange={(e) => handleDeviceChange(e.target.value)}
            disabled={!micEnabled}
            className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-neutral-200 disabled:opacity-45"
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

        {/* Live Dual-Channel Level Meters & Real-Time Audio Spectrum */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px] text-neutral-400 font-mono-tabular">
            <span>
              Mic <span ref={micLevelSpanRef}>{micEnabled ? '0%' : 'OFF'}</span> · Sys{' '}
              <span ref={sysLevelSpanRef}>{systemAudioActive ? '0%' : 'OFF'}</span>
              <span ref={clipBadgeRef} style={{ display: 'none' }}>
                {' '}
                · CLIP
              </span>
            </span>
            <label className="inline-flex items-center gap-1 cursor-pointer font-sans">
              <input
                type="checkbox"
                checked={noiseSuppression}
                onChange={(e) => setNoiseSuppression(e.target.checked)}
                className="accent-[#D4A853]"
              />
              <span>Denoise</span>
            </label>
          </div>
          {/* Live 14-Band Studio Audio Spectrum (DOM-ref driven — zero React re-renders) */}
          <div
            className="h-6 w-full bg-[#0B0D11] rounded border border-white/8 px-1.5 py-1 flex items-end gap-0.5"
            aria-label="Live audio spectrum"
          >
            {Array.from({ length: 14 }, (_, idx) => (
              <div
                key={idx}
                ref={(el) => {
                  spectrumBarRefs.current[idx] = el;
                }}
                className="flex-1 rounded-t-[1px] origin-bottom"
                style={{
                  height: '14%',
                  backgroundColor: isStreaming
                    ? systemAudioActive && !micEnabled
                      ? 'rgb(56 189 248)'
                      : 'rgba(52, 211, 153, 0.9)'
                    : 'rgba(255, 255, 255, 0.1)',
                }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Offline OpenAI Whisper loading progress & error banner */}
      {voiceEngine === 'offline_whisper_wasm' &&
        (builtinWhisperStatus.status === 'loading' || builtinWhisperStatus.status === 'error') && (
          <div
            className={`rounded-md px-3 py-2 text-[11px] border ${
              builtinWhisperStatus.status === 'error'
                ? 'bg-red-950/30 border-red-500/35 text-red-200'
                : 'bg-[#0B0D11] border-[#D4A853]/35 text-neutral-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={builtinWhisperStatus.status === 'error' ? 'leading-snug' : 'truncate'}>
                {builtinWhisperStatus.detail || 'Preparing OpenAI Whisper for offline use…'}
              </span>
              {builtinWhisperStatus.status === 'loading' && (
                <span className="font-mono text-[#D4A853] shrink-0">
                  {builtinWhisperStatus.progressPercent}%
                </span>
              )}
              {builtinWhisperStatus.status === 'error' && (
                <button
                  type="button"
                  onClick={() => offlineWhisperManager.retry(builtinWhisperStatus.modelKey)}
                  className="shrink-0 px-2.5 py-1 rounded bg-red-500/20 hover:bg-red-500/35 border border-red-400/40 text-red-100 font-semibold transition-colors cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
            {builtinWhisperStatus.status === 'loading' && (
              <div className="mt-1.5 h-1.5 w-full rounded bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-[#D4A853] transition-all duration-200"
                  style={{ width: `${Math.max(4, builtinWhisperStatus.progressPercent)}%` }}
                />
              </div>
            )}
          </div>
        )}

      {/* Direct Inline Multi-Model Offline Speech-to-Text Upload Slot (Whisper, Vosk, Whisper.cpp, ONNX, ZIP, or Folder) */}
      {showOfflineUploadDrawer && (
        <div className="bg-[#0B0D11] border border-[#D4A853]/35 rounded-md p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Upload className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
              <span className="font-semibold text-white">
                Offline Speech-to-Text Model Slot (Upload Any Model)
              </span>
              <span className="text-[11px] text-neutral-400">
                · Whisper, Vosk, Whisper.cpp, ONNX, ZIP, or Folder — no fixed model required
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowOfflineUploadDrawer(false)}
              aria-label="Close Offline Speech Model upload slot"
              className="p-1 text-neutral-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <input
            ref={sttFilesInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const list = Array.from(e.target.files || []);
              if (list.length > 0) void uploadOfflineSttFiles(list);
              e.target.value = '';
            }}
          />
          <input
            ref={(el) => {
              sttFolderInputRef.current = el;
              if (el) {
                el.setAttribute('webkitdirectory', '');
                el.setAttribute('directory', '');
              }
            }}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const list = Array.from(e.target.files || []);
              if (list.length > 0) void uploadOfflineSttFiles(list);
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={customSttName}
              onChange={(e) => setCustomSttName(e.target.value)}
              disabled={Boolean(uploadingSttProgress)}
              placeholder="Optional label (e.g. Vosk English, My Whisper Small) — auto-named if blank"
              className="flex-1 min-w-[210px] bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853]"
            />
            <button
              type="button"
              disabled={Boolean(uploadingSttProgress)}
              onClick={() => void handleDesktopOfflineModelImport('file')}
              className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload File(s) / .ZIP
            </button>
            <button
              type="button"
              disabled={Boolean(uploadingSttProgress)}
              onClick={() => void handleDesktopOfflineModelImport('folder')}
              className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-neutral-100 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#D4A853]" />
              Upload Model Folder
            </button>
          </div>

          {uploadingSttProgress && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#D4A853]">
                <span className="truncate">{uploadingSttProgress.label}</span>
                <span className="font-mono-tabular shrink-0">{uploadingSttProgress.percent}%</span>
              </div>
              <div className="h-1.5 w-full bg-white/10 rounded overflow-hidden">
                <div
                  className="h-full bg-[#D4A853] transition-all duration-150"
                  style={{ width: `${Math.max(4, uploadingSttProgress.percent)}%` }}
                />
              </div>
            </div>
          )}

          {sttUploadMsg && (
            <div className="text-[11px] text-emerald-300 bg-emerald-950/35 border border-emerald-500/30 rounded px-2.5 py-1.5 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="flex-1 min-w-0">{sttUploadMsg}</span>
            </div>
          )}

          {sttUploadErr && (
            <div className="text-[11px] text-red-300 bg-red-950/35 border border-red-500/30 rounded px-2.5 py-1.5 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="flex-1 min-w-0">{sttUploadErr}</span>
            </div>
          )}

          {/* Uploaded / Ready Offline Speech Models — click any to activate immediately */}
          <div className="space-y-1.5 pt-0.5">
            <div className="text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">
              Your Ready Offline Speech Models ({installedOfflineSttModels.length + 1})
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => handleEngineDropdownChange('offline:windows-os-speech')}
                className={`px-2.5 py-1 rounded border text-[11px] inline-flex items-center gap-1.5 transition-colors ${
                  dropdownSelectValue === 'offline:windows-os-speech'
                    ? 'bg-[#D4A853]/20 border-[#D4A853]/60 text-[#D4A853] font-semibold'
                    : 'bg-[#12151D] border-white/10 text-neutral-200 hover:border-white/25'
                }`}
              >
                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                {isDesktopApp ? 'Windows OS Speech (Built-In)' : 'Browser / OS Speech (Built-In)'}
              </button>
              {installedOfflineSttModels.map((m) => {
                const isSelected = dropdownSelectValue === `offline:${m.id}`;
                return (
                  <div
                    key={m.id}
                    className={`inline-flex items-center rounded border text-[11px] overflow-hidden ${
                      isSelected
                        ? 'bg-[#D4A853]/20 border-[#D4A853]/60 text-[#D4A853]'
                        : 'bg-[#12151D] border-white/10 text-neutral-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleEngineDropdownChange(`offline:${m.id}`)}
                      title={`Use ${m.name} (${m.runtime}) as your offline listening model`}
                      className="px-2.5 py-1 inline-flex items-center gap-1.5 hover:bg-white/5"
                    >
                      <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span className={isSelected ? 'font-semibold' : ''}>{m.name}</span>
                      {typeof m.installedFilesCount === 'number' && m.installedFilesCount > 0 && (
                        <span className="text-[10px] text-neutral-400">
                          ({m.installedFilesCount} {m.installedFilesCount === 1 ? 'file' : 'files'})
                        </span>
                      )}
                    </button>
                    {m.isCustom && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveCustomOfflineStt(m.id)}
                        title={`Remove ${m.name}`}
                        aria-label={`Remove ${m.name}`}
                        className="px-1.5 py-1 border-l border-white/10 text-neutral-400 hover:text-red-300 hover:bg-red-500/10"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="text-[10px] text-neutral-400 leading-relaxed">
              Upload as many speech-to-text models as you want (Faster-Whisper folders, Vosk .zip or
              extracted folders, Whisper.cpp .bin/.gguf, ONNX, etc.). ZIP archives auto-extract and
              every uploaded model appears immediately in your Built-In / Offline listening list and
              is retained when installed on desktop.
            </p>
          </div>
        </div>
      )}

      {(isStreaming || interimText) && (
        <div className="text-xs bg-[#0B0D11] px-3 py-2 rounded border border-[#D4A853]/30 flex items-start gap-2 w-full">
          <Zap className="w-3.5 h-3.5 text-[#D4A853] shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 mr-2">
              {interimText
                ? 'Live Speech:'
                : systemAudioActive && !micEnabled
                ? 'System Audio Listening:'
                : systemAudioActive
                ? 'Mic + System Audio Ready:'
                : 'Mic Ready:'}
            </span>
            <span className="text-[#D4A853] leading-relaxed break-words">
              {interimText ||
                (systemAudioActive && !micEnabled
                  ? 'Listening to browser / system audio with Mic OFF…'
                  : 'Listening continuously… speak or play audio normally.')}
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

      {/* Windows Audio & Window Source Picker Modal */}
      {showDesktopSourcePicker && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowDesktopSourcePicker(false)}
        >
          <div
            className="w-full max-w-3xl bg-[#12151D] border border-white/15 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 bg-[#0B0D11]">
              <div className="flex items-center gap-2.5 min-w-0">
                <MonitorSpeaker className="w-4 h-4 text-[#D4A853] shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-white truncate">
                    Choose Windows Audio or Window Source
                  </h3>
                  <p className="text-[11px] text-neutral-400">
                    Pick which open Window, Screen, or Windows Audio Input device you want GLORYFLOW AI to listen to.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={loadingDesktopSources}
                  onClick={() => void loadDesktopAudioSources()}
                  className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-neutral-200 inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingDesktopSources ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setShowDesktopSourcePicker(false)}
                  aria-label="Close source picker"
                  className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Tabs + Search */}
            <div className="px-5 py-2.5 border-b border-white/8 flex flex-wrap items-center justify-between gap-2 bg-[#12151D]">
              <div className="flex items-center gap-1.5">
                {hasDesktopWindowPicker && (
                  <>
                    <button
                      type="button"
                      onClick={() => setDesktopPickerTab('windows')}
                      className={`px-3 py-1.5 rounded text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
                        desktopPickerTab === 'windows'
                          ? 'bg-[#D4A853]/15 text-[#D4A853] border-[#D4A853]/40'
                          : 'bg-white/5 text-neutral-300 border-white/10 hover:bg-white/10'
                      }`}
                    >
                      <AppWindow className="w-3.5 h-3.5" />
                      Open Windows ({desktopSources.filter((s) => s.type === 'window').length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDesktopPickerTab('screens')}
                      className={`px-3 py-1.5 rounded text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
                        desktopPickerTab === 'screens'
                          ? 'bg-[#D4A853]/15 text-[#D4A853] border-[#D4A853]/40'
                          : 'bg-white/5 text-neutral-300 border-white/10 hover:bg-white/10'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      Entire Screen ({desktopSources.filter((s) => s.type === 'screen').length})
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setDesktopPickerTab('devices')}
                  className={`px-3 py-1.5 rounded text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
                    desktopPickerTab === 'devices'
                      ? 'bg-[#D4A853]/15 text-[#D4A853] border-[#D4A853]/40'
                      : 'bg-white/5 text-neutral-300 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <Headphones className="w-3.5 h-3.5" />
                  Audio Devices / Cables ({namedDevices.length})
                </button>
              </div>

              {desktopPickerTab !== 'devices' && (
                <div className="relative flex-1 min-w-[180px] max-w-[260px]">
                  <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={desktopSourceSearch}
                    onChange={(e) => setDesktopSourceSearch(e.target.value)}
                    placeholder="Filter windows (Chrome, VLC, Zoom…)"
                    className="w-full bg-[#0B0D11] border border-white/10 rounded pl-8 pr-2.5 py-1 text-xs text-white placeholder:text-neutral-500"
                  />
                </div>
              )}
            </div>

            {desktopPickerError && (
              <div className="mx-5 mt-3 text-xs text-red-300 bg-red-950/40 border border-red-500/30 rounded px-3 py-2">
                {desktopPickerError}
              </div>
            )}

            {/* Content Area */}
            <div className="p-5 overflow-y-auto flex-1 space-y-3">
              {desktopPickerTab === 'devices' ? (
                <div className="space-y-2">
                  <p className="text-xs text-neutral-400">
                    Select any Windows audio loopback, Stereo Mix, VB-Cable, VoiceMeeter, or USB soundboard channel to capture directly:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {namedDevices.map((d, idx) => {
                      const label = d.label || `Windows Audio Input ${idx + 1}`;
                      return (
                        <button
                          key={d.deviceId}
                          type="button"
                          disabled={isAcquiringSystemAudio}
                          onClick={async () => {
                            setLoopbackDeviceId(d.deviceId);
                            selectedDesktopSourceLabelRef.current = label;
                            setShowDesktopSourcePicker(false);
                            await connectLoopbackDevice(d.deviceId);
                          }}
                          className="text-left p-3 rounded-lg bg-[#0B0D11] hover:bg-sky-500/10 border border-white/10 hover:border-sky-400/40 transition-colors flex items-center justify-between gap-2 disabled:opacity-50"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Headphones className="w-4 h-4 text-sky-400 shrink-0" />
                            <span className="text-xs font-medium text-white truncate">{label}</span>
                          </div>
                          <span className="text-[10px] font-semibold text-[#D4A853] shrink-0">
                            Listen →
                          </span>
                        </button>
                      );
                    })}
                    {namedDevices.length === 0 && (
                      <p className="text-xs text-neutral-500 col-span-2 py-6 text-center">
                        No Windows audio input devices detected yet. Click Refresh after plugging in a device or enabling Stereo Mix / VB-Cable.
                      </p>
                    )}
                  </div>
                </div>
              ) : loadingDesktopSources ? (
                <div className="py-12 text-center text-xs text-neutral-400">
                  Scanning open Windows &amp; screens…
                </div>
              ) : (
                (() => {
                  const targetType = desktopPickerTab === 'screens' ? 'screen' : 'window';
                  const q = desktopSourceSearch.trim().toLowerCase();
                  const filtered = desktopSources.filter(
                    (s) => s.type === targetType && (!q || s.name.toLowerCase().includes(q))
                  );
                  if (filtered.length === 0) {
                    return (
                      <div className="py-10 text-center text-xs text-neutral-400 space-y-2">
                        <p>
                          No matching {targetType === 'screen' ? 'screens' : 'open windows'} found.
                        </p>
                        <p className="text-[11px] text-neutral-500">
                          Make sure the browser or media player window is open (not minimized), then click Refresh.
                        </p>
                      </div>
                    );
                  }
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {filtered.map((src) => (
                        <button
                          key={src.id}
                          type="button"
                          disabled={isAcquiringSystemAudio}
                          onClick={() => void handleSelectDesktopSource(src)}
                          className="group text-left bg-[#0B0D11] hover:bg-[#171C28] border border-white/10 hover:border-[#D4A853]/60 rounded-lg overflow-hidden transition-all flex flex-col disabled:opacity-50"
                        >
                          <div className="aspect-video bg-black/70 relative overflow-hidden flex items-center justify-center">
                            {src.thumbnail ? (
                              <img
                                src={src.thumbnail}
                                alt={src.name}
                                className="w-full h-full object-contain group-hover:scale-[1.02] transition-transform"
                              />
                            ) : (
                              <Monitor className="w-8 h-8 text-neutral-600" />
                            )}
                            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-semibold text-[#D4A853] border border-[#D4A853]/30 opacity-0 group-hover:opacity-100 transition-opacity">
                              Share Audio
                            </span>
                          </div>
                          <div className="p-2.5 flex items-center gap-2 min-w-0">
                            {src.appIcon ? (
                              <img src={src.appIcon} alt="" className="w-4 h-4 shrink-0 rounded-sm" />
                            ) : src.type === 'screen' ? (
                              <Monitor className="w-4 h-4 text-sky-400 shrink-0" />
                            ) : (
                              <AppWindow className="w-4 h-4 text-[#D4A853] shrink-0" />
                            )}
                            <span className="text-xs font-medium text-neutral-100 truncate" title={src.name}>
                              {src.name}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  );
                })()
              )}
            </div>

            <div className="px-5 py-2.5 border-t border-white/10 bg-[#0B0D11] flex flex-wrap items-center justify-between gap-2 text-[10px] text-neutral-400">
              <span>
                Tip: Turn <strong className="text-neutral-200">Mic: OFF</strong> anytime after selecting a window or audio device to transcribe only Windows audio.
              </span>
              <button
                type="button"
                onClick={() => setShowDesktopSourcePicker(false)}
                className="px-3 py-1 rounded bg-white/8 hover:bg-white/15 text-neutral-200 text-xs"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
