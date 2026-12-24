import crypto from 'crypto';
import path from 'path';
import { sanitizeHexColor } from '../shared/slideUtils.ts';
import type {
  AIEngineMode,
  AudioChannelRole,
  ProviderHealthEntry,
  SermonState,
  ServiceStage,
  TranscriptEntry,
  VisualTheme,
} from '../shared/types.ts';
import {
  ai,
  audioAi,
  isAssemblyAIConfigured,
  isAzureConfigured,
  isCloudflareConfigured,
  isDeepgramConfigured,
  isGeminiConfigured,
  isGroqConfigured,
  isHuggingFaceConfigured,
  isMistralConfigured,
  isOpenAIConfigured,
} from './aiClient.ts';
import { sanitizeGeneratedSvg, saveValidatedImageBuffer } from './mediaStore.ts';
import {
  buildOfflineExtractiveSummary,
  detectLiveSermonKeyPoint,
  extractSpeakerNameFromTranscript,
  generateOfflineSanctuarySvg,
  isGrammaticallyCompleteSentence,
  isNearDuplicateText,
  polishGrammaticalSentence,
  tryHuggingFaceImage,
  tryHuggingFaceSummary,
} from './openSourceAi.ts';
import {
  runCloudflareWhisperStt,
  runGroqWhisperStt,
  runMistralVoxtralStt,
  sttProviderManager,
} from './sttProviderManager.ts';

export interface SermonRecapResult {
  centralMessage: string;
  closingMessage: string;
  majorPoints: string[];
  socialCaption: string;
  providerUsed: string;
}

interface HealthState {
  failCount: number;
  cooldownUntil: number;
  lastError?: string;
}

const providerHealth = new Map<string, HealthState>();

export const OFFLINE_MODEL_IDS = new Set([
  'local-offline-svg',
  'local-offline-extractive',
  'local-phonetic-dtw',
  'builtin-whisper-tiny-en',
  'builtin-whisper-base-en',
]);

export function isOfflineModelId(modelId?: string | null): boolean {
  return Boolean(modelId && OFFLINE_MODEL_IDS.has(modelId));
}

/**
 * Strict online-only policy:
 * Offline models may ONLY run when the user is explicitly in Offline mode
 * OR explicitly chose an offline model ID for the request.
 */
export function isOfflineAllowed(
  engineMode: AIEngineMode,
  explicitModelId?: string | null
): boolean {
  return engineMode === 'offline' || isOfflineModelId(explicitModelId);
}

export function markProviderSuccess(id: string) {
  providerHealth.set(id, { failCount: 0, cooldownUntil: 0 });
}

export function markProviderFailure(id: string, errMsg: string) {
  const prev = providerHealth.get(id) || { failCount: 0, cooldownUntil: 0 };
  const failCount = prev.failCount + 1;
  const lower = errMsg.toLowerCase();
  const isRateLimit = lower.includes('429') || lower.includes('quota') || lower.includes('rate');
  const isAuth =
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('permission_denied') ||
    lower.includes('invalid') ||
    lower.includes('api key');
  const cooldownMs = isAuth ? 300_000 : isRateLimit ? 180_000 : Math.min(240_000, 60_000 * failCount);
  providerHealth.set(id, {
    failCount,
    cooldownUntil: Date.now() + cooldownMs,
    lastError: errMsg.slice(0, 220),
  });
}

export function getProviderHealthSnapshot(): ProviderHealthEntry[] {
  const now = Date.now();
  const out: ProviderHealthEntry[] = [];
  for (const [id, st] of providerHealth.entries()) {
    out.push({
      id,
      status: st.cooldownUntil > now ? 'cooldown' : 'ready',
      failCount: st.failCount,
      cooldownUntil: st.cooldownUntil,
      lastError: st.lastError,
    });
  }
  return out;
}

export function orderCandidatesWithHealth(candidates: string[], preferred?: string | null): string[] {
  const unique = Array.from(new Set(candidates));
  const now = Date.now();
  const orderedBase =
    preferred && preferred !== 'auto' && unique.includes(preferred)
      ? [preferred, ...unique.filter((c) => c !== preferred)]
      : unique;

  const ready: string[] = [];
  const cooling: Array<{ id: string; until: number }> = [];
  for (const id of orderedBase) {
    const st = providerHealth.get(id);
    if (st && st.cooldownUntil > now) {
      cooling.push({ id, until: st.cooldownUntil });
    } else {
      ready.push(id);
    }
  }
  cooling.sort((a, b) => a.until - b.until);
  return [...ready, ...cooling.map((c) => c.id)];
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function providerLabel(id: string): string {
  switch (id) {
    case 'gemini-4-hydrogen':
      return 'Gemini 4 Hydrogen';
    case 'gemini-3.5-flash-lite':
      return 'Gemini 3.5 Flash Lite';
    case 'gemini-helium':
      return 'Gemini Flash (Helium)';
    case 'gemini-4-live-translate':
      return 'Gemini 4 Live Translate';
    case 'gemini-3.5-transcribe':
      return 'Gemini 3.5 Transcribe';
    case 'openai-gpt-4o-mini':
      return 'OpenAI GPT-4o Mini';
    case 'openai-gpt-4o':
      return 'OpenAI GPT-4o';
    case 'openai-whisper':
      return 'OpenAI Whisper';
    case 'openai-gpt-image':
      return 'OpenAI GPT Image 1';
    case 'huggingface-open-source':
      return 'Hugging Face Open Source';
    case 'deepgram-nova':
    case 'deepgram-nova3':
      return 'Deepgram Nova-3';
    case 'assemblyai-streaming':
    case 'assemblyai-universal':
      return 'AssemblyAI Universal';
    case 'groq-whisper':
      return 'Groq Whisper Large V3 Turbo';
    case 'cloudflare-whisper':
      return 'Cloudflare Workers AI Whisper';
    case 'mistral-voxtral':
      return 'Mistral Voxtral';
    case 'azure-ai-speech':
      return 'Azure AI Speech';
    case 'builtin-whisper-tiny-en':
      return 'OpenAI Whisper Tiny EN (Offline)';
    case 'builtin-whisper-base-en':
      return 'OpenAI Whisper Base EN (Offline)';
    case 'local-offline-extractive':
      return 'Lightweight Offline Extractive Summarizer';
    case 'local-offline-svg':
      return 'Lightweight Sanctuary Art SVG';
    default:
      return id;
  }
}

function parseJsonObjectLoose(raw: string): Record<string, unknown> | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const direct = JSON.parse(trimmed);
    return direct && typeof direct === 'object' ? (direct as Record<string, unknown>) : null;
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      const inner = JSON.parse(match[0]);
      return inner && typeof inner === 'object' ? (inner as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
}

export function buildBoundedSermonContext(
  sermon: SermonState,
  transcripts: TranscriptEntry[],
  maxChars = 12_000
): string {
  const relevant = transcripts
    .filter((t) => t.channel === 'Pastor' || t.channel === 'Master sound mixer' || transcripts.length <= 10)
    .slice(-120);
  const lines: string[] = [];
  let total = 0;
  for (let i = relevant.length - 1; i >= 0; i--) {
    const line = (relevant[i]?.text || '').trim();
    if (!line) continue;
    if (total + line.length + 1 > maxChars) break;
    lines.unshift(line);
    total += line.length + 1;
  }
  const quotes = sermon.quotes
    .slice(0, 15)
    .map((q) => q.text.trim())
    .filter(Boolean)
    .join(' | ');
  const takeaways = sermon.keyTakeaways.slice(0, 15).join('; ');
  return [
    `Title: ${sermon.title}`,
    `Speaker: ${sermon.speaker}`,
    `Theme: ${sermon.centralTheme}`,
    takeaways ? `Takeaways: ${takeaways}` : '',
    quotes ? `Quotes: ${quotes}` : '',
    lines.length ? `Transcript:\n${lines.join('\n')}` : 'Transcript: (No spoken lines recorded yet)',
  ]
    .filter(Boolean)
    .join('\n');
}

function normalizeRecapPayload(
  raw: Record<string, unknown>,
  sermon: SermonState,
  providerUsed: string
): SermonRecapResult | null {
  const centralMessage =
    typeof raw.centralMessage === 'string' && raw.centralMessage.trim()
      ? raw.centralMessage.trim()
      : '';
  const majorPoints = Array.isArray(raw.majorPoints)
    ? raw.majorPoints.map((p) => String(p).trim()).filter(Boolean).slice(0, 6)
    : [];
  if (!centralMessage && majorPoints.length === 0) return null;
  const closingMessage =
    typeof raw.closingMessage === 'string' && raw.closingMessage.trim()
      ? raw.closingMessage.trim()
      : sermon.centralTheme;
  const socialCaption =
    typeof raw.socialCaption === 'string' && raw.socialCaption.trim()
      ? raw.socialCaption.trim()
      : `${sermon.title} — ${centralMessage || sermon.centralTheme}`;
  return {
    centralMessage: centralMessage || sermon.liveSummary || sermon.centralTheme,
    closingMessage,
    majorPoints: majorPoints.length ? majorPoints : [sermon.centralTheme],
    socialCaption,
    providerUsed,
  };
}

async function runOpenAiSummary(
  model: 'gpt-4o-mini' | 'gpt-4o',
  sermon: SermonState,
  transcripts: TranscriptEntry[],
  timeoutMs: number
): Promise<SermonRecapResult> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error('OPENAI_API_KEY not configured');
  const resp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model,
      response_format: { type: 'json_object' },
      max_tokens: 550,
      messages: [
        {
          role: 'system',
          content:
            'Create a polished, accurate church sermon recap and editable social media caption. Return ONLY raw JSON with keys: centralMessage (string), closingMessage (string), majorPoints (array of 3-5 concise strings), socialCaption (string).',
        },
        {
          role: 'user',
          content: buildBoundedSermonContext(sermon, transcripts, 14_000),
        },
      ],
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`OpenAI HTTP ${resp.status}: ${errText.slice(0, 140)}`);
  }
  const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const parsed = parseJsonObjectLoose(data.choices?.[0]?.message?.content || '');
  const recap = parsed ? normalizeRecapPayload(parsed, sermon, providerLabel(model === 'gpt-4o' ? 'openai-gpt-4o' : 'openai-gpt-4o-mini')) : null;
  if (!recap) throw new Error('OpenAI returned an incomplete recap');
  return recap;
}

async function runGeminiSummary(
  model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite',
  sermon: SermonState,
  transcripts: TranscriptEntry[],
  timeoutMs: number
): Promise<SermonRecapResult> {
  if (!isGeminiConfigured()) throw new Error('GEMINI_API_KEY not configured');
  const interaction = await withTimeout(
    ai.interactions.create({
      model,
      system_instruction:
        'Create a polished final sermon recap and editable social media caption from the sermon data. Never publish externally.',
      input: buildBoundedSermonContext(sermon, transcripts, 14_000),
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            centralMessage: { type: 'string' },
            closingMessage: { type: 'string' },
            majorPoints: { type: 'array', items: { type: 'string' } },
            socialCaption: { type: 'string' },
          },
          required: ['centralMessage', 'closingMessage', 'majorPoints', 'socialCaption'],
        },
      },
    }),
    timeoutMs,
    providerLabel(model)
  );
  const parsed = parseJsonObjectLoose(interaction.output_text || '');
  const recap = parsed ? normalizeRecapPayload(parsed, sermon, providerLabel(model)) : null;
  if (!recap) throw new Error(`${providerLabel(model)} returned an empty recap`);
  return recap;
}

export async function summarizeSermonWithFailover(params: {
  sermon: SermonState;
  transcripts: TranscriptEntry[];
  engineMode: AIEngineMode;
  preferredModelId?: string | null;
}): Promise<
  | { ok: true; recap: SermonRecapResult; providerId: string; failoverNote?: string }
  | {
      ok: false;
      error: string;
      status: number;
      allOnlineFailed: boolean;
      noOnlineConfigured?: boolean;
      triedProviders: string[];
    }
> {
  const { sermon, transcripts, engineMode, preferredModelId } = params;
  const allowOffline = isOfflineAllowed(engineMode, preferredModelId);

  if (allowOffline) {
    const recap = buildOfflineExtractiveSummary(sermon, transcripts);
    return {
      ok: true,
      recap,
      providerId: 'local-offline-extractive',
    };
  }

  // Strict online-only mode: build configured online candidates (NEVER touch offline models)
  const configured: string[] = [];
  if (isGeminiConfigured()) {
    configured.push('gemini-4-hydrogen', 'gemini-3.5-flash-lite');
  }
  if (isOpenAIConfigured()) {
    configured.push('openai-gpt-4o-mini', 'openai-gpt-4o');
  }
  if (isHuggingFaceConfigured()) {
    configured.push('huggingface-open-source');
  }

  if (configured.length === 0) {
    return {
      ok: false,
      status: 503,
      allOnlineFailed: true,
      noOnlineConfigured: true,
      triedProviders: [],
      error:
        'No online AI model is configured. Add a Gemini, OpenAI, or Hugging Face API key in your .env file (Settings), or switch to Offline Mode.',
    };
  }

  const order = orderCandidatesWithHealth(configured, preferredModelId);
  const triedProviders: string[] = [];
  const errors: string[] = [];
  const firstCandidate = preferredModelId && preferredModelId !== 'auto' ? preferredModelId : order[0];

  for (const id of order) {
    triedProviders.push(providerLabel(id));
    try {
      let recap: SermonRecapResult | null = null;
      if (id === 'gemini-4-hydrogen') {
        recap = await runGeminiSummary('gemini-4-hydrogen', sermon, transcripts, 28_000);
      } else if (id === 'gemini-3.5-flash-lite') {
        recap = await runGeminiSummary('gemini-3.5-flash-lite', sermon, transcripts, 22_000);
      } else if (id === 'openai-gpt-4o-mini') {
        recap = await runOpenAiSummary('gpt-4o-mini', sermon, transcripts, 25_000);
      } else if (id === 'openai-gpt-4o') {
        recap = await runOpenAiSummary('gpt-4o', sermon, transcripts, 32_000);
      } else if (id === 'huggingface-open-source') {
        recap = await tryHuggingFaceSummary(sermon, transcripts);
        if (!recap) throw new Error('Hugging Face summarizer did not return a valid recap');
      }
      if (recap) {
        markProviderSuccess(id);
        const failoverNote =
          id !== firstCandidate && configured.includes(firstCandidate)
            ? `Switched from ${providerLabel(firstCandidate)} to ${providerLabel(id)} due to an online service error.`
            : undefined;
        return { ok: true, recap, providerId: id, failoverNote };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      markProviderFailure(id, msg);
      errors.push(`${providerLabel(id)}: ${msg}`);
    }
  }

  return {
    ok: false,
    status: 502,
    allOnlineFailed: true,
    triedProviders,
    error: `All configured online summarizers failed (${triedProviders.join(', ')}). Staying in online mode — retry shortly or switch to Offline Mode. (${errors[0] || 'Upstream error'})`,
  };
}

function saveDataImageToMedia(
  dataUrl: string,
  nameHint: string
): { url: string; filename: string } | null {
  const m = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  const saved = saveValidatedImageBuffer('background', buf, nameHint);
  if (!saved.ok) return null;
  return { url: saved.item.url, filename: saved.item.filename };
}

async function runOpenAiImage(
  moodPrompt: string,
  stage?: ServiceStage,
  tone: 'dark' | 'light' = 'dark'
): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error('OPENAI_API_KEY not configured');
  const promptText =
    tone === 'light'
      ? `Soft luminous daylight church worship projection background, ${moodPrompt}, service mood: ${stage || 'Main sermon'}, airy warm ivory and soft pastel tones, calm pale center for crisp dark charcoal text legibility, zero text, no words, no letters, cinematic`
      : `Atmospheric dark church worship projection background, ${moodPrompt}, service mood: ${stage || 'Slow worship'}, subtle warm volumetric light, dark calm center for crisp white text legibility, zero text, no words, no letters, cinematic`;
  const resp = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(45_000),
    body: JSON.stringify({
      model: 'gpt-image-1',
      prompt: promptText,
      size: '1536x1024',
      quality: 'medium',
      n: 1,
    }),
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    throw new Error(`OpenAI Image HTTP ${resp.status}: ${txt.slice(0, 140)}`);
  }
  const data = (await resp.json()) as { data?: Array<{ b64_json?: string }> };
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) throw new Error('OpenAI Image returned no image data');
  const saved = saveValidatedImageBuffer('background', Buffer.from(b64, 'base64'), `ai-${moodPrompt.slice(0, 28)}.png`);
  if (!saved.ok) throw new Error(saved.error);
  return saved.item.url;
}

export async function generateImageWithFailover(params: {
  moodPrompt: string;
  stage?: ServiceStage;
  engineMode: AIEngineMode;
  preferredModelId?: string | null;
  tone?: 'dark' | 'light';
}): Promise<
  | { ok: true; backdrop: string; providerUsed: string; providerId: string; failoverNote?: string }
  | {
      ok: false;
      error: string;
      status: number;
      allOnlineFailed: boolean;
      noOnlineConfigured?: boolean;
      triedProviders: string[];
    }
> {
  const { moodPrompt, stage, engineMode, preferredModelId, tone = 'dark' } = params;
  const allowOffline = isOfflineAllowed(engineMode, preferredModelId);

  if (preferredModelId === 'local-offline-svg' || allowOffline) {
    return {
      ok: true,
      backdrop: generateOfflineSanctuarySvg(moodPrompt, stage, tone),
      providerUsed: 'Lightweight Sanctuary Art SVG',
      providerId: 'local-offline-svg',
    };
  }

  // Strict online-only mode (NO paid Gemini image models since user declined paid API key setup)
  const configured: string[] = [];
  if (isOpenAIConfigured()) configured.push('openai-gpt-image');
  if (isHuggingFaceConfigured()) configured.push('huggingface-open-source');
  if (isGeminiConfigured()) configured.push('gemini-4-hydrogen');

  if (configured.length === 0) {
    return {
      ok: false,
      status: 503,
      allOnlineFailed: true,
      noOnlineConfigured: true,
      triedProviders: [],
      error:
        'No online image model is configured. Add an OpenAI, Hugging Face, or Gemini API key in your .env file (Settings), upload an image from your PC, or switch to Offline Mode.',
    };
  }

  const order = orderCandidatesWithHealth(configured, preferredModelId);
  const triedProviders: string[] = [];
  const errors: string[] = [];
  const firstCandidate = preferredModelId && preferredModelId !== 'auto' ? preferredModelId : order[0];

  for (const id of order) {
    triedProviders.push(providerLabel(id));
    try {
      if (id === 'openai-gpt-image') {
        const url = await runOpenAiImage(moodPrompt, stage, tone);
        markProviderSuccess(id);
        return {
          ok: true,
          backdrop: url,
          providerUsed: 'OpenAI GPT Image 1',
          providerId: id,
          failoverNote:
            id !== firstCandidate && configured.includes(firstCandidate)
              ? `Switched from ${providerLabel(firstCandidate)} to OpenAI GPT Image 1.`
              : undefined,
        };
      }
      if (id === 'huggingface-open-source') {
        const hfImg = await tryHuggingFaceImage(moodPrompt, stage);
        if (!hfImg) throw new Error('Hugging Face FLUX.1 did not return an image');
        const persisted = saveDataImageToMedia(hfImg, `flux-${moodPrompt.slice(0, 28)}.png`);
        markProviderSuccess(id);
        return {
          ok: true,
          backdrop: persisted ? persisted.url : hfImg,
          providerUsed: 'Hugging Face FLUX.1-schnell',
          providerId: id,
          failoverNote:
            id !== firstCandidate && configured.includes(firstCandidate)
              ? `Switched from ${providerLabel(firstCandidate)} to Hugging Face FLUX.1-schnell.`
              : undefined,
        };
      }
      if (id === 'gemini-4-hydrogen') {
        const toneRule =
          tone === 'light'
            ? '- Soft radiant light background (warm ivory, linen, pale sky, or gentle sage/pastel, e.g. #f6f2e8 to #e2d8c3) with a calm center so dark charcoal congregation text remains 100% legible.'
            : '- Deep low-key dark background (#080b12 to #1a2234) so white congregation lyrics in the center remain 100% legible.';
        const svgSystem = `Design an atmospheric 16:9 sanctuary presentation backdrop SVG (viewBox="0 0 1600 900").
Rules:
${toneRule}
- Use 8 to 16 crisp layered elements: subtle SVG radial/linear gradients, soft light shafts, gentle organic waves or geometric sanctuary arches.
- Zero text inside the SVG, zero harsh neon, zero cartoon objects.
- Return ONLY raw valid <svg ...>...</svg> markup.`;
        const svgInput = `Stage: ${stage || 'Slow worship'}\nVisual Mood Prompt: ${moodPrompt}`;
        const geminiSvgOrder: Array<{ model: string; label: string; timeoutMs: number }> = [
          { model: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (SVG)', timeoutMs: 22_000 },
          { model: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (SVG)', timeoutMs: 18_000 },
        ];
        let safeSvg: string | null = null;
        let usedLabel = 'Gemini 4 Hydrogen (SVG)';
        let lastSvgErr: unknown = null;
        for (const attempt of geminiSvgOrder) {
          try {
            const interaction = await withTimeout(
              ai.interactions.create({
                model: attempt.model,
                system_instruction: svgSystem,
                input: svgInput,
                generation_config: { thinking_level: 'low' },
                store: false,
              }),
              attempt.timeoutMs,
              attempt.label
            );
            const parsed = sanitizeGeneratedSvg(interaction.output_text || '');
            if (!parsed) throw new Error(`${attempt.label} did not return a valid SVG`);
            safeSvg = parsed;
            usedLabel = attempt.label;
            break;
          } catch (subErr) {
            lastSvgErr = subErr;
          }
        }
        if (!safeSvg) throw lastSvgErr instanceof Error ? lastSvgErr : new Error('Gemini did not return a valid SVG');
        markProviderSuccess(id);
        return {
          ok: true,
          backdrop: safeSvg,
          providerUsed: usedLabel,
          providerId: id,
          failoverNote:
            usedLabel !== 'Gemini 4 Hydrogen (SVG)'
              ? 'Gemini 4 Hydrogen was busy — completed with online Gemini 3.5 Flash Lite.'
              : id !== firstCandidate && configured.includes(firstCandidate)
                ? `Switched from ${providerLabel(firstCandidate)} to Gemini 4 Hydrogen.`
                : undefined,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      markProviderFailure(id, msg);
      errors.push(`${providerLabel(id)}: ${msg}`);
    }
  }

  return {
    ok: false,
    status: 502,
    allOnlineFailed: true,
    triedProviders,
    error: `All configured online image generators failed (${triedProviders.join(', ')}). Staying in online mode — try again, upload from PC, or switch to Offline Mode. (${errors[0] || 'Upstream error'})`,
  };
}

export function svgToSafeDataUrl(svg: string): string | null {
  const safe = sanitizeGeneratedSvg(svg);
  if (!safe) return null;
  return `data:image/svg+xml;base64,${Buffer.from(safe, 'utf8').toString('base64')}`;
}

type Rgb = [number, number, number];

function parseHexRgb(hex: string): Rgb | null {
  const m = (hex || '').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const raw = m[1];
  if (raw.length === 3) {
    return [
      parseInt(raw[0] + raw[0], 16),
      parseInt(raw[1] + raw[1], 16),
      parseInt(raw[2] + raw[2], 16),
    ];
  }
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16),
  ];
}

function rgbToHex([r, g, b]: Rgb): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

function relativeLuminance([r, g, b]: Rgb): number {
  const lin = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

export function contrastRatioHex(fgHex: string, bgHex: string): number {
  const a = parseHexRgb(fgHex);
  const b = parseHexRgb(bgHex);
  if (!a || !b) return 1;
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function contrastRatioRgb(a: Rgb, b: Rgb): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function blendRgb(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    fg[0] * a + bg[0] * (1 - a),
    fg[1] * a + bg[1] * (1 - a),
    fg[2] * a + bg[2] * (1 - a),
  ];
}

/**
 * Guarantees WCAG AAA-grade readability (>= 7:1) for main text and WCAG AA (>= 4.5:1)
 * for accent references against both the theme base and a realistic bright/dark highlight patch.
 */
export function ensureAccessiblePalette(input: {
  tone: 'dark' | 'light';
  baseHex: string;
  scrimOpacity: number;
  textColor: string;
  accentColor: string;
}): {
  tone: 'dark' | 'light';
  baseHex: string;
  scrimOpacity: number;
  textColor: string;
  accentColor: string;
} {
  const tone: 'dark' | 'light' = input.tone === 'light' ? 'light' : 'dark';
  const defaultBase = tone === 'light' ? '#F3EEE3' : '#0E1320';
  const baseHex = sanitizeHexColor(input.baseHex, defaultBase).slice(0, 7);
  const baseRgb = parseHexRgb(baseHex) || (parseHexRgb(defaultBase) as Rgb);
  const scrimRgb: Rgb = tone === 'light' ? [248, 250, 252] : [4, 6, 12];
  const patchRgb: Rgb = tone === 'light' ? [208, 214, 224] : [56, 66, 86];

  let scrimOpacity = Number.isFinite(input.scrimOpacity)
    ? Math.max(tone === 'light' ? 0.5 : 0.44, Math.min(0.82, input.scrimOpacity))
    : tone === 'light'
    ? 0.62
    : 0.58;

  const minContrast = (fg: Rgb, alpha: number) => {
    const effBase = blendRgb(scrimRgb, baseRgb, alpha);
    const effPatch = blendRgb(scrimRgb, patchRgb, alpha);
    return Math.min(contrastRatioRgb(fg, effBase), contrastRatioRgb(fg, effPatch));
  };

  // Resolve primary text color (>= 7:1)
  const preferredText = parseHexRgb(sanitizeHexColor(input.textColor, tone === 'light' ? '#0F172A' : '#F8FAFC'));
  const textCandidates: Rgb[] = [
    ...(preferredText ? [preferredText] : []),
    ...(tone === 'light'
      ? ([[15, 23, 42], [2, 6, 23]] as Rgb[])
      : ([[248, 250, 252], [255, 255, 255]] as Rgb[])),
  ];

  let chosenText: Rgb = textCandidates[textCandidates.length - 1];
  let foundText = false;
  for (const cand of textCandidates) {
    if (minContrast(cand, scrimOpacity) >= 7.0) {
      chosenText = cand;
      foundText = true;
      break;
    }
  }
  while (!foundText && scrimOpacity < 0.86) {
    scrimOpacity = Math.min(0.86, +(scrimOpacity + 0.06).toFixed(2));
    for (const cand of textCandidates) {
      if (minContrast(cand, scrimOpacity) >= 7.0) {
        chosenText = cand;
        foundText = true;
        break;
      }
    }
  }
  if (!foundText) {
    chosenText = tone === 'light' ? [2, 6, 23] : [255, 255, 255];
  }

  // Resolve accent color (>= 4.5:1)
  const fallbackAccentHex = tone === 'light' ? '#92400E' : '#F0C76E';
  const rawAccent = parseHexRgb(sanitizeHexColor(input.accentColor, fallbackAccentHex)) ||
    (parseHexRgb(fallbackAccentHex) as Rgb);
  const anchor: Rgb = tone === 'light' ? [15, 23, 42] : [255, 251, 235];
  let chosenAccent: Rgb = rawAccent;
  if (minContrast(chosenAccent, scrimOpacity) < 4.5) {
    let adjusted = false;
    for (let step = 1; step <= 8; step++) {
      const candidate = blendRgb(anchor, rawAccent, step * 0.11);
      if (minContrast(candidate, scrimOpacity) >= 4.7) {
        chosenAccent = candidate;
        adjusted = true;
        break;
      }
    }
    if (!adjusted) {
      const fb = parseHexRgb(fallbackAccentHex) as Rgb;
      chosenAccent = minContrast(fb, scrimOpacity) >= 4.5 ? fb : chosenText;
    }
  }

  return {
    tone,
    baseHex: rgbToHex(baseRgb),
    scrimOpacity: +scrimOpacity.toFixed(2),
    textColor: rgbToHex(chosenText),
    accentColor: rgbToHex(chosenAccent),
  };
}

function sanitizeGradientCss(raw: unknown, baseHex: string, accentHex: string, tone: 'dark' | 'light'): string {
  const fallback =
    tone === 'light'
      ? `radial-gradient(ellipse at 50% 28%, ${baseHex} 0%, #E5E7EB 100%)`
      : `radial-gradient(ellipse at 50% 28%, ${baseHex} 0%, #07090F 100%)`;
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (trimmed.length < 18 || trimmed.length > 260) return fallback;
  if (!/^(linear-gradient|radial-gradient)\([a-zA-Z0-9#%,.\s-]+\)$/.test(trimmed)) {
    return fallback;
  }
  if (/url\(|expression|;|[{}<>]/i.test(trimmed)) return fallback;
  void accentHex;
  return trimmed;
}

interface PlannedSermonTheme {
  themeName: string;
  moodPrompt: string;
  tone: 'dark' | 'light';
  baseHex: string;
  textColor: string;
  accentColor: string;
  gradientCss: string;
  scrimOpacity: number;
  fontStyle: 'sans' | 'serif';
  plannerUsed: string;
}

function buildOfflineThemePlan(params: {
  sermon: SermonState;
  transcripts: TranscriptEntry[];
  stage?: ServiceStage;
  customPrompt?: string;
}): PlannedSermonTheme {
  const { sermon, transcripts, stage, customPrompt } = params;
  const recent = (transcripts || []).slice(-10).map((t) => t.text).join(' ');
  const corpus = `${customPrompt || ''} ${sermon?.title || ''} ${sermon?.centralTheme || ''} ${(sermon?.keyTakeaways || []).slice(0, 6).join(' ')} ${recent} ${stage || ''}`.toLowerCase();

  const wantsLight =
    /\b(morning|dawn|sunrise|daylight|sunlight|radiant|bright|light|ivory|cream|linen|parchment|pure|white|easter|resurrection|rejoice|joyful|pastel)\b/.test(
      corpus
    ) && !/\b(dark|night|midnight|obsidian|black|candle|shadow)\b/.test(corpus);
  const tone: 'dark' | 'light' = wantsLight ? 'light' : 'dark';

  let themeName = tone === 'light' ? 'Radiant Dawn' : 'Sanctuary Gold';
  let moodPrompt =
    customPrompt?.trim() ||
    (tone === 'light'
      ? 'soft warm golden morning light streaming across tranquil linen sanctuary arches, peaceful and uplifting'
      : 'warm subtle golden sanctuary light beams over deep calm indigo slate, reverent and majestic');
  let baseHex = tone === 'light' ? '#F5EFE2' : '#121B2E';
  let accentColor = tone === 'light' ? '#92400E' : '#F0C76E';
  let fontStyle: 'sans' | 'serif' = 'serif';

  if (/\b(river|water|peace|still|healing|rest|pasture|shepherd|garden|green|olive|calm)\b/.test(corpus)) {
    themeName = tone === 'light' ? 'Still Waters Morning' : 'Emerald Peace';
    moodPrompt =
      customPrompt?.trim() ||
      (tone === 'light'
        ? 'gentle sage and sunlit river ripples with soft ivory sky, serene healing and peace'
        : 'deep tranquil emerald and still river waves with gentle warm golden shimmer, peaceful pasture');
    baseHex = tone === 'light' ? '#EBF5F0' : '#0B241E';
    accentColor = tone === 'light' ? '#047857' : '#6EE7B7';
  } else if (/\b(fire|revival|praise|celebration|victory|triumph|power|spirit|pentecost|passion)\b/.test(corpus)) {
    themeName = tone === 'light' ? 'Golden Celebration' : 'Revival Amber';
    moodPrompt =
      customPrompt?.trim() ||
      (tone === 'light'
        ? 'warm luminous sunrise amber and ivory rays radiating upward in joyful celebration'
        : 'deep crimson charcoal with warm glowing amber and golden revival light shafts');
    baseHex = tone === 'light' ? '#FBF2E3' : '#24110B';
    accentColor = tone === 'light' ? '#9A3412' : '#FBBF24';
    fontStyle = 'sans';
  } else if (/\b(king|kingdom|royal|majesty|crown|throne|grace|mercy|cross|altar|prayer|intercede|blood)\b/.test(corpus)) {
    themeName = tone === 'light' ? 'Royal Grace Ivory' : 'Majestic Indigo';
    moodPrompt =
      customPrompt?.trim() ||
      (tone === 'light'
        ? 'soft lavender-ivory cathedral arches bathed in gentle morning grace light'
        : 'deep royal plum and midnight cathedral arches with a subtle warm golden cross glow');
    baseHex = tone === 'light' ? '#F3EFFA' : '#1B102E';
    accentColor = tone === 'light' ? '#6D28D9' : '#E9D5FF';
  } else if (/\b(heaven|eternity|star|promise|faith|hope|glory|covenant|obedience|trust)\b/.test(corpus)) {
    themeName = tone === 'light' ? 'Promise of Morning' : 'Steadfast Faith';
    moodPrompt =
      customPrompt?.trim() ||
      (tone === 'light'
        ? 'soft pale sky blue and sunlit warm horizon symbolizing hope, faith, and new beginnings'
        : 'deep midnight sanctuary sky with subtle warm golden horizon glow and distant gentle stars');
    baseHex = tone === 'light' ? '#EDF4FB' : '#0F1D36';
    accentColor = tone === 'light' ? '#1D4ED8' : '#F0C76E';
  }

  const accessible = ensureAccessiblePalette({
    tone,
    baseHex,
    scrimOpacity: tone === 'light' ? 0.58 : 0.56,
    textColor: tone === 'light' ? '#0F172A' : '#F8FAFC',
    accentColor,
  });

  return {
    themeName,
    moodPrompt,
    tone: accessible.tone,
    baseHex: accessible.baseHex,
    textColor: accessible.textColor,
    accentColor: accessible.accentColor,
    gradientCss: sanitizeGradientCss('', accessible.baseHex, accessible.accentColor, accessible.tone),
    scrimOpacity: accessible.scrimOpacity,
    fontStyle,
    plannerUsed: 'Offline Sermon Mood Matcher',
  };
}

function normalizePlannedTheme(
  raw: Record<string, unknown>,
  plannerUsed: string,
  fallback: PlannedSermonTheme
): PlannedSermonTheme {
  const tone: 'dark' | 'light' = raw.tone === 'light' ? 'light' : 'dark';
  const themeName =
    typeof raw.themeName === 'string' && raw.themeName.trim()
      ? raw.themeName.trim().slice(0, 40)
      : fallback.themeName;
  const moodPrompt =
    typeof raw.moodPrompt === 'string' && raw.moodPrompt.trim().length >= 8
      ? raw.moodPrompt.trim().slice(0, 320)
      : fallback.moodPrompt;
  const accessible = ensureAccessiblePalette({
    tone,
    baseHex: typeof raw.baseHex === 'string' ? raw.baseHex : fallback.baseHex,
    scrimOpacity: typeof raw.scrimOpacity === 'number' ? raw.scrimOpacity : tone === 'light' ? 0.6 : 0.56,
    textColor: typeof raw.textColor === 'string' ? raw.textColor : tone === 'light' ? '#0F172A' : '#F8FAFC',
    accentColor: typeof raw.accentColor === 'string' ? raw.accentColor : fallback.accentColor,
  });
  return {
    themeName,
    moodPrompt,
    tone: accessible.tone,
    baseHex: accessible.baseHex,
    textColor: accessible.textColor,
    accentColor: accessible.accentColor,
    gradientCss: sanitizeGradientCss(raw.gradientCss, accessible.baseHex, accessible.accentColor, accessible.tone),
    scrimOpacity: accessible.scrimOpacity,
    fontStyle: raw.fontStyle === 'sans' ? 'sans' : 'serif',
    plannerUsed,
  };
}

async function planThemeFromSermon(params: {
  sermon: SermonState;
  transcripts: TranscriptEntry[];
  stage?: ServiceStage;
  engineMode: AIEngineMode;
  allowOffline: boolean;
  customPrompt?: string;
}): Promise<
  | { ok: true; plan: PlannedSermonTheme }
  | { ok: false; status: number; error: string; allOnlineFailed: boolean; noOnlineConfigured?: boolean }
> {
  const { sermon, transcripts, stage, allowOffline, customPrompt } = params;
  const offlinePlan = buildOfflineThemePlan({ sermon, transcripts, stage, customPrompt });

  if (allowOffline) {
    return { ok: true, plan: offlinePlan };
  }

  const context = buildBoundedSermonContext(sermon, transcripts, 8_000);
  const userInput = [
    `Current Service Stage: ${stage || 'Main sermon'}`,
    customPrompt?.trim() ? `Operator Visual Direction: ${customPrompt.trim()}` : '',
    context,
  ]
    .filter(Boolean)
    .join('\n\n');

  const systemPrompt = `You are a church stage visual director. Based on the live sermon message so far, design a cohesive universal projection background theme that fits the message's spiritual mood (for all scriptures, key points, and quotes).
Return ONLY valid JSON with:
- themeName: short 2-4 word evocative title (e.g. "Dawn of Grace", "Living Waters")
- moodPrompt: vivid 1-sentence 16:9 atmospheric backdrop visual prompt with NO text/words/letters inside the image
- tone: "dark" or "light" (choose "light" only for uplifting sunlit/morning/ivory/joy/purity themes; otherwise "dark")
- baseHex: 6-digit hex matching the backdrop's dominant center color (dark hex if tone="dark", pale light hex if tone="light")
- textColor: high-contrast 6-digit hex for main body text (light/white if tone="dark", deep dark slate if tone="light")
- accentColor: legible 6-digit hex for scripture references & headings contrasting cleanly with the backdrop
- gradientCss: subtle CSS radial-gradient(...) or linear-gradient(...) matching the theme
- scrimOpacity: number between 0.45 and 0.72
- fontStyle: "serif" or "sans"`;

  const candidates: string[] = [];
  if (isGeminiConfigured()) {
    candidates.push('gemini-3.5-flash-lite', 'gemini-4-hydrogen');
  }
  if (isOpenAIConfigured()) {
    candidates.push('openai-gpt-4o-mini');
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      status: 503,
      allOnlineFailed: true,
      noOnlineConfigured: true,
      error:
        'No online AI API key is configured to plan a sermon theme. Add a Gemini or OpenAI key in your .env file (Settings), or switch to Offline Mode.',
    };
  }

  const ordered = orderCandidatesWithHealth(candidates);
  let lastErr = 'Theme planning failed';

  for (const id of ordered) {
    try {
      if (id === 'gemini-4-hydrogen' || id === 'gemini-3.5-flash-lite') {
        const interaction = await withTimeout(
          ai.interactions.create({
            model: id,
            system_instruction: systemPrompt,
            input: userInput,
            generation_config: { thinking_level: 'low' },
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  themeName: { type: 'string' },
                  moodPrompt: { type: 'string' },
                  tone: { type: 'string', enum: ['dark', 'light'] },
                  baseHex: { type: 'string' },
                  textColor: { type: 'string' },
                  accentColor: { type: 'string' },
                  gradientCss: { type: 'string' },
                  scrimOpacity: { type: 'number' },
                  fontStyle: { type: 'string', enum: ['sans', 'serif'] },
                },
                required: ['themeName', 'moodPrompt', 'tone', 'baseHex', 'textColor', 'accentColor'],
              },
            },
          }),
          id === 'gemini-4-hydrogen' ? 18_000 : 14_000,
          providerLabel(id)
        );
        const parsed = parseJsonObjectLoose(interaction.output_text || '');
        if (!parsed) throw new Error(`${providerLabel(id)} returned invalid JSON`);
        markProviderSuccess(id);
        return { ok: true, plan: normalizePlannedTheme(parsed, providerLabel(id), offlinePlan) };
      }

      if (id === 'openai-gpt-4o-mini') {
        const apiKey = process.env.OPENAI_API_KEY?.trim();
        if (!apiKey) throw new Error('OPENAI_API_KEY not configured');
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(14_000),
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            response_format: { type: 'json_object' },
            max_tokens: 320,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userInput },
            ],
          }),
        });
        if (!resp.ok) throw new Error(`OpenAI HTTP ${resp.status}`);
        const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const parsed = parseJsonObjectLoose(data.choices?.[0]?.message?.content || '');
        if (!parsed) throw new Error('OpenAI returned invalid JSON');
        markProviderSuccess(id);
        return { ok: true, plan: normalizePlannedTheme(parsed, 'OpenAI GPT-4o Mini', offlinePlan) };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastErr = msg;
      markProviderFailure(id, msg);
    }
  }

  // Strict online-only: do not silently drop to offline planner
  return {
    ok: false,
    status: 502,
    allOnlineFailed: true,
    error: `Could not plan theme with configured online AI (${lastErr}). Staying in online mode — try again or switch to Offline Mode.`,
  };
}

export async function generateUniversalThemeFromMessage(params: {
  sermon: SermonState;
  transcripts: TranscriptEntry[];
  stage?: ServiceStage;
  engineMode: AIEngineMode;
  preferredImageModelId?: string | null;
  customPrompt?: string;
  isAuto?: boolean;
}): Promise<
  | {
      ok: true;
      theme: VisualTheme;
      prompt: string;
      providerUsed: string;
      plannerUsed: string;
      failoverNote?: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
      allOnlineFailed: boolean;
      noOnlineConfigured?: boolean;
    }
> {
  const { sermon, transcripts, stage, engineMode, preferredImageModelId, customPrompt, isAuto } = params;
  const allowOffline = isOfflineAllowed(engineMode, preferredImageModelId);

  const planned = await planThemeFromSermon({
    sermon,
    transcripts,
    stage,
    engineMode,
    allowOffline,
    customPrompt,
  });
  if (!planned.ok) return planned;

  const plan = planned.plan;
  const img = await generateImageWithFailover({
    moodPrompt: plan.moodPrompt,
    stage,
    engineMode,
    preferredModelId: preferredImageModelId || 'auto',
    tone: plan.tone,
  });
  if (!img.ok) {
    return {
      ok: false,
      status: img.status,
      error: img.error,
      allOnlineFailed: img.allOnlineFailed,
      noOnlineConfigured: img.noOnlineConfigured,
    };
  }

  const id = `${isAuto ? 'theme-auto' : 'theme-msg'}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  let imageUrl: string | undefined;
  let svgDataUrl: string | undefined;
  let mediaFilename: string | undefined;

  if (img.backdrop.startsWith('/api/media/background/')) {
    imageUrl = img.backdrop;
    mediaFilename = path.basename(img.backdrop);
  } else if (img.backdrop.startsWith('data:image/')) {
    imageUrl = img.backdrop;
  } else {
    const safeSvgUrl = svgToSafeDataUrl(img.backdrop);
    if (safeSvgUrl) svgDataUrl = safeSvgUrl;
  }

  const theme: VisualTheme = {
    id,
    name: plan.themeName,
    stageAffinity: isAuto ? 'Auto · From Sermon' : `Message · ${img.providerUsed}`,
    imageUrl,
    svgDataUrl,
    tone: plan.tone,
    gradientCss: plan.gradientCss,
    scrimOpacity: plan.scrimOpacity,
    textColor: plan.textColor,
    accentColor: plan.accentColor,
    fontStyle: plan.fontStyle,
    isCustom: true,
    isAutoGenerated: Boolean(isAuto),
    generatedPrompt: plan.moodPrompt,
    mediaFilename,
  };

  return {
    ok: true,
    theme,
    prompt: plan.moodPrompt,
    providerUsed: img.providerUsed,
    plannerUsed: plan.plannerUsed,
    failoverNote: img.failoverNote,
  };
}

function extFromAudioMime(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('mp3') || lower.includes('mpeg')) return 'mp3';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('flac')) return 'flac';
  return 'webm';
}

async function runOpenAiWhisper(
  buf: Buffer,
  mimeType: string,
  dictionaryHints: string
): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error('OPENAI_API_KEY not configured');
  const form = new FormData();
  const ext = extFromAudioMime(mimeType);
  form.append('file', new Blob([new Uint8Array(buf)], { type: mimeType || 'audio/wav' }), `clip.${ext}`);
  form.append('model', 'whisper-1');
  if (dictionaryHints) {
    form.append('prompt', dictionaryHints.slice(0, 600));
  }
  const resp = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(18_000),
    body: form,
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    throw new Error(`OpenAI Whisper HTTP ${resp.status}: ${txt.slice(0, 120)}`);
  }
  const data = (await resp.json()) as { text?: string };
  return (data.text || '').trim();
}

async function runDeepgramStt(buf: Buffer, mimeType: string): Promise<string> {
  const apiKey = process.env.DEEPGRAM_API_KEY?.trim();
  if (!apiKey) throw new Error('DEEPGRAM_API_KEY not configured');
  const resp = await fetch(
    'https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&punctuate=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Token ${apiKey}`,
        'Content-Type': mimeType || 'audio/wav',
      },
      signal: AbortSignal.timeout(15_000),
      body: new Uint8Array(buf),
    }
  );
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    throw new Error(`Deepgram HTTP ${resp.status}: ${txt.slice(0, 120)}`);
  }
  const data = (await resp.json()) as {
    results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> };
  };
  return (data.results?.channels?.[0]?.alternatives?.[0]?.transcript || '').trim();
}

async function runAssemblyAiStt(buf: Buffer): Promise<string> {
  const apiKey = process.env.ASSEMBLYAI_API_KEY?.trim();
  if (!apiKey) throw new Error('ASSEMBLYAI_API_KEY not configured');
  const upResp = await fetch('https://api.assemblyai.com/v2/upload', {
    method: 'POST',
    headers: { authorization: apiKey, 'content-type': 'application/octet-stream' },
    signal: AbortSignal.timeout(12_000),
    body: new Uint8Array(buf),
  });
  if (!upResp.ok) throw new Error(`AssemblyAI upload HTTP ${upResp.status}`);
  const upData = (await upResp.json()) as { upload_url?: string };
  if (!upData.upload_url) throw new Error('AssemblyAI missing upload_url');

  const trResp = await fetch('https://api.assemblyai.com/v2/transcript', {
    method: 'POST',
    headers: { authorization: apiKey, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ audio_url: upData.upload_url }),
  });
  if (!trResp.ok) throw new Error(`AssemblyAI create HTTP ${trResp.status}`);
  const trData = (await trResp.json()) as { id?: string };
  if (!trData.id) throw new Error('AssemblyAI missing transcript id');

  const deadline = Date.now() + 18_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 900));
    const poll = await fetch(`https://api.assemblyai.com/v2/transcript/${encodeURIComponent(trData.id)}`, {
      headers: { authorization: apiKey },
      signal: AbortSignal.timeout(6_000),
    });
    if (!poll.ok) continue;
    const body = (await poll.json()) as { status?: string; text?: string; error?: string };
    if (body.status === 'completed') return (body.text || '').trim();
    if (body.status === 'error') throw new Error(body.error || 'AssemblyAI transcription error');
  }
  throw new Error('AssemblyAI transcription timed out');
}

async function runAzureStt(buf: Buffer, mimeType: string): Promise<string> {
  const apiKey = process.env.AZURE_SPEECH_KEY?.trim();
  const region = process.env.AZURE_SPEECH_REGION?.trim();
  if (!apiKey || !region) throw new Error('AZURE_SPEECH_KEY or AZURE_SPEECH_REGION not configured');
  const safeRegion = region.replace(/[^a-z0-9-]/gi, '');
  if (!safeRegion) throw new Error('Invalid AZURE_SPEECH_REGION');
  const lower = mimeType.toLowerCase();
  if (!lower.includes('wav') && !lower.includes('ogg')) {
    throw new Error('Azure REST STT expects WAV or OGG audio');
  }
  const resp = await fetch(
    `https://${safeRegion}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US`,
    {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': apiKey,
        'Content-Type': lower.includes('ogg') ? 'audio/ogg; codecs=opus' : 'audio/wav',
      },
      signal: AbortSignal.timeout(15_000),
      body: new Uint8Array(buf),
    }
  );
  if (!resp.ok) throw new Error(`Azure Speech HTTP ${resp.status}`);
  const data = (await resp.json()) as { DisplayText?: string; RecognitionStatus?: string };
  if (data.RecognitionStatus && data.RecognitionStatus !== 'Success' && data.RecognitionStatus !== 'NoMatch') {
    throw new Error(`Azure Speech status: ${data.RecognitionStatus}`);
  }
  return (data.DisplayText || '').trim();
}

export async function transcribeAudioWithFailover(params: {
  audioBase64: string;
  mimeType: string;
  channel?: AudioChannelRole;
  languageHint?: string;
  dictionaryHints?: string;
  engineMode: AIEngineMode;
  preferredModelId?: string | null;
}): Promise<
  | {
      ok: true;
      transcript: string;
      providerUsed: string;
      providerId: string;
      failoverNote?: string;
      failedFromProviderId?: string;
    }
  | {
      ok: false;
      error: string;
      status: number;
      allOnlineFailed: boolean;
      noOnlineConfigured?: boolean;
      triedProviders: string[];
      triedProviderIds?: string[];
    }
> {
  const { audioBase64, mimeType, channel, languageHint, dictionaryHints, engineMode, preferredModelId } = params;
  if (engineMode === 'offline' || isOfflineModelId(preferredModelId)) {
    return {
      ok: false,
      status: 400,
      allOnlineFailed: false,
      triedProviders: [],
      error:
        'Cloud audio transcription is paused while Offline Emergency Mode is selected. Switch back to Cloud mode to resume multi-provider STT.',
    };
  }

  // Respect user's prioritized cloud STT order from sttProviderManager, while always including any explicitly configured provider
  const sttPriority = sttProviderManager.getOrderedEnabledSttProviders();
  const mappedPriority: string[] = [];
  for (const pid of sttPriority) {
    if (pid === 'gemini-live' && isGeminiConfigured()) {
      mappedPriority.push('gemini-3.5-transcribe', 'gemini-helium', 'gemini-3.5-flash-lite');
    } else if (pid === 'deepgram-nova3' && isDeepgramConfigured()) mappedPriority.push('deepgram-nova');
    else if (pid === 'assemblyai-universal' && isAssemblyAIConfigured()) mappedPriority.push('assemblyai-streaming');
    else if (pid === 'groq-whisper' && isGroqConfigured()) mappedPriority.push('groq-whisper');
    else if (pid === 'cloudflare-whisper' && isCloudflareConfigured()) mappedPriority.push('cloudflare-whisper');
    else if (pid === 'mistral-voxtral' && isMistralConfigured()) mappedPriority.push('mistral-voxtral');
  }
  if (isDeepgramConfigured() && !mappedPriority.includes('deepgram-nova')) mappedPriority.push('deepgram-nova');
  if (isGroqConfigured() && !mappedPriority.includes('groq-whisper')) mappedPriority.push('groq-whisper');
  if (isCloudflareConfigured() && !mappedPriority.includes('cloudflare-whisper')) mappedPriority.push('cloudflare-whisper');
  if (isMistralConfigured() && !mappedPriority.includes('mistral-voxtral')) mappedPriority.push('mistral-voxtral');
  if (isAssemblyAIConfigured() && !mappedPriority.includes('assemblyai-streaming')) mappedPriority.push('assemblyai-streaming');
  if (isOpenAIConfigured() && !mappedPriority.includes('openai-whisper')) mappedPriority.push('openai-whisper');
  if (isAzureConfigured() && !mappedPriority.includes('azure-ai-speech')) mappedPriority.push('azure-ai-speech');
  if (isGeminiConfigured()) {
    if (!mappedPriority.includes('gemini-3.5-transcribe')) mappedPriority.push('gemini-3.5-transcribe');
    if (!mappedPriority.includes('gemini-helium')) mappedPriority.push('gemini-helium');
    if (!mappedPriority.includes('gemini-3.5-flash-lite')) mappedPriority.push('gemini-3.5-flash-lite');
  }

  const configured = Array.from(new Set(mappedPriority));

  if (configured.length === 0) {
    return {
      ok: false,
      status: 503,
      allOnlineFailed: true,
      noOnlineConfigured: true,
      triedProviders: [],
      error:
        'No cloud speech provider API key is configured. Add Gemini, Deepgram, AssemblyAI, Groq, Cloudflare, or Mistral keys in Settings > Secrets (or .env), or activate Lightweight Offline Fallback.',
    };
  }

  const normalizedPref =
    preferredModelId === 'gemini-transcribe-live-1' ||
    preferredModelId === 'gemini-3.5-transcribe-live' ||
    preferredModelId === 'gemini-4-live' ||
    preferredModelId === 'gemini-4-live-translate' ||
    preferredModelId === 'gemini-live'
      ? 'gemini-3.5-transcribe'
      : preferredModelId === 'deepgram-nova3'
      ? 'deepgram-nova'
      : preferredModelId === 'assemblyai-universal'
      ? 'assemblyai-streaming'
      : preferredModelId === 'openai-realtime'
      ? 'openai-whisper'
      : preferredModelId;

  // When the user explicitly selects a specific provider, ALWAYS try it first (don't silently skip it for prior cooldown)
  const baseOrder = orderCandidatesWithHealth(configured, normalizedPref);
  const order =
    normalizedPref && normalizedPref !== 'auto' && configured.includes(normalizedPref)
      ? [normalizedPref, ...baseOrder.filter((id) => id !== normalizedPref)]
      : baseOrder;

  const audioBuf = Buffer.from(audioBase64, 'base64');
  const triedProviders: string[] = [];
  const triedProviderIds: string[] = [];
  const errors: string[] = [];
  const firstCandidate = normalizedPref && normalizedPref !== 'auto' ? normalizedPref : order[0];

  for (const id of order) {
    triedProviders.push(providerLabel(id));
    triedProviderIds.push(id);
    const attemptStart = Date.now();
    try {
      let transcript = '';
      if (id === 'gemini-3.5-transcribe') {
        const interaction = await withTimeout(
          audioAi.interactions.create({
            model: 'gemini-3.5-transcribe',
            input: [
              { type: 'audio', data: audioBase64, mime_type: mimeType || 'audio/wav' },
              {
                type: 'text',
                text: `Transcribe this live church audio accurately. Active audio channel: ${channel || 'Master sound mixer'}. Language context: ${languageHint || 'English / Nigerian English / Pidgin / Yoruba / Igbo / Hausa code-switching'}. Vocabulary hints: ${dictionaryHints || ''}. Ignore background clapping/chatter and prioritize the lead speaker. Output only the spoken transcript.`,
              },
            ],
            store: false,
          }),
          16_000,
          'Gemini 3.5 Transcribe'
        );
        transcript = (interaction.output_text || '').trim();
      } else if (id === 'gemini-helium' || id === 'gemini-3.5-flash-lite') {
        const interaction = await withTimeout(
          ai.interactions.create({
            model: id,
            input: [
              { type: 'audio', data: audioBase64, mime_type: mimeType || 'audio/wav' },
              {
                type: 'text',
                text: `Transcribe this live church audio verbatim. Active audio channel: ${channel || 'Master sound mixer'}. Language context: ${languageHint || 'English / Nigerian English / Pidgin / Yoruba / Igbo / Hausa code-switching'}. Vocabulary hints: ${dictionaryHints || ''}. Ignore background clapping/chatter and prioritize the lead speaker. Output ONLY the spoken transcript with no commentary or labels.`,
              },
            ],
            generation_config: {
              thinking_level: 'minimal',
            },
            store: false,
          }),
          14_000,
          id === 'gemini-helium' ? 'Gemini Flash (Helium) Audio' : 'Gemini 3.5 Flash Lite Audio'
        );
        transcript = (interaction.output_text || '').trim();
      } else if (id === 'deepgram-nova') {
        transcript = await runDeepgramStt(audioBuf, mimeType);
      } else if (id === 'assemblyai-streaming') {
        transcript = await runAssemblyAiStt(audioBuf);
      } else if (id === 'groq-whisper') {
        transcript = await runGroqWhisperStt(
          audioBuf,
          mimeType,
          dictionaryHints || '',
          sttProviderManager.getModelForProvider('groq-whisper')
        );
      } else if (id === 'cloudflare-whisper') {
        transcript = await runCloudflareWhisperStt(
          audioBuf,
          sttProviderManager.getModelForProvider('cloudflare-whisper')
        );
      } else if (id === 'mistral-voxtral') {
        transcript = await runMistralVoxtralStt(
          audioBuf,
          mimeType,
          sttProviderManager.getModelForProvider('mistral-voxtral')
        );
      } else if (id === 'openai-whisper') {
        transcript = await runOpenAiWhisper(audioBuf, mimeType, dictionaryHints || '');
      } else if (id === 'azure-ai-speech') {
        transcript = await runAzureStt(audioBuf, mimeType);
      }
      const latencyMs = Date.now() - attemptStart;
      markProviderSuccess(id);
      const unifiedId = sttProviderManager.normalizeProviderId(id);
      if (unifiedId) {
        sttProviderManager.recordSuccess(unifiedId, latencyMs);
        if (unifiedId !== 'gemini-visuals') {
          sttProviderManager.setActiveSttProvider(
            unifiedId,
            id !== firstCandidate ? `Automatic failover from ${providerLabel(firstCandidate)}` : undefined
          );
        }
      }
      const didFailover = id !== firstCandidate && configured.includes(firstCandidate);
      const firstErr = errors[0] ? ` — ${errors[0]}` : '';
      const failoverNote = didFailover
        ? `Switched from ${providerLabel(firstCandidate)} to ${providerLabel(id)} (${latencyMs} ms${firstErr}).`
        : undefined;
      return {
        ok: true,
        transcript,
        providerUsed: providerLabel(id),
        providerId: id,
        failoverNote,
        failedFromProviderId: didFailover ? firstCandidate : undefined,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      markProviderFailure(id, msg);
      const unifiedId = sttProviderManager.normalizeProviderId(id);
      if (unifiedId) sttProviderManager.recordFailure(unifiedId, msg);
      errors.push(`${providerLabel(id)}: ${msg}`);
    }
  }

  return {
    ok: false,
    status: 502,
    allOnlineFailed: true,
    triedProviders,
    triedProviderIds,
    error: `All configured cloud speech providers failed (${triedProviders.join(', ')}). Activate Lightweight Offline Fallback if internet is down. (${errors[0] || 'Upstream error'})`,
  };
}

export type DistilledKeyPointResult =
  | {
      ok: true;
      text: string;
      label: string;
      contentType: 'key_point' | 'punchline';
      speakerName?: string | null;
      associatedScripture?: string | null;
      providerUsed: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
      emptyWindow?: boolean;
      allOnlineFailed?: boolean;
    };

/**
 * Distills ONE grammatically complete, meaningful, publication-ready key point or punchline
 * from the last 10 minutes of the live sermon (avoiding duplicates of already-broadcast points).
 * Respects strict online-only failover unless allowOffline is true.
 */
export async function distillBestKeyPointFromWindow(params: {
  sermon: SermonState;
  transcripts: TranscriptEntry[];
  churchName: string;
  engineMode: AIEngineMode;
  preferredModelId?: string | null;
  excludeTexts: string[];
  windowMinutes?: number;
  allowFallbackToRecent?: boolean;
}): Promise<DistilledKeyPointResult> {
  const {
    sermon,
    transcripts,
    churchName,
    engineMode,
    preferredModelId,
    excludeTexts,
    windowMinutes = 10,
    allowFallbackToRecent = false,
  } = params;
  const allowOffline = isOfflineAllowed(engineMode, preferredModelId);
  const cutoffMs = Date.now() - Math.max(2, Math.min(20, windowMinutes)) * 60_000;

  const finalTranscripts = (transcripts || []).filter((t) => t.isFinal && (t.text || '').trim().length >= 12);
  let windowLines = finalTranscripts.filter((t) => {
    const ms = Date.parse(t.timestamp);
    return Number.isFinite(ms) && ms >= cutoffMs;
  });
  if (windowLines.length === 0 && allowFallbackToRecent) {
    windowLines = finalTranscripts.slice(-14);
  }

  const recentQuotes = (sermon.quotes || []).filter((q) => {
    if (q.status === 'dismissed') return false;
    const ms = Date.parse(q.timestamp);
    return (Number.isFinite(ms) && ms >= cutoffMs) || allowFallbackToRecent;
  });

  const combinedText = windowLines.map((t) => t.text.trim()).join('\n');
  let detectedSpeaker: string | null = null;
  for (let i = windowLines.length - 1; i >= 0; i--) {
    const sp = extractSpeakerNameFromTranscript(windowLines[i].text);
    if (sp) {
      detectedSpeaker = sp;
      break;
    }
  }

  const hasEnoughMaterial =
    combinedText.length >= 35 ||
    recentQuotes.length > 0 ||
    (allowFallbackToRecent && (sermon.keyTakeaways?.length > 0 || (sermon.mainArgument || '').length > 20));

  if (!hasEnoughMaterial) {
    return {
      ok: false,
      status: 204,
      emptyWindow: true,
      error: 'Not enough new sermon speech in the last 10 minutes to distill a fresh key point.',
    };
  }

  const pickOfflineBest = (): DistilledKeyPointResult => {
    // 1. Prefer an unbroadcast quote/punchline already captured in the window
    for (const q of recentQuotes) {
      if (q.broadcastedAt) continue;
      const polished = polishGrammaticalSentence(q.text);
      if (isGrammaticallyCompleteSentence(polished) && !isNearDuplicateText(polished, excludeTexts)) {
        const isPunch = q.contentType === 'punchline';
        return {
          ok: true,
          text: polished,
          label: isPunch ? 'Punchline' : 'Key Point',
          contentType: isPunch ? 'punchline' : 'key_point',
          speakerName: detectedSpeaker,
          associatedScripture: q.associatedScripture || null,
          providerUsed: 'Built-in Offline Key-Point Distiller',
        };
      }
    }

    // 2. Scan individual transcript lines with live sermon detector
    for (let i = windowLines.length - 1; i >= 0; i--) {
      const hit = detectLiveSermonKeyPoint(windowLines[i].text, excludeTexts, true);
      if (hit && isGrammaticallyCompleteSentence(hit.text)) {
        return {
          ok: true,
          text: hit.text,
          label: hit.contentType === 'punchline' ? 'Punchline' : 'Key Point',
          contentType: hit.contentType === 'punchline' ? 'punchline' : 'key_point',
          speakerName: detectedSpeaker,
          associatedScripture: sermon.scriptureIndex?.[0]?.reference || null,
          providerUsed: 'Built-in Offline Key-Point Distiller',
        };
      }
    }

    // 3. Extractive summarizer over the window
    const summary = buildOfflineExtractiveSummary(sermon, windowLines.length > 0 ? windowLines : finalTranscripts.slice(-12));
    const pool = [
      ...summary.majorPoints,
      summary.centralMessage,
      ...(allowFallbackToRecent ? sermon.keyTakeaways || [] : []),
      ...(allowFallbackToRecent && sermon.mainArgument ? [sermon.mainArgument] : []),
    ];
    for (const raw of pool) {
      const polished = polishGrammaticalSentence(raw);
      if (isGrammaticallyCompleteSentence(polished) && !isNearDuplicateText(polished, excludeTexts)) {
        return {
          ok: true,
          text: polished,
          label: 'Key Point',
          contentType: 'key_point',
          speakerName: detectedSpeaker,
          associatedScripture: sermon.scriptureIndex?.[0]?.reference || null,
          providerUsed: 'Built-in Offline Extractive Summarizer',
        };
      }
    }

    // 4. Last fallback: longest clean declarative sentence from recent transcripts
    const rawSents = combinedText
      .split(/(?<=[.!])\s+|\n+/)
      .map((s) => polishGrammaticalSentence(s))
      .filter((s) => isGrammaticallyCompleteSentence(s) && !isNearDuplicateText(s, excludeTexts))
      .sort((a, b) => b.length - a.length);
    if (rawSents.length > 0) {
      return {
        ok: true,
        text: rawSents[0],
        label: 'Key Point',
        contentType: 'key_point',
        speakerName: detectedSpeaker,
        associatedScripture: sermon.scriptureIndex?.[0]?.reference || null,
        providerUsed: 'Built-in Offline Key-Point Distiller',
      };
    }

    return {
      ok: false,
      status: 204,
      emptyWindow: true,
      error: 'No new complete sermon key point is ready yet (recent points were already broadcast).',
    };
  };

  if (allowOffline) {
    return pickOfflineBest();
  }

  const systemPrompt = `You are a master church broadcast editor (like Aria Screen). Read the last ${windowMinutes} minutes of a live sermon and extract or paraphrase ONE unforgettable, stand-alone key point or punchline to project live to the congregation.
Rules:
1. It MUST be ONE grammatically complete, polished, meaningful declarative sentence (10 to 22 words).
2. Remove all speech fillers ("um", "you know", "church"), false starts, repetitions, and unfinished clauses.
3. Never output a question, greeting, Bible lookup instruction ("open your Bibles"), or stage direction.
4. Stay 100% faithful to the preacher's theology and exact message — clarify and polish grammar without inventing doctrine.
5. Do NOT repeat any sentence listed under ALREADY_BROADCAST.
6. If the speaker explicitly introduced themselves by name in the excerpt (e.g. "My name is Pastor..."), return it in speakerName; otherwise null.
7. Return ONLY valid JSON matching the schema.`;

  const excerpt = [
    `Church: ${churchName}`,
    `Current Speaker: ${sermon.speaker || 'Guest Minister'}`,
    `Sermon Title: ${sermon.title || 'Live Message'}`,
    excludeTexts.length > 0
      ? `ALREADY_BROADCAST:\n${excludeTexts.slice(-8).map((t) => `- ${t}`).join('\n')}`
      : '',
    recentQuotes.length > 0
      ? `CAPTURED_POINTS:\n${recentQuotes.slice(-6).map((q) => `- ${q.text}`).join('\n')}`
      : '',
    `RECENT_TRANSCRIPT (last ${windowMinutes} min):\n${combinedText.slice(-5500) || sermon.mainArgument}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const candidates: string[] = [];
  if (isGeminiConfigured()) {
    candidates.push('gemini-3.5-flash-lite', 'gemini-4-hydrogen');
  }
  if (isOpenAIConfigured()) {
    candidates.push('openai-gpt-4o-mini');
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      status: 503,
      allOnlineFailed: true,
      error: 'No online AI API key is configured. Add a Gemini or OpenAI key in .env, or switch to Offline Mode.',
    };
  }

  const ordered = orderCandidatesWithHealth(candidates);
  let lastErr = 'Key-point distillation failed';

  for (const id of ordered) {
    try {
      let parsed: Record<string, unknown> | null = null;
      if (id === 'gemini-3.5-flash-lite' || id === 'gemini-4-hydrogen') {
        const interaction = await withTimeout(
          ai.interactions.create({
            model: id,
            system_instruction: systemPrompt,
            input: excerpt,
            generation_config: { thinking_level: 'low' },
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  text: { type: 'string' },
                  contentType: { type: 'string', enum: ['key_point', 'punchline'] },
                  speakerName: { type: 'string', nullable: true },
                  associatedScripture: { type: 'string', nullable: true },
                },
                required: ['text', 'contentType'],
              },
            },
          }),
          id === 'gemini-3.5-flash-lite' ? 12_000 : 18_000,
          providerLabel(id)
        );
        parsed = parseJsonObjectLoose(interaction.output_text || '');
      } else if (id === 'openai-gpt-4o-mini') {
        const apiKey = process.env.OPENAI_API_KEY?.trim();
        if (!apiKey) throw new Error('OPENAI_API_KEY not configured');
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(12_000),
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            response_format: { type: 'json_object' },
            max_tokens: 180,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: excerpt },
            ],
          }),
        });
        if (!resp.ok) throw new Error(`OpenAI HTTP ${resp.status}`);
        const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        parsed = parseJsonObjectLoose(data.choices?.[0]?.message?.content || '');
      }

      if (!parsed || typeof parsed.text !== 'string') {
        throw new Error(`${providerLabel(id)} returned invalid JSON`);
      }

      const polished = polishGrammaticalSentence(parsed.text);
      if (!isGrammaticallyCompleteSentence(polished)) {
        throw new Error(`${providerLabel(id)} returned an incomplete sentence`);
      }
      if (isNearDuplicateText(polished, excludeTexts)) {
        markProviderSuccess(id);
        return {
          ok: false,
          status: 204,
          emptyWindow: true,
          error: 'No distinct new sermon key point in the last 10 minutes yet.',
        };
      }

      markProviderSuccess(id);
      const isPunch = parsed.contentType === 'punchline';
      const rawSpeaker = typeof parsed.speakerName === 'string' && parsed.speakerName.trim().length >= 3
        ? parsed.speakerName.trim().slice(0, 60)
        : detectedSpeaker;
      const rawRef = typeof parsed.associatedScripture === 'string' && parsed.associatedScripture.trim().length >= 3
        ? parsed.associatedScripture.trim().slice(0, 40)
        : sermon.scriptureIndex?.[0]?.reference || null;

      return {
        ok: true,
        text: polished,
        label: isPunch ? 'Punchline' : 'Key Point',
        contentType: isPunch ? 'punchline' : 'key_point',
        speakerName: rawSpeaker,
        associatedScripture: rawRef,
        providerUsed: providerLabel(id),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastErr = msg;
      markProviderFailure(id, msg);
    }
  }

  return {
    ok: false,
    status: 502,
    allOnlineFailed: true,
    error: `Online key-point distillation failed (${lastErr}). Staying in online mode — try again or switch to Offline Mode.`,
  };
}
