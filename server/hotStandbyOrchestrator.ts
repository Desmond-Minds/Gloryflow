import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Modality, type LiveServerMessage } from '@google/genai';
import WebSocket from 'ws';
import type {
  FailbackPolicy,
  FailoverFailureReason,
  FailoverScenarioTestResult,
  FailoverTestSuiteReport,
  HotStandbyConfig,
  HotStandbyDashboardSnapshot,
  HotStandbyFailoverLog,
  StandbyConnectionState,
  StandbyProviderRow,
  StandbyReadinessState,
  StandbyRole,
  SttProviderId,
} from '../shared/types.ts';
import {
  isAssemblyAIConfigured,
  isCloudflareConfigured,
  isDeepgramConfigured,
  isGeminiConfigured,
  isGroqConfigured,
  isMistralConfigured,
  liveAi,
} from './aiClient.ts';
import { agentEventBus } from './agentEventBus.ts';
import { withTimeout } from './aiProviders.ts';
import { DATA_DIR } from './data/persistence.ts';
import {
  CHURCH_NIGERIAN_VOCAB_HINTS,
  DEFAULT_STT_PRIORITY,
  sttProviderManager,
} from './sttProviderManager.ts';

const STANDBY_CONFIG_PATH = path.join(DATA_DIR, 'hot-standby-config.json');

export interface ProviderStandbyCapability {
  id: SttProviderId;
  supportsPersistentStandby: boolean;
  billingNote: string;
  standbyStrategy: 'persistent_ws' | 'warm_prepared' | 'local_dormant';
}

export const PROVIDER_STANDBY_CAPABILITIES: Record<SttProviderId, ProviderStandbyCapability> = {
  'gemini-live': {
    id: 'gemini-live',
    supportsPersistentStandby: true,
    billingNote:
      'Persistent WebSocket standby holds an idle session with zero audio transmitted; subject to ~9m session recycle & Gemini Live quota.',
    standbyStrategy: 'persistent_ws',
  },
  'deepgram-nova3': {
    id: 'deepgram-nova3',
    supportsPersistentStandby: true,
    billingNote:
      'Supports genuine Hot Standby via WebSocket KeepAlive frames (zero audio transmitted while idle); billed primarily on streamed audio duration.',
    standbyStrategy: 'persistent_ws',
  },
  'assemblyai-universal': {
    id: 'assemblyai-universal',
    supportsPersistentStandby: false,
    billingNote:
      'Warm Standby only (credentials validated + church word_boost prepared). Persistent idle sockets avoided to prevent idle session duration billing.',
    standbyStrategy: 'warm_prepared',
  },
  'groq-whisper': {
    id: 'groq-whisper',
    supportsPersistentStandby: false,
    billingNote:
      'Stateless REST Warm Standby: credentials validated & church prompt pre-built with zero idle cost.',
    standbyStrategy: 'warm_prepared',
  },
  'cloudflare-whisper': {
    id: 'cloudflare-whisper',
    supportsPersistentStandby: false,
    billingNote:
      'Stateless Edge REST Warm Standby: account token validated & model endpoint ready with zero idle cost.',
    standbyStrategy: 'warm_prepared',
  },
  'mistral-voxtral': {
    id: 'mistral-voxtral',
    supportsPersistentStandby: false,
    billingNote:
      'Stateless REST Warm Standby: credentials validated & adapter prepared with zero idle cost.',
    standbyStrategy: 'warm_prepared',
  },
  'offline-fallback': {
    id: 'offline-fallback',
    supportsPersistentStandby: false,
    billingNote:
      'Emergency local fallback (Browser/OS Speech + local Bible DB). Zero cloud cost, dormant until all cloud providers fail.',
    standbyStrategy: 'local_dormant',
  },
};

export interface PrewarmedLiveSession {
  providerId: SttProviderId;
  kind: 'deepgram-ws' | 'gemini-live';
  model: string;
  openedAt: number;
  lastHeartbeatAt: number;
  ws?: WebSocket;
  geminiSession?: Awaited<ReturnType<typeof liveAi.live.connect>>;
  keepAliveTimer?: ReturnType<typeof setInterval>;
  recycleTimer?: ReturnType<typeof setTimeout>;
  onExternalMessage?: (msg: { type: 'interim' | 'final' | 'error' | 'close'; text?: string; message?: string }) => void;
  close: () => void;
}

interface ProviderStandbyState {
  role: StandbyRole;
  connectionState: StandbyConnectionState;
  readiness: StandbyReadinessState;
  lastHeartbeatAt: string | null;
  lastTranscriptAt: string | null;
  latencySamples: number[];
  consecutiveFailures: number;
  consecutiveSlowCount: number;
  cooldownUntilMs: number;
  recoveredSinceMs: number | null;
  lastError: string | null;
  preparedContextHash: string | null;
  liveSession: PrewarmedLiveSession | null;
}

interface RecentTranscriptRecord {
  segmentId: string;
  providerId: string;
  text: string;
  normalizedWords: string[];
  timestampMs: number;
  audioOffsetMs?: number;
}

export interface ReconcileResult {
  accepted: boolean;
  deduped: boolean;
  trimmedText: string;
  overlapWordsRemoved: number;
  reason?: string;
}

function defaultHotStandbyConfig(): HotStandbyConfig {
  return {
    maxStandbyAgents: 2,
    rollingBufferSeconds: 8,
    failbackPolicy: 'manual',
    stableRecoveryMinutes: 3,
    standbyDisabled: [],
    health: {
      heartbeatIntervalMs: 10_000,
      stallTimeoutMs: 7_500,
      maxLatencyMs: 3_500,
      consecutiveFailuresThreshold: 2,
    },
  };
}

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function jaccardSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let intersect = 0;
  for (const w of setA) {
    if (setB.has(w)) intersect += 1;
  }
  const union = setA.size + setB.size - intersect;
  return union > 0 ? intersect / union : 0;
}

function isProviderConfiguredNow(id: SttProviderId): boolean {
  switch (id) {
    case 'gemini-live':
      return isGeminiConfigured();
    case 'deepgram-nova3':
      return isDeepgramConfigured();
    case 'assemblyai-universal':
      return isAssemblyAIConfigured();
    case 'groq-whisper':
      return isGroqConfigured();
    case 'cloudflare-whisper':
      return isCloudflareConfigured();
    case 'mistral-voxtral':
      return isMistralConfigured();
    case 'offline-fallback':
      return true;
    default:
      return false;
  }
}

export interface StandbyTransportAdapter {
  validateCredentials: (id: SttProviderId) => Promise<{ ok: boolean; latencyMs: number; error?: string }>;
  openPersistentSession?: (id: SttProviderId, model: string, vocabHints: string[]) => Promise<PrewarmedLiveSession | null>;
}

export class HotStandbyOrchestrator {
  private config: HotStandbyConfig;
  private states = new Map<SttProviderId, ProviderStandbyState>();
  private failoverLogs: HotStandbyFailoverLog[] = [];
  private recentSegments: RecentTranscriptRecord[] = [];
  private failoverCount = 0;
  private lastFailoverAt: string | null = null;
  private dedupedSegmentsTotal = 0;
  private isLiveSession = false;
  private currentSessionId = 'session-idle';
  private liveBufferDurationSec = 0;
  private operatorNotice: string | null = null;
  private pendingFailbackTo: SttProviderId | null = null;
  private recoveryTimer: ReturnType<typeof setInterval> | null = null;
  private prewarmInFlight = false;
  private readonly persistToDisk: boolean;
  private readonly adapter: StandbyTransportAdapter;

  // Test-only overrides (unused in production singleton)
  private overridePriority: SttProviderId[] | null = null;
  private overrideConfigured: Set<SttProviderId> | null = null;
  private overrideActiveProvider: SttProviderId | null = null;

  constructor(options?: {
    persistToDisk?: boolean;
    adapter?: StandbyTransportAdapter;
    priority?: SttProviderId[];
    configured?: SttProviderId[];
  }) {
    this.persistToDisk = options?.persistToDisk ?? true;
    this.overridePriority = options?.priority ?? null;
    this.overrideConfigured = options?.configured ? new Set(options.configured) : null;
    this.config = this.persistToDisk ? this.loadConfig() : defaultHotStandbyConfig();
    this.adapter = options?.adapter ?? {
      validateCredentials: (id) => this.defaultValidateCredentials(id),
      openPersistentSession: (id, model, vocabHints) =>
        this.defaultOpenPersistentSession(id, model, vocabHints),
    };

    for (const id of DEFAULT_STT_PRIORITY) {
      this.states.set(id, this.createInitialState(id));
    }

    if (this.persistToDisk) {
      this.startBackgroundRecoveryMonitor();
    }
  }

  private createInitialState(id: SttProviderId): ProviderStandbyState {
    const isOffline = id === 'offline-fallback';
    const configured = this.isConfigured(id);
    return {
      role: isOffline ? 'emergency_offline' : 'cold_backup',
      connectionState: isOffline ? 'local' : configured ? 'available' : 'unconfigured',
      readiness: isOffline ? 'available' : 'not_initialized',
      lastHeartbeatAt: null,
      lastTranscriptAt: null,
      latencySamples: [],
      consecutiveFailures: 0,
      consecutiveSlowCount: 0,
      cooldownUntilMs: 0,
      recoveredSinceMs: null,
      lastError: null,
      preparedContextHash: null,
      liveSession: null,
    };
  }

  private getState(id: SttProviderId): ProviderStandbyState {
    let st = this.states.get(id);
    if (!st) {
      st = this.createInitialState(id);
      this.states.set(id, st);
    }
    return st;
  }

  private isConfigured(id: SttProviderId): boolean {
    if (this.overrideConfigured) return this.overrideConfigured.has(id) || id === 'offline-fallback';
    return isProviderConfiguredNow(id);
  }

  private getPriorityOrder(): SttProviderId[] {
    if (this.overridePriority) return [...this.overridePriority];
    const snap = sttProviderManager.getManagedProvidersSnapshot();
    return snap.priority;
  }

  private isProviderDisabledGlobally(id: SttProviderId): boolean {
    if (this.overridePriority) return false;
    const snap = sttProviderManager.getManagedProvidersSnapshot();
    const row = snap.providers.find((p) => p.id === id);
    return row ? !row.enabled : false;
  }

  getActiveProviderId(): SttProviderId {
    if (this.overrideActiveProvider) return this.overrideActiveProvider;
    return sttProviderManager.getActiveSttProviderId();
  }

  private setActiveProviderInternal(id: SttProviderId, reason: string) {
    if (this.overridePriority) {
      this.overrideActiveProvider = id;
    } else {
      sttProviderManager.setActiveSttProvider(id, reason);
    }
  }

  private loadConfig(): HotStandbyConfig {
    const defaults = defaultHotStandbyConfig();
    try {
      if (!fs.existsSync(STANDBY_CONFIG_PATH)) return defaults;
      const raw = JSON.parse(fs.readFileSync(STANDBY_CONFIG_PATH, 'utf8')) as Partial<HotStandbyConfig>;
      const validIds = new Set<SttProviderId>(DEFAULT_STT_PRIORITY);
      return {
        maxStandbyAgents:
          typeof raw.maxStandbyAgents === 'number'
            ? Math.max(1, Math.min(3, Math.round(raw.maxStandbyAgents)))
            : defaults.maxStandbyAgents,
        rollingBufferSeconds:
          typeof raw.rollingBufferSeconds === 'number'
            ? Math.max(5, Math.min(10, Math.round(raw.rollingBufferSeconds)))
            : defaults.rollingBufferSeconds,
        failbackPolicy:
          raw.failbackPolicy === 'manual' ||
          raw.failbackPolicy === 'auto_after_stable' ||
          raw.failbackPolicy === 'keep_until_service_end' ||
          raw.failbackPolicy === 'safe_transition'
            ? raw.failbackPolicy
            : defaults.failbackPolicy,
        stableRecoveryMinutes:
          typeof raw.stableRecoveryMinutes === 'number'
            ? Math.max(1, Math.min(15, Math.round(raw.stableRecoveryMinutes)))
            : defaults.stableRecoveryMinutes,
        standbyDisabled: Array.isArray(raw.standbyDisabled)
          ? raw.standbyDisabled.filter((id): id is SttProviderId => validIds.has(id as SttProviderId))
          : [],
        health: {
          heartbeatIntervalMs:
            typeof raw.health?.heartbeatIntervalMs === 'number'
              ? Math.max(5_000, Math.min(30_000, raw.health.heartbeatIntervalMs))
              : defaults.health.heartbeatIntervalMs,
          stallTimeoutMs:
            typeof raw.health?.stallTimeoutMs === 'number'
              ? Math.max(4_000, Math.min(20_000, raw.health.stallTimeoutMs))
              : defaults.health.stallTimeoutMs,
          maxLatencyMs:
            typeof raw.health?.maxLatencyMs === 'number'
              ? Math.max(1_000, Math.min(10_000, raw.health.maxLatencyMs))
              : defaults.health.maxLatencyMs,
          consecutiveFailuresThreshold:
            typeof raw.health?.consecutiveFailuresThreshold === 'number'
              ? Math.max(1, Math.min(5, Math.round(raw.health.consecutiveFailuresThreshold)))
              : defaults.health.consecutiveFailuresThreshold,
        },
      };
    } catch {
      return defaults;
    }
  }

  private saveConfig() {
    if (!this.persistToDisk) return;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STANDBY_CONFIG_PATH, JSON.stringify(this.config, null, 2), 'utf8');
    } catch {
      // non-fatal
    }
  }

  getConfig(): HotStandbyConfig {
    return {
      ...this.config,
      standbyDisabled: [...this.config.standbyDisabled],
      health: { ...this.config.health },
    };
  }

  updateConfig(
    patch: Omit<Partial<HotStandbyConfig>, 'health'> & { health?: Partial<HotStandbyConfig['health']> }
  ) {
    if (typeof patch.maxStandbyAgents === 'number') {
      this.config.maxStandbyAgents = Math.max(1, Math.min(3, Math.round(patch.maxStandbyAgents)));
    }
    if (typeof patch.rollingBufferSeconds === 'number') {
      this.config.rollingBufferSeconds = Math.max(5, Math.min(10, Math.round(patch.rollingBufferSeconds)));
    }
    if (
      patch.failbackPolicy === 'manual' ||
      patch.failbackPolicy === 'auto_after_stable' ||
      patch.failbackPolicy === 'keep_until_service_end' ||
      patch.failbackPolicy === 'safe_transition'
    ) {
      this.config.failbackPolicy = patch.failbackPolicy;
    }
    if (typeof patch.stableRecoveryMinutes === 'number') {
      this.config.stableRecoveryMinutes = Math.max(1, Math.min(15, Math.round(patch.stableRecoveryMinutes)));
    }
    if (Array.isArray(patch.standbyDisabled)) {
      const validIds = new Set<SttProviderId>(DEFAULT_STT_PRIORITY);
      this.config.standbyDisabled = patch.standbyDisabled.filter((id): id is SttProviderId =>
        validIds.has(id as SttProviderId)
      );
      // Close any live standby session for newly standby-disabled providers
      for (const id of this.config.standbyDisabled) {
        const st = this.getState(id);
        if (st.liveSession) {
          st.liveSession.close();
          st.liveSession = null;
        }
        if (st.role === 'hot_standby' || st.role === 'warm_standby') {
          st.role = 'cold_backup';
          st.connectionState = this.isConfigured(id) ? 'available' : 'unconfigured';
          st.readiness = 'not_initialized';
        }
      }
    }
    if (patch.health && typeof patch.health === 'object') {
      if (typeof patch.health.heartbeatIntervalMs === 'number') {
        this.config.health.heartbeatIntervalMs = Math.max(5_000, Math.min(30_000, patch.health.heartbeatIntervalMs));
      }
      if (typeof patch.health.stallTimeoutMs === 'number') {
        this.config.health.stallTimeoutMs = Math.max(4_000, Math.min(20_000, patch.health.stallTimeoutMs));
      }
      if (typeof patch.health.maxLatencyMs === 'number') {
        this.config.health.maxLatencyMs = Math.max(1_000, Math.min(10_000, patch.health.maxLatencyMs));
      }
      if (typeof patch.health.consecutiveFailuresThreshold === 'number') {
        this.config.health.consecutiveFailuresThreshold = Math.max(
          1,
          Math.min(5, Math.round(patch.health.consecutiveFailuresThreshold))
        );
      }
    }
    this.saveConfig();
    if (this.isLiveSession) {
      void this.prewarmStandbyPool({ sessionId: this.currentSessionId });
    }
  }

  private async defaultValidateCredentials(
    id: SttProviderId
  ): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
    const res = await sttProviderManager.testProviderConnection(id);
    return { ok: res.ok, latencyMs: res.latencyMs, error: res.ok ? undefined : res.message };
  }

  private async defaultOpenPersistentSession(
    id: SttProviderId,
    model: string,
    vocabHints: string[]
  ): Promise<PrewarmedLiveSession | null> {
    if (id === 'deepgram-nova3') {
      const apiKey = process.env.DEEPGRAM_API_KEY?.trim();
      if (!apiKey) return null;
      const dgModel = model || 'nova-3';
      const params = new URLSearchParams({
        model: dgModel,
        encoding: 'linear16',
        sample_rate: '16000',
        channels: '1',
        language: 'en',
        smart_format: 'true',
        punctuate: 'true',
        interim_results: 'true',
      });
      // Boost top church/Nigerian English keyterms on Deepgram Nova-3
      for (const term of vocabHints.slice(0, 18)) {
        params.append('keyterm', term);
      }
      const wsUrl = `wss://api.deepgram.com/v1/listen?${params.toString()}`;
      return await new Promise<PrewarmedLiveSession | null>((resolve) => {
        let settled = false;
        const ws = new WebSocket(wsUrl, {
          headers: { Authorization: `Token ${apiKey}` },
          handshakeTimeout: 8_000,
        });
        const timeout = setTimeout(() => {
          if (!settled) {
            settled = true;
            try {
              ws.close();
            } catch {
              // ignore
            }
            resolve(null);
          }
        }, 8_500);

        const sessionObj: PrewarmedLiveSession = {
          providerId: 'deepgram-nova3',
          kind: 'deepgram-ws',
          model: dgModel,
          openedAt: Date.now(),
          lastHeartbeatAt: Date.now(),
          ws,
          close: () => {
            if (sessionObj.keepAliveTimer) clearInterval(sessionObj.keepAliveTimer);
            if (sessionObj.recycleTimer) clearTimeout(sessionObj.recycleTimer);
            try {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'CloseStream' }));
              }
              ws.close();
            } catch {
              // ignore
            }
          },
        };

        ws.on('open', () => {
          clearTimeout(timeout);
          sessionObj.lastHeartbeatAt = Date.now();
          // KeepAlive frame every 8s with ZERO audio sent so connection stays genuinely hot & idle
          sessionObj.keepAliveTimer = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              try {
                ws.send(JSON.stringify({ type: 'KeepAlive' }));
                sessionObj.lastHeartbeatAt = Date.now();
                const st = this.getState('deepgram-nova3');
                st.lastHeartbeatAt = new Date().toISOString();
              } catch {
                // handled on close
              }
            }
          }, 8_000);
          if (typeof sessionObj.keepAliveTimer.unref === 'function') {
            sessionObj.keepAliveTimer.unref();
          }
          if (!settled) {
            settled = true;
            resolve(sessionObj);
          }
        });

        ws.on('message', (raw) => {
          try {
            const data = JSON.parse(raw.toString()) as {
              type?: string;
              is_final?: boolean;
              channel?: { alternatives?: Array<{ transcript?: string }> };
            };
            const transcript = data.channel?.alternatives?.[0]?.transcript?.trim();
            if (transcript && sessionObj.onExternalMessage) {
              sessionObj.onExternalMessage({
                type: data.is_final ? 'final' : 'interim',
                text: transcript,
              });
            }
          } catch {
            // ignore non-JSON frames
          }
        });

        ws.on('error', (err) => {
          clearTimeout(timeout);
          if (!settled) {
            settled = true;
            resolve(null);
          } else {
            sessionObj.onExternalMessage?.({ type: 'error', message: String(err) });
          }
        });

        ws.on('close', () => {
          clearTimeout(timeout);
          if (sessionObj.keepAliveTimer) clearInterval(sessionObj.keepAliveTimer);
          const st = this.getState('deepgram-nova3');
          if (st.liveSession === sessionObj) {
            st.liveSession = null;
            if (st.role === 'hot_standby') {
              st.connectionState = 'prepared';
              st.readiness = 'ready_to_activate';
              st.role = 'warm_standby';
            }
          }
          sessionObj.onExternalMessage?.({ type: 'close' });
          if (!settled) {
            settled = true;
            resolve(null);
          }
        });
      });
    }

    if (id === 'gemini-live') {
      if (!isGeminiConfigured()) return null;
      const gModel =
        model === 'gemini-4-live' ||
        model === 'gemini-4-live-translate' ||
        model === 'gemini-3.5-transcribe-live'
          ? model
          : 'gemini-3.5-transcribe-live';
      const liveConfig =
        gModel === 'gemini-3.5-transcribe-live'
          ? {
              responseModalities: [Modality.TEXT],
              inputAudioTranscription: { languageCodes: [] },
            }
          : gModel === 'gemini-4-live-translate'
          ? {
              responseModalities: [Modality.AUDIO],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              translationConfig: {
                targetLanguageCode: 'en',
                echoTargetLanguage: false,
              },
            }
          : {
              responseModalities: [Modality.AUDIO],
              inputAudioTranscription: {},
              systemInstruction:
                'Listen silently to live church audio for accurate real-time transcription. Do not generate spoken commentary.',
            };
      try {
        const sessionObj: PrewarmedLiveSession = {
          providerId: 'gemini-live',
          kind: 'gemini-live',
          model: gModel,
          openedAt: Date.now(),
          lastHeartbeatAt: Date.now(),
          close: () => {
            if (sessionObj.keepAliveTimer) clearInterval(sessionObj.keepAliveTimer);
            if (sessionObj.recycleTimer) clearTimeout(sessionObj.recycleTimer);
            try {
              sessionObj.geminiSession?.close();
            } catch {
              // ignore
            }
          },
        };

        const liveSession = await withTimeout(
          liveAi.live.connect({
            model: gModel,
            config: liveConfig,
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;
                if (content?.interimInputTranscription?.text) {
                  sessionObj.onExternalMessage?.({
                    type: 'interim',
                    text: content.interimInputTranscription.text,
                  });
                }
                const finalTxt =
                  gModel === 'gemini-4-live-translate'
                    ? content?.outputTranscription?.text || content?.inputTranscription?.text
                    : content?.inputTranscription?.text;
                if (finalTxt) {
                  sessionObj.onExternalMessage?.({
                    type: 'final',
                    text: finalTxt,
                  });
                }
              },
              onerror: (err) => {
                sessionObj.onExternalMessage?.({ type: 'error', message: String(err) });
              },
              onclose: () => {
                const st = this.getState('gemini-live');
                if (st.liveSession === sessionObj) {
                  st.liveSession = null;
                  if (st.role === 'hot_standby') {
                    st.role = 'warm_standby';
                    st.connectionState = 'prepared';
                    st.readiness = 'ready_to_activate';
                  }
                }
                sessionObj.onExternalMessage?.({ type: 'close' });
              },
            },
          }),
          9_000,
          'Gemini Live Hot Standby pre-warm'
        );

        sessionObj.geminiSession = liveSession;
        sessionObj.lastHeartbeatAt = Date.now();
        // Proactively recycle standby Gemini Live session at 8 minutes before 10m server expiry
        sessionObj.recycleTimer = setTimeout(() => {
          const st = this.getState('gemini-live');
          if (st.liveSession === sessionObj && st.role === 'hot_standby') {
            sessionObj.close();
            st.liveSession = null;
            st.role = 'warm_standby';
            st.connectionState = 'prepared';
            st.readiness = 'ready_to_activate';
            if (this.isLiveSession) {
              void this.prewarmStandbyPool({ sessionId: this.currentSessionId });
            }
          }
        }, 8 * 60_000);
        if (typeof sessionObj.recycleTimer.unref === 'function') {
          sessionObj.recycleTimer.unref();
        }
        return sessionObj;
      } catch {
        return null;
      }
    }

    return null;
  }

  /**
   * Non-blocking background pre-warming of standby providers up to maxStandbyAgents.
   * Honestly distinguishes genuine connected Hot Standby vs prepared Warm Standby vs Cold Backup.
   */
  async prewarmStandbyPool(options?: {
    sessionId?: string;
    activeProviderId?: SttProviderId;
    vocabHints?: string[];
    recentContext?: string;
  }): Promise<HotStandbyDashboardSnapshot> {
    if (options?.sessionId) this.currentSessionId = options.sessionId;
    this.isLiveSession = true;

    const activeId = options?.activeProviderId || this.getActiveProviderId();
    if (options?.activeProviderId) {
      this.setActiveProviderInternal(activeId, 'Live session started');
    }

    const activeSt = this.getState(activeId);
    activeSt.role = 'active';
    activeSt.connectionState = activeId === 'offline-fallback' ? 'local' : 'connected';
    activeSt.readiness = 'transcribing';
    activeSt.lastHeartbeatAt = new Date().toISOString();
    activeSt.consecutiveFailures = 0;

    if (this.prewarmInFlight) {
      return this.getDashboardSnapshot();
    }
    this.prewarmInFlight = true;

    try {
      const priority = this.getPriorityOrder();
      const standbyDisabledSet = new Set(this.config.standbyDisabled);
      const now = Date.now();
      const vocabHints =
        options?.vocabHints && options.vocabHints.length > 0
          ? options.vocabHints
          : CHURCH_NIGERIAN_VOCAB_HINTS;
      const ctxHash = crypto
        .createHash('sha1')
        .update(`${this.currentSessionId}:${(options?.recentContext || '').slice(-200)}:${vocabHints.length}`)
        .digest('hex')
        .slice(0, 10);

      let preparedStandbyCount = 0;

      for (const id of priority) {
        if (id === activeId) continue;
        const st = this.getState(id);
        const cap = PROVIDER_STANDBY_CAPABILITIES[id];

        if (id === 'offline-fallback') {
          st.role = 'emergency_offline';
          st.connectionState = 'local';
          st.readiness = 'available';
          continue;
        }

        if (this.isProviderDisabledGlobally(id)) {
          if (st.liveSession) {
            st.liveSession.close();
            st.liveSession = null;
          }
          st.role = 'disabled';
          st.connectionState = 'disabled';
          st.readiness = 'disabled';
          continue;
        }

        if (!this.isConfigured(id)) {
          st.role = 'cold_backup';
          st.connectionState = 'unconfigured';
          st.readiness = 'not_initialized';
          continue;
        }

        if (st.cooldownUntilMs > now) {
          st.role = 'cold_backup';
          st.connectionState = 'degraded';
          st.readiness = 'recovering';
          continue;
        }

        if (standbyDisabledSet.has(id) || preparedStandbyCount >= this.config.maxStandbyAgents) {
          // Keep as Cold Backup (zero idle resources)
          if (st.liveSession) {
            st.liveSession.close();
            st.liveSession = null;
          }
          st.role = 'cold_backup';
          st.connectionState = 'available';
          st.readiness = 'not_initialized';
          continue;
        }

        preparedStandbyCount += 1;

        // If already genuinely hot-connected with open socket, just sync context & keep hot!
        if (st.liveSession && st.role === 'hot_standby' && st.connectionState === 'connected') {
          st.preparedContextHash = ctxHash;
          st.lastHeartbeatAt = new Date().toISOString();
          continue;
        }

        st.readiness = 'warming';
        const model = sttProviderManager.getModelForProvider(id);

        if (cap.supportsPersistentStandby && this.adapter.openPersistentSession) {
          const started = Date.now();
          const liveSess = await this.adapter.openPersistentSession(id, model, vocabHints);
          const latencyMs = Math.max(1, Date.now() - started);
          if (liveSess) {
            st.liveSession = liveSess;
            st.role = 'hot_standby';
            st.connectionState = 'connected';
            st.readiness = 'ready';
            st.lastHeartbeatAt = new Date().toISOString();
            st.preparedContextHash = ctxHash;
            st.lastError = null;
            st.consecutiveFailures = 0;
            this.recordLatencySample(id, latencyMs);
            continue;
          }
          // Persistent socket unavailable right now -> validate credentials for Warm Standby instead (honest status!)
        }

        // Warm Standby path: validate credentials, load Nigerian English + church vocab hints, sync session
        const val = await this.adapter.validateCredentials(id);
        if (val.ok) {
          st.role = 'warm_standby';
          st.connectionState = 'prepared';
          st.readiness = 'ready_to_activate';
          st.lastHeartbeatAt = new Date().toISOString();
          st.preparedContextHash = ctxHash;
          st.lastError = null;
          st.consecutiveFailures = 0;
          this.recordLatencySample(id, val.latencyMs);
        } else {
          st.role = 'cold_backup';
          st.connectionState = 'degraded';
          st.readiness = 'failed';
          st.lastError = val.error || 'Standby pre-warm validation failed';
          st.consecutiveFailures += 1;
          st.cooldownUntilMs = Date.now() + 60_000;
          preparedStandbyCount -= 1;
        }
      }
    } finally {
      this.prewarmInFlight = false;
    }

    return this.getDashboardSnapshot();
  }

  /**
   * Claims an already-open pre-warmed persistent session for immediate zero-cold-start handoff.
   */
  claimHotStandbySession(id: SttProviderId): PrewarmedLiveSession | null {
    const st = this.getState(id);
    const sess = st.liveSession;
    if (!sess) return null;
    st.liveSession = null;
    st.role = 'active';
    st.connectionState = 'connected';
    st.readiness = 'transcribing';
    st.lastHeartbeatAt = new Date().toISOString();
    return sess;
  }

  stopLiveSession() {
    this.isLiveSession = false;
    this.pendingFailbackTo = null;
    for (const id of DEFAULT_STT_PRIORITY) {
      const st = this.getState(id);
      if (st.liveSession) {
        st.liveSession.close();
        st.liveSession = null;
      }
      if (id === 'offline-fallback') {
        st.role = 'emergency_offline';
        st.connectionState = 'local';
        st.readiness = 'available';
      } else {
        st.role = 'cold_backup';
        st.connectionState = this.isConfigured(id) ? 'available' : 'unconfigured';
        st.readiness = 'not_initialized';
      }
    }
  }

  recordLatencySample(id: SttProviderId, latencyMs: number) {
    if (!Number.isFinite(latencyMs) || latencyMs < 0) return;
    const st = this.getState(id);
    st.latencySamples.push(Math.round(latencyMs));
    if (st.latencySamples.length > 15) st.latencySamples.shift();
  }

  recordActiveHeartbeat(
    id: SttProviderId,
    opts?: { latencyMs?: number; bufferDurationSec?: number; receivedTranscript?: boolean }
  ): { shouldFailover: boolean; reason?: FailoverFailureReason } {
    const st = this.getState(id);
    const nowIso = new Date().toISOString();
    st.lastHeartbeatAt = nowIso;
    if (typeof opts?.bufferDurationSec === 'number') {
      this.liveBufferDurationSec = Number(opts.bufferDurationSec.toFixed(1));
    }
    if (opts?.receivedTranscript) {
      st.lastTranscriptAt = nowIso;
      st.consecutiveFailures = 0;
      st.consecutiveSlowCount = 0;
    }
    if (typeof opts?.latencyMs === 'number') {
      this.recordLatencySample(id, opts.latencyMs);
      if (opts.latencyMs > this.config.health.maxLatencyMs) {
        st.consecutiveSlowCount += 1;
        // Distinguish temporary slow response from persistent failure!
        if (st.consecutiveSlowCount >= this.config.health.consecutiveFailuresThreshold) {
          return { shouldFailover: true, reason: 'excessive_latency' };
        }
      } else {
        st.consecutiveSlowCount = 0;
      }
    }
    return { shouldFailover: false };
  }

  /**
   * 4.7.5 Rolling Buffer Transcript Reconciliation & Deduplication.
   * Never deletes previously finalized segments; trims overlapping prefixes from replayed buffered audio
   * and suppresses near-duplicate replay fragments.
   */
  reconcileTranscriptSegment(input: {
    segmentId?: string;
    providerId: string;
    text: string;
    audioOffsetMs?: number;
    timestampMs?: number;
  }): ReconcileResult {
    const cleanText = (input.text || '').trim();
    if (!cleanText) {
      return { accepted: false, deduped: false, trimmedText: '', overlapWordsRemoved: 0, reason: 'empty' };
    }
    const nowMs = input.timestampMs ?? Date.now();
    // Prune older than 30s
    this.recentSegments = this.recentSegments.filter((s) => nowMs - s.timestampMs <= 30_000);

    const segId = input.segmentId || `seg-${nowMs}-${crypto.randomBytes(2).toString('hex')}`;
    if (this.recentSegments.some((s) => s.segmentId === segId)) {
      this.dedupedSegmentsTotal += 1;
      return {
        accepted: false,
        deduped: true,
        trimmedText: '',
        overlapWordsRemoved: 0,
        reason: 'duplicate_segment_id',
      };
    }

    const incomingWords = normalizeWords(cleanText);
    if (incomingWords.length === 0) {
      return { accepted: false, deduped: false, trimmedText: '', overlapWordsRemoved: 0, reason: 'no_words' };
    }

    // 1. Check near-duplicate against recent finalized segments:
    //    - Cross-provider replay window: 12s (deduplicates rolling audio replay during provider failover)
    //    - Same-provider echo window: 3.5s (avoids dropping intentional repeated Bible refs or refrains)
    const hasScriptureDigits = /\b\d{1,3}\s*[:\s]\s*\d{1,3}\b|\b(?:chapter|verse)\s+\w+/i.test(cleanText);
    for (let i = this.recentSegments.length - 1; i >= 0; i--) {
      const prev = this.recentSegments[i];
      const sameProvider = prev.providerId === input.providerId;
      const windowMs = sameProvider ? (hasScriptureDigits ? 1_800 : 3_500) : 12_000;
      if (nowMs - prev.timestampMs > windowMs) continue;
      const sim = jaccardSimilarity(prev.normalizedWords, incomingWords);
      const prevJoined = prev.normalizedWords.join(' ');
      const incJoined = incomingWords.join(' ');
      if (sim >= 0.85 || prevJoined === incJoined || (!sameProvider && incomingWords.length >= 4 && prevJoined.includes(incJoined))) {
        this.dedupedSegmentsTotal += 1;
        return {
          accepted: false,
          deduped: true,
          trimmedText: '',
          overlapWordsRemoved: incomingWords.length,
          reason: 'duplicate_replayed_segment',
        };
      }
    }

    // 2. Suffix-prefix overlap trimming across provider boundary (rolling buffer replay recovery)
    let overlapWordsRemoved = 0;
    let finalText = cleanText;
    const lastSeg = this.recentSegments[this.recentSegments.length - 1];
    if (lastSeg && nowMs - lastSeg.timestampMs <= 14_000) {
      const prevW = lastSeg.normalizedWords;
      const maxCheck = Math.min(prevW.length, incomingWords.length, 16);
      for (let k = maxCheck; k >= 2; k--) {
        const suffix = prevW.slice(prevW.length - k).join(' ');
        const prefix = incomingWords.slice(0, k).join(' ');
        if (suffix === prefix) {
          overlapWordsRemoved = k;
          // Trim the first k word tokens from original casing text cleanly
          const origTokens = cleanText.split(/\s+/);
          finalText = origTokens.slice(k).join(' ').trim();
          break;
        }
      }
    }

    if (!finalText) {
      this.dedupedSegmentsTotal += 1;
      return {
        accepted: false,
        deduped: true,
        trimmedText: '',
        overlapWordsRemoved,
        reason: 'entirely_overlapped_prefix',
      };
    }

    const finalWords = normalizeWords(finalText);
    this.recentSegments.push({
      segmentId: segId,
      providerId: input.providerId,
      text: finalText,
      normalizedWords: finalWords,
      timestampMs: nowMs,
      audioOffsetMs: input.audioOffsetMs,
    });
    if (this.recentSegments.length > 40) this.recentSegments.shift();

    const pId = sttProviderManager.normalizeProviderId(input.providerId);
    if (pId && pId !== 'gemini-visuals') {
      const st = this.getState(pId as SttProviderId);
      st.lastTranscriptAt = new Date(nowMs).toISOString();
    }

    return {
      accepted: true,
      deduped: overlapWordsRemoved > 0,
      trimmedText: finalText,
      overlapWordsRemoved,
    };
  }

  /**
   * 4.7.3 & 4.7.4 Instant Automatic Failover (13-step sequence).
   * Promotes highest-priority healthy Hot Standby -> Warm Standby -> Cold Backup -> Emergency Offline.
   * If first standby fails during promotion, immediately cascades to the next standby!
   */
  async executeFailover(params: {
    failedProviderId?: SttProviderId;
    reason: FailoverFailureReason;
    detail?: string;
    bufferedAudioSec?: number;
    simulatePromotionFailureOn?: Set<SttProviderId>;
  }): Promise<{
    ok: boolean;
    fromProvider: SttProviderId;
    toProvider: SttProviderId;
    promotedFromRole: StandbyRole;
    handoffMs: number;
    hasPrewarmedSocket: boolean;
    operatorNotice: string;
    snapshot: HotStandbyDashboardSnapshot;
  }> {
    const startMs = Date.now();
    const fromId = params.failedProviderId || this.getActiveProviderId();
    const fromState = this.getState(fromId);

    // Step 1-2: Detect failure & mark failed provider degraded/unavailable with backoff cooldown
    fromState.consecutiveFailures += 1;
    fromState.lastError = params.detail || params.reason;
    if (fromState.liveSession) {
      fromState.liveSession.close();
      fromState.liveSession = null;
    }
    const backoffMs =
      params.reason === 'auth_failure'
        ? 300_000
        : params.reason === 'rate_limited'
        ? 180_000
        : Math.min(180_000, 35_000 * fromState.consecutiveFailures);
    fromState.cooldownUntilMs = Date.now() + backoffMs;
    fromState.recoveredSinceMs = null;
    fromState.role = fromId === 'offline-fallback' ? 'emergency_offline' : 'cold_backup';
    fromState.connectionState = 'degraded';
    fromState.readiness = 'recovering';

    if (!this.overridePriority) {
      sttProviderManager.recordFailure(fromId, `${params.reason}: ${params.detail || ''}`);
    }

    // Step 3-4: Rank standby candidates: Hot Standby > Warm Standby > Cold Backup > Emergency Offline
    const priority = this.getPriorityOrder();
    const now = Date.now();
    const candidates = priority.filter(
      (id) =>
        id !== fromId &&
        !this.isProviderDisabledGlobally(id) &&
        this.isConfigured(id) &&
        (id === 'offline-fallback' || this.getState(id).cooldownUntilMs <= now)
    );

    const roleRank = (role: StandbyRole): number => {
      switch (role) {
        case 'hot_standby':
          return 0;
        case 'warm_standby':
          return 1;
        case 'cold_backup':
          return 2;
        case 'emergency_offline':
          return 3;
        default:
          return 4;
      }
    };

    candidates.sort((a, b) => {
      const ra = roleRank(this.getState(a).role);
      const rb = roleRank(this.getState(b).role);
      if (ra !== rb) return ra - rb;
      return priority.indexOf(a) - priority.indexOf(b);
    });

    let promotedId: SttProviderId = 'offline-fallback';
    let promotedFromRole: StandbyRole = 'emergency_offline';
    let hasPrewarmedSocket = false;

    // Step 5: Promote highest-priority healthy standby; cascade if a standby fails during promotion!
    for (const candidate of candidates) {
      const cState = this.getState(candidate);
      const originalRole = cState.role;

      if (params.simulatePromotionFailureOn?.has(candidate)) {
        cState.consecutiveFailures += 1;
        cState.connectionState = 'degraded';
        cState.readiness = 'failed';
        cState.lastError = 'Standby failed during promotion';
        cState.cooldownUntilMs = Date.now() + 60_000;
        continue;
      }

      if (originalRole === 'hot_standby' && cState.liveSession) {
        // Genuine sub-second hot handoff!
        promotedId = candidate;
        promotedFromRole = 'hot_standby';
        hasPrewarmedSocket = true;
        break;
      }

      if (originalRole === 'warm_standby') {
        // Already authenticated & configured — fast activation
        promotedId = candidate;
        promotedFromRole = 'warm_standby';
        hasPrewarmedSocket = false;
        break;
      }

      if (candidate === 'offline-fallback') {
        promotedId = 'offline-fallback';
        promotedFromRole = 'emergency_offline';
        hasPrewarmedSocket = false;
        break;
      }

      // Cold backup: validate quickly before promoting
      const check = await this.adapter.validateCredentials(candidate);
      if (check.ok) {
        promotedId = candidate;
        promotedFromRole = 'cold_backup';
        hasPrewarmedSocket = false;
        break;
      } else {
        cState.consecutiveFailures += 1;
        cState.connectionState = 'degraded';
        cState.readiness = 'failed';
        cState.lastError = check.error || 'Cold backup promotion validation failed';
        cState.cooldownUntilMs = Date.now() + 60_000;
      }
    }

    const toState = this.getState(promotedId);
    toState.role = 'active';
    toState.connectionState = promotedId === 'offline-fallback' ? 'local' : 'connected';
    toState.readiness = 'transcribing';
    toState.lastHeartbeatAt = new Date().toISOString();
    toState.consecutiveFailures = 0;

    this.setActiveProviderInternal(
      promotedId,
      `Hot-Standby Failover (${params.reason}): ${fromId} -> ${promotedId}`
    );

    const handoffMs = Math.max(1, Date.now() - startMs);
    const replayedSec =
      typeof params.bufferedAudioSec === 'number'
        ? Number(Math.min(this.config.rollingBufferSeconds, params.bufferedAudioSec).toFixed(1))
        : this.config.rollingBufferSeconds;

    this.failoverCount += 1;
    this.lastFailoverAt = new Date().toISOString();

    const roleLabel =
      promotedFromRole === 'hot_standby'
        ? 'Hot Standby (instant)'
        : promotedFromRole === 'warm_standby'
        ? 'Warm Standby'
        : promotedFromRole === 'emergency_offline'
        ? 'Emergency Offline'
        : 'Cold Backup';

    const notice = `Switched from ${sttProviderManager.getProviderLabel(fromId)} to ${sttProviderManager.getProviderLabel(promotedId)} via ${roleLabel} in ${handoffMs}ms (${params.reason.replace(/_/g, ' ')}).`;
    this.operatorNotice = notice;

    const logEntry: HotStandbyFailoverLog = {
      id: `hsf-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: this.lastFailoverAt,
      fromProvider: fromId,
      toProvider: promotedId,
      promotedFromRole,
      reason: params.reason,
      detail: params.detail || notice,
      handoffMs,
      bufferedAudioSecReplayed: replayedSec,
      dedupedSegments: 0,
    };
    this.failoverLogs.unshift(logEntry);
    if (this.failoverLogs.length > 30) this.failoverLogs.length = 30;

    if (!this.overridePriority) {
      agentEventBus.emit('transcription.standby.promoted', {
        fromProvider: fromId,
        toProvider: promotedId,
        promotedFromRole,
        reason: params.reason,
        handoffMs,
        bufferedAudioSecReplayed: replayedSec,
      });
    }

    // Step 13: Replenish replacement standby provider in the background (non-blocking)
    if (this.isLiveSession) {
      setTimeout(() => {
        void this.prewarmStandbyPool({ sessionId: this.currentSessionId });
      }, 250);
    }

    return {
      ok: true,
      fromProvider: fromId,
      toProvider: promotedId,
      promotedFromRole,
      handoffMs,
      hasPrewarmedSocket,
      operatorNotice: notice,
      snapshot: this.getDashboardSnapshot(),
    };
  }

  /**
   * 4.7.6 Background recovery check for degraded providers (never interrupts active healthy provider).
   */
  async checkDegradedProvidersRecovery(options?: { forceNow?: boolean }): Promise<void> {
    const activeId = this.getActiveProviderId();
    const priority = this.getPriorityOrder();
    const preferredPrimary = priority.find(
      (id) => id !== 'offline-fallback' && !this.isProviderDisabledGlobally(id) && this.isConfigured(id)
    );
    const now = Date.now();

    for (const id of priority) {
      if (id === activeId || id === 'offline-fallback') continue;
      if (!this.isConfigured(id) || this.isProviderDisabledGlobally(id)) continue;
      const st = this.getState(id);

      // Revalidate degraded provider once cooldown expires
      if (st.connectionState === 'degraded' && (options?.forceNow || st.cooldownUntilMs <= now)) {
        const res = await this.adapter.validateCredentials(id);
        if (res.ok) {
          st.cooldownUntilMs = 0;
          st.consecutiveFailures = 0;
          st.lastError = null;
          st.recoveredSinceMs = now;
          st.lastHeartbeatAt = new Date(now).toISOString();
          this.recordLatencySample(id, res.latencyMs);

          // Restore to Hot Standby or Warm Standby — DO NOT interrupt currently active healthy provider!
          const cap = PROVIDER_STANDBY_CAPABILITIES[id];
          if (
            this.isLiveSession &&
            cap.supportsPersistentStandby &&
            !this.config.standbyDisabled.includes(id) &&
            this.adapter.openPersistentSession
          ) {
            const sess = await this.adapter.openPersistentSession(
              id,
              sttProviderManager.getModelForProvider(id),
              CHURCH_NIGERIAN_VOCAB_HINTS
            );
            if (sess) {
              st.liveSession = sess;
              st.role = 'hot_standby';
              st.connectionState = 'connected';
              st.readiness = 'ready';
            } else {
              st.role = 'warm_standby';
              st.connectionState = 'prepared';
              st.readiness = 'ready_to_activate';
            }
          } else {
            st.role = 'warm_standby';
            st.connectionState = 'prepared';
            st.readiness = 'ready_to_activate';
          }

          if (id === preferredPrimary && activeId !== preferredPrimary) {
            this.pendingFailbackTo = preferredPrimary;
            this.operatorNotice = `${sttProviderManager.getProviderLabel(id)} recovered and restored to Standby. Active stream remains uninterrupted.`;
          }
        } else {
          st.cooldownUntilMs = now + 90_000;
          st.lastError = res.error || 'Still recovering';
        }
      }
    }

    // Evaluate configurable failback policy for recovered preferred primary (with anti-flapping stability window!)
    if (
      preferredPrimary &&
      activeId !== preferredPrimary &&
      this.pendingFailbackTo === preferredPrimary
    ) {
      const prefState = this.getState(preferredPrimary);
      const stableMs = this.config.stableRecoveryMinutes * 60_000;
      const isStableEnough =
        prefState.recoveredSinceMs !== null &&
        (options?.forceNow || now - prefState.recoveredSinceMs >= stableMs);

      if (this.config.failbackPolicy === 'auto_after_stable' && isStableEnough) {
        this.executeManualFailback(preferredPrimary, 'Auto-failback after stable recovery period');
      }
    }
  }

  executeManualFailback(targetId: SttProviderId, reason = 'Operator failback to recovered primary') {
    const prevId = this.getActiveProviderId();
    if (prevId === targetId) return this.getDashboardSnapshot();

    const prevState = this.getState(prevId);
    const targetState = this.getState(targetId);

    prevState.role = prevId === 'offline-fallback' ? 'emergency_offline' : 'warm_standby';
    prevState.connectionState = prevId === 'offline-fallback' ? 'local' : 'prepared';
    prevState.readiness = prevId === 'offline-fallback' ? 'available' : 'ready_to_activate';

    targetState.role = 'active';
    targetState.connectionState = targetId === 'offline-fallback' ? 'local' : 'connected';
    targetState.readiness = 'transcribing';
    targetState.lastHeartbeatAt = new Date().toISOString();

    this.setActiveProviderInternal(targetId, reason);
    this.pendingFailbackTo = null;
    this.operatorNotice = `${reason}: ${sttProviderManager.getProviderLabel(targetId)} is now Active.`;
    return this.getDashboardSnapshot();
  }

  private startBackgroundRecoveryMonitor() {
    if (this.recoveryTimer) return;
    this.recoveryTimer = setInterval(() => {
      if (!this.isLiveSession) return;
      void this.checkDegradedProvidersRecovery();
    }, 20_000);
    if (typeof this.recoveryTimer.unref === 'function') {
      this.recoveryTimer.unref();
    }
  }

  getDashboardSnapshot(): HotStandbyDashboardSnapshot {
    const activeId = this.getActiveProviderId();
    const priority = this.getPriorityOrder();
    const standbyDisabledSet = new Set(this.config.standbyDisabled);
    const now = Date.now();

    const rows: StandbyProviderRow[] = priority.map((id, idx) => {
      const st = this.getState(id);
      const cap = PROVIDER_STANDBY_CAPABILITIES[id];
      const configured = this.isConfigured(id);
      const disabledGlobally = this.isProviderDisabledGlobally(id);

      let role: StandbyRole = st.role;
      let connectionState: StandbyConnectionState = st.connectionState;
      let readiness: StandbyReadinessState = st.readiness;

      if (disabledGlobally) {
        role = 'disabled';
        connectionState = 'disabled';
        readiness = 'disabled';
      } else if (id === activeId) {
        role = 'active';
        connectionState = id === 'offline-fallback' ? 'local' : 'connected';
        readiness = this.isLiveSession ? 'transcribing' : 'ready';
      } else if (id === 'offline-fallback') {
        role = 'emergency_offline';
        connectionState = 'local';
        readiness = 'available';
      } else if (!configured) {
        role = 'cold_backup';
        connectionState = 'unconfigured';
        readiness = 'not_initialized';
      } else if (st.cooldownUntilMs > now) {
        role = 'cold_backup';
        connectionState = 'degraded';
        readiness = 'recovering';
      }

      const avgLatencyMs =
        st.latencySamples.length > 0
          ? Math.round(st.latencySamples.reduce((acc, n) => acc + n, 0) / st.latencySamples.length)
          : null;

      return {
        providerId: id,
        name: sttProviderManager.getProviderLabel(id),
        model: sttProviderManager.getModelForProvider(id),
        priority: idx + 1,
        role,
        connectionState,
        readiness,
        supportsPersistentStandby: cap.supportsPersistentStandby,
        liveSocketOpen: Boolean(st.liveSession),
        standbyEnabled: !standbyDisabledSet.has(id) && !disabledGlobally,
        configured,
        billingNote: cap.billingNote,
        lastHeartbeatAt: st.lastHeartbeatAt,
        lastTranscriptAt: st.lastTranscriptAt,
        averageLatencyMs: avgLatencyMs,
        consecutiveFailures: st.consecutiveFailures,
        cooldownUntil: st.cooldownUntilMs > now ? new Date(st.cooldownUntilMs).toISOString() : null,
        recoveredSinceAt: st.recoveredSinceMs ? new Date(st.recoveredSinceMs).toISOString() : null,
        lastError: st.lastError,
      };
    });

    const standbyIds = rows
      .filter((r) => r.role === 'hot_standby' || r.role === 'warm_standby')
      .map((r) => r.providerId);

    const preferredPrimary = priority.find(
      (id) => id !== 'offline-fallback' && !this.isProviderDisabledGlobally(id) && this.isConfigured(id)
    );

    let recoveryState: HotStandbyDashboardSnapshot['recoveryState'] = 'nominal';
    if (activeId === 'offline-fallback') {
      recoveryState = 'emergency_offline';
    } else if (this.pendingFailbackTo && this.pendingFailbackTo !== activeId) {
      recoveryState = 'ready_for_failback';
    } else if (rows.some((r) => r.readiness === 'recovering')) {
      recoveryState = 'recovering_primary';
    } else if (preferredPrimary && activeId !== preferredPrimary) {
      recoveryState = 'failover_active';
    }

    return {
      activeProviderId: activeId,
      primaryStandbyId: standbyIds[0] || null,
      standbyIds,
      sessionId: this.currentSessionId,
      isLiveSession: this.isLiveSession,
      failoverCount: this.failoverCount,
      lastFailoverAt: this.lastFailoverAt,
      recoveryState,
      pendingFailbackTo: this.pendingFailbackTo,
      rollingBufferSeconds: this.config.rollingBufferSeconds,
      liveBufferDurationSec: this.liveBufferDurationSec,
      dedupedSegmentsTotal: this.dedupedSegmentsTotal,
      config: this.getConfig(),
      rows,
      recentFailovers: this.failoverLogs.slice(0, 15),
      operatorNotice: this.operatorNotice,
    };
  }
}

/**
 * 4.7.10 Automated 12-Scenario Failover Verification Suite.
 * Runs against isolated HotStandbyOrchestrator instances so it NEVER disrupts live church broadcast!
 */
export async function runFailoverTestSuite(): Promise<FailoverTestSuiteReport> {
  const results: FailoverScenarioTestResult[] = [];

  const createMockOrchestrator = (opts?: {
    configured?: SttProviderId[];
    openHotSocketFor?: Set<SttProviderId>;
    failValidateFor?: Set<SttProviderId>;
  }) => {
    const openSet = opts?.openHotSocketFor ?? new Set<SttProviderId>(['deepgram-nova3', 'gemini-live']);
    const failVal = opts?.failValidateFor ?? new Set<SttProviderId>();
    const orch = new HotStandbyOrchestrator({
      persistToDisk: false,
      priority: [
        'gemini-live',
        'deepgram-nova3',
        'assemblyai-universal',
        'groq-whisper',
        'cloudflare-whisper',
        'mistral-voxtral',
        'offline-fallback',
      ],
      configured: opts?.configured ?? [
        'gemini-live',
        'deepgram-nova3',
        'assemblyai-universal',
        'groq-whisper',
        'offline-fallback',
      ],
      adapter: {
        validateCredentials: async (id) => {
          if (failVal.has(id)) return { ok: false, latencyMs: 12, error: 'Simulated credential/network failure' };
          return { ok: true, latencyMs: 18 };
        },
        openPersistentSession: async (id, model) => {
          if (!openSet.has(id) || failVal.has(id)) return null;
          return {
            providerId: id,
            kind: id === 'deepgram-nova3' ? 'deepgram-ws' : 'gemini-live',
            model,
            openedAt: Date.now(),
            lastHeartbeatAt: Date.now(),
            close: () => {},
          };
        },
      },
    });
    return orch;
  };

  // Scenario 1: Primary provider disconnects unexpectedly
  {
    const o = createMockOrchestrator();
    await o.prewarmStandbyPool({ sessionId: 'test-1', activeProviderId: 'gemini-live' });
    const res = await o.executeFailover({
      failedProviderId: 'gemini-live',
      reason: 'websocket_disconnect',
      detail: 'Unexpected WebSocket 1006 drop',
      bufferedAudioSec: 7.5,
    });
    results.push({
      scenarioNumber: 1,
      name: 'Primary provider disconnects unexpectedly',
      passed: res.toProvider === 'deepgram-nova3' && res.promotedFromRole === 'hot_standby' && res.handoffMs < 2000,
      handoffMs: res.handoffMs,
      fromProvider: res.fromProvider,
      toProvider: res.toProvider,
      summary: `Promoted ${res.toProvider} from ${res.promotedFromRole} in ${res.handoffMs}ms.`,
    });
    o.stopLiveSession();
  }

  // Scenario 2: Primary becomes unresponsive while connection remains open
  {
    const o = createMockOrchestrator();
    await o.prewarmStandbyPool({ sessionId: 'test-2', activeProviderId: 'gemini-live' });
    const res = await o.executeFailover({
      failedProviderId: 'gemini-live',
      reason: 'no_transcript_progress',
      detail: 'Open socket produced 0 transcripts during 7.5s continuous speech',
    });
    results.push({
      scenarioNumber: 2,
      name: 'Primary unresponsive while connection remains open',
      passed: res.toProvider === 'deepgram-nova3' && res.ok,
      handoffMs: res.handoffMs,
      fromProvider: res.fromProvider,
      toProvider: res.toProvider,
      summary: `Stall detector promoted ${res.toProvider} (${res.promotedFromRole}) in ${res.handoffMs}ms.`,
    });
    o.stopLiveSession();
  }

  // Scenario 3: Primary reaches session duration limit
  {
    const o = createMockOrchestrator();
    await o.prewarmStandbyPool({ sessionId: 'test-3', activeProviderId: 'gemini-live' });
    const res = await o.executeFailover({
      failedProviderId: 'gemini-live',
      reason: 'session_expired',
      detail: 'Session duration limit reached',
    });
    results.push({
      scenarioNumber: 3,
      name: 'Primary reaches session duration limit',
      passed: res.toProvider === 'deepgram-nova3' && res.hasPrewarmedSocket,
      handoffMs: res.handoffMs,
      fromProvider: res.fromProvider,
      toProvider: res.toProvider,
      summary: `Seamlessly rotated to pre-warmed ${res.toProvider} in ${res.handoffMs}ms.`,
    });
    o.stopLiveSession();
  }

  // Scenario 4: Primary experiences network timeout
  {
    const o = createMockOrchestrator();
    await o.prewarmStandbyPool({ sessionId: 'test-4', activeProviderId: 'gemini-live' });
    const res = await o.executeFailover({
      failedProviderId: 'gemini-live',
      reason: 'timeout',
      detail: 'Network request exceeded timeout threshold',
    });
    results.push({
      scenarioNumber: 4,
      name: 'Primary experiences network timeout',
      passed: res.toProvider === 'deepgram-nova3' && res.ok,
      handoffMs: res.handoffMs,
      fromProvider: res.fromProvider,
      toProvider: res.toProvider,
      summary: `Timeout failover promoted ${res.toProvider} in ${res.handoffMs}ms.`,
    });
    o.stopLiveSession();
  }

  // Scenario 5: Standby provider is already connected and ready (genuine Hot Standby)
  {
    const o = createMockOrchestrator();
    const pre = await o.prewarmStandbyPool({ sessionId: 'test-5', activeProviderId: 'gemini-live' });
    const dgRow = pre.rows.find((r) => r.providerId === 'deepgram-nova3');
    const res = await o.executeFailover({
      failedProviderId: 'gemini-live',
      reason: 'heartbeat_failure',
    });
    results.push({
      scenarioNumber: 5,
      name: 'Hot Standby already connected & ready',
      passed:
        dgRow?.role === 'hot_standby' &&
        dgRow?.connectionState === 'connected' &&
        dgRow?.liveSocketOpen === true &&
        res.hasPrewarmedSocket &&
        res.handoffMs < 500,
      handoffMs: res.handoffMs,
      fromProvider: res.fromProvider,
      toProvider: res.toProvider,
      summary: `Verified genuine connected socket handoff (${res.handoffMs}ms, zero cold-start).`,
    });
    o.stopLiveSession();
  }

  // Scenario 6: Standby is prepared (Warm) and requires connection activation
  {
    const o = createMockOrchestrator({
      configured: ['gemini-live', 'assemblyai-universal', 'groq-whisper', 'offline-fallback'],
      openHotSocketFor: new Set<SttProviderId>(['gemini-live']),
    });
    const pre = await o.prewarmStandbyPool({ sessionId: 'test-6', activeProviderId: 'gemini-live' });
    const aaiRow = pre.rows.find((r) => r.providerId === 'assemblyai-universal');
    const res = await o.executeFailover({
      failedProviderId: 'gemini-live',
      reason: 'server_error',
    });
    results.push({
      scenarioNumber: 6,
      name: 'Warm Standby prepared & activated on failover',
      passed:
        aaiRow?.role === 'warm_standby' &&
        aaiRow?.connectionState === 'prepared' &&
        res.toProvider === 'assemblyai-universal' &&
        res.promotedFromRole === 'warm_standby',
      handoffMs: res.handoffMs,
      fromProvider: res.fromProvider,
      toProvider: res.toProvider,
      summary: `Honest Warm Standby promoted cleanly without re-validating credentials (${res.handoffMs}ms).`,
    });
    o.stopLiveSession();
  }

  // Scenario 7: Multiple standby providers available
  {
    const o = createMockOrchestrator();
    o.updateConfig({ maxStandbyAgents: 2 });
    const pre = await o.prewarmStandbyPool({ sessionId: 'test-7', activeProviderId: 'gemini-live' });
    const standbyCount = pre.rows.filter(
      (r) => r.role === 'hot_standby' || r.role === 'warm_standby'
    ).length;
    results.push({
      scenarioNumber: 7,
      name: 'Multiple standby providers maintained in priority order',
      passed:
        standbyCount === 2 &&
        pre.rows.find((r) => r.providerId === 'deepgram-nova3')?.role === 'hot_standby' &&
        pre.rows.find((r) => r.providerId === 'assemblyai-universal')?.role === 'warm_standby' &&
        pre.rows.find((r) => r.providerId === 'groq-whisper')?.role === 'cold_backup',
      handoffMs: 0,
      fromProvider: 'gemini-live',
      toProvider: 'deepgram-nova3 + assemblyai-universal',
      summary: `Maintained 1 Hot Standby + 1 Warm Standby while keeping Groq as Cold Backup.`,
    });
    o.stopLiveSession();
  }

  // Scenario 8: First standby fails during promotion -> cascades to second standby
  {
    const o = createMockOrchestrator();
    await o.prewarmStandbyPool({ sessionId: 'test-8', activeProviderId: 'gemini-live' });
    const res = await o.executeFailover({
      failedProviderId: 'gemini-live',
      reason: 'overload',
      simulatePromotionFailureOn: new Set<SttProviderId>(['deepgram-nova3']),
    });
    results.push({
      scenarioNumber: 8,
      name: 'First standby fails during promotion (cascade to second)',
      passed: res.toProvider === 'assemblyai-universal' && res.promotedFromRole === 'warm_standby',
      handoffMs: res.handoffMs,
      fromProvider: res.fromProvider,
      toProvider: res.toProvider,
      summary: `Deepgram failed promotion; cascaded automatically to ${res.toProvider} in ${res.handoffMs}ms.`,
    });
    o.stopLiveSession();
  }

  // Scenario 9: Primary recovers after failover -> restored to standby without interrupting active
  {
    const o = createMockOrchestrator();
    o.updateConfig({ failbackPolicy: 'manual' });
    await o.prewarmStandbyPool({ sessionId: 'test-9', activeProviderId: 'gemini-live' });
    await o.executeFailover({ failedProviderId: 'gemini-live', reason: 'network_interruption' });
    await o.checkDegradedProvidersRecovery({ forceNow: true });
    const snap = o.getDashboardSnapshot();
    const gemRow = snap.rows.find((r) => r.providerId === 'gemini-live');
    results.push({
      scenarioNumber: 9,
      name: 'Primary recovers into standby without interrupting active',
      passed:
        snap.activeProviderId === 'deepgram-nova3' &&
        gemRow?.role === 'hot_standby' &&
        snap.pendingFailbackTo === 'gemini-live',
      handoffMs: 0,
      fromProvider: 'gemini-live',
      toProvider: 'deepgram-nova3',
      summary: `Deepgram stayed Active while Gemini Live recovered cleanly into Hot Standby.`,
    });
    o.stopLiveSession();
  }

  // Scenario 10: Repeated intermittent slow responses do not cause flapping
  {
    const o = createMockOrchestrator();
    o.updateConfig({ health: { consecutiveFailuresThreshold: 3, maxLatencyMs: 3000 } });
    await o.prewarmStandbyPool({ sessionId: 'test-10', activeProviderId: 'gemini-live' });
    const spike1 = o.recordActiveHeartbeat('gemini-live', { latencyMs: 4200 });
    const recover = o.recordActiveHeartbeat('gemini-live', { latencyMs: 650, receivedTranscript: true });
    const spike2 = o.recordActiveHeartbeat('gemini-live', { latencyMs: 4100 });
    const spike3 = o.recordActiveHeartbeat('gemini-live', { latencyMs: 4300 });
    const spike4 = o.recordActiveHeartbeat('gemini-live', { latencyMs: 4400 });
    results.push({
      scenarioNumber: 10,
      name: 'Anti-flapping guard ignores transient spikes, switches on persistent failure',
      passed:
        !spike1.shouldFailover &&
        !recover.shouldFailover &&
        !spike2.shouldFailover &&
        !spike3.shouldFailover &&
        spike4.shouldFailover,
      handoffMs: 0,
      fromProvider: 'gemini-live',
      toProvider: 'deepgram-nova3',
      summary: `Ignored single latency spike; triggered failover only after 3 consecutive failures.`,
    });
    o.stopLiveSession();
  }

  // Scenario 11: Buffered audio replay contains speech already partially transcribed
  {
    const o = createMockOrchestrator();
    const t0 = Date.now();
    const s1 = o.reconcileTranscriptSegment({
      providerId: 'gemini-live',
      text: 'Open your Bibles to the book of Romans chapter eight',
      timestampMs: t0,
    });
    const dup = o.reconcileTranscriptSegment({
      providerId: 'deepgram-nova3',
      text: 'Open your Bibles to the book of Romans chapter eight',
      timestampMs: t0 + 1500,
    });
    const overlap = o.reconcileTranscriptSegment({
      providerId: 'deepgram-nova3',
      text: 'book of Romans chapter eight verse twenty eight says all things work together',
      timestampMs: t0 + 2200,
    });
    results.push({
      scenarioNumber: 11,
      name: 'Buffered audio replay trims overlap & prevents duplicate insertion',
      passed:
        s1.accepted &&
        !dup.accepted &&
        dup.deduped &&
        overlap.accepted &&
        overlap.overlapWordsRemoved === 5 &&
        overlap.trimmedText === 'verse twenty eight says all things work together',
      handoffMs: 0,
      fromProvider: 'gemini-live',
      toProvider: 'deepgram-nova3',
      summary: `Preserved finalized line, dropped exact duplicate, trimmed 5 overlapping words cleanly.`,
    });
    o.stopLiveSession();
  }

  // Scenario 12: Provider switching during continuous pastor speech
  {
    const o = createMockOrchestrator();
    await o.prewarmStandbyPool({ sessionId: 'test-12', activeProviderId: 'gemini-live' });
    const t0 = Date.now();
    o.reconcileTranscriptSegment({
      providerId: 'gemini-live',
      text: 'The Lord is my shepherd I shall not want',
      timestampMs: t0,
    });
    const failover = await o.executeFailover({
      failedProviderId: 'gemini-live',
      reason: 'audio_stream_failure',
      bufferedAudioSec: 8,
    });
    const recovered = o.reconcileTranscriptSegment({
      providerId: failover.toProvider,
      text: 'I shall not want he maketh me to lie down in green pastures',
      timestampMs: t0 + 900,
    });
    results.push({
      scenarioNumber: 12,
      name: 'Continuous pastor speech preserved across live provider switch',
      passed:
        failover.ok &&
        recovered.accepted &&
        recovered.trimmedText === 'he maketh me to lie down in green pastures',
      handoffMs: failover.handoffMs,
      fromProvider: failover.fromProvider,
      toProvider: failover.toProvider,
      summary: `Switched in ${failover.handoffMs}ms and seamlessly stitched "${recovered.trimmedText}".`,
    });
    o.stopLiveSession();
  }

  const passed = results.filter((r) => r.passed).length;
  return {
    ranAt: new Date().toISOString(),
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}

export const hotStandbyOrchestrator = new HotStandbyOrchestrator({ persistToDisk: true });
