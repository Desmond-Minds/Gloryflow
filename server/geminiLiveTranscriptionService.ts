import type http from 'http';
import { WebSocket, type WebSocketServer } from 'ws';
import { GoogleGenAI, Modality, type LiveConnectConfig, type LiveServerMessage } from '@google/genai';
import { agentEventBus } from './agentEventBus.ts';
import { extractGeminiErrorMessage, isGeminiConfigured } from './aiClient.ts';
import { withTimeout } from './aiProviders.ts';
import { hotStandbyOrchestrator } from './hotStandbyOrchestrator.ts';
import { sttProviderManager } from './sttProviderManager.ts';

/**
 * Isolated Gemini Live API Transcription Service
 * ----------------------------------------------
 * - Uses the Gemini Live API v1beta bidirectional WebSocket endpoint (`apiVersion: 'v1beta'`)
 * - Primary model:  `gemini-transcribe-live-1` (text-only low-latency live transcription)
 * - Fallback model: `gemini-3.5-transcribe-live` (automatic seamless failover)
 * - Loads `GEMINI_API_KEY` cleanly from `process.env` (never hardcoded)
 * - Detects >5s connection/handshake timeouts, >5s active-speech response timeouts,
 *   WebSocket disconnects, 500/503 server errors, and 429 Resource Exhausted errors
 * - Maintains an in-memory 3-5 second rolling PCM16 audio buffer and replays it into
 *   the backup session on failover so no spoken words from the pulpit are lost
 */

export const GEMINI_LIVE_API_VERSION = 'v1beta' as const;
export const GEMINI_LIVE_PRIMARY_MODEL = 'gemini-transcribe-live-1' as const;
export const GEMINI_LIVE_FALLBACK_MODEL = 'gemini-3.5-transcribe-live' as const;
export const GEMINI_LIVE_HANDSHAKE_TIMEOUT_MS = 5_000;
export const GEMINI_LIVE_RESPONSE_TIMEOUT_MS = 5_000;
export const GEMINI_LIVE_ROLLING_BUFFER_MS = 4_500; // Lightweight 3-5s rolling PCM buffer
export const GEMINI_LIVE_BACKUP_STATUS_MESSAGE = 'Switched to backup transcription model';

const GEMINI_LIVE_ALLOWED_MODELS = new Set<string>([
  GEMINI_LIVE_PRIMARY_MODEL,
  GEMINI_LIVE_FALLBACK_MODEL,
  'gemini-4-live',
  'gemini-4-live-translate',
]);

const GEMINI_LIVE_ROLLOVER_MODELS = [
  GEMINI_LIVE_PRIMARY_MODEL,
  GEMINI_LIVE_FALLBACK_MODEL,
  'gemini-4-live',
  'gemini-4-live-translate',
] as const;

const SESSION_PREWARM_MS = 8 * 60 * 1000; // Warm replacement 2 min before Gemini Live's ~10 min cap
const SESSION_HARD_ROLLOVER_MS = 9 * 60 * 1000 + 30 * 1000;
const OVERLAP_BRIDGE_MS = 1_500;
const HEARTBEAT_INTERVAL_MS = 20_000;
const RESPONSE_WATCHDOG_INTERVAL_MS = 1_000;
const SPEECH_RMS_THRESHOLD = 0.015; // Normalized PCM16 energy floor to ignore silence during response-stall checks
const MIN_SPEECH_FRAMES_FOR_STALL = 6;
const PCM16_BYTES_PER_MS = 32; // 16,000 samples/sec * 2 bytes/sample / 1000ms
const MAX_ROLLING_BUFFER_BYTES = 256 * 1024; // ~8s hard memory ceiling per connection

export interface RollingAudioChunk {
  audioBase64: string;
  timestampMs: number;
  durationMs: number;
  byteLength: number;
}

export class RollingAudioBuffer {
  private readonly windowMs: number;
  private readonly maxBytes: number;
  private chunks: RollingAudioChunk[] = [];
  private totalBytes = 0;

  constructor(windowMs = GEMINI_LIVE_ROLLING_BUFFER_MS, maxBytes = MAX_ROLLING_BUFFER_BYTES) {
    this.windowMs = Math.max(3_000, Math.min(5_000, windowMs));
    this.maxBytes = Math.max(64 * 1024, maxBytes);
  }

  private estimateBase64ByteLength(b64: string): number {
    const len = b64.length;
    if (len === 0) return 0;
    const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((len * 3) / 4) - padding);
  }

  push(audioBase64: string, nowMs = Date.now()): void {
    if (!audioBase64) return;
    const byteLength = this.estimateBase64ByteLength(audioBase64);
    if (byteLength <= 0) return;
    const durationMs = Math.max(1, Math.round(byteLength / PCM16_BYTES_PER_MS));

    this.chunks.push({
      audioBase64,
      timestampMs: nowMs,
      durationMs,
      byteLength,
    });
    this.totalBytes += byteLength;
    this.prune(nowMs);
  }

  prune(nowMs = Date.now()): void {
    const cutoff = nowMs - this.windowMs;
    while (
      this.chunks.length > 0 &&
      (this.chunks[0].timestampMs < cutoff || this.totalBytes > this.maxBytes)
    ) {
      const removed = this.chunks.shift();
      if (removed) {
        this.totalBytes = Math.max(0, this.totalBytes - removed.byteLength);
      }
    }
  }

  getReplayChunks(nowMs = Date.now()): { chunks: RollingAudioChunk[]; totalDurationMs: number } {
    this.prune(nowMs);
    const snapshot = this.chunks.slice();
    const totalDurationMs = snapshot.reduce((acc, item) => acc + item.durationMs, 0);
    return { chunks: snapshot, totalDurationMs };
  }

  size(): number {
    return this.chunks.length;
  }

  clear(): void {
    this.chunks = [];
    this.totalBytes = 0;
  }
}

export type GeminiLiveFailoverReason =
  | 'handshake_timeout'
  | 'response_timeout'
  | 'websocket_disconnect'
  | 'server_error'
  | 'quota_rate_limit'
  | 'model_unavailable'
  | 'upstream_error'
  | 'auth_error';

export interface GeminiLiveFailureClassification {
  shouldFailover: boolean;
  reason: GeminiLiveFailoverReason;
  detail: string;
}

export function classifyGeminiLiveFailure(
  errOrMessage: unknown,
  context?: { isTimeout?: boolean; isDisconnect?: boolean; closeCode?: number; closeReason?: string }
): GeminiLiveFailureClassification {
  const raw =
    errOrMessage instanceof Error
      ? errOrMessage.message
      : typeof errOrMessage === 'string'
      ? errOrMessage
      : errOrMessage && typeof errOrMessage === 'object' && 'message' in errOrMessage
      ? String((errOrMessage as { message?: unknown }).message)
      : String(errOrMessage ?? '');

  const detail = [raw, context?.closeReason].filter(Boolean).join(' ').trim() || 'Unknown Gemini Live error';
  const lower = detail.toLowerCase();

  // Explicit invalid API key cannot be fixed by switching Gemini models
  if (lower.includes('api_key_invalid') || lower.includes('invalid api key') || lower.includes('no_gemini_key')) {
    return { shouldFailover: false, reason: 'auth_error', detail };
  }

  if (
    context?.isTimeout ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('etimedout') ||
    lower.includes('deadline_exceeded')
  ) {
    return { shouldFailover: true, reason: 'handshake_timeout', detail };
  }

  if (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('resource exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('rate-limit') ||
    lower.includes('too many requests')
  ) {
    return { shouldFailover: true, reason: 'quota_rate_limit', detail };
  }

  if (
    lower.includes('500') ||
    lower.includes('502') ||
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('internal') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('backend error') ||
    context?.closeCode === 1011 ||
    context?.closeCode === 1013
  ) {
    return { shouldFailover: true, reason: 'server_error', detail };
  }

  if (
    lower.includes('404') ||
    lower.includes('not_found') ||
    lower.includes('not found') ||
    lower.includes('unsupported model') ||
    lower.includes('unimplemented') ||
    context?.closeCode === 1008
  ) {
    return { shouldFailover: true, reason: 'model_unavailable', detail };
  }

  if (context?.isDisconnect || lower.includes('websocket') || lower.includes('econnreset') || lower.includes('closed')) {
    return { shouldFailover: true, reason: 'websocket_disconnect', detail };
  }

  return { shouldFailover: true, reason: 'upstream_error', detail };
}

export function computePcm16Base64Rms(audioBase64: string): number {
  try {
    const buf = Buffer.from(audioBase64, 'base64');
    const sampleCount = Math.floor(buf.length / 2);
    if (sampleCount === 0) return 0;
    const step = Math.max(1, Math.floor(sampleCount / 128));
    let sumSq = 0;
    let counted = 0;
    for (let i = 0; i < sampleCount; i += step) {
      const sample = buf.readInt16LE(i * 2) / 32768;
      sumSq += sample * sample;
      counted += 1;
    }
    return counted > 0 ? Math.sqrt(sumSq / counted) : 0;
  } catch {
    return 0;
  }
}

export function buildGeminiLiveTranscriptionConfig(model: string): LiveConnectConfig {
  // Primary and fallback dedicated live transcription models: text-only output optimized for low latency
  if (model === GEMINI_LIVE_PRIMARY_MODEL || model === GEMINI_LIVE_FALLBACK_MODEL) {
    return {
      responseModalities: [Modality.TEXT],
      inputAudioTranscription: {
        languageCodes: [],
      },
    };
  }
  if (model === 'gemini-4-live-translate') {
    return {
      responseModalities: [Modality.AUDIO],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      translationConfig: {
        targetLanguageCode: 'en',
        echoTargetLanguage: false,
      },
    };
  }
  return {
    responseModalities: [Modality.AUDIO],
    inputAudioTranscription: {},
    systemInstruction:
      'Listen silently to live church audio for accurate real-time transcription. Do not generate spoken commentary.',
  };
}

export interface GeminiLiveSessionLike {
  sendRealtimeInput: (params: { audio: { data: string; mimeType: string } }) => void;
  close: () => void;
}

export interface GeminiLiveConnectArgs {
  model: string;
  config: LiveConnectConfig;
  callbacks: {
    onmessage: (message: LiveServerMessage) => void;
    onerror?: (err: unknown) => void;
    onclose?: (event?: { code?: number; reason?: string }) => void;
  };
}

export type GeminiLiveConnector = (args: GeminiLiveConnectArgs) => Promise<GeminiLiveSessionLike>;

// Module-scope v1beta GoogleGenAI client cache, refreshed automatically if GEMINI_API_KEY changes
let cachedLiveClientKey = '';
let cachedLiveClient: GoogleGenAI | null = null;

export function getGeminiLiveClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('NO_GEMINI_KEY: GEMINI_API_KEY is not configured.');
  }
  if (!cachedLiveClient || cachedLiveClientKey !== apiKey) {
    cachedLiveClientKey = apiKey;
    cachedLiveClient = new GoogleGenAI({
      apiKey,
      apiVersion: GEMINI_LIVE_API_VERSION,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedLiveClient;
}

const defaultLiveConnector: GeminiLiveConnector = async (args) => {
  const client = getGeminiLiveClient();
  return client.live.connect({
    model: args.model,
    config: args.config,
    callbacks: args.callbacks,
  });
};

function parseGoAwaySeconds(timeLeft: unknown): number {
  if (typeof timeLeft === 'number' && Number.isFinite(timeLeft) && timeLeft > 0) {
    return Math.round(timeLeft);
  }
  if (typeof timeLeft === 'string') {
    const m = timeLeft.match(/([\d.]+)\s*s?/i);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) return Math.round(n);
    }
  }
  return 60;
}

function extractTextFromLiveMessage(message: LiveServerMessage, model: string): {
  interimText: string;
  finalText: string;
} {
  const content = message.serverContent;
  const interimText = content?.interimInputTranscription?.text?.trim() || '';

  let finalText =
    model === 'gemini-4-live-translate'
      ? content?.outputTranscription?.text || content?.inputTranscription?.text || ''
      : content?.inputTranscription?.text || '';

  // For text-only transcription models, also accept direct modelTurn text parts if inputTranscription was omitted
  if (
    !finalText &&
    (model === GEMINI_LIVE_PRIMARY_MODEL || model === GEMINI_LIVE_FALLBACK_MODEL) &&
    Array.isArray(content?.modelTurn?.parts)
  ) {
    const textParts = content.modelTurn.parts
      .filter((p) => typeof p?.text === 'string' && !(p as { thought?: boolean }).thought)
      .map((p) => p.text || '')
      .join('')
      .trim();
    if (textParts) {
      finalText = textParts;
    }
  }

  return { interimText, finalText: finalText.trim() };
}

function resolveRequestedLiveModel(reqUrl: string | undefined, port: number): {
  initialModel: string;
  fallbackModel: string | null;
} {
  try {
    const parsedUrl = new URL(reqUrl || '/ws/live-audio', `http://127.0.0.1:${port}`);
    const requested = (parsedUrl.searchParams.get('model') || '').trim();

    if (requested === GEMINI_LIVE_FALLBACK_MODEL) {
      return { initialModel: GEMINI_LIVE_FALLBACK_MODEL, fallbackModel: null };
    }
    if (requested === 'gemini-4-live' || requested === 'gemini-4-live-translate') {
      return { initialModel: requested, fallbackModel: GEMINI_LIVE_FALLBACK_MODEL };
    }
    // Default live sermon & service transcription uses gemini-transcribe-live-1 first,
    // with automatic seamless failover to gemini-3.5-transcribe-live.
    if (!requested || requested === GEMINI_LIVE_PRIMARY_MODEL) {
      return {
        initialModel: GEMINI_LIVE_PRIMARY_MODEL,
        fallbackModel: GEMINI_LIVE_FALLBACK_MODEL,
      };
    }
    if (GEMINI_LIVE_ALLOWED_MODELS.has(requested)) {
      return {
        initialModel: requested,
        fallbackModel: requested === GEMINI_LIVE_FALLBACK_MODEL ? null : GEMINI_LIVE_FALLBACK_MODEL,
      };
    }
  } catch {
    // fall through to default
  }
  return {
    initialModel: GEMINI_LIVE_PRIMARY_MODEL,
    fallbackModel: GEMINI_LIVE_FALLBACK_MODEL,
  };
}

function safeCloseLiveSession(session: GeminiLiveSessionLike | null | undefined): void {
  if (!session) return;
  try {
    session.close();
  } catch {
    // Ignore already-closed socket errors
  }
}

export interface GeminiLiveHandlerOptions {
  port?: number;
  handshakeTimeoutMs?: number;
  responseTimeoutMs?: number;
  rollingBufferMs?: number;
  connectLiveSession?: GeminiLiveConnector;
  skipEnvCheck?: boolean;
  logger?: Pick<Console, 'info' | 'warn' | 'error'>;
}

export function createGeminiLiveConnectionHandler(options: GeminiLiveHandlerOptions = {}) {
  const port = options.port ?? 3000;
  const handshakeTimeoutMs = options.handshakeTimeoutMs ?? GEMINI_LIVE_HANDSHAKE_TIMEOUT_MS;
  const responseTimeoutMs = options.responseTimeoutMs ?? GEMINI_LIVE_RESPONSE_TIMEOUT_MS;
  const rollingBufferMs = options.rollingBufferMs ?? GEMINI_LIVE_ROLLING_BUFFER_MS;
  const connectLiveSession = options.connectLiveSession ?? defaultLiveConnector;
  const logger = options.logger ?? console;

  return async function handleGeminiLiveConnection(clientWs: WebSocket, req?: http.IncomingMessage) {
    const sendJson = (obj: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(obj));
        } catch {
          // Ignore send errors on closing socket
        }
      }
    };

    if (!options.skipEnvCheck && !isGeminiConfigured()) {
      sendJson({
        type: 'error',
        code: 'NO_GEMINI_KEY',
        message:
          'GEMINI_API_KEY is not configured. Add it in Settings or your .env file, or switch to another configured online model.',
      });
      return;
    }

    const { initialModel, fallbackModel } = resolveRequestedLiveModel(req?.url, port);

    let activeModel = initialModel;
    let liveSession: GeminiLiveSessionLike | null = null;
    let standbySession: GeminiLiveSessionLike | null = null;
    let activeSessionToken = 0;
    let isClosing = false;
    let rolloverInFlight = false;
    let failoverInFlight = false;
    let hasFailedOverToBackup = activeModel === GEMINI_LIVE_FALLBACK_MODEL;
    let missedPongs = 0;

    // Active-speech response timeout tracking (detects >5s stall only while speech is flowing)
    let speechAwaitingResponseSince = 0;
    let speechFramesWithoutResponse = 0;

    // Lightweight 3-5 second in-memory rolling PCM16 audio buffer for zero-word-loss failover replay
    const rollingAudioBuffer = new RollingAudioBuffer(rollingBufferMs);

    let prewarmTimer: ReturnType<typeof setTimeout> | null = null;
    let hardRolloverTimer: ReturnType<typeof setTimeout> | null = null;
    let overlapSwapTimer: ReturnType<typeof setTimeout> | null = null;

    const clearRolloverTimers = () => {
      if (prewarmTimer) {
        clearTimeout(prewarmTimer);
        prewarmTimer = null;
      }
      if (hardRolloverTimer) {
        clearTimeout(hardRolloverTimer);
        hardRolloverTimer = null;
      }
      if (overlapSwapTimer) {
        clearTimeout(overlapSwapTimer);
        overlapSwapTimer = null;
      }
    };

    const cleanup = () => {
      if (isClosing) return;
      isClosing = true;
      clearInterval(heartbeatTimer);
      clearInterval(responseWatchdogTimer);
      clearRolloverTimers();
      safeCloseLiveSession(liveSession);
      safeCloseLiveSession(standbySession);
      liveSession = null;
      standbySession = null;
      rollingAudioBuffer.clear();
    };

    const heartbeatTimer = setInterval(() => {
      if (clientWs.readyState !== WebSocket.OPEN) {
        cleanup();
        return;
      }
      if (missedPongs >= 2) {
        cleanup();
        try {
          clientWs.terminate();
        } catch {
          // ignore
        }
        return;
      }
      missedPongs += 1;
      try {
        clientWs.ping();
      } catch {
        cleanup();
      }
    }, HEARTBEAT_INTERVAL_MS);

    clientWs.on('pong', () => {
      missedPongs = 0;
    });

    const canFailoverToBackup = (): boolean =>
      Boolean(
        fallbackModel &&
          !hasFailedOverToBackup &&
          !failoverInFlight &&
          !isClosing &&
          activeModel !== fallbackModel
      );

    const replayRollingBufferInto = (session: GeminiLiveSessionLike): { chunks: number; durationMs: number } => {
      const { chunks, totalDurationMs } = rollingAudioBuffer.getReplayChunks(Date.now());
      let sent = 0;
      for (const chunk of chunks) {
        if (isClosing) break;
        try {
          session.sendRealtimeInput({
            audio: { data: chunk.audioBase64, mimeType: 'audio/pcm;rate=16000' },
          });
          sent += 1;
        } catch {
          break;
        }
      }
      return { chunks: sent, durationMs: totalDurationMs };
    };

    const connectSessionWithTimeout = async (
      model: string,
      sessionId: number,
      isStandby = false
    ): Promise<GeminiLiveSessionLike> => {
      let openedSession: GeminiLiveSessionLike | null = null;
      let timedOut = false;

      const connectPromise = connectLiveSession({
        model,
        config: buildGeminiLiveTranscriptionConfig(model),
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (isClosing || sessionId !== activeSessionToken) return;

            // Any upstream message confirms the session is alive and responding
            speechAwaitingResponseSince = 0;
            speechFramesWithoutResponse = 0;

            const goAway = (message as { goAway?: { timeLeft?: unknown } }).goAway;
            if (goAway) {
              const secs = parseGoAwaySeconds(goAway.timeLeft);
              void initiateProactiveRollover('go_away_warning', secs);
            }

            const { interimText, finalText } = extractTextFromLiveMessage(message, model);

            if (interimText) {
              sendJson({
                type: 'interim',
                text: interimText,
                elapsedFormatted: agentEventBus.getElapsedFormatted(),
                providerId: 'gemini-live',
                model,
              });
            }

            if (finalText) {
              sttProviderManager.recordSuccess('gemini-live');
              hotStandbyOrchestrator.recordActiveHeartbeat('gemini-live', { receivedTranscript: true });
              const reconciled = hotStandbyOrchestrator.reconcileTranscriptSegment({
                providerId: 'gemini-live',
                text: finalText,
              });
              if (reconciled.accepted && reconciled.trimmedText) {
                sendJson({
                  type: 'final',
                  text: reconciled.trimmedText,
                  elapsedFormatted: agentEventBus.getElapsedFormatted(),
                  providerId: 'gemini-live',
                  model,
                  overlapWordsRemoved: reconciled.overlapWordsRemoved,
                });
              }
            }
          },
          onerror: (err: unknown) => {
            if (isClosing || sessionId !== activeSessionToken) return;
            const classified = classifyGeminiLiveFailure(err);

            if (classified.shouldFailover && canFailoverToBackup()) {
              void triggerSeamlessBackupFailover(classified.reason, classified.detail, false);
              return;
            }

            const msg = classified.detail;
            sttProviderManager.recordFailure('gemini-live', msg);
            sendJson({ type: 'error', message: msg, model: activeModel });
          },
          onclose: (closeEvent?: { code?: number; reason?: string }) => {
            // Ignore intentional closes of retired or failed-over sessions
            if (isClosing || sessionId !== activeSessionToken) return;

            if (canFailoverToBackup()) {
              const classified = classifyGeminiLiveFailure(closeEvent?.reason || 'WebSocket disconnected', {
                isDisconnect: true,
                closeCode: closeEvent?.code,
                closeReason: closeEvent?.reason,
              });
              if (classified.shouldFailover) {
                void triggerSeamlessBackupFailover(classified.reason, classified.detail, false);
                return;
              }
            }

            if (clientWs.readyState === WebSocket.OPEN) {
              sendJson({ type: 'reconnect', reason: 'upstream_closed', model: activeModel });
              cleanup();
              try {
                clientWs.close(1012, 'Upstream closed');
              } catch {
                // ignore
              }
            }
          },
        },
      }).then((session) => {
        openedSession = session;
        if (timedOut || isClosing || (!isStandby && sessionId !== activeSessionToken)) {
          // Safely close any late-arriving WebSocket session so zero dangling connections remain
          safeCloseLiveSession(session);
        }
        return session;
      });

      try {
        return await withTimeout(
          connectPromise,
          handshakeTimeoutMs,
          `Gemini Live API handshake timeout (${model} > ${handshakeTimeoutMs}ms)`
        );
      } catch (err) {
        timedOut = true;
        safeCloseLiveSession(openedSession);
        throw err;
      }
    };

    const armSessionTimers = () => {
      if (prewarmTimer) clearTimeout(prewarmTimer);
      if (hardRolloverTimer) clearTimeout(hardRolloverTimer);

      prewarmTimer = setTimeout(() => {
        if (!isClosing && clientWs.readyState === WebSocket.OPEN) {
          void initiateProactiveRollover('approaching_session_limit', 120);
        }
      }, SESSION_PREWARM_MS);

      hardRolloverTimer = setTimeout(() => {
        if (!isClosing && !rolloverInFlight && !failoverInFlight && clientWs.readyState === WebSocket.OPEN) {
          sendJson({ type: 'reconnect', reason: 'session_refresh', model: activeModel });
          cleanup();
          setTimeout(() => {
            try {
              clientWs.close(1012, 'Session refresh');
            } catch {
              // ignore
            }
          }, 150);
        }
      }, SESSION_HARD_ROLLOVER_MS);
    };

    const triggerSeamlessBackupFailover = async (
      reason: GeminiLiveFailoverReason,
      detail: string,
      duringInitialConnect: boolean
    ): Promise<boolean> => {
      if (!fallbackModel || isClosing || failoverInFlight || hasFailedOverToBackup) {
        return false;
      }
      failoverInFlight = true;
      const previousModel = activeModel;
      const failoverStartMs = Date.now();

      // 1. Safely close the failed primary WebSocket session so zero dangling connections remain
      const failedSession = liveSession;
      liveSession = null;
      activeSessionToken += 1;
      const backupToken = activeSessionToken;
      safeCloseLiveSession(failedSession);

      speechAwaitingResponseSince = 0;
      speechFramesWithoutResponse = 0;

      logger.warn(
        `[GeminiLive] Primary model (${previousModel}) failed [${reason}]: ${detail}. Initiating failover to ${fallbackModel}.`
      );

      try {
        // 2. Open a fresh v1beta Live API WebSocket session using gemini-3.5-transcribe-live
        const backupSession = await connectSessionWithTimeout(fallbackModel, backupToken);

        if (isClosing || clientWs.readyState !== WebSocket.OPEN) {
          safeCloseLiveSession(backupSession);
          failoverInFlight = false;
          return false;
        }

        activeModel = fallbackModel;
        liveSession = backupSession;
        hasFailedOverToBackup = true;
        failoverInFlight = false;

        // 3. Replay the 3-5s rolling audio buffer into the backup session so zero spoken words are lost
        const replayed = replayRollingBufferInto(backupSession);
        const latencyMs = Date.now() - failoverStartMs;

        armSessionTimers();
        sttProviderManager.recordSuccess('gemini-live', latencyMs);
        hotStandbyOrchestrator.recordActiveHeartbeat('gemini-live', { latencyMs });

        // 4. Log & emit a non-intrusive status message without resetting the live caption screen
        logger.info(
          `[GeminiLive] ${GEMINI_LIVE_BACKUP_STATUS_MESSAGE} (${previousModel} -> ${fallbackModel}, reason=${reason}, replayed=${replayed.chunks} chunks / ${replayed.durationMs}ms, ${latencyMs}ms)`
        );

        agentEventBus.updateAgent('agent1_transcription', {
          status: 'active',
          activeProvider: 'gemini-live',
          detail: `${GEMINI_LIVE_BACKUP_STATUS_MESSAGE} (${fallbackModel})`,
        });

        if (duringInitialConnect) {
          sendJson({
            type: 'connected',
            model: activeModel,
            previousModel,
            fallbackActivated: true,
            apiVersion: GEMINI_LIVE_API_VERSION,
            latencyMs,
            providerId: 'gemini-live',
            statusMessage: GEMINI_LIVE_BACKUP_STATUS_MESSAGE,
          });
          sendJson({
            type: 'status',
            level: 'info',
            model: activeModel,
            previousModel,
            reason,
            message: GEMINI_LIVE_BACKUP_STATUS_MESSAGE,
            replayedChunks: replayed.chunks,
            replayedMs: replayed.durationMs,
            latencyMs,
          });
        } else {
          sendJson({
            type: 'session_rolled_over',
            model: activeModel,
            previousModel,
            reason,
            fallbackActivated: true,
            message: GEMINI_LIVE_BACKUP_STATUS_MESSAGE,
            replayedChunks: replayed.chunks,
            replayedMs: replayed.durationMs,
            latencyMs,
          });
        }

        return true;
      } catch (backupErr) {
        failoverInFlight = false;
        hasFailedOverToBackup = true;
        const mapped = extractGeminiErrorMessage(backupErr);
        logger.error(`[GeminiLive] Backup model (${fallbackModel}) also failed: ${mapped.message}`);
        sttProviderManager.recordFailure('gemini-live', mapped.message);
        sendJson({
          type: 'error',
          status: mapped.status,
          model: fallbackModel,
          message: mapped.message,
        });
        cleanup();
        return false;
      }
    };

    // Detect >5s response stall on primary model while active speech audio is streaming
    const responseWatchdogTimer = setInterval(() => {
      if (
        isClosing ||
        failoverInFlight ||
        rolloverInFlight ||
        !liveSession ||
        !canFailoverToBackup() ||
        speechAwaitingResponseSince <= 0
      ) {
        return;
      }
      const stalledMs = Date.now() - speechAwaitingResponseSince;
      if (stalledMs > responseTimeoutMs && speechFramesWithoutResponse >= MIN_SPEECH_FRAMES_FOR_STALL) {
        void triggerSeamlessBackupFailover(
          'response_timeout',
          `No transcription response from ${activeModel} for ${stalledMs}ms during active speech`,
          false
        );
      }
    }, RESPONSE_WATCHDOG_INTERVAL_MS);

    const initiateProactiveRollover = async (reason: string, secondsRemaining: number) => {
      if (isClosing || rolloverInFlight || failoverInFlight || clientWs.readyState !== WebSocket.OPEN) return;
      rolloverInFlight = true;

      sendJson({
        type: 'session_expiring',
        model: activeModel,
        reason,
        secondsRemaining,
      });

      void hotStandbyOrchestrator.prewarmStandbyPool({
        sessionId: agentEventBus.getSessionId(),
        activeProviderId: 'gemini-live',
      });

      const candidates = [
        activeModel,
        ...GEMINI_LIVE_ROLLOVER_MODELS.filter((m) => m !== activeModel),
      ];

      let nextHandle: GeminiLiveSessionLike | null = null;
      let nextModel = activeModel;
      const nextToken = activeSessionToken + 1;
      const swapStartMs = Date.now();

      for (const candidate of candidates) {
        if (isClosing || clientWs.readyState !== WebSocket.OPEN) break;
        try {
          nextHandle = await connectSessionWithTimeout(candidate, nextToken, true);
          nextModel = candidate;
          break;
        } catch {
          // Try next Gemini Live model candidate
        }
      }

      if (isClosing || clientWs.readyState !== WebSocket.OPEN) {
        safeCloseLiveSession(nextHandle);
        rolloverInFlight = false;
        return;
      }

      if (!nextHandle) {
        rolloverInFlight = false;
        sendJson({
          type: 'session_expiring_failover',
          model: activeModel,
          reason,
          secondsRemaining,
          message:
            'Gemini Live session nearing timeout and replacement stream could not pre-warm — switching seamlessly to backup model.',
        });
        return;
      }

      standbySession = nextHandle;
      const previousModel = activeModel;
      const rolloverLatencyMs = Date.now() - swapStartMs;

      overlapSwapTimer = setTimeout(() => {
        if (isClosing || !standbySession) {
          rolloverInFlight = false;
          return;
        }
        const retiring = liveSession;
        activeSessionToken = nextToken;
        liveSession = standbySession;
        standbySession = null;
        activeModel = nextModel;
        rolloverInFlight = false;

        safeCloseLiveSession(retiring);
        armSessionTimers();

        sttProviderManager.recordSuccess('gemini-live', rolloverLatencyMs);
        agentEventBus.updateAgent('agent1_transcription', {
          status: 'active',
          activeProvider: 'gemini-live',
          detail: `Zero-gap rollover complete (${activeModel}, ${rolloverLatencyMs} ms)`,
        });
        sendJson({
          type: 'session_rolled_over',
          model: activeModel,
          previousModel,
          reason,
          latencyMs: rolloverLatencyMs,
        });
      }, OVERLAP_BRIDGE_MS);
    };

    // Attach client message/close listeners immediately so audio arriving during handshake/failover is buffered
    clientWs.on('message', (raw) => {
      if (isClosing) return;
      try {
        const payload = JSON.parse(raw.toString()) as { type?: string; audio?: string };
        if (payload.type === 'ping') {
          missedPongs = 0;
          hotStandbyOrchestrator.recordActiveHeartbeat('gemini-live');
          sendJson({ type: 'pong', ts: Date.now() });
          return;
        }
        if (payload.audio) {
          const nowMs = Date.now();
          // Always maintain the 3-5s rolling audio buffer in memory for failover replay
          rollingAudioBuffer.push(payload.audio, nowMs);

          // Track active speech energy when primary model is active to detect >5s response stalls
          if (liveSession && canFailoverToBackup()) {
            const rms = computePcm16Base64Rms(payload.audio);
            if (rms >= SPEECH_RMS_THRESHOLD) {
              if (speechAwaitingResponseSince === 0) {
                speechAwaitingResponseSince = nowMs;
              }
              speechFramesWithoutResponse += 1;
            }
          }

          const audioFrame = {
            audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
          };

          if (liveSession && !failoverInFlight) {
            try {
              liveSession.sendRealtimeInput(audioFrame);
            } catch (sendErr) {
              const classified = classifyGeminiLiveFailure(sendErr, { isDisconnect: true });
              if (classified.shouldFailover && canFailoverToBackup()) {
                void triggerSeamlessBackupFailover(classified.reason, classified.detail, false);
              }
            }
          }

          // Dual-feed PCM during proactive 1.5s zero-gap rollover bridge
          if (standbySession) {
            try {
              standbySession.sendRealtimeInput(audioFrame);
            } catch {
              // ignore transient send error during rollover
            }
          }
        }
      } catch {
        // Ignore malformed frame
      }
    });

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);

    // Connect primary Gemini Live session (gemini-transcribe-live-1 on v1beta) with 5s timeout + auto failover
    const connectStartMs = Date.now();
    try {
      activeSessionToken = 1;
      liveSession = await connectSessionWithTimeout(activeModel, activeSessionToken);

      if (isClosing || clientWs.readyState !== WebSocket.OPEN) {
        safeCloseLiveSession(liveSession);
        liveSession = null;
        return;
      }

      // Replay any audio frames buffered while the initial handshake was completing
      if (rollingAudioBuffer.size() > 0) {
        replayRollingBufferInto(liveSession);
      }

      armSessionTimers();
      const latencyMs = Date.now() - connectStartMs;
      sttProviderManager.recordSuccess('gemini-live', latencyMs);
      sttProviderManager.setActiveSttProvider('gemini-live', `Gemini Live WebSocket stream connected (${activeModel})`);
      hotStandbyOrchestrator.recordActiveHeartbeat('gemini-live', { latencyMs });

      void hotStandbyOrchestrator.prewarmStandbyPool({
        sessionId: agentEventBus.getSessionId(),
        activeProviderId: 'gemini-live',
      });

      agentEventBus.updateAgent('agent1_transcription', {
        status: 'active',
        activeProvider: 'gemini-live',
        detail: `Streaming Gemini Live (${activeModel}, ${latencyMs} ms)`,
      });

      sendJson({
        type: 'connected',
        model: activeModel,
        apiVersion: GEMINI_LIVE_API_VERSION,
        latencyMs,
        providerId: 'gemini-live',
      });
    } catch (err) {
      const classified = classifyGeminiLiveFailure(err);
      if (classified.shouldFailover && canFailoverToBackup()) {
        await triggerSeamlessBackupFailover(classified.reason, classified.detail, true);
        return;
      }

      const mapped = extractGeminiErrorMessage(err);
      sttProviderManager.recordFailure('gemini-live', mapped.message);
      sendJson({ type: 'error', status: mapped.status, message: mapped.message });
      cleanup();
    }
  };
}

export function attachGeminiLiveTranscriptionHandler(
  wss: WebSocketServer,
  options: GeminiLiveHandlerOptions = {}
): void {
  const handler = createGeminiLiveConnectionHandler(options);
  wss.on('connection', (clientWs, req) => {
    void handler(clientWs, req);
  });
}
