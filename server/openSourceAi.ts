import fs from 'fs';
import path from 'path';
import type {
  AnnouncementItem,
  ListeningMode,
  LocalAiTool,
  LocalAiUploadedFile,
  SermonState,
  ServiceStage,
  TranscriptEntry,
} from '../shared/types.ts';

export interface VisualGenerationResult {
  backdrop: string; // Either '<svg ...>...</svg>' or 'data:image/png;base64,...'
  providerUsed: string;
}

export interface SermonRecapOutput {
  centralMessage: string;
  closingMessage: string;
  majorPoints: string[];
  socialCaption: string;
  providerUsed: string;
}

export interface LocalOpenSourceStatus {
  ollama: {
    running: boolean;
    url: string;
    models: string[];
    activeModel: string | null;
    configuredModel: string;
    uploadedFiles: LocalAiUploadedFile[];
  };
  stableDiffusion: {
    running: boolean;
    url: string;
    models: string[];
    activeModel: string | null;
    uploadedFiles: LocalAiUploadedFile[];
  };
  comfyUi: {
    running: boolean;
    url: string;
  };
  whisper: {
    accurateModel: string;
    fastModel: string;
    language: string;
  };
  storageDir: string;
}

export interface LocalAiUrlConfig {
  ollamaUrl?: string;
  ollamaModel?: string;
  sdUrl?: string;
  comfyUiUrl?: string;
}

const BASE_DATA_DIR = process.env.GLORYFLOW_DATA_DIR
  ? path.resolve(process.env.GLORYFLOW_DATA_DIR)
  : path.resolve(process.cwd(), 'data');

export const LOCAL_AI_DATA_DIR = path.join(BASE_DATA_DIR, 'local-ai');
const LOCAL_AI_URLS_PATH = path.join(BASE_DATA_DIR, 'local-ai-urls.json');
export const LOCAL_AI_MAX_UPLOAD_BYTES = 512 * 1024 * 1024; // 512 MB via browser HTTP upload

export const ALLOWED_LOCAL_AI_EXTENSIONS: Record<LocalAiTool, readonly string[]> = {
  ollama: ['.gguf', '.exe', '.zip', '.bin', '.modelfile'],
  stableDiffusion: ['.safetensors', '.ckpt', '.pt', '.pth', '.zip', '.7z', '.bat', '.exe'],
};

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const OLLAMA_MODEL_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,120}$/;

export function isValidLocalAiTool(value: unknown): value is LocalAiTool {
  return value === 'ollama' || value === 'stableDiffusion';
}

export function isValidOllamaModelName(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return OLLAMA_MODEL_NAME_RE.test(trimmed) && !trimmed.includes('..');
}

export function getLocalAiToolDir(tool: LocalAiTool): string {
  const sub = tool === 'ollama' ? 'ollama' : 'stable-diffusion';
  return path.resolve(LOCAL_AI_DATA_DIR, sub);
}

/**
 * Validates and sanitizes an uploaded local AI filename.
 * Rejects path separators, traversal sequences, null bytes, and hidden dotfiles.
 */
export function sanitizeLocalAiFilename(rawName: unknown): string | null {
  if (typeof rawName !== 'string') return null;
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.length > 180) return null;
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0') || trimmed.includes('..')) {
    return null;
  }
  const base = path.basename(trimmed).replace(/^\.+/, '').trim();
  if (!base) return null;
  const cleaned = base.replace(/[^a-zA-Z0-9._ -]/g, '_').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..' || cleaned.includes('..')) {
    return null;
  }
  return cleaned;
}

export function isAllowedLocalAiExt(tool: LocalAiTool, filename: string): boolean {
  const ext = path.extname(filename).toLowerCase();
  if (!ext) return false;
  return ALLOWED_LOCAL_AI_EXTENSIONS[tool].includes(ext);
}

export function resolveLocalAiFilePath(
  tool: LocalAiTool,
  rawFilename: unknown
): { filename: string; toolDir: string; resolved: string } | null {
  const filename = sanitizeLocalAiFilename(rawFilename);
  if (!filename) return null;
  if (!isAllowedLocalAiExt(tool, filename)) return null;
  const toolDir = getLocalAiToolDir(tool);
  const resolved = path.resolve(toolDir, filename);
  if (!resolved.startsWith(toolDir + path.sep)) return null;
  return { filename, toolDir, resolved };
}

export function listLocalAiUploadedFiles(tool: LocalAiTool): LocalAiUploadedFile[] {
  const toolDir = getLocalAiToolDir(tool);
  try {
    if (!fs.existsSync(toolDir)) return [];
    const entries = fs.readdirSync(toolDir, { withFileTypes: true });
    const files: LocalAiUploadedFile[] = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (entry.name.endsWith('.part') || entry.name.startsWith('.')) continue;
      if (!isAllowedLocalAiExt(tool, entry.name)) continue;
      const full = path.resolve(toolDir, entry.name);
      if (!full.startsWith(toolDir + path.sep)) continue;
      try {
        const st = fs.statSync(full);
        files.push({
          name: entry.name,
          sizeBytes: st.size,
          updatedAt: st.mtime.toISOString(),
          ext: path.extname(entry.name).toLowerCase(),
        });
      } catch {
        // Ignore unreadable file entry
      }
    }
    return files.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

/**
 * Validates that a local AI runtime URL is strictly HTTP/HTTPS on a loopback address
 * without embedded credentials.
 */
export function validateLocalLoopbackUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 200) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (!LOOPBACK_HOSTS.has(host)) return null;
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function loadLocalAiUrlConfig(): LocalAiUrlConfig {
  try {
    if (!fs.existsSync(LOCAL_AI_URLS_PATH)) return {};
    const raw = fs.readFileSync(LOCAL_AI_URLS_PATH, 'utf8');
    const parsed = JSON.parse(raw) as LocalAiUrlConfig;
    const clean: LocalAiUrlConfig = {};
    const oUrl = validateLocalLoopbackUrl(parsed.ollamaUrl);
    if (oUrl) {
      clean.ollamaUrl = oUrl;
      process.env.OLLAMA_URL = oUrl;
    }
    const sUrl = validateLocalLoopbackUrl(parsed.sdUrl);
    if (sUrl) {
      clean.sdUrl = sUrl;
      process.env.LOCAL_SD_URL = sUrl;
    }
    const cUrl = validateLocalLoopbackUrl(parsed.comfyUiUrl);
    if (cUrl) {
      clean.comfyUiUrl = cUrl;
      process.env.COMFYUI_URL = cUrl;
    }
    if (isValidOllamaModelName(parsed.ollamaModel)) {
      clean.ollamaModel = parsed.ollamaModel.trim();
      process.env.OLLAMA_MODEL = clean.ollamaModel;
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveLocalAiUrlConfig(patch: LocalAiUrlConfig): {
  ok: boolean;
  error?: string;
  config?: LocalAiUrlConfig;
} {
  const current = loadLocalAiUrlConfig();
  const next: LocalAiUrlConfig = { ...current };

  if (patch.ollamaUrl !== undefined && patch.ollamaUrl !== '') {
    const valid = validateLocalLoopbackUrl(patch.ollamaUrl);
    if (!valid) {
      return { ok: false, error: 'Ollama URL must be a local address (e.g. http://127.0.0.1:11434).' };
    }
    next.ollamaUrl = valid;
    process.env.OLLAMA_URL = valid;
  }
  if (patch.sdUrl !== undefined && patch.sdUrl !== '') {
    const valid = validateLocalLoopbackUrl(patch.sdUrl);
    if (!valid) {
      return { ok: false, error: 'Stable Diffusion URL must be a local address (e.g. http://127.0.0.1:7860).' };
    }
    next.sdUrl = valid;
    process.env.LOCAL_SD_URL = valid;
  }
  if (patch.comfyUiUrl !== undefined && patch.comfyUiUrl !== '') {
    const valid = validateLocalLoopbackUrl(patch.comfyUiUrl);
    if (!valid) {
      return { ok: false, error: 'ComfyUI URL must be a local address (e.g. http://127.0.0.1:8188).' };
    }
    next.comfyUiUrl = valid;
    process.env.COMFYUI_URL = valid;
  }
  if (patch.ollamaModel !== undefined) {
    const trimmed = String(patch.ollamaModel).trim();
    if (trimmed === '') {
      delete next.ollamaModel;
      delete process.env.OLLAMA_MODEL;
    } else if (!isValidOllamaModelName(trimmed)) {
      return { ok: false, error: 'Ollama model name contains unsupported characters.' };
    } else {
      next.ollamaModel = trimmed;
      process.env.OLLAMA_MODEL = trimmed;
    }
  }

  try {
    if (!fs.existsSync(BASE_DATA_DIR)) {
      fs.mkdirSync(BASE_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(LOCAL_AI_URLS_PATH, JSON.stringify(next, null, 2), 'utf8');
    return { ok: true, config: next };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to save local AI configuration.',
    };
  }
}

// Apply saved local AI runtime URLs/model on startup
loadLocalAiUrlConfig();

const PREFERRED_OLLAMA_MODELS = [
  'qwen2.5:14b',
  'qwen2.5:7b',
  'gemma3:12b',
  'gemma3:4b',
  'llama3.2',
  'llama3.1',
  'phi4',
  'mistral',
];

function pickBestOllamaModel(availableModels: string[]): string | null {
  if (availableModels.length === 0) return null;
  const preferred = (process.env.OLLAMA_MODEL || '').trim();
  if (preferred) {
    const exact = availableModels.find((m) => m === preferred || m.startsWith(preferred));
    if (exact) return exact;
  }
  for (const candidate of PREFERRED_OLLAMA_MODELS) {
    const hit = availableModels.find((m) => m === candidate || m.startsWith(candidate));
    if (hit) return hit;
  }
  return availableModels[0];
}

export async function getLocalOpenSourceStatus(): Promise<LocalOpenSourceStatus> {
  const ollamaUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const sdUrl = (process.env.LOCAL_SD_URL || 'http://127.0.0.1:7860').replace(/\/+$/, '');
  const comfyUrl = (process.env.COMFYUI_URL || 'http://127.0.0.1:8188').replace(/\/+$/, '');

  const [ollamaRes, sdRes, comfyRes] = await Promise.all([
    fetch(`${ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(700) })
      .then(async (r) => {
        if (!r.ok) return null;
        const d = (await r.json()) as { models?: Array<{ name: string }> };
        return (d.models || []).map((m) => m.name).filter(Boolean);
      })
      .catch(() => null),
    fetch(`${sdUrl}/sdapi/v1/sd-models`, { signal: AbortSignal.timeout(700) })
      .then(async (r) => {
        if (!r.ok) return null;
        const d = (await r.json()) as Array<{ title?: string; model_name?: string }>;
        return Array.isArray(d)
          ? d.map((m) => m.model_name || m.title || '').filter(Boolean)
          : [];
      })
      .catch(() => null),
    fetch(`${comfyUrl}/system_stats`, { signal: AbortSignal.timeout(700) })
      .then((r) => r.ok)
      .catch(() => false),
  ]);

  return {
    ollama: {
      running: ollamaRes !== null,
      url: ollamaUrl,
      models: ollamaRes || [],
      activeModel: ollamaRes ? pickBestOllamaModel(ollamaRes) : null,
      configuredModel: (process.env.OLLAMA_MODEL || '').trim(),
      uploadedFiles: listLocalAiUploadedFiles('ollama'),
    },
    stableDiffusion: {
      running: sdRes !== null,
      url: sdUrl,
      models: sdRes || [],
      activeModel: sdRes && sdRes.length > 0 ? sdRes[0] : null,
      uploadedFiles: listLocalAiUploadedFiles('stableDiffusion'),
    },
    comfyUi: {
      running: Boolean(comfyRes),
      url: comfyUrl,
    },
    whisper: {
      accurateModel: 'faster-whisper-large-v3-turbo (99-lang accent-sensitive)',
      fastModel: 'faster-whisper-base (220ms live interim)',
      language: process.env.GLORYFLOW_WHISPER_LANG || 'en',
    },
    storageDir: LOCAL_AI_DATA_DIR,
  };
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'your', 'you', 'shall', 'will', 'would',
  'should', 'could', 'are', 'was', 'were', 'been', 'being', 'have', 'has', 'had', 'not', 'but',
  'they', 'them', 'their', 'his', 'her', 'him', 'she', 'who', 'which', 'what', 'when', 'where',
  'why', 'how', 'all', 'also', 'just', 'very', 'more', 'most', 'into', 'upon', 'over', 'under',
  'about', 'there', 'here', 'then', 'than', 'our', 'ours', 'we', 'me', 'my', 'today', 'church',
  'amen', 'hallelujah', 'praise', 'lord', 'god', 'jesus',
]);

const THEME_KEYWORDS: Array<{ theme: string; words: string[] }> = [
  { theme: 'Unwavering Faith & Trust in God', words: ['faith', 'believe', 'trust', 'hope', 'promise', 'impossible'] },
  { theme: 'Divine Grace & Mercy', words: ['grace', 'mercy', 'forgive', 'forgiveness', 'salvation', 'cross', 'redemption'] },
  { theme: 'Steadfast Prayer & Spiritual Renewal', words: ['pray', 'prayer', 'intercede', 'spirit', 'revival', 'anointing', 'seek'] },
  { theme: 'Victory, Peace & Courage in Trials', words: ['peace', 'victory', 'overcome', 'weapon', 'fear', 'anxious', 'strength', 'shepherd'] },
  { theme: 'Walking in Obedience & Purpose', words: ['obedience', 'purpose', 'calling', 'serve', 'love', 'righteous', 'kingdom'] },
];

function clampHexPalette(
  moodPrompt: string,
  stage?: ServiceStage,
  tone: 'dark' | 'light' = 'dark'
): {
  bgTop: string;
  bgBottom: string;
  glowPrimary: string;
  glowSecondary: string;
  accent: string;
  motif: 'sunrise' | 'cross' | 'waves' | 'stars' | 'arches';
} {
  const q = `${moodPrompt} ${stage || ''}`.toLowerCase();

  let motif: 'sunrise' | 'cross' | 'waves' | 'stars' | 'arches' = 'arches';
  if (/sunrise|dawn|morning|sun|light|beam|golden|glory/.test(q)) motif = 'sunrise';
  else if (/cross|altar|candle|grace|blood|sacrifice|prayer/.test(q)) motif = 'cross';
  else if (/river|ocean|water|wave|flow|peace|still|rain|spirit/.test(q)) motif = 'waves';
  else if (/night|star|sky|heaven|cosmos|midnight|glory/.test(q)) motif = 'stars';

  if (tone === 'light') {
    if (/emerald|green|forest|pasture|garden|olive|rest|peace|healing/.test(q)) {
      return {
        bgTop: '#f2f8f5',
        bgBottom: '#dcece4',
        glowPrimary: '#6ee7b7',
        glowSecondary: '#fde68a',
        accent: '#047857',
        motif,
      };
    }
    if (/purple|royal|stained|cathedral|majesty|king|grace/.test(q)) {
      return {
        bgTop: '#f6f3fb',
        bgBottom: '#e5dcf4',
        glowPrimary: '#c4b5fd',
        glowSecondary: '#fde68a',
        accent: '#6d28d9',
        motif,
      };
    }
    if (/river|ocean|water|sky|heaven|blue|spirit/.test(q)) {
      return {
        bgTop: '#f0f6fc',
        bgBottom: '#dbe8f6',
        glowPrimary: '#93c5fd',
        glowSecondary: '#fde68a',
        accent: '#1d4ed8',
        motif,
      };
    }
    return {
      bgTop: '#fcf8ef',
      bgBottom: '#efe3c8',
      glowPrimary: '#fcd34d',
      glowSecondary: '#fdba74',
      accent: '#92400e',
      motif,
    };
  }

  if (/fire|revival|praise|celebration|crimson|amber|gold/.test(q)) {
    return {
      bgTop: '#160b07',
      bgBottom: '#080506',
      glowPrimary: '#d4a853',
      glowSecondary: '#b45309',
      accent: '#fbbf24',
      motif,
    };
  }
  if (/emerald|green|forest|pasture|garden|olive|rest/.test(q)) {
    return {
      bgTop: '#081c18',
      bgBottom: '#050b0a',
      glowPrimary: '#10b981',
      glowSecondary: '#d4a853',
      accent: '#34d399',
      motif,
    };
  }
  if (/purple|royal|stained|cathedral|majesty|king/.test(q)) {
    return {
      bgTop: '#160d24',
      bgBottom: '#07060d',
      glowPrimary: '#9333ea',
      glowSecondary: '#d4a853',
      accent: '#c084fc',
      motif,
    };
  }
  if (/sunrise|dawn|warm|parchment|sand|candle/.test(q)) {
    return {
      bgTop: '#1f160c',
      bgBottom: '#090705',
      glowPrimary: '#d97706',
      glowSecondary: '#d4a853',
      accent: '#fcd34d',
      motif,
    };
  }

  return {
    bgTop: '#0f1c33',
    bgBottom: '#060911',
    glowPrimary: '#2563eb',
    glowSecondary: '#d4a853',
    accent: '#93c5fd',
    motif,
  };
}

export function generateOfflineSanctuarySvg(
  moodPrompt: string,
  stage?: ServiceStage,
  tone: 'dark' | 'light' = 'dark'
): string {
  const p = clampHexPalette(moodPrompt, stage, tone);
  // Deterministic subtle seed offset from prompt so different prompts yield distinct compositions
  let hash = 0;
  for (let i = 0; i < moodPrompt.length; i++) {
    hash = (hash * 31 + moodPrompt.charCodeAt(i)) % 360;
  }
  const cx = 650 + (hash % 300);

  let motifLayer = '';
  if (p.motif === 'sunrise') {
    motifLayer = `
    <ellipse cx="${cx}" cy="680" rx="520" ry="260" fill="url(#glow2)" opacity="0.55" />
    <polygon points="${cx},640 120,0 440,0" fill="url(#beam)" opacity="0.22" />
    <polygon points="${cx},640 620,0 980,0" fill="url(#beam)" opacity="0.28" />
    <polygon points="${cx},640 1120,0 1480,0" fill="url(#beam)" opacity="0.2" />
    <path d="M0,730 Q420,660 800,720 T1600,690 L1600,900 L0,900 Z" fill="${p.bgBottom}" opacity="0.82" />`;
  } else if (p.motif === 'waves') {
    motifLayer = `
    <path d="M0,560 C350,480 650,640 1020,540 C1280,470 1460,540 1600,500 L1600,900 L0,900 Z" fill="${p.glowPrimary}" opacity="0.14" />
    <path d="M0,640 C420,570 760,720 1160,620 C1380,570 1500,630 1600,600 L1600,900 L0,900 Z" fill="${p.glowSecondary}" opacity="0.16" />
    <path d="M0,740 C380,690 780,790 1200,710 C1420,670 1520,730 1600,720 L1600,900 L0,900 Z" fill="${p.bgBottom}" opacity="0.85" />`;
  } else if (p.motif === 'cross') {
    motifLayer = `
    <circle cx="800" cy="430" r="340" fill="url(#glow2)" opacity="0.38" />
    <rect x="786" y="210" width="28" height="470" rx="6" fill="url(#beam)" opacity="0.22" />
    <rect x="640" y="340" width="320" height="24" rx="6" fill="url(#beam)" opacity="0.2" />`;
  } else if (p.motif === 'stars') {
    const dots = Array.from({ length: 28 }, (_, i) => {
      const sx = ((i * 197 + hash * 13) % 1540) + 30;
      const sy = ((i * 113 + hash * 7) % 620) + 30;
      const sr = (i % 3) + 1;
      return `<circle cx="${sx}" cy="${sy}" r="${sr}" fill="${p.accent}" opacity="${0.22 + (i % 4) * 0.12}" />`;
    }).join('\n    ');
    motifLayer = `
    ${dots}
    <path d="M0,750 Q500,670 860,740 T1600,710 L1600,900 L0,900 Z" fill="${p.bgBottom}" opacity="0.85" />`;
  } else {
    motifLayer = `
    <path d="M220,900 L220,380 Q220,160 440,160 Q660,160 660,380 L660,900" fill="none" stroke="${p.glowSecondary}" stroke-width="2" opacity="0.16" />
    <path d="M560,900 L560,310 Q560,90 800,90 Q1040,90 1040,310 L1040,900" fill="none" stroke="${p.glowSecondary}" stroke-width="2.5" opacity="0.22" />
    <path d="M940,900 L940,380 Q940,160 1160,160 Q1380,160 1380,380 L1380,900" fill="none" stroke="${p.glowSecondary}" stroke-width="2" opacity="0.16" />`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${p.bgTop}" />
      <stop offset="100%" stop-color="${p.bgBottom}" />
    </linearGradient>
    <radialGradient id="glow1" cx="50%" cy="32%" r="62%">
      <stop offset="0%" stop-color="${p.glowPrimary}" stop-opacity="0.45" />
      <stop offset="100%" stop-color="${p.bgBottom}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="glow2" cx="50%" cy="55%" r="50%">
      <stop offset="0%" stop-color="${p.glowSecondary}" stop-opacity="0.45" />
      <stop offset="100%" stop-color="${p.bgBottom}" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="beam" x1="50%" y1="100%" x2="50%" y2="0%">
      <stop offset="0%" stop-color="${p.accent}" stop-opacity="0.7" />
      <stop offset="100%" stop-color="${p.accent}" stop-opacity="0" />
    </linearGradient>
  </defs>
  <rect width="1600" height="900" fill="url(#bg)" />
  <rect width="1600" height="900" fill="url(#glow1)" />
  ${motifLayer}
</svg>`;
}

export async function tryLocalStableDiffusion(
  moodPrompt: string,
  stage?: ServiceStage
): Promise<string | null> {
  const sdUrl = (process.env.LOCAL_SD_URL || 'http://127.0.0.1:7860').replace(/\/+$/, '');
  try {
    const ping = await fetch(`${sdUrl}/sdapi/v1/sd-models`, {
      signal: AbortSignal.timeout(900),
    });
    if (!ping.ok) return null;
    const modelsData = (await ping.json().catch(() => [])) as Array<{
      title?: string;
      model_name?: string;
    }>;
    const firstModel = (modelsData?.[0]?.model_name || modelsData?.[0]?.title || '').toLowerCase();
    const isFlux = /flux/.test(firstModel);
    const isTurbo = /turbo|schnell|lightning|lcm/.test(firstModel);
    const isSdxl = /sdxl|xl|flux/.test(firstModel);

    const resp = await fetch(`${sdUrl}/sdapi/v1/txt2img`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        prompt: `atmospheric dark sanctuary church worship projection background, ${moodPrompt}, ${stage || 'worship'}, subtle warm volumetric light, dark center for high contrast text legibility, no text, no words, cinematic 4k`,
        negative_prompt: isFlux
          ? ''
          : 'text, watermark, letters, bright white background, cartoon, people, faces',
        width: isSdxl ? 1024 : 960,
        height: isSdxl ? 576 : 540,
        steps: isTurbo ? 6 : isFlux ? 12 : 18,
        cfg_scale: isFlux ? 1.0 : isTurbo ? 2.0 : 6.5,
      }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { images?: string[] };
    const b64 = data.images?.[0];
    if (!b64) return null;
    return b64.startsWith('data:image/') ? b64 : `data:image/png;base64,${b64}`;
  } catch {
    return null;
  }
}

export async function tryHuggingFaceImage(
  moodPrompt: string,
  stage?: ServiceStage
): Promise<string | null> {
  const hfToken = process.env.HUGGINGFACE_API_KEY?.trim();
  if (!hfToken) return null;
  try {
    const resp = await fetch(
      'https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${hfToken}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(28000),
        body: JSON.stringify({
          inputs: `Atmospheric dark church worship presentation backdrop, ${moodPrompt}, stage mood: ${stage || 'Slow worship'}, deep shadows in center for white lyrics readability, zero text, cinematic lighting`,
        }),
      }
    );
    if (!resp.ok) return null;
    const rawType = (resp.headers.get('content-type') || 'image/png').split(';')[0].trim().toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(rawType)) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    return `data:${rawType};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function tryLocalOllamaSummary(
  sermon: SermonState,
  transcripts: TranscriptEntry[]
): Promise<SermonRecapOutput | null> {
  const ollamaUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  try {
    const tagsResp = await fetch(`${ollamaUrl}/api/tags`, {
      signal: AbortSignal.timeout(800),
    });
    if (!tagsResp.ok) return null;
    const tagsData = (await tagsResp.json()) as { models?: Array<{ name: string }> };
    const availableModels = (tagsData.models || []).map((m) => m.name);
    const model = pickBestOllamaModel(availableModels);
    if (!model) return null;

    const spokenLines = transcripts
      .filter((t) => t.channel === 'Pastor' || t.channel === 'Master sound mixer' || transcripts.length <= 8)
      .slice(-80)
      .map((t) => t.text)
      .join('\n')
      .slice(-9000);

    const prompt = `Summarize this church sermon in valid JSON with keys: centralMessage (string), closingMessage (string), majorPoints (array of 3-5 short strings), socialCaption (string).
Title: ${sermon.title}
Speaker: ${sermon.speaker}
Theme: ${sermon.centralTheme}
Quotes: ${sermon.quotes.slice(0, 12).map((q) => q.text).join(' | ')}
Transcripts:
${spokenLines}`;

    const chatResp = await fetch(`${ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(38000),
      body: JSON.stringify({
        model,
        stream: false,
        format: 'json',
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!chatResp.ok) return null;
    const chatData = (await chatResp.json()) as { message?: { content?: string } };
    const raw = chatData.message?.content || '{}';
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw) as Partial<SermonRecapOutput>;
    if (!parsed.centralMessage || !Array.isArray(parsed.majorPoints)) return null;
    return {
      centralMessage: parsed.centralMessage,
      closingMessage: parsed.closingMessage || sermon.centralTheme,
      majorPoints: parsed.majorPoints.map((p) => String(p).trim()).filter(Boolean).slice(0, 5),
      socialCaption:
        parsed.socialCaption ||
        `${sermon.title} — ${parsed.centralMessage}`,
      providerUsed: `Local Open-Source Ollama (${model})`,
    };
  } catch {
    return null;
  }
}

export async function tryHuggingFaceSummary(
  sermon: SermonState,
  transcripts: TranscriptEntry[]
): Promise<SermonRecapOutput | null> {
  const hfToken = process.env.HUGGINGFACE_API_KEY?.trim();
  if (!hfToken) return null;

  const spokenLines = transcripts
    .filter((t) => t.channel === 'Pastor' || t.channel === 'Master sound mixer' || transcripts.length <= 8)
    .slice(-80)
    .map((t) => t.text)
    .join('\n')
    .slice(-10000);

  try {
    const resp = await fetch('https://router.huggingface.co/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${hfToken}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        model: 'Qwen/Qwen2.5-72B-Instruct',
        messages: [
          {
            role: 'system',
            content:
              'You summarize church sermons accurately. Return ONLY raw JSON with keys: centralMessage, closingMessage, majorPoints (array of 3-5 strings), socialCaption.',
          },
          {
            role: 'user',
            content: `Title: ${sermon.title}\nSpeaker: ${sermon.speaker}\nTheme: ${sermon.centralTheme}\nQuotes: ${sermon.quotes.slice(0, 12).map((q) => q.text).join(' | ')}\nTranscript:\n${spokenLines}`,
          },
        ],
        max_tokens: 450,
      }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = data.choices?.[0]?.message?.content || '';
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as Partial<SermonRecapOutput>;
    if (!parsed.centralMessage || !Array.isArray(parsed.majorPoints)) return null;
    return {
      centralMessage: parsed.centralMessage,
      closingMessage: parsed.closingMessage || sermon.centralTheme,
      majorPoints: parsed.majorPoints.slice(0, 5),
      socialCaption: parsed.socialCaption || `${sermon.title} — ${parsed.centralMessage}`,
      providerUsed: 'Hugging Face Open-Source Qwen2.5',
    };
  } catch {
    return null;
  }
}

export function buildOfflineExtractiveSummary(
  sermon: SermonState,
  transcripts: TranscriptEntry[]
): SermonRecapOutput {
  const candidateTexts: string[] = [];
  for (const t of transcripts) {
    if (t.channel === 'Pastor' || t.channel === 'Master sound mixer' || transcripts.length <= 4) {
      const split = t.text
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 24);
      candidateTexts.push(...(split.length ? split : [t.text.trim()]));
    }
  }
  for (const q of sermon.quotes) {
    if (q.text.trim().length >= 16) candidateTexts.push(q.text.trim());
  }
  for (const k of sermon.keyTakeaways) {
    if (k.trim().length >= 16) candidateTexts.push(k.trim());
  }

  const uniqueSentences = Array.from(new Set(candidateTexts.filter((s) => s.length >= 18)));
  if (uniqueSentences.length === 0) {
    return {
      centralMessage: sermon.liveSummary || sermon.centralTheme,
      closingMessage: 'Stand firm on God’s Word and walk out what you heard today.',
      majorPoints: sermon.keyTakeaways.length
        ? sermon.keyTakeaways.slice(0, 5)
        : [sermon.centralTheme],
      socialCaption: `${sermon.title} with ${sermon.speaker} — "${sermon.centralTheme}"`,
      providerUsed: 'Built-in Offline Extractive Summarizer',
    };
  }

  // Word frequency (TF-IDF approximation across heard sermon chunks)
  const wordFreq = new Map<string, number>();
  for (const sent of uniqueSentences) {
    const words = sent.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
    for (const w of words) {
      if (w.length > 2 && !STOP_WORDS.has(w)) {
        wordFreq.set(w, (wordFreq.get(w) || 0) + 1);
      }
    }
  }

  // Detect central theme
  let bestTheme = sermon.centralTheme;
  let bestThemeScore = 0;
  for (const group of THEME_KEYWORDS) {
    const score = group.words.reduce((acc, w) => acc + (wordFreq.get(w) || 0), 0);
    if (score > bestThemeScore) {
      bestThemeScore = score;
      bestTheme = group.theme;
    }
  }

  const cueRegex = /\b(?:remember|never forget|key|point|truth|god wants|bible says|scripture|promise|faith|grace|write this down|hear this)\b/i;

  const scored = uniqueSentences.map((sent, idx) => {
    const words = sent.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
    const nonStop = words.filter((w) => w.length > 2 && !STOP_WORDS.has(w));
    const tfScore = nonStop.reduce((acc, w) => acc + (wordFreq.get(w) || 0), 0) / Math.max(4, nonStop.length);
    const cueBonus = cueRegex.test(sent) ? 1.4 : 0;
    const lengthBonus = sent.length >= 40 && sent.length <= 150 ? 0.6 : 0;
    const positionBonus = idx === 0 || idx === uniqueSentences.length - 1 ? 0.35 : 0;
    return {
      sent,
      tokenSet: new Set(nonStop),
      score: tfScore + cueBonus + lengthBonus + positionBonus,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate similar points using simple Jaccard similarity
  const majorPoints: string[] = [];
  const chosenSets: Set<string>[] = [];
  for (const item of scored) {
    const tooSimilar = chosenSets.some((prev) => {
      let overlap = 0;
      for (const tok of item.tokenSet) {
        if (prev.has(tok)) overlap++;
      }
      return overlap / Math.max(1, Math.min(prev.size, item.tokenSet.size)) > 0.55;
    });
    if (!tooSimilar) {
      majorPoints.push(item.sent);
      chosenSets.push(item.tokenSet);
    }
    if (majorPoints.length >= 4) break;
  }

  const centralMessage =
    majorPoints.length >= 2
      ? `${bestTheme}: ${majorPoints[0]} ${majorPoints[1]}`
      : majorPoints[0] || sermon.liveSummary;

  const refs = sermon.scriptureIndex
    .slice(0, 3)
    .map((s) => s.reference)
    .join(', ');

  return {
    centralMessage,
    closingMessage: majorPoints[majorPoints.length - 1] || bestTheme,
    majorPoints,
    socialCaption: `${sermon.title} (${sermon.speaker}) — ${bestTheme}${refs ? ` · Scriptures: ${refs}` : ''}`,
    providerUsed: 'Built-in Offline Extractive Summarizer',
  };
}

export interface DetectedLiveKeyPoint {
  text: string;
  label: string;
  contentType: 'verbatim' | 'key_point' | 'punchline';
  confidence: number;
  isNumberedPoint: boolean;
}

const ORDINAL_TO_NUM: Record<string, string> = {
  one: '1', first: '1',
  two: '2', second: '2',
  three: '3', third: '3',
  four: '4', fourth: '4',
  five: '5', fifth: '5',
  six: '6', sixth: '6',
  seven: '7', seventh: '7',
};

const DANGLING_END_WORDS = new Set([
  'and', 'or', 'but', 'so', 'because', 'if', 'when', 'while', 'that', 'which', 'who',
  'whom', 'whose', 'where', 'with', 'without', 'for', 'from', 'to', 'of', 'in', 'on',
  'at', 'by', 'into', 'onto', 'upon', 'about', 'like', 'as', 'than', 'the', 'a', 'an',
  'this', 'these', 'those', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'is',
  'are', 'was', 'were', 'be', 'been', 'being', 'will', 'would', 'shall', 'should',
  'can', 'could', 'may', 'might', 'must', 'not', 'no', 'very', 'just', 'also', 'then',
  'however', 'therefore', 'although', 'though', 'unless', 'until', 'since', 'before',
  'after', 'between', 'through', 'during', 'under', 'over',
]);

const FINITE_VERB_RE =
  /\b(?:is|are|was|were|am|be|been|has|have|had|do|does|did|will|would|shall|should|can|could|may|might|must|cannot|won't|don't|doesn't|didn't|can't|isn't|aren't|wasn't|weren't|haven't|hasn't|makes|make|made|gives|give|gave|takes|take|took|brings|bring|brought|turns|turn|turned|opens|open|opened|closes|close|closed|begins|begin|began|starts|start|started|grows|grow|grew|keeps|keep|kept|holds|hold|held|builds|build|built|breaks|break|broke|heals|heal|healed|saves|save|saved|leads|lead|led|shows|show|showed|moves|move|moved|calls|call|called|sends|send|sent|knows|know|knew|sees|see|saw|hears|hear|heard|loves|love|loved|walks|walk|walked|stands|stand|stood|lives|live|lived|comes|come|came|goes|go|went|means|mean|meant|needs|need|needed|wants|want|wanted|works|work|worked|prays|pray|prayed|trusts|trust|trusted|obeys|obey|obeyed|waits|wait|waited|speaks|speak|spoke|forgives|forgive|forgave|requires|require|produces|produce|prepares|prepare|protects|protect|provides|provide|restores|restore|renews|renew|rewards|reward|honors|honour|shapes|determines|determines|sustains|carries|carries|lifts|releases|unlocks|proves|changes|transforms|overcomes|conquers|defeats|anchors|guides|directs|teaches|reminds|declares|promises|delivers|strengthens|establishes|multiplies|blesses|bless|remembers|answers|listens|understands|reveals|flows|rises|falls|endures|remains|prevails|triumphs|matters|begins|matters|surrender|believe|believes|receive|receives|choose|chooses|never|always|let|remember|never|forget|stop|stay|choose|guard|seek|follow|refuse|embrace|step|rise|hold|learn|allow|underestimate|yields|yield|costs|cost|demands|demand|flows|shines|creates|writes|founds|reigns|rules|sits|waits|runs|wins|loses|bears|plants|reaps|sows|plants|gathers|scatters|finds|wins)\b/i;

const STAGE_DIRECTION_RE =
  /^(?:open\s+your\s+bibles?|turn\s+(?:with\s+me\s+)?to|flip\s+to|go\s+to|let'?s\s+(?:read|turn|open|stand|sit|clap|welcome)|please\s+(?:sit|stand|be\s+seated|open|turn|put\s+it|display|project|go\s+to)|next\s+verse|previous\s+verse|go\s+back|media\s+(?:please|give\s+us)|give\s+(?:me|us)\s+(?:the\s+)?(?:next|scripture|niv|kjv|nlt|amp)|say\s+amen|tell\s+your\s+neighbo?r|look\s+at\s+your\s+neighbo?r|are\s+you\s+(?:with\s+me|ready|hearing\s+me|listening)|can\s+you\s+hear\s+me|am\s+i\s+speaking|somebody\s+(?:shout|say))\b/i;

/**
 * Strips spoken fillers, repeated stutters, and trailing dangling words, then applies
 * crisp sentence capitalization and terminal punctuation.
 */
export function polishGrammaticalSentence(raw: string): string {
  let s = (raw || '')
    .trim()
    .replace(/^[\s,.;:\-–—"'“”•·]+/, '')
    .replace(/\b(?:uh+|um+|er+|ah+|hmm+|you\s+know|i\s+mean|sort\s+of|kind\s+of|like\s+i\s+said)\b[,\s]*/gi, ' ')
    .replace(/\b(the|a|an|to|of|in|on|that|and|is|are|it|we|you|god|he)\s+\1\b/gi, '$1')
    .replace(/^(?:so|and|but|because|now|well|okay|ok|alright|that|church|brethren|beloved|listen|friends|everyone|please|actually|basically|look|see|hallelujah|amen|praise\s+(?:the\s+lord|god))[,:\s]+/i, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s,;:]+$/, '')
    .trim();

  // Strip up to 2 dangling leading conjunctions after filler removal
  for (let i = 0; i < 2; i++) {
    const next = s.replace(/^(?:and|but|so|or|that|because|well|now|church|beloved|listen)[,:\s]+/i, '').trim();
    if (next === s) break;
    s = next;
  }

  // Trim trailing unfinished fragments like "...and" or "...because"
  const endPunct = /[.!]$/.test(s) ? s.slice(-1) : '';
  const bodyWords = s.replace(/[.!?,;:\-–—]+$/, '').trim().split(/\s+/).filter(Boolean);
  while (bodyWords.length > 0 && DANGLING_END_WORDS.has(bodyWords[bodyWords.length - 1].toLowerCase().replace(/[^a-z']/g, ''))) {
    bodyWords.pop();
  }
  s = bodyWords.join(' ').replace(/[\s,;:]+$/, '').trim();
  if (!s) return '';

  // Fix standalone lowercase pronoun "i"
  s = s.replace(/\bi\b/g, 'I').replace(/\bi'([a-z]+)/g, "I'$1");
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) {
    s += endPunct === '!' ? '!' : '.';
  }
  return s;
}

/**
 * Ensures a key point or punchline is a meaningful, standalone, grammatically complete sentence
 * (not a question, filler fragment, dangling clause, or projection stage direction).
 */
export function isGrammaticallyCompleteSentence(sentence: string): boolean {
  const s = (sentence || '').trim();
  if (s.length < 24 || s.length > 220) return false;
  if (s.endsWith('?')) return false;
  if (!/[.!]$/.test(s)) return false;
  if (STAGE_DIRECTION_RE.test(s)) return false;

  const words = s.replace(/[.!?,;:"'“”()]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length < 5 || words.length > 28) return false;

  const lastWord = words[words.length - 1].toLowerCase();
  if (DANGLING_END_WORDS.has(lastWord)) return false;

  // Reject dangling single-clause subordinate fragments without a main clause
  if (/^(?:because|although|though|unless|until|whereas|if\s+only|even\s+though|since)\b/i.test(s) && words.length < 9 && !s.includes(',')) {
    return false;
  }

  // Must contain a recognizable finite verb (or imperative/modal verb)
  if (!FINITE_VERB_RE.test(s)) return false;

  // Require at least 3 meaningful non-stopword content tokens
  const contentWords = words.filter((w) => w.length > 2 && !STOP_WORDS.has(w.toLowerCase()));
  if (contentWords.length < 3) return false;

  return true;
}

function cleanPointSentence(raw: string): string {
  return polishGrammaticalSentence(raw);
}

export function isNearDuplicateText(candidate: string, existingTexts: string[]): boolean {
  const norm = (str: string) =>
    new Set(
      str
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
    );
  const candSet = norm(candidate);
  if (candSet.size === 0) return true;
  for (const prev of existingTexts) {
    const prevSet = norm(prev);
    if (prevSet.size === 0) continue;
    let overlap = 0;
    for (const tok of candSet) {
      if (prevSet.has(tok)) overlap++;
    }
    if (overlap / Math.max(1, Math.min(candSet.size, prevSet.size)) >= 0.65) {
      return true;
    }
  }
  return false;
}

/**
 * Deterministic offline live sermon key-point & quote detector.
 * Identifies explicit quotes, numbered teaching points, marked takeaways,
 * and crisp declarative sermon truths as the preacher speaks.
 */
export function detectLiveSermonKeyPoint(
  utterance: string,
  existingTexts: string[],
  allowHeuristic: boolean
): DetectedLiveKeyPoint | null {
  const raw = (utterance || '').trim();
  if (raw.length < 18) return null;

  // Ignore greetings, transitions, sound checks, and pure questions
  if (
    /^(?:good\s+(?:morning|afternoon|evening)|hello|hi\s+everyone|welcome|thank\s+you|how\s+are\s+you|please\s+(?:be\s+seated|sit|stand)|clap\s+your\s+hands|hallelujah|praise\s+the\s+lord|god\s+bless\s+you|amen|check\s+one\s+two)[\s.!?,]*$/i.test(
      raw
    )
  ) {
    return null;
  }

  const isPunchlineShape = (text: string): boolean =>
    /\bnot\s+(?:just\s+|only\s+|because\s+)?[^,.]{3,45}[,;:\s]+(?:but|it\s+is|it'?s)\b/i.test(text) ||
    /\b(?:never|don'?t|do\s+not)\s+(?:trade|let|confuse|mistake|measure|allow)\b/i.test(text) ||
    /\b(?:your\s+\w+\s+is\s+not\s+your\s+\w+|before\s+god\s+\w+.*he\s+\w+|when\s+you\s+\w+.*god\s+\w+)\b/i.test(text);

  // 1. Explicit verbatim quote / punchline cue ("write this down:", "quote this:", "hear this:")
  const verbatimMatch = raw.match(
    /\b(?:write\s+this\s+down|pen\s+this\s+down|put\s+this\s+down|quote\s+this|tweet\s+this|hear\s+this)[:\s,-]+(.{15,210})/i
  );
  if (verbatimMatch) {
    const text = cleanPointSentence(verbatimMatch[1]);
    if (isGrammaticallyCompleteSentence(text) && !isNearDuplicateText(text, existingTexts)) {
      const punch = isPunchlineShape(text) || /\b(?:quote\s+this|tweet\s+this)\b/i.test(verbatimMatch[0]);
      return {
        text,
        label: punch ? 'Punchline' : 'Verbatim Quote',
        contentType: punch ? 'punchline' : 'verbatim',
        confidence: 0.94,
        isNumberedPoint: false,
      };
    }
  }

  // 2. Explicit numbered point ("Point number one: ...", "First point: ...", "Number 2: ...")
  const numPointMatch =
    raw.match(
      /\b(?:point\s+(?:number\s+)?|number\s+)(one|two|three|four|five|six|seven|\d)\s*(?:is\b)?[:.,\s-]+(.{12,205})/i
    ) ||
    raw.match(
      /\b(?:the\s+)?(first|second|third|fourth|fifth|sixth|seventh|next|final|last)\s+(?:key\s+)?(?:point|lesson|truth|principle|thing|step|secret|key)(?:\s+is)?[:.,\s-]+(.{12,205})/i
    );
  if (numPointMatch) {
    const rawOrd = numPointMatch[1].toLowerCase();
    const num = ORDINAL_TO_NUM[rawOrd] || (/^\d+$/.test(rawOrd) ? rawOrd : '');
    const text = cleanPointSentence(numPointMatch[2]);
    if (isGrammaticallyCompleteSentence(text) && !isNearDuplicateText(text, existingTexts)) {
      return {
        text,
        label: num ? `Key Point ${num}` : 'Key Point',
        contentType: 'key_point',
        confidence: 0.92,
        isNumberedPoint: true,
      };
    }
  }

  // 3. Explicit emphasis / takeaway marker ("Remember this:", "Take note:", "The truth is:")
  const markedMatch = raw.match(
    /\b(?:key\s+point|take\s*away|take\s+note|note\s+this|remember\s+this|never\s+forget|understand\s+this|hear\s+me\s+(?:well|clearly|today|church)|listen\s+to\s+this|the\s+(?:main\s+|core\s+|big\s+)?(?:point|truth|lesson|message)\s+is|here\s+is\s+the\s+truth|what\s+you\s+must\s+know\s+is)[:.,\s-]+(.{14,205})/i
  );
  if (markedMatch) {
    const text = cleanPointSentence(markedMatch[1]);
    if (isGrammaticallyCompleteSentence(text) && !isNearDuplicateText(text, existingTexts)) {
      const punch = isPunchlineShape(text);
      return {
        text,
        label: punch ? 'Punchline' : 'Key Point',
        contentType: punch ? 'punchline' : 'key_point',
        confidence: 0.89,
        isNumberedPoint: false,
      };
    }
  }

  // 4. Heuristic crisp declarative sermon aphorism / punchline (cooldown-gated by caller to prevent spam)
  if (!allowHeuristic || raw.endsWith('?')) return null;
  const sentences = raw
    .split(/(?<=[.!])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 28 && s.length <= 190 && !s.endsWith('?'));

  const aphorismRegex =
    /\b(?:(?:true\s+|your\s+)?(?:faith|grace|prayer|obedience|worship|love|purpose|peace|joy|humility|forgiveness|trust|patience|wisdom|holiness|courage|service|mercy)\s+(?:is\s+not|is|means|does\s+not|doesn'?t|will\s+not|will|cannot|can'?t|requires|begins|starts|grows|opens|turns|never|always)|god\s+(?:never|always|does\s+not|doesn'?t|will\s+not|won'?t|is\s+not|isn'?t|can\s+turn|turns|uses|rewards|honors|works\s+in|sees\s+your|knows\s+your|prepares)|when\s+you\s+(?:pray|trust|obey|wait|worship|forgive|walk\s+in|step\s+out|surrender|seek)|(?:don'?t|do\s+not|never)\s+(?:let\s+your|give\s+up|allow\s+your|lose\s+(?:your\s+)?(?:faith|hope|peace)|doubt\s+in|underestimate|stop\s+praying)|your\s+(?:season|delay|trial|test|storm|pain|valley|waiting|wilderness|obedience|attitude|faith|past|struggle)\s+(?:is\s+not|does\s+not|cannot|will\s+not|determines|prepares|produces|shapes|leads))\b/i;

  for (const sent of sentences) {
    if (aphorismRegex.test(sent) || isPunchlineShape(sent)) {
      const text = cleanPointSentence(sent);
      if (isGrammaticallyCompleteSentence(text) && !isNearDuplicateText(text, existingTexts)) {
        const punch = isPunchlineShape(text);
        return {
          text,
          label: punch ? 'Punchline' : 'Key Point',
          contentType: punch ? 'punchline' : 'key_point',
          confidence: 0.82,
          isNumberedPoint: false,
        };
      }
    }
  }

  return null;
}

const SPEAKER_TITLES =
  '(?:Pastor|Pst\\.?|Reverend|Rev\\.?|Bishop|Archbishop|Apostle|Prophet|Prophetess|Evangelist|Evang\\.?|Minister|Min\\.?|Deacon|Deaconess|Elder|Doctor|Dr\\.?|Professor|Prof\\.?|Brother|Bro\\.?|Sister|Sis\\.?|Father|Fr\\.?|Canon|Venerable|Ven\\.?|Overseer|General\\s+Overseer|Daddy|Mummy)';

const SPEAKER_REJECT_WORDS = new Set([
  'glad', 'happy', 'blessed', 'here', 'grateful', 'thankful', 'honored', 'honoured',
  'excited', 'pleased', 'privileged', 'ready', 'going', 'speaking', 'preaching',
  'teaching', 'standing', 'telling', 'saying', 'reading', 'praying', 'not', 'very',
  'so', 'truly', 'really', 'just', 'still', 'also', 'always', 'never', 'only',
  'written', 'called', 'known', 'in', 'the', 'a', 'an', 'of', 'for', 'to', 'with',
  'from', 'on', 'at', 'by', 'this', 'that', 'your', 'my', 'our', 'his', 'her',
  'today', 'tonight', 'morning', 'evening', 'god', 'jesus', 'christ', 'lord', 'alpha',
  'omega', 'healed', 'free', 'saved', 'forgiven', 'strong', 'victorious', 'alive',
  'sorry', 'sure', 'talking', 'sharing', 'bringing', 'convinced', 'persuaded',
  'reminded', 'encouraged', 'humbled', 'overwhelmed', 'delighted', 'thrilled',
  'welcome', 'good', 'fine', 'well', 'well', 'about', 'back', 'now', 'done',
]);

function normalizePersonName(raw: string): string | null {
  const cleaned = raw
    .replace(/\b(?:and|who|from|of|today|tonight|this|here|to|for|as|with|in|at|the|is|am|are|will|shall|was|please|church|brethren|everyone|hallelujah|amen)\b.*$/i, '')
    .replace(/[^A-Za-z.\-'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 3 || cleaned.length > 52) return null;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length < 1 || parts.length > 5) return null;

  const titleRe = new RegExp(`^${SPEAKER_TITLES}$`, 'i');
  const hasTitle = titleRe.test(parts[0]);
  // Without a ministry title, require at least First + Last name to prevent false positives
  const nameTokens = parts.filter((p) => !titleRe.test(p) && p.toLowerCase() !== 'dr.' && p.toLowerCase() !== 'dr');
  if (nameTokens.length < (hasTitle ? 1 : 2)) return null;
  if (nameTokens.length > 3) nameTokens.length = 3;

  for (const tok of nameTokens) {
    const low = tok.toLowerCase().replace(/[^a-z]/g, '');
    if (low.length < 2 || SPEAKER_REJECT_WORDS.has(low)) return null;
  }

  const titleTokens = parts.slice(0, parts.length - nameTokens.length).slice(0, 2);
  const formatted = [...titleTokens, ...nameTokens]
    .map((w) => {
      const stripped = w.replace(/\.$/, '');
      const titled = stripped.charAt(0).toUpperCase() + stripped.slice(1).toLowerCase();
      return w.endsWith('.') ? `${titled}.` : titled;
    })
    .join(' ');
  return formatted.length >= 4 ? formatted : null;
}

/**
 * Extracts a speaker's name when they introduce themselves or are explicitly introduced
 * during a live church transcript. Rejects common non-name statements ("I am glad",
 * "my name is written in the book of life").
 */
export function extractSpeakerNameFromTranscript(text: string): string | null {
  const raw = (text || '').trim();
  if (raw.length < 10 || raw.length > 600) return null;
  if (/\bmy\s+name\s+is\s+(?:written|in\s+the\s+book|recorded|engraved)\b/i.test(raw)) return null;

  const patterns: RegExp[] = [
    new RegExp(`\\bmy\\s+name\\s+is\\s+(${SPEAKER_TITLES}?(?:\\s+${SPEAKER_TITLES})?\\s*[A-Za-z][A-Za-z.'\\-]*(?:\\s+[A-Za-z][A-Za-z.'\\-]*){0,3})`, 'i'),
    new RegExp(`\\bi(?:'m|\\s+am)\\s+(${SPEAKER_TITLES}(?:\\s+${SPEAKER_TITLES})?\\s+[A-Za-z][A-Za-z.'\\-]*(?:\\s+[A-Za-z][A-Za-z.'\\-]*){0,2})`, 'i'),
    new RegExp(`\\b(?:our\\s+(?:guest\\s+)?(?:speaker|preacher|minister|pastor)\\s+(?:today|tonight|this\\s+\\w+)?\\s*is|(?:let'?s|please|help\\s+me|join\\s+me\\s+(?:in\\s+|to\\s+))?welcome\\s+(?:to\\s+the\\s+(?:pulpit|altar|stage)\\s+)?)\\s*(${SPEAKER_TITLES}(?:\\s+${SPEAKER_TITLES})?\\s+[A-Za-z][A-Za-z.'\\-]*(?:\\s+[A-Za-z][A-Za-z.'\\-]*){0,2})`, 'i'),
    new RegExp(`\\b(?:for\\s+those\\s+who\\s+don'?t\\s+know\\s+me,?\\s+)?(?:i'?m|i\\s+am|this\\s+is)\\s+(${SPEAKER_TITLES}\\s+[A-Za-z][A-Za-z.'\\-]*(?:\\s+[A-Za-z][A-Za-z.'\\-]*){0,2})`, 'i'),
    /\b(?:call\s+me|you\s+can\s+call\s+me)\s+(Pastor|Bishop|Rev\.?|Reverend|Apostle|Minister|Brother|Sister|Dr\.?)\s+([A-Za-z][A-Za-z.'\-]*(?:\s+[A-Za-z][A-Za-z.'\-]*)?)/i,
  ];

  for (const re of patterns) {
    const m = raw.match(re);
    if (!m) continue;
    const candidate = m[2] ? `${m[1]} ${m[2]}` : m[1];
    if (!candidate) continue;
    const normalized = normalizePersonName(candidate);
    if (normalized) return normalized;
  }
  return null;
}

/**
 * Extracts an explicit church/ministry name only when stated via "welcome to <Name> Church/..."
 */
export function extractChurchNameFromTranscript(text: string): string | null {
  const raw = (text || '').trim();
  if (raw.length < 14 || raw.length > 500) return null;
  const m = raw.match(
    /\bwelcome\s+(?:you\s+)?(?:all\s+)?to\s+([A-Za-z0-9&'\s]{3,48}?\s+(?:Church|Chapel|Ministry|Ministries|Cathedral|Assembly|Assemblies|Tabernacle|Sanctuary|Fellowship|Center|Centre|Parish|House|Mission)(?:\s+International)?)\b/i
  );
  if (!m?.[1]) return null;
  const cleaned = m[1].replace(/\s+/g, ' ').trim();
  if (cleaned.length < 8 || /^(?:this|our|the|a)\s+(?:church|chapel|sanctuary|house)$/i.test(cleaned)) {
    return null;
  }
  return cleaned
    .split(/\s+/)
    .map((w) => (w.toLowerCase() === 'of' || w.toLowerCase() === 'and' || w.toLowerCase() === 'the' ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

const ANNOUNCEMENT_TRIGGER_RE =
  /\b(?:announcement|announcements|church\s+notices?|weekly\s+notices?|parish\s+notices?|special\s+notices?|important\s+notices?|urgent\s+notices?|public\s+notices?|notice\s+to\s+(?:all|the|every|members|parents|workers|church)|notices?\s+(?:for|from|of)\s+the|intimations?|weekly\s+bulletin|church\s+bulletin|family\s+news|(?:please\s+|kindly\s+)?take\s+note|please\s+be\s+(?:reminded|informed|advised|notified)|be\s+(?:informed|reminded|advised)\s+that|this\s+is\s+to\s+(?:inform|remind|announce|notify|invite)|we\s+(?:want|wish|are\s+(?:pleased|happy|glad|delighted)|gladly|regret)\s+to\s+(?:announce|inform|notify|remind|invite|congratulate)|kindly\s+(?:note|be\s+informed|be\s+reminded|wait\s+behind|stay\s+back|visit\s+the)|for\s+your\s+information|attention\s+(?:please|everyone|church|all|members|parents|youths?|workers?)|your\s+attention\s+please|before\s+(?:we\s+close|we\s+go|we\s+share\s+the\s+grace|you\s+leave)|after\s+(?:the\s+)?service|immediately\s+(?:after|following)\s+(?:the\s+)?(?:service|benediction)|this\s+coming\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|week|month|weekend)|don'?t\s+forget|do\s+not\s+forget|remember\s+(?:that\s+|to\s+)?(?:our|the|we\s+have)|wedding|weddings|holy\s+matrimony|marriage\s+banns?|wedding\s+banns?|banns?\s+of\s+marriage|solemnization|joining\s+together\s+in\s+(?:holy\s+)?matrimony|(?:first|second|third|1st|2nd|3rd)\s+(?:calling|reading|banns?)|engagement\s+ceremony|traditional\s+marriage|bridal\s+shower|reception\s+follows|cordially\s+invites?|invites?\s+(?:the\s+)?(?:entire\s+)?(?:church|congregation|everyone|all)|you\s+are\s+(?:all\s+)?(?:cordially\s+)?invited|everyone\s+is\s+invited|all\s+are\s+invited|come\s+one\s*,?\s*come\s+all|child\s+dedication|baby\s+dedication|naming\s+ceremony|water\s+baptism|baptismal\s+(?:service|class)|christening|thanksgiving\s+(?:service|celebration)|wedding\s+anniversary|congratulations\s+to|we\s+(?:celebrate|rejoice\s+with)|funeral\s+(?:service|arrangement)|burial\s+(?:service|arrangement|ceremony)|service\s+of\s+songs|wake\s*keep|memorial\s+service|celebration\s+of\s+life|condolence\s+(?:visit|notice)|bereavement|passed\s+(?:away|on\s+to\s+glory)|called\s+to\s+glory|went\s+to\s+be\s+with\s+the\s+lord|(?:holy\s+)?communion\s+service|lord'?s\s+supper|fasting\s+and\s+prayer|prayer\s+and\s+fasting|night\s+vigil|vigil|midweek\s+service|bible\s+study|digging\s+deep|faith\s+clinic|sunday\s+school|anointing\s+service|healing\s+service|deliverance\s+service|crossover\s+(?:service|night)|watchnight|crusade|revival|camp\s+meeting|love\s+feast|harvest\s+(?:service|thanksgiving|bazaar)|fundraising|building\s+fund|welfare\s+(?:drive|package|distribution)|food\s+bank|blood\s+drive|medical\s+outreach|pre-?marital\s+counsel(?:l)?ing|membership\s+class|believers?'?\s+class|new\s+converts?\s+class|discipleship\s+class|workers?\s+in\s+training|(?:meetings?|rehearsals?|practices?|fellowships?|retreats?|conferences?|conventions?|vigils?|outreach(?:es)?|seminars?|workshops?|trainings?|classes?|services?)\s+(?:holds?|will\s+(?:hold|take\s+place|be\s+held|meet|start|begin|resume|commence)|is\s+(?:holding|coming\s+up|scheduled|happening|on|at|this|next|postponed|rescheduled|moved|cancell?ed)|takes\s+place|has\s+been\s+(?:moved|rescheduled|postponed|cancell?ed)|on\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)|this\s+|next\s+|at\s+\d)|(?:holds?|will\s+(?:hold|take\s+place|be\s+held|commence|resume)|is\s+(?:coming\s+up|scheduled|happening|taking\s+place|postponed|rescheduled|cancell?ed)|has\s+been\s+(?:moved|rescheduled|postponed|cancell?ed))\s+(?:this|next|on|every|tomorrow|today|to|until|from)|registration\s+(?:is\s+open|closes|ends|deadline|starts|begins)|(?:forms?|tickets?|books?|manuals?|t-?shirts?|uniforms?|ankara|aso-?ebi|calendars?|devotionals?)\s+(?:are|is)\s+(?:now\s+)?(?:available|ready|on\s+sale)|pick\s+up\s+your|sign\s+up\s+(?:at|for|today|now)|welcome\s+desk|information\s+desk|church\s+office|church\s+secretar(?:y|iat)|lost\s+and\s+found|(?:was|has\s+been)\s+found\s+(?:in|at|near|on)|dress\s+code|colou?r\s+of\s+the\s+day|church\s+bus(?:es)?|buses?\s+(?:will\s+)?(?:leave|depart|take\s+off)|job\s+vacanc(?:y|ies)|(?:choir|youth|men'?s|women'?s|workers?|ushers?|teens?|children|singles?|couples?|elders?|deacons?|leaders?|protocol|media|evangelism|welfare|sanitation|hospitality|department|cell|house\s+fellowship)\s+(?:meeting|meetings|rehearsal|practice|fellowship|notice|department\s+meeting|members\s+should|retreat|breakfast|dinner|outreach|hangout|camp)|all\s+(?:members|workers|choir|choristers|youths?|men|women|ushers|elders|deacons|parents|leaders|departments?|first[\s-]timers?|guests?|new\s+comers?|visitors?)\s+(?:are\s+(?:expected|invited|requested|reminded|advised|encouraged|welcome)|should\s+(?:please\s+)?(?:wait|meet|gather|attend|register|stay|report|note|submit|bring|come)))\b/i;

const DAY_OR_DATE_RE =
  /\b((?:this\s+coming|this|next|every)\s+(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|week|weekend|month)|tomorrow|today(?:\s+after\s+service)?|(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)(?:\s+(?:morning|afternoon|evening|night))?|(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:\s*,?\s*\d{4})?|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December))\b/i;

const TIME_RE =
  /\b(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?|o'?clock)(?:\s*(?:to|–|-)\s*\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?))?(?:\s+prompt)?|immediately\s+(?:after|following)\s+(?:the\s+)?(?:service|benediction|worship))\b/i;

const VENUE_RE =
  /\b(?:(?:at|in)\s+(?:the\s+)?|venue(?:\s+is)?[:\s]+(?:the\s+)?)((?:[A-Za-z][A-Za-z'&\-]*\s+){0,3}(?:Sanctuary|Auditorium|Hall|Chapel|Gallery|Room|Annex|Office|Grounds?|Field|Center|Centre|Park|Lounge|Arena|Court|Basement|Pavilion|Building|Church|Cathedral|Premises|Desk)|Livestream|Zoom|Online)\b/i;

const EMAIL_RE = /\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/i;
const SPOKEN_EMAIL_RE =
  /\b([A-Za-z0-9._%+-]+)\s+at\s+([A-Za-z0-9.-]+)\s+dot\s+(com|org|net|church|ng|uk|edu|gov|io|co)\b/i;
const PHONE_RE =
  /(?:(?:\b(?:call|phone|dial|whatsapp|text|reach|contact|number(?:\s+is)?|line(?:\s+is)?)\s*(?:us\s+|him\s+|her\s+|them\s+|on\s+|at\s+)?[:\-]?\s*)?(\+?\d[\d\s\-()]{7,16}\d))\b/i;
const ACCOUNT_KEYWORD_RE =
  /\b(?:account\s+(?:number|no\.?|name|details?)|bank\s+(?:account|name|details?|transfer)|routing\s+(?:number|no\.?)|sort\s+code|iban|swift|zelle|cash\s*app|venmo|paypal|paybill|m-?pesa|gtbank|guaranty\s+trust|zenith\s+bank|access\s+bank|first\s+bank|uba|opay|palmpay|kuda|moniepoint|fidelity\s+bank|sterling\s+bank|union\s+bank|wema\s+bank|stanbic|fcmb|ecobank|tithe\s+(?:and\s+offering\s+)?account|giving\s+account|church\s+account|offering\s+account|building\s+fund\s+account)\b/i;
const ACCOUNT_NUMBER_RE = /\b(\d{9,14})\b/;
const PERSON_CALLOUT_RE =
  /\b(?:(?:please\s+|kindly\s+)?(?:see|contact|meet|reach\s+out\s+to|call|report\s+to|visit|speak\s+(?:with|to)|ask\s+for)\s+((?:Pastor|Brother|Bro\.?|Sister|Sis\.?|Deacon|Deaconess|Elder|Minister|Evangelist|Rev\.?|Reverend|Dr\.?|Mr\.?|Mrs\.?|Miss|Ms\.?)\s+[A-Z][a-zA-Z.'\-]+(?:\s+[A-Z][a-zA-Z.'\-]+){0,2})|((?:Pastor|Brother|Bro\.?|Sister|Sis\.?|Deacon|Deaconess|Elder|Minister|Evangelist|Rev\.?|Reverend|Dr\.?|Mr\.?|Mrs\.?|Miss|Ms\.?)\s+[A-Z][a-zA-Z.'\-]+(?:\s+[A-Z][a-zA-Z.'\-]+){0,2})\s+(?:is\s+(?:wanted|needed|requested|waiting)|please\s+(?:come|see|report|meet|move))|owner\s+of\s+(?:the\s+)?(?:car|vehicle|suv|bus|truck|plate)|move\s+your\s+(?:car|vehicle)|plate\s+(?:number|no\.?))\b/i;

function polishNoticeParagraph(raw: string): string {
  const normalized = (raw || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  // Preserve multi-sentence paragraphs cleanly while polishing each sentence
  const sentences = normalized
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  if (sentences.length <= 1) {
    return polishGrammaticalSentence(normalized);
  }
  const polished = sentences
    .map((s, idx) => {
      let piece = s;
      if (idx === 0) {
        piece = piece.replace(
          /^(?:and|so|but|well|uh|um|okay|ok|now|listen|hallelujah|amen|praise\s+the\s+lord)[,\s]+/i,
          ''
        );
      }
      piece = piece.trim();
      if (!piece) return '';
      piece = piece.charAt(0).toUpperCase() + piece.slice(1);
      if (!/[.!?]$/.test(piece)) piece += '.';
      return piece;
    })
    .filter(Boolean)
    .join(' ');
  return polished.slice(0, 900).trim();
}

/**
 * Deterministic offline extractor for ALL church announcements & notices spoken during live listening.
 * Captures explicit & implicit notices, weddings & marriage banns, dedications, baptisms, thanksgiving,
 * memorials/condolences, church programs, schedules/changes, logistics, full paragraphs, AND contact/account
 * callouts across ANY service mode.
 */
export function extractAnnouncementFromText(
  text: string,
  existingTexts: string[],
  opts?: { inAnnouncementMode?: boolean }
): Omit<AnnouncementItem, 'id' | 'status' | 'createdAt'> | null {
  const raw = (text || '').trim();
  if (raw.length < 18 || raw.length > 1800) return null;

  const hasTrigger = ANNOUNCEMENT_TRIGGER_RE.test(raw);
  const dayMatch = raw.match(DAY_OR_DATE_RE);
  const timeMatch = raw.match(TIME_RE);
  const venueMatch = raw.match(VENUE_RE);

  // Extract contact / banking / person-callout signals
  const directEmailMatch = raw.match(EMAIL_RE);
  const spokenEmailMatch = !directEmailMatch ? raw.match(SPOKEN_EMAIL_RE) : null;
  const emailAddress = directEmailMatch
    ? directEmailMatch[1].trim()
    : spokenEmailMatch
    ? `${spokenEmailMatch[1]}@${spokenEmailMatch[2]}.${spokenEmailMatch[3]}`.toLowerCase()
    : undefined;

  const hasAccountSignal = ACCOUNT_KEYWORD_RE.test(raw);
  const accountNumMatch = hasAccountSignal ? raw.match(ACCOUNT_NUMBER_RE) : null;
  const accountDetails = hasAccountSignal
    ? accountNumMatch?.[1]
      ? raw
          .slice(
            Math.max(0, raw.search(ACCOUNT_KEYWORD_RE) - 10),
            Math.min(raw.length, raw.indexOf(accountNumMatch[1]) + accountNumMatch[1].length + 45)
          )
          .trim()
      : raw
          .slice(
            Math.max(0, raw.search(ACCOUNT_KEYWORD_RE) - 8),
            Math.min(raw.length, raw.search(ACCOUNT_KEYWORD_RE) + 120)
          )
          .trim()
    : undefined;

  const phoneMatch = raw.match(PHONE_RE);
  const rawPhoneDigits = phoneMatch?.[1]?.replace(/\D/g, '') || '';
  // Avoid confusing a 10-digit bank account number with a phone number when account keywords are present
  const phoneNumber =
    phoneMatch?.[1] &&
    rawPhoneDigits.length >= 8 &&
    rawPhoneDigits.length <= 15 &&
    !(accountNumMatch && rawPhoneDigits === accountNumMatch[1])
      ? phoneMatch[1].trim()
      : undefined;

  const personCalloutMatch = raw.match(PERSON_CALLOUT_RE);
  const contactName = (personCalloutMatch?.[1] || personCalloutMatch?.[2] || '').trim() || undefined;
  const hasContactOrAccountSignal = Boolean(
    emailAddress || phoneNumber || accountDetails || personCalloutMatch
  );

  // In active Announcements / Church Notices mode, treat any substantive spoken notice sentence/paragraph as a notice
  const wordCount = raw.split(/\s+/).filter(Boolean).length;
  const isPureModeHeaderOnly =
    /^(?:it\s+is\s+)?(?:now\s+)?(?:time\s+for\s+)?(?:our\s+|the\s+|today'?s\s+)?(?:church\s+|weekly\s+|family\s+|parish\s+)?(?:announcements?|notices?|intimations?)[\s.,!?]*$/i.test(
      raw
    );
  if (isPureModeHeaderOnly) return null;

  const isSubstantiveInAnnouncementMode =
    Boolean(opts?.inAnnouncementMode) &&
    wordCount >= 6 &&
    raw.length >= 26 &&
    !/^(?:amen|hallelujah|praise\s+the\s+lord|thank\s+you\s+jesus|glory\s+to\s+god|god\s+bless\s+you|you\s+may\s+be\s+seated)[.,!\s]*$/i.test(
      raw
    );

  // Accept: explicit/implicit trigger, contact/account callout, >=2 scheduling signals, OR substantive text in Announcements mode
  if (
    !hasTrigger &&
    !hasContactOrAccountSignal &&
    !(dayMatch && (timeMatch || venueMatch)) &&
    !(timeMatch && venueMatch) &&
    !isSubstantiveInAnnouncementMode
  ) {
    return null;
  }

  // Avoid mistaking a sermon Bible quote or prayer for an announcement (unless explicit notice/contact/account details were given)
  const hasStrongNoticeWord =
    /\b(?:announcement|announcements|church\s+notices?|special\s+notice|important\s+notice|wedding|holy\s+matrimony|marriage\s+banns?|wedding\s+banns?|dedication|baptism|funeral|burial|memorial\s+service|condolence|rehearsal|registration|welcome\s+desk|church\s+office|lost\s+and\s+found|church\s+bus)\b/i.test(
      raw
    );
  if (
    !hasContactOrAccountSignal &&
    !hasStrongNoticeWord &&
    !opts?.inAnnouncementMode &&
    /\b(?:in\s+jesus'?\s+name|heavenly\s+father|let\s+us\s+pray|chapter\s+\d+\s+verse)\b/i.test(raw)
  ) {
    return null;
  }

  let stripped = raw
    .replace(
      /^(?:(?:quick|special|important|urgent|church|weekly|parish|family)\s+)?(?:announcements?|notices?|intimations?)[:.,\-\s]+/i,
      ''
    )
    .replace(
      /^(?:(?:please|kindly)\s+(?:take\s+note|be\s+reminded|be\s+informed|note)|take\s+note(?:\s+of\s+(?:the\s+following|this))?|this\s+is\s+to\s+(?:inform|remind|announce|notify)\s+(?:everyone\s+|us\s+|the\s+church\s+)?|remember|don'?t\s+forget|do\s+not\s+forget)(?:\s+that)?[:.,\s]+/i,
      ''
    )
    .trim();
  if (spokenEmailMatch && emailAddress) {
    stripped = stripped.replace(SPOKEN_EMAIL_RE, emailAddress);
  }
  if (stripped.length < 12) return null;

  // Build concise, clean Notice / Event / Life-Event / Contact headline
  const titleSource = stripped
    .replace(/^(?:notice\s+to\s+(?:all\s+)?[^:]{3,42}:\s*)/i, '')
    .replace(
      /^(?:(?:this\s+coming|this|next|every)\s+(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)|(?:tomorrow|tonight|today))\s*,?\s*/i,
      ''
    )
    .trim();
  let title = '';
  if (/\b(?:marriage\s+banns?|wedding\s+banns?|banns?\s+of\s+marriage|(?:first|second|third|1st|2nd|3rd)\s+(?:calling|reading))\b/i.test(raw)) {
    title = 'Wedding Banns Notice';
  } else if (/\b(?:wedding|holy\s+matrimony|solemnization|traditional\s+marriage|engagement\s+ceremony|bridal\s+shower)\b/i.test(raw)) {
    title = /\banniversary\b/i.test(raw) ? 'Wedding Anniversary Notice' : 'Wedding Announcement';
  } else if (/\b(?:child\s+dedication|baby\s+dedication|naming\s+ceremony|christening)\b/i.test(raw)) {
    title = 'Child Dedication Notice';
  } else if (/\b(?:funeral|burial|service\s+of\s+songs|wake\s*keep|memorial\s+service|celebration\s+of\s+life|condolence|bereavement|passed\s+(?:away|on\s+to\s+glory)|called\s+to\s+glory)\b/i.test(raw)) {
    title = 'Memorial & Condolence Notice';
  } else if (/\b(?:water\s+baptism|baptismal\s+(?:service|class))\b/i.test(raw)) {
    title = 'Water Baptism Notice';
  } else if (/\b(?:holy\s+communion|communion\s+service|lord'?s\s+supper)\b/i.test(raw)) {
    title = 'Holy Communion Notice';
  } else if (/\b(?:fasting\s+and\s+prayer|prayer\s+and\s+fasting)\b/i.test(raw)) {
    title = 'Fasting & Prayer Notice';
  } else if (/\b(?:thanksgiving\s+(?:service|celebration)|harvest\s+(?:service|thanksgiving|bazaar))\b/i.test(raw)) {
    title = 'Thanksgiving Notice';
  } else if (/\b(?:lost\s+and\s+found|(?:was|has\s+been)\s+found\s+(?:in|at|near|on))\b/i.test(raw)) {
    title = 'Lost & Found Notice';
  } else if (/\b(?:church\s+bus(?:es)?|buses?\s+(?:will\s+)?(?:leave|depart|take\s+off))\b/i.test(raw)) {
    title = 'Church Transport Notice';
  } else if (accountDetails) {
    title = /\btithe|offering|giving|seed|building\s+fund|welfare\b/i.test(raw)
      ? 'Church Giving & Account Details'
      : 'Bank Account Details';
  } else if (/\b(?:car|vehicle|plate\s+number|parking\s+lot)\b/i.test(raw)) {
    title = 'Vehicle / Parking Notice';
  } else if (contactName && (phoneNumber || emailAddress) && !hasStrongNoticeWord) {
    title = `Contact Notice · ${contactName}`;
  } else if (contactName && !hasTrigger && !dayMatch) {
    title = `Attention · ${contactName}`;
  } else if (emailAddress && !hasTrigger && !dayMatch) {
    title = 'Contact Email Details';
  } else if (phoneNumber && !hasTrigger && !dayMatch) {
    title = 'Contact Phone Details';
  } else if (/\b(?:postponed|rescheduled|cancell?ed|moved\s+to)\b/i.test(raw)) {
    title = 'Schedule Update Notice';
  }

  if (!title) {
    const subjectMatch = titleSource.match(
      /^([A-Za-z0-9&'\-\s]{4,56}?)\s+(?:holds?|will\s+(?:hold|take\s+place|be\s+held|meet|begin|start|resume|commence)|is\s+(?:holding|coming\s+up|scheduled|happening|taking\s+place)|takes\s+place|comes\s+up|starts?|begins?|at\s+\d|in\s+the\b|every|this\s+coming|this|next|on\s+(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday))/i
    );
    if (subjectMatch?.[1]) {
      title = subjectMatch[1].replace(/^(?:our|the|a|an|that|all)\s+/i, '').trim();
    }
    if (!title || title.length < 4) {
      title = titleSource
        .split(/[.,;:]/)[0]
        .replace(/\s+(?:at\s+\d.*|in\s+the\s+.*)$/i, '')
        .split(/\s+/)
        .slice(0, 7)
        .join(' ')
        .trim();
    }
    title = title
      .replace(/\s+/g, ' ')
      .slice(0, 64)
      .split(/\s+/)
      .map((w) => (/^(?:and|of|the|for|in|at|to|with|&)$/i.test(w) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(' ');
    if (title.length > 0) title = title.charAt(0).toUpperCase() + title.slice(1);
    if (title.length < 4) title = 'Church Notice';
  }

  // Deduplicate by notice content (NOT solely by category title — so two different weddings or notices both stay!)
  const dedupProbe = `${stripped} ${phoneNumber || ''} ${emailAddress || ''} ${accountNumMatch?.[1] || ''}`.trim();
  if (
    isNearDuplicateText(stripped, existingTexts) ||
    isNearDuplicateText(dedupProbe, existingTexts)
  ) {
    return null;
  }

  let targetGroup = 'Entire Congregation';
  if (/\b(?:youths?|young\s+adults?|teens?|teenagers?)\b/i.test(raw)) targetGroup = 'Youth & Young Adults';
  else if (/\b(?:choir|choristers?|worship\s+team|singers?)\b/i.test(raw)) targetGroup = 'Choir & Worship Team';
  else if (/\b(?:women|sisters?|mothers?|ladies)\b/i.test(raw)) targetGroup = 'Women Fellowship';
  else if (/\b(?:men'?s?|brothers?|fathers?)\b/i.test(raw)) targetGroup = 'Men Fellowship';
  else if (/\b(?:workers?|ushers?|ministers?|leaders?|deacons?|elders?|media|protocol|welfare|evangelism|department)\b/i.test(raw)) targetGroup = 'Church Workers & Departments';
  else if (/\b(?:children|kids|sunday\s+school)\b/i.test(raw)) targetGroup = 'Children & Parents';
  else if (/\b(?:first[\s-]timers?|new\s+comers?|guests?|visitors?)\b/i.test(raw)) targetGroup = 'First-Timers & Guests';
  else if (/\b(?:couples?|married|husbands?\s+and\s+wives?)\b/i.test(raw)) targetGroup = 'Couples & Families';
  else if (/\b(?:singles?)\b/i.test(raw)) targetGroup = 'Singles Ministry';

  const dateText = dayMatch ? dayMatch[1].replace(/\s+/g, ' ').trim() : hasContactOrAccountSignal ? 'Notice' : 'Upcoming';
  const timeText = timeMatch
    ? timeMatch[1].replace(/\s+/g, ' ').trim().toUpperCase().replace(/A\.?M\.?/, 'AM').replace(/P\.?M\.?/, 'PM')
    : hasContactOrAccountSignal
    ? 'TBA'
    : 'See Details';
  const venue = venueMatch ? venueMatch[1].replace(/\s+/g, ' ').trim() : 'Main Sanctuary';

  const polishedBody = polishNoticeParagraph(stripped);
  if (polishedBody.length < 12) return null;

  const extraLines: string[] = [];
  if (contactName && !polishedBody.toLowerCase().includes(contactName.toLowerCase())) {
    extraLines.push(`Contact: ${contactName}`);
  }
  if (phoneNumber && !polishedBody.includes(phoneNumber)) {
    extraLines.push(`Phone: ${phoneNumber}`);
  }
  if (emailAddress && !polishedBody.toLowerCase().includes(emailAddress.toLowerCase())) {
    extraLines.push(`Email: ${emailAddress}`);
  }
  const summary = extraLines.length > 0 ? `${polishedBody}\n${extraLines.join(' · ')}` : polishedBody;

  return {
    title,
    dateText,
    timeText,
    venue,
    organizer: contactName || (targetGroup === 'Entire Congregation' ? 'Church Office' : targetGroup),
    targetGroup,
    summary,
    draftCopy: summary,
    contactName,
    phoneNumber,
    accountDetails,
    emailAddress,
    rawTranscript: raw.slice(0, 900),
  };
}

export interface DetectedListeningMode {
  mode: ListeningMode;
  stage: ServiceStage;
  confidence: number;
  reason: string;
}

/**
 * Classifies live church speech into operational listening modes:
 * hymn (explicit hymnal cues only), prayer, song, announcements, or sermon.
 */
export function detectListeningModeFromText(
  text: string,
  _currentMode: ListeningMode,
  explicitHymnal: boolean
): DetectedListeningMode | null {
  const raw = (text || '').trim();
  if (raw.length < 4) return null;

  // 1. Explicit hymnal cue always wins immediately
  if (explicitHymnal) {
    return {
      mode: 'hymn',
      stage: 'Congregational hymns',
      confidence: 0.96,
      reason: 'Explicit hymnal cue spoken',
    };
  }

  const bibleBooksList =
    '(?:genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|(?:(?:1|2|first|second)\\s+)?(?:samuel|kings|chronicles)|ezra|nehemiah|esther|job|psalms?|proverbs|ecclesiastes|isaiah|jeremiah|lamentations|ezekiel|daniel|hosea|joel|amos|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi|matthew|mark|luke|john|acts|romans|(?:(?:1|2|first|second)\\s+)?corinthians|galatians|ephesians|philippians|colossians|(?:(?:1|2|first|second)\\s+)?(?:thessalonians|timothy)|titus|philemon|hebrews|james|(?:(?:1|2|first|second)\\s+)?peter|(?:(?:1|2|3|first|second|third)\\s+)?john|jude|revelation)';
  const hasSpokenScriptureRef = new RegExp(
    `\\b${bibleBooksList}\\s+(?:chapter\\s+(?:number\\s+)?(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)|\\d{1,3}\\s*(?::\\s*\\d{1,3}|verse\\s+(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)))\\b`,
    'i'
  ).test(raw);

  // 2. Prayer cues (avoid triggering prayer when a soft phrase leads directly into a scripture reading)
  const hasStrongPrayerCue =
    /\b(?:bow\s+(?:down\s+)?your\s+heads?|close\s+your\s+eyes|in\s+jesus'?\s+(?:mighty\s+|precious\s+|matchless\s+)?name(?:\s+we\s+pray)?|heavenly\s+father|almighty\s+(?:god|father)|everlasting\s+father|father\s+in\s+the\s+name\s+of\s+jesus|receive\s+the\s+benediction|may\s+the\s+grace\s+of\s+our\s+lord)\b/i.test(
      raw
    );
  const hasPrayerCue =
    hasStrongPrayerCue ||
    (!hasSpokenScriptureRef &&
      /\b(?:let\s+us\s+pray|let'?s\s+pray|shall\s+we\s+pray|lift\s+(?:up\s+)?your\s+(?:voice|hands)\s+(?:and\s+pray|in\s+prayer|to\s+(?:pray|heaven))|begin\s+to\s+pray|open\s+your\s+mouth\s+and\s+pray|lord\s+we\s+(?:pray|thank\s+you|ask\s+you|declare|decree|commit)|we\s+decree\s+and\s+declare|say\s+after\s+me[,:\s]+(?:father|lord))\b/i.test(
        raw
      ));
  if (hasPrayerCue) {
    const isOpening = /\b(?:opening\s+prayer|commit\s+this\s+service|as\s+we\s+begin)\b/i.test(raw);
    const isBenediction = /\b(?:benediction|may\s+the\s+grace\s+of\s+our\s+lord)\b/i.test(raw);
    return {
      mode: 'prayer',
      stage: isBenediction ? 'Benediction' : isOpening ? 'Opening prayer' : 'Intercessory prayer',
      confidence: 0.93,
      reason: 'Prayer phrase detected',
    };
  }

  // 3. Spoken worship / praise song lead-in cues (non-hymn)
  if (
    /\b(?:let'?s\s+(?:sing|worship|praise\s+him\s+with|lift\s+(?:up\s+)?a\s+song)|sing\s+(?:with\s+me|this\s+song|along|unto\s+the\s+lord|hallelujah\s+together)|choir\s+(?:please\s+)?(?:lead\s+us|minister|take\s+us|give\s+us\s+a\s+song)|from\s+the\s+chorus|take\s+the\s+chorus|one\s+more\s+time\s+sing|praise\s+and\s+worship\s+team|welcome\s+the\s+choir|time\s+(?:for|of)\s+(?:high\s+)?(?:praise|worship))\b/i.test(
      raw
    )
  ) {
    const isPraise = /\b(?:praise|dance|rejoice|celebrate|clap|jump)\b/i.test(raw);
    return {
      mode: 'song',
      stage: isPraise ? 'High-energy praise' : 'Slow worship',
      confidence: 0.88,
      reason: 'Worship song cue detected',
    };
  }

  // 4. Announcements & Church Notices cue
  if (
    /\b(?:time\s+for\s+(?:our\s+|the\s+)?(?:announcements?|church\s+notices?|weekly\s+notices?|notices?|intimations?|family\s+news)|(?:listen|pay\s+attention)\s+to\s+the\s+(?:following\s+)?(?:announcements?|notices?|church\s+notices?)|here\s+are\s+(?:our|the|today'?s)\s+(?:announcements?|notices?|church\s+notices?|weekly\s+notices?)|family\s+(?:announcements?|news)|church\s+(?:announcements?|notices?)|weekly\s+notices?|parish\s+notices?|special\s+notices?|marriage\s+banns?|wedding\s+banns?|take\s+the\s+following\s+(?:announcements?|notices?)|^(?:announcements?|notices?|church\s+notices?|intimations?)[:.,\s])/i.test(
      raw
    )
  ) {
    return {
      mode: 'announcements',
      stage: 'Announcements',
      confidence: 0.9,
      reason: 'Announcements / church notices cue detected',
    };
  }

  // 4b. Sermon exit / offering / altar call / closing cues (leaves Sermon Mode when in Auto)
  if (
    /\b(?:time\s+(?:for|to\s+take|to\s+give)\s+(?:our\s+|the\s+)?(?:offering|tithes?)|bring\s+(?:your|our)\s+tithes?\s+and\s+offerings?|let'?s?\s+(?:give|take|collect)\s+(?:our\s+|the\s+)?offering|lift\s+(?:up\s+)?your\s+(?:offering|tithes?))\b/i.test(
      raw
    )
  ) {
    return {
      mode: 'auto',
      stage: 'Offering',
      confidence: 0.9,
      reason: 'Offering cue detected',
    };
  }
  if (
    /\b(?:altar\s+call|give\s+your\s+life\s+to\s+(?:christ|jesus)|come\s+forward\s+(?:to\s+the\s+altar|for\s+prayer|to\s+receive\s+christ)|if\s+you\s+want\s+to\s+give\s+your\s+life\s+to\s+(?:christ|jesus))\b/i.test(
      raw
    )
  ) {
    return {
      mode: 'prayer',
      stage: 'Altar call',
      confidence: 0.91,
      reason: 'Altar call cue detected',
    };
  }
  if (
    /\b(?:end\s+of\s+(?:my|the|today'?s)\s+(?:sermon|message|teaching)|that\s+(?:brings|is)\s+(?:us\s+to\s+)?the\s+end\s+of\s+(?:my|the|today'?s)\s+(?:sermon|message)|close\s+your\s+bibles?\b|thank\s+you\s+for\s+listening(?:\s+god\s+bless\s+you)?)\b/i.test(
      raw
    )
  ) {
    return {
      mode: 'auto',
      stage: 'Closing',
      confidence: 0.88,
      reason: 'Sermon conclusion cue detected',
    };
  }

  // 5a. Scripture reading cues (explicitly treated as Sermon Mode active)
  if (
    /\b(?:scripture\s+reading|read(?:ing)?\s+(?:from\s+)?the\s+scriptures?|our\s+(?:bible|scripture)\s+reading(?:\s+is\s+from)?|(?:first|second|third|old\s+testament|new\s+testament|epistle|gospel|responsive|congregational)\s+(?:bible\s+|scripture\s+)?reading|take\s+our\s+reading\s+from|today'?s\s+(?:bible\s+|scripture\s+)?reading\s+(?:is|comes)|stand\s+(?:up\s+)?for\s+the\s+reading\s+of|hear\s+the\s+word\s+of\s+the\s+lord|let'?s?\s+read\s+(?:from\s+)?the\s+(?:word|bible|scriptures?)|let\s+us\s+read\s+(?:from\s+)?(?:the\s+(?:word|bible|scriptures?)|together)|open\s+(?:your|our)\s+bibles?\b|let\s+us\s+open\s+(?:your|our)\s+bibles?\b)\b/i.test(
      raw
    )
  ) {
    return {
      mode: 'sermon',
      stage: 'Scripture reading',
      confidence: 0.92,
      reason: 'Scripture reading cue detected',
    };
  }

  // 5b. Sermon start / active preaching / scripture teaching cues
  if (
    hasSpokenScriptureRef ||
    /\b(?:(?:title|topic|theme)\s+of\s+(?:my|our|today'?s)\s+(?:message|sermon|teaching|word)|i\s+(?:want|am\s+here)\s+to\s+(?:preach|teach|share\s+(?:on|the\s+word|about)|speak\s+on)|open\s+your\s+bibles?\s+(?:with\s+me\s+)?to|turn\s+(?:your\s+bibles?\s+)?(?:with\s+me\s+)?to|let'?s?\s+(?:read\s+from|go\s+to\s+the\s+(?:word|book\s+of))|our\s+(?:bible\s+)?(?:text|reading)\s+(?:today|tonight|is\s+taken\s+from)|the\s+word\s+of\s+god\s+(?:says|for\s+today)|point\s+(?:number\s+)?(?:one|two|three|four|five|\d)|(?:first|second|third)\s+(?:key\s+)?point|write\s+this\s+down|in\s+my\s+sermon|today'?s\s+(?:message|sermon)|welcome\s+(?:to\s+the\s+pulpit|our\s+speaker)|the\s+book\s+of\s+(?:genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|samuel|kings|chronicles|ezra|nehemiah|esther|job|psalms?|proverbs|ecclesiastes|isaiah|jeremiah|ezekiel|daniel|hosea|joel|amos|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi|matthew|mark|luke|john|acts|romans|corinthians|galatians|ephesians|philippians|colossians|thessalonians|timothy|titus|philemon|hebrews|james|peter|jude|revelation))\b/i.test(
      raw
    )
  ) {
    return {
      mode: 'sermon',
      stage: 'Main sermon',
      confidence: 0.9,
      reason: 'Sermon / Scripture teaching cue detected',
    };
  }

  return null;
}
