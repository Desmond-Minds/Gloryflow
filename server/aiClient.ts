import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import type { AIEngineMode, IntelligenceCategory, ProviderModelOption } from '../shared/types.ts';

const ALLOWED_ENV_KEYS = new Set([
  'GEMINI_API_KEY',
  'HUGGINGFACE_API_KEY',
  'OPENAI_API_KEY',
  'DEEPGRAM_API_KEY',
  'ASSEMBLYAI_API_KEY',
  'AZURE_SPEECH_KEY',
  'AZURE_SPEECH_REGION',
  'OLLAMA_URL',
  'OLLAMA_MODEL',
  'LOCAL_SD_URL',
  'COMFYUI_URL',
  'GLORYFLOW_WHISPER_LANG',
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
  '# GLORYFLOW AI - Cloud & Local Open-Source AI Configuration',
  '# Paste each API key immediately after = (no extra spaces), save, then click Reload Config in Settings.',
  'GEMINI_API_KEY=',
  'HUGGINGFACE_API_KEY=',
  'OPENAI_API_KEY=',
  'DEEPGRAM_API_KEY=',
  'ASSEMBLYAI_API_KEY=',
  'AZURE_SPEECH_KEY=',
  'AZURE_SPEECH_REGION=eastus',
  'OLLAMA_URL=http://127.0.0.1:11434',
  'OLLAMA_MODEL=qwen2.5:7b',
  'LOCAL_SD_URL=http://127.0.0.1:7860',
  'COMFYUI_URL=http://127.0.0.1:8188',
  'GLORYFLOW_WHISPER_LANG=en',
];

const SECRET_ENV_KEYS = new Set([
  'GEMINI_API_KEY',
  'HUGGINGFACE_API_KEY',
  'OPENAI_API_KEY',
  'DEEPGRAM_API_KEY',
  'ASSEMBLYAI_API_KEY',
  'AZURE_SPEECH_KEY',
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
  const hasAzure = isAzureConfigured();

  return [
    {
      id: 'gemini-4-hydrogen',
      provider: 'Google AI',
      modelId: 'gemini-4-hydrogen',
      label: 'Gemini 4 Hydrogen (Reasoning, Recap & SVG Backdrop)',
      categories: ['scripture_reasoning', 'sermon_intelligence', 'worship_alignment', 'visual_composition'],
      requiresOnline: true,
      configured: hasGemini,
      latencyClass: 'low',
    },
    {
      id: 'gemini-3.5-flash-lite',
      provider: 'Google AI',
      modelId: 'gemini-3.5-flash-lite',
      label: 'Gemini 3.5 Flash Lite (Fast Economy)',
      categories: ['scripture_reasoning', 'sermon_intelligence', 'worship_alignment'],
      requiresOnline: true,
      configured: hasGemini,
      latencyClass: 'ultra-low',
    },
    {
      id: 'gemini-3.5-transcribe-live',
      provider: 'Google AI',
      modelId: 'gemini-3.5-transcribe-live',
      label: 'Gemini 3.5 Live Transcribe (Streaming Audio STT)',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasGemini,
      latencyClass: 'ultra-low',
    },
    {
      id: 'gemini-3.5-transcribe',
      provider: 'Google AI',
      modelId: 'gemini-3.5-transcribe',
      label: 'Gemini 3.5 Transcribe (Audio Clip STT)',
      categories: ['transcription', 'live_audio'],
      requiresOnline: true,
      configured: hasGemini,
      latencyClass: 'low',
    },
    {
      id: 'gemini-4-live',
      provider: 'Google AI',
      modelId: 'gemini-4-live',
      label: 'Gemini 4 Live (Multimodal Native Audio)',
      categories: ['live_audio', 'worship_alignment'],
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
      id: 'openai-whisper',
      provider: 'OpenAI',
      modelId: 'whisper-1',
      label: 'OpenAI Whisper (Speech-to-Text)',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasOpenAI,
      latencyClass: 'low',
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
      provider: 'Hugging Face (Open Source)',
      modelId: 'FLUX.1-schnell + Qwen2.5',
      label: 'Hugging Face Open-Source (FLUX.1 & Qwen2.5)',
      categories: ['sermon_intelligence', 'visual_composition'],
      requiresOnline: true,
      configured: hasHuggingFace,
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
      label: 'AssemblyAI Universal STT',
      categories: ['live_audio', 'transcription'],
      requiresOnline: true,
      configured: hasAssembly,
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
      id: 'ollama-local-llm',
      provider: 'Open-Source Local (Ollama)',
      modelId: 'ollama-local',
      label: 'Local Ollama (Offline LLM)',
      categories: ['sermon_intelligence', 'scripture_reasoning'],
      requiresOnline: false,
      configured: true,
      latencyClass: 'low',
    },
    {
      id: 'local-offline-extractive',
      provider: 'Local Fallback',
      modelId: 'offline-extractive',
      label: 'Built-in Offline Extractive Summarizer',
      categories: ['sermon_intelligence'],
      requiresOnline: false,
      configured: true,
      latencyClass: 'ultra-low',
    },
    {
      id: 'local-sd-visual',
      provider: 'Open-Source Local (SD / SVG)',
      modelId: 'sd-webui-forge',
      label: 'Local Stable Diffusion Forge (Offline)',
      categories: ['visual_composition'],
      requiresOnline: false,
      configured: true,
      latencyClass: 'standard',
    },
    {
      id: 'local-offline-svg',
      provider: 'Open-Source Local (SD / SVG)',
      modelId: 'sanctuary-svg',
      label: 'Built-in Offline Sanctuary Art (SVG)',
      categories: ['visual_composition'],
      requiresOnline: false,
      configured: true,
      latencyClass: 'ultra-low',
    },
    {
      id: 'local-phonetic-dtw',
      provider: 'Local Fallback',
      modelId: 'gloryflow-phonetic-dtw-v2',
      label: 'Offline Dual-Stage Whisper & Verified DB Matcher',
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
    if (category === 'sermon_intelligence') return 'ollama-local-llm';
    if (category === 'visual_composition') return 'local-sd-visual';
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
    return 'gemini-3.5-transcribe-live';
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
      message: 'Gemini quota reached (429). Switch engine mode to Balanced/Economy or check billing in Settings > Secrets.',
    };
  }
  return {
    status: 500,
    message: raw || 'Upstream AI service error',
  };
}
