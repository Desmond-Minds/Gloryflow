import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import type { AIEngineMode, IntelligenceCategory, ProviderModelOption } from '../shared/types.ts';

const ALLOWED_ENV_KEYS = new Set([
  'GEMINI_API_KEY',
  'DEEPGRAM_API_KEY',
  'ASSEMBLYAI_API_KEY',
  'GROQ_API_KEY',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
  'MISTRAL_API_KEY',
  'OPENAI_API_KEY',
  'HUGGINGFACE_API_KEY',
  'AZURE_SPEECH_KEY',
  'AZURE_SPEECH_REGION',
  'ANTHROPIC_API_KEY',
  'OPENROUTER_API_KEY',
  'TOGETHER_API_KEY',
  'FIREWORKS_API_KEY',
  'DEEPSEEK_API_KEY',
  'XAI_API_KEY',
  'PERPLEXITY_API_KEY',
]);

function getEnvCandidatePaths(): string[] {
  const paths: string[] = [];
  if (process.env.GLORYFLOW_DATA_DIR) {
    paths.push(path.join(path.resolve(process.env.GLORYFLOW_DATA_DIR), '.env'));
  }
  paths.push(path.resolve(process.cwd(), '.env'));
  return paths;
}

function loadAllowedEnvFromDisk(): string | null {
  let loadedFrom: string | null = null;
  for (const envPath of getEnvCandidatePaths()) {
    if (!fs.existsSync(envPath)) continue;
    try {
      const parsed = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
      for (const [k, v] of Object.entries(parsed)) {
        if (!ALLOWED_ENV_KEYS.has(k)) continue;
        const trimmed = (v || '').trim();
        if (trimmed.length > 0 && trimmed !== 'MY_GEMINI_API_KEY') {
          process.env[k] = trimmed;
        }
      }
      if (!loadedFrom) loadedFrom = envPath;
    } catch {
      // ignore malformed or unreadable .env
    }
  }
  return loadedFrom;
}

function buildClients(key: string) {
  return {
    ai: new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    }),
    liveAi: new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    }),
    audioAi: new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    }),
  };
}

loadAllowedEnvFromDisk();
const initialClients = buildClients(process.env.GEMINI_API_KEY || '');

export let ai = initialClients.ai;
export let liveAi = initialClients.liveAi;
export let audioAi = initialClients.audioAi;

export function applyVaultKeysToRuntimeEnv(envMap: Record<string, string>) {
  let geminiChanged = false;
  for (const [k, v] of Object.entries(envMap)) {
    const trimmed = (v || '').trim();
    if (!trimmed) continue;
    if (k === 'GEMINI_API_KEY' && process.env.GEMINI_API_KEY !== trimmed) {
      geminiChanged = true;
    }
    process.env[k] = trimmed;
  }
  if (geminiChanged) {
    const next = buildClients(process.env.GEMINI_API_KEY || '');
    ai = next.ai;
    liveAi = next.liveAi;
    audioAi = next.audioAi;
  }
}

export function reloadAiEnv(): {
  providers: ProviderModelOption[];
  loadedFrom: string | null;
  reloadedAt: string;
} {
  const loadedFrom = loadAllowedEnvFromDisk();
  const next = buildClients(process.env.GEMINI_API_KEY || '');
  ai = next.ai;
  liveAi = next.liveAi;
  audioAi = next.audioAi;
  return {
    providers: createProviderRegistry(),
    loadedFrom,
    reloadedAt: new Date().toISOString(),
  };
}

export function isGeminiConfigured(): boolean {
  return Boolean(
    process.env.GEMINI_API_KEY &&
      process.env.GEMINI_API_KEY.trim().length > 0 &&
      process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
  );
}

export interface EnvVarStatusItem {
  key: string;
  isSecret: boolean;
  configured: boolean;
  currentValue?: string;
}

const ENV_TEMPLATE_LINES = [
  '# GLORYFLOW AI - Cloud-First Multi-Provider AI & Speech Configuration',
  '# Paste each API key immediately after = (no extra spaces), save, then click Reload Config.',
  'GEMINI_API_KEY=',
  'CLOUDFLARE_API_TOKEN=',
  'CLOUDFLARE_ACCOUNT_ID=',
  'GROQ_API_KEY=',
  'MISTRAL_API_KEY=',
  'OPENAI_API_KEY=',
  'DEEPGRAM_API_KEY=',
  'ASSEMBLYAI_API_KEY=',
  'HUGGINGFACE_API_KEY=',
  'AZURE_SPEECH_KEY=',
  'AZURE_SPEECH_REGION=eastus',
  'ANTHROPIC_API_KEY=',
  'OPENROUTER_API_KEY=',
  'TOGETHER_API_KEY=',
  'FIREWORKS_API_KEY=',
  'DEEPSEEK_API_KEY=',
  'XAI_API_KEY=',
  'PERPLEXITY_API_KEY=',
];

const SECRET_ENV_KEYS = new Set([
  'GEMINI_API_KEY',
  'DEEPGRAM_API_KEY',
  'ASSEMBLYAI_API_KEY',
  'GROQ_API_KEY',
  'CLOUDFLARE_API_TOKEN',
  'MISTRAL_API_KEY',
  'OPENAI_API_KEY',
  'HUGGINGFACE_API_KEY',
  'AZURE_SPEECH_KEY',
  'ANTHROPIC_API_KEY',
  'OPENROUTER_API_KEY',
  'TOGETHER_API_KEY',
  'FIREWORKS_API_KEY',
  'DEEPSEEK_API_KEY',
  'XAI_API_KEY',
  'PERPLEXITY_API_KEY',
]);

export function getEnvStatusSummary(): {
  envFilePath: string;
  envFileExists: boolean;
  isDesktopDataDir: boolean;
  template: string;
  variables: EnvVarStatusItem[];
} {
  const candidates = getEnvCandidatePaths();
  const existingPath = candidates.find((p) => fs.existsSync(p)) || null;
  const targetPath = existingPath || candidates[0] || path.resolve(process.cwd(), '.env');

  const variables: EnvVarStatusItem[] = Array.from(ALLOWED_ENV_KEYS).map((key) => {
    const raw = (process.env[key] || '').trim();
    const isSecret = SECRET_ENV_KEYS.has(key);
    const configured =
      key === 'GEMINI_API_KEY'
        ? isGeminiConfigured()
        : raw.length > 0 && raw !== 'MY_GEMINI_API_KEY';
    return isSecret
      ? { key, isSecret: true, configured }
      : { key, isSecret: false, configured, currentValue: raw || undefined };
  });

  return {
    envFilePath: targetPath,
    envFileExists: Boolean(existingPath),
    isDesktopDataDir: Boolean(process.env.GLORYFLOW_DATA_DIR),
    template: ENV_TEMPLATE_LINES.join('\n'),
    variables,
  };
}

export function isHuggingFaceConfigured(): boolean {
  return Boolean(process.env.HUGGINGFACE_API_KEY && process.env.HUGGINGFACE_API_KEY.trim().length > 0);
}

export function isOpenAIConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim().length > 0);
}

export function isDeepgramConfigured(): boolean {
  return Boolean(process.env.DEEPGRAM_API_KEY && process.env.DEEPGRAM_API_KEY.trim().length > 0);
}

export function isAssemblyAIConfigured(): boolean {
  return Boolean(process.env.ASSEMBLYAI_API_KEY && process.env.ASSEMBLYAI_API_KEY.trim().length > 0);
}

export function isGroqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim().length > 0);
}

export function isCloudflareConfigured(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_API_TOKEN &&
      process.env.CLOUDFLARE_API_TOKEN.trim().length > 0 &&
      process.env.CLOUDFLARE_ACCOUNT_ID &&
      process.env.CLOUDFLARE_ACCOUNT_ID.trim().length > 0
  );
}

export function isMistralConfigured(): boolean {
  return Boolean(process.env.MISTRAL_API_KEY && process.env.MISTRAL_API_KEY.trim().length > 0);
}

export function isAzureConfigured(): boolean {
  return Boolean(
    process.env.AZURE_SPEECH_KEY &&
      process.env.AZURE_SPEECH_KEY.trim().length > 0 &&
      process.env.AZURE_SPEECH_REGION &&
      process.env.AZURE_SPEECH_REGION.trim().length > 0
  );
}

export function createProviderRegistry(): ProviderModelOption[] {
  const hasGemini = isGeminiConfigured();
  const hasHuggingFace = isHuggingFaceConfigured();
  const hasOpenAI = isOpenAIConfigured();
  const hasDeepgram = isDeepgramConfigured();
  const hasAssembly = isAssemblyAIConfigured();
  const hasGroq = isGroqConfigured();
  const hasCloudflare = isCloudflareConfigured();
  const hasMistral = isMistralConfigured();
  const hasAzure = isAzureConfigured();

  return [
    {
      id: 'gemini-transcribe-live-1',
      provider: 'Google Gemini Live',
      modelId: 'gemini-transcribe-live-1',
      label: 'Gemini Transcribe Live 1 (Primary Live STT · Auto-Backup)',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasGemini,
      latencyClass: 'ultra-low',
    },
    {
      id: 'gemini-3.5-transcribe-live',
      provider: 'Google Gemini Live',
      modelId: 'gemini-3.5-transcribe-live',
      label: 'Gemini 3.5 Transcribe Live (Automatic Backup Streaming STT)',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasGemini,
      latencyClass: 'ultra-low',
    },
    {
      id: 'gemini-4-live',
      provider: 'Google Gemini Live',
      modelId: 'gemini-4-live',
      label: 'Gemini 4 Live (Multimodal Streaming Audio)',
      categories: ['live_audio', 'worship_alignment'],
      requiresOnline: true,
      configured: hasGemini,
      latencyClass: 'ultra-low',
    },
    {
      id: 'gemini-4-live-translate',
      provider: 'Google Gemini Live',
      modelId: 'gemini-4-live-translate',
      label: 'Gemini 4 Live Translate (Streaming Audio + English Translation)',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasGemini,
      latencyClass: 'ultra-low',
    },
    {
      id: 'gemini-3.5-transcribe',
      provider: 'Google Gemini Live',
      modelId: 'gemini-3.5-transcribe',
      label: 'Gemini 3.5 Transcribe (Cloud Audio Chunk STT)',
      categories: ['transcription', 'live_audio'],
      requiresOnline: true,
      configured: hasGemini,
      latencyClass: 'low',
    },
    {
      id: 'gemini-helium',
      provider: 'Google AI',
      modelId: 'gemini-helium',
      label: 'Gemini Flash / Helium (Free-Tier Audio Chunk STT)',
      categories: ['live_audio', 'transcription', 'scripture_reasoning', 'sermon_intelligence'],
      requiresOnline: true,
      configured: hasGemini,
      latencyClass: 'low',
    },
    {
      id: 'deepgram-nova',
      provider: 'Deepgram',
      modelId: 'nova-3',
      label: 'Deepgram Nova-3 Streaming STT',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasDeepgram,
      latencyClass: 'ultra-low',
    },
    {
      id: 'assemblyai-streaming',
      provider: 'AssemblyAI',
      modelId: 'universal-2',
      label: 'AssemblyAI Universal Streaming STT',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasAssembly,
      latencyClass: 'low',
    },
    {
      id: 'groq-whisper',
      provider: 'Groq Cloud STT',
      modelId: 'whisper-large-v3-turbo',
      label: 'Groq Whisper Large V3 Turbo (Ultra-Fast Cloud)',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasGroq,
      latencyClass: 'ultra-low',
    },
    {
      id: 'cloudflare-whisper',
      provider: 'Cloudflare Workers AI',
      modelId: '@cf/openai/whisper-large-v3-turbo',
      label: 'Cloudflare Workers AI Whisper Large V3 Turbo',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasCloudflare,
      latencyClass: 'low',
    },
    {
      id: 'mistral-voxtral',
      provider: 'Mistral Voxtral',
      modelId: 'voxtral-mini-latest',
      label: 'Mistral Voxtral Mini Speech-to-Text',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasMistral,
      latencyClass: 'low',
    },
    {
      id: 'openai-whisper',
      provider: 'OpenAI',
      modelId: 'whisper-1',
      label: 'OpenAI Whisper (Cloud Speech-to-Text)',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasOpenAI,
      latencyClass: 'low',
    },
    {
      id: 'azure-ai-speech',
      provider: 'Azure AI Speech',
      modelId: 'azure-speech-v2',
      label: 'Azure AI Speech (Key + Region)',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasAzure,
      latencyClass: 'low',
    },
    {
      id: 'gemini-4-hydrogen',
      provider: 'Google AI',
      modelId: 'gemini-4-hydrogen',
      label: 'Gemini 4 Hydrogen (Sermon Intelligence & Sanctuary Art)',
      categories: ['scripture_reasoning', 'sermon_intelligence', 'worship_alignment', 'visual_composition'],
      requiresOnline: true,
      configured: hasGemini,
      latencyClass: 'low',
    },
    {
      id: 'gemini-3.5-flash-lite',
      provider: 'Google AI',
      modelId: 'gemini-3.5-flash-lite',
      label: 'Gemini 3.5 Flash Lite (Ultra-Fast Free-Tier Audio & Assistant)',
      categories: ['live_audio', 'transcription', 'scripture_reasoning', 'sermon_intelligence', 'worship_alignment'],
      requiresOnline: true,
      configured: hasGemini,
      latencyClass: 'ultra-low',
    },
    {
      id: 'openai-gpt-4o-mini',
      provider: 'OpenAI',
      modelId: 'gpt-4o-mini',
      label: 'OpenAI GPT-4o Mini (Fast Summarizer & Reasoning)',
      categories: ['sermon_intelligence', 'scripture_reasoning', 'worship_alignment'],
      requiresOnline: true,
      configured: hasOpenAI,
      latencyClass: 'low',
    },
    {
      id: 'openai-gpt-4o',
      provider: 'OpenAI',
      modelId: 'gpt-4o',
      label: 'OpenAI GPT-4o (High-Accuracy Summarizer)',
      categories: ['sermon_intelligence', 'scripture_reasoning'],
      requiresOnline: true,
      configured: hasOpenAI,
      latencyClass: 'standard',
    },
    {
      id: 'openai-gpt-image',
      provider: 'OpenAI',
      modelId: 'gpt-image-1',
      label: 'OpenAI GPT Image 1 (Stage Backgrounds)',
      categories: ['visual_composition'],
      requiresOnline: true,
      configured: hasOpenAI,
      latencyClass: 'standard',
    },
    {
      id: 'huggingface-open-source',
      provider: 'Hugging Face',
      modelId: 'FLUX.1-schnell + Qwen2.5',
      label: 'Hugging Face Cloud (FLUX.1-schnell & Qwen2.5)',
      categories: ['sermon_intelligence', 'visual_composition'],
      requiresOnline: true,
      configured: hasHuggingFace,
      latencyClass: 'low',
    },
    {
      id: 'local-offline-extractive',
      provider: 'Lightweight Offline Fallback',
      modelId: 'offline-extractive',
      label: 'Lightweight Offline Extractive Summarizer (Emergency Fallback)',
      categories: ['sermon_intelligence'],
      requiresOnline: false,
      configured: true,
      latencyClass: 'ultra-low',
    },
    {
      id: 'local-offline-svg',
      provider: 'Lightweight Offline Fallback',
      modelId: 'sanctuary-svg',
      label: 'Lightweight Sanctuary Art SVG (Instant Offline Backdrop)',
      categories: ['visual_composition'],
      requiresOnline: false,
      configured: true,
      latencyClass: 'ultra-low',
    },
    {
      id: 'builtin-whisper-tiny-en',
      provider: 'OpenAI Whisper (Offline)',
      modelId: 'whisper-tiny.en (Fast Live)',
      label: 'OpenAI Whisper Tiny EN (Built-In Offline · Fast)',
      categories: ['live_audio', 'transcription'],
      requiresOnline: false,
      configured: true,
      latencyClass: 'ultra-low',
    },
    {
      id: 'builtin-whisper-base-en',
      provider: 'OpenAI Whisper (Offline)',
      modelId: 'whisper-base.en (Higher Accuracy)',
      label: 'OpenAI Whisper Base EN (Built-In Offline · Accurate)',
      categories: ['live_audio', 'transcription'],
      requiresOnline: false,
      configured: true,
      latencyClass: 'low',
    },
    {
      id: 'local-phonetic-dtw',
      provider: 'Lightweight Offline Fallback',
      modelId: 'gloryflow-offline-emergency',
      label: 'Lightweight Offline Emergency Speech & Local Bible DB',
      categories: ['worship_alignment', 'scripture_reasoning', 'live_audio', 'transcription'],
      requiresOnline: false,
      configured: true,
      latencyClass: 'ultra-low',
    },
  ];
}

export function resolveModelForTask(
  mode: AIEngineMode,
  category: IntelligenceCategory,
  selectedProviders: Record<IntelligenceCategory, string>
): string {
  if (mode === 'offline') {
    if (category === 'sermon_intelligence') return 'local-offline-extractive';
    if (category === 'visual_composition') return 'local-offline-svg';
    return 'local-phonetic-dtw';
  }
  const preferred = selectedProviders[category];
  if (preferred && preferred !== 'auto') {
    return preferred;
  }
  if (mode === 'economy' && (category === 'scripture_reasoning' || category === 'worship_alignment')) {
    return 'gemini-3.5-flash-lite';
  }
  if (category === 'live_audio' || category === 'transcription') {
    return 'gemini-transcribe-live-1';
  }
  return 'gemini-4-hydrogen';
}

export function extractGeminiErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'Gemini API permission denied. Please check your GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('400')) {
    return {
      status: 400,
      message: `Gemini request error: ${raw}`,
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Gemini quota reached (429). Automatic failover will route to standby cloud providers.',
    };
  }
  return {
    status: 500,
    message: raw || 'Upstream AI service error',
  };
}
