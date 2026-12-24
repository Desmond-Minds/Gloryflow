import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  CloudProviderId,
  ManagedProviderInfo,
  ProviderConnectionStatus,
  ProviderFailoverRecord,
  SttProviderId,
} from '../shared/types.ts';
import {
  ai,
  isAssemblyAIConfigured,
  isCloudflareConfigured,
  isDeepgramConfigured,
  isGeminiConfigured,
  isGroqConfigured,
  isHuggingFaceConfigured,
  isMistralConfigured,
  isOpenAIConfigured,
} from './aiClient.ts';
import { DATA_DIR } from './data/persistence.ts';
import { agentEventBus } from './agentEventBus.ts';

export const DEFAULT_STT_PRIORITY: SttProviderId[] = [
  'gemini-live',
  'deepgram-nova3',
  'assemblyai-universal',
  'groq-whisper',
  'cloudflare-whisper',
  'mistral-voxtral',
  'offline-fallback',
];

export const CHURCH_NIGERIAN_VOCAB_HINTS = [
  'Hallelujah',
  'Amen',
  'Praise the Lord',
  'Shalom',
  'Jehovah',
  'Yahweh',
  'Elohim',
  'Adonai',
  'Jesus Christ',
  'Holy Spirit',
  'Deuteronomy',
  'Ecclesiastes',
  'Thessalonians',
  'Corinthians',
  'Philippians',
  'Colossians',
  'Philemon',
  'Habakkuk',
  'Zephaniah',
  'Zechariah',
  'Malachi',
  'Nehemiah',
  'Leviticus',
  'Chronicles',
  'Galatians',
  'Ephesians',
  'Revelation',
  'Psalm',
  'Psalms',
  'Proverbs',
  'Isaiah',
  'Jeremiah',
  'Ezekiel',
  'Matthew',
  'Romans',
  'Hebrews',
  'Communion',
  'Vigil',
  'Thanksgiving',
  'Tithe',
  'Offering',
  'Anointing',
  'Prophecy',
  'Deliverance',
  'Breakthrough',
  'Testimony',
  'Altar call',
  'Benediction',
  'KJV',
  'NKJV',
  'NIV',
  'NLT',
  'ESV',
  'AMP',
  'MSG',
];

interface ProviderRuntimeRecord {
  status: ProviderConnectionStatus;
  latencyMs: number | null;
  lastSuccessAt: string | null;
  lastTestedAt: string | null;
  lastError: string | null;
  cooldownUntil: number;
  failCount: number;
}

interface PersistedProviderConfig {
  priority: SttProviderId[];
  disabled: CloudProviderId[];
  models: Partial<Record<CloudProviderId, string>>;
}

const PROVIDER_CONFIG_PATH = path.join(DATA_DIR, 'provider-settings.json');

interface ProviderDescriptor {
  id: CloudProviderId;
  name: string;
  role: 'stt' | 'visuals' | 'offline';
  defaultModel: string;
  availableModels: string[];
  envVars: string[];
  notes: string;
  isConfigured: () => boolean;
}

const PROVIDER_CATALOG: ProviderDescriptor[] = [
  {
    id: 'gemini-live',
    name: 'Google Gemini Live API',
    role: 'stt',
    defaultModel: 'gemini-transcribe-live-1',
    availableModels: [
      'gemini-transcribe-live-1',
      'gemini-3.5-transcribe-live',
      'gemini-4-live',
      'gemini-4-live-translate',
      'gemini-3.5-transcribe',
      'gemini-helium',
      'gemini-3.5-flash-lite',
    ],
    envVars: ['GEMINI_API_KEY'],
    notes: 'Primary low-latency streaming STT with early timeout detection, zero-gap background session rollover & multi-model free-tier Gemini failover.',
    isConfigured: isGeminiConfigured,
  },
  {
    id: 'deepgram-nova3',
    name: 'Deepgram Nova-3',
    role: 'stt',
    defaultModel: 'nova-3',
    availableModels: ['nova-3', 'nova-2'],
    envVars: ['DEEPGRAM_API_KEY'],
    notes: 'High-accuracy streaming & chunked fallback with smart formatting, punctuation, and biblical keyterm boosting.',
    isConfigured: isDeepgramConfigured,
  },
  {
    id: 'assemblyai-universal',
    name: 'AssemblyAI Universal',
    role: 'stt',
    defaultModel: 'universal-2',
    availableModels: ['universal-2', 'universal-streaming'],
    envVars: ['ASSEMBLYAI_API_KEY'],
    notes: 'Robust long-form speech engine with custom church vocabulary boosting.',
    isConfigured: isAssemblyAIConfigured,
  },
  {
    id: 'groq-whisper',
    name: 'Groq Speech-to-Text',
    role: 'stt',
    defaultModel: 'whisper-large-v3-turbo',
    availableModels: ['whisper-large-v3-turbo', 'whisper-large-v3'],
    envVars: ['GROQ_API_KEY'],
    notes: 'Ultra-fast cloud Whisper Large V3 Turbo inference via Groq API for sub-second chunked failover.',
    isConfigured: isGroqConfigured,
  },
  {
    id: 'cloudflare-whisper',
    name: 'Cloudflare Workers AI',
    role: 'stt',
    defaultModel: '@cf/openai/whisper-large-v3-turbo',
    availableModels: ['@cf/openai/whisper-large-v3-turbo', '@cf/openai/whisper'],
    envVars: ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'],
    notes: 'Edge-deployed Whisper Large V3 Turbo fallback with low latency across global PoPs.',
    isConfigured: isCloudflareConfigured,
  },
  {
    id: 'mistral-voxtral',
    name: 'Mistral Voxtral',
    role: 'stt',
    defaultModel: 'voxtral-mini-transcribe-latest',
    availableModels: [
      'voxtral-mini-transcribe-latest',
      'voxtral-mini-transcribe-2507',
      'voxtral-mini-transcribe-3-1',
      'voxtral-mini-latest',
    ],
    envVars: ['MISTRAL_API_KEY'],
    notes: 'High-accuracy cloud speech-to-text failover using Mistral Voxtral Transcribe.',
    isConfigured: isMistralConfigured,
  },
  {
    id: 'offline-fallback',
    name: 'Lightweight Offline Emergency Fallback',
    role: 'offline',
    defaultModel: 'browser-os-speech',
    availableModels: ['browser-os-speech'],
    envVars: [],
    notes: 'Zero-weight emergency speech + local Bible DB matcher. Remains dormant unless all cloud providers fail or Offline Mode is explicitly activated.',
    isConfigured: () => true,
  },
  {
    id: 'gemini-visuals',
    name: 'Cloud AI Visuals & Sermon Intelligence',
    role: 'visuals',
    defaultModel: 'gemini-4-hydrogen',
    availableModels: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'openai-gpt-image', 'huggingface-flux'],
    envVars: ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'HUGGINGFACE_API_KEY'],
    notes: 'Powers Agent 3 sermon summaries, punchlines, contextual announcements, and Sanctuary background visuals.',
    isConfigured: () => isGeminiConfigured() || isOpenAIConfigured() || isHuggingFaceConfigured(),
  },
];

function extFromAudioMime(mimeType: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  return 'wav';
}

export async function runGroqWhisperStt(
  buf: Buffer,
  mimeType: string,
  dictionaryHints = '',
  model = 'whisper-large-v3-turbo'
): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) throw new Error('GROQ_API_KEY not configured');
  const ext = extFromAudioMime(mimeType);
  const prompt = [dictionaryHints, CHURCH_NIGERIAN_VOCAB_HINTS.slice(0, 24).join(', ')]
    .filter(Boolean)
    .join('. ')
    .slice(0, 650);
  const modelCandidates = Array.from(
    new Set([model || 'whisper-large-v3-turbo', 'whisper-large-v3-turbo', 'whisper-large-v3'])
  );

  let lastErr: Error | null = null;
  for (const candidateModel of modelCandidates) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(buf)], { type: mimeType || 'audio/wav' }), `clip.${ext}`);
    form.append('model', candidateModel);
    form.append('language', 'en');
    form.append('temperature', '0');
    form.append('response_format', 'json');
    if (prompt) form.append('prompt', prompt);

    const resp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15_000),
      body: form,
    });
    if (resp.ok) {
      const data = (await resp.json()) as { text?: string };
      return (data.text || '').trim();
    }
    const txt = await resp.text().catch(() => '');
    lastErr = new Error(`Groq STT HTTP ${resp.status}: ${txt.slice(0, 160)}`);
    if (resp.status !== 400 && resp.status !== 404) {
      throw lastErr;
    }
  }
  throw lastErr || new Error('Groq STT failed');
}

export async function runCloudflareWhisperStt(
  buf: Buffer,
  model = '@cf/openai/whisper-large-v3-turbo'
): Promise<string> {
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (!token || !accountId) {
    throw new Error('CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID not configured');
  }
  const safeAccount = accountId.replace(/[^a-zA-Z0-9_-]/g, '');
  const primaryModel = model.startsWith('@cf/') ? model : '@cf/openai/whisper-large-v3-turbo';
  const candidates = Array.from(
    new Set([primaryModel, '@cf/openai/whisper-large-v3-turbo', '@cf/openai/whisper'])
  );

  let lastErr: Error | null = null;
  for (const candidateModel of candidates) {
    const isBaseWhisper = candidateModel === '@cf/openai/whisper';
    const bodyPayload = isBaseWhisper
      ? JSON.stringify({
          audio: Array.from(buf),
        })
      : JSON.stringify({
          audio: buf.toString('base64'),
          task: 'transcribe',
          language: 'en',
          initial_prompt: CHURCH_NIGERIAN_VOCAB_HINTS.slice(0, 20).join(', '),
        });

    const resp = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${safeAccount}/ai/run/${candidateModel}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(18_000),
        body: bodyPayload,
      }
    );
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      lastErr = new Error(`Cloudflare AI STT HTTP ${resp.status}: ${txt.slice(0, 160)}`);
      if (resp.status !== 400 && resp.status !== 404) {
        throw lastErr;
      }
      continue;
    }
    const data = (await resp.json()) as {
      result?: { text?: string };
      errors?: Array<{ message?: string }>;
    };
    if (data.errors && data.errors.length > 0 && !data.result?.text) {
      lastErr = new Error(data.errors[0]?.message || 'Cloudflare Workers AI error');
      continue;
    }
    return (data.result?.text || '').trim();
  }
  throw lastErr || new Error('Cloudflare Workers AI STT failed');
}

export async function runMistralVoxtralStt(
  buf: Buffer,
  mimeType: string,
  model = 'voxtral-mini-transcribe-latest'
): Promise<string> {
  const apiKey = process.env.MISTRAL_API_KEY?.trim();
  if (!apiKey) throw new Error('MISTRAL_API_KEY not configured');
  const ext = extFromAudioMime(mimeType);
  // Mistral /v1/audio/transcriptions requires a Voxtral Transcribe model ID (not chat voxtral-mini-latest)
  const normalizedRequested =
    !model || model === 'voxtral-mini-latest' || model === 'voxtral-small-latest'
      ? 'voxtral-mini-transcribe-latest'
      : model;
  const modelCandidates = Array.from(
    new Set([
      normalizedRequested,
      'voxtral-mini-transcribe-latest',
      'voxtral-mini-transcribe-2507',
      'voxtral-mini-transcribe-3-1',
    ])
  );

  let lastErr: Error | null = null;
  for (const candidateModel of modelCandidates) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(buf)], { type: mimeType || 'audio/wav' }), `clip.${ext}`);
    form.append('model', candidateModel);
    form.append('language', 'en');

    const resp = await fetch('https://api.mistral.ai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(18_000),
      body: form,
    });
    if (resp.ok) {
      const data = (await resp.json()) as { text?: string };
      return (data.text || '').trim();
    }
    const txt = await resp.text().catch(() => '');
    lastErr = new Error(`Mistral Voxtral HTTP ${resp.status}: ${txt.slice(0, 160)}`);
    if (resp.status !== 400 && resp.status !== 404 && resp.status !== 422) {
      throw lastErr;
    }
  }
  throw lastErr || new Error('Mistral Voxtral STT failed');
}

function classifyErrorStatus(errMsg: string): ProviderConnectionStatus {
  const lower = errMsg.toLowerCase();
  if (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('invalid') ||
    lower.includes('unauthorized') ||
    lower.includes('permission_denied') ||
    lower.includes('api key')
  ) {
    return 'auth_error';
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate')) {
    return 'rate_limited';
  }
  if (lower.includes('timeout') || lower.includes('network') || lower.includes('fetch')) {
    return 'connection_failed';
  }
  return 'unavailable';
}

class SttProviderManager {
  private config: PersistedProviderConfig;
  private runtime = new Map<CloudProviderId, ProviderRuntimeRecord>();
  private activeSttProviderId: SttProviderId = 'gemini-live';
  private failoverHistory: ProviderFailoverRecord[] = [];

  constructor() {
    this.config = this.loadConfig();
    this.ensureActiveProvider();
  }

  private loadConfig(): PersistedProviderConfig {
    const fallback: PersistedProviderConfig = {
      priority: [...DEFAULT_STT_PRIORITY],
      disabled: [],
      models: {},
    };
    try {
      if (!fs.existsSync(PROVIDER_CONFIG_PATH)) return fallback;
      const parsed = JSON.parse(fs.readFileSync(PROVIDER_CONFIG_PATH, 'utf8')) as Partial<PersistedProviderConfig>;
      const validIds = new Set<SttProviderId>(DEFAULT_STT_PRIORITY);
      const priority: SttProviderId[] = Array.isArray(parsed.priority)
        ? parsed.priority.filter((id): id is SttProviderId => validIds.has(id as SttProviderId))
        : [];
      for (const id of DEFAULT_STT_PRIORITY) {
        if (!priority.includes(id)) priority.push(id);
      }
      const allValid = new Set<CloudProviderId>(PROVIDER_CATALOG.map((p) => p.id));
      const disabled = Array.isArray(parsed.disabled)
        ? parsed.disabled.filter((id): id is CloudProviderId => allValid.has(id as CloudProviderId))
        : [];
      const models = parsed.models && typeof parsed.models === 'object' ? parsed.models : {};
      return { priority, disabled, models };
    } catch {
      return fallback;
    }
  }

  private saveConfig() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(PROVIDER_CONFIG_PATH, JSON.stringify(this.config, null, 2), 'utf8');
    } catch {
      // non-fatal
    }
  }

  private getRuntime(id: CloudProviderId): ProviderRuntimeRecord {
    let rec = this.runtime.get(id);
    if (!rec) {
      rec = {
        status: id === 'offline-fallback' ? 'offline_fallback' : 'available',
        latencyMs: null,
        lastSuccessAt: null,
        lastTestedAt: null,
        lastError: null,
        cooldownUntil: 0,
        failCount: 0,
      };
      this.runtime.set(id, rec);
    }
    return rec;
  }

  private ensureActiveProvider() {
    const ordered = this.getOrderedEnabledSttProviders();
    if (ordered.length > 0 && !ordered.includes(this.activeSttProviderId)) {
      this.activeSttProviderId = ordered[0];
    }
  }

  getOrderedEnabledSttProviders(): SttProviderId[] {
    const disabledSet = new Set(this.config.disabled);
    const out: SttProviderId[] = [];
    for (const id of this.config.priority) {
      if (disabledSet.has(id)) continue;
      const desc = PROVIDER_CATALOG.find((p) => p.id === id);
      if (!desc) continue;
      if (id === 'offline-fallback' || desc.isConfigured()) {
        out.push(id);
      }
    }
    return out;
  }

  getModelForProvider(id: CloudProviderId): string {
    const desc = PROVIDER_CATALOG.find((p) => p.id === id);
    return this.config.models[id] || desc?.defaultModel || '';
  }

  getActiveSttProviderId(): SttProviderId {
    this.ensureActiveProvider();
    return this.activeSttProviderId;
  }

  getStandbySttProviderId(): SttProviderId | null {
    const ordered = this.getOrderedEnabledSttProviders();
    const next = ordered.find((id) => id !== this.activeSttProviderId && id !== 'offline-fallback');
    return next || (this.activeSttProviderId !== 'offline-fallback' ? 'offline-fallback' : null);
  }

  setActiveSttProvider(id: SttProviderId, reason?: string) {
    const prev = this.activeSttProviderId;
    if (prev !== id) {
      this.activeSttProviderId = id;
      const rec: ProviderFailoverRecord = {
        id: `fo-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        timestamp: new Date().toISOString(),
        fromProvider: prev,
        toProvider: id,
        reason: reason || 'Operator or automatic provider switch',
      };
      this.failoverHistory.unshift(rec);
      if (this.failoverHistory.length > 30) this.failoverHistory.length = 30;
      agentEventBus.emit('transcription.provider.switched', {
        fromProvider: prev,
        toProvider: id,
        reason: rec.reason,
      });
      agentEventBus.updateAgent('agent1_transcription', {
        activeProvider: id,
        detail: `Active STT: ${this.getProviderLabel(id)}`,
      });
    }
  }

  getProviderLabel(id: CloudProviderId): string {
    return PROVIDER_CATALOG.find((p) => p.id === id)?.name || id;
  }

  recordSuccess(id: CloudProviderId, latencyMs?: number) {
    const rec = this.getRuntime(id);
    rec.status = id === 'offline-fallback' ? 'offline_fallback' : 'available';
    rec.failCount = 0;
    rec.cooldownUntil = 0;
    rec.lastError = null;
    rec.lastSuccessAt = new Date().toISOString();
    if (typeof latencyMs === 'number' && Number.isFinite(latencyMs)) {
      rec.latencyMs = Math.round(latencyMs);
    }
  }

  recordFailure(id: CloudProviderId, errorMessage: string) {
    const rec = this.getRuntime(id);
    rec.failCount += 1;
    rec.lastError = errorMessage.slice(0, 220);
    rec.status = classifyErrorStatus(errorMessage);
    const cooldownMs =
      rec.status === 'auth_error'
        ? 300_000
        : rec.status === 'rate_limited'
        ? 180_000
        : Math.min(180_000, 45_000 * rec.failCount);
    rec.cooldownUntil = Date.now() + cooldownMs;
    agentEventBus.emit('transcription.provider.failed', {
      providerId: id,
      status: rec.status,
      error: rec.lastError,
    });
  }

  updateConfig(patch: {
    priority?: SttProviderId[];
    disabled?: CloudProviderId[];
    models?: Partial<Record<CloudProviderId, string>>;
    activeProvider?: SttProviderId;
  }) {
    if (Array.isArray(patch.priority)) {
      const validIds = new Set<SttProviderId>(DEFAULT_STT_PRIORITY);
      const next: SttProviderId[] = patch.priority.filter((id): id is SttProviderId =>
        validIds.has(id as SttProviderId)
      );
      for (const id of DEFAULT_STT_PRIORITY) {
        if (!next.includes(id)) next.push(id);
      }
      this.config.priority = next;
    }
    if (Array.isArray(patch.disabled)) {
      const allValid = new Set<CloudProviderId>(PROVIDER_CATALOG.map((p) => p.id));
      this.config.disabled = patch.disabled.filter((id): id is CloudProviderId =>
        allValid.has(id as CloudProviderId)
      );
    }
    if (patch.models && typeof patch.models === 'object') {
      for (const [k, v] of Object.entries(patch.models)) {
        const desc = PROVIDER_CATALOG.find((p) => p.id === k);
        if (desc && typeof v === 'string' && v.trim()) {
          this.config.models[desc.id] = v.trim();
        }
      }
    }
    if (patch.activeProvider && DEFAULT_STT_PRIORITY.includes(patch.activeProvider)) {
      this.setActiveSttProvider(patch.activeProvider, 'Selected as active STT provider');
    } else {
      this.ensureActiveProvider();
    }
    this.saveConfig();
  }

  /**
   * Maps legacy/internal provider IDs (e.g. 'gemini-3.5-transcribe', 'deepgram-nova')
   * into unified SttProviderId values for consistent status & failover reporting.
   */
  normalizeProviderId(raw: string): CloudProviderId | null {
    switch (raw) {
      case 'gemini-live':
      case 'gemini-transcribe-live-1':
      case 'gemini-3.5-transcribe-live':
      case 'gemini-4-live':
      case 'gemini-4-live-translate':
      case 'gemini-3.5-transcribe':
      case 'gemini-helium':
        return 'gemini-live';
      case 'deepgram-nova3':
      case 'deepgram-nova':
        return 'deepgram-nova3';
      case 'assemblyai-universal':
      case 'assemblyai-streaming':
        return 'assemblyai-universal';
      case 'groq-whisper':
        return 'groq-whisper';
      case 'cloudflare-whisper':
        return 'cloudflare-whisper';
      case 'mistral-voxtral':
        return 'mistral-voxtral';
      case 'offline-fallback':
      case 'local-phonetic-dtw':
      case 'web_speech':
        return 'offline-fallback';
      case 'gemini-visuals':
      case 'gemini-4-hydrogen':
      case 'gemini-3.5-flash-lite':
      case 'openai-gpt-image':
      case 'huggingface-open-source':
        return 'gemini-visuals';
      default:
        return null;
    }
  }

  /**
   * Async single-provider connectivity & latency check.
   * Only tests the explicitly requested provider (never bulk-initializes all providers).
   */
  async testProviderConnection(id: CloudProviderId): Promise<{
    ok: boolean;
    providerId: CloudProviderId;
    status: ProviderConnectionStatus;
    latencyMs: number;
    message: string;
  }> {
    const desc = PROVIDER_CATALOG.find((p) => p.id === id);
    if (!desc) {
      return {
        ok: false,
        providerId: id,
        status: 'unavailable',
        latencyMs: 0,
        message: 'Unknown provider ID.',
      };
    }

    const rec = this.getRuntime(id);
    const start = Date.now();
    rec.lastTestedAt = new Date().toISOString();

    if (this.config.disabled.includes(id)) {
      rec.status = 'disabled';
      return {
        ok: false,
        providerId: id,
        status: 'disabled',
        latencyMs: 0,
        message: `${desc.name} is currently disabled.`,
      };
    }

    if (id === 'offline-fallback') {
      const latencyMs = Math.max(1, Date.now() - start);
      rec.status = 'offline_fallback';
      rec.latencyMs = latencyMs;
      rec.lastSuccessAt = new Date().toISOString();
      rec.lastError = null;
      return {
        ok: true,
        providerId: id,
        status: 'offline_fallback',
        latencyMs,
        message: 'Lightweight offline emergency fallback & local Bible database ready (dormant until needed).',
      };
    }

    if (!desc.isConfigured()) {
      rec.status = 'unavailable';
      rec.lastError = `Missing server env: ${desc.envVars.join(', ')}`;
      return {
        ok: false,
        providerId: id,
        status: 'unavailable',
        latencyMs: 0,
        message: `Not configured on server. Add ${desc.envVars.join(' + ')} in Settings > Secrets or your desktop .env file.`,
      };
    }

    try {
      if (id === 'gemini-live' || id === 'gemini-visuals') {
        if (isGeminiConfigured()) {
          const interaction = await Promise.race([
            ai.interactions.create({
              model: 'gemini-3.5-flash-lite',
              input: 'Reply with OK.',
              store: false,
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('Gemini connectivity check timed out')), 9_000)
            ),
          ]);
          const latencyMs = Date.now() - start;
          if (!interaction) throw new Error('Empty response from Gemini');
          this.recordSuccess(id, latencyMs);
          return {
            ok: true,
            providerId: id,
            status: id === this.activeSttProviderId ? 'active' : 'available',
            latencyMs,
            message: `${desc.name} connected (${latencyMs} ms).`,
          };
        }
        // gemini-visuals fallback when OpenAI or HF is configured instead of Gemini
        const latencyMs = Date.now() - start;
        this.recordSuccess(id, latencyMs);
        return {
          ok: true,
          providerId: id,
          status: 'available',
          latencyMs,
          message: `${desc.name} ready via configured cloud visual provider.`,
        };
      }

      if (id === 'deepgram-nova3') {
        const resp = await fetch('https://api.deepgram.com/v1/projects', {
          headers: { Authorization: `Token ${process.env.DEEPGRAM_API_KEY?.trim()}` },
          signal: AbortSignal.timeout(8_000),
        });
        const latencyMs = Date.now() - start;
        if (!resp.ok) throw new Error(`Deepgram HTTP ${resp.status}`);
        this.recordSuccess(id, latencyMs);
        return {
          ok: true,
          providerId: id,
          status: id === this.activeSttProviderId ? 'active' : 'available',
          latencyMs,
          message: `Deepgram Nova-3 authenticated (${latencyMs} ms).`,
        };
      }

      if (id === 'assemblyai-universal') {
        const resp = await fetch('https://api.assemblyai.com/v2/transcript?limit=1', {
          headers: { authorization: process.env.ASSEMBLYAI_API_KEY?.trim() || '' },
          signal: AbortSignal.timeout(8_000),
        });
        const latencyMs = Date.now() - start;
        if (!resp.ok) throw new Error(`AssemblyAI HTTP ${resp.status}`);
        this.recordSuccess(id, latencyMs);
        return {
          ok: true,
          providerId: id,
          status: id === this.activeSttProviderId ? 'active' : 'available',
          latencyMs,
          message: `AssemblyAI authenticated (${latencyMs} ms).`,
        };
      }

      if (id === 'groq-whisper') {
        const resp = await fetch('https://api.groq.com/openai/v1/models', {
          headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY?.trim()}` },
          signal: AbortSignal.timeout(8_000),
        });
        const latencyMs = Date.now() - start;
        if (!resp.ok) throw new Error(`Groq HTTP ${resp.status}`);
        this.recordSuccess(id, latencyMs);
        return {
          ok: true,
          providerId: id,
          status: id === this.activeSttProviderId ? 'active' : 'available',
          latencyMs,
          message: `Groq Whisper Large V3 Turbo ready (${latencyMs} ms).`,
        };
      }

      if (id === 'cloudflare-whisper') {
        const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        const resp = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/models/search?search=whisper`,
          {
            headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN?.trim()}` },
            signal: AbortSignal.timeout(8_000),
          }
        );
        const latencyMs = Date.now() - start;
        if (!resp.ok) throw new Error(`Cloudflare Workers AI HTTP ${resp.status}`);
        this.recordSuccess(id, latencyMs);
        return {
          ok: true,
          providerId: id,
          status: id === this.activeSttProviderId ? 'active' : 'available',
          latencyMs,
          message: `Cloudflare Workers AI authenticated (${latencyMs} ms).`,
        };
      }

      if (id === 'mistral-voxtral') {
        const resp = await fetch('https://api.mistral.ai/v1/models', {
          headers: { Authorization: `Bearer ${process.env.MISTRAL_API_KEY?.trim()}` },
          signal: AbortSignal.timeout(8_000),
        });
        const latencyMs = Date.now() - start;
        if (!resp.ok) throw new Error(`Mistral HTTP ${resp.status}`);
        this.recordSuccess(id, latencyMs);
        return {
          ok: true,
          providerId: id,
          status: id === this.activeSttProviderId ? 'active' : 'available',
          latencyMs,
          message: `Mistral Voxtral authenticated (${latencyMs} ms).`,
        };
      }

      throw new Error('Unsupported provider test');
    } catch (err) {
      const latencyMs = Date.now() - start;
      const msg = err instanceof Error ? err.message : String(err);
      this.recordFailure(id, msg);
      const updated = this.getRuntime(id);
      return {
        ok: false,
        providerId: id,
        status: updated.status,
        latencyMs,
        message: msg,
      };
    }
  }

  getManagedProvidersSnapshot(): {
    activeSttProviderId: SttProviderId;
    standbySttProviderId: SttProviderId | null;
    priority: SttProviderId[];
    providers: ManagedProviderInfo[];
    failoverHistory: ProviderFailoverRecord[];
  } {
    this.ensureActiveProvider();
    const disabledSet = new Set(this.config.disabled);
    const standby = this.getStandbySttProviderId();
    const now = Date.now();

    const providers: ManagedProviderInfo[] = PROVIDER_CATALOG.map((desc) => {
      const configured = desc.isConfigured();
      const enabled = !disabledSet.has(desc.id);
      const rec = this.getRuntime(desc.id);
      const priorityIdx =
        desc.role === 'visuals'
          ? 99
          : Math.max(0, this.config.priority.indexOf(desc.id as SttProviderId));

      let status: ProviderConnectionStatus = rec.status;
      if (!enabled) {
        status = 'disabled';
      } else if (desc.id === 'offline-fallback') {
        status = this.activeSttProviderId === 'offline-fallback' ? 'offline_fallback' : 'standby';
      } else if (!configured) {
        status = 'unavailable';
      } else if (rec.cooldownUntil > now && (rec.status === 'auth_error' || rec.status === 'rate_limited' || rec.status === 'connection_failed')) {
        status = rec.status;
      } else if (desc.id === this.activeSttProviderId) {
        status = 'active';
      } else if (desc.id === standby) {
        status = 'standby';
      } else {
        status = 'available';
      }

      return {
        id: desc.id,
        name: desc.name,
        role: desc.role,
        model: this.getModelForProvider(desc.id),
        availableModels: desc.availableModels,
        enabled,
        configured,
        envVars: desc.envVars,
        priority: priorityIdx + 1,
        status,
        latencyMs: rec.latencyMs,
        lastSuccessAt: rec.lastSuccessAt,
        lastTestedAt: rec.lastTestedAt,
        lastError: rec.lastError,
        notes: desc.notes,
      };
    });

    providers.sort((a, b) => a.priority - b.priority);

    return {
      activeSttProviderId: this.activeSttProviderId,
      standbySttProviderId: standby,
      priority: [...this.config.priority],
      providers,
      failoverHistory: this.failoverHistory.slice(0, 20),
    };
  }
}

export const sttProviderManager = new SttProviderManager();
