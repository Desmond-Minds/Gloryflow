import fs from 'fs';
import path from 'path';
import type {
  AutonomyMode,
  CustomCueEntry,
  CustomCueLibraryState,
  CustomCueNativeActionType,
  CustomCuePack,
  ListeningMode,
  ResolvedCustomCueAction,
  ServiceStage,
} from '../shared/types.ts';
import { bibleStore } from './data/bibleStore.ts';
import { DATA_DIR } from './data/persistence.ts';
import { ai, isGeminiConfigured } from './aiClient.ts';

const BUNDLED_CUSTOM_CUES_PATH = path.resolve(process.cwd(), 'data', 'custom-cues.json');
const CUSTOM_CUES_PATH = path.resolve(DATA_DIR, 'custom-cues.json');

const SERVICE_STAGE_LIST: ServiceStage[] = [
  'Pre-service preparation',
  'Welcome',
  'Opening prayer',
  'High-energy praise',
  'Slow worship',
  'Congregational hymns',
  'Choir ministration',
  'Scripture reading',
  'Testimonies',
  'Sermon introduction',
  'Main sermon',
  'Teaching session',
  'Altar call',
  'Intercessory prayer',
  'Offering',
  'Thanksgiving',
  'Communion',
  'Announcements',
  'Benediction',
  'Closing',
];

const TRANSLATION_NAME_SYNONYMS: Record<string, string[]> = {
  KJV: ['king james', 'king james version', 'authorized version', 'kjv', 'kay jay vee'],
  NKJV: ['new king james', 'new king james version', 'nkjv', 'en kay jay vee'],
  NIV: ['new international', 'new international version', 'niv', 'en eye vee'],
  NLT: ['new living', 'new living translation', 'nlt', 'en el tee'],
  AMP: ['amplified', 'amplified bible', 'amplified version', 'amp'],
  ESV: ['english standard', 'english standard version', 'esv'],
  NASB: ['new american standard', 'new american standard bible', 'nasb'],
  RSV: ['revised standard', 'revised standard version', 'rsv'],
  NRSV: ['new revised standard', 'nrsv'],
  GNT: ['good news', 'good news translation', 'good news bible', 'gnt', 'gnb'],
  BBE: ['basic english', 'bible in basic english', 'bbe'],
  BSB: ['berean', 'berean standard', 'berean standard bible', 'bsb'],
  ASV: ['american standard', 'american standard version', 'asv'],
  WEB: ['world english', 'world english bible', 'web'],
  MSG: ['the message', 'message bible', 'message translation', 'msg'],
  CSB: ['christian standard', 'christian standard bible', 'csb'],
  YLT: ['youngs literal', "young's literal", 'ylt'],
  DBY: ['darby', 'darby translation', 'dby'],
  MKJV: ['modern king james', 'mkjv'],
  AKJV: ['american king james', 'akjv'],
  UKJV: ['updated king james', 'ukjv'],
  FBV: ['free bible', 'free bible version', 'fbv'],
  T4T: ['translation 4 translators', 'translation for translators', 't4t'],
  RV: ['revised version', 'english revised', 'rv'],
  Yoruba: ['yoruba', 'bibeli mimo'],
  Hausa: ['hausa', 'littafi mai tsarki'],
  Igbo: ['igbo', 'baibul nso'],
  Swahili: ['swahili', 'biblia takatifu'],
  French: ['french', 'french darby'],
  FrenchLSG: ['louis segond', 'french lsg', 'lsg'],
  Spanish: ['spanish', 'reina valera'],
  Portuguese: ['portuguese', 'almeida'],
  German: ['german', 'schlachter'],
};

function normalizePhrase(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compact phonetic skeleton tolerant of West African / International / fast-speech ASR mishearings.
 */
function phoneticSkeleton(word: string): string {
  const clean = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!clean) return '';
  if (/^\d+$/.test(clean)) return clean;
  let out = clean
    .replace(/^kn/, 'n')
    .replace(/^wr/, 'r')
    .replace(/^ph/, 'f')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/tion/g, 'shn')
    .replace(/sion/g, 'shn')
    .replace(/sh/g, 'x')
    .replace(/ch/g, 'x')
    .replace(/th/g, 't')
    .replace(/qu/g, 'k')
    .replace(/[cq]/g, 'k')
    .replace(/v/g, 'f')
    .replace(/z/g, 's')
    .replace(/w/g, 'u')
    .replace(/y/g, 'i')
    .replace(/gh/g, '');
  // Keep first character + remove interior vowels and consecutive duplicates
  const first = out[0] || '';
  const rest = out.slice(1).replace(/[aeiouh]/g, '');
  const collapsed = (first + rest).replace(/(.)\1+/g, '$1');
  return collapsed;
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a) return b.length;
  if (!b) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function phrasePhoneticScore(spokenTokens: string[], patternTokens: string[]): number {
  if (patternTokens.length === 0 || spokenTokens.length < patternTokens.length) return 0;
  const pLen = patternTokens.length;
  const patSkels = patternTokens.map(phoneticSkeleton);

  let bestScore = 0;
  for (let start = 0; start <= spokenTokens.length - pLen; start++) {
    let sum = 0;
    let exactOrNear = 0;
    for (let i = 0; i < pLen; i++) {
      const sp = spokenTokens[start + i];
      const pt = patternTokens[i];
      if (sp === pt) {
        sum += 1.0;
        exactOrNear++;
      } else {
        const spSkel = phoneticSkeleton(sp);
        const ptSkel = patSkels[i];
        if (spSkel && ptSkel && spSkel === ptSkel && pt.length >= 2) {
          sum += 0.94;
          exactOrNear++;
        } else {
          const maxLen = Math.max(sp.length, pt.length);
          const dist = editDistance(sp, pt);
          const sim = maxLen > 0 ? 1 - dist / maxLen : 0;
          const skelMax = Math.max(spSkel.length, ptSkel.length);
          const skelDist = editDistance(spSkel, ptSkel);
          const skelSim = skelMax > 0 ? 1 - skelDist / skelMax : 0;
          const tokSim = Math.max(sim, skelSim * 0.95);
          if (tokSim >= 0.78 && maxLen >= 4) {
            sum += tokSim;
            exactOrNear++;
          } else if (tokSim >= 0.68 && maxLen >= 6) {
            sum += tokSim * 0.9;
          }
        }
      }
    }
    const avg = sum / pLen;
    if (pLen === 1) {
      // Single-word cues require high precision to avoid accidental false positives during normal preaching
      if (exactOrNear === 1 && avg >= 0.92 && patternTokens[0].length >= 3) {
        bestScore = Math.max(bestScore, avg);
      }
    } else if (exactOrNear >= Math.ceil(pLen * 0.75) && avg >= 0.84) {
      bestScore = Math.max(bestScore, avg);
    }
  }
  return bestScore;
}

function splitPhoneticsList(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw)
    ? raw.map((x) => String(x || '').trim())
    : String(raw)
        .split(/[,;/•\n]+/)
        .map((s) => s.trim());
  const seen = new Set<string>();
  const out: string[] = [];
  for (const rawItem of items) {
    const cleaned = rawItem.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
    const norm = normalizePhrase(cleaned);
    if (!norm || norm === 'none' || norm === 'n a' || norm === 'na' || norm === '-') continue;
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(cleaned);
  }
  return out;
}

function parseCsvRow(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

export interface ParsedRawCueRow {
  cue: string;
  phonetics: string[];
  rawAction: string;
  category: string;
}

export function detectCueFileFormat(
  content: string,
  fileName?: string
): 'txt' | 'csv' | 'json' {
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.txt')) return 'txt';
  const trimmed = content.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
  const firstNonEmpty = trimmed.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  if (firstNonEmpty.includes('|')) return 'txt';
  if (firstNonEmpty.includes(',')) return 'csv';
  return 'txt';
}

export function parseCueFileContent(
  rawContent: string,
  fileName?: string
): { format: 'txt' | 'csv' | 'json'; rows: ParsedRawCueRow[] } {
  const cleaned = (rawContent || '').replace(/^\uFEFF/, '');
  const format = detectCueFileFormat(cleaned, fileName);
  const rows: ParsedRawCueRow[] = [];

  if (format === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch (err) {
      throw new Error(
        `Invalid JSON cue file: ${err instanceof Error ? err.message : 'could not parse JSON'}`
      );
    }
    const list: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object'
      ? (Array.isArray((parsed as Record<string, unknown>).cues)
          ? ((parsed as Record<string, unknown>).cues as unknown[])
          : Array.isArray((parsed as Record<string, unknown>).items)
          ? ((parsed as Record<string, unknown>).items as unknown[])
          : Array.isArray((parsed as Record<string, unknown>).rules)
          ? ((parsed as Record<string, unknown>).rules as unknown[])
          : Object.entries(parsed as Record<string, unknown>).map(([k, v]) =>
              v && typeof v === 'object' ? { cue: k, ...(v as Record<string, unknown>) } : { cue: k, action: String(v ?? '') }
            ))
      : [];

    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const cue = String(
        obj.cue ?? obj.CUE ?? obj.phrase ?? obj.trigger ?? obj.name ?? obj.keyword ?? ''
      ).trim();
      const rawAction = String(
        obj.action ?? obj.ACTION ?? obj.command ?? obj.intent ?? obj.target ?? obj.behavior ?? ''
      ).trim();
      const phonRaw =
        obj.phonetics ??
        obj.PHONETICS ??
        obj['PHONETICS & MISHEARINGS'] ??
        obj.phonetics_and_mishearings ??
        obj.mishearings ??
        obj.variants ??
        obj.aliases ??
        obj.phrases ??
        '';
      const category = String(obj.category ?? obj.section ?? obj.group ?? 'General').trim() || 'General';
      if (!cue || !rawAction) continue;
      rows.push({
        cue,
        phonetics: splitPhoneticsList(phonRaw as string | string[]),
        rawAction,
        category,
      });
    }
    return { format, rows };
  }

  if (format === 'csv') {
    const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return { format, rows };

    const firstCells = parseCsvRow(lines[0]).map((c) => c.toLowerCase());
    const looksLikeHeader =
      firstCells.some((c) => /\b(cue|phrase|trigger|keyword)\b/.test(c)) &&
      firstCells.some((c) => /\b(action|command|intent|behavior)\b/.test(c));

    let cueIdx = 0;
    let phonIdx = 1;
    let actIdx = 2;
    let catIdx = -1;
    let startLine = 0;

    if (looksLikeHeader) {
      startLine = 1;
      const foundCue = firstCells.findIndex((c) => /\b(cue|phrase|trigger|keyword)\b/.test(c));
      const foundPhon = firstCells.findIndex((c) =>
        /(phonetic|mishear|variant|alias|pronunc|heard)/.test(c)
      );
      const foundAct = firstCells.findIndex((c) => /\b(action|command|intent|behavior|target)\b/.test(c));
      const foundCat = firstCells.findIndex((c) => /\b(category|group|section|type)\b/.test(c));
      if (foundCue >= 0) cueIdx = foundCue;
      if (foundPhon >= 0) phonIdx = foundPhon;
      if (foundAct >= 0) actIdx = foundAct;
      if (foundCat >= 0) catIdx = foundCat;
    }

    for (let i = startLine; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) continue;
      const cells = parseCsvRow(line);
      if (cells.length < 2) continue;
      const cue = (cells[cueIdx] || '').trim();
      const phonStr = cells.length >= 3 && phonIdx >= 0 ? cells[phonIdx] || '' : '';
      const rawAction =
        cells.length === 2 ? (cells[1] || '').trim() : (cells[actIdx] || cells[cells.length - 1] || '').trim();
      const category = (catIdx >= 0 ? cells[catIdx] : '')?.trim() || 'General';
      if (!cue || !rawAction) continue;
      rows.push({
        cue,
        phonetics: splitPhoneticsList(phonStr),
        rawAction,
        category,
      });
    }
    return { format, rows };
  }

  // .txt format: primarily "CUE | PHONETICS & MISHEARINGS | ACTION" (also supports markdown tables, TSV, and "=>")
  let currentCategory = 'General';
  for (const rawLine of cleaned.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Section heading e.g. "## Bible Translations" or "[Church Cues]" or "=== Translations ==="
    const headingMatch =
      trimmed.match(/^#{1,4}\s+(.+)$/) ||
      trimmed.match(/^\[([A-Za-z0-9 &/_-]{2,50})\]$/) ||
      trimmed.match(/^={2,}\s*(.+?)\s*={2,}$/);
    if (headingMatch && !trimmed.includes('|')) {
      currentCategory = headingMatch[1].replace(/#+\s*$/, '').trim() || 'General';
      continue;
    }

    if (trimmed.startsWith('#') || trimmed.startsWith('//')) continue;
    // Skip markdown table divider rows like | --- | --- | --- |
    if (/^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(trimmed)) continue;

    let parts: string[] = [];
    if (trimmed.includes('|')) {
      // Strip optional leading/trailing markdown pipes
      const stripped = trimmed.replace(/^\|/, '').replace(/\|$/, '');
      parts = stripped.split('|').map((p) => p.trim());
    } else if (trimmed.includes('\t')) {
      parts = trimmed.split('\t').map((p) => p.trim());
    } else if (trimmed.includes('=>')) {
      parts = trimmed.split('=>').map((p) => p.trim());
    } else if (trimmed.includes('->')) {
      parts = trimmed.split('->').map((p) => p.trim());
    } else {
      continue;
    }

    if (parts.length < 2) continue;

    // Skip header row like "CUE | PHONETICS & MISHEARINGS | ACTION"
    const p0 = parts[0].toLowerCase();
    const pLast = parts[parts.length - 1].toLowerCase();
    if (
      /^(cue|phrase|trigger|spoken\s+cue)$/.test(p0) &&
      /(action|command|intent|behavior)/.test(pLast)
    ) {
      continue;
    }

    const cue = parts[0];
    const phonStr = parts.length >= 3 ? parts[1] : '';
    const rawAction = parts.length >= 3 ? parts.slice(2).join(' | ') : parts[1];
    if (!cue || !rawAction) continue;

    rows.push({
      cue,
      phonetics: splitPhoneticsList(phonStr),
      rawAction,
      category: currentCategory,
    });
  }

  return { format, rows };
}

/**
 * Resolves any Bible translation code, full name, synonym, or phonetic approximation
 * against the currently installed offline Bible library.
 */
export function resolveTranslationTargetFromText(
  text: string,
  installedCodes: string[]
): { code: string; confidence: number } | null {
  const norm = normalizePhrase(text);
  if (!norm) return null;

  const catalog = bibleStore.getTranslationCatalog();
  const installedSet = new Set(installedCodes.map((c) => c.toLowerCase()));
  const installedByLower = new Map(installedCodes.map((c) => [c.toLowerCase(), c]));
  const tokens = norm.split(' ').filter(Boolean);

  // 1. Direct exact token match to an installed offline translation code
  for (const tok of tokens) {
    const exact = installedByLower.get(tok);
    if (exact && (tok.length >= 2)) {
      return { code: exact, confidence: 0.99 };
    }
  }

  // 2. Match against known full names & synonyms — always prefer the LONGEST (most specific) match
  // so "New King James" resolves to NKJV rather than being shadowed by "King James" (KJV).
  let bestSynMatch: { code: string; len: number; confidence: number } | null = null;
  for (const [code, synonyms] of Object.entries(TRANSLATION_NAME_SYNONYMS)) {
    const installedExact = installedByLower.get(code.toLowerCase());
    if (!installedExact) continue;
    for (const syn of synonyms) {
      const synNorm = normalizePhrase(syn);
      if (!synNorm) continue;
      if (norm === synNorm || new RegExp(`\\b${synNorm.replace(/\s+/g, '\\s+')}\\b`, 'i').test(norm)) {
        if (!bestSynMatch || synNorm.length > bestSynMatch.len) {
          bestSynMatch = { code: installedExact, len: synNorm.length, confidence: 0.96 };
        }
      }
    }
  }
  if (bestSynMatch) {
    return { code: bestSynMatch.code, confidence: bestSynMatch.confidence };
  }

  // 3. Match against catalog display names (prefer longest matching display name)
  let bestCatalogMatch: { code: string; len: number; confidence: number } | null = null;
  for (const item of catalog) {
    if (!installedSet.has(item.code.toLowerCase())) continue;
    const cleanName = normalizePhrase(
      item.name.replace(/\([^)]*\)/g, ' ')
    );
    if (cleanName.length >= 4 && (norm.includes(cleanName) || (cleanName.includes(norm) && norm.length >= 5))) {
      if (!bestCatalogMatch || cleanName.length > bestCatalogMatch.len) {
        bestCatalogMatch = { code: item.code, len: cleanName.length, confidence: 0.94 };
      }
    }
  }
  if (bestCatalogMatch) {
    return { code: bestCatalogMatch.code, confidence: bestCatalogMatch.confidence };
  }

  // 4. Careful phonetic match on translation synonyms (e.g. "amplifi", "new king jame")
  let best: { code: string; confidence: number } | null = null;
  for (const [code, synonyms] of Object.entries(TRANSLATION_NAME_SYNONYMS)) {
    const installedExact = installedByLower.get(code.toLowerCase());
    if (!installedExact) continue;
    for (const syn of synonyms) {
      const synTokens = normalizePhrase(syn).split(' ').filter(Boolean);
      if (synTokens.length === 0) continue;
      if (synTokens.length === 1 && synTokens[0].length < 4) continue;
      const score = phrasePhoneticScore(tokens, synTokens);
      if (score >= 0.86 && (!best || score > best.confidence)) {
        best = { code: installedExact, confidence: Number((score * 0.95).toFixed(2)) };
      }
    }
  }
  return best;
}

/**
 * Resolves Bible book actions such as BOOK_JOSHUA, BOOK_1_CORINTHIANS, OPEN_BOOK(Psalms),
 * SELECT_BOOK_SONG_OF_SOLOMON, BIBLE_BOOK: Habakkuk, or bare book names like "Joshua".
 */
export function resolveBibleBookFromAction(action: string, rawCue?: string): string | null {
  const clean = (action || '').trim();
  if (!clean) return null;

  const hasExplicitBookPrefix =
    /^(?:(?:select|open|go_?to|goto|load|nav|jump|set|switch|bible|scripture|read|show)[_\s:-]*)?books?[_\s:(=-]+/i.test(
      clean
    );

  // Strip wrapper prefixes & punctuation: BOOK_JOSHUA -> "joshua", OPEN_BOOK(1_Corinthians) -> "1 corinthians"
  let candidate = clean
    .replace(
      /^(?:(?:select|open|go_?to|goto|load|nav|jump|set|switch|bible|scripture|read|show)[_\s:-]*)?books?[_\s:(=-]+/i,
      ''
    )
    .replace(/^[\s:(=["']+|[)\]"'\s]+$/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/^([1-3])([a-z])/i, '$1 $2')
    .replace(/^iii\s+/i, '3 ')
    .replace(/^ii\s+/i, '2 ')
    .replace(/^i\s+/i, '1 ')
    .replace(/\s+/g, ' ')
    .trim();

  if (candidate) {
    // Only allow bare-word book lookup (without BOOK_ prefix) when there are no extra control words
    const direct = bibleStore.normalizeBook(candidate);
    if (direct) {
      if (hasExplicitBookPrefix || candidate.split(' ').length <= 4) {
        // Avoid mis-parsing "switch_translation" or "stage_blackout" as a book
        if (
          hasExplicitBookPrefix ||
          !/\b(translat|version|stage|screen|blackout|clear|next|prev|hymn|song|slide|mode|offering|altar|pray|chapter|verse)\b/i.test(
            candidate
          )
        ) {
          return direct;
        }
      }
    }
  }

  // If action explicitly says BOOK / SELECT_BOOK / BIBLE_BOOK with a generic placeholder, check the cue name
  if (hasExplicitBookPrefix && rawCue) {
    const fromCue = bibleStore.normalizeBook(
      rawCue
        .replace(/[_-]+/g, ' ')
        .replace(/^([1-3])([a-z])/i, '$1 $2')
        .trim()
    );
    if (fromCue) return fromCue;
  }

  return null;
}

const NUMBER_WORD_MAP: Record<string, string> = {
  zero: '0',
  one: '1',
  first: '1',
  two: '2',
  second: '2',
  three: '3',
  third: '3',
  four: '4',
  fourth: '4',
  five: '5',
  fifth: '5',
  six: '6',
  sixth: '6',
  seven: '7',
  seventh: '7',
  eight: '8',
  eighth: '8',
  nine: '9',
  ninth: '9',
  ten: '10',
  tenth: '10',
};

/**
 * Semantic local action mapper: interprets free-form ACTION strings (regardless of syntax or naming)
 * and maps them directly to the app's native internal commands, state handlers, Bible books, or translation selector.
 */
export function interpretCueActionLocally(
  rawAction: string,
  rawCue: string,
  installedCodes: string[]
): ResolvedCustomCueAction {
  const action = (rawAction || '').trim();
  const lower = action.toLowerCase();
  const spaced = lower.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const norm = normalizePhrase(action);

  // 1. Explicit Bible Scripture Projection (e.g. "PROJECT_SCRIPTURE(John 3:16 NIV)", "open Psalm 23:1", "read Romans 8:28")
  const parsedRef = bibleStore.parseSpokenReference(action.replace(/[_]+/g, ' '));
  if (parsedRef) {
    const transHit =
      (parsedRef.translation ? resolveTranslationTargetFromText(parsedRef.translation, installedCodes) : null) ||
      resolveTranslationTargetFromText(action, installedCodes);
    return {
      type: 'project_scripture',
      label: `Project ${parsedRef.book} ${parsedRef.chapter}:${parsedRef.verse}${transHit ? ` (${transHit.code})` : ''}`,
      book: parsedRef.book,
      chapter: parsedRef.chapter,
      verse: parsedRef.verse,
      translationCode: transHit?.code,
      confidence: 0.97,
      mappedBy: 'semantic-local',
      reasoning: `Parsed scripture reference ${parsedRef.book} ${parsedRef.chapter}:${parsedRef.verse}`,
    };
  }

  // 1B. Bible Book Selection & Phonetic Alias (e.g. "BOOK_JOSHUA", "BOOK_1_CORINTHIANS", "OPEN_BOOK(Psalms)", "SELECT_BOOK_HABAKKUK")
  const resolvedBook = resolveBibleBookFromAction(action, rawCue);
  if (resolvedBook) {
    return {
      type: 'select_bible_book',
      label: `Select Book → ${resolvedBook}`,
      book: resolvedBook,
      rewriteTo: resolvedBook,
      confidence: 0.98,
      mappedBy: 'semantic-local',
      reasoning: `Mapped action "${action}" to canonical Bible book ${resolvedBook} (enables instant book selection & live phonetic normalization)`,
    };
  }

  // 2. Parallel / Dual Bible translation actions
  if (/(dual|parallel|split|two\s+translat|both\s+translat|side\s+by\s+side)/i.test(spaced)) {
    const turnOff = /\b(off|disable|hide|close|single|stop)\b/i.test(spaced);
    const turnOn = /\b(on|enable|show|open|start|activate)\b/i.test(spaced);
    const type: CustomCueNativeActionType = turnOff
      ? 'stage_dual_bible_off'
      : turnOn
      ? 'stage_dual_bible_on'
      : 'stage_toggle_dual_bible';
    return {
      type,
      label:
        type === 'stage_dual_bible_on'
          ? 'Parallel Translations: On'
          : type === 'stage_dual_bible_off'
          ? 'Parallel Translations: Off'
          : 'Toggle Parallel Translations',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped dual/parallel Bible action to stage dual-translation handler',
    };
  }

  // 3. Bible Translation / Version Switch (handles any syntax: "SWITCH_TRANSLATION: NKJV", "VERSION_AMP", "TRANS_NIV", "set_bible(Amplified)", "NIV")
  const looksLikeTranslationIntent =
    /(translat|trans\b|ver\b|version|bible|edition|switch|select|load|use|set|change|project|display|read|show|activate)/i.test(
      spaced
    ) ||
    /^[a-z0-9_-]{2,14}$/i.test(action);
  if (looksLikeTranslationIntent) {
    const transHit =
      resolveTranslationTargetFromText(action, installedCodes) ||
      (/(translat|version|bible)/i.test(spaced)
        ? resolveTranslationTargetFromText(rawCue, installedCodes)
        : null);
    if (transHit) {
      return {
        type: 'switch_translation',
        label: `Switch Translation → ${transHit.code}`,
        translationCode: transHit.code,
        confidence: transHit.confidence,
        mappedBy: 'semantic-local',
        reasoning: `Mapped action "${action}" to installed offline translation ${transHit.code}`,
      };
    }
  }

  // 4. Jump to specific chapter or verse number (e.g. "CHAPTER_5", "GO_TO_CHAPTER(3)", "JUMP_VERSE(5)", "VERSE_12")
  const jumpChapterMatch = spaced.match(/^(?:(?:jump|go\s*to|goto|select|set|open)\s+)?chapters?\s*[:(=]?\s*(\d{1,3})\b/i);
  if (jumpChapterMatch && !/(next|prev|back|verse)/i.test(spaced)) {
    const cNum = Number(jumpChapterMatch[1]);
    if (cNum >= 1 && cNum <= 150) {
      return {
        type: 'scripture_jump_chapter',
        label: `Jump to Chapter ${cNum}`,
        chapter: cNum,
        confidence: 0.95,
        mappedBy: 'semantic-local',
        reasoning: `Mapped chapter jump to chapter ${cNum} in active book`,
      };
    }
  }

  const jumpMatch = spaced.match(/(?:jump|go\s*to|goto|select|set|verse|v\.)\s*[:(=]?\s*(\d{1,3})\b/i);
  if (jumpMatch && !/(next|prev|back|chapter|stanza|hymn)/i.test(spaced)) {
    const vNum = Number(jumpMatch[1]);
    if (vNum >= 1 && vNum <= 176) {
      return {
        type: 'scripture_jump_verse',
        label: `Jump to Verse ${vNum}`,
        verse: vNum,
        confidence: 0.94,
        mappedBy: 'semantic-local',
        reasoning: `Mapped verse jump to verse ${vNum} in anchored chapter`,
      };
    }
  }

  // 4B. Structural Scripture Keywords & Spoken Number/Ordinal Aliases
  // e.g. "CHAPTER_KEYWORD", "SELECT_CHAPTER", "CHAPTER", "VERSE_KEYWORD", "SELECT_VERSE", "NUM_1", "ORDINAL_FIRST"
  if (
    /^(?:(?:keyword|cue|select|set|trigger|token|word|parse)\s+)?chapters?(?:\s+(?:keyword|cue|select|trigger|marker|word|alias))?$/i.test(
      spaced
    )
  ) {
    return {
      type: 'scripture_keyword_alias',
      label: 'Scripture Keyword → "chapter"',
      rewriteTo: 'chapter',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Normalizes chapter phonetic mishearings into "chapter" for instant Bible parsing',
    };
  }
  if (
    /^(?:(?:keyword|cue|select|set|trigger|token|word|parse)\s+)?verses?(?:\s+(?:keyword|cue|select|trigger|marker|word|alias))?$/i.test(
      spaced
    )
  ) {
    return {
      type: 'scripture_keyword_alias',
      label: 'Scripture Keyword → "verse"',
      rewriteTo: 'verse',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Normalizes verse phonetic mishearings into "verse" for instant Bible parsing',
    };
  }
  const numAliasMatch = spaced.match(/^(?:num|number|digit|ordinal)\s+(\d{1,3}|zero|one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth|ten|tenth)$/i);
  if (numAliasMatch) {
    const rawNum = numAliasMatch[1].toLowerCase();
    const mappedDigit = NUMBER_WORD_MAP[rawNum] || rawNum;
    return {
      type: 'scripture_keyword_alias',
      label: `Number Alias → "${mappedDigit}"`,
      rewriteTo: mappedDigit,
      confidence: 0.94,
      mappedBy: 'semantic-local',
      reasoning: `Normalizes spoken number/ordinal mishearings to "${mappedDigit}"`,
    };
  }

  // 5. Scripture Chapter & Verse Navigation
  if (/(next|forward|advance|\+1|step\s*next|increment).*(chapter|chap\b)|(chapter).*(next|forward|\+1)/i.test(spaced)) {
    return {
      type: 'scripture_next_chapter',
      label: 'Next Chapter',
      confidence: 0.96,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native scripture_next_chapter',
    };
  }
  if (/(prev|previous|back|prior|-1|step\s*back).*(chapter|chap\b)|(chapter).*(prev|back|-1)/i.test(spaced)) {
    return {
      type: 'scripture_prev_chapter',
      label: 'Previous Chapter',
      confidence: 0.96,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native scripture_prev_chapter',
    };
  }
  if (/(prev|previous|prior|last|earlier)\s+(?:passage|reference|reading|scripture\s*ref)/i.test(spaced)) {
    return {
      type: 'scripture_prev_passage',
      label: 'Previous Scripture Passage',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native scripture_prev_passage',
    };
  }
  if (/(restore|return|recall|last|previous).*(scripture|passage|anchor|text)/i.test(spaced)) {
    return {
      type: 'scripture_restore_last',
      label: 'Restore Last Scripture',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native scripture_restore_last',
    };
  }
  if (
    /^(?:open|trigger|start|enter|read|activate|mode)?\s*(?:the\s+)?(?:bible|scripture)(?:\s+(?:reading|mode|trigger|lookup|open|search))?$/i.test(
      spaced
    )
  ) {
    return {
      type: 'scripture_open_bible_mode',
      label: 'Scripture Reading Mode',
      serviceStage: 'Scripture reading',
      listeningMode: 'sermon',
      confidence: 0.93,
      mappedBy: 'semantic-local',
      reasoning: 'Activates Scripture reading stage & Bible focus mode',
    };
  }

  // 6. Worship / Hymn Navigation
  if (/(first|start|beginning|stanza\s*1).*(stanza|hymn|song|lyric)|(hymn|song).*(first|beginning)/i.test(spaced)) {
    return {
      type: 'hymn_first_section',
      label: 'First Hymn / Song Section',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native hymn_first_section handler',
    };
  }
  if (/(last|final|ending).*(stanza|hymn|song|lyric)|(hymn|song).*(last|final)/i.test(spaced)) {
    return {
      type: 'hymn_last_section',
      label: 'Last Hymn / Song Section',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native hymn_last_section handler',
    };
  }
  if (/\bbridge\b/i.test(spaced) && /(go|jump|show|hymn|song|lyric|repeat|return|section)/i.test(spaced)) {
    return {
      type: 'hymn_bridge',
      label: 'Jump to Bridge',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native hymn_bridge handler',
    };
  }
  if (/(chorus|refrain)/i.test(spaced) && /(go|jump|show|hymn|song|lyric|repeat|return|section)/i.test(spaced)) {
    return {
      type: 'hymn_chorus',
      label: 'Jump to Chorus / Refrain',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native hymn_chorus handler',
    };
  }
  if (/(next|advance|forward).*(stanza|lyric|song|hymn|chorus)|(hymn|song|lyric).*(next|advance)/i.test(spaced)) {
    return {
      type: 'hymn_next_section',
      label: 'Next Hymn / Song Section',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native hymn_next_section handler',
    };
  }
  if (/(prev|previous|back).*(stanza|lyric|song|hymn|chorus)|(hymn|song|lyric).*(prev|back)/i.test(spaced)) {
    return {
      type: 'hymn_prev_section',
      label: 'Previous Hymn / Song Section',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native hymn_prev_section handler',
    };
  }
  const hymnOpenMatch = action.match(/(?:open|project|play|show|load)[\s_:-]*(?:hymn|song)[\s:(=_-]+(.+?)\)?$/i);
  if (hymnOpenMatch && hymnOpenMatch[1].trim().length >= 2) {
    const hq = hymnOpenMatch[1].replace(/^["']|["']$/g, '').trim();
    return {
      type: 'hymn_open',
      label: `Open Hymn / Song: ${hq}`,
      hymnQuery: hq,
      confidence: 0.92,
      mappedBy: 'semantic-local',
      reasoning: `Mapped to native song/hymnal lookup for "${hq}"`,
    };
  }

  // Stage Slide / Take Live controls
  if (/(take\s*live|go\s*live|project\s*preview|push\s*live|send\s*live|send\s*to\s*stage)/i.test(spaced)) {
    return {
      type: 'stage_take_live',
      label: 'Stage: Take Preview Live',
      confidence: 0.96,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native Take Preview Live handler',
    };
  }
  if (/(next\s*slide|advance\s*slide|slide\s*next)/i.test(spaced)) {
    return {
      type: 'stage_next_slide',
      label: 'Next Slide / Verse',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native stage_next_slide handler',
    };
  }
  if (/(prev\s*slide|previous\s*slide|slide\s*prev|back\s*slide)/i.test(spaced)) {
    return {
      type: 'stage_prev_slide',
      label: 'Previous Slide / Verse',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native stage_prev_slide handler',
    };
  }

  // General Next / Previous Verse (very common syntax: NEXT_VERSE, next, advance, step_forward, verse +1)
  if (/(next|forward|advance|continue|\+1|step\s*up|move\s*on|keep\s*reading|verse\s*next|next\s*v\b)/i.test(spaced)) {
    return {
      type: 'scripture_next_verse',
      label: 'Next Verse',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native scripture_next_verse',
    };
  }
  if (/(prev|previous|back|rewind|prior|-1|step\s*back|go\s*back|verse\s*prev|prev\s*v\b)/i.test(spaced)) {
    return {
      type: 'scripture_prev_verse',
      label: 'Previous Verse',
      confidence: 0.95,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native scripture_prev_verse',
    };
  }

  // 7. Stage / Projection Controls (normalize snake_case/kebab-case first)
  if (
    /(blackout|black\s*out|blank\s*(?:screen|stage|display|output|projection|now)?|dark\s*(?:screen|stage)|(?:screen|stage|display|projection)\s*off|kill\s*(?:screen|stage|display)|turn\s*off\s*(?:screen|stage|projection))/i.test(
      spaced
    ) &&
    !/unblank/i.test(spaced)
  ) {
    return {
      type: 'stage_blackout',
      label: 'Stage: Blackout Screen',
      confidence: 0.97,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native stage_blackout',
    };
  }
  if (
    /(clear\s*(?:text|slide|words|lyrics|scripture|stage|screen)|hide\s*(?:text|words|lyrics)|background\s*only)/i.test(
      spaced
    )
  ) {
    return {
      type: 'stage_clear_text',
      label: 'Stage: Clear Text Only',
      confidence: 0.96,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native stage_clear_text',
    };
  }
  if (
    /(unblank|restore\s*(?:screen|stage|display|projection)|show\s*(?:screen|stage)|resume\s*(?:screen|stage|display)|(?:screen|stage)\s*on|bring\s*back\s*(?:screen|stage)|unhide)/i.test(
      spaced
    )
  ) {
    return {
      type: 'stage_restore',
      label: 'Stage: Restore Screen',
      confidence: 0.96,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to native stage_restore',
    };
  }
  if (/(lower\s*third|subtitle\s*bar|caption\s*bar|overlay\s*mode|full\s*screen)/i.test(spaced)) {
    if (/(full\s*screen|off|disable|exit)/i.test(lower)) {
      return {
        type: 'stage_lower_third_off',
        label: 'Stage: Full-Screen Mode',
        confidence: 0.95,
        mappedBy: 'semantic-local',
        reasoning: 'Mapped to stage lowerThirdMode = false',
      };
    }
    if (/(on|enable|activate|show)/i.test(lower)) {
      return {
        type: 'stage_lower_third_on',
        label: 'Stage: Lower-Third Mode',
        confidence: 0.95,
        mappedBy: 'semantic-local',
        reasoning: 'Mapped to stage lowerThirdMode = true',
      };
    }
    return {
      type: 'stage_toggle_lower_third',
      label: 'Stage: Toggle Lower-Third',
      confidence: 0.94,
      mappedBy: 'semantic-local',
      reasoning: 'Mapped to stage lowerThirdMode toggle',
    };
  }

  // 8. Autonomy Mode switching
  if (/(autonomy|auto\s*live|automatic\s*mode|assisted\s*mode|manual\s*mode)/i.test(lower)) {
    const mode: AutonomyMode = /manual/i.test(lower)
      ? 'manual'
      : /assist|suggest/i.test(lower)
      ? 'assisted'
      : 'autonomous';
    return {
      type: 'set_autonomy_mode',
      label: `Director Mode → ${mode}`,
      autonomyMode: mode,
      confidence: 0.94,
      mappedBy: 'semantic-local',
      reasoning: `Mapped to native autonomyMode = ${mode}`,
    };
  }

  // 9. Listening Mode switching (sermon / prayer / song / hymn / announcements / auto)
  const listeningMatch = lower.match(
    /(?:mode|listen|switch\s*to|set\s*mode)[\s:(=_-]*(sermon|prayer|song|worship|hymn|announcements?|auto)/i
  );
  if (listeningMatch) {
    const rawM = listeningMatch[1].toLowerCase();
    const mappedMode: ListeningMode = rawM.startsWith('announc')
      ? 'announcements'
      : rawM === 'worship'
      ? 'song'
      : (rawM as ListeningMode);
    return {
      type: 'set_listening_mode',
      label: `Listening Mode → ${mappedMode}`,
      listeningMode: mappedMode,
      confidence: 0.93,
      mappedBy: 'semantic-local',
      reasoning: `Mapped to native activeListeningMode = ${mappedMode}`,
    };
  }

  // 10. Church Service Stage transition (Offering, Altar call, Benediction, Communion, Worship, Praise, Announcements, Prayer, etc.)
  for (const stage of SERVICE_STAGE_LIST) {
    const stageNorm = normalizePhrase(stage);
    if (norm === stageNorm || norm.includes(stageNorm)) {
      return {
        type: 'set_service_stage',
        label: `Service Stage → ${stage}`,
        serviceStage: stage,
        confidence: 0.91,
        mappedBy: 'semantic-local',
        reasoning: `Mapped to native service stage "${stage}"`,
      };
    }
  }
  if (/(offering|tithe|giving|seed)/i.test(lower)) {
    return {
      type: 'set_service_stage',
      label: 'Service Stage → Offering',
      serviceStage: 'Offering',
      confidence: 0.88,
      mappedBy: 'semantic-local',
      reasoning: 'Inferred Offering service stage from action semantics',
    };
  }
  if (/(altar|salvation|come\s*forward|rededicate)/i.test(lower)) {
    return {
      type: 'set_service_stage',
      label: 'Service Stage → Altar call',
      serviceStage: 'Altar call',
      confidence: 0.88,
      mappedBy: 'semantic-local',
      reasoning: 'Inferred Altar call service stage from action semantics',
    };
  }
  if (/(benediction|grace|dismiss|closing)/i.test(lower)) {
    return {
      type: 'set_service_stage',
      label: 'Service Stage → Benediction',
      serviceStage: 'Benediction',
      confidence: 0.88,
      mappedBy: 'semantic-local',
      reasoning: 'Inferred Benediction service stage from action semantics',
    };
  }
  if (/(communion|lord'?s\s*supper|eucharist)/i.test(lower)) {
    return {
      type: 'set_service_stage',
      label: 'Service Stage → Communion',
      serviceStage: 'Communion',
      confidence: 0.88,
      mappedBy: 'semantic-local',
      reasoning: 'Inferred Communion service stage from action semantics',
    };
  }
  if (/(pray|prayer|intercession)/i.test(lower)) {
    return {
      type: 'set_listening_mode',
      label: 'Listening Mode → prayer',
      listeningMode: 'prayer',
      confidence: 0.86,
      mappedBy: 'semantic-local',
      reasoning: 'Inferred prayer listening mode from action semantics',
    };
  }

  // 10B. Sermon Key Point / Quote / Takeaway Capture
  if (/(sermon\s*point|key\s*point|capture\s*(?:point|quote)|record\s*(?:point|quote|takeaway)|takeaway|punchline|prayer\s*point)/i.test(spaced)) {
    return {
      type: 'sermon_capture_point',
      label: 'Capture Sermon Key Point',
      confidence: 0.92,
      mappedBy: 'semantic-local',
      reasoning: 'Triggers immediate sermon key-point / quote capture',
    };
  }

  // 10C. Explicit Phonetic Term / Vocabulary Correction (TERM_*, WORD_*, CORRECTION_*, ALIAS_*, FIX_*, SPELL_*)
  const rewritePrefixMatch = action.match(/^(?:term|word|vocab|correction|correct|alias|fix|spell|rewrite|normalize)[_\s:(=-]+(.+?)\)?$/i);
  if (rewritePrefixMatch && rewritePrefixMatch[1].trim().length >= 2) {
    const targetTerm = rewritePrefixMatch[1].replace(/[_]+/g, ' ').replace(/^["']|["']$/g, '').trim();
    return {
      type: 'phonetic_rewrite',
      label: `Normalize Term → "${targetTerm}"`,
      rewriteTo: targetTerm,
      confidence: 0.92,
      mappedBy: 'semantic-local',
      reasoning: `Normalizes misheard phonetics into "${targetTerm}" in live transcripts`,
    };
  }

  // 11. Custom Church Callout / Banner fallback (low confidence so Layer 2 AI can refine if online!)
  const bannerLabel = action.replace(/^(?:show|display|project|banner|slide|callout)[\s:_-]*/i, '').trim() || rawCue;
  return {
    type: 'display_banner',
    label: `Display Callout: ${bannerLabel.slice(0, 42)}`,
    bannerTitle: rawCue,
    bannerBody: bannerLabel,
    confidence: 0.62,
    mappedBy: 'semantic-local',
    reasoning: 'Custom church callout slide (eligible for AI semantic refinement)',
  };
}

/**
 * Layer 2 Semantic AI Resolver: Uses the dedicated Gemini AI to semantically interpret any
 * uploaded cues whose ACTION column uses custom naming/syntax that wasn't already high-confidence locally.
 */
async function refineAmbiguousActionsWithAi(
  entries: CustomCueEntry[],
  installedCodes: string[]
): Promise<void> {
  if (!isGeminiConfigured()) return;
  const ambiguous = entries.filter((e) => e.resolvedAction.confidence < 0.85).slice(0, 35);
  if (ambiguous.length === 0) return;

  try {
    const promptPayload = ambiguous.map((e) => ({
      id: e.id,
      cue: e.cue,
      phonetics: e.phonetics,
      rawAction: e.rawAction,
      category: e.category,
    }));

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      system_instruction: `You are the semantic action mapper for GLORYFLOW AI, a live church projection and Bible-detection system.
Given uploaded custom cue entries with arbitrary ACTION wording or syntax, semantically map each one to the closest built-in native action.

Available native action types:
- switch_translation (set translationCode to one of the installed offline Bible codes: ${installedCodes.join(', ')})
- select_bible_book (for Bible book cues like BOOK_JOSHUA, BOOK_1_CORINTHIANS, etc.; set book to the canonical Bible book name e.g. "Joshua")
- project_scripture (set book, chapter, verse, optional translationCode)
- scripture_next_verse
- scripture_prev_verse
- scripture_next_chapter
- scripture_prev_chapter
- scripture_jump_chapter (set chapter)
- scripture_jump_verse (set verse)
- scripture_restore_last
- scripture_prev_passage
- scripture_open_bible_mode
- scripture_keyword_alias (set rewriteTo to "chapter", "verse", or digit string when mapping spoken structural keywords)
- stage_blackout
- stage_clear_text
- stage_restore
- stage_take_live
- stage_next_slide
- stage_prev_slide
- stage_lower_third_on
- stage_lower_third_off
- stage_toggle_lower_third
- stage_dual_bible_on
- stage_dual_bible_off
- stage_toggle_dual_bible
- hymn_next_section
- hymn_prev_section
- hymn_first_section
- hymn_last_section
- hymn_chorus
- hymn_bridge
- hymn_open (set hymnQuery)
- set_listening_mode (set listeningMode: auto | sermon | prayer | song | hymn | announcements)
- set_service_stage (set serviceStage to one of: ${SERVICE_STAGE_LIST.join(', ')})
- set_autonomy_mode (set autonomyMode: autonomous | assisted | manual)
- sermon_capture_point
- phonetic_rewrite (set rewriteTo to the corrected word/phrase when mapping church/theological ASR spelling fixes)
- display_banner (ONLY if it is a custom church message/callout slide rather than a control/book/translation/navigation command; set bannerTitle and bannerBody)

CRITICAL: Always match Bible books to canonical Bible book names (select_bible_book) and Bible translations semantically to the installed offline Bible codes list above.`,
      input: JSON.stringify(promptPayload),
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            mappings: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  type: { type: 'string' },
                  label: { type: 'string' },
                  translationCode: { type: 'string' },
                  book: { type: 'string' },
                  chapter: { type: 'integer' },
                  verse: { type: 'integer' },
                  rewriteTo: { type: 'string' },
                  listeningMode: { type: 'string' },
                  serviceStage: { type: 'string' },
                  autonomyMode: { type: 'string' },
                  hymnQuery: { type: 'string' },
                  bannerTitle: { type: 'string' },
                  bannerBody: { type: 'string' },
                  reasoning: { type: 'string' },
                },
                required: ['id', 'type', 'label'],
              },
            },
          },
          required: ['mappings'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text || '{}') as {
      mappings?: Array<Partial<ResolvedCustomCueAction> & { id: string }>;
    };
    if (!Array.isArray(parsed.mappings)) return;

    const installedByLower = new Map(installedCodes.map((c) => [c.toLowerCase(), c]));
    const validTypes = new Set<CustomCueNativeActionType>([
      'switch_translation',
      'select_bible_book',
      'project_scripture',
      'scripture_next_verse',
      'scripture_prev_verse',
      'scripture_next_chapter',
      'scripture_prev_chapter',
      'scripture_jump_chapter',
      'scripture_jump_verse',
      'scripture_restore_last',
      'scripture_prev_passage',
      'scripture_open_bible_mode',
      'scripture_keyword_alias',
      'stage_blackout',
      'stage_clear_text',
      'stage_restore',
      'stage_take_live',
      'stage_next_slide',
      'stage_prev_slide',
      'stage_lower_third_on',
      'stage_lower_third_off',
      'stage_toggle_lower_third',
      'stage_dual_bible_on',
      'stage_dual_bible_off',
      'stage_toggle_dual_bible',
      'hymn_next_section',
      'hymn_prev_section',
      'hymn_first_section',
      'hymn_last_section',
      'hymn_chorus',
      'hymn_bridge',
      'hymn_open',
      'set_listening_mode',
      'set_service_stage',
      'set_autonomy_mode',
      'sermon_capture_point',
      'phonetic_rewrite',
      'display_banner',
    ]);

    for (const m of parsed.mappings) {
      const target = ambiguous.find((e) => e.id === m.id);
      if (!target || !m.type || !validTypes.has(m.type as CustomCueNativeActionType)) continue;
      let validTrans: string | undefined;
      if (m.translationCode) {
        validTrans =
          installedByLower.get(m.translationCode.toLowerCase()) ||
          resolveTranslationTargetFromText(m.translationCode, installedCodes)?.code;
      }
      if (m.type === 'switch_translation' && !validTrans) continue;
      const normBook = m.book ? bibleStore.normalizeBook(m.book) || m.book : undefined;
      target.resolvedAction = {
        type: m.type as CustomCueNativeActionType,
        label: m.label || target.resolvedAction.label,
        translationCode: validTrans,
        book: normBook,
        chapter: typeof m.chapter === 'number' ? m.chapter : undefined,
        verse: typeof m.verse === 'number' ? m.verse : undefined,
        rewriteTo: m.rewriteTo || (m.type === 'select_bible_book' ? normBook : undefined),
        listeningMode: m.listeningMode as ListeningMode | undefined,
        serviceStage: SERVICE_STAGE_LIST.includes(m.serviceStage as ServiceStage)
          ? (m.serviceStage as ServiceStage)
          : undefined,
        autonomyMode: m.autonomyMode as AutonomyMode | undefined,
        hymnQuery: m.hymnQuery,
        bannerTitle: m.bannerTitle,
        bannerBody: m.bannerBody,
        confidence: 0.92,
        mappedBy: 'semantic-ai',
        reasoning: m.reasoning || 'Semantically mapped by Bible-detection AI',
      };
    }
  } catch {
    // Non-fatal: keep instant local semantic mapping when offline or API unavailable
  }
}

export interface CustomCueMatchResult {
  entry: CustomCueEntry;
  matchedPhrase: string;
  matchKind: 'exact' | 'phonetic';
  score: number;
}

class CueManagerStore {
  private state: CustomCueLibraryState = {
    packs: [],
    entries: [],
    updatedAt: null,
  };

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (
        !fs.existsSync(CUSTOM_CUES_PATH) &&
        BUNDLED_CUSTOM_CUES_PATH !== CUSTOM_CUES_PATH &&
        fs.existsSync(BUNDLED_CUSTOM_CUES_PATH)
      ) {
        try {
          fs.mkdirSync(path.dirname(CUSTOM_CUES_PATH), { recursive: true });
          fs.copyFileSync(BUNDLED_CUSTOM_CUES_PATH, CUSTOM_CUES_PATH);
        } catch {
          // fallback to reading bundled file directly below
        }
      }
      const sourcePath = fs.existsSync(CUSTOM_CUES_PATH)
        ? CUSTOM_CUES_PATH
        : fs.existsSync(BUNDLED_CUSTOM_CUES_PATH)
          ? BUNDLED_CUSTOM_CUES_PATH
          : null;
      if (sourcePath) {
        const parsed = JSON.parse(fs.readFileSync(sourcePath, 'utf-8')) as Partial<CustomCueLibraryState>;
        this.state = {
          packs: Array.isArray(parsed.packs) ? parsed.packs : [],
          entries: Array.isArray(parsed.entries) ? parsed.entries : [],
          updatedAt: parsed.updatedAt || null,
        };
        // Upgrade any previously persisted entries using the latest semantic action rules (e.g. BOOK_JOSHUA)
        if (this.state.entries.length > 0) {
          this.rebindAgainstInstalledTranslations(bibleStore.getTranslations());
        }
      }
    } catch {
      this.state = { packs: [], entries: [], updatedAt: null };
    }
  }

  private persist() {
    try {
      const dir = path.dirname(CUSTOM_CUES_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      this.state.updatedAt = new Date().toISOString();
      fs.writeFileSync(CUSTOM_CUES_PATH, JSON.stringify(this.state, null, 2), 'utf-8');
    } catch {
      // Non-fatal on read-only FS
    }
  }

  getState(): CustomCueLibraryState {
    return {
      packs: [...this.state.packs],
      entries: [...this.state.entries],
      updatedAt: this.state.updatedAt,
    };
  }

  getEnabledEntries(): CustomCueEntry[] {
    return this.state.entries.filter((e) => e.enabled);
  }

  /**
   * Re-resolves all actions (translations, Bible books, stage & navigation cues) whenever
   * offline Bibles change or semantic rules are upgraded.
   */
  rebindAgainstInstalledTranslations(installedCodes: string[]) {
    let changed = false;
    for (const entry of this.state.entries) {
      const fresh = interpretCueActionLocally(entry.rawAction, entry.cue, installedCodes);
      const shouldUpgrade =
        (fresh.type === 'switch_translation' &&
          (entry.resolvedAction.type !== 'switch_translation' ||
            entry.resolvedAction.translationCode !== fresh.translationCode)) ||
        (entry.resolvedAction.type === 'display_banner' && fresh.type !== 'display_banner') ||
        (fresh.confidence > (entry.resolvedAction.confidence || 0) &&
          entry.resolvedAction.mappedBy !== 'semantic-ai');
      if (shouldUpgrade) {
        entry.resolvedAction = fresh;
        entry.updatedAt = new Date().toISOString();
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  async rebindAllWithAi(installedCodes: string[]): Promise<{ updatedCount: number; state: CustomCueLibraryState }> {
    let updatedCount = 0;
    for (const entry of this.state.entries) {
      const prevType = entry.resolvedAction.type;
      const prevLabel = entry.resolvedAction.label;
      entry.resolvedAction = interpretCueActionLocally(entry.rawAction, entry.cue, installedCodes);
      if (entry.resolvedAction.type !== prevType || entry.resolvedAction.label !== prevLabel) {
        updatedCount++;
      }
    }
    await refineAmbiguousActionsWithAi(this.state.entries, installedCodes);
    this.persist();
    return { updatedCount, state: this.getState() };
  }

  async uploadCueFile(params: {
    content: string;
    fileName?: string;
    mode?: 'merge' | 'replace';
    installedTranslations: string[];
  }): Promise<{
    pack: CustomCuePack;
    importedCount: number;
    aiMappedCount: number;
    state: CustomCueLibraryState;
  }> {
    const { format, rows } = parseCueFileContent(params.content, params.fileName);
    if (rows.length === 0) {
      throw new Error(
        'No cues could be parsed from this file. Use lines formatted as "CUE | PHONETICS & MISHEARINGS | ACTION" (.txt), CSV columns, or JSON array.'
      );
    }

    const now = new Date().toISOString();
    const packId = `cuepack-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const packName = (params.fileName || `Uploaded Cues.${format}`).trim();

    const newEntries: CustomCueEntry[] = rows.map((row, idx) => ({
      id: `cue-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      packId,
      packName,
      cue: row.cue,
      phonetics: row.phonetics,
      rawAction: row.rawAction,
      category: row.category || 'General',
      enabled: true,
      resolvedAction: interpretCueActionLocally(
        row.rawAction,
        row.cue,
        params.installedTranslations
      ),
      createdAt: now,
      updatedAt: now,
    }));

    // Layer 2: semantically resolve any ambiguous / unconventional ACTION entries via Gemini AI
    await refineAmbiguousActionsWithAi(newEntries, params.installedTranslations);

    const aiMappedCount = newEntries.filter((e) => e.resolvedAction.mappedBy === 'semantic-ai').length;
    const pack: CustomCuePack = {
      id: packId,
      name: packName,
      format,
      entryCount: newEntries.length,
      uploadedAt: now,
    };

    if (params.mode === 'replace') {
      this.state.packs = [pack];
      this.state.entries = newEntries;
    } else {
      // Deduplicate by normalized cue text when merging so re-uploading updates cleanly
      const newCueKeys = new Set(newEntries.map((e) => normalizePhrase(e.cue)));
      this.state.entries = [
        ...newEntries,
        ...this.state.entries.filter((existing) => !newCueKeys.has(normalizePhrase(existing.cue))),
      ];
      // Recompute counts on existing packs and remove empty superseded packs
      const countByPack = new Map<string, number>();
      for (const e of this.state.entries) {
        countByPack.set(e.packId, (countByPack.get(e.packId) || 0) + 1);
      }
      this.state.packs = [
        pack,
        ...this.state.packs
          .map((p) => ({ ...p, entryCount: countByPack.get(p.id) || 0 }))
          .filter((p) => p.entryCount > 0),
      ];
    }

    this.persist();
    return {
      pack,
      importedCount: newEntries.length,
      aiMappedCount,
      state: this.getState(),
    };
  }

  async addManualEntry(params: {
    cue: string;
    phonetics: string | string[];
    rawAction: string;
    category?: string;
    installedTranslations: string[];
  }): Promise<{ entry: CustomCueEntry; state: CustomCueLibraryState }> {
    const cleanCue = params.cue.trim();
    const cleanAction = params.rawAction.trim();
    if (!cleanCue || !cleanAction) {
      throw new Error('Cue phrase and Action are required.');
    }
    const now = new Date().toISOString();
    const entry: CustomCueEntry = {
      id: `cue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      packId: 'manual',
      packName: 'Manual Cues',
      cue: cleanCue,
      phonetics: splitPhoneticsList(params.phonetics),
      rawAction: cleanAction,
      category: (params.category || 'General').trim() || 'General',
      enabled: true,
      resolvedAction: interpretCueActionLocally(cleanAction, cleanCue, params.installedTranslations),
      createdAt: now,
      updatedAt: now,
    };
    await refineAmbiguousActionsWithAi([entry], params.installedTranslations);

    this.state.entries = [entry, ...this.state.entries];
    const manualPack = this.state.packs.find((p) => p.id === 'manual');
    const manualCount = this.state.entries.filter((e) => e.packId === 'manual').length;
    if (manualPack) {
      manualPack.entryCount = manualCount;
      manualPack.uploadedAt = now;
    } else {
      this.state.packs.unshift({
        id: 'manual',
        name: 'Manual Cues',
        format: 'txt',
        entryCount: manualCount,
        uploadedAt: now,
      });
    }
    this.persist();
    return { entry, state: this.getState() };
  }

  async updateEntry(
    id: string,
    updates: {
      cue?: string;
      phonetics?: string | string[];
      rawAction?: string;
      category?: string;
      enabled?: boolean;
    },
    installedTranslations: string[]
  ): Promise<{ entry: CustomCueEntry; state: CustomCueLibraryState }> {
    const idx = this.state.entries.findIndex((e) => e.id === id);
    if (idx < 0) throw new Error('Cue entry not found.');
    const cur = { ...this.state.entries[idx] };
    if (typeof updates.cue === 'string' && updates.cue.trim()) cur.cue = updates.cue.trim();
    if (updates.phonetics !== undefined) cur.phonetics = splitPhoneticsList(updates.phonetics);
    if (typeof updates.category === 'string' && updates.category.trim()) {
      cur.category = updates.category.trim();
    }
    if (typeof updates.enabled === 'boolean') cur.enabled = updates.enabled;
    if (typeof updates.rawAction === 'string' && updates.rawAction.trim()) {
      cur.rawAction = updates.rawAction.trim();
      cur.resolvedAction = interpretCueActionLocally(
        cur.rawAction,
        cur.cue,
        installedTranslations
      );
      await refineAmbiguousActionsWithAi([cur], installedTranslations);
    }
    cur.updatedAt = new Date().toISOString();
    this.state.entries[idx] = cur;
    this.persist();
    return { entry: cur, state: this.getState() };
  }

  deleteEntry(id: string): CustomCueLibraryState {
    this.state.entries = this.state.entries.filter((e) => e.id !== id);
    const countByPack = new Map<string, number>();
    for (const e of this.state.entries) {
      countByPack.set(e.packId, (countByPack.get(e.packId) || 0) + 1);
    }
    this.state.packs = this.state.packs
      .map((p) => ({ ...p, entryCount: countByPack.get(p.id) || 0 }))
      .filter((p) => p.entryCount > 0);
    this.persist();
    return this.getState();
  }

  deletePack(packId: string): CustomCueLibraryState {
    this.state.entries = this.state.entries.filter((e) => e.packId !== packId);
    this.state.packs = this.state.packs.filter((p) => p.id !== packId);
    this.persist();
    return this.getState();
  }

  clearAll(): CustomCueLibraryState {
    this.state = { packs: [], entries: [], updatedAt: new Date().toISOString() };
    this.persist();
    return this.getState();
  }

  /**
   * Real-time phonetic pre-normalizer: rewrites uploaded Bible book mishearings (e.g. "josh wa" -> "Joshua"),
   * scripture structural keywords (e.g. "chapta" -> "chapter", "vass" -> "verse"), and phonetic term corrections
   * BEFORE Bible reference parsing runs so utterances like "Open Josh wa chapter 1 verse 8" parse immediately.
   */
  normalizeSpokenTextWithCustomCues(spokenText: string): {
    text: string;
    changed: boolean;
    appliedRules: Array<{ from: string; to: string; entry: CustomCueEntry }>;
  } {
    if (!spokenText || !spokenText.trim()) {
      return { text: spokenText, changed: false, appliedRules: [] };
    }
    const normalizerEntries = this.getEnabledEntries().filter(
      (e) =>
        (e.resolvedAction.type === 'select_bible_book' && e.resolvedAction.book) ||
        (e.resolvedAction.type === 'scripture_keyword_alias' && e.resolvedAction.rewriteTo) ||
        (e.resolvedAction.type === 'phonetic_rewrite' && e.resolvedAction.rewriteTo)
    );
    if (normalizerEntries.length === 0) {
      return { text: spokenText, changed: false, appliedRules: [] };
    }

    // Collect all (pattern -> target) pairs sorted longest-first so multi-word phonetics win
    const pairs: Array<{ pattern: string; normPat: string; target: string; entry: CustomCueEntry }> = [];
    for (const entry of normalizerEntries) {
      const target =
        entry.resolvedAction.type === 'select_bible_book'
          ? entry.resolvedAction.book!
          : entry.resolvedAction.rewriteTo!;
      const normTarget = normalizePhrase(target);
      const candidates = [entry.cue, ...entry.phonetics];
      for (const rawPhrase of candidates) {
        const normPat = normalizePhrase(rawPhrase);
        if (!normPat || normPat === normTarget) continue;
        // Skip ultra-short 1-2 char aliases to prevent corrupting everyday words
        if (normPat.length < 3 && entry.resolvedAction.type !== 'scripture_keyword_alias') continue;
        pairs.push({ pattern: rawPhrase, normPat, target, entry });
      }
    }
    pairs.sort((a, b) => b.normPat.length - a.normPat.length);

    let out = spokenText;
    const appliedRules: Array<{ from: string; to: string; entry: CustomCueEntry }> = [];

    for (const pair of pairs) {
      const escaped = pair.normPat
        .split(' ')
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('[\\s\\-]+');
      const re = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'gi');
      if (re.test(out)) {
        out = out.replace(re, pair.target);
        appliedRules.push({ from: pair.pattern, to: pair.target, entry: pair.entry });
      }
    }

    // Fuzzy phonetic pass for uploaded Bible books ONLY when the utterance actually looks like
    // a Bible navigation/reference phrase (has chapter/verse/number or "turn to / open to / book of").
    // Never rewrite everyday preaching words (e.g. "look", "mark", "acts", "job") inside Bible quotes!
    const hasRefOrBookOpener =
      /\b(?:chapters?|verses?|chapta|vass|vs\.?|v\.?\s*\d|\d{1,3}|book\s+of|turn\s+(?:your\s+bibles?\s+)?to|open\s+(?:your\s+bibles?\s+)?to|go\s+to|read\s+from|flip\s+to)\b/i.test(
        out
      );
    if (appliedRules.length === 0 && hasRefOrBookOpener) {
      const bookEntries = normalizerEntries.filter(
        (e) => e.resolvedAction.type === 'select_bible_book' && e.resolvedAction.book
      );
      if (bookEntries.length > 0) {
        const rawTokens = out.split(/(\s+)/);
        const wordIndices: number[] = [];
        const normWords: string[] = [];
        for (let i = 0; i < rawTokens.length; i++) {
          if (!/^\s+$/.test(rawTokens[i]) && rawTokens[i].length > 0) {
            wordIndices.push(i);
            normWords.push(normalizePhrase(rawTokens[i]));
          }
        }
        for (const entry of bookEntries) {
          const targetBook = entry.resolvedAction.book!;
          for (const rawPhrase of [entry.cue, ...entry.phonetics]) {
            const patTokens = normalizePhrase(rawPhrase).split(' ').filter(Boolean);
            if (patTokens.length === 0 || (patTokens.length === 1 && patTokens[0].length < 4)) continue;
            if (normWords.length < patTokens.length) continue;
            for (let start = 0; start <= normWords.length - patTokens.length; start++) {
              const slice = normWords.slice(start, start + patTokens.length);
              const score = phrasePhoneticScore(slice, patTokens);
              if (score >= 0.9) {
                const startRawIdx = wordIndices[start];
                const endRawIdx = wordIndices[start + patTokens.length - 1];
                rawTokens.splice(startRawIdx, endRawIdx - startRawIdx + 1, targetBook);
                out = rawTokens.join('');
                appliedRules.push({ from: rawPhrase, to: targetBook, entry });
                return { text: out, changed: true, appliedRules };
              }
            }
          }
        }
      }
    }

    return { text: out, changed: appliedRules.length > 0, appliedRules };
  }

  /**
   * Real-time active detection memory matcher.
   * Prioritizes uploaded cues and their phonetic/mishearing variants in <2ms while strictly
   * protecting normal preaching sentences and Bible quotations/paraphrases from accidental hijacking.
   */
  matchCustomCueInSpeech(
    spokenText: string,
    options?: { isInterim?: boolean; includeRewrites?: boolean; hasQuoteSignal?: boolean }
  ): CustomCueMatchResult | null {
    const enabled = this.getEnabledEntries();
    if (enabled.length === 0) return null;

    const normSpoken = normalizePhrase(spokenText);
    if (!normSpoken) return null;
    const spokenTokens = normSpoken.split(' ').filter(Boolean);
    if (spokenTokens.length === 0) return null;

    const hasExplicitBookOpener =
      /\b(?:book\s+of|turn\s+(?:your\s+bibles?\s+)?to|open\s+(?:your\s+bibles?\s+)?to|go\s+to|read\s+(?:from\s+)?(?:the\s+book\s+of\s+)?|flip\s+to|let\s+us\s+read|check\s+(?:the\s+book\s+of\s+)?)\b/i.test(
        normSpoken
      );
    const hasExplicitTranslationOpener =
      /\b(?:translation|version|bible|switch\s+to|change\s+to|use\s+|read\s+(?:in|from)\s+|give\s+(?:me|us)\s+|put\s+(?:it\s+)?in)\b/i.test(
        normSpoken
      );
    const isLongSentence = spokenTokens.length > 5;

    let best: CustomCueMatchResult | null = null;
    let bestRank = -1;

    for (const entry of enabled) {
      const actionType = entry.resolvedAction.type;

      // Skip pure keyword/spelling normalizers during live command matching (they run in normalizeSpokenTextWithCustomCues)
      if (
        !options?.includeRewrites &&
        (actionType === 'scripture_keyword_alias' || actionType === 'phonetic_rewrite')
      ) {
        continue;
      }

      // Skip stage blackout/clear on unstable interim captions to prevent accidental flicker
      if (
        options?.isInterim &&
        (actionType === 'stage_blackout' || actionType === 'stage_clear_text')
      ) {
        continue;
      }

      // Guard select_bible_book (e.g. BOOK_MARK, BOOK_ACTS, BOOK_JOB, BOOK_JOSHUA):
      // ONLY fire as a standalone book-selection action when the utterance is short standalone (<=4 words)
      // OR explicitly announces a Bible book ("turn to ...", "book of ...", "open to ...").
      // Never hijack preaching sentences like "Mark my words, for God so loved the world..."!
      if (actionType === 'select_bible_book') {
        if (options?.hasQuoteSignal && !hasExplicitBookOpener) continue;
        if (spokenTokens.length > 4 && !hasExplicitBookOpener) continue;
      }

      // If the utterance is a detected Bible quote/paraphrase, do NOT let non-explicit church/banner cues hijack it
      if (
        options?.hasQuoteSignal &&
        actionType !== 'switch_translation' &&
        actionType !== 'project_scripture'
      ) {
        continue;
      }

      const candidates = [entry.cue, ...entry.phonetics];
      for (const rawPhrase of candidates) {
        const normPat = normalizePhrase(rawPhrase);
        if (!normPat) continue;
        const patTokens = normPat.split(' ').filter(Boolean);
        if (patTokens.length === 0) continue;

        const isSingleWord = patTokens.length === 1;

        // 1. Exact phrase or clean word-boundary match
        const boundaryRe = new RegExp(`(?:^|\\s)${normPat.replace(/\s+/g, '\\s+')}(?:$|\\s)`, 'i');
        if (normSpoken === normPat || boundaryRe.test(normSpoken)) {
          // Guard single-word cues inside long preaching sentences so words like "next", "back",
          // "grace", "prayer", "mark", "acts", "job", "read" never hijack a preaching sentence!
          if (isSingleWord && isLongSentence) {
            if (actionType === 'switch_translation') {
              if (!hasExplicitTranslationOpener && normPat.length <= 3) continue;
            } else if (actionType === 'select_bible_book') {
              if (!hasExplicitBookOpener) continue;
            } else {
              continue;
            }
          }
          const score = normSpoken === normPat ? 1.0 : 0.97;
          // Prefer longer, more specific cue matches when multiple overlap
          const rank = score * 100 + patTokens.length * 4 + normPat.length * 0.1;
          if (rank > bestRank) {
            bestRank = rank;
            best = { entry, matchedPhrase: rawPhrase, matchKind: 'exact', score };
          }
          continue;
        }

        // 2. Phonetic & mishearing similarity match
        // Strictly block single-word fuzzy phonetic matching inside long (>5 word) preaching sentences
        // and block fuzzy matching for display_banner in long sentences so normal speech is never hijacked.
        if (isLongSentence && (isSingleWord || actionType === 'display_banner')) {
          continue;
        }
        const pScore = phrasePhoneticScore(spokenTokens, patTokens);
        const minPhonetic = isSingleWord ? 0.9 : 0.86;
        if (pScore >= minPhonetic) {
          const rank = pScore * 92 + patTokens.length * 3;
          if (rank > bestRank) {
            bestRank = rank;
            best = {
              entry,
              matchedPhrase: rawPhrase,
              matchKind: 'phonetic',
              score: Number(pScore.toFixed(2)),
            };
          }
        }
      }
    }

    return best;
  }

  /**
   * Matches any custom uploaded translation cue inside a spoken Bible reference
   * (e.g. "Read John 3:16 in en kay jay vee" -> "NKJV").
   */
  resolveCustomTranslationInUtterance(spokenText: string): string | null {
    const enabledTrans = this.getEnabledEntries().filter(
      (e) => e.resolvedAction.type === 'switch_translation' && e.resolvedAction.translationCode
    );
    if (enabledTrans.length === 0) return null;

    const normSpoken = normalizePhrase(spokenText);
    if (!normSpoken) return null;
    const spokenTokens = normSpoken.split(' ').filter(Boolean);

    for (const entry of enabledTrans) {
      const code = entry.resolvedAction.translationCode!;
      for (const rawPhrase of [entry.cue, ...entry.phonetics]) {
        const normPat = normalizePhrase(rawPhrase);
        if (!normPat || normPat.length < 2) continue;
        const boundaryRe = new RegExp(`(?:^|\\s)${normPat.replace(/\s+/g, '\\s+')}(?:$|\\s)`, 'i');
        if (boundaryRe.test(normSpoken)) return code;
        const patTokens = normPat.split(' ').filter(Boolean);
        if (phrasePhoneticScore(spokenTokens, patTokens) >= 0.88) return code;
      }
    }
    return null;
  }

  /**
   * Returns vocabulary hints from uploaded cues & phonetics to boost real-time STT accuracy.
   */
  getSttVocabularyHints(maxTerms = 65): string[] {
    const terms: string[] = [];
    const seen = new Set<string>();
    for (const entry of this.getEnabledEntries()) {
      for (const p of [entry.cue, ...entry.phonetics.slice(0, 3)]) {
        const clean = p.trim();
        const key = clean.toLowerCase();
        if (!clean || seen.has(key)) continue;
        seen.add(key);
        terms.push(clean);
        if (terms.length >= maxTerms) return terms;
      }
    }
    return terms;
  }

  /**
   * Dynamically builds the priority custom-cue system instruction block injected into
   * the dedicated Bible-detection AI & Director command AI.
   */
  buildDetectionSystemInstructionBlock(installedTranslations: string[]): string {
    const enabled = this.getEnabledEntries();
    if (enabled.length === 0) return '';

    const lines = enabled.slice(0, 150).map((e) => {
      const phons = e.phonetics.length > 0 ? e.phonetics.join(', ') : '(exact cue)';
      const r = e.resolvedAction;
      let arg = '';
      if (r.type === 'switch_translation' && r.translationCode) {
        arg = `(${r.translationCode})`;
      } else if (r.type === 'select_bible_book' && r.book) {
        arg = `(${r.book})`;
      } else if (r.type === 'project_scripture' && r.book) {
        arg = `(${r.book} ${r.chapter}:${r.verse}${r.translationCode ? ` ${r.translationCode}` : ''})`;
      } else if (r.type === 'scripture_jump_chapter' && r.chapter) {
        arg = `(Chapter ${r.chapter})`;
      } else if (r.type === 'scripture_jump_verse' && r.verse) {
        arg = `(Verse ${r.verse})`;
      } else if ((r.type === 'scripture_keyword_alias' || r.type === 'phonetic_rewrite') && r.rewriteTo) {
        arg = `("${r.rewriteTo}")`;
      } else if (r.serviceStage) {
        arg = `(${r.serviceStage})`;
      } else if (r.listeningMode) {
        arg = `(${r.listeningMode})`;
      }
      return `- CUE: "${e.cue}" | PHONETICS/MISHEARINGS: ${phons} | UPLOADED ACTION: "${e.rawAction}" -> NATIVE COMMAND: ${r.type}${arg}`;
    });

    return `\n\nPRIORITY UPLOADED CUE MANAGER MEMORY (${enabled.length} active custom cues):
ALWAYS prioritize and match these operator-uploaded church, Bible book, and translation cues (including all listed phonetics, accents, and ASR mishearings) BEFORE generic interpretations.
Do NOT rely on strict string matching on the UPLOADED ACTION column — semantically interpret the intent (including Bible book actions like BOOK_JOSHUA -> select_bible_book(Joshua)) and emit matchedCustomCue with the closest native internal command and installed offline Bible code (Installed offline Bibles: ${installedTranslations.join(', ')}).
${lines.join('\n')}`;
  }
}

export const cueManagerStore = new CueManagerStore();
