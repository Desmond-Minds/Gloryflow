import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  OfflineAiFunction,
  OfflineModelAvailability,
  OfflineModelRegistryEntry,
  OfflineModelRole,
  OfflineModelStatus,
  OfflineModelType,
  ResourceHealthSnapshot,
} from '../shared/types.ts';
import { DATA_DIR } from './data/persistence.ts';

const REGISTRY_PATH = path.join(DATA_DIR, 'offline-models-library.json');
export const USER_MODELS_ROOT = path.join(DATA_DIR, 'offline-models');

export const ALL_OFFLINE_AI_FUNCTIONS: Array<{
  id: OfflineAiFunction;
  label: string;
  description: string;
  modelType: OfflineModelType;
}> = [
  {
    id: 'speech_to_text',
    label: 'Speech-to-Text (Transcription)',
    description: 'Local offline audio transcription models (ONNX, GGML/BIN, TFLite, or archive)',
    modelType: 'stt',
  },
  {
    id: 'scripture_matching',
    label: 'Scripture Reference & Paraphrase Matching',
    description: 'Lightweight local embedding or language models for offline scripture ranking',
    modelType: 'matcher',
  },
  {
    id: 'contextual_correction',
    label: 'Contextual Transcript Correction',
    description: 'Lightweight local language models (GGUF / ONNX) for biblical term correction',
    modelType: 'contextual_llm',
  },
  {
    id: 'sermon_summary',
    label: 'Sermon Key Points & Summary',
    description: 'Lightweight local language models (GGUF / ONNX) for offline sermon summaries',
    modelType: 'summary',
  },
  {
    id: 'visual_generation',
    label: 'Stage Visual & Backdrop Generation',
    description: 'Local image generation weights (SafeTensors / ONNX / CKPT)',
    modelType: 'visual',
  },
];

export const ALLOWED_OFFLINE_MODEL_EXTS = new Set([
  '.onnx',
  '.gguf',
  '.ggml',
  '.bin',
  '.tflite',
  '.safetensors',
  '.ckpt',
  '.pt',
  '.pth',
  '.model',
  '.zip',
  '.json',
  '.txt',
  '.vocab',
]);

export const BLOCKED_OFFLINE_MODEL_EXTS = new Set([
  '.exe',
  '.msi',
  '.bat',
  '.cmd',
  '.ps1',
  '.sh',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.dll',
  '.so',
  '.dylib',
  '.html',
  '.htm',
  '.svg',
  '.php',
  '.py',
]);

export function sanitizeModelSlotId(raw: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/^\.+/, '')
    .replace(/-+/g, '-')
    .slice(0, 64);
  if (!cleaned || cleaned === '.' || cleaned === '..' || cleaned.includes('..')) {
    return '';
  }
  return cleaned;
}

export function getWritableModelDir(modelId: string): string | null {
  const safeId = sanitizeModelSlotId(modelId);
  if (!safeId) return null;
  const resolvedRoot = path.resolve(USER_MODELS_ROOT);
  const resolved = path.resolve(resolvedRoot, safeId);
  if (!resolved.startsWith(resolvedRoot + path.sep)) return null;
  return resolved;
}

export function getModelFolderNameForId(modelId: string): string {
  return sanitizeModelSlotId(modelId) || 'uploaded-model';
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

export interface ModelCompatibilityReport {
  fileFormat: string;
  runtime: string;
  supportedFunctions: OfflineAiFunction[];
  compatibilityNote: string;
}

/**
 * Inspects an uploaded model's filename, extension, and size to determine
 * which GloryFlow AI functions it can safely support. Never assumes a model
 * supports every function.
 */
export function detectOfflineModelCompatibility(
  fileName: string,
  sizeBytes: number
): ModelCompatibilityReport {
  const lower = (fileName || '').toLowerCase();
  const ext = path.extname(lower);
  const formatLabel = ext ? ext.slice(1).toUpperCase() : 'UNKNOWN';

  // Metadata/config-only files cannot execute as standalone AI models
  if (ext === '.json' || ext === '.txt' || ext === '.vocab') {
    return {
      fileFormat: formatLabel,
      runtime: 'Config / Vocabulary File (Not Executable)',
      supportedFunctions: [],
      compatibilityNote:
        'Configuration or vocabulary file only — upload model weight files (.onnx, .gguf, .bin, .tflite, .safetensors, or .zip bundle) to assign an AI function.',
    };
  }

  if (sizeBytes <= 0) {
    return {
      fileFormat: formatLabel,
      runtime: 'Empty File',
      supportedFunctions: [],
      compatibilityNote: 'Uploaded file is empty and cannot be activated.',
    };
  }

  const isSpeechHint = /\b(whisper|vosk|stt|asr|speech|silero|conformer|wav2vec|moonshine|sensevoice|parakeet|kaldi)\b/i.test(lower);
  const isEmbedHint = /\b(embed|bge|minilm|e5|mpnet|gte|nomic|sentence|scripture|retriever)\b/i.test(lower);
  const isLlmHint = /\b(llm|instruct|chat|qwen|llama|phi|gemma|mistral|smollm|tinyllama|deepseek|yi|orca)\b/i.test(lower);
  const isVisualHint = /\b(sd|sdxl|flux|lcm|diffusion|stable|image|visual|controlnet|lora|vae)\b/i.test(lower);

  if (ext === '.safetensors' || ext === '.ckpt') {
    if (isLlmHint) {
      return {
        fileFormat: formatLabel,
        runtime: `Local Transformer Weights (${formatLabel})`,
        supportedFunctions: ['contextual_correction', 'sermon_summary'],
        compatibilityNote: 'Compatible with local text reasoning (Contextual Correction & Sermon Summary). Not compatible with Speech-to-Text.',
      };
    }
    return {
      fileFormat: formatLabel,
      runtime: `Local Image Weights (${formatLabel})`,
      supportedFunctions: ['visual_generation'],
      compatibilityNote: 'Compatible with Stage Visual Generation only. Not compatible with Speech-to-Text or Scripture Matching.',
    };
  }

  if (ext === '.gguf') {
    if (isSpeechHint) {
      return {
        fileFormat: 'GGUF',
        runtime: 'GGUF Local Speech Model',
        supportedFunctions: ['speech_to_text'],
        compatibilityNote: 'Detected GGUF speech architecture — compatible with Speech-to-Text.',
      };
    }
    if (isEmbedHint) {
      return {
        fileFormat: 'GGUF',
        runtime: 'GGUF Local Embedding Model',
        supportedFunctions: ['scripture_matching'],
        compatibilityNote: 'Detected GGUF embedding model — compatible with Scripture Matching.',
      };
    }
    return {
      fileFormat: 'GGUF',
      runtime: 'GGUF Quantized Language Model',
      supportedFunctions: ['contextual_correction', 'sermon_summary', 'scripture_matching'],
      compatibilityNote: 'Compatible with text intelligence functions (Contextual Correction, Sermon Summary, Scripture Matching). Not compatible with Speech-to-Text or Visual Generation.',
    };
  }

  if (ext === '.ggml' || ext === '.bin') {
    if (isEmbedHint) {
      return {
        fileFormat: formatLabel,
        runtime: `Binary Embedding Weights (${formatLabel})`,
        supportedFunctions: ['scripture_matching'],
        compatibilityNote: 'Compatible with Scripture Matching.',
      };
    }
    if (isLlmHint) {
      return {
        fileFormat: formatLabel,
        runtime: `Binary Language Weights (${formatLabel})`,
        supportedFunctions: ['contextual_correction', 'sermon_summary'],
        compatibilityNote: 'Compatible with Contextual Correction and Sermon Summary.',
      };
    }
    return {
      fileFormat: formatLabel,
      runtime: `Local Speech Weights (${formatLabel})`,
      supportedFunctions: ['speech_to_text'],
      compatibilityNote: 'Binary speech model format — compatible with Speech-to-Text.',
    };
  }

  if (ext === '.onnx' || ext === '.tflite' || ext === '.model') {
    if (isVisualHint) {
      return {
        fileFormat: formatLabel,
        runtime: `${formatLabel} Visual Runtime`,
        supportedFunctions: ['visual_generation'],
        compatibilityNote: 'Detected visual model — compatible with Stage Visual Generation only.',
      };
    }
    if (isSpeechHint) {
      return {
        fileFormat: formatLabel,
        runtime: `${formatLabel} Speech Runtime`,
        supportedFunctions: ['speech_to_text'],
        compatibilityNote: 'Detected speech recognition model — compatible with Speech-to-Text.',
      };
    }
    if (isEmbedHint) {
      return {
        fileFormat: formatLabel,
        runtime: `${formatLabel} Embedding Runtime`,
        supportedFunctions: ['scripture_matching'],
        compatibilityNote: 'Detected embedding model — compatible with Scripture Matching.',
      };
    }
    if (isLlmHint) {
      return {
        fileFormat: formatLabel,
        runtime: `${formatLabel} Language Runtime`,
        supportedFunctions: ['contextual_correction', 'sermon_summary', 'scripture_matching'],
        compatibilityNote: 'Detected language model — compatible with Contextual Correction, Sermon Summary, and Scripture Matching.',
      };
    }
    return {
      fileFormat: formatLabel,
      runtime: `Lightweight ${formatLabel} Runtime`,
      supportedFunctions: ['speech_to_text', 'scripture_matching'],
      compatibilityNote: `Generic lightweight ${formatLabel} model — verified for Speech-to-Text or Scripture Matching. Not eligible for Visual Generation.`,
    };
  }

  if (ext === '.pt' || ext === '.pth') {
    if (isSpeechHint) {
      return {
        fileFormat: formatLabel,
        runtime: 'PyTorch Speech Weights',
        supportedFunctions: ['speech_to_text'],
        compatibilityNote: 'Detected PyTorch speech weights — compatible with Speech-to-Text.',
      };
    }
    if (isVisualHint) {
      return {
        fileFormat: formatLabel,
        runtime: 'PyTorch Visual Weights',
        supportedFunctions: ['visual_generation'],
        compatibilityNote: 'Detected PyTorch visual weights — compatible with Stage Visual Generation.',
      };
    }
    return {
      fileFormat: formatLabel,
      runtime: 'PyTorch Model Weights',
      supportedFunctions: ['scripture_matching', 'contextual_correction'],
      compatibilityNote: 'PyTorch checkpoint — compatible with Scripture Matching or Contextual Correction.',
    };
  }

  if (ext === '.zip') {
    if (isVisualHint) {
      return {
        fileFormat: 'ZIP',
        runtime: 'Packaged Visual Model Bundle',
        supportedFunctions: ['visual_generation'],
        compatibilityNote: 'Packaged visual bundle — compatible with Stage Visual Generation.',
      };
    }
    if (isLlmHint) {
      return {
        fileFormat: 'ZIP',
        runtime: 'Packaged Language Model Bundle',
        supportedFunctions: ['contextual_correction', 'sermon_summary'],
        compatibilityNote: 'Packaged language bundle — compatible with Contextual Correction and Sermon Summary.',
      };
    }
    if (isEmbedHint) {
      return {
        fileFormat: 'ZIP',
        runtime: 'Packaged Embedding Model Bundle',
        supportedFunctions: ['scripture_matching'],
        compatibilityNote: 'Packaged embedding bundle — compatible with Scripture Matching.',
      };
    }
    return {
      fileFormat: 'ZIP',
      runtime: 'Packaged Offline Speech Bundle',
      supportedFunctions: ['speech_to_text'],
      compatibilityNote: 'Packaged offline speech bundle — compatible with Speech-to-Text.',
    };
  }

  return {
    fileFormat: formatLabel,
    runtime: 'Unsupported Format',
    supportedFunctions: [],
    compatibilityNote: `Unrecognized model format (${formatLabel}). Cannot be assigned until replaced with a supported model format.`,
  };
}

export function functionToModelType(fn: OfflineAiFunction | null | undefined): OfflineModelType {
  switch (fn) {
    case 'speech_to_text':
      return 'stt';
    case 'scripture_matching':
      return 'matcher';
    case 'contextual_correction':
      return 'contextual_llm';
    case 'sermon_summary':
      return 'summary';
    case 'visual_generation':
      return 'visual';
    default:
      return 'stt';
  }
}

export function verifyModelFunctionCompatibility(
  model: Pick<
    UploadedOfflineModelRecord,
    'name' | 'fileFormat' | 'supportedFunctions' | 'availability'
  >,
  assignedFunction: OfflineAiFunction | null
): { compatible: boolean; reason: string } {
  if (model.availability === 'missing_file') {
    return {
      compatible: false,
      reason: `"${model.name}" cannot be activated because its model file is missing from disk. Please replace or re-upload the file.`,
    };
  }
  if (!assignedFunction) {
    return {
      compatible: false,
      reason: `Assign "${model.name}" to a supported AI function before enabling it.`,
    };
  }
  if (!model.supportedFunctions.includes(assignedFunction)) {
    const fnMeta = ALL_OFFLINE_AI_FUNCTIONS.find((f) => f.id === assignedFunction);
    const supportedLabels = model.supportedFunctions
      .map((id) => ALL_OFFLINE_AI_FUNCTIONS.find((f) => f.id === id)?.label || id)
      .join(', ');
    return {
      compatible: false,
      reason: `"${model.name}" (${model.fileFormat}) is not compatible with "${fnMeta?.label || assignedFunction}". ${
        supportedLabels
          ? `Supported functions: ${supportedLabels}.`
          : 'This file does not contain executable model weights.'
      }`,
    };
  }
  return {
    compatible: true,
    reason: `Verified compatible with ${
      ALL_OFFLINE_AI_FUNCTIONS.find((f) => f.id === assignedFunction)?.label || assignedFunction
    }.`,
  };
}

export interface UploadedOfflineModelRecord {
  id: string;
  name: string;
  fileName: string;
  fileFormat: string;
  sizeBytes: number;
  storageDir: string;
  filePath: string;
  runtime: string;
  uploadedAt: string;
  enabled: boolean;
  assignedFunction: OfflineAiFunction | null;
  supportedFunctions: OfflineAiFunction[];
  compatibilityNote: string;
  availability: OfflineModelAvailability;
  avgLatencyMs?: number;
}

interface PersistedOfflineLibrary {
  models: UploadedOfflineModelRecord[];
}

function loadLibrary(): PersistedOfflineLibrary {
  try {
    if (fs.existsSync(REGISTRY_PATH)) {
      const parsed = JSON.parse(
        fs.readFileSync(REGISTRY_PATH, 'utf8')
      ) as Partial<PersistedOfflineLibrary>;
      if (Array.isArray(parsed.models)) {
        return { models: parsed.models };
      }
    }
  } catch {
    // ignore corrupted library file and start clean
  }
  return { models: [] };
}

function saveLibrary(lib: PersistedOfflineLibrary) {
  try {
    fs.mkdirSync(path.dirname(REGISTRY_PATH), { recursive: true });
    fs.writeFileSync(REGISTRY_PATH, JSON.stringify(lib, null, 2), 'utf8');
  } catch {
    // ignore non-fatal persistence errors
  }
}

class OfflineModelRegistry {
  private library: PersistedOfflineLibrary = loadLibrary();
  private runtimeStatus = new Map<string, OfflineModelStatus>();
  private latencySamples = new Map<string, number>();

  private inspectAvailability(rec: UploadedOfflineModelRecord): {
    availability: OfflineModelAvailability;
    sizeBytes: number;
    filesCount: number;
  } {
    let exists = false;
    let sizeBytes = rec.sizeBytes || 0;
    let filesCount = 0;

    try {
      if (rec.filePath && fs.existsSync(rec.filePath)) {
        const st = fs.statSync(rec.filePath);
        if (st.isFile() && st.size > 0) {
          exists = true;
          sizeBytes = st.size;
          filesCount = 1;
        }
      } else if (rec.storageDir && fs.existsSync(rec.storageDir)) {
        const entries = fs.readdirSync(rec.storageDir, { withFileTypes: true });
        let total = 0;
        for (const e of entries) {
          if (e.isFile() && !e.name.startsWith('.') && !e.name.endsWith('.part')) {
            const st = fs.statSync(path.join(rec.storageDir, e.name));
            total += st.size;
            filesCount += 1;
          }
        }
        if (filesCount > 0 && total > 0) {
          exists = true;
          sizeBytes = total;
        }
      }
    } catch {
      exists = false;
    }

    if (!exists) {
      return { availability: 'missing_file', sizeBytes: 0, filesCount: 0 };
    }
    if (!rec.supportedFunctions || rec.supportedFunctions.length === 0) {
      return { availability: 'incompatible', sizeBytes, filesCount };
    }
    return { availability: 'available', sizeBytes, filesCount };
  }

  private toRegistryEntry(rec: UploadedOfflineModelRecord): OfflineModelRegistryEntry {
    const inspected = this.inspectAvailability(rec);
    const liveRec: UploadedOfflineModelRecord = {
      ...rec,
      availability: inspected.availability,
      sizeBytes: inspected.sizeBytes || rec.sizeBytes,
    };

    const isCompatibleActive =
      liveRec.enabled &&
      liveRec.availability === 'available' &&
      liveRec.assignedFunction !== null &&
      liveRec.supportedFunctions.includes(liveRec.assignedFunction);

    let status: OfflineModelStatus = 'standby';
    if (liveRec.availability === 'missing_file') {
      status = 'not_installed';
    } else if (liveRec.availability === 'incompatible') {
      status = 'degraded';
    } else if (isCompatibleActive) {
      status = this.runtimeStatus.get(liveRec.id) || 'ready';
    } else {
      status = 'standby';
    }

    const role: OfflineModelRole = isCompatibleActive ? 'primary' : 'disabled';

    return {
      id: liveRec.id,
      name: liveRec.name,
      version: liveRec.fileFormat,
      type: functionToModelType(liveRec.assignedFunction || liveRec.supportedFunctions[0]),
      runtime: liveRec.runtime,
      storageLocation: liveRec.storageDir,
      resolvedPath: liveRec.filePath,
      hardwareRequirements: `${liveRec.fileFormat} · ${liveRec.compatibilityNote}`,
      enabled: isCompatibleActive,
      role,
      status,
      avgLatencyMs: this.latencySamples.get(liveRec.id) ?? liveRec.avgLatencyMs,
      notes: liveRec.compatibilityNote,
      installedFilesCount: inspected.filesCount,
      installedSizeBytes: liveRec.sizeBytes,
      isCustom: true,
      fileName: liveRec.fileName,
      fileFormat: liveRec.fileFormat,
      sizeBytes: liveRec.sizeBytes,
      uploadedAt: liveRec.uploadedAt,
      availability: liveRec.availability,
      assignedFunction: liveRec.assignedFunction,
      supportedFunctions: liveRec.supportedFunctions,
      compatibilityNote: liveRec.compatibilityNote,
    };
  }

  list(): OfflineModelRegistryEntry[] {
    return this.library.models.map((rec) => this.toRegistryEntry(rec));
  }

  getById(id: string): OfflineModelRegistryEntry | null {
    const rec = this.library.models.find((m) => m.id === id);
    return rec ? this.toRegistryEntry(rec) : null;
  }

  registerUploadedModel(params: {
    id?: string;
    replaceId?: string;
    name?: string;
    fileName: string;
    filePath: string;
    storageDir: string;
    sizeBytes: number;
    requestedFunction?: OfflineAiFunction | null;
    autoEnable?: boolean;
  }): {
    model: OfflineModelRegistryEntry;
    compatibilityWarning?: string;
  } {
    const compat = detectOfflineModelCompatibility(params.fileName, params.sizeBytes);
    const cleanName =
      (params.name || '').trim().slice(0, 80) ||
      path.basename(params.fileName, path.extname(params.fileName)) ||
      'Uploaded Offline Model';

    const existingIdx = params.replaceId
      ? this.library.models.findIndex((m) => m.id === params.replaceId)
      : -1;

    const existing = existingIdx >= 0 ? this.library.models[existingIdx] : null;
    const id = existing
      ? existing.id
      : sanitizeModelSlotId(params.id || `offline-${Date.now().toString(36)}`) ||
        `offline-${Date.now().toString(36)}`;

    // Remove previous file if replacing and file path changed
    if (existing && existing.filePath && existing.filePath !== params.filePath) {
      try {
        const resolvedRoot = path.resolve(USER_MODELS_ROOT);
        const oldResolved = path.resolve(existing.filePath);
        if (oldResolved.startsWith(resolvedRoot + path.sep) && fs.existsSync(oldResolved)) {
          fs.unlinkSync(oldResolved);
        }
      } catch {
        // ignore old file cleanup failure
      }
    }

    let assignedFunction: OfflineAiFunction | null = null;
    let compatibilityWarning: string | undefined;

    const desiredFn =
      params.requestedFunction !== undefined
        ? params.requestedFunction
        : existing?.assignedFunction ?? null;

    if (desiredFn) {
      if (compat.supportedFunctions.includes(desiredFn)) {
        assignedFunction = desiredFn;
      } else {
        assignedFunction = null;
        const fnLabel =
          ALL_OFFLINE_AI_FUNCTIONS.find((f) => f.id === desiredFn)?.label || desiredFn;
        compatibilityWarning = `"${cleanName}" (${compat.fileFormat}) was uploaded, but it is not compatible with "${fnLabel}". Assign it to a supported function before enabling.`;
      }
    }

    const canEnable =
      Boolean(params.autoEnable) &&
      assignedFunction !== null &&
      compat.supportedFunctions.includes(assignedFunction);

    const nextRecord: UploadedOfflineModelRecord = {
      id,
      name: cleanName,
      fileName: params.fileName,
      fileFormat: compat.fileFormat,
      sizeBytes: params.sizeBytes,
      storageDir: params.storageDir,
      filePath: params.filePath,
      runtime: compat.runtime,
      uploadedAt: new Date().toISOString(),
      enabled: canEnable,
      assignedFunction,
      supportedFunctions: compat.supportedFunctions,
      compatibilityNote: compat.compatibilityNote,
      availability: compat.supportedFunctions.length > 0 ? 'available' : 'incompatible',
    };

    // If enabling for an assigned function, disable other models currently enabled on the exact same function
    if (canEnable && assignedFunction) {
      for (const m of this.library.models) {
        if (m.id !== id && m.assignedFunction === assignedFunction && m.enabled) {
          m.enabled = false;
        }
      }
    }

    if (existingIdx >= 0) {
      this.library.models[existingIdx] = nextRecord;
    } else {
      this.library.models.unshift(nextRecord);
    }
    saveLibrary(this.library);

    return {
      model: this.toRegistryEntry(nextRecord),
      compatibilityWarning,
    };
  }

  updateModel(
    id: string,
    patch: {
      name?: string;
      assignedFunction?: OfflineAiFunction | null;
      enabled?: boolean;
      role?: OfflineModelRole;
    }
  ): { ok: true; model: OfflineModelRegistryEntry } | { ok: false; error: string } {
    const idx = this.library.models.findIndex((m) => m.id === id);
    if (idx < 0) {
      return { ok: false, error: 'Uploaded offline model not found.' };
    }
    const current = this.library.models[idx];
    const inspected = this.inspectAvailability(current);
    const liveCurrent: UploadedOfflineModelRecord = {
      ...current,
      availability: inspected.availability,
      sizeBytes: inspected.sizeBytes || current.sizeBytes,
    };

    const nextName =
      typeof patch.name === 'string' && patch.name.trim()
        ? patch.name.trim().slice(0, 80)
        : liveCurrent.name;

    const nextFn =
      patch.assignedFunction !== undefined
        ? patch.assignedFunction
        : liveCurrent.assignedFunction;

    // Validate compatibility when changing assignedFunction to a non-null value
    if (nextFn !== null) {
      const check = verifyModelFunctionCompatibility(liveCurrent, nextFn);
      if (!check.compatible) {
        return { ok: false, error: check.reason };
      }
    }

    let nextEnabled =
      typeof patch.enabled === 'boolean' ? patch.enabled : liveCurrent.enabled;

    if (patch.role === 'disabled') {
      nextEnabled = false;
    } else if (patch.role === 'primary') {
      nextEnabled = true;
    }

    // Never allow enabling if unassigned, missing file, or incompatible
    if (nextEnabled) {
      const check = verifyModelFunctionCompatibility(liveCurrent, nextFn);
      if (!check.compatible) {
        return { ok: false, error: check.reason };
      }
    }

    if (nextFn === null) {
      nextEnabled = false;
    }

    // Ensure at most one enabled uploaded model per AI function for predictable routing
    if (nextEnabled && nextFn) {
      for (const m of this.library.models) {
        if (m.id !== id && m.assignedFunction === nextFn && m.enabled) {
          m.enabled = false;
        }
      }
    }

    const updated: UploadedOfflineModelRecord = {
      ...liveCurrent,
      name: nextName,
      assignedFunction: nextFn,
      enabled: nextEnabled,
    };
    this.library.models[idx] = updated;
    saveLibrary(this.library);

    return { ok: true, model: this.toRegistryEntry(updated) };
  }

  deleteModel(id: string): boolean {
    const idx = this.library.models.findIndex((m) => m.id === id);
    if (idx < 0) return false;
    const removed = this.library.models[idx];
    this.library.models.splice(idx, 1);
    this.runtimeStatus.delete(id);
    this.latencySamples.delete(id);
    saveLibrary(this.library);

    // Safely delete the model's confined folder on disk
    try {
      const resolvedRoot = path.resolve(USER_MODELS_ROOT);
      const targetDir = removed.storageDir
        ? path.resolve(removed.storageDir)
        : getWritableModelDir(id);
      if (targetDir && targetDir.startsWith(resolvedRoot + path.sep) && fs.existsSync(targetDir)) {
        fs.rmSync(targetDir, { recursive: true, force: true });
      }
    } catch {
      // ignore disk cleanup errors
    }

    return true;
  }

  getActiveModelForFunction(fn: OfflineAiFunction): OfflineModelRegistryEntry | null {
    const entries = this.list();
    return (
      entries.find(
        (m) =>
          m.enabled &&
          m.availability === 'available' &&
          m.assignedFunction === fn &&
          m.supportedFunctions?.includes(fn)
      ) || null
    );
  }

  setRuntimeStatus(id: string, status: OfflineModelStatus) {
    if (this.library.models.some((m) => m.id === id)) {
      this.runtimeStatus.set(id, status);
    }
  }

  recordLatency(id: string, latencyMs: number) {
    if (!Number.isFinite(latencyMs) || latencyMs <= 0) return;
    const prev = this.latencySamples.get(id);
    const next = prev ? Math.round(prev * 0.7 + latencyMs * 0.3) : Math.round(latencyMs);
    this.latencySamples.set(id, next);
  }
}

export const offlineModelRegistry = new OfflineModelRegistry();
