import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import type {
  OfflineModelRegistryEntry,
  OfflineModelRole,
  OfflineModelStatus,
  OfflineModelType,
  ResourceHealthSnapshot,
} from '../shared/types.ts';
import { DATA_DIR } from './data/persistence.ts';

const REGISTRY_PATH = path.join(DATA_DIR, 'offline-model-registry.json');
export const USER_MODELS_ROOT = path.join(DATA_DIR, 'models');

export function getAllModelSearchRoots(): string[] {
  const candidates = [
    USER_MODELS_ROOT,
    path.resolve(process.cwd(), 'data', 'models'),
    process.env.GLORYFLOW_RESOURCES_DIR
      ? path.resolve(process.env.GLORYFLOW_RESOURCES_DIR, 'desktop', 'models')
      : null,
    path.resolve(process.cwd(), '..', 'desktop', 'models'),
    path.resolve(process.cwd(), 'desktop', 'models'),
  ].filter((p): p is string => Boolean(p));

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const c of candidates) {
    const key = process.platform === 'win32' ? c.toLowerCase() : c;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(c);
    }
  }
  return unique;
}

export function sanitizeModelSlotId(raw: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/^\.+/, '')
    .slice(0, 64);
  if (!cleaned || cleaned === '.' || cleaned === '..' || cleaned.includes('..')) {
    return '';
  }
  return cleaned;
}

export function getWritableModelDir(modelId: string): string | null {
  const safeId = sanitizeModelSlotId(modelId);
  if (!safeId) return null;
  const resolved = path.resolve(USER_MODELS_ROOT, safeId);
  const rootPrefix = path.resolve(USER_MODELS_ROOT) + path.sep;
  if (!resolved.startsWith(rootPrefix)) return null;
  return resolved;
}

function scanDirStats(dir: string, depth = 0): { filesCount: number; sizeBytes: number } {
  let filesCount = 0;
  let sizeBytes = 0;
  try {
    if (!fs.existsSync(dir)) return { filesCount: 0, sizeBytes: 0 };
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name.endsWith('.part')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isFile()) {
        try {
          const st = fs.statSync(full);
          filesCount += 1;
          sizeBytes += st.size;
        } catch {
          // ignore unreadable file
        }
      } else if (entry.isDirectory() && depth < 2) {
        const sub = scanDirStats(full, depth + 1);
        filesCount += sub.filesCount;
        sizeBytes += sub.sizeBytes;
      }
    }
  } catch {
    return { filesCount: 0, sizeBytes: 0 };
  }
  return { filesCount, sizeBytes };
}

export function resolveModelFolderInfo(folderName: string): {
  found: boolean;
  dir: string | null;
  filesCount: number;
  sizeBytes: number;
} {
  const safe = sanitizeModelSlotId(folderName);
  if (!safe) return { found: false, dir: null, filesCount: 0, sizeBytes: 0 };
  for (const root of getAllModelSearchRoots()) {
    const candidate = path.join(root, safe);
    const stats = scanDirStats(candidate);
    if (stats.filesCount > 0) {
      return {
        found: true,
        dir: candidate,
        filesCount: stats.filesCount,
        sizeBytes: stats.sizeBytes,
      };
    }
  }
  return { found: false, dir: null, filesCount: 0, sizeBytes: 0 };
}

export interface ModelDownloadProgress {
  modelId: string;
  status: 'downloading' | 'completed' | 'error';
  percent: number;
  bytesDownloaded: number;
  totalBytes: number;
  currentFile: string;
  filesCompleted: number;
  totalFiles: number;
  error?: string;
  updatedAt: string;
}

interface DirectDownloadSpec {
  folderName: string;
  files: Array<{ filename: string; url: string; optional?: boolean }>;
}

const DIRECT_DOWNLOAD_SPECS: Record<string, DirectDownloadSpec> = {
  'faster-whisper-base': {
    folderName: 'faster-whisper-base',
    files: [
      { filename: 'config.json', url: 'https://huggingface.co/Systran/faster-whisper-base/resolve/main/config.json' },
      { filename: 'tokenizer.json', url: 'https://huggingface.co/Systran/faster-whisper-base/resolve/main/tokenizer.json' },
      { filename: 'vocabulary.txt', url: 'https://huggingface.co/Systran/faster-whisper-base/resolve/main/vocabulary.txt' },
      { filename: 'model.bin', url: 'https://huggingface.co/Systran/faster-whisper-base/resolve/main/model.bin' },
    ],
  },
  'faster-whisper-small': {
    folderName: 'faster-whisper-small',
    files: [
      { filename: 'config.json', url: 'https://huggingface.co/Systran/faster-whisper-small/resolve/main/config.json' },
      { filename: 'tokenizer.json', url: 'https://huggingface.co/Systran/faster-whisper-small/resolve/main/tokenizer.json' },
      { filename: 'vocabulary.txt', url: 'https://huggingface.co/Systran/faster-whisper-small/resolve/main/vocabulary.txt' },
      { filename: 'model.bin', url: 'https://huggingface.co/Systran/faster-whisper-small/resolve/main/model.bin' },
    ],
  },
  'faster-whisper-medium': {
    folderName: 'faster-whisper-medium',
    files: [
      { filename: 'config.json', url: 'https://huggingface.co/Systran/faster-whisper-medium/resolve/main/config.json' },
      { filename: 'tokenizer.json', url: 'https://huggingface.co/Systran/faster-whisper-medium/resolve/main/tokenizer.json' },
      { filename: 'vocabulary.txt', url: 'https://huggingface.co/Systran/faster-whisper-medium/resolve/main/vocabulary.txt' },
      { filename: 'model.bin', url: 'https://huggingface.co/Systran/faster-whisper-medium/resolve/main/model.bin' },
    ],
  },
  'faster-whisper-large-v3-turbo': {
    folderName: 'faster-whisper-large-v3-turbo',
    files: [
      {
        filename: 'config.json',
        url: 'https://huggingface.co/mobiuslabsgmbh/faster-whisper-large-v3-turbo/resolve/main/config.json',
      },
      {
        filename: 'preprocessor_config.json',
        url: 'https://huggingface.co/mobiuslabsgmbh/faster-whisper-large-v3-turbo/resolve/main/preprocessor_config.json',
        optional: true,
      },
      {
        filename: 'tokenizer.json',
        url: 'https://huggingface.co/mobiuslabsgmbh/faster-whisper-large-v3-turbo/resolve/main/tokenizer.json',
      },
      {
        filename: 'vocabulary.json',
        url: 'https://huggingface.co/mobiuslabsgmbh/faster-whisper-large-v3-turbo/resolve/main/vocabulary.json',
        optional: true,
      },
      {
        filename: 'model.bin',
        url: 'https://huggingface.co/mobiuslabsgmbh/faster-whisper-large-v3-turbo/resolve/main/model.bin',
      },
    ],
  },
  'whisper-cpp-standby': {
    folderName: 'whisper-cpp',
    files: [
      {
        filename: 'ggml-base.bin',
        url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin',
      },
    ],
  },
};

export function getModelFolderNameForId(modelId: string): string {
  if (modelId === 'whisper-cpp-standby') return 'whisper-cpp';
  if (modelId === 'vosk-lightweight-stt') return 'vosk';
  return sanitizeModelSlotId(modelId) || 'custom-model';
}

interface PersistedRegistryOverrides {
  models: Record<string, { enabled?: boolean; role?: OfflineModelRole }>;
  customModels: OfflineModelRegistryEntry[];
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
  const base: PersistedRegistryOverrides = { models: {}, customModels: [] };
  const bundledRegistryPath = path.resolve(process.cwd(), 'data', 'offline-model-registry.json');
  const isDifferentFromBundled =
    process.platform === 'win32'
      ? bundledRegistryPath.toLowerCase() !== REGISTRY_PATH.toLowerCase()
      : bundledRegistryPath !== REGISTRY_PATH;

  if (isDifferentFromBundled && fs.existsSync(bundledRegistryPath)) {
    try {
      const bundled = JSON.parse(
        fs.readFileSync(bundledRegistryPath, 'utf8')
      ) as Partial<PersistedRegistryOverrides>;
      if (bundled.models && typeof bundled.models === 'object') {
        Object.assign(base.models, bundled.models);
      }
      if (Array.isArray(bundled.customModels)) {
        base.customModels.push(...bundled.customModels);
      }
    } catch {
      // ignore malformed bundled registry
    }
  }

  try {
    if (fs.existsSync(REGISTRY_PATH)) {
      const raw = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8')) as Partial<PersistedRegistryOverrides>;
      if (raw.models && typeof raw.models === 'object') {
        Object.assign(base.models, raw.models);
      }
      if (Array.isArray(raw.customModels)) {
        for (const cm of raw.customModels) {
          const idx = base.customModels.findIndex((x) => x.id === cm.id);
          if (idx >= 0) base.customModels[idx] = cm;
          else base.customModels.push(cm);
        }
      }
    }
  } catch {
    // keep merged base
  }
  return base;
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
  private activeDownloads = new Map<string, ModelDownloadProgress>();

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

  getDownloadProgressMap(): Record<string, ModelDownloadProgress> {
    const out: Record<string, ModelDownloadProgress> = {};
    for (const [k, v] of this.activeDownloads.entries()) {
      out[k] = v;
    }
    return out;
  }

  supportsDirectDownload(modelId: string): boolean {
    return Boolean(DIRECT_DOWNLOAD_SPECS[modelId]);
  }

  startDirectModelDownload(modelId: string): { started: boolean; progress?: ModelDownloadProgress; error?: string } {
    const spec = DIRECT_DOWNLOAD_SPECS[modelId];
    if (!spec) {
      return { started: false, error: `Direct in-app download is not configured for "${modelId}". Use the download link and upload the file instead.` };
    }
    const existing = this.activeDownloads.get(modelId);
    if (existing && existing.status === 'downloading') {
      return { started: true, progress: existing };
    }

    const targetDir = getWritableModelDir(spec.folderName);
    if (!targetDir) {
      return { started: false, error: 'Could not resolve writable model storage folder.' };
    }

    const initial: ModelDownloadProgress = {
      modelId,
      status: 'downloading',
      percent: 0,
      bytesDownloaded: 0,
      totalBytes: 0,
      currentFile: spec.files[0]?.filename || '',
      filesCompleted: 0,
      totalFiles: spec.files.length,
      updatedAt: new Date().toISOString(),
    };
    this.activeDownloads.set(modelId, initial);
    this.liveStatus.set(modelId, 'loading');

    void (async () => {
      try {
        fs.mkdirSync(targetDir, { recursive: true });
        let cumulativeBytes = 0;

        for (let idx = 0; idx < spec.files.length; idx++) {
          const item = spec.files[idx];
          const progress = this.activeDownloads.get(modelId)!;
          progress.currentFile = item.filename;
          progress.filesCompleted = idx;
          progress.updatedAt = new Date().toISOString();

          const resp = await fetch(item.url, { redirect: 'follow' });
          if (!resp.ok || !resp.body) {
            if (item.optional) continue;
            throw new Error(`HTTP ${resp.status} while downloading ${item.filename}`);
          }

          const contentLen = Number(resp.headers.get('content-length') || 0);
          const fileTarget = path.join(targetDir, item.filename);
          const partPath = `${fileTarget}.${Date.now()}.part`;
          const ws = fs.createWriteStream(partPath);
          let fileDownloaded = 0;

          const reader = resp.body.getReader();
          const nodeReadable = new Readable({
            async read() {
              try {
                const { done, value } = await reader.read();
                if (done) {
                  this.push(null);
                  return;
                }
                fileDownloaded += value.byteLength;
                const p = progress;
                p.bytesDownloaded = cumulativeBytes + fileDownloaded;
                if (contentLen > 0) {
                  p.totalBytes = cumulativeBytes + contentLen;
                  const fileRatio = Math.min(1, fileDownloaded / contentLen);
                  const overall =
                    idx === spec.files.length - 1
                      ? Math.round(5 + fileRatio * 94)
                      : Math.round(((idx + fileRatio) / spec.files.length) * 15);
                  p.percent = Math.min(99, Math.max(p.percent, overall));
                }
                p.updatedAt = new Date().toISOString();
                this.push(Buffer.from(value));
              } catch (err) {
                this.destroy(err instanceof Error ? err : new Error(String(err)));
              }
            },
          });

          try {
            await pipeline(nodeReadable, ws);
            fs.renameSync(partPath, fileTarget);
            cumulativeBytes += fileDownloaded;
          } catch (err) {
            try {
              if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
            } catch {
              // ignore cleanup error
            }
            if (item.optional) continue;
            throw err;
          }
        }

        this.activeDownloads.set(modelId, {
          modelId,
          status: 'completed',
          percent: 100,
          bytesDownloaded: cumulativeBytes,
          totalBytes: cumulativeBytes,
          currentFile: 'Done',
          filesCompleted: spec.files.length,
          totalFiles: spec.files.length,
          updatedAt: new Date().toISOString(),
        });
        this.liveStatus.set(modelId, 'ready');
      } catch (err) {
        this.activeDownloads.set(modelId, {
          modelId,
          status: 'error',
          percent: 0,
          bytesDownloaded: 0,
          totalBytes: 0,
          currentFile: '',
          filesCompleted: 0,
          totalFiles: spec.files.length,
          error: err instanceof Error ? err.message : 'Download failed',
          updatedAt: new Date().toISOString(),
        });
        this.liveStatus.delete(modelId);
      }
    })();

    return { started: true, progress: initial };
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
    const turboInfo = resolveModelFolderInfo('faster-whisper-large-v3-turbo');
    const mediumInfo = resolveModelFolderInfo('faster-whisper-medium');
    const smallInfo = resolveModelFolderInfo('faster-whisper-small');
    const baseInfo = resolveModelFolderInfo('faster-whisper-base');
    const whisperCppPrimary = resolveModelFolderInfo('whisper-cpp');
    const whisperCppInfo = whisperCppPrimary.found
      ? whisperCppPrimary
      : resolveModelFolderInfo('whisper-cpp-standby');
    const voskPrimary = resolveModelFolderInfo('vosk');
    const voskInfo = voskPrimary.found ? voskPrimary : resolveModelFolderInfo('vosk-lightweight-stt');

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
        storageLocation: baseInfo.dir || path.join('models', 'faster-whisper-base'),
        resolvedPath: baseInfo.dir || undefined,
        installedFilesCount: baseInfo.filesCount || undefined,
        installedSizeBytes: baseInfo.sizeBytes || undefined,
        hardwareRequirements: 'CPU 2+ cores · ~145 MB disk · ~350 MB RAM',
        enabled: true,
        role: 'primary',
        status: baseInfo.found ? 'ready' : 'not_installed',
        notes: 'Fast draft model (~220ms live interim captions, instant cue triggers).',
        downloadCommand: 'python desktop/download-whisper-models.py',
        downloadUrl: 'https://huggingface.co/Systran/faster-whisper-base/tree/main',
        downloadLabel: 'Hugging Face (Base ~145 MB)',
        supportsDirectDownload: true,
        supportsUpload: true,
      },
      {
        id: 'faster-whisper-small',
        name: 'Faster-Whisper Small (CTranslate2)',
        version: 'small-int8/fp16',
        type: 'stt',
        runtime: 'CTranslate2 / Python Sidecar (ws://127.0.0.1:8765)',
        storageLocation: smallInfo.dir || path.join('models', 'faster-whisper-small'),
        resolvedPath: smallInfo.dir || undefined,
        installedFilesCount: smallInfo.filesCount || undefined,
        installedSizeBytes: smallInfo.sizeBytes || undefined,
        hardwareRequirements: 'CPU 2–4 cores · ~480 MB disk · ~900 MB RAM',
        enabled: smallInfo.found,
        role: smallInfo.found ? 'secondary' : 'disabled',
        status: smallInfo.found ? 'ready' : 'not_installed',
        notes: 'Balanced speed & accuracy for mid-range laptops.',
        downloadUrl: 'https://huggingface.co/Systran/faster-whisper-small/tree/main',
        downloadLabel: 'Hugging Face (Small ~480 MB)',
        supportsDirectDownload: true,
        supportsUpload: true,
      },
      {
        id: 'faster-whisper-large-v3-turbo',
        name: 'Faster-Whisper Large-v3-Turbo (CTranslate2)',
        version: 'large-v3-turbo',
        type: 'stt',
        runtime: 'CTranslate2 / Python Sidecar (ws://127.0.0.1:8765)',
        storageLocation: turboInfo.dir || path.join('models', 'faster-whisper-large-v3-turbo'),
        resolvedPath: turboInfo.dir || undefined,
        installedFilesCount: turboInfo.filesCount || undefined,
        installedSizeBytes: turboInfo.sizeBytes || undefined,
        hardwareRequirements: 'CPU 4+ cores or CUDA GPU · ~1.62 GB disk · ~2.2 GB RAM',
        enabled: true,
        role: 'background',
        status: turboInfo.found ? 'ready' : 'not_installed',
        notes: '99-language accent-sensitive model tuned for Nigerian/African accents & biblical vocabulary.',
        downloadCommand: 'python desktop/download-whisper-models.py',
        downloadUrl: 'https://huggingface.co/mobiuslabsgmbh/faster-whisper-large-v3-turbo/tree/main',
        downloadLabel: 'Hugging Face (Large-v3-Turbo ~1.6 GB)',
        supportsDirectDownload: true,
        supportsUpload: true,
      },
      {
        id: 'faster-whisper-medium',
        name: 'Faster-Whisper Medium (Backup)',
        version: 'medium',
        type: 'stt',
        runtime: 'CTranslate2 / Python Sidecar',
        storageLocation: mediumInfo.dir || path.join('models', 'faster-whisper-medium'),
        resolvedPath: mediumInfo.dir || undefined,
        installedFilesCount: mediumInfo.filesCount || undefined,
        installedSizeBytes: mediumInfo.sizeBytes || undefined,
        hardwareRequirements: 'CPU 4+ cores · ~1.5 GB disk · ~2.0 GB RAM',
        enabled: mediumInfo.found,
        role: mediumInfo.found ? 'secondary' : 'disabled',
        status: mediumInfo.found ? 'ready' : 'not_installed',
        notes: 'Automatic fallback if Large-v3-Turbo mirror is unavailable or fails.',
        downloadCommand: 'python desktop/download-whisper-models.py',
        downloadUrl: 'https://huggingface.co/Systran/faster-whisper-medium/tree/main',
        downloadLabel: 'Hugging Face (Medium ~1.5 GB)',
        supportsDirectDownload: true,
        supportsUpload: true,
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
        notes: 'Always-warm instant offline failover STT engine with zero download required.',
      },
      {
        id: 'whisper-cpp-standby',
        name: 'Whisper.cpp (GGML Optional Backend)',
        version: 'ggml-base/small/medium',
        type: 'stt',
        runtime: 'whisper.cpp local binary',
        storageLocation: whisperCppInfo.dir || path.join('models', 'whisper-cpp'),
        resolvedPath: whisperCppInfo.dir || undefined,
        installedFilesCount: whisperCppInfo.filesCount || undefined,
        installedSizeBytes: whisperCppInfo.sizeBytes || undefined,
        hardwareRequirements: 'CPU AVX2 or Vulkan/Metal · 140 MB–1.5 GB disk',
        enabled: whisperCppInfo.found,
        role: whisperCppInfo.found ? 'secondary' : 'disabled',
        status: whisperCppInfo.found ? 'ready' : 'not_installed',
        notes: 'Optional independent C++ Whisper GGML inference backend.',
        downloadUrl: 'https://huggingface.co/ggerganov/whisper.cpp/tree/main',
        downloadLabel: 'Hugging Face (GGML .bin)',
        supportsDirectDownload: true,
        supportsUpload: true,
      },
      {
        id: 'vosk-lightweight-stt',
        name: 'Vosk Offline Speech (Lightweight Fallback)',
        version: 'vosk-model-small-en',
        type: 'stt',
        runtime: 'Vosk / Kaldi',
        storageLocation: voskInfo.dir || path.join('models', 'vosk'),
        resolvedPath: voskInfo.dir || undefined,
        installedFilesCount: voskInfo.filesCount || undefined,
        installedSizeBytes: voskInfo.sizeBytes || undefined,
        hardwareRequirements: 'CPU 1+ core · ~40 MB disk · ~120 MB RAM',
        enabled: voskInfo.found,
        role: voskInfo.found ? 'secondary' : 'disabled',
        status: voskInfo.found ? 'ready' : 'not_installed',
        notes: 'Ultra-low-resource CPU fallback for older church laptops.',
        downloadUrl: 'https://alphacephei.com/vosk/models',
        downloadLabel: 'Vosk Models (.zip)',
        supportsUpload: true,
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
        downloadUrl: 'https://ollama.com/library/qwen2.5',
        downloadLabel: 'Ollama Qwen2.5',
        supportsUpload: true,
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
        downloadUrl: 'https://ollama.com/library/llama3.2',
        downloadLabel: 'Ollama Llama 3.2',
        supportsUpload: true,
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
        downloadUrl: 'https://ollama.com/library/gemma3',
        downloadLabel: 'Ollama Gemma 3',
        supportsUpload: true,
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
        downloadUrl: 'https://github.com/lllyasviel/stable-diffusion-webui-forge/releases',
        downloadLabel: 'Download SD Forge',
        supportsUpload: true,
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
    const customEnriched = this.overrides.customModels.map((c) => {
      const folderInfo = resolveModelFolderInfo(c.id);
      return {
        ...c,
        isCustom: true,
        supportsUpload: true,
        resolvedPath: folderInfo.dir || c.resolvedPath,
        installedFilesCount: folderInfo.filesCount || c.installedFilesCount,
        installedSizeBytes: folderInfo.sizeBytes || c.installedSizeBytes,
        status: folderInfo.found ? ('ready' as OfflineModelStatus) : c.status,
      };
    });
    const merged = [...base, ...customEnriched].map((entry) => {
      const ov = this.overrides.models[entry.id];
      const runtimeSt = this.liveStatus.get(entry.id);
      const dl = this.activeDownloads.get(entry.id);
      const effectiveStatus: OfflineModelStatus =
        dl?.status === 'downloading'
          ? 'loading'
          : runtimeSt || entry.status;
      return {
        ...entry,
        enabled: typeof ov?.enabled === 'boolean' ? ov.enabled : entry.enabled,
        role: ov?.role && VALID_ROLES.has(ov.role) ? ov.role : entry.role,
        status: effectiveStatus,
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

    const id =
      typeof entry.id === 'string' && sanitizeModelSlotId(entry.id)
        ? sanitizeModelSlotId(entry.id)
        : `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 36)}-${Date.now().toString(36)}`;
    const record: OfflineModelRegistryEntry = {
      id,
      name,
      version: typeof entry.version === 'string' ? entry.version.trim().slice(0, 40) : 'custom',
      type: entry.type,
      runtime: runtime || 'Local Offline Model',
      storageLocation: storageLocation || path.join('models', id),
      hardwareRequirements:
        typeof entry.hardwareRequirements === 'string'
          ? entry.hardwareRequirements.trim().slice(0, 100)
          : 'User-uploaded offline model',
      enabled: entry.enabled !== false,
      role: entry.role && VALID_ROLES.has(entry.role) ? entry.role : 'secondary',
      status: 'ready',
      notes: typeof entry.notes === 'string' ? entry.notes.trim().slice(0, 240) : undefined,
      downloadUrl: typeof entry.downloadUrl === 'string' ? entry.downloadUrl.trim().slice(0, 240) : undefined,
      supportsUpload: true,
      isCustom: true,
    };
    this.overrides.customModels = this.overrides.customModels.filter((m) => m.id !== id);
    this.overrides.customModels.push(record);
    saveOverrides(this.overrides);
    return record;
  }

  deleteCustomModel(id: string): boolean {
    const cleanId = sanitizeModelSlotId(id);
    if (!cleanId) return false;
    const before = this.overrides.customModels.length;
    this.overrides.customModels = this.overrides.customModels.filter((m) => m.id !== cleanId);
    delete this.overrides.models[cleanId];
    this.liveStatus.delete(cleanId);
    this.activeDownloads.delete(cleanId);
    const dir = getWritableModelDir(cleanId);
    if (dir && fs.existsSync(dir)) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // ignore cleanup failure
      }
    }
    if (this.overrides.customModels.length !== before) {
      saveOverrides(this.overrides);
      return true;
    }
    return false;
  }
}

export const offlineModelRegistry = new OfflineModelRegistry();
