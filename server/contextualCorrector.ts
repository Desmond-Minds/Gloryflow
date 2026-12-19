import type { ContextualCorrectionResult } from '../shared/types.ts';
import { getResourceHealthSnapshot } from './offlineModelRegistry.ts';

/**
 * Built-in deterministic Nigerian-English / sermon ASR homophone & biblical name corrector.
 * Runs in <2ms completely offline and NEVER alters rawText—returns suggested contextual correction
 * with confidence, reason, and speech classification.
 */
const THEOLOGICAL_REPLACEMENTS: Array<{ pattern: RegExp; replacement: string; reason: string }> = [
  { pattern: /\bsam(?:s)?\s+(\d)/gi, replacement: 'Psalms $1', reason: 'Homophone: "Sam/Sams" → "Psalms" before chapter number' },
  { pattern: /\bpalm(?:s)?\s+(\d)/gi, replacement: 'Psalms $1', reason: 'Homophone: "Palm/Palms" → "Psalms" before chapter number' },
  { pattern: /\b(?:core|cur)inthians\b/gi, replacement: 'Corinthians', reason: 'Biblical book spelling normalization' },
  { pattern: /\btes+alonians\b/gi, replacement: 'Thessalonians', reason: 'Biblical book spelling normalization' },
  { pattern: /\bphil?ip+ians\b/gi, replacement: 'Philippians', reason: 'Biblical book spelling normalization' },
  { pattern: /\bcol+os+ians\b/gi, replacement: 'Colossians', reason: 'Biblical book spelling normalization' },
  { pattern: /\b(?:ef|ep)esians\b/gi, replacement: 'Ephesians', reason: 'Biblical book spelling normalization' },
  { pattern: /\bgalat(?:i)?ans\b/gi, replacement: 'Galatians', reason: 'Biblical book spelling normalization' },
  { pattern: /\bdeut(?:e)?ronomy\b/gi, replacement: 'Deuteronomy', reason: 'Biblical book spelling normalization' },
  { pattern: /\bleviticus\b/gi, replacement: 'Leviticus', reason: 'Biblical book spelling normalization' },
  { pattern: /\beclesi(?:a)?stes\b/gi, replacement: 'Ecclesiastes', reason: 'Biblical book spelling normalization' },
  { pattern: /\bhabak+uk\b/gi, replacement: 'Habakkuk', reason: 'Biblical book spelling normalization' },
  { pattern: /\bzephan(?:i)?ah\b/gi, replacement: 'Zephaniah', reason: 'Biblical book spelling normalization' },
  { pattern: /\bzech(?:a)?riah\b/gi, replacement: 'Zechariah', reason: 'Biblical book spelling normalization' },
  { pattern: /\bnehe?m(?:a)?yah\b/gi, replacement: 'Nehemiah', reason: 'Biblical book spelling normalization' },
  { pattern: /\bjerem(?:a)?yah\b/gi, replacement: 'Jeremiah', reason: 'Biblical book spelling normalization' },
  { pattern: /\bisa(?:a)?yah\b/gi, replacement: 'Isaiah', reason: 'Biblical book spelling normalization' },
  { pattern: /\bchronicle\s+(\d)/gi, replacement: 'Chronicles $1', reason: 'Biblical book pluralization before chapter' },
  { pattern: /\bfast\s+chronicles\b/gi, replacement: '1 Chronicles', reason: 'Accent homophone: "fast" → "1st" Chronicles' },
  { pattern: /\bfast\s+corinthians\b/gi, replacement: '1 Corinthians', reason: 'Accent homophone: "fast" → "1st" Corinthians' },
  { pattern: /\bfast\s+peter\b/gi, replacement: '1 Peter', reason: 'Accent homophone: "fast" → "1st" Peter' },
  { pattern: /\bfast\s+john\b/gi, replacement: '1 John', reason: 'Accent homophone: "fast" → "1st" John' },
  { pattern: /\bfast\s+kings\b/gi, replacement: '1 Kings', reason: 'Accent homophone: "fast" → "1st" Kings' },
  { pattern: /\bfast\s+samuel\b/gi, replacement: '1 Samuel', reason: 'Accent homophone: "fast" → "1st" Samuel' },
  { pattern: /\bno\s+wea?pon\s+form\s+against\b/gi, replacement: 'no weapon formed against', reason: 'Biblical phrasing correction (Isaiah 54:17)' },
  { pattern: /\bthe\s+lord\s+is\s+my\s+she(?:p|pp?a|pe)rd\b/gi, replacement: 'the Lord is my shepherd', reason: 'Biblical phrasing correction (Psalms 23:1)' },
  { pattern: /\bin\s+the\s+valley\s+of\s+(?:the\s+)?shadow\s+of\s+debt\b/gi, replacement: 'in the valley of the shadow of death', reason: 'Homophone: "debt" → "death" in Psalm 23 context' },
  { pattern: /\bshadow\s+of\s+debt\b/gi, replacement: 'shadow of death', reason: 'Homophone: "debt" → "death" in biblical context' },
  { pattern: /\b(?:alter|altar)\s+call\b/gi, replacement: 'altar call', reason: 'Theological homophone: "alter" → "altar"' },
  { pattern: /\bholy\s+ghost\s+annointing\b/gi, replacement: 'Holy Ghost anointing', reason: 'Theological spelling normalization' },
  { pattern: /\bhalle?l(?:u|oo)j?ah\b/gi, replacement: 'Hallelujah', reason: 'Praise term spelling normalization' },
  { pattern: /\brighteous?nes+s\b/gi, replacement: 'righteousness', reason: 'Theological term normalization' },
  { pattern: /\bsanctification\b/gi, replacement: 'sanctification', reason: 'Theological term normalization' },
  { pattern: /\bgreat\s+multit?ude\b/gi, replacement: 'great multitude', reason: 'Biblical term normalization' },
  { pattern: /\bcovenant\s+k(?:ee|i)ping\b/gi, replacement: 'covenant-keeping', reason: 'Theological compound normalization' },
  { pattern: /\bblood\s+of\s+the\s+lamp\b/gi, replacement: 'blood of the Lamb', reason: 'Homophone: "lamp" → "Lamb" in biblical context' },
  { pattern: /\blamp\s+of\s+god\b/gi, replacement: 'Lamb of God', reason: 'Homophone: "lamp" → "Lamb" in biblical context' },
  { pattern: /\bword\s+is\s+a\s+lamb\s+unto\b/gi, replacement: 'word is a lamp unto', reason: 'Homophone: "lamb" → "lamp" in Psalm 119:105 context' },
  { pattern: /\bbegot+en\s+sun\b/gi, replacement: 'begotten Son', reason: 'Homophone: "sun" → "Son" in John 3:16 context' },
  { pattern: /\bpeace\s+(?:which|that)\s+pass(?:eth|es)\s+all\s+understanding\b/gi, replacement: 'peace which passeth all understanding', reason: 'Biblical phrasing preservation (Philippians 4:7)' },
  { pattern: /\bfast\s+to\s+fast\b/gi, replacement: 'face to face', reason: 'Homophone in biblical context' },
];

const REFERENCE_CUE_RE =
  /\b(?:genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|samuel|kings|chronicles|ezra|nehemiah|esther|job|psalms?|proverbs|ecclesiastes|isaiah|jeremiah|lamentations|ezekiel|daniel|hosea|joel|amos|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi|matthew|mark|luke|john|acts|romans|corinthians|galatians|ephesians|philippians|colossians|thessalonians|timothy|titus|philemon|hebrews|james|peter|jude|revelation)\s+\d+(?:[:\s]+(?:verse\s+)?\d+)?\b/i;

const QUOTE_INTRO_RE =
  /\b(?:the\s+bible\s+says|scripture\s+says|the\s+word\s+of\s+god\s+says|it\s+is\s+written|paul\s+wrote|david\s+said|jesus\s+said|as\s+it\s+is\s+written|god\s+declared)\b/i;

function classifyUtterance(text: string): ContextualCorrectionResult['classification'] {
  if (REFERENCE_CUE_RE.test(text)) return 'reference';
  if (QUOTE_INTRO_RE.test(text)) return 'verbatim_quote';
  if (
    /\b(?:shepherd|still\s+waters|shadow\s+of\s+death|no\s+weapon|work\s+together\s+for\s+good|loved\s+the\s+world|seek\s+first\s+the\s+kingdom|mount\s+up\s+with\s+wings|plans?\s+to\s+prosper|fear\s+not|anxious\s+for\s+nothing)\b/i.test(
      text
    )
  ) {
    return 'paraphrase';
  }
  if (/\b(?:faith|grace|salvation|prayer|worship|holy\s+spirit|anointing|covenant|kingdom|glory|mercy)\b/i.test(text)) {
    return 'discussion';
  }
  return 'general_speech';
}

export function runDeterministicContextualCorrection(
  rawText: string
): ContextualCorrectionResult {
  const originalText = (rawText || '').trim();
  let working = originalText;
  const reasons: string[] = [];

  for (const rule of THEOLOGICAL_REPLACEMENTS) {
    const next = working.replace(rule.pattern, rule.replacement);
    if (next !== working) {
      working = next;
      reasons.push(rule.reason);
    }
  }

  const changed = working !== originalText;
  const classification = classifyUtterance(working);
  const refMatch = working.match(REFERENCE_CUE_RE);

  return {
    originalText,
    correctedText: working,
    changed,
    confidence: changed ? 0.89 : 0.96,
    reason: reasons.length > 0 ? reasons.slice(0, 2).join('; ') : 'No correction needed',
    scriptureHint: refMatch ? refMatch[0] : undefined,
    classification,
    engineUsed: 'gloryflow-contextual-corrector',
  };
}

/**
 * Optional async contextual verification via local Ollama (Qwen2.5 / Llama 3.1 / Gemma 3).
 * Skips immediately when Ollama isn't running or system memory pressure is high so live
 * transcription is never blocked or starved.
 */
export async function runAsyncContextualCorrection(params: {
  text: string;
  contextTail?: string;
  allowOllama?: boolean;
}): Promise<ContextualCorrectionResult> {
  const base = runDeterministicContextualCorrection(params.text);
  if (!params.allowOllama) return base;

  const health = getResourceHealthSnapshot();
  if (health.backgroundThrottled) {
    return base;
  }

  const ollamaUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const model = (process.env.OLLAMA_MODEL || 'qwen2.5:7b').trim();

  try {
    const ping = await fetch(`${ollamaUrl}/api/tags`, {
      signal: AbortSignal.timeout(450),
    });
    if (!ping.ok) return base;
    const tags = (await ping.json()) as { models?: Array<{ name: string }> };
    const names = (tags.models || []).map((m) => m.name).filter(Boolean);
    if (names.length === 0) return base;
    const chosen = names.find((n) => n === model || n.startsWith(model.split(':')[0])) || names[0];

    const prompt = [
      'You are an offline sermon transcript proofreader for Nigerian/African English church preaching.',
      'Fix ONLY obvious speech-recognition errors in biblical names, homophones, and scripture terms.',
      'Do NOT paraphrase or invent words the preacher did not say.',
      'Respond with JSON only: {"correctedText":"...","reason":"...","confidence":0.0-1.0,"classification":"verbatim_quote|paraphrase|reference|discussion|general_speech","scriptureHint":""}',
      params.contextTail ? `Previous context: ${params.contextTail.slice(-300)}` : '',
      `Transcript segment: ${base.correctedText}`,
    ]
      .filter(Boolean)
      .join('\n');

    const resp = await fetch(`${ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4500),
      body: JSON.stringify({
        model: chosen,
        stream: false,
        format: 'json',
        options: { temperature: 0.0, num_predict: 160 },
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!resp.ok) return base;
    const data = (await resp.json()) as { message?: { content?: string } };
    const raw = data.message?.content || '{}';
    const match = raw.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(match ? match[0] : raw) as Partial<ContextualCorrectionResult>;
    const candidate = typeof parsed.correctedText === 'string' ? parsed.correctedText.trim() : '';

    // Safety guard: reject hallucinated expansions (>35% length jump)
    if (
      !candidate ||
      candidate.length > Math.max(base.correctedText.length * 1.35, base.correctedText.length + 25) ||
      candidate.length < base.correctedText.length * 0.65
    ) {
      return base;
    }

    const validClasses = new Set([
      'verbatim_quote',
      'paraphrase',
      'reference',
      'discussion',
      'general_speech',
    ]);
    return {
      originalText: base.originalText,
      correctedText: candidate,
      changed: candidate !== base.originalText,
      confidence:
        typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
          ? Math.max(0.5, Math.min(0.99, parsed.confidence))
          : 0.9,
      reason:
        typeof parsed.reason === 'string' && parsed.reason.trim()
          ? parsed.reason.trim().slice(0, 140)
          : base.reason,
      scriptureHint:
        typeof parsed.scriptureHint === 'string' && parsed.scriptureHint.trim()
          ? parsed.scriptureHint.trim().slice(0, 60)
          : base.scriptureHint,
      classification:
        parsed.classification && validClasses.has(parsed.classification)
          ? parsed.classification
          : base.classification,
      engineUsed: `ollama:${chosen}`,
    };
  } catch {
    return base;
  }
}
