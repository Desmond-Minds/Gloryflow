import type { ContextualCorrectionResult } from '../shared/types.ts';

/**
 * Built-in deterministic Nigerian-English / sermon ASR homophone & biblical name corrector.
 * Runs in <2ms completely offline and NEVER alters rawText—returns suggested contextual correction
 * with confidence, reason, and speech classification.
 */
const THEOLOGICAL_REPLACEMENTS: Array<{ pattern: RegExp; replacement: string; reason: string }> = [
  { pattern: /\bsam(?:s)?\s+(\d)/gi, replacement: 'Psalms $1', reason: 'Homophone: "Sam/Sams" → "Psalms" before chapter number' },
  { pattern: /\bpalm(?:s)?\s+(\d)/gi, replacement: 'Psalms $1', reason: 'Homophone: "Palm/Palms" → "Psalms" before chapter number' },
  { pattern: /\b(?:choet(?:er|re|r)?|chptr|chater|chapta|chaptr|chepter|shapter|chaper)\s+(?=\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b)/gi, replacement: 'chapter ', reason: 'ASR typo correction: garbled "chapter" token' },
  { pattern: /\b(?:veses?|vesses?|vases?|vass(?:es)?|vrs|verces?|vurs(?:es)?)\s+(?=\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b)/gi, replacement: 'verse ', reason: 'ASR typo correction: garbled "verse" token' },
  { pattern: /\b(?:effecients?|efishians|efesians|efeshans|epheshians|ephisians|ephesans|affecient|ofesians)\b/gi, replacement: 'Ephesians', reason: 'ASR homophone: → "Ephesians"' },
  { pattern: /\befficients?\s+(?=(?:chapter\s+)?\d)/gi, replacement: 'Ephesians ', reason: 'ASR homophone: "efficient" → "Ephesians" before reference' },
  { pattern: /\b(?:core|cur)inthians\b/gi, replacement: 'Corinthians', reason: 'Biblical book spelling normalization' },
  { pattern: /\bcorintians?\b/gi, replacement: 'Corinthians', reason: 'Biblical book spelling normalization' },
  { pattern: /\btes+alonians\b/gi, replacement: 'Thessalonians', reason: 'Biblical book spelling normalization' },
  { pattern: /\b(?:phil?ip+ians|fil+ip+ians)\b/gi, replacement: 'Philippians', reason: 'Biblical book spelling normalization' },
  { pattern: /\b(?:col+os+ians|col+as+ians|col+oshans)\b/gi, replacement: 'Colossians', reason: 'Biblical book spelling normalization' },
  { pattern: /\bcollisions?\s+(?=(?:chapter\s+)?\d)/gi, replacement: 'Colossians ', reason: 'ASR homophone: "collisions" → "Colossians" before reference' },
  { pattern: /\b(?:ef|ep)esians\b/gi, replacement: 'Ephesians', reason: 'Biblical book spelling normalization' },
  { pattern: /\b(?:galat(?:i)?ans|galations|galashians|galashans)\b/gi, replacement: 'Galatians', reason: 'Biblical book spelling normalization' },
  { pattern: /\bromance\s+(?=(?:chapter\s+)?\d)/gi, replacement: 'Romans ', reason: 'ASR homophone: "romance" → "Romans" before reference' },
  { pattern: /\baxe\s+(?=(?:chapter\s+)?\d)/gi, replacement: 'Acts ', reason: 'ASR homophone: "axe" → "Acts" before reference' },
  { pattern: /\bhebruise\b/gi, replacement: 'Hebrews', reason: 'ASR homophone: "hebruise" → "Hebrews"' },
  { pattern: /\b(?:filemon|phylemon|filimon)\b/gi, replacement: 'Philemon', reason: 'ASR homophone: → "Philemon"' },
  { pattern: /\b(?:deut(?:e)?ronomy|duteronomy|deutronomy)\b/gi, replacement: 'Deuteronomy', reason: 'Biblical book spelling normalization' },
  { pattern: /\b(?:leviticus|leveticus|liviticus)\b/gi, replacement: 'Leviticus', reason: 'Biblical book spelling normalization' },
  { pattern: /\b(?:eclesi(?:a)?stes|ecclesiastics|eclesiastics)\b/gi, replacement: 'Ecclesiastes', reason: 'Biblical book spelling normalization' },
  { pattern: /\b(?:habak+uk|habakook|haveacook)\b/gi, replacement: 'Habakkuk', reason: 'Biblical book spelling normalization' },
  { pattern: /\b(?:zephan(?:i)?ah|zefaniah|zephanaya)\b/gi, replacement: 'Zephaniah', reason: 'Biblical book spelling normalization' },
  { pattern: /\b(?:zech(?:a)?riah|zekariah|zecharaya)\b/gi, replacement: 'Zechariah', reason: 'Biblical book spelling normalization' },
  { pattern: /\b(?:malakai|malaki|malachai)\b/gi, replacement: 'Malachi', reason: 'Biblical book spelling normalization' },
  { pattern: /\bnehe?m(?:a)?yah\b/gi, replacement: 'Nehemiah', reason: 'Biblical book spelling normalization' },
  { pattern: /\bjerem(?:a)?yah\b/gi, replacement: 'Jeremiah', reason: 'Biblical book spelling normalization' },
  { pattern: /\b(?:isa(?:a)?yah|isaya|izaya)\b/gi, replacement: 'Isaiah', reason: 'Biblical book spelling normalization' },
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
  /\b(?:genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|samuel|kings|chronicles|ezra|nehemiah|esther|job|psalms?|proverbs|ecclesiastes|isaiah|jeremiah|lamentations|ezekiel|daniel|hosea|joel|amos|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi|matthew|mark|luke|john|acts|romans|corinthians|galatians|ephesians|philippians|colossians|thessalonians|timothy|titus|philemon|hebrews|james|peter|jude|revelation)\s+(?:chapter\s+)?\d+(?:[:\s]+(?:verse\s+)?\d+)?\b/i;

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
 * Lightweight contextual transcript normalization for biblical names and scripture terms.
 * Built-in Ollama / external offline LLM execution has been removed in favor of
 * cloud AI providers and user-uploaded offline models.
 */
export async function runAsyncContextualCorrection(params: {
  text: string;
  contextTail?: string;
}): Promise<ContextualCorrectionResult> {
  return runDeterministicContextualCorrection(params.text);
}
