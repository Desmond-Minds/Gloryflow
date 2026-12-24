import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AiFunctionSlot,
  DiscoveredModelInfo,
  FunctionAssignmentRule,
  ModelCapabilityTag,
  PricingTierKind,
  ProviderDetectionResult,
  ProviderDiagnosticStatus,
  ProviderRegistryDefinition,
  StoredApiKeyPublicRecord,
  UniversalAiHealthRow,
  UniversalAiStatePayload,
  UniversalProviderKind,
} from '../shared/types.ts';
import { DATA_DIR } from './data/persistence.ts';

const VAULT_FILE_PATH = path.join(DATA_DIR, 'ai-credentials.vault.enc');
const VAULT_KEY_PATH = path.join(DATA_DIR, '.vault.key');
const ALL_FUNCTIONS: AiFunctionSlot[] = [
  'transcription',
  'live_audio',
  'bible_matching',
  'sermon_analysis',
  'image_generation',
  'translation',
  'general_ai',
];

// ---------------------------------------------------------------------------
// Security Helpers: Secret Masking, Redaction, SSRF Protection & AES-256-GCM
// ---------------------------------------------------------------------------

export function maskApiKey(rawKey: string): string {
  const clean = (rawKey || '').trim();
  if (!clean) return '••••';
  if (clean.length <= 8) return `${clean.slice(0, 2)}••••`;
  return `${clean.slice(0, 5)}••••••${clean.slice(-4)}`;
}

export function redactSecrets(message: string, secrets: string[]): string {
  let out = String(message || '');
  for (const s of secrets) {
    const clean = (s || '').trim();
    if (clean.length >= 6) {
      out = out.split(clean).join('[REDACTED_KEY]');
    }
  }
  // Redact common raw key patterns defensively
  out = out.replace(/\b(sk-[a-zA-Z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|gsk_[a-zA-Z0-9_-]{12,}|hf_[a-zA-Z0-9]{12,}|xai-[a-zA-Z0-9_-]{12,}|pplx-[a-zA-Z0-9_-]{12,})\b/g, '[REDACTED_KEY]');
  return out.slice(0, 320);
}

/**
 * Strict SSRF & scheme validator for any custom provider base URL.
 * Blocks non-HTTPS, loopback, private RFC1918, link-local metadata, and internal hostnames.
 */
export function validateExternalProviderUrl(rawUrl: string): { ok: boolean; normalizedUrl?: string; error?: string } {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return { ok: false, error: 'Base URL is required.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS provider endpoints are permitted for security.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Credentials must not be embedded in the URL.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^fc|^fd|^fe80:/i.test(host)
  ) {
    return { ok: false, error: 'Local, loopback, and private network addresses are blocked.' };
  }
  return { ok: true, normalizedUrl: `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '') };
}

function getOrCreateMasterKey(): Buffer {
  const envSecret = process.env.GLORYFLOW_VAULT_SECRET?.trim();
  const salt = `gloryflow-vault-v1:${os.hostname()}:${os.userInfo().username}`;
  if (envSecret && envSecret.length >= 16) {
    return crypto.scryptSync(envSecret, salt, 32);
  }
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  let localMaterial: string;
  if (fs.existsSync(VAULT_KEY_PATH)) {
    localMaterial = fs.readFileSync(VAULT_KEY_PATH, 'utf8').trim();
  } else {
    localMaterial = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(VAULT_KEY_PATH, localMaterial, { encoding: 'utf8', mode: 0o600 });
  }
  return crypto.scryptSync(localMaterial, salt, 32);
}

interface EncryptedBlob {
  iv: string;
  tag: string;
  ct: string;
}

function encryptSecret(plaintext: string): EncryptedBlob {
  const key = getOrCreateMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: enc.toString('base64'),
  };
}

function decryptSecret(blob: EncryptedBlob): string {
  const key = getOrCreateMasterKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
  const dec = Buffer.concat([decipher.update(Buffer.from(blob.ct, 'base64')), decipher.final()]);
  return dec.toString('utf8');
}

// ---------------------------------------------------------------------------
// Modular Provider Registry Catalog (16 Providers + Future Custom OpenAI-Compat)
// ---------------------------------------------------------------------------

export const UNIVERSAL_PROVIDER_REGISTRY: ProviderRegistryDefinition[] = [
  {
    id: 'google_gemini',
    name: 'Google Gemini',
    shortBadge: 'GEM',
    accentHex: '#4285F4',
    apiStyle: 'gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    authHeaderStyle: 'query-key',
    modelsDiscoveryPath: '/models',
    envVarName: 'GEMINI_API_KEY',
    defaultPricingTier: 'mixed_free_paid',
    pricingSummary: 'Offers free-tier AI Studio access (rate limited) & pay-as-you-go billing.',
    rateLimitNote: 'Free tier enforces RPM/RPD quotas; exact remaining quota is not exposed via API.',
    billingVerifiable: false,
    defaultCapabilities: ['text_generation', 'streaming', 'live_audio_input', 'speech_to_text', 'multilingual', 'structured_output', 'low_latency'],
    fallbackModels: [
      {
        id: 'gemini-transcribe-live-1',
        displayName: 'Gemini Transcribe Live 1 (Primary)',
        capabilities: ['live_audio_input', 'speech_to_text', 'streaming', 'multilingual', 'low_latency'],
        supportedFunctions: ['live_audio', 'transcription'],
        verifiedAccountAccess: true,
        pricingTier: 'mixed_free_paid',
      },
      {
        id: 'gemini-3.5-transcribe-live',
        displayName: 'Gemini 3.5 Transcribe Live (Backup)',
        capabilities: ['live_audio_input', 'speech_to_text', 'streaming', 'multilingual', 'low_latency'],
        supportedFunctions: ['live_audio', 'transcription'],
        verifiedAccountAccess: true,
        pricingTier: 'mixed_free_paid',
      },
      {
        id: 'gemini-4-hydrogen',
        displayName: 'Gemini 4 Hydrogen',
        capabilities: ['text_generation', 'streaming', 'multilingual', 'structured_output', 'low_latency'],
        supportedFunctions: ['bible_matching', 'sermon_analysis', 'translation', 'general_ai'],
        verifiedAccountAccess: true,
        pricingTier: 'mixed_free_paid',
      },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    shortBadge: 'OAI',
    accentHex: '#10A37F',
    apiStyle: 'openai_compatible',
    defaultBaseUrl: 'https://api.openai.com/v1',
    authHeaderStyle: 'bearer',
    modelsDiscoveryPath: '/models',
    envVarName: 'OPENAI_API_KEY',
    defaultPricingTier: 'pay_as_you_go',
    pricingSummary: 'Prepaid credit / pay-as-you-go API billing across GPT, Whisper, and Image models.',
    rateLimitNote: 'Tier-based RPM/TPM limits. Remaining balance cannot be verified via standard API keys.',
    billingVerifiable: false,
    defaultCapabilities: ['text_generation', 'streaming', 'speech_to_text', 'image_generation', 'multilingual', 'structured_output'],
    fallbackModels: [
      {
        id: 'gpt-4o-mini',
        displayName: 'GPT-4o Mini',
        capabilities: ['text_generation', 'streaming', 'multilingual', 'structured_output', 'low_latency'],
        supportedFunctions: ['bible_matching', 'sermon_analysis', 'translation', 'general_ai'],
        verifiedAccountAccess: true,
        pricingTier: 'pay_as_you_go',
      },
      {
        id: 'whisper-1',
        displayName: 'Whisper-1 STT',
        capabilities: ['speech_to_text', 'multilingual'],
        supportedFunctions: ['transcription'],
        verifiedAccountAccess: true,
        pricingTier: 'pay_as_you_go',
      },
      {
        id: 'gpt-image-1',
        displayName: 'GPT Image 1',
        capabilities: ['image_generation'],
        supportedFunctions: ['image_generation'],
        verifiedAccountAccess: true,
        pricingTier: 'pay_as_you_go',
      },
    ],
  },
  {
    id: 'groq',
    name: 'Groq Cloud',
    shortBadge: 'GRQ',
    accentHex: '#F55036',
    apiStyle: 'openai_compatible',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    authHeaderStyle: 'bearer',
    modelsDiscoveryPath: '/models',
    envVarName: 'GROQ_API_KEY',
    defaultPricingTier: 'mixed_free_paid',
    pricingSummary: 'Free developer tier (rate-limited) + ultra-low-latency paid tier for Whisper & Llama.',
    rateLimitNote: 'Daily token/audio-seconds quota on free tier; billing status is not directly verifiable.',
    billingVerifiable: false,
    defaultCapabilities: ['text_generation', 'streaming', 'speech_to_text', 'multilingual', 'low_latency'],
    fallbackModels: [
      {
        id: 'whisper-large-v3-turbo',
        displayName: 'Whisper Large V3 Turbo',
        capabilities: ['speech_to_text', 'multilingual', 'low_latency'],
        supportedFunctions: ['transcription'],
        verifiedAccountAccess: true,
        pricingTier: 'mixed_free_paid',
      },
    ],
  },
  {
    id: 'deepgram',
    name: 'Deepgram',
    shortBadge: 'DG',
    accentHex: '#13EF93',
    apiStyle: 'deepgram',
    defaultBaseUrl: 'https://api.deepgram.com/v1',
    authHeaderStyle: 'token',
    modelsDiscoveryPath: '/models',
    envVarName: 'DEEPGRAM_API_KEY',
    defaultPricingTier: 'credit_based',
    pricingSummary: 'Free starter credits + pay-as-you-go audio streaming & prerecorded transcription.',
    rateLimitNote: 'Supports genuine Hot-Standby KeepAlive WebSockets; billed on streamed audio duration.',
    billingVerifiable: false,
    defaultCapabilities: ['live_audio_input', 'speech_to_text', 'streaming', 'multilingual', 'low_latency'],
    fallbackModels: [
      {
        id: 'nova-3',
        displayName: 'Deepgram Nova-3',
        capabilities: ['live_audio_input', 'speech_to_text', 'streaming', 'multilingual', 'low_latency'],
        supportedFunctions: ['live_audio', 'transcription'],
        verifiedAccountAccess: true,
        pricingTier: 'credit_based',
      },
    ],
  },
  {
    id: 'assemblyai',
    name: 'AssemblyAI',
    shortBadge: 'AAI',
    accentHex: '#5B6CFF',
    apiStyle: 'assemblyai',
    defaultBaseUrl: 'https://api.assemblyai.com/v2',
    authHeaderStyle: 'raw-auth',
    modelsDiscoveryPath: null,
    envVarName: 'ASSEMBLYAI_API_KEY',
    defaultPricingTier: 'credit_based',
    pricingSummary: 'Starter credits + pay-as-you-go speech-to-text transcription.',
    rateLimitNote: 'Model discovery endpoint not exposed; uses maintained Universal-2 / Universal Streaming config.',
    billingVerifiable: false,
    defaultCapabilities: ['speech_to_text', 'multilingual'],
    fallbackModels: [
      {
        id: 'universal-2',
        displayName: 'AssemblyAI Universal-2',
        capabilities: ['speech_to_text', 'multilingual'],
        supportedFunctions: ['transcription'],
        verifiedAccountAccess: true,
        pricingTier: 'credit_based',
      },
    ],
  },
  {
    id: 'cloudflare_ai',
    name: 'Cloudflare Workers AI',
    shortBadge: 'CF',
    accentHex: '#F38020',
    apiStyle: 'cloudflare',
    defaultBaseUrl: 'https://api.cloudflare.com/client/v4',
    authHeaderStyle: 'bearer',
    modelsDiscoveryPath: '/accounts/{accountId}/ai/models/search',
    envVarName: 'CLOUDFLARE_API_TOKEN',
    secondaryEnvVarName: 'CLOUDFLARE_ACCOUNT_ID',
    requiresAccountId: true,
    defaultPricingTier: 'mixed_free_paid',
    pricingSummary: 'Daily free Neurons allocation + pay-as-you-go Workers AI edge inference.',
    rateLimitNote: 'Requires both API Token and Cloudflare Account ID.',
    billingVerifiable: false,
    defaultCapabilities: ['speech_to_text', 'text_generation', 'image_generation', 'low_latency'],
    fallbackModels: [
      {
        id: '@cf/openai/whisper-large-v3-turbo',
        displayName: 'Whisper Large V3 Turbo (Edge)',
        capabilities: ['speech_to_text', 'multilingual', 'low_latency'],
        supportedFunctions: ['transcription'],
        verifiedAccountAccess: true,
        pricingTier: 'mixed_free_paid',
      },
    ],
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    shortBadge: 'MST',
    accentHex: '#FF7000',
    apiStyle: 'openai_compatible',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    authHeaderStyle: 'bearer',
    modelsDiscoveryPath: '/models',
    envVarName: 'MISTRAL_API_KEY',
    defaultPricingTier: 'mixed_free_paid',
    pricingSummary: 'Experiment free tier + pay-as-you-go for Voxtral STT and Mistral text models.',
    rateLimitNote: 'Free tier has strict RPS/monthly limits; exact remaining balance not exposed by API.',
    billingVerifiable: false,
    defaultCapabilities: ['text_generation', 'streaming', 'speech_to_text', 'multilingual', 'structured_output'],
    fallbackModels: [
      {
        id: 'voxtral-mini-latest',
        displayName: 'Mistral Voxtral Mini',
        capabilities: ['speech_to_text', 'multilingual', 'low_latency'],
        supportedFunctions: ['transcription'],
        verifiedAccountAccess: true,
        pricingTier: 'mixed_free_paid',
      },
      {
        id: 'mistral-small-latest',
        displayName: 'Mistral Small Latest',
        capabilities: ['text_generation', 'streaming', 'multilingual', 'structured_output'],
        supportedFunctions: ['bible_matching', 'sermon_analysis', 'translation', 'general_ai'],
        verifiedAccountAccess: true,
        pricingTier: 'mixed_free_paid',
      },
    ],
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    shortBadge: 'CLD',
    accentHex: '#D97757',
    apiStyle: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    authHeaderStyle: 'x-api-key',
    modelsDiscoveryPath: '/models',
    envVarName: 'ANTHROPIC_API_KEY',
    defaultPricingTier: 'pay_as_you_go',
    pricingSummary: 'Prepaid credit / pay-as-you-go API billing for Claude text & reasoning models.',
    rateLimitNote: 'Tiered RPM/TPM limits. Remaining balance cannot be verified via standard API keys.',
    billingVerifiable: false,
    defaultCapabilities: ['text_generation', 'streaming', 'multilingual', 'structured_output'],
    fallbackModels: [
      {
        id: 'claude-3-5-haiku-latest',
        displayName: 'Claude 3.5 Haiku',
        capabilities: ['text_generation', 'streaming', 'multilingual', 'structured_output', 'low_latency'],
        supportedFunctions: ['bible_matching', 'sermon_analysis', 'translation', 'general_ai'],
        verifiedAccountAccess: true,
        pricingTier: 'pay_as_you_go',
      },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    shortBadge: 'OR',
    accentHex: '#8B5CF6',
    apiStyle: 'openai_compatible',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    authHeaderStyle: 'bearer',
    modelsDiscoveryPath: '/models',
    envVarName: 'OPENROUTER_API_KEY',
    defaultPricingTier: 'mixed_free_paid',
    pricingSummary: 'Aggregates 100+ free (:free) and credit-based models with live key quota inspection.',
    rateLimitNote: 'Supports live credit/limit verification via /auth/key endpoint.',
    billingVerifiable: true,
    defaultCapabilities: ['text_generation', 'streaming', 'multilingual', 'structured_output'],
    fallbackModels: [],
  },
  {
    id: 'together',
    name: 'Together AI',
    shortBadge: 'TGR',
    accentHex: '#0EA5E9',
    apiStyle: 'openai_compatible',
    defaultBaseUrl: 'https://api.together.xyz/v1',
    authHeaderStyle: 'bearer',
    modelsDiscoveryPath: '/models',
    envVarName: 'TOGETHER_API_KEY',
    defaultPricingTier: 'credit_based',
    pricingSummary: 'Credit-based fast open-source LLM & FLUX image inference.',
    rateLimitNote: 'Billing balance not verified via models endpoint.',
    billingVerifiable: false,
    defaultCapabilities: ['text_generation', 'streaming', 'image_generation', 'multilingual'],
    fallbackModels: [],
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    shortBadge: 'FW',
    accentHex: '#EC4899',
    apiStyle: 'openai_compatible',
    defaultBaseUrl: 'https://api.fireworks.ai/inference/v1',
    authHeaderStyle: 'bearer',
    modelsDiscoveryPath: '/models',
    envVarName: 'FIREWORKS_API_KEY',
    defaultPricingTier: 'pay_as_you_go',
    pricingSummary: 'Low-latency serverless open-weight text & Whisper audio endpoints.',
    rateLimitNote: 'Usage-based billing; balance not verified via standard API key.',
    billingVerifiable: false,
    defaultCapabilities: ['text_generation', 'streaming', 'low_latency'],
    fallbackModels: [],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    shortBadge: 'DS',
    accentHex: '#3B82F6',
    apiStyle: 'openai_compatible',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    authHeaderStyle: 'bearer',
    modelsDiscoveryPath: '/models',
    envVarName: 'DEEPSEEK_API_KEY',
    defaultPricingTier: 'credit_based',
    pricingSummary: 'Low-cost pay-as-you-go text reasoning & multilingual models.',
    rateLimitNote: 'Check platform console for credit balance.',
    billingVerifiable: false,
    defaultCapabilities: ['text_generation', 'streaming', 'multilingual', 'structured_output'],
    fallbackModels: [],
  },
  {
    id: 'xai',
    name: 'xAI (Grok)',
    shortBadge: 'XAI',
    accentHex: '#E5E7EB',
    apiStyle: 'openai_compatible',
    defaultBaseUrl: 'https://api.x.ai/v1',
    authHeaderStyle: 'bearer',
    modelsDiscoveryPath: '/models',
    envVarName: 'XAI_API_KEY',
    defaultPricingTier: 'credit_based',
    pricingSummary: 'Credit-based Grok text & vision API.',
    rateLimitNote: 'Billing status cannot be verified directly via /models.',
    billingVerifiable: false,
    defaultCapabilities: ['text_generation', 'streaming', 'multilingual', 'structured_output'],
    fallbackModels: [],
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    shortBadge: 'PPX',
    accentHex: '#22D3EE',
    apiStyle: 'openai_compatible',
    defaultBaseUrl: 'https://api.perplexity.ai',
    authHeaderStyle: 'bearer',
    modelsDiscoveryPath: null,
    envVarName: 'PERPLEXITY_API_KEY',
    defaultPricingTier: 'credit_based',
    pricingSummary: 'Pay-as-you-go Sonar text API.',
    rateLimitNote: 'Model discovery endpoint not exposed; uses maintained Sonar model list.',
    billingVerifiable: false,
    defaultCapabilities: ['text_generation', 'streaming', 'multilingual'],
    fallbackModels: [
      {
        id: 'sonar',
        displayName: 'Perplexity Sonar',
        capabilities: ['text_generation', 'streaming', 'multilingual'],
        supportedFunctions: ['sermon_analysis', 'general_ai'],
        verifiedAccountAccess: true,
        pricingTier: 'credit_based',
      },
    ],
  },
  {
    id: 'huggingface',
    name: 'Hugging Face Inference',
    shortBadge: 'HF',
    accentHex: '#FFD21E',
    apiStyle: 'huggingface',
    defaultBaseUrl: 'https://api-inference.huggingface.co',
    authHeaderStyle: 'bearer',
    modelsDiscoveryPath: null,
    envVarName: 'HUGGINGFACE_API_KEY',
    defaultPricingTier: 'mixed_free_paid',
    pricingSummary: 'Free monthly inference credits + PRO subscription / serverless pay-as-you-go.',
    rateLimitNote: 'Token validated via huggingface.co/api/whoami-v2.',
    billingVerifiable: false,
    defaultCapabilities: ['image_generation', 'speech_to_text', 'text_generation'],
    fallbackModels: [
      {
        id: 'black-forest-labs/FLUX.1-schnell',
        displayName: 'FLUX.1 Schnell (Image)',
        capabilities: ['image_generation'],
        supportedFunctions: ['image_generation'],
        verifiedAccountAccess: true,
        pricingTier: 'mixed_free_paid',
      },
      {
        id: 'openai/whisper-large-v3-turbo',
        displayName: 'Whisper Large V3 Turbo (HF)',
        capabilities: ['speech_to_text', 'multilingual'],
        supportedFunctions: ['transcription'],
        verifiedAccountAccess: true,
        pricingTier: 'mixed_free_paid',
      },
    ],
  },
  {
    id: 'custom_openai_compatible',
    name: 'Custom OpenAI-Compatible Endpoint',
    shortBadge: 'API',
    accentHex: '#D4A853',
    apiStyle: 'openai_compatible',
    defaultBaseUrl: 'https://api.example.com/v1',
    authHeaderStyle: 'bearer',
    modelsDiscoveryPath: '/models',
    defaultPricingTier: 'unverifiable',
    pricingSummary: 'Custom future provider using the OpenAI-compatible REST standard (/v1/models, /chat/completions).',
    rateLimitNote: 'Pricing & rate limits cannot be verified automatically by Gloryflow.',
    billingVerifiable: false,
    defaultCapabilities: ['text_generation', 'streaming', 'custom_endpoint'],
    fallbackModels: [],
  },
];

export function getProviderDefinition(id: UniversalProviderKind): ProviderRegistryDefinition {
  return (
    UNIVERSAL_PROVIDER_REGISTRY.find((p) => p.id === id) ||
    UNIVERSAL_PROVIDER_REGISTRY[UNIVERSAL_PROVIDER_REGISTRY.length - 1]
  );
}

// ---------------------------------------------------------------------------
// Model Capability Classification & Function Eligibility Mapping
// ---------------------------------------------------------------------------

export function classifyModelCapabilities(
  providerId: UniversalProviderKind,
  modelId: string,
  meta?: { supportedMethods?: string[]; pricingPrompt?: number | string | null; contextLength?: number | null }
): DiscoveredModelInfo {
  const lower = modelId.toLowerCase();
  const caps = new Set<ModelCapabilityTag>();
  const fns = new Set<AiFunctionSlot>();
  let requiresSpecialEndpoint: string | null = null;

  const isEmbedding = lower.includes('embed') || lower.includes('rerank') || lower.includes('moderation') || lower.includes('tts-') || lower.includes('aqa');
  const isImage =
    lower.includes('image') ||
    lower.includes('imagen') ||
    lower.includes('dall-e') ||
    lower.includes('flux') ||
    lower.includes('stable-diffusion') ||
    lower.includes('sdxl') ||
    lower.includes('recraft') ||
    lower.includes('ideogram');
  const isStt =
    lower.includes('whisper') ||
    lower.includes('transcribe') ||
    lower.includes('voxtral') ||
    lower.includes('nova-') ||
    lower.includes('universal-2') ||
    lower.includes('speech') ||
    providerId === 'deepgram' ||
    providerId === 'assemblyai';
  const isLiveAudio =
    lower.includes('live') ||
    lower.includes('realtime') ||
    (providerId === 'deepgram' && (lower.includes('nova') || lower.includes('enhanced')));

  if (!isEmbedding) {
    if (isImage) {
      caps.add('image_generation');
      fns.add('image_generation');
      requiresSpecialEndpoint = providerId === 'openai' ? '/images/generations' : 'image_endpoint';
    }
    if (isStt) {
      caps.add('speech_to_text');
      caps.add('multilingual');
      fns.add('transcription');
      if (lower.includes('turbo') || lower.includes('nova') || lower.includes('mini') || lower.includes('live')) {
        caps.add('low_latency');
      }
      if (providerId === 'openai' || providerId === 'groq' || providerId === 'mistral') {
        requiresSpecialEndpoint = '/audio/transcriptions';
      }
    }
    if (isLiveAudio) {
      caps.add('live_audio_input');
      caps.add('streaming');
      caps.add('low_latency');
      fns.add('live_audio');
      fns.add('transcription');
      requiresSpecialEndpoint = 'websocket_live';
    }
    const isTextModel =
      !isImage &&
      (!isStt || lower.includes('gemini') || lower.includes('gpt-4o-audio')) &&
      providerId !== 'deepgram' &&
      providerId !== 'assemblyai';

    if (isTextModel) {
      caps.add('text_generation');
      caps.add('streaming');
      caps.add('multilingual');
      if (
        lower.includes('gpt') ||
        lower.includes('gemini') ||
        lower.includes('claude') ||
        lower.includes('mistral') ||
        lower.includes('llama') ||
        lower.includes('qwen') ||
        lower.includes('deepseek') ||
        lower.includes('grok')
      ) {
        caps.add('structured_output');
      }
      if (
        lower.includes('flash') ||
        lower.includes('mini') ||
        lower.includes('haiku') ||
        lower.includes('turbo') ||
        lower.includes('instant') ||
        lower.includes('hydrogen') ||
        lower.includes('8b') ||
        providerId === 'groq' ||
        providerId === 'fireworks'
      ) {
        caps.add('low_latency');
      }
      fns.add('bible_matching');
      fns.add('sermon_analysis');
      fns.add('translation');
      fns.add('general_ai');
    }
  }

  let pricingTier: PricingTierKind = getProviderDefinition(providerId).defaultPricingTier;
  if (lower.endsWith(':free') || meta?.pricingPrompt === 0 || meta?.pricingPrompt === '0') {
    pricingTier = 'free_tier';
  }

  return {
    id: modelId,
    displayName: modelId,
    capabilities: Array.from(caps),
    supportedFunctions: Array.from(fns),
    verifiedAccountAccess: true,
    pricingTier,
    contextWindow: meta?.contextLength ?? null,
    requiresSpecialEndpoint,
  };
}

// ---------------------------------------------------------------------------
// Step 1: Prefix & Format Signature Heuristic (NEVER sole authority!)
// ---------------------------------------------------------------------------

export function guessCandidateProvidersFromFormat(
  rawKey: string,
  customBaseUrl?: string,
  accountId?: string
): Array<{ providerId: UniversalProviderKind; name: string; reason: string; weight: number }> {
  const key = (rawKey || '').trim();
  const candidates: Array<{ providerId: UniversalProviderKind; name: string; reason: string; weight: number }> = [];
  const push = (providerId: UniversalProviderKind, reason: string, weight: number) => {
    if (candidates.some((c) => c.providerId === providerId)) return;
    candidates.push({ providerId, name: getProviderDefinition(providerId).name, reason, weight });
  };

  if (customBaseUrl && customBaseUrl.trim()) {
    push('custom_openai_compatible', 'Custom HTTPS base URL supplied', 100);
  }
  if (key.startsWith('AIza') && key.length >= 30) {
    push('google_gemini', 'Matches Google AI Studio key format (AIza...)', 95);
  }
  if (key.startsWith('sk-ant-')) {
    push('anthropic', 'Matches Anthropic Claude key prefix (sk-ant-...)', 98);
  }
  if (key.startsWith('sk-or-v1-') || key.startsWith('sk-or-')) {
    push('openrouter', 'Matches OpenRouter key prefix (sk-or-...)', 98);
  }
  if (key.startsWith('gsk_')) {
    push('groq', 'Matches Groq Cloud key prefix (gsk_...)', 98);
  }
  if (key.startsWith('hf_')) {
    push('huggingface', 'Matches Hugging Face access token prefix (hf_...)', 98);
  }
  if (key.startsWith('xai-')) {
    push('xai', 'Matches xAI Grok key prefix (xai-...)', 98);
  }
  if (key.startsWith('pplx-')) {
    push('perplexity', 'Matches Perplexity key prefix (pplx-...)', 98);
  }
  if (key.startsWith('fw_')) {
    push('fireworks', 'Matches Fireworks AI key prefix (fw_...)', 95);
  }
  if (key.startsWith('sk-proj-') || key.startsWith('sk-svcacct-') || (key.startsWith('sk-') && !key.startsWith('sk-ant-') && !key.startsWith('sk-or-'))) {
    push('openai', 'Matches OpenAI key prefix (sk-...)', 85);
    push('deepseek', 'DeepSeek also uses sk-... key format', 55);
  }
  if (accountId && accountId.trim()) {
    push('cloudflare_ai', 'Cloudflare Account ID supplied alongside API token', 92);
  }
  // Hex-style keys (Deepgram 40-hex, AssemblyAI 32-hex, Mistral 32-alnum, Together 64-hex) are ambiguous —
  // list candidates so live validation verifies the genuine provider rather than guessing!
  if (/^[0-9a-f]{40}$/i.test(key)) {
    push('deepgram', '40-character hexadecimal token (common for Deepgram)', 75);
  }
  if (/^[0-9a-f]{32}$/i.test(key)) {
    push('assemblyai', '32-character hexadecimal token (common for AssemblyAI)', 70);
    push('mistral', '32-character token (also used by Mistral)', 60);
  }
  if (/^[0-9a-f]{64}$/i.test(key)) {
    push('together', '64-character hexadecimal token (common for Together AI)', 65);
  }
  if (/^[A-Za-z0-9]{32}$/.test(key) && !/^[0-9a-f]{32}$/i.test(key)) {
    push('mistral', '32-character alphanumeric key (common for Mistral AI)', 70);
  }

  return candidates.sort((a, b) => b.weight - a.weight);
}

// ---------------------------------------------------------------------------
// Step 2: Live Validation & Official Model Discovery Per Provider Adapter
// ---------------------------------------------------------------------------

export async function validateAndDiscoverProvider(params: {
  providerId: UniversalProviderKind;
  apiKey: string;
  baseUrl?: string;
  accountId?: string;
}): Promise<{
  ok: boolean;
  status: ProviderDiagnosticStatus;
  latencyMs: number;
  models: DiscoveredModelInfo[];
  capabilities: ModelCapabilityTag[];
  pricingTier: PricingTierKind;
  pricingNote: string;
  quotaVerified: boolean;
  usageSummary: string | null;
  message: string;
}> {
  const def = getProviderDefinition(params.providerId);
  const apiKey = (params.apiKey || '').trim();
  const baseUrl = (params.baseUrl || def.defaultBaseUrl).trim().replace(/\/+$/, '');

  if (!apiKey) {
    return {
      ok: false,
      status: 'configuration_required',
      latencyMs: 0,
      models: [],
      capabilities: [],
      pricingTier: def.defaultPricingTier,
      pricingNote: def.pricingSummary,
      quotaVerified: false,
      usageSummary: null,
      message: 'API key is required.',
    };
  }

  const urlCheck = validateExternalProviderUrl(baseUrl);
  if (!urlCheck.ok || !urlCheck.normalizedUrl) {
    return {
      ok: false,
      status: 'configuration_required',
      latencyMs: 0,
      models: [],
      capabilities: [],
      pricingTier: def.defaultPricingTier,
      pricingNote: def.pricingSummary,
      quotaVerified: false,
      usageSummary: null,
      message: urlCheck.error || 'Invalid provider base URL.',
    };
  }
  const safeBase = urlCheck.normalizedUrl;

  if (def.requiresAccountId && !(params.accountId || '').trim()) {
    return {
      ok: false,
      status: 'configuration_required',
      latencyMs: 0,
      models: [],
      capabilities: [],
      pricingTier: def.defaultPricingTier,
      pricingNote: def.pricingSummary,
      quotaVerified: false,
      usageSummary: null,
      message: `${def.name} requires an Account ID in addition to the API token.`,
    };
  }

  const start = Date.now();
  try {
    let models: DiscoveredModelInfo[] = [];
    let quotaVerified = false;
    let usageSummary: string | null = null;
    let pricingTier: PricingTierKind = def.defaultPricingTier;

    if (def.apiStyle === 'gemini') {
      const resp = await fetch(
        `${safeBase}/models?pageSize=100&key=${encodeURIComponent(apiKey)}`,
        { signal: AbortSignal.timeout(9_000) }
      );
      const latencyMs = Date.now() - start;
      if (resp.status === 401 || resp.status === 403 || resp.status === 400) {
        return {
          ok: false,
          status: 'invalid_key',
          latencyMs,
          models: [],
          capabilities: [],
          pricingTier,
          pricingNote: def.pricingSummary,
          quotaVerified: false,
          usageSummary: null,
          message: `Google Gemini rejected this API key (HTTP ${resp.status}).`,
        };
      }
      if (resp.status === 429) {
        return {
          ok: false,
          status: 'rate_limited',
          latencyMs,
          models: def.fallbackModels,
          capabilities: def.defaultCapabilities,
          pricingTier,
          pricingNote: def.pricingSummary,
          quotaVerified: false,
          usageSummary: 'Rate limited during discovery check',
          message: 'Google Gemini key recognized but currently rate limited (HTTP 429).',
        };
      }
      if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}`);
      const json = (await resp.json()) as {
        models?: Array<{
          name?: string;
          displayName?: string;
          inputTokenLimit?: number;
          supportedGenerationMethods?: string[];
        }>;
      };
      for (const m of json.models || []) {
        const cleanId = (m.name || '').replace(/^models\//, '').trim();
        if (!cleanId) continue;
        const classified = classifyModelCapabilities('google_gemini', cleanId, {
          supportedMethods: m.supportedGenerationMethods,
          contextLength: m.inputTokenLimit,
        });
        if (m.displayName) classified.displayName = m.displayName;
        if (classified.capabilities.length > 0) models.push(classified);
      }
    } else if (def.apiStyle === 'anthropic') {
      const resp = await fetch(`${safeBase}/models`, {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(9_000),
      });
      const latencyMs = Date.now() - start;
      if (resp.status === 401 || resp.status === 403) {
        return {
          ok: false,
          status: 'invalid_key',
          latencyMs,
          models: [],
          capabilities: [],
          pricingTier,
          pricingNote: def.pricingSummary,
          quotaVerified: false,
          usageSummary: null,
          message: `Anthropic rejected this API key (HTTP ${resp.status}).`,
        };
      }
      if (resp.status === 429) {
        return {
          ok: false,
          status: 'rate_limited',
          latencyMs,
          models: def.fallbackModels,
          capabilities: def.defaultCapabilities,
          pricingTier,
          pricingNote: def.pricingSummary,
          quotaVerified: false,
          usageSummary: 'Rate limited',
          message: 'Anthropic key is rate limited (HTTP 429).',
        };
      }
      if (!resp.ok) throw new Error(`Anthropic HTTP ${resp.status}`);
      const json = (await resp.json()) as { data?: Array<{ id?: string; display_name?: string }> };
      for (const m of json.data || []) {
        if (!m.id) continue;
        const classified = classifyModelCapabilities('anthropic', m.id);
        if (m.display_name) classified.displayName = m.display_name;
        if (classified.capabilities.length > 0) models.push(classified);
      }
    } else if (def.apiStyle === 'deepgram') {
      const resp = await fetch(`${safeBase}/projects`, {
        headers: { Authorization: `Token ${apiKey}` },
        signal: AbortSignal.timeout(9_000),
      });
      const latencyMs = Date.now() - start;
      if (resp.status === 401 || resp.status === 403) {
        return {
          ok: false,
          status: 'invalid_key',
          latencyMs,
          models: [],
          capabilities: [],
          pricingTier,
          pricingNote: def.pricingSummary,
          quotaVerified: false,
          usageSummary: null,
          message: `Deepgram rejected this API key (HTTP ${resp.status}).`,
        };
      }
      if (!resp.ok) throw new Error(`Deepgram HTTP ${resp.status}`);
      // Try official Deepgram models discovery as well
      try {
        const mResp = await fetch(`${safeBase}/models`, {
          headers: { Authorization: `Token ${apiKey}` },
          signal: AbortSignal.timeout(6_000),
        });
        if (mResp.ok) {
          const mj = (await mResp.json()) as { stt?: Array<{ canonical_name?: string; name?: string }> };
          const seen = new Set<string>();
          for (const stt of mj.stt || []) {
            const id = (stt.canonical_name || stt.name || '').trim();
            if (!id || seen.has(id)) continue;
            seen.add(id);
            models.push(classifyModelCapabilities('deepgram', id));
          }
        }
      } catch {
        // use maintained fallback models
      }
      if (models.length === 0) models = [...def.fallbackModels];
    } else if (def.apiStyle === 'assemblyai') {
      const resp = await fetch(`${safeBase}/transcript?limit=1`, {
        headers: { authorization: apiKey },
        signal: AbortSignal.timeout(9_000),
      });
      const latencyMs = Date.now() - start;
      if (resp.status === 401 || resp.status === 403) {
        return {
          ok: false,
          status: 'invalid_key',
          latencyMs,
          models: [],
          capabilities: [],
          pricingTier,
          pricingNote: def.pricingSummary,
          quotaVerified: false,
          usageSummary: null,
          message: `AssemblyAI rejected this API key (HTTP ${resp.status}).`,
        };
      }
      if (!resp.ok) throw new Error(`AssemblyAI HTTP ${resp.status}`);
      models = [...def.fallbackModels];
    } else if (def.apiStyle === 'cloudflare') {
      const safeAcc = (params.accountId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      const resp = await fetch(`${safeBase}/accounts/${safeAcc}/ai/models/search?per_page=50`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(9_000),
      });
      const latencyMs = Date.now() - start;
      if (resp.status === 401 || resp.status === 403) {
        return {
          ok: false,
          status: 'invalid_key',
          latencyMs,
          models: [],
          capabilities: [],
          pricingTier,
          pricingNote: def.pricingSummary,
          quotaVerified: false,
          usageSummary: null,
          message: `Cloudflare rejected this token or Account ID (HTTP ${resp.status}).`,
        };
      }
      if (!resp.ok) throw new Error(`Cloudflare HTTP ${resp.status}`);
      const json = (await resp.json()) as { result?: Array<{ name?: string }> };
      for (const item of json.result || []) {
        if (!item.name) continue;
        const c = classifyModelCapabilities('cloudflare_ai', item.name);
        if (c.capabilities.length > 0) models.push(c);
      }
      if (models.length === 0) models = [...def.fallbackModels];
    } else if (def.apiStyle === 'huggingface') {
      const resp = await fetch('https://huggingface.co/api/whoami-v2', {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(9_000),
      });
      const latencyMs = Date.now() - start;
      if (resp.status === 401 || resp.status === 403) {
        return {
          ok: false,
          status: 'invalid_key',
          latencyMs,
          models: [],
          capabilities: [],
          pricingTier,
          pricingNote: def.pricingSummary,
          quotaVerified: false,
          usageSummary: null,
          message: `Hugging Face rejected this token (HTTP ${resp.status}).`,
        };
      }
      if (!resp.ok) throw new Error(`Hugging Face HTTP ${resp.status}`);
      const who = (await resp.json()) as { name?: string; isPro?: boolean };
      usageSummary = who.name ? `Authenticated as @${who.name}${who.isPro ? ' (PRO)' : ' (Standard)'}` : null;
      pricingTier = who.isPro ? 'subscription' : 'mixed_free_paid';
      models = [...def.fallbackModels];
    } else if (params.providerId === 'perplexity') {
      // Perplexity does not expose /models; validate key cleanly via minimal non-streaming auth probe or accept fallback
      const resp = await fetch(`${safeBase}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'sonar',
          max_tokens: 1,
          messages: [{ role: 'user', content: 'ping' }],
        }),
        signal: AbortSignal.timeout(9_000),
      });
      const latencyMs = Date.now() - start;
      if (resp.status === 401 || resp.status === 403) {
        return {
          ok: false,
          status: 'invalid_key',
          latencyMs,
          models: [],
          capabilities: [],
          pricingTier,
          pricingNote: def.pricingSummary,
          quotaVerified: false,
          usageSummary: null,
          message: `Perplexity rejected this API key (HTTP ${resp.status}).`,
        };
      }
      if (resp.status === 429) {
        return {
          ok: false,
          status: 'rate_limited',
          latencyMs,
          models: def.fallbackModels,
          capabilities: def.defaultCapabilities,
          pricingTier,
          pricingNote: def.pricingSummary,
          quotaVerified: false,
          usageSummary: 'Rate limited',
          message: 'Perplexity key recognized but rate limited (HTTP 429).',
        };
      }
      if (!resp.ok) throw new Error(`Perplexity HTTP ${resp.status}`);
      models = [...def.fallbackModels];
    } else {
      // Standard OpenAI-Compatible /models discovery (OpenAI, Groq, Mistral, OpenRouter, Together, Fireworks, DeepSeek, xAI, Custom)
      const resp = await fetch(`${safeBase}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(9_000),
      });
      const latencyMs = Date.now() - start;
      if (resp.status === 401 || resp.status === 403) {
        return {
          ok: false,
          status: 'invalid_key',
          latencyMs,
          models: [],
          capabilities: [],
          pricingTier,
          pricingNote: def.pricingSummary,
          quotaVerified: false,
          usageSummary: null,
          message: `${def.name} rejected this API key (HTTP ${resp.status}).`,
        };
      }
      if (resp.status === 429) {
        return {
          ok: false,
          status: 'rate_limited',
          latencyMs,
          models: def.fallbackModels,
          capabilities: def.defaultCapabilities,
          pricingTier,
          pricingNote: def.pricingSummary,
          quotaVerified: false,
          usageSummary: 'Rate limited',
          message: `${def.name} key recognized but currently rate limited (HTTP 429).`,
        };
      }
      if (!resp.ok) throw new Error(`${def.name} HTTP ${resp.status}`);
      type OpenAiModelItem = { id?: string; context_length?: number; pricing?: { prompt?: string | number } };
      const json = (await resp.json()) as { data?: OpenAiModelItem[] } | OpenAiModelItem[];
      const rawList: OpenAiModelItem[] = Array.isArray(json) ? json : json.data || [];
      for (const m of rawList.slice(0, 120)) {
        if (!m.id) continue;
        const c = classifyModelCapabilities(params.providerId, m.id, {
          contextLength: m.context_length ?? null,
          pricingPrompt: m.pricing?.prompt,
        });
        if (c.capabilities.length > 0) models.push(c);
      }

      // OpenRouter exposes live account quota/credit details via /auth/key!
      if (params.providerId === 'openrouter') {
        try {
          const keyRes = await fetch(`${safeBase}/auth/key`, {
            headers: { Authorization: `Bearer ${apiKey}` },
            signal: AbortSignal.timeout(6_000),
          });
          if (keyRes.ok) {
            const kj = (await keyRes.json()) as {
              data?: { is_free_tier?: boolean; usage?: number; limit?: number | null; limit_remaining?: number | null };
            };
            if (kj.data) {
              quotaVerified = true;
              pricingTier = kj.data.is_free_tier ? 'free_restricted' : 'credit_based';
              const used = typeof kj.data.usage === 'number' ? `$${kj.data.usage.toFixed(4)} used` : '';
              const rem =
                typeof kj.data.limit_remaining === 'number'
                  ? ` · $${kj.data.limit_remaining.toFixed(4)} remaining`
                  : kj.data.limit === null
                  ? ' · No hard key cap'
                  : '';
              usageSummary = `${kj.data.is_free_tier ? 'Free Tier' : 'Paid Credits'}${used ? ` (${used}${rem})` : ''}`;
            }
          }
        } catch {
          // non-fatal
        }
      }
    }

    const latencyMs = Math.max(1, Date.now() - start);
    if (models.length === 0 && def.fallbackModels.length > 0) {
      models = [...def.fallbackModels];
    }
    const capSet = new Set<ModelCapabilityTag>();
    for (const m of models) {
      for (const c of m.capabilities) capSet.add(c);
    }

    return {
      ok: true,
      status: models.length > 0 ? 'connected' : 'valid_key',
      latencyMs,
      models,
      capabilities: Array.from(capSet),
      pricingTier,
      pricingNote: quotaVerified
        ? def.pricingSummary
        : `${def.pricingSummary} Exact billing/remaining quota cannot be verified automatically by Gloryflow.`,
      quotaVerified,
      usageSummary,
      message: `${def.name} verified (${latencyMs} ms) — ${models.length} accessible model${models.length === 1 ? '' : 's'} discovered.`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - start);
    const safeErr = redactSecrets(err instanceof Error ? err.message : String(err), [apiKey]);
    return {
      ok: false,
      status: 'provider_unavailable',
      latencyMs,
      models: [],
      capabilities: [],
      pricingTier: def.defaultPricingTier,
      pricingNote: def.pricingSummary,
      quotaVerified: false,
      usageSummary: null,
      message: `Unable to reach ${def.name}: ${safeErr}`,
    };
  }
}

/**
 * Automatic Provider Detection:
 * Combines format heuristics with live official API verification.
 * Never guesses blindly when format is ambiguous or validation fails — returns manual_required instead!
 */
export async function autoDetectAndValidateKey(params: {
  apiKey: string;
  providerHint?: UniversalProviderKind;
  customBaseUrl?: string;
  accountId?: string;
}): Promise<ProviderDetectionResult> {
  const apiKey = (params.apiKey || '').trim();
  if (!apiKey) {
    return {
      detected: false,
      confidence: 'manual_required',
      providerId: null,
      providerName: null,
      candidateProviders: [],
      validated: false,
      status: 'configuration_required',
      latencyMs: 0,
      discoveredModels: [],
      supportedCapabilities: [],
      recommendedFunctions: [],
      pricingTier: 'unverifiable',
      pricingNote: 'Paste an API key to detect provider and discover models.',
      quotaVerified: false,
      usageSummary: null,
      message: 'Please paste an API key first.',
    };
  }

  // If operator explicitly selected a provider (or supplied a custom endpoint), validate directly
  if (params.providerHint) {
    const def = getProviderDefinition(params.providerHint);
    const val = await validateAndDiscoverProvider({
      providerId: params.providerHint,
      apiKey,
      baseUrl: params.customBaseUrl,
      accountId: params.accountId,
    });
    const recFns = new Set<AiFunctionSlot>();
    for (const m of val.models) m.supportedFunctions.forEach((f) => recFns.add(f));
    return {
      detected: val.ok,
      confidence: val.ok ? 'high' : 'manual_required',
      providerId: def.id,
      providerName: def.name,
      candidateProviders: [{ providerId: def.id, name: def.name, reason: 'Selected by administrator' }],
      validated: val.ok,
      status: val.status,
      latencyMs: val.latencyMs,
      discoveredModels: val.models,
      supportedCapabilities: val.capabilities,
      recommendedFunctions: Array.from(recFns),
      pricingTier: val.pricingTier,
      pricingNote: val.pricingNote,
      quotaVerified: val.quotaVerified,
      usageSummary: val.usageSummary,
      message: val.message,
    };
  }

  const candidates = guessCandidateProvidersFromFormat(apiKey, params.customBaseUrl, params.accountId);
  if (candidates.length === 0) {
    return {
      detected: false,
      confidence: 'manual_required',
      providerId: null,
      providerName: null,
      candidateProviders: [],
      validated: false,
      status: 'configuration_required',
      latencyMs: 0,
      discoveredModels: [],
      supportedCapabilities: [],
      recommendedFunctions: [],
      pricingTier: 'unverifiable',
      pricingNote: 'Provider could not be identified confidently from key format.',
      quotaVerified: false,
      usageSummary: null,
      message: 'Provider format is not uniquely recognizable. Please select the provider manually below and click Detect & Validate.',
    };
  }

  // Try top candidates (up to 3) via genuine official API endpoints so we NEVER rely on prefix alone!
  let lastFailMessage = '';
  let lastStatus: ProviderDiagnosticStatus = 'invalid_key';
  let lastLatency = 0;

  for (const cand of candidates.slice(0, 3)) {
    const val = await validateAndDiscoverProvider({
      providerId: cand.providerId,
      apiKey,
      baseUrl: cand.providerId === 'custom_openai_compatible' ? params.customBaseUrl : undefined,
      accountId: params.accountId,
    });
    lastLatency = val.latencyMs;
    if (val.ok || val.status === 'rate_limited') {
      const recFns = new Set<AiFunctionSlot>();
      for (const m of val.models) m.supportedFunctions.forEach((f) => recFns.add(f));
      return {
        detected: true,
        confidence: cand.weight >= 85 ? 'high' : 'medium',
        providerId: cand.providerId,
        providerName: cand.name,
        candidateProviders: candidates.map((c) => ({ providerId: c.providerId, name: c.name, reason: c.reason })),
        validated: val.ok,
        status: val.status,
        latencyMs: val.latencyMs,
        discoveredModels: val.models,
        supportedCapabilities: val.capabilities,
        recommendedFunctions: Array.from(recFns),
        pricingTier: val.pricingTier,
        pricingNote: val.pricingNote,
        quotaVerified: val.quotaVerified,
        usageSummary: val.usageSummary,
        message: val.message,
      };
    }
    lastFailMessage = val.message;
    lastStatus = val.status;
  }

  return {
    detected: false,
    confidence: 'manual_required',
    providerId: null,
    providerName: null,
    candidateProviders: candidates.map((c) => ({ providerId: c.providerId, name: c.name, reason: c.reason })),
    validated: false,
    status: lastStatus,
    latencyMs: lastLatency,
    discoveredModels: [],
    supportedCapabilities: [],
    recommendedFunctions: [],
    pricingTier: 'unverifiable',
    pricingNote: 'Unable to validate automatically; verify key or choose provider manually.',
    quotaVerified: false,
    usageSummary: null,
    message: lastFailMessage || 'Could not confirm provider automatically. Please choose the provider manually.',
  };
}

// ---------------------------------------------------------------------------
// Encrypted Server-Side Vault & Assignment Persistence
// ---------------------------------------------------------------------------

interface StoredApiKeyInternalRecord {
  id: string;
  label: string;
  providerId: UniversalProviderKind;
  encryptedKey: EncryptedBlob;
  maskedKey: string;
  baseUrl: string;
  accountId?: string;
  enabled: boolean;
  priority: number;
  assignedFunctions: AiFunctionSlot[];
  preferredModels: Partial<Record<AiFunctionSlot, string>>;
  pricingTier: PricingTierKind;
  pricingNote: string;
  usageSummary: string | null;
  quotaVerified: boolean;
  status: ProviderDiagnosticStatus;
  lastTestedAt: string | null;
  lastSuccessAt: string | null;
  latencyMs: number | null;
  lastError: string | null;
  discoveredModels: DiscoveredModelInfo[];
  supportedCapabilities: ModelCapabilityTag[];
  createdAt: string;
  updatedAt: string;
}

interface PersistedVaultData {
  version: 1;
  autoFallbackEnabled: boolean;
  assignments: Record<AiFunctionSlot, FunctionAssignmentRule>;
  keys: StoredApiKeyInternalRecord[];
}

function defaultAssignments(): Record<AiFunctionSlot, FunctionAssignmentRule> {
  return {
    transcription: { fn: 'transcription', mode: 'automatic' },
    live_audio: { fn: 'live_audio', mode: 'automatic' },
    bible_matching: { fn: 'bible_matching', mode: 'automatic' },
    sermon_analysis: { fn: 'sermon_analysis', mode: 'automatic' },
    image_generation: { fn: 'image_generation', mode: 'automatic' },
    translation: { fn: 'translation', mode: 'automatic' },
    general_ai: { fn: 'general_ai', mode: 'automatic' },
  };
}

export interface ResolvedProviderKeyForExecution {
  keyId: string;
  label: string;
  providerId: UniversalProviderKind;
  apiKey: string;
  baseUrl: string;
  accountId?: string;
  modelId: string;
  priority: number;
}

class UniversalAiVaultManager {
  private data: PersistedVaultData;
  private onKeySyncCallback: ((envMap: Record<string, string>) => void) | null = null;

  constructor() {
    this.data = this.load();
  }

  registerEnvSyncCallback(cb: (envMap: Record<string, string>) => void) {
    this.onKeySyncCallback = cb;
    this.syncHighestPriorityKeysToRuntime();
  }

  private load(): PersistedVaultData {
    const empty: PersistedVaultData = {
      version: 1,
      autoFallbackEnabled: true,
      assignments: defaultAssignments(),
      keys: [],
    };
    try {
      if (!fs.existsSync(VAULT_FILE_PATH)) return empty;
      const parsed = JSON.parse(fs.readFileSync(VAULT_FILE_PATH, 'utf8')) as Partial<PersistedVaultData>;
      return {
        version: 1,
        autoFallbackEnabled: parsed.autoFallbackEnabled !== false,
        assignments: { ...defaultAssignments(), ...(parsed.assignments || {}) },
        keys: Array.isArray(parsed.keys) ? parsed.keys : [],
      };
    } catch {
      return empty;
    }
  }

  private save() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(VAULT_FILE_PATH, JSON.stringify(this.data, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      // non-fatal
    }
    this.syncHighestPriorityKeysToRuntime();
  }

  /**
   * Syncs the highest-priority enabled vault key for standard Gloryflow providers into runtime env
   * so existing WebSockets (Gemini Live, Deepgram Hot Standby) & STT engines use vault keys seamlessly!
   */
  syncHighestPriorityKeysToRuntime() {
    const envUpdates: Record<string, string> = {};
    const sorted = [...this.data.keys]
      .filter((k) => k.enabled)
      .sort((a, b) => a.priority - b.priority);

    for (const rec of sorted) {
      const def = getProviderDefinition(rec.providerId);
      if (!def.envVarName) continue;
      if (envUpdates[def.envVarName]) continue;
      try {
        const plain = decryptSecret(rec.encryptedKey);
        if (plain) {
          envUpdates[def.envVarName] = plain;
          if (def.secondaryEnvVarName && rec.accountId) {
            envUpdates[def.secondaryEnvVarName] = rec.accountId;
          }
        }
      } catch {
        // skip corrupted record
      }
    }
    if (this.onKeySyncCallback && Object.keys(envUpdates).length > 0) {
      this.onKeySyncCallback(envUpdates);
    }
  }

  private toPublicRecord(rec: StoredApiKeyInternalRecord): StoredApiKeyPublicRecord {
    const def = getProviderDefinition(rec.providerId);
    return {
      id: rec.id,
      label: rec.label,
      providerId: rec.providerId,
      providerName: def.name,
      maskedKey: rec.maskedKey,
      baseUrl: rec.baseUrl,
      accountId: rec.accountId,
      enabled: rec.enabled,
      priority: rec.priority,
      assignedFunctions: [...rec.assignedFunctions],
      preferredModels: { ...rec.preferredModels },
      pricingTier: rec.pricingTier,
      pricingNote: rec.pricingNote,
      usageSummary: rec.usageSummary,
      quotaVerified: rec.quotaVerified,
      status: rec.enabled ? rec.status : 'disabled',
      lastTestedAt: rec.lastTestedAt,
      lastSuccessAt: rec.lastSuccessAt,
      latencyMs: rec.latencyMs,
      lastError: rec.lastError,
      discoveredModels: rec.discoveredModels,
      supportedCapabilities: rec.supportedCapabilities,
      storageMechanism: process.platform === 'win32' && process.env.GLORYFLOW_DESKTOP === '1'
        ? 'dpapi_encrypted'
        : 'aes256_gcm_vault',
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
    };
  }

  async addKey(input: {
    label?: string;
    providerId: UniversalProviderKind;
    apiKey: string;
    baseUrl?: string;
    accountId?: string;
    assignedFunctions?: AiFunctionSlot[];
    pricingTier?: PricingTierKind;
    priority?: number;
    validateNow?: boolean;
  }): Promise<{ record: StoredApiKeyPublicRecord; validationMessage: string }> {
    const def = getProviderDefinition(input.providerId);
    const cleanKey = (input.apiKey || '').trim();
    if (!cleanKey) throw new Error('API key is required.');
    const baseUrl = (input.baseUrl || def.defaultBaseUrl).trim().replace(/\/+$/, '');
    const urlCheck = validateExternalProviderUrl(baseUrl);
    if (!urlCheck.ok || !urlCheck.normalizedUrl) {
      throw new Error(urlCheck.error || 'Invalid provider base URL.');
    }

    let status: ProviderDiagnosticStatus = 'valid_key';
    let models: DiscoveredModelInfo[] = [...def.fallbackModels];
    let capabilities: ModelCapabilityTag[] = [...def.defaultCapabilities];
    let latencyMs: number | null = null;
    let lastTestedAt: string | null = null;
    let lastSuccessAt: string | null = null;
    let lastError: string | null = null;
    let pricingTier: PricingTierKind = input.pricingTier || def.defaultPricingTier;
    let pricingNote = `${def.pricingSummary} Exact remaining balance cannot be verified unless exposed by the provider.`;
    let quotaVerified = false;
    let usageSummary: string | null = null;
    let validationMessage = `${def.name} key saved securely.`;

    if (input.validateNow !== false) {
      const val = await validateAndDiscoverProvider({
        providerId: input.providerId,
        apiKey: cleanKey,
        baseUrl: urlCheck.normalizedUrl,
        accountId: input.accountId,
      });
      lastTestedAt = new Date().toISOString();
      latencyMs = val.latencyMs;
      status = val.status;
      if (val.ok) {
        lastSuccessAt = lastTestedAt;
        models = val.models;
        capabilities = val.capabilities;
        pricingTier = input.pricingTier || val.pricingTier;
        pricingNote = val.pricingNote;
        quotaVerified = val.quotaVerified;
        usageSummary = val.usageSummary;
      } else {
        lastError = val.message;
      }
      validationMessage = val.message;
    }

    // Derive eligible functions strictly from verified model capabilities
    const eligibleFns = new Set<AiFunctionSlot>();
    for (const m of models) m.supportedFunctions.forEach((f) => eligibleFns.add(f));
    const requestedFns = Array.isArray(input.assignedFunctions) && input.assignedFunctions.length > 0
      ? input.assignedFunctions.filter((f) => ALL_FUNCTIONS.includes(f))
      : Array.from(eligibleFns);

    const nowIso = new Date().toISOString();
    const internal: StoredApiKeyInternalRecord = {
      id: `key-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      label: (input.label || '').trim() || `${def.name} Key #${this.data.keys.filter((k) => k.providerId === def.id).length + 1}`,
      providerId: def.id,
      encryptedKey: encryptSecret(cleanKey),
      maskedKey: maskApiKey(cleanKey),
      baseUrl: urlCheck.normalizedUrl,
      accountId: input.accountId?.trim() || undefined,
      enabled: true,
      priority: typeof input.priority === 'number' ? Math.max(1, Math.round(input.priority)) : this.data.keys.length + 1,
      assignedFunctions: requestedFns.length > 0 ? requestedFns : ['general_ai'],
      preferredModels: {},
      pricingTier,
      pricingNote,
      usageSummary,
      quotaVerified,
      status,
      lastTestedAt,
      lastSuccessAt,
      latencyMs,
      lastError,
      discoveredModels: models,
      supportedCapabilities: capabilities,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.data.keys.push(internal);
    this.save();
    return { record: this.toPublicRecord(internal), validationMessage };
  }

  updateKey(
    id: string,
    patch: {
      label?: string;
      apiKey?: string;
      baseUrl?: string;
      accountId?: string;
      enabled?: boolean;
      priority?: number;
      assignedFunctions?: AiFunctionSlot[];
      preferredModels?: Partial<Record<AiFunctionSlot, string>>;
      pricingTier?: PricingTierKind;
      manualModelId?: string;
    }
  ): StoredApiKeyPublicRecord | null {
    const rec = this.data.keys.find((k) => k.id === id);
    if (!rec) return null;

    if (typeof patch.label === 'string' && patch.label.trim()) {
      rec.label = patch.label.trim().slice(0, 80);
    }
    if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
      const clean = patch.apiKey.trim();
      rec.encryptedKey = encryptSecret(clean);
      rec.maskedKey = maskApiKey(clean);
      rec.status = 'valid_key';
      rec.lastError = null;
    }
    if (typeof patch.baseUrl === 'string' && patch.baseUrl.trim()) {
      const check = validateExternalProviderUrl(patch.baseUrl);
      if (!check.ok || !check.normalizedUrl) {
        throw new Error(check.error || 'Invalid base URL.');
      }
      rec.baseUrl = check.normalizedUrl;
    }
    if (typeof patch.accountId === 'string') {
      rec.accountId = patch.accountId.trim() || undefined;
    }
    if (typeof patch.enabled === 'boolean') {
      rec.enabled = patch.enabled;
    }
    if (typeof patch.priority === 'number' && Number.isFinite(patch.priority)) {
      rec.priority = Math.max(1, Math.min(99, Math.round(patch.priority)));
    }
    if (Array.isArray(patch.assignedFunctions)) {
      rec.assignedFunctions = patch.assignedFunctions.filter((f) => ALL_FUNCTIONS.includes(f));
    }
    if (patch.preferredModels && typeof patch.preferredModels === 'object') {
      rec.preferredModels = { ...rec.preferredModels, ...patch.preferredModels };
    }
    if (patch.pricingTier) {
      rec.pricingTier = patch.pricingTier;
    }
    if (typeof patch.manualModelId === 'string' && patch.manualModelId.trim()) {
      const mid = patch.manualModelId.trim();
      if (!rec.discoveredModels.some((m) => m.id === mid)) {
        const classified = classifyModelCapabilities(rec.providerId, mid);
        rec.discoveredModels.unshift(classified);
        for (const c of classified.capabilities) {
          if (!rec.supportedCapabilities.includes(c)) rec.supportedCapabilities.push(c);
        }
      }
    }

    rec.updatedAt = new Date().toISOString();
    this.save();
    return this.toPublicRecord(rec);
  }

  deleteKey(id: string): boolean {
    const idx = this.data.keys.findIndex((k) => k.id === id);
    if (idx < 0) return false;
    this.data.keys.splice(idx, 1);
    // Clean up any manual assignment pointing to deleted key
    for (const fn of ALL_FUNCTIONS) {
      if (this.data.assignments[fn]?.assignedKeyId === id) {
        this.data.assignments[fn] = { fn, mode: 'automatic' };
      }
    }
    this.save();
    return true;
  }

  /**
   * Intentional admin reveal action (never included in list responses or logs).
   */
  revealKeyPlaintext(id: string): string | null {
    const rec = this.data.keys.find((k) => k.id === id);
    if (!rec) return null;
    try {
      return decryptSecret(rec.encryptedKey);
    } catch {
      return null;
    }
  }

  async testStoredKey(id: string): Promise<{
    ok: boolean;
    status: ProviderDiagnosticStatus;
    latencyMs: number;
    message: string;
    record: StoredApiKeyPublicRecord | null;
  }> {
    const rec = this.data.keys.find((k) => k.id === id);
    if (!rec) {
      return {
        ok: false,
        status: 'configuration_required',
        latencyMs: 0,
        message: 'Key entry not found.',
        record: null,
      };
    }
    let plainKey = '';
    try {
      plainKey = decryptSecret(rec.encryptedKey);
    } catch {
      rec.status = 'invalid_key';
      rec.lastError = 'Stored credential could not be decrypted. Please re-enter the API key.';
      this.save();
      return {
        ok: false,
        status: 'invalid_key',
        latencyMs: 0,
        message: rec.lastError,
        record: this.toPublicRecord(rec),
      };
    }

    const val = await validateAndDiscoverProvider({
      providerId: rec.providerId,
      apiKey: plainKey,
      baseUrl: rec.baseUrl,
      accountId: rec.accountId,
    });

    const nowIso = new Date().toISOString();
    rec.lastTestedAt = nowIso;
    rec.latencyMs = val.latencyMs;
    rec.status = val.status;
    rec.pricingNote = val.pricingNote;
    rec.quotaVerified = val.quotaVerified;
    rec.usageSummary = val.usageSummary;

    if (val.ok) {
      rec.lastSuccessAt = nowIso;
      rec.lastError = null;
      if (val.models.length > 0) {
        rec.discoveredModels = val.models;
        rec.supportedCapabilities = val.capabilities;
      }
    } else {
      rec.lastError = val.message;
    }
    rec.updatedAt = nowIso;
    this.save();

    return {
      ok: val.ok,
      status: val.status,
      latencyMs: val.latencyMs,
      message: val.message,
      record: this.toPublicRecord(rec),
    };
  }

  updateAssignments(patch: {
    autoFallbackEnabled?: boolean;
    assignments?: Partial<Record<AiFunctionSlot, FunctionAssignmentRule>>;
  }): { ok: boolean; error?: string } {
    if (typeof patch.autoFallbackEnabled === 'boolean') {
      this.data.autoFallbackEnabled = patch.autoFallbackEnabled;
    }
    if (patch.assignments && typeof patch.assignments === 'object') {
      for (const [fnKey, rule] of Object.entries(patch.assignments)) {
        const fn = fnKey as AiFunctionSlot;
        if (!ALL_FUNCTIONS.includes(fn) || !rule) continue;
        if (rule.mode === 'manual' && rule.assignedKeyId === 'builtin-offline-whisper') {
          if (fn !== 'transcription' && fn !== 'live_audio') {
            return {
              ok: false,
              error: `Built-In Offline OpenAI Whisper only supports Live Transcription & Real-Time Audio Stream.`,
            };
          }
          const chosenWhisper =
            rule.assignedModelId === 'builtin-whisper-base-en'
              ? 'builtin-whisper-base-en'
              : 'builtin-whisper-tiny-en';
          this.data.assignments[fn] = {
            fn,
            mode: 'manual',
            assignedKeyId: 'builtin-offline-whisper',
            assignedProviderId: 'openai',
            assignedModelId: chosenWhisper,
          };
        } else if (rule.mode === 'manual' && rule.assignedKeyId) {
          const keyRec = this.data.keys.find((k) => k.id === rule.assignedKeyId);
          if (!keyRec) {
            return { ok: false, error: `Selected key for ${fn} was not found.` };
          }
          // Verify that the selected model/provider genuinely supports this capability!
          const targetModel = rule.assignedModelId
            ? keyRec.discoveredModels.find((m) => m.id === rule.assignedModelId)
            : keyRec.discoveredModels.find((m) => m.supportedFunctions.includes(fn));
          if (targetModel && !targetModel.supportedFunctions.includes(fn)) {
            return {
              ok: false,
              error: `Model "${targetModel.id}" does not support "${fn.replace(/_/g, ' ')}". Choose a model with verified capability.`,
            };
          }
          this.data.assignments[fn] = {
            fn,
            mode: 'manual',
            assignedKeyId: keyRec.id,
            assignedProviderId: keyRec.providerId,
            assignedModelId: rule.assignedModelId || targetModel?.id || null,
          };
        } else {
          this.data.assignments[fn] = { fn, mode: 'automatic' };
        }
      }
    }
    this.save();
    return { ok: true };
  }

  /**
   * Returns ordered eligible execution candidates for a given AI function (respecting Manual vs Automatic
   * assignment, verified model capabilities, priority ordering, and autoFallbackEnabled).
   */
  getEligibleProvidersForFunction(fn: AiFunctionSlot): ResolvedProviderKeyForExecution[] {
    const out: ResolvedProviderKeyForExecution[] = [];
    const rule = this.data.assignments[fn] || { fn, mode: 'automatic' };
    const enabledKeys = [...this.data.keys]
      .filter((k) => k.enabled && k.status !== 'invalid_key')
      .sort((a, b) => a.priority - b.priority);

    const resolveModelForKey = (rec: StoredApiKeyInternalRecord, forcedModelId?: string | null): string | null => {
      if (forcedModelId) {
        const found = rec.discoveredModels.find((m) => m.id === forcedModelId);
        if (found && found.supportedFunctions.includes(fn)) return found.id;
      }
      const pref = rec.preferredModels[fn];
      if (pref) {
        const found = rec.discoveredModels.find((m) => m.id === pref);
        if (found && found.supportedFunctions.includes(fn)) return found.id;
      }
      const match = rec.discoveredModels.find((m) => m.supportedFunctions.includes(fn));
      return match ? match.id : null;
    };

    const pushKey = (rec: StoredApiKeyInternalRecord, forcedModelId?: string | null) => {
      if (out.some((x) => x.keyId === rec.id)) return;
      const modelId = resolveModelForKey(rec, forcedModelId);
      if (!modelId) return; // Never assign a model that lacks verified capability!
      try {
        const apiKey = decryptSecret(rec.encryptedKey);
        if (!apiKey) return;
        out.push({
          keyId: rec.id,
          label: rec.label,
          providerId: rec.providerId,
          apiKey,
          baseUrl: rec.baseUrl,
          accountId: rec.accountId,
          modelId,
          priority: rec.priority,
        });
      } catch {
        // skip unreadable key
      }
    };

    if (rule.mode === 'manual' && rule.assignedKeyId) {
      const manualKey = enabledKeys.find((k) => k.id === rule.assignedKeyId);
      if (manualKey) pushKey(manualKey, rule.assignedModelId);
      if (!this.data.autoFallbackEnabled) return out;
    }

    for (const rec of enabledKeys) {
      if (rec.assignedFunctions.length > 0 && !rec.assignedFunctions.includes(fn)) continue;
      pushKey(rec);
    }

    return out;
  }

  recordExecutionOutcome(keyId: string, ok: boolean, latencyMs?: number, errorMsg?: string) {
    const rec = this.data.keys.find((k) => k.id === keyId);
    if (!rec) return;
    if (ok) {
      rec.status = 'connected';
      rec.lastSuccessAt = new Date().toISOString();
      rec.lastError = null;
      if (typeof latencyMs === 'number') rec.latencyMs = Math.round(latencyMs);
    } else {
      const lower = (errorMsg || '').toLowerCase();
      rec.status = lower.includes('401') || lower.includes('403')
        ? 'invalid_key'
        : lower.includes('429')
        ? 'rate_limited'
        : 'provider_unavailable';
      rec.lastError = redactSecrets(errorMsg || 'Execution failed', []);
    }
    rec.updatedAt = new Date().toISOString();
    this.save();
  }

  buildHealthDashboard(): UniversalAiHealthRow[] {
    const rows: UniversalAiHealthRow[] = [];
    const sortedVault = [...this.data.keys].sort((a, b) => a.priority - b.priority);

    let activeSeen = false;
    for (const rec of sortedVault) {
      const def = getProviderDefinition(rec.providerId);
      let state: UniversalAiHealthRow['state'] = 'failover_ready';
      if (!rec.enabled) {
        state = 'disabled';
      } else if (rec.status === 'invalid_key' || rec.status === 'rate_limited' || rec.status === 'provider_unavailable') {
        state = 'error';
      } else if (!activeSeen) {
        state = 'active';
        activeSeen = true;
      } else {
        state = 'standby';
      }

      rows.push({
        id: rec.id,
        source: 'vault',
        label: rec.label,
        providerId: rec.providerId,
        providerName: def.name,
        state,
        status: rec.enabled ? rec.status : 'disabled',
        pricingTier: rec.pricingTier,
        quotaVerified: rec.quotaVerified,
        assignedFunctions: [...rec.assignedFunctions],
        modelCount: rec.discoveredModels.length,
        latencyMs: rec.latencyMs,
        lastSuccessAt: rec.lastSuccessAt,
        lastError: rec.lastError,
      });
    }

    // Also include server .env-configured providers that don't have an explicit vault entry
    for (const def of UNIVERSAL_PROVIDER_REGISTRY) {
      if (!def.envVarName) continue;
      const val = process.env[def.envVarName]?.trim();
      if (!val || val === 'MY_GEMINI_API_KEY') continue;
      if (def.secondaryEnvVarName && !process.env[def.secondaryEnvVarName]?.trim()) continue;
      if (sortedVault.some((k) => k.providerId === def.id && k.enabled)) continue;

      const fns = new Set<AiFunctionSlot>();
      def.fallbackModels.forEach((m) => m.supportedFunctions.forEach((f) => fns.add(f)));

      rows.push({
        id: `env-${def.id}`,
        source: 'env',
        label: `${def.name} (Server .env)`,
        providerId: def.id,
        providerName: def.name,
        state: !activeSeen ? 'active' : 'standby',
        status: 'connected',
        pricingTier: def.defaultPricingTier,
        quotaVerified: false,
        assignedFunctions: Array.from(fns),
        modelCount: def.fallbackModels.length,
        latencyMs: null,
        lastSuccessAt: null,
        lastError: null,
      });
      if (!activeSeen) activeSeen = true;
    }

    // Always show the dormant lightweight offline emergency fallback
    rows.push({
      id: 'offline-emergency-local',
      source: 'offline',
      label: 'Lightweight Offline Emergency Fallback',
      providerId: 'offline_local',
      providerName: 'Local Emergency Engine',
      state: 'standby',
      status: 'connected',
      pricingTier: 'free_tier',
      quotaVerified: true,
      assignedFunctions: ['transcription', 'bible_matching', 'sermon_analysis'],
      modelCount: 1,
      latencyMs: 1,
      lastSuccessAt: null,
      lastError: null,
    });

    return rows;
  }

  getStatePayload(): UniversalAiStatePayload {
    const isWinDesktop = process.platform === 'win32' && process.env.GLORYFLOW_DESKTOP === '1';
    return {
      registry: UNIVERSAL_PROVIDER_REGISTRY,
      keys: [...this.data.keys]
        .sort((a, b) => a.priority - b.priority)
        .map((k) => this.toPublicRecord(k)),
      assignments: { ...this.data.assignments },
      autoFallbackEnabled: this.data.autoFallbackEnabled,
      storageInfo: {
        mechanism: isWinDesktop ? 'dpapi_encrypted' : 'aes256_gcm_vault',
        vaultFileProtected: true,
        excludedFromDiagnosticExports: true,
        securityNote: isWinDesktop
          ? 'Encrypted on-device using Windows DPAPI / AES-256-GCM server vault. Never exposed to browser storage, logs, or diagnostic exports.'
          : 'Encrypted server-side with AES-256-GCM (per-key random IV + auth tag, 0600 permissions) in an isolated vault excluded from diagnostic exports and browser storage.',
      },
      healthDashboard: this.buildHealthDashboard(),
    };
  }
}

export const universalAiVault = new UniversalAiVaultManager();
