import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Radio, Upload, Volume2, AlertTriangle, Zap } from 'lucide-react';
import type { AudioChannelRole } from '../../shared/types.ts';

type VoiceEngineType = 'instant_local' | 'local_whisper' | 'gemini_live';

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

const isElectronEnv =
  typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent);

interface AudioCapturePanelProps {
  activeChannel: AudioChannelRole;
  onChannelChange: (channel: AudioChannelRole) => void;
  onTranscriptReceived: (
    text: string,
    channel: AudioChannelRole,
    isFinal: boolean,
    refinementId?: string
  ) => void;
  onInterimTranscript?: (text: string, channel: AudioChannelRole, runCueCheck?: boolean) => void;
  onRefineTranscript?: (text: string, channel: AudioChannelRole, refinementId: string) => void;
  onListeningStateChange?: (listening: boolean) => void;
  dictionaryTerms?: string[];
  externalToggleSignal?: number;
}

export function AudioCapturePanel({
  activeChannel,
  onChannelChange,
  onTranscriptReceived,
  onInterimTranscript,
  onRefineTranscript,
  onListeningStateChange,
  dictionaryTerms = [],
  externalToggleSignal = 0,
}: AudioCapturePanelProps) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngineType>(
    isElectronEnv ? 'local_whisper' : 'instant_local'
  );
  const [isStreaming, setIsStreaming] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const [autoGain, setAutoGain] = useState(true);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isClipping, setIsClipping] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [manualCue, setManualCue] = useState('');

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

  const isStreamingRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const finalBufferRef = useRef<string>('');
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastDispatchedRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const lastInterimSentRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const interimThrottleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestInterimRef = useRef<string>('');
  const prevSignalRef = useRef<number>(externalToggleSignal);

  useEffect(() => {
    if (externalToggleSignal !== prevSignalRef.current) {
      prevSignalRef.current = externalToggleSignal;
      if (isStreamingRef.current) stopCapture();
      else startCapture();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalToggleSignal]);

  useEffect(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((list) => {
        const inputs = list.filter((d) => d.kind === 'audioinput');
        setDevices(inputs);
        if (inputs[0] && !selectedDeviceId) setSelectedDeviceId(inputs[0].deviceId);
      })
      .catch(() => {});

    return () => {
      stopCapture();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function isDuplicateRecent(text: string): boolean {
    const clean = text.trim();
    if (!clean) return true;
    const prev = lastDispatchedRef.current;
    return prev.text === clean && Date.now() - prev.at < 1500;
  }

  function flushTranscriptBuffer() {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const text = finalBufferRef.current.trim();
    finalBufferRef.current = '';
    if (text && !isDuplicateRecent(text)) {
      lastDispatchedRef.current = { text, at: Date.now() };
      onTranscriptRef.current(text, activeChannelRef.current, true);
    }
  }

  function queueFinalFragment(fragment: string, refinementId?: string) {
    const clean = fragment.trim();
    if (!clean) return;

    // Whisper sidecar emits complete utterances with a refinementId so background
    // accent-sensitive passes can update the exact transcript entry in place.
    if (refinementId) {
      flushTranscriptBuffer();
      if (!isDuplicateRecent(clean)) {
        lastDispatchedRef.current = { text: clean, at: Date.now() };
        onTranscriptRef.current(clean, activeChannelRef.current, true, refinementId);
      }
      return;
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

    // Immediate visual caption update + leading-edge trailing timer so continuous speech never starves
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

  function floatTo16BitBase64(float32Array: Float32Array): string {
    const buffer = new ArrayBuffer(float32Array.length * 2);
    const view = new DataView(buffer);
    for (let i = 0; i < float32Array.length; i++) {
      const s = Math.max(-1, Math.min(1, float32Array[i]));
      view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    let binary = '';
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  async function startCapture(overrideEngine?: VoiceEngineType) {
    const targetEngine = overrideEngine || voiceEngine;
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: selectedDeviceId ? { exact: selectedDeviceId } : undefined,
          noiseSuppression,
          autoGainControl: autoGain,
          echoCancellation: true,
        },
      });
      streamRef.current = stream;

      const updatedDevices = await navigator.mediaDevices.enumerateDevices();
      setDevices(updatedDevices.filter((d) => d.kind === 'audioinput'));

      const audioCtx = new AudioContext({ sampleRate: 16000 });
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      isStreamingRef.current = true;
      setIsStreaming(true);
      onListeningStateChange?.(true);

      // Level meter animation
      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteTimeDomainData(dataArray);
        let peak = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const v = Math.abs(dataArray[i] - 128) / 128;
          if (v > peak) peak = v;
        }
        const pct = Math.min(100, Math.round(peak * 140));
        setAudioLevel(pct);
        setIsClipping(peak > 0.96);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);

      // Engine 1: Instant Local Browser / OS Speech Engine (<150ms)
      if (targetEngine === 'instant_local') {
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRec) {
          if (isElectronEnv) {
            setVoiceEngine('local_whisper');
            stopCapture();
            setTimeout(() => startCapture('local_whisper'), 80);
            return;
          }
          setErrorMsg(
            'Instant OS Speech Recognition is not supported in this browser. Switch Voice Engine to "Offline Whisper Sidecar" (Windows Desktop .exe) or "Gemini Live Cloud".'
          );
          return;
        }

        const rec = new SpeechRec();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = 'en-US';
        recognitionRef.current = rec;
        setWsConnected(true);

        rec.onresult = (event) => {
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
          if (ev.error === 'network') {
            if (isElectronEnv) {
              setVoiceEngine('local_whisper');
              stopCapture();
              setTimeout(() => startCapture('local_whisper'), 120);
              return;
            }
            setErrorMsg(
              'Browser speech service offline. On Windows Desktop .exe, select "Offline Whisper (.exe Sidecar)" for 100% air-gapped speech recognition.'
            );
          } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
            setErrorMsg(`Voice recognition notice: ${ev.error}`);
          }
        };

        rec.onend = () => {
          if (isStreamingRef.current && recognitionRef.current === rec) {
            try {
              rec.start();
            } catch {
              // ignore restart race
            }
          }
        };

        rec.start();
        return;
      }

      // Engine 2 & 3: Local Offline Whisper Sidecar (ws://127.0.0.1:8765) OR Gemini Live Cloud (/ws/live-audio)
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl =
        targetEngine === 'local_whisper'
          ? 'ws://127.0.0.1:8765'
          : `${wsProto}//${window.location.host}/ws/live-audio`;

      const connectSidecarWs = (attempt = 0) => {
        if (!isStreamingRef.current) return;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;
        let opened = false;

        ws.onopen = () => {
          opened = true;
          if (targetEngine === 'local_whisper') {
            setWsConnected(true);
            setErrorMsg(null);
            try {
              ws.send(
                JSON.stringify({
                  type: 'config',
                  dictionary: dictionaryTermsRef.current || [],
                })
              );
            } catch {
              // ignore config send errors on transient close
            }
          }
        };

        ws.onerror = () => {
          if (targetEngine === 'local_whisper') {
            if (!opened && attempt < 2 && isStreamingRef.current) {
              setTimeout(() => connectSidecarWs(attempt + 1), 1200);
              return;
            }
            setErrorMsg(
              'Offline Whisper sidecar not running at ws://127.0.0.1:8765. Start the GLORYFLOW Desktop .exe (or run python desktop/whisper-sidecar.py) to use dual-stage offline transcription.'
            );
          }
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data) as {
              type: string;
              text?: string;
              message?: string;
              refinementId?: string;
            };
            if (msg.type === 'connected') {
              setWsConnected(true);
              setErrorMsg(null);
            } else if (msg.type === 'interim' && msg.text) {
              const interim = msg.text.trim();
              setInterimText(interim);
              emitLiveInterim(interim);
            } else if (msg.type === 'final' && msg.text) {
              setInterimText('');
              emitLiveInterim('');
              queueFinalFragment(msg.text, msg.refinementId);
            } else if (msg.type === 'refine' && msg.text && msg.refinementId) {
              onRefineRef.current?.(msg.text.trim(), activeChannelRef.current, msg.refinementId);
            } else if (msg.type === 'error' && msg.message) {
              setErrorMsg(msg.message);
            }
          } catch {
            // ignore
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) setWsConnected(false);
        };
      };

      connectSidecarWs(0);

      // 1024 samples @ 16kHz = 64ms ultra-low-latency audio frames
      const processor = audioCtx.createScriptProcessor(1024, 1, 1);
      source.connect(processor);
      processor.connect(audioCtx.destination);
      processor.onaudioprocess = (e) => {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          const channelData = e.inputBuffer.getChannelData(0);
          const base64 = floatTo16BitBase64(channelData);
          wsRef.current.send(JSON.stringify({ audio: base64 }));
        }
      };
    } catch (err) {
      isStreamingRef.current = false;
      setIsStreaming(false);
      onListeningStateChange?.(false);
      setErrorMsg(
        err instanceof Error
          ? `Audio capture failed: ${err.message}`
          : 'Could not access microphone or audio interface.'
      );
    }
  }

  function stopCapture() {
    isStreamingRef.current = false;
    flushTranscriptBuffer();
    if (interimThrottleTimerRef.current) clearTimeout(interimThrottleTimerRef.current);
    interimThrottleTimerRef.current = null;
    latestInterimRef.current = '';
    setInterimText('');
    onInterimRef.current?.('', activeChannelRef.current, false);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    wsRef.current?.close();
    wsRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setIsStreaming(false);
    setWsConnected(false);
    setAudioLevel(0);
    setIsClipping(false);
    onListeningStateChange?.(false);
  }

  async function handleFileUpload(file: File) {
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const result = String(reader.result || '');
      const base64 = result.split(',')[1];
      if (!base64) return;
      try {
        setInterimText(`Transcribing ${file.name} via Gemini 3.5 Transcribe…`);
        const resp = await fetch('/api/ai/transcribe-audio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: base64,
            mimeType: file.type || 'audio/mp3',
            channel: activeChannel,
          }),
        });
        const data = (await resp.json()) as { transcript?: string; error?: string };
        setInterimText('');
        if (!resp.ok) {
          setErrorMsg(data.error || 'Audio file transcription failed');
          return;
        }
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

  return (
    <div className="bg-[#12151D] border border-white/10 rounded-lg p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Volume2 className="w-4 h-4 text-[#D4A853] shrink-0" />
          <h3 className="text-xs font-semibold text-white truncate">
            Live Audio & Voice Recognition
          </h3>
          {isStreaming && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              {wsConnected ? 'Listening Live' : 'Mic Active'}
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
              if (f) handleFileUpload(f);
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
            onClick={isStreaming ? stopCapture : () => startCapture()}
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
          <label className="block text-[11px] text-neutral-400 mb-1">Voice Engine</label>
          <select
            value={voiceEngine}
            onChange={(e) => {
              const nextEng = e.target.value as VoiceEngineType;
              setVoiceEngine(nextEng);
              if (isStreamingRef.current) {
                stopCapture();
                setTimeout(() => startCapture(nextEng), 100);
              }
            }}
            className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-[#D4A853] font-medium"
          >
            <option value="instant_local">Instant Browser / OS Voice (~120ms)</option>
            <option value="local_whisper">Dual-Stage Offline Whisper (Large-v3-Turbo + Base)</option>
            <option value="gemini_live">Gemini Live Cloud (3.5)</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-neutral-400 mb-1">Input Device</label>
          <select
            value={selectedDeviceId}
            onChange={(e) => setSelectedDeviceId(e.target.value)}
            className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-neutral-200"
          >
            {devices.length === 0 ? (
              <option value="">Default Sound Mixer / Mic</option>
            ) : (
              devices.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Audio Interface ${i + 1}`}
                </option>
              ))
            )}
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
              {interimText || 'Listening to all speech & music… speak normally.'}
            </span>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2 text-xs text-red-300 bg-red-950/40 border border-red-500/30 rounded px-2.5 py-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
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
