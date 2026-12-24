import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { DATA_DIR } from './data/persistence.ts';

export type BuiltinWhisperModelKey = 'builtin-whisper-tiny-en' | 'builtin-whisper-base-en';

export interface ServerWhisperStatus {
  status: 'idle' | 'loading' | 'ready' | 'error';
  modelKey: BuiltinWhisperModelKey;
  device: 'native';
  cachedOnDisk: boolean;
  progressPercent: number;
  detail: string;
  error: string | null;
}

const USER_WHISPER_CACHE_DIR = path.join(DATA_DIR, 'whisper-models');

function getModuleDir(): string {
  try {
    return path.dirname(fileURLToPath(import.meta.url));
  } catch {
    return process.cwd();
  }
}

/**
 * Candidate directories where pre-bundled or user-cached Whisper ONNX models may live.
 * On installed Windows desktop builds, DATA_DIR points to %APPDATA%\GLORYFLOW AI (writable,
 * empty on fresh install), while the pre-attached offline models live inside the app install
 * folder at resources/app/data/whisper-models. Checking all candidates ensures 100% offline
 * loading immediately after installation with zero internet calls.
 */
function getWhisperSearchDirs(): string[] {
  const moduleDir = getModuleDir();
  const rawCandidates = [
    USER_WHISPER_CACHE_DIR,
    path.resolve(process.cwd(), 'data', 'whisper-models'),
    path.resolve(moduleDir, '..', 'data', 'whisper-models'),
    path.resolve(moduleDir, '..', '..', 'data', 'whisper-models'),
    process.env.GLORYFLOW_RESOURCES_DIR
      ? path.resolve(process.env.GLORYFLOW_RESOURCES_DIR, 'app', 'data', 'whisper-models')
      : null,
    process.env.GLORYFLOW_RESOURCES_DIR
      ? path.resolve(process.env.GLORYFLOW_RESOURCES_DIR, 'data', 'whisper-models')
      : null,
  ];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const dir of rawCandidates) {
    if (!dir) continue;
    const norm = path.resolve(dir);
    if (!seen.has(norm)) {
      seen.add(norm);
      unique.push(norm);
    }
  }
  return unique;
}

try {
  if (!fs.existsSync(USER_WHISPER_CACHE_DIR)) {
    fs.mkdirSync(USER_WHISPER_CACHE_DIR, { recursive: true });
  }
} catch {
  // ignore mkdir errors
}

type TransformersSdk = typeof import('@huggingface/transformers');
let cachedTransformersSdkPromise: Promise<TransformersSdk> | null = null;
// Serialize pipeline() initialization so global sdk.env.localModelPath / allowRemoteModels never race
let pipelineInitChain: Promise<unknown> = Promise.resolve();

/**
 * Lazy-load @huggingface/transformers on demand so the Express server boots instantly
 * and never crashes at startup (ERR_MODULE_NOT_FOUND) if native ONNX libraries are absent.
 */
async function loadTransformersSdk(): Promise<TransformersSdk> {
  if (!cachedTransformersSdkPromise) {
    cachedTransformersSdkPromise = import('@huggingface/transformers')
      .then((sdk) => {
        sdk.env.cacheDir = USER_WHISPER_CACHE_DIR;
        sdk.env.allowLocalModels = true;
        sdk.env.allowRemoteModels = true;
        return sdk;
      })
      .catch((err) => {
        cachedTransformersSdkPromise = null;
        throw err;
      });
  }
  return cachedTransformersSdkPromise;
}

const MODEL_REPO_MAP: Record<BuiltinWhisperModelKey, string> = {
  'builtin-whisper-tiny-en': 'onnx-community/whisper-tiny.en',
  'builtin-whisper-base-en': 'onnx-community/whisper-base.en',
};

const HALLUCINATION_PATTERNS: RegExp[] = [
  /^\[.*\]$/,
  /^\(.*\)$/,
  /^thank you\.?$/i,
  /^thanks for watching\.?$/i,
  /^you$/i,
  /^\.+$/,
  /^bye\.?$/i,
  /^music\.?$/i,
  /^applause\.?$/i,
];

function cleanWhisperText(raw: string): string {
  const cleaned = (raw || '')
    .replace(/\[(?:BLANK_AUDIO|MUSIC|APPLAUSE|LAUGHTER|SILENCE|INAUDIBLE|NOISE|SOUND)[^\]]*\]/gi, ' ')
    .replace(/\((?:music|applause|laughter|silence|inaudible|singing)[^)]*\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  for (const re of HALLUCINATION_PATTERNS) {
    if (re.test(cleaned)) return '';
  }
  return cleaned;
}

export function normalizeBuiltinWhisperKey(raw?: string | null): BuiltinWhisperModelKey {
  return raw === 'builtin-whisper-base-en' ? 'builtin-whisper-base-en' : 'builtin-whisper-tiny-en';
}

function hasCompleteLocalModelInDir(baseDir: string, modelKey: BuiltinWhisperModelKey): boolean {
  try {
    const repoParts = MODEL_REPO_MAP[modelKey].split('/');
    const modelDir = path.join(baseDir, ...repoParts);
    const onnxDir = path.join(modelDir, 'onnx');
    if (!fs.existsSync(modelDir) || !fs.existsSync(onnxDir)) return false;
    if (!fs.existsSync(path.join(modelDir, 'config.json'))) return false;
    const hasTokenizer =
      fs.existsSync(path.join(modelDir, 'tokenizer.json')) ||
      fs.existsSync(path.join(modelDir, 'tokenizer_config.json'));
    if (!hasTokenizer) return false;
    const onnxFiles = fs.readdirSync(onnxDir).filter((f) => f.endsWith('.onnx'));
    const hasEncoder = onnxFiles.some((f) => f.startsWith('encoder'));
    const hasDecoder = onnxFiles.some((f) => f.startsWith('decoder'));
    return hasEncoder && hasDecoder;
  } catch {
    return false;
  }
}

export function findLocalWhisperBaseDir(modelKey: BuiltinWhisperModelKey): string | null {
  for (const dir of getWhisperSearchDirs()) {
    if (hasCompleteLocalModelInDir(dir, modelKey)) {
      return dir;
    }
  }
  return null;
}

export function isModelCachedOnDisk(modelKey: BuiltinWhisperModelKey): boolean {
  return findLocalWhisperBaseDir(modelKey) !== null;
}

function formatFriendlyWhisperError(rawMsg: string, hadLocalFiles: boolean): string {
  const lower = (rawMsg || '').toLowerCase();
  if (
    lower.includes('fetch failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('enotfound') ||
    lower.includes('eai_again') ||
    lower.includes('etimedout') ||
    lower.includes('econnrefused') ||
    lower.includes('network')
  ) {
    if (hadLocalFiles) {
      return 'Bundled Whisper files were incomplete and could not connect online to repair them. Connect once to internet or reinstall the latest build.';
    }
    return 'Offline Whisper weights are not cached locally yet and Hugging Face could not be reached. Connect to the internet once (~40 MB) or install the latest desktop build with bundled models.';
  }
  return rawMsg || 'Unable to initialize offline Whisper engine.';
}

const loadedPipelines = new Map<BuiltinWhisperModelKey, AutomaticSpeechRecognitionPipeline>();
const loadingPromises = new Map<BuiltinWhisperModelKey, Promise<AutomaticSpeechRecognitionPipeline>>();
const inferenceChains = new Map<BuiltinWhisperModelKey, Promise<unknown>>();

const statusByModel = new Map<BuiltinWhisperModelKey, ServerWhisperStatus>();

function getOrInitStatus(modelKey: BuiltinWhisperModelKey): ServerWhisperStatus {
  const existing = statusByModel.get(modelKey);
  if (existing) {
    return {
      ...existing,
      cachedOnDisk: loadedPipelines.has(modelKey) || isModelCachedOnDisk(modelKey),
    };
  }
  const cached = isModelCachedOnDisk(modelKey);
  const label =
    modelKey === 'builtin-whisper-base-en' ? 'OpenAI Whisper Base EN' : 'OpenAI Whisper Tiny EN';
  return {
    status: loadedPipelines.has(modelKey) ? 'ready' : 'idle',
    modelKey,
    device: 'native',
    cachedOnDisk: cached,
    progressPercent: loadedPipelines.has(modelKey) ? 100 : 0,
    detail: loadedPipelines.has(modelKey)
      ? `${label} ready offline (Local Native CPU)`
      : cached
      ? `${label} bundled offline — instant startup`
      : `${label} downloads once and caches permanently on disk`,
    error: null,
  };
}

export function getOfflineWhisperStatus(rawKey?: string | null): ServerWhisperStatus {
  return getOrInitStatus(normalizeBuiltinWhisperKey(rawKey));
}

async function createPipelineSerialized(
  repoId: string,
  opts: {
    localBaseDir: string | null;
    localOnly: boolean;
    onProgress?: (info: {
      status?: string;
      file?: string;
      progress?: number;
      loaded?: number;
      total?: number;
    }) => void;
  }
): Promise<AutomaticSpeechRecognitionPipeline> {
  const run = pipelineInitChain
    .catch(() => {})
    .then(async () => {
      const sdk = await loadTransformersSdk();
      sdk.env.cacheDir = USER_WHISPER_CACHE_DIR;
      sdk.env.localModelPath = opts.localBaseDir || USER_WHISPER_CACHE_DIR;
      sdk.env.allowLocalModels = true;
      sdk.env.allowRemoteModels = !opts.localOnly;

      const pipeFn = sdk.pipeline as unknown as (
        task: string,
        model: string,
        options: Record<string, unknown>
      ) => Promise<AutomaticSpeechRecognitionPipeline>;

      return pipeFn('automatic-speech-recognition', repoId, {
        dtype: 'q8',
        local_files_only: opts.localOnly,
        ...(opts.onProgress ? { progress_callback: opts.onProgress } : {}),
      });
    });

  pipelineInitChain = run;
  return run;
}

export async function ensureOfflineWhisperModel(
  rawKey?: string | null
): Promise<AutomaticSpeechRecognitionPipeline> {
  const modelKey = normalizeBuiltinWhisperKey(rawKey);
  const ready = loadedPipelines.get(modelKey);
  if (ready) {
    statusByModel.set(modelKey, {
      status: 'ready',
      modelKey,
      device: 'native',
      cachedOnDisk: true,
      progressPercent: 100,
      detail: `${
        modelKey === 'builtin-whisper-base-en' ? 'OpenAI Whisper Base EN' : 'OpenAI Whisper Tiny EN'
      } ready offline (Local Native CPU)`,
      error: null,
    });
    return ready;
  }

  const inflight = loadingPromises.get(modelKey);
  if (inflight) return inflight;

  const repoId = MODEL_REPO_MAP[modelKey];
  const label =
    modelKey === 'builtin-whisper-base-en' ? 'OpenAI Whisper Base EN' : 'OpenAI Whisper Tiny EN';
  const localBaseDir = findLocalWhisperBaseDir(modelKey);
  const alreadyOnDisk = localBaseDir !== null;

  statusByModel.set(modelKey, {
    status: 'loading',
    modelKey,
    device: 'native',
    cachedOnDisk: alreadyOnDisk,
    progressPercent: alreadyOnDisk ? 70 : 2,
    detail: alreadyOnDisk
      ? `Loading bundled ${label} from local disk…`
      : `First-time download of ${label} (saved permanently for offline use)…`,
    error: null,
  });

  const fileProgress = new Map<string, { loaded: number; total: number }>();

  const handleProgress = (info: {
    status?: string;
    file?: string;
    progress?: number;
    loaded?: number;
    total?: number;
  }) => {
    if (
      info.file &&
      typeof info.loaded === 'number' &&
      typeof info.total === 'number' &&
      info.total > 0
    ) {
      fileProgress.set(info.file, { loaded: info.loaded, total: info.total });
      let sumLoaded = 0;
      let sumTotal = 0;
      for (const entry of fileProgress.values()) {
        sumLoaded += entry.loaded;
        sumTotal += entry.total;
      }
      const pct =
        sumTotal > 0
          ? Math.min(96, Math.round((sumLoaded / sumTotal) * 100))
          : Math.round(info.progress || 0);
      statusByModel.set(modelKey, {
        status: 'loading',
        modelKey,
        device: 'native',
        cachedOnDisk: false,
        progressPercent: pct,
        detail: `One-time download: ${info.file.split('/').pop() || 'Whisper weights'} (${pct}%)…`,
        error: null,
      });
    } else if (typeof info.progress === 'number') {
      const pct = Math.min(96, Math.round(info.progress));
      statusByModel.set(modelKey, {
        status: 'loading',
        modelKey,
        device: 'native',
        cachedOnDisk: false,
        progressPercent: pct,
        detail: `One-time download of ${label} (${pct}%)…`,
        error: null,
      });
    }
  };

  const loadTask = (async () => {
    try {
      const pipe = await createPipelineSerialized(repoId, {
        localBaseDir,
        localOnly: alreadyOnDisk,
        onProgress: alreadyOnDisk ? undefined : handleProgress,
      });

      statusByModel.set(modelKey, {
        status: 'loading',
        modelKey,
        device: 'native',
        cachedOnDisk: true,
        progressPercent: 98,
        detail: `Warming ${label} native engine…`,
        error: null,
      });

      // Warm up ONNX native CPU graph so the very first spoken sentence runs at full speed
      await pipe(new Float32Array(4000), {
        return_timestamps: false,
        max_new_tokens: 4,
        num_beams: 1,
        do_sample: false,
      });

      loadedPipelines.set(modelKey, pipe);
      statusByModel.set(modelKey, {
        status: 'ready',
        modelKey,
        device: 'native',
        cachedOnDisk: true,
        progressPercent: 100,
        detail: `${label} ready offline (Local Native CPU · Cached)`,
        error: null,
      });
      return pipe;
    } catch (firstErr) {
      // If local_files_only failed due to an incomplete prior cache, retry once with remote fetch enabled
      if (alreadyOnDisk) {
        try {
          const pipe = await createPipelineSerialized(repoId, {
            localBaseDir: USER_WHISPER_CACHE_DIR,
            localOnly: false,
            onProgress: handleProgress,
          });
          await pipe(new Float32Array(4000), {
            return_timestamps: false,
            max_new_tokens: 4,
            num_beams: 1,
            do_sample: false,
          });
          loadedPipelines.set(modelKey, pipe);
          statusByModel.set(modelKey, {
            status: 'ready',
            modelKey,
            device: 'native',
            cachedOnDisk: true,
            progressPercent: 100,
            detail: `${label} ready offline (Local Native CPU · Cached)`,
            error: null,
          });
          return pipe;
        } catch (retryErr) {
          const rawMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          const friendly = formatFriendlyWhisperError(rawMsg, true);
          statusByModel.set(modelKey, {
            status: 'error',
            modelKey,
            device: 'native',
            cachedOnDisk: isModelCachedOnDisk(modelKey),
            progressPercent: 0,
            detail: `Offline Whisper load failed: ${friendly}`,
            error: friendly,
          });
          throw retryErr;
        }
      }
      const rawMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      const friendly = formatFriendlyWhisperError(rawMsg, false);
      statusByModel.set(modelKey, {
        status: 'error',
        modelKey,
        device: 'native',
        cachedOnDisk: isModelCachedOnDisk(modelKey),
        progressPercent: 0,
        detail: `Offline Whisper load failed: ${friendly}`,
        error: friendly,
      });
      throw firstErr;
    } finally {
      loadingPromises.delete(modelKey);
    }
  })();

  loadingPromises.set(modelKey, loadTask);
  return loadTask;
}

export function triggerOfflineWhisperPreload(rawKey?: string | null): ServerWhisperStatus {
  const modelKey = normalizeBuiltinWhisperKey(rawKey);
  if (!loadedPipelines.has(modelKey) && !loadingPromises.has(modelKey)) {
    void ensureOfflineWhisperModel(modelKey).catch(() => {});
  }
  return getOrInitStatus(modelKey);
}

export async function transcribeOfflineWhisperPcm16(
  pcm16Buffer: Buffer,
  rawKey?: string | null
): Promise<{ text: string; latencyMs: number; device: 'native'; modelKey: BuiltinWhisperModelKey }> {
  const modelKey = normalizeBuiltinWhisperKey(rawKey);
  const pipe = await ensureOfflineWhisperModel(modelKey);

  const sampleCount = Math.floor(pcm16Buffer.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = pcm16Buffer.readInt16LE(i * 2) / 32768;
  }

  const prevChain = inferenceChains.get(modelKey) || Promise.resolve();
  const runPromise = prevChain
    .catch(() => {})
    .then(async () => {
      const started = Date.now();
      const output = await (pipe as unknown as (
        audio: Float32Array,
        opts: Record<string, unknown>
      ) => Promise<unknown>)(float32, {
        return_timestamps: false,
        max_new_tokens: 48,
        num_beams: 1,
        do_sample: false,
        temperature: 0,
      });
      const rawText = Array.isArray(output)
        ? output.map((o) => (o as { text?: string })?.text || '').join(' ')
        : (output as { text?: string })?.text || '';
      const text = cleanWhisperText(rawText);
      const latencyMs = Date.now() - started;
      return { text, latencyMs, device: 'native' as const, modelKey };
    });

  inferenceChains.set(modelKey, runPromise);
  return runPromise;
}
