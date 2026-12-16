import type { SermonState, ServiceStage, TranscriptEntry } from '../shared/types.ts';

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

function clampHexPalette(moodPrompt: string, stage?: ServiceStage): {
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

export function generateOfflineSanctuarySvg(moodPrompt: string, stage?: ServiceStage): string {
  const p = clampHexPalette(moodPrompt, stage);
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

    const resp = await fetch(`${sdUrl}/sdapi/v1/txt2img`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify({
        prompt: `atmospheric dark sanctuary church worship projection background, ${moodPrompt}, ${stage || 'worship'}, subtle warm volumetric light, dark center for high contrast text legibility, no text, no words, cinematic 4k`,
        negative_prompt: 'text, watermark, letters, bright white background, cartoon, people, faces',
        width: 960,
        height: 540,
        steps: 18,
        cfg_scale: 6.5,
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
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          inputs: `Atmospheric dark church worship presentation backdrop, ${moodPrompt}, stage mood: ${stage || 'Slow worship'}, deep shadows in center for white lyrics readability, zero text, cinematic lighting`,
        }),
      }
    );
    if (!resp.ok) return null;
    const contentType = resp.headers.get('content-type') || 'image/png';
    if (!contentType.startsWith('image/')) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    return `data:${contentType};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function tryLocalOllamaSummary(
  sermon: SermonState,
  transcripts: TranscriptEntry[]
): Promise<SermonRecapOutput | null> {
  const ollamaUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const preferredModel = process.env.OLLAMA_MODEL || 'llama3.2';
  try {
    const tagsResp = await fetch(`${ollamaUrl}/api/tags`, {
      signal: AbortSignal.timeout(800),
    });
    if (!tagsResp.ok) return null;
    const tagsData = (await tagsResp.json()) as { models?: Array<{ name: string }> };
    const availableModels = (tagsData.models || []).map((m) => m.name);
    if (availableModels.length === 0) return null;
    const model =
      availableModels.find((m) => m.startsWith(preferredModel)) || availableModels[0];

    const spokenLines = transcripts
      .filter((t) => t.channel === 'Pastor' || t.channel === 'Master sound mixer')
      .slice(-30)
      .map((t) => t.text)
      .join('\n');

    const prompt = `Summarize this church sermon in valid JSON with keys: centralMessage (string), closingMessage (string), majorPoints (array of 3-5 short strings), socialCaption (string).
Title: ${sermon.title}
Speaker: ${sermon.speaker}
Theme: ${sermon.centralTheme}
Quotes: ${sermon.quotes.map((q) => q.text).join(' | ')}
Transcripts:
${spokenLines}`;

    const chatResp = await fetch(`${ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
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
    const parsed = JSON.parse(raw) as Partial<SermonRecapOutput>;
    if (!parsed.centralMessage || !Array.isArray(parsed.majorPoints)) return null;
    return {
      centralMessage: parsed.centralMessage,
      closingMessage: parsed.closingMessage || sermon.centralTheme,
      majorPoints: parsed.majorPoints.slice(0, 5),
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
    .filter((t) => t.channel === 'Pastor' || t.channel === 'Master sound mixer')
    .slice(-30)
    .map((t) => t.text)
    .join('\n');

  try {
    const resp = await fetch('https://router.huggingface.co/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${hfToken}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(15000),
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
            content: `Title: ${sermon.title}\nSpeaker: ${sermon.speaker}\nTheme: ${sermon.centralTheme}\nQuotes: ${sermon.quotes.map((q) => q.text).join(' | ')}\nTranscript:\n${spokenLines}`,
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
