import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  OfflineModelRegistryEntry,
  OfflineModelRole,
  OfflineModelStatus,
  OfflineModelType,
  ResourceHealthSnapshot,
} from '../shared/types.ts';
import { DATA_DIR } from './data/persistence.ts';

const REGISTRY_PATH = path.join(DATA_DIR, 'offline-model-registry.json');
const MODELS_ROOT = path.resolve(process.cwd(), 'desktop', 'models');

interface PersistedRegistryOverrides {
  models: Record<string, { enabled?: boolean; role?: OfflineModelRole }>;
  customModels: OfflineModelRegistryEntry[];
}

function dirExistsNonEmpty(p: string): boolean {
  try {
    if (!fs.existsSync(p)) return false;
    const entries = fs.readdirSync(p);
    return entries.length > 0;
  } catch {
    return false;
  }
}

export function getResourceHealthSnapshot(): ResourceHealthSnapshot {
  const mem = process.memoryUsage();
  const rssMb = Math.round(mem.rss / (1024 * 1024));
  const heapUsedMb = Math.round(mem.heapUsed / (1024 * 1024));
  const heapTotalMb = Math.round(mem.heapTotal / (1024 * 1024));
  const freeSysMemMb = Math.round(os.freemem() / (1024 * 1024));
  const totalSysMemMb = Math.round(os.totalmem() / (1024 * 1024));
  const freeRatio = totalSysMemMb > 0 ? freeSysMemMb / totalSysMemMb : 0.5;

  let pressureLevel: ResourceHealthSnapshot['pressureLevel'] = 'normal';
  if (freeSysMemMb < 512 || freeRatio < 0.08 || rssMb > 1800) {
    pressureLevel = 'high';
  } else if (freeSysMemMb < 1024 || freeRatio < 0.16 || rssMb > 1200) {
    pressureLevel = 'elevated';
  }

  return {
    rssMb,
    heapUsedMb,
    heapTotalMb,
    freeSysMemMb,
    totalSysMemMb,
    cpuCount: os.cpus()?.length || 4,
    pressureLevel,
    backgroundThrottled: pressureLevel === 'high',
    updatedAt: new Date().toISOString(),
  };
}

function loadOverrides(): PersistedRegistryOverrides {
  try {
    if (!fs.existsSync(REGISTRY_PATH)) {
      return { models: {}, customModels: [] };
    }
    const raw = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8')) as Partial<PersistedRegistryOverrides>;
    return {
      models: raw.models && typeof raw.models === 'object' ? raw.models : {},
      customModels: Array.isArray(raw.customModels) ? raw.customModels : [],
    };
  } catch {
    return { models: {}, customModels: [] };
  }
}

function saveOverrides(data: PersistedRegistryOverrides): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${REGISTRY_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, REGISTRY_PATH);
  } catch {
    // Non-fatal; registry still operates in memory
  }
}

const VALID_ROLES = new Set<OfflineModelRole>(['primary', 'secondary', 'background', 'disabled']);
const VALID_TYPES = new Set<OfflineModelType>(['stt', 'contextual_llm', 'matcher', 'visual', 'summary']);

export const ONLINE_API_STT_MODEL_IDS = new Set<string>([
  'gemini-3.5-transcribe-live',
  'gemini-4-live',
  'gemini-3.5-transcribe',
  'openai-whisper',
  'deepgram-nova',
  'assemblyai-streaming',
  'azure-ai-speech',
]);

export function isOnlineApiModelId(id: string): boolean {
  return ONLINE_API_STT_MODEL_IDS.has((id || '').trim());
}

export class OfflineModelRegistry {
  private overrides: PersistedRegistryOverrides;
  private liveLatency = new Map<string, { sum: number; count: number }>();
  private liveStatus = new Map<string, OfflineModelStatus>();

  constructor() {
    this.overrides = loadOverrides();
  }

  recordLatency(modelId: string, ms: number) {
    if (!Number.isFinite(ms) || ms < 0) return;
    const prev = this.liveLatency.get(modelId) || { sum: 0, count: 0 };
    if (prev.count > 200) {
      prev.sum = prev.sum / 2;
      prev.count = Math.floor(prev.count / 2);
    }
    prev.sum += ms;
    prev.count += 1;
    this.liveLatency.set(modelId, prev);
  }

  setRuntimeStatus(modelId: string, status: OfflineModelStatus) {
    this.liveStatus.set(modelId, status);
  }

  private getAvgLatency(modelId: string): number | undefined {
    const stat = this.liveLatency.get(modelId);
    if (!stat || stat.count === 0) return undefined;
    return Math.round(stat.sum / stat.count);
  }

  private buildBaseEntries(ctx?: {
    ollamaRunning?: boolean;
    ollamaModels?: string[];
    sdRunning?: boolean;
    onlineConfigured?: Record<string, boolean>;
  }): OfflineModelRegistryEntry[] {
    const hasTurbo = dirExistsNonEmpty(path.join(MODELS_ROOT, 'faster-whisper-large-v3-turbo'));
    const hasMedium = dirExistsNonEmpty(path.join(MODELS_ROOT, 'faster-whisper-medium'));
    const hasBase = dirExistsNonEmpty(path.join(MODELS_ROOT, 'faster-whisper-base'));
    const hasWhisperCpp = dirExistsNonEmpty(path.join(MODELS_ROOT, 'whisper-cpp'));
    const hasVosk = dirExistsNonEmpty(path.join(MODELS_ROOT, 'vosk'));
    const ollamaRunning = Boolean(ctx?.ollamaRunning);
    const ollamaModels = ctx?.ollamaModels || [];
    const sdRunning = Boolean(ctx?.sdRunning);
    const online = ctx?.onlineConfigured || {};

    const hasQwen = ollamaModels.some((m) => /qwen/i.test(m));
    const hasLlama = ollamaModels.some((m) => /llama/i.test(m));
    const hasGemma = ollamaModels.some((m) => /gemma/i.test(m));

    const onlineStatus = (id: string): OfflineModelStatus =>
      online[id] ? 'standby' : 'not_installed';

    return [
      {
        id: 'gemini-3.5-transcribe-live',
        name: 'Gemini 3.5 Transcribe Live (Cloud WS)',
        version: 'api-live',
        type: 'stt',
        runtime: 'Cloud API / WebSocket (/ws/live-audio)',
        storageLocation: 'API key (.env: GEMINI_API_KEY)',
        hardwareRequirements: 'Internet + API key · Minimal local CPU/RAM',
        enabled: true,
        role: online['gemini-3.5-transcribe-live'] ? 'primary' : 'disabled',
        status: onlineStatus('gemini-3.5-transcribe-live'),
        notes: 'Online streaming STT participating in rolling-buffer failover & overlap deduplication.',
      },
      {
        id: 'gemini-4-live',
        name: 'Gemini 4 Live Audio (Cloud WS)',
        version: 'api-live',
        type: 'stt',
        runtime: 'Cloud API / WebSocket (/ws/live-audio)',
        storageLocation: 'API key (.env: GEMINI_API_KEY)',
        hardwareRequirements: 'Internet + API key · Minimal local CPU/RAM',
        enabled: true,
        role: online['gemini-4-live'] ? 'secondary' : 'disabled',
        status: onlineStatus('gemini-4-live'),
        notes: 'Streaming online failover peer with proactive session recycle & rolling-buffer replay.',
      },
      {
        id: 'gemini-3.5-transcribe',
        name: 'Gemini 3.5 Transcribe (Cloud HTTP)',
        version: 'api-http',
        type: 'stt',
        runtime: 'Cloud API / HTTP (/api/ai/transcribe-audio)',
        storageLocation: 'API key (.env: GEMINI_API_KEY)',
        hardwareRequirements: 'Internet + API key · Minimal local CPU/RAM',
        enabled: true,
        role: online['gemini-3.5-transcribe'] ? 'secondary' : 'disabled',
        status: onlineStatus('gemini-3.5-transcribe'),
        notes: 'VAD-chunked online transcription with server-side multi-provider failover.',
      },
      {
        id: 'openai-whisper',
        name: 'OpenAI Whisper API (Cloud HTTP)',
        version: 'whisper-1',
        type: 'stt',
        runtime: 'Cloud API / HTTP (OpenAI)',
        storageLocation: 'API key (.env: OPENAI_API_KEY)',
        hardwareRequirements: 'Internet + API key · Minimal local CPU/RAM',
        enabled: true,
        role: online['openai-whisper'] ? 'secondary' : 'disabled',
        status: onlineStatus('openai-whisper'),
        notes: 'Online failover STT endpoint using church dictionary prompts.',
      },
      {
        id: 'deepgram-nova',
        name: 'Deepgram Nova (Cloud HTTP)',
        version: 'nova',
        type: 'stt',
        runtime: 'Cloud API / HTTP (Deepgram)',
        storageLocation: 'API key (.env: DEEPGRAM_API_KEY)',
        hardwareRequirements: 'Internet + API key · Minimal local CPU/RAM',
        enabled: true,
        role: online['deepgram-nova'] ? 'secondary' : 'disabled',
        status: onlineStatus('deepgram-nova'),
        notes: 'Low-latency online failover STT endpoint.',
      },
      {
        id: 'assemblyai-streaming',
        name: 'AssemblyAI Speech (Cloud HTTP)',
        version: 'api-http',
        type: 'stt',
        runtime: 'Cloud API / HTTP (AssemblyAI)',
        storageLocation: 'API key (.env: ASSEMBLYAI_API_KEY)',
        hardwareRequirements: 'Internet + API key · Minimal local CPU/RAM',
        enabled: true,
        role: online['assemblyai-streaming'] ? 'secondary' : 'disabled',
        status: onlineStatus('assemblyai-streaming'),
        notes: 'Online failover STT endpoint.',
      },
      {
        id: 'azure-ai-speech',
        name: 'Azure AI Speech (Cloud HTTP)',
        version: 'api-http',
        type: 'stt',
        runtime: 'Cloud API / HTTP (Azure Speech)',
        storageLocation: 'API key (.env: AZURE_SPEECH_KEY)',
        hardwareRequirements: 'Internet + API key · Minimal local CPU/RAM',
        enabled: true,
        role: online['azure-ai-speech'] ? 'secondary' : 'disabled',
        status: onlineStatus('azure-ai-speech'),
        notes: 'Online failover STT endpoint.',
      },
      {
        id: 'faster-whisper-base',
        name: 'Faster-Whisper Base (CTranslate2)',
        version: 'base-int8/fp16',
        type: 'stt',
        runtime: 'CTranslate2 / Python Sidecar (ws://127.0.0.1:8765)',
        storageLocation: path.join('desktop', 'models', 'faster-whisper-base'),
        hardwareRequirements: 'CPU 2+ cores · ~145 MB disk · ~350 MB RAM',
        enabled: true,
        role: 'primary',
        status: hasBase ? 'ready' : 'not_installed',
        notes: 'Retained fast draft model (~220ms live interim captions, immediate cue triggers).',
        downloadCommand: 'python desktop/download-whisper-models.py',
      },
      {
        id: 'faster-whisper-large-v3-turbo',
        name: 'Faster-Whisper Large-v3-Turbo (CTranslate2)',
        version: 'large-v3-turbo',
        type: 'stt',
        runtime: 'CTranslate2 / Python Sidecar (ws://127.0.0.1:8765)',
        storageLocation: path.join('desktop', 'models', 'faster-whisper-large-v3-turbo'),
        hardwareRequirements: 'CPU 4+ cores or CUDA GPU · ~1.62 GB disk · ~2.2 GB RAM',
        enabled: true,
        role: 'background',
        status: hasTurbo ? 'ready' : 'not_installed',
        notes: 'Retained 99-language accent-sensitive model tuned for Nigerian/African accents & biblical vocabulary.',
        downloadCommand: 'python desktop/download-whisper-models.py',
      },
      {
        id: 'faster-whisper-medium',
        name: 'Faster-Whisper Medium (Backup)',
        version: 'medium',
        type: 'stt',
        runtime: 'CTranslate2 / Python Sidecar',
        storageLocation: path.join('desktop', 'models', 'faster-whisper-medium'),
        hardwareRequirements: 'CPU 4+ cores · ~1.5 GB disk · ~2.0 GB RAM',
        enabled: hasMedium,
        role: hasMedium ? 'secondary' : 'disabled',
        status: hasMedium ? 'standby' : 'not_installed',
        notes: 'Automatic fallback if Large-v3-Turbo mirror is unavailable or fails.',
        downloadCommand: 'python desktop/download-whisper-models.py',
      },
      {
        id: 'windows-os-speech',
        name: 'Windows OS Speech / Web Speech API',
        version: 'built-in',
        type: 'stt',
        runtime: 'OS System.Speech IPC (Desktop) / Chromium SpeechRecognition',
        storageLocation: 'Built into OS / Browser',
        hardwareRequirements: 'Zero extra RAM · Offline on Windows desktop',
        enabled: true,
        role: 'secondary',
        status: 'standby',
        notes: 'Always-warm secondary failover STT engine with zero GPU/VRAM overhead.',
      },
      {
        id: 'whisper-cpp-standby',
        name: 'Whisper.cpp (GGML Optional Backend)',
        version: 'ggml-base/small/medium',
        type: 'stt',
        runtime: 'whisper.cpp local binary',
        storageLocation: path.join('desktop', 'models', 'whisper-cpp'),
        hardwareRequirements: 'CPU AVX2 or Vulkan/Metal · 140 MB–1.5 GB disk',
        enabled: hasWhisperCpp,
        role: hasWhisperCpp ? 'secondary' : 'disabled',
        status: hasWhisperCpp ? 'standby' : 'not_installed',
        notes: 'Optional independent C++ Whisper inference backend for secondary failover.',
        downloadCommand: 'Place ggml-small.bin or ggml-base.bin into desktop/models/whisper-cpp/',
      },
      {
        id: 'vosk-lightweight-stt',
        name: 'Vosk Offline Speech (Lightweight Fallback)',
        version: 'vosk-model-small-en',
        type: 'stt',
        runtime: 'Vosk / Kaldi',
        storageLocation: path.join('desktop', 'models', 'vosk'),
        hardwareRequirements: 'CPU 1+ core · ~40 MB disk · ~120 MB RAM',
        enabled: hasVosk,
        role: hasVosk ? 'secondary' : 'disabled',
        status: hasVosk ? 'standby' : 'not_installed',
        notes: 'Optional ultra-low-resource CPU fallback for older church laptops.',
        downloadCommand: 'Extract vosk-model-small-en-us into desktop/models/vosk/',
      },
      {
        id: 'gloryflow-contextual-corrector',
        name: 'Built-In Theological & Accent Contextual Corrector',
        version: 'v2.0',
        type: 'contextual_llm',
        runtime: 'In-process Node.js (Non-blocking)',
        storageLocation: 'Built-in (server/contextualCorrector.ts)',
        hardwareRequirements: 'Zero extra RAM · <2ms per segment',
        enabled: true,
        role: 'background',
        status: 'active',
        notes: 'Instant non-destructive correction of biblical names, Nigerian English homophones & theological terms.',
      },
      {
        id: 'ollama-qwen2.5-contextual',
        name: 'Ollama Qwen2.5 Instruct (Contextual LLM)',
        version: 'qwen2.5:7b / 14b',
        type: 'contextual_llm',
        runtime: 'Local Ollama HTTP (127.0.0.1:11434)',
        storageLocation: 'Ollama Local Model Store',
        hardwareRequirements: '8–16 GB RAM or 6+ GB VRAM (Q4_K_M)',
        enabled: true,
        role: 'background',
        status: ollamaRunning && hasQwen ? 'ready' : ollamaRunning ? 'standby' : 'not_installed',
        notes: 'Async contextual correction, scripture paraphrase verification, and sermon recap.',
        downloadCommand: 'ollama pull qwen2.5:7b',
      },
      {
        id: 'ollama-llama3.1-contextual',
        name: 'Ollama Llama 3.1 / 3.2 Instruct (Alt LLM)',
        version: 'llama3.1:8b / llama3.2:3b',
        type: 'contextual_llm',
        runtime: 'Local Ollama HTTP (127.0.0.1:11434)',
        storageLocation: 'Ollama Local Model Store',
        hardwareRequirements: '4–12 GB RAM (Q4_K_M)',
        enabled: hasLlama,
        role: hasLlama ? 'background' : 'disabled',
        status: ollamaRunning && hasLlama ? 'ready' : 'not_installed',
        notes: 'Alternative open-weight contextual reasoning & summarization model.',
        downloadCommand: 'ollama pull llama3.2',
      },
      {
        id: 'ollama-gemma3-contextual',
        name: 'Ollama Gemma 3 Instruct (Alt LLM)',
        version: 'gemma3:4b / 12b',
        type: 'contextual_llm',
        runtime: 'Local Ollama HTTP (127.0.0.1:11434)',
        storageLocation: 'Ollama Local Model Store',
        hardwareRequirements: '4–12 GB RAM (Q4_K_M)',
        enabled: hasGemma,
        role: hasGemma ? 'background' : 'disabled',
        status: ollamaRunning && hasGemma ? 'ready' : 'not_installed',
        notes: 'Compact multilingual open-weight contextual AI option.',
        downloadCommand: 'ollama pull gemma3:4b',
      },
      {
        id: 'gloryflow-bible-matcher-v3',
        name: 'Multi-Stage Local Bible Matcher (Exact + Fuzzy + Phonetic + IDF)',
        version: 'v3.0',
        type: 'matcher',
        runtime: 'In-process Node.js (Inverted Index + Damerau-Levenshtein + Phonetic)',
        storageLocation: 'data/offline-bibles/ (37+ offline Bibles)',
        hardwareRequirements: '<120 MB RAM · ~4–18ms per utterance',
        enabled: true,
        role: 'primary',
        status: 'active',
        notes: 'Combines exact phrases, inverted IDF keyword index, synonyms, bigrams, phonetic folding, and fuzzy edit distance with evidence scoring.',
      },
      {
        id: 'gloryflow-hymn-dtw-matcher',
        name: 'Local Phonetic Hymn & Lyric Matcher',
        version: 'v2.0',
        type: 'matcher',
        runtime: 'In-process Node.js',
        storageLocation: 'data/offline-hymns (9,572 hymns)',
        hardwareRequirements: 'Minimal RAM · <10ms per cue',
        enabled: true,
        role: 'primary',
        status: 'active',
        notes: 'Matches SS&S, Baptist, Methodist, Advent, and Nigerian praise choruses with phonetic folding.',
      },
      {
        id: 'local-offline-extractive',
        name: 'Offline Extractive Sermon Summarizer (TF-IDF + Jaccard)',
        version: 'v1.0',
        type: 'summary',
        runtime: 'In-process Node.js',
        storageLocation: 'Built-in (server/openSourceAi.ts)',
        hardwareRequirements: 'Zero extra RAM',
        enabled: true,
        role: 'secondary',
        status: 'ready',
        notes: 'Reliable offline key-point distillation and recap when Ollama is not running.',
      },
      {
        id: 'local-sd-forge',
        name: 'Local Stable Diffusion Forge / ComfyUI',
        version: 'SDXL / FLUX local',
        type: 'visual',
        runtime: 'Local HTTP (127.0.0.1:7860 / 8188)',
        storageLocation: 'data/local-ai/stable-diffusion/',
        hardwareRequirements: '6+ GB VRAM recommended',
        enabled: true,
        role: sdRunning ? 'primary' : 'disabled',
        status: sdRunning ? 'ready' : 'not_installed',
        notes: 'Optional offline AI stage background generation.',
      },
      {
        id: 'local-offline-svg',
        name: 'Built-In Sanctuary Art Backdrop Generator',
        version: 'v1.0',
        type: 'visual',
        runtime: 'In-process Node.js',
        storageLocation: 'Built-in (server/openSourceAi.ts)',
        hardwareRequirements: 'Zero extra RAM',
        enabled: true,
        role: 'secondary',
        status: 'ready',
        notes: 'Instant offline 16:9 sanctuary SVG themes paired with 300 motion & 500 still themes.',
      },
    ];
  }

  list(ctx?: {
    ollamaRunning?: boolean;
    ollamaModels?: string[];
    sdRunning?: boolean;
    onlineConfigured?: Record<string, boolean>;
  }): OfflineModelRegistryEntry[] {
    const base = this.buildBaseEntries(ctx);
    const merged = [...base, ...this.overrides.customModels].map((entry) => {
      const ov = this.overrides.models[entry.id];
      const runtimeSt = this.liveStatus.get(entry.id);
      return {
        ...entry,
        enabled: typeof ov?.enabled === 'boolean' ? ov.enabled : entry.enabled,
        role: ov?.role && VALID_ROLES.has(ov.role) ? ov.role : entry.role,
        status: runtimeSt || entry.status,
        avgLatencyMs: this.getAvgLatency(entry.id) ?? entry.avgLatencyMs,
      };
    });
    return merged;
  }

  updateModel(
    id: string,
    patch: { enabled?: boolean; role?: OfflineModelRole }
  ): OfflineModelRegistryEntry | null {
    const cleanId = (id || '').trim();
    if (!cleanId) return null;
    const exists =
      this.buildBaseEntries().some((m) => m.id === cleanId) ||
      this.overrides.customModels.some((m) => m.id === cleanId);
    if (!exists) return null;

    const prev = this.overrides.models[cleanId] || {};
    const next: { enabled?: boolean; role?: OfflineModelRole } = { ...prev };
    if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
    if (patch.role && VALID_ROLES.has(patch.role)) {
      next.role = patch.role;
      // Enforce single active primary per model type and offline/online lane when promoted to primary
      const target = this.list().find((m) => m.id === cleanId);
      const targetIsOnline = isOnlineApiModelId(cleanId);
      if (target && patch.role === 'primary') {
        for (const other of this.list()) {
          if (
            other.id !== cleanId &&
            other.type === target.type &&
            other.role === 'primary' &&
            isOnlineApiModelId(other.id) === targetIsOnline
          ) {
            this.overrides.models[other.id] = {
              ...(this.overrides.models[other.id] || {}),
              role: 'secondary',
            };
          }
        }
      }
    }
    this.overrides.models[cleanId] = next;
    saveOverrides(this.overrides);
    return this.list().find((m) => m.id === cleanId) || null;
  }

  addCustomModel(entry: Partial<OfflineModelRegistryEntry>): OfflineModelRegistryEntry | null {
    const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, 100) : '';
    const runtime = typeof entry.runtime === 'string' ? entry.runtime.trim().slice(0, 140) : '';
    const storageLocation =
      typeof entry.storageLocation === 'string' ? entry.storageLocation.trim().slice(0, 220) : '';
    if (!name || !entry.type || !VALID_TYPES.has(entry.type)) return null;

    const id = `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 36)}-${Date.now().toString(36)}`;
    const record: OfflineModelRegistryEntry = {
      id,
      name,
      version: typeof entry.version === 'string' ? entry.version.trim().slice(0, 40) : 'custom',
      type: entry.type,
      runtime: runtime || 'Local runtime',
      storageLocation: storageLocation || 'User-configured',
      hardwareRequirements:
        typeof entry.hardwareRequirements === 'string'
          ? entry.hardwareRequirements.trim().slice(0, 100)
          : 'Hardware-dependent',
      enabled: entry.enabled !== false,
      role: entry.role && VALID_ROLES.has(entry.role) ? entry.role : 'disabled',
      status: 'ready',
      notes: typeof entry.notes === 'string' ? entry.notes.trim().slice(0, 240) : undefined,
    };
    this.overrides.customModels.push(record);
    saveOverrides(this.overrides);
    return record;
  }
}

export const offlineModelRegistry = new OfflineModelRegistry();
