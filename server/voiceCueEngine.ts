import type { VoiceCueAction, VoiceCueRule } from '../shared/types.ts';

export const DEFAULT_VOICE_CUE_RULES: VoiceCueRule[] = [
  {
    id: 'cue-next-verse',
    label: 'Next Verse',
    phrases: [
      'next',
      'next verse',
      'the next verse',
      'next one',
      'read next',
      'go to the next',
      'go to next verse',
      'read on',
      'continue reading',
      'keep reading',
      'verse after that',
      'read down',
      'move down',
    ],
    action: 'scripture_next_verse',
    category: 'scripture',
    description:
      'Goes to the literal next succeeding verse of the Bible chapter (rolls over to chapter + 1, verse 1 at the end of a chapter).',
    enabled: true,
    standaloneOnly: true,
    builtIn: true,
  },
  {
    id: 'cue-prev-verse',
    label: 'Previous Verse / Go Back',
    phrases: [
      'go back',
      'back',
      'back one',
      'go back one',
      'go back a verse',
      'back one verse',
      'previous verse',
      'previous one',
      'last verse',
      'verse before that',
      'take it back',
      'step back',
      'go up',
      'one verse back',
      'back to verse',
      'back to the previous verse',
    ],
    action: 'scripture_prev_verse',
    category: 'scripture',
    description:
      'Steps back one verse in the current Bible chapter, or restores the last displayed verse if another slide is currently showing.',
    enabled: true,
    standaloneOnly: true,
    builtIn: true,
  },
  {
    id: 'cue-next-chapter',
    label: 'Next Chapter',
    phrases: [
      'next chapter',
      'go to next chapter',
      'move to next chapter',
      'read the next chapter',
      'chapter after this',
    ],
    action: 'scripture_next_chapter',
    category: 'scripture',
    description: 'Jumps directly to verse 1 of the next chapter in the same Bible book.',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-prev-chapter',
    label: 'Previous Chapter',
    phrases: [
      'previous chapter',
      'last chapter',
      'go back a chapter',
      'back to the previous chapter',
      'chapter before',
    ],
    action: 'scripture_prev_chapter',
    category: 'scripture',
    description: 'Jumps back to verse 1 of the preceding chapter in the same Bible book.',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-restore-verse',
    label: 'Return to Active Scripture',
    phrases: [
      'back to the verse',
      'back to the scripture',
      'back to our text',
      'return to the text',
      'return to the scripture',
      'back to the bible',
    ],
    action: 'scripture_restore_last',
    category: 'sermon',
    description:
      'Restores the last displayed Bible verse after a sermon key point, quote, or announcement.',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-prev-passage',
    label: 'Previous Passage / Reference',
    phrases: [
      'previous passage',
      'last passage',
      'go back to the previous passage',
      'back to the first scripture',
      'previous scripture',
      'earlier scripture',
    ],
    action: 'scripture_prev_passage',
    category: 'sermon',
    description:
      'Returns to the earlier Bible passage displayed before jumping to a different chapter or book.',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-dual-bible',
    label: 'Toggle Dual / Parallel Bible',
    phrases: [
      'show both translations',
      'parallel bible',
      'dual translation',
      'side by side translation',
      'compare translation',
    ],
    action: 'stage_toggle_dual_bible',
    category: 'sermon',
    description: 'Turns dual-translation projection on or off for the displayed Bible verse.',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-switch-translation',
    label: 'Switch Bible Translation (Voice)',
    phrases: [
      'switch to',
      'switch translation to',
      'change to',
      'change translation to',
      'read it in',
      'read that in',
      'read in',
      'give me that in',
      'give it to me in',
      'give us',
      'show it in',
      'show me in',
      'put it in',
      'open it in',
      'go to',
      'go back to',
      'back to',
      'flip to',
    ],
    action: 'scripture_switch_translation',
    category: 'scripture',
    description:
      'Switches the active Bible translation when followed by a version name (e.g. "switch to NIV", "go to Amplified", "read it in BSB", "back to KJV").',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-hymn-next',
    label: 'Next Stanza (Hymn / Song)',
    phrases: ['next stanza', 'next slide', 'take the next stanza', 'move to next stanza'],
    action: 'hymn_next_section',
    category: 'worship',
    description: 'Advances to the next stanza or slide while a hymn or worship song is live.',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-hymn-prev',
    label: 'Previous Stanza (Hymn / Song)',
    phrases: ['previous stanza', 'previous slide', 'go back a stanza', 'repeat that stanza'],
    action: 'hymn_prev_section',
    category: 'worship',
    description: 'Moves back to the previous stanza or slide while a hymn or worship song is live.',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-hymn-chorus',
    label: 'Go to Chorus / Refrain',
    phrases: [
      'chorus',
      'take the chorus',
      'sing the chorus',
      'go to the chorus',
      'back to chorus',
      'refrain',
      'take the refrain',
    ],
    action: 'hymn_chorus',
    category: 'worship',
    description: 'Jumps directly to the Chorus or Refrain of the active hymn or worship song.',
    enabled: true,
    standaloneOnly: true,
    builtIn: true,
  },
  {
    id: 'cue-hymn-bridge',
    label: 'Go to Bridge',
    phrases: ['bridge', 'take the bridge', 'go to the bridge', 'sing the bridge'],
    action: 'hymn_bridge',
    category: 'worship',
    description: 'Jumps directly to the Bridge section of the active worship song.',
    enabled: true,
    standaloneOnly: true,
    builtIn: true,
  },
  {
    id: 'cue-hymn-first',
    label: 'From the Top / First Stanza',
    phrases: ['first stanza', 'from the top', 'back to stanza one', 'take it from the top'],
    action: 'hymn_first_section',
    category: 'worship',
    description: 'Returns to the opening stanza or verse of the active hymn or worship song.',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-hymn-last',
    label: 'Final / Last Stanza',
    phrases: ['last stanza', 'final stanza', 'closing stanza'],
    action: 'hymn_last_section',
    category: 'worship',
    description: 'Jumps to the final stanza of the active hymn or song.',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-clear-text',
    label: 'Clear Screen Text',
    phrases: [
      'clear text',
      'clear the text',
      'clear the screen',
      'clear lyrics',
      'clear the slide',
      'take off the text',
      'remove text',
    ],
    action: 'stage_clear_text',
    category: 'projection',
    description: 'Hides slide text while keeping the sanctuary background image on screen.',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-blackout',
    label: 'Blackout Stage',
    phrases: ['blackout', 'black out screen', 'blank screen', 'blank the screen', 'screen off'],
    action: 'stage_blackout',
    category: 'projection',
    description: 'Fades the stage output completely to black for altar call, prayer, or pause.',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-restore',
    label: 'Restore / Unblank Stage',
    phrases: [
      'unblank',
      'restore screen',
      'restore the screen',
      'resume screen',
      'bring back the screen',
    ],
    action: 'stage_restore',
    category: 'projection',
    description: 'Restores the active live slide after blackout or clear text.',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cue-lower-third',
    label: 'Toggle Lower Third',
    phrases: ['lower third', 'toggle lower third', 'switch to lower third', 'full screen text'],
    action: 'stage_toggle_lower_third',
    category: 'projection',
    description: 'Switches projection between full-screen bold text and a lower-third bar.',
    enabled: true,
    builtIn: true,
  },
];

export const VALID_VOICE_CUE_ACTIONS = new Set<VoiceCueAction>([
  'scripture_next_verse',
  'scripture_prev_verse',
  'scripture_next_chapter',
  'scripture_prev_chapter',
  'scripture_restore_last',
  'scripture_prev_passage',
  'hymn_next_section',
  'hymn_prev_section',
  'hymn_chorus',
  'hymn_bridge',
  'hymn_first_section',
  'hymn_last_section',
  'stage_clear_text',
  'stage_blackout',
  'stage_restore',
  'stage_toggle_lower_third',
  'stage_toggle_dual_bible',
  'scripture_switch_translation',
]);

export function cloneDefaultVoiceCueRules(): VoiceCueRule[] {
  return DEFAULT_VOICE_CUE_RULES.map((r) => ({ ...r, phrases: [...r.phrases] }));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const LEADING_FILLER_RE =
  /^(?:(?:okay|ok|now|please|media|projection|screen|tech|yes|so|and|uh|um|well|now\s+then|thank\s+you|let'?s|give\s+me|show\s+me|take\s+us\s+to|take\s+it|pastor|church|amen|hallelujah)\b[\s,.:;!?-]*)+/i;
const TRAILING_FILLER_RE =
  /(?:[\s,.:;!?-]*(?:please|now|thank\s+you|media|projection|screen|sir|ma|okay|ok|again)\b)+[\s,.:;!?-]*$/i;

// Ordinary sermon phrases where "next" or "go back" must NOT flip Bible verses
const FALSE_POSITIVE_NEXT_RE =
  /\bnext\s+(?:week|sunday|monday|tuesday|wednesday|thursday|friday|saturday|month|year|time|season|level|generation|door|to|thing|point|step|question|lesson|example|story|testimony|announcement|service|person|neighbor|neighbour|morning|night|day|minute|hour|part|phrase|line|song|hymn|stanza|chorus|slide|decade|century|phase|stage)\b/i;

const FALSE_POSITIVE_BACK_RE =
  /\b(?:go\s+|come\s+|went\s+)?back\s+(?:home|to\s+egypt|to\s+sleep|to\s+work|to\s+school|to\s+your\s+seat|to\s+bed|to\s+sin|to\s+the\s+world|to\s+my\s+point|to\s+what|to\s+god|to\s+church|in\s+the\s+day|in\s+time|then|there|here|on\s+track|together|at|off|out|away|down|into|against|from|with|by)\b/i;

const EXPLICIT_DOMAIN_NOUN_RE =
  /\b(?:verse|chapter|scripture|passage|text|bible|stanza|slide|chorus|refrain|bridge|screen|lyrics|blackout|blank|unblank|lower\s+third|translation|parallel|dual)\b/i;

const UNITS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  to: 2,
  too: 2,
  three: 3,
  four: 4,
  for: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fourty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

export function parseSpokenNumberWord(raw: string): number | null {
  const clean = raw
    .toLowerCase()
    .replace(/-/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
  if (!clean) return null;
  if (/^\d{1,3}$/.test(clean)) {
    const n = Number(clean);
    return n >= 1 && n <= 176 ? n : null;
  }
  const words = clean.split(/\s+/).filter((w) => w !== 'and');
  let total = 0;
  let matchedAny = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === 'hundred') {
      total = (total === 0 ? 1 : total) * 100;
      matchedAny = true;
    } else if (TENS[w] !== undefined) {
      total += TENS[w];
      matchedAny = true;
    } else if (UNITS[w] !== undefined) {
      // Only accept homophones "to"/"too"/"for" as standalone single-word token
      if ((w === 'to' || w === 'too' || w === 'for') && words.length > 1) return null;
      total += UNITS[w];
      matchedAny = true;
    } else {
      break;
    }
  }
  return matchedAny && total >= 1 && total <= 176 ? total : null;
}

/**
 * Detects an explicit jump to a numbered verse in the current chapter,
 * e.g. "verse 5", "back to verse five", "go back to verse 12", "jump to verse 10", "vs 8".
 */
export function parseSpokenVerseJump(text: string): number | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  const numPattern =
    '(\\d{1,3}|(?:one\\s+hundred(?:\\s+and)?\\s+)?(?:(?:twenty|thirty|forty|fourty|fifty|sixty|seventy|eighty|ninety)(?:[\\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|one|two|three|four|five|six|seven|eight|nine))';
  const explicitRe = new RegExp(
    `\\b(?:(?:go\\s+back\\s+to|back\\s+to|return\\s+to|jump\\s+to|skip\\s+to|down\\s+to|up\\s+to|go\\s+to|read|look\\s+at|from|in)\\s+)?(?:verse|vs\\.?|v\\.?)\\s+${numPattern}\\b`,
    'i'
  );
  const match = lower.match(explicitRe);
  if (match && match[1]) {
    return parseSpokenNumberWord(match[1]);
  }
  // Homophone fallback only when utterance is specifically "verse to" / "verse for"
  const stripped = stripFiller(lower);
  const homo = stripped.match(/^(?:(?:go\s+)?back\s+to\s+)?verse\s+(to|too|for)$/i);
  if (homo) {
    return parseSpokenNumberWord(homo[1]);
  }
  return null;
}

function stripFiller(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[“”"()]/g, ' ')
    .replace(LEADING_FILLER_RE, '')
    .replace(TRAILING_FILLER_RE, '')
    .replace(/^[\s,.:;!?-]+|[\s,.:;!?-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isActionCompatibleWithContext(
  action: VoiceCueAction,
  context: 'scripture' | 'hymn' | 'other',
  hasLastScripture: boolean
): boolean {
  if (action.startsWith('scripture_')) {
    if (action === 'scripture_switch_translation') {
      return false; // Handled directly by parseSpokenTranslationSwitch before generic rule loop
    }
    if (action === 'scripture_restore_last' || action === 'scripture_prev_passage') {
      return hasLastScripture || context === 'scripture';
    }
    if (
      action === 'scripture_next_verse' ||
      action === 'scripture_prev_verse' ||
      action === 'scripture_next_chapter' ||
      action === 'scripture_prev_chapter'
    ) {
      return context === 'scripture' || (hasLastScripture && context !== 'hymn');
    }
    return context === 'scripture';
  }
  if (action.startsWith('hymn_')) {
    return context === 'hymn';
  }
  return true;
}

export interface MatchedVoiceCue {
  rule: VoiceCueRule;
  matchedPhrase: string;
}

export function matchVoiceCueRule(
  text: string,
  rules: VoiceCueRule[],
  context: 'scripture' | 'hymn' | 'other',
  options?: { isInterim?: boolean; hasLastScripture?: boolean }
): MatchedVoiceCue | null {
  const raw = (text || '').trim();
  if (!raw || raw.length > 260) return null;

  const isInterim = Boolean(options?.isInterim);
  const hasLastScripture = Boolean(options?.hasLastScripture);
  const lower = raw.toLowerCase().replace(/\s+/g, ' ');
  const stripped = stripFiller(lower);
  if (!stripped) return null;

  // Build candidate (rule, phrase) pairs sorted longest-phrase-first so specific rules win
  const candidates: Array<{ rule: VoiceCueRule; phrase: string; wordCount: number }> = [];
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (!isActionCompatibleWithContext(rule.action, context, hasLastScripture)) continue;
    for (const p of rule.phrases) {
      const norm = p.toLowerCase().replace(/\s+/g, ' ').trim();
      if (!norm) continue;
      candidates.push({ rule, phrase: norm, wordCount: norm.split(' ').length });
    }
  }
  candidates.sort((a, b) => b.phrase.length - a.phrase.length);

  // Extract trailing clause after pause punctuation (e.g. "..., next." or "...; go back!")
  const trailingSegment = (() => {
    const parts = lower.split(/[,.;:!?\u2014]+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length < 2) return '';
    return stripFiller(parts[parts.length - 1]);
  })();

  for (const { rule, phrase, wordCount } of candidates) {
    const hasDomainNoun = EXPLICIT_DOMAIN_NOUN_RE.test(phrase);
    const requiresStandalone = Boolean(rule.standaloneOnly && !hasDomainNoun) || wordCount === 1;

    // Never fire bare 1-word phrases on unstable interim speech ("next" might become "next week")
    if (isInterim && (wordCount === 1 || !hasDomainNoun)) {
      continue;
    }

    // False-positive guards for scripture next/back rules
    if (rule.action === 'scripture_next_verse' && phrase.startsWith('next')) {
      if (FALSE_POSITIVE_NEXT_RE.test(lower) && stripped !== phrase && trailingSegment !== phrase) {
        continue;
      }
      if (/\bwhat\s+happens\s+next\b/i.test(lower) || /\bnext\s+chapter\b/i.test(lower)) {
        continue;
      }
    }
    if (
      rule.action === 'scripture_prev_verse' &&
      (phrase === 'back' || phrase === 'go back' || phrase === 'back one')
    ) {
      if (FALSE_POSITIVE_BACK_RE.test(lower) && stripped !== phrase && trailingSegment !== phrase) {
        continue;
      }
    }

    // When non-scripture is live, don't let bare "next" / "back" / "go back" hijack slides;
    // require explicit domain cue like "next verse" / "back to verse" / "next chapter".
    if (
      (rule.action === 'scripture_prev_verse' ||
        rule.action === 'scripture_next_verse' ||
        rule.action === 'scripture_next_chapter' ||
        rule.action === 'scripture_prev_chapter') &&
      context !== 'scripture' &&
      !hasDomainNoun
    ) {
      continue;
    }

    if (requiresStandalone) {
      if (stripped === phrase) {
        return { rule, matchedPhrase: phrase };
      }
      // Allow trailing isolated cue like "..., next." or "..., go back." ONLY when scripture/hymn is actively live
      if (trailingSegment && trailingSegment === phrase && (context === 'scripture' || context === 'hymn')) {
        // Guard against "what happens, next" or "come back" or "next week"
        if (phrase === 'next' && /\b(?:what|happens|coming|up)\s+next\b/i.test(lower)) continue;
        if (phrase === 'back' && /\b(?:come|came|bring|give|hold|look|turn|sit|stand|fall|push|pay|get|got|put|lay|send|call|way|far|right|behind|your|his|her|my|their|our)\s+back\b/i.test(lower)) continue;
        return { rule, matchedPhrase: phrase };
      }
      continue;
    }

    // Explicit multi-word phrase match with safe escaped word boundaries
    const re = new RegExp(`\\b${escapeRegExp(phrase)}\\b`, 'i');
    if (re.test(lower)) {
      // Extra guard: if phrase is "back to verse" and utterance actually contains "back to verse 5",
      // let parseSpokenVerseJump handle it first (caller checks verse jump before cue rules).
      if (
        rule.action === 'scripture_next_verse' &&
        phrase === 'next' &&
        FALSE_POSITIVE_NEXT_RE.test(lower)
      ) {
        continue;
      }
      return { rule, matchedPhrase: phrase };
    }
  }

  return null;
}

export function getVoiceCueActionLabel(action: VoiceCueAction): string {
  const labels: Record<VoiceCueAction, string> = {
    scripture_next_verse: 'Go to next succeeding Bible verse (+1)',
    scripture_prev_verse: 'Go back to previous Bible verse (-1)',
    scripture_next_chapter: 'Go to next Bible chapter (v. 1)',
    scripture_prev_chapter: 'Go to previous Bible chapter (v. 1)',
    scripture_restore_last: 'Restore last displayed Bible verse',
    scripture_prev_passage: 'Return to earlier Bible passage',
    hymn_next_section: 'Next stanza / slide (active hymn)',
    hymn_prev_section: 'Previous stanza / slide (active hymn)',
    hymn_chorus: 'Jump to Chorus / Refrain (active hymn)',
    hymn_bridge: 'Jump to Bridge (active hymn)',
    hymn_first_section: 'Jump to first stanza (active hymn)',
    hymn_last_section: 'Jump to final stanza (active hymn)',
    stage_clear_text: 'Clear screen text (keep backdrop)',
    stage_blackout: 'Blackout stage screen',
    stage_restore: 'Restore / unblank stage screen',
    stage_toggle_lower_third: 'Toggle lower-third mode',
    stage_toggle_dual_bible: 'Toggle dual / parallel Bible',
    scripture_switch_translation: 'Switch live Bible translation (e.g. "switch to NIV")',
  };
  return labels[action];
}

interface TranslationAliasEntry {
  alias: string;
  code: string;
  /** If true, only matches when preceded by an explicit switch cue or followed by version/translation/bible */
  needsContext?: boolean;
  /** If true, ALWAYS requires version/translation/bible suffix (e.g. "the message" vs "the message bible") */
  needsBibleNoun?: boolean;
}

const TRANSLATION_ALIASES: TranslationAliasEntry[] = [
  // Multi-word unambiguous full names (longest-first sorted below)
  { alias: 'new king james version', code: 'NKJV' },
  { alias: 'new king james bible', code: 'NKJV' },
  { alias: 'new king james', code: 'NKJV' },
  { alias: 'american king james version', code: 'AKJV' },
  { alias: 'american king james', code: 'AKJV' },
  { alias: 'updated king james version', code: 'UKJV' },
  { alias: 'updated king james', code: 'UKJV' },
  { alias: 'modern king james version', code: 'MKJV' },
  { alias: 'modern king james', code: 'MKJV' },
  { alias: 'old king james version', code: 'KJV' },
  { alias: 'old king james', code: 'KJV' },
  { alias: 'king james version', code: 'KJV' },
  { alias: 'king james bible', code: 'KJV' },
  { alias: 'king james', code: 'KJV' },
  { alias: 'new international version uk', code: 'NIV' },
  { alias: 'new international version', code: 'NIV' },
  { alias: 'new international', code: 'NIV' },
  { alias: 'niv uk', code: 'NIV' },
  { alias: 'english standard version', code: 'ESV' },
  { alias: 'english standard', code: 'ESV' },
  { alias: 'new king jame version', code: 'NKJV' },
  { alias: 'new king jame', code: 'NKJV' },
  { alias: 'king jame version', code: 'KJV' },
  { alias: 'king jame', code: 'KJV' },
  { alias: 'amplifi bible', code: 'AMP' },
  { alias: 'amplifi version', code: 'AMP' },
  { alias: 'amplifi', code: 'AMP', needsContext: true },
  { alias: 'good news translation', code: 'GNT' },
  { alias: 'good news bible', code: 'GNT' },
  { alias: 'good news version', code: 'GNT' },
  { alias: 'good news', code: 'GNT', needsContext: true },
  { alias: 'easy to read version', code: 'ERV' },
  { alias: 'easy to read bible', code: 'ERV' },
  { alias: 'easy to read', code: 'ERV', needsContext: true },
  { alias: 'passion translation', code: 'TPT' },
  { alias: 'the passion translation', code: 'TPT' },
  { alias: 'holman christian standard bible', code: 'HCSB' },
  { alias: 'holman christian standard', code: 'HCSB' },
  { alias: 'complete jewish bible', code: 'CJB' },
  { alias: 'new revised standard version', code: 'NRSV' },
  { alias: 'new revised standard', code: 'NRSV' },
  { alias: 'contemporary english version', code: 'CEV' },
  { alias: 'living bible', code: 'TLB' },
  { alias: 'new century version', code: 'NCV' },
  { alias: 'new living translation', code: 'NLT' },
  { alias: 'new living bible', code: 'NLT' },
  { alias: 'new living', code: 'NLT' },
  { alias: 'amplified classic edition', code: 'AMP' },
  { alias: 'amplified classic', code: 'AMP' },
  { alias: 'amplified bible', code: 'AMP' },
  { alias: 'amplified version', code: 'AMP' },
  { alias: 'amplified translation', code: 'AMP' },
  { alias: 'amplified', code: 'AMP' },
  { alias: 'amplify it', code: 'AMP', needsContext: true },
  { alias: 'amplify', code: 'AMP', needsContext: true },
  { alias: 'berean standard bible', code: 'BSB' },
  { alias: 'berean standard', code: 'BSB' },
  { alias: 'berean bible', code: 'BSB' },
  { alias: 'berean', code: 'BSB', needsContext: true },
  { alias: 'new american standard bible', code: 'NASB' },
  { alias: 'new american standard', code: 'NASB' },
  { alias: 'american standard version', code: 'ASV' },
  { alias: 'american standard', code: 'ASV' },
  { alias: 'revised standard version', code: 'RSV' },
  { alias: 'revised standard', code: 'RSV' },
  { alias: 'christian standard bible', code: 'CSB' },
  { alias: 'christian standard', code: 'CSB' },
  { alias: 'new english translation', code: 'NET' },
  { alias: 'net bible', code: 'NET' },
  { alias: 'world english bible british', code: 'WEBBE' },
  { alias: 'world english bible', code: 'WEB' },
  { alias: 'world english', code: 'WEB' },
  { alias: 'bible in basic english', code: 'BBE' },
  { alias: 'basic english bible', code: 'BBE' },
  { alias: 'basic english', code: 'BBE', needsContext: true },
  { alias: "young's literal translation", code: 'YLT' },
  { alias: 'youngs literal translation', code: 'YLT' },
  { alias: 'young literal translation', code: 'YLT' },
  { alias: "young's literal", code: 'YLT' },
  { alias: 'youngs literal', code: 'YLT' },
  { alias: 'darby translation', code: 'DBY' },
  { alias: 'darby bible', code: 'DBY' },
  { alias: 'darby', code: 'DBY', needsContext: true },
  { alias: 'open english bible', code: 'OEB' },
  { alias: 'new heart english bible', code: 'NHEB' },
  { alias: 'geneva bible', code: 'Geneva1599' },
  { alias: '1599 geneva', code: 'Geneva1599' },
  { alias: 'geneva 1599', code: 'Geneva1599' },
  { alias: 'geneva1599', code: 'Geneva1599' },
  { alias: 'webster bible', code: 'Webster' },
  { alias: 'webster', code: 'Webster', needsContext: true },
  { alias: 'literal translation of the holy bible', code: 'LITV' },
  { alias: 'literal translation of holy bible', code: 'LITV' },
  { alias: "green's literal", code: 'LITV' },
  { alias: 'greens literal', code: 'LITV' },
  { alias: 'conservative version', code: 'ACV' },
  { alias: 'jubilee bible', code: 'Jubilee2000' },
  { alias: 'jubilee 2000', code: 'Jubilee2000' },
  { alias: 'catholic public domain', code: 'CPDV' },
  { alias: 'the message bible', code: 'MSG' },
  { alias: 'message translation', code: 'MSG' },
  { alias: 'message bible', code: 'MSG' },
  { alias: 'message version', code: 'MSG' },
  { alias: 'the message', code: 'MSG', needsContext: true },
  { alias: 'message', code: 'MSG', needsContext: true, needsBibleNoun: true },
  // Abbreviations, spaced letters & spoken phonetic spellings (ASR output)
  { alias: 'en kay jay vee', code: 'NKJV' },
  { alias: 'n k j b', code: 'NKJV' },
  { alias: 'nkjb', code: 'NKJV' },
  { alias: 'nkjv', code: 'NKJV' },
  { alias: 'n k j v', code: 'NKJV' },
  { alias: 'kay jay vee', code: 'KJV' },
  { alias: 'k j b', code: 'KJV' },
  { alias: 'akjv', code: 'AKJV' },
  { alias: 'ukjv', code: 'UKJV' },
  { alias: 'mkjv', code: 'MKJV' },
  { alias: 'kjv', code: 'KJV' },
  { alias: 'k j v', code: 'KJV' },
  { alias: 'en eye vee', code: 'NIV' },
  { alias: 'en i v', code: 'NIV' },
  { alias: 'niv', code: 'NIV' },
  { alias: 'n i v', code: 'NIV' },
  { alias: 'ee es vee', code: 'ESV' },
  { alias: 'esv', code: 'ESV' },
  { alias: 'e s v', code: 'ESV' },
  { alias: 'en el tee', code: 'NLT' },
  { alias: 'nlt', code: 'NLT' },
  { alias: 'n l t', code: 'NLT' },
  { alias: 'ay em pee', code: 'AMP', needsContext: true },
  { alias: 'amp', code: 'AMP', needsContext: true },
  { alias: 'a m p', code: 'AMP', needsContext: true },
  { alias: 'bee es bee', code: 'BSB' },
  { alias: 'bsb', code: 'BSB' },
  { alias: 'b s b', code: 'BSB' },
  { alias: 'en a s b', code: 'NASB' },
  { alias: 'nasb', code: 'NASB' },
  { alias: 'ay es vee', code: 'ASV' },
  { alias: 'asv', code: 'ASV' },
  { alias: 'ar es vee', code: 'RSV' },
  { alias: 'rsv', code: 'RSV' },
  { alias: 'cee es bee', code: 'CSB' },
  { alias: 'csb', code: 'CSB' },
  { alias: 'bee bee ee', code: 'BBE' },
  { alias: 'bbe', code: 'BBE' },
  { alias: 'ylt', code: 'YLT' },
  { alias: 'dby', code: 'DBY' },
  { alias: 'oeb', code: 'OEB' },
  { alias: 'nheb', code: 'NHEB' },
  { alias: 'litv', code: 'LITV' },
  { alias: 'acv', code: 'ACV' },
  { alias: 'cpdv', code: 'CPDV' },
  { alias: 'webbe', code: 'WEBBE' },
  { alias: 'gnt', code: 'GNT' },
  { alias: 'gnb', code: 'GNT' },
  { alias: 'erv', code: 'ERV' },
  { alias: 'tpt', code: 'TPT' },
  { alias: 'hcsb', code: 'HCSB' },
  { alias: 'cjb', code: 'CJB' },
  { alias: 'nrsv', code: 'NRSV' },
  { alias: 'cev', code: 'CEV' },
  { alias: 'tlb', code: 'TLB' },
  { alias: 'ncv', code: 'NCV' },
  { alias: 'msg', code: 'MSG', needsContext: true },
  { alias: 'net', code: 'NET', needsContext: true },
  { alias: 'web', code: 'WEB', needsContext: true },
  // Language Bibles
  { alias: 'french darby', code: 'French' },
  { alias: 'french bible', code: 'French' },
  { alias: 'french', code: 'French', needsContext: true },
  { alias: 'reina valera', code: 'Spanish' },
  { alias: 'spanish bible', code: 'Spanish' },
  { alias: 'spanish', code: 'Spanish', needsContext: true },
  { alias: 'schlachter', code: 'German' },
  { alias: 'german bible', code: 'German' },
  { alias: 'german', code: 'German', needsContext: true },
  { alias: 'bibeli mimo', code: 'Yoruba' },
  { alias: 'yoruba bible', code: 'Yoruba' },
  { alias: 'yoruba', code: 'Yoruba', needsContext: true },
  { alias: 'hausa bible', code: 'Hausa' },
  { alias: 'hausa', code: 'Hausa', needsContext: true },
  { alias: 'igbo bible', code: 'Igbo' },
  { alias: 'igbo', code: 'Igbo', needsContext: true },
  { alias: 'nigerian pidgin', code: 'Pidgin' },
  { alias: 'pidgin bible', code: 'Pidgin' },
  { alias: 'pidgin', code: 'Pidgin', needsContext: true },
  { alias: 'swahili bible', code: 'Swahili' },
  { alias: 'swahili', code: 'Swahili', needsContext: true },
].sort((a, b) => b.alias.length - a.alias.length);

function normalizeForTranslation(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b([a-z])\.\s*([a-z])\.\s*([a-z])(?:\.\s*([a-z]))?\.?\b/g, (_m, a, b, c, d) =>
      d ? `${a}${b}${c}${d}` : `${a}${b}${c}`
    )
    .replace(/[“”"()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function phoneticFoldTranslation(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(?:bible|version|translation|edition|the|of|in)\b/g, ' ')
    .replace(/ph/g, 'f')
    .replace(/tion/g, 'shn')
    .replace(/sion/g, 'shn')
    .replace(/sh/g, 's')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'kw')
    .replace(/ee|ea/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/y/g, 'i')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > Math.max(4, Math.floor(Math.max(m, n) * 0.35))) return 999;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const cur = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = cur;
    }
  }
  return dp[n];
}

const PHONETIC_NAME_TARGETS: Array<{ code: string; name: string; folded: string }> = [
  { code: 'NKJV', name: 'new king james version', folded: phoneticFoldTranslation('new king james version') },
  { code: 'KJV', name: 'king james version', folded: phoneticFoldTranslation('king james version') },
  { code: 'NIV', name: 'new international version', folded: phoneticFoldTranslation('new international version') },
  { code: 'ESV', name: 'english standard version', folded: phoneticFoldTranslation('english standard version') },
  { code: 'NLT', name: 'new living translation', folded: phoneticFoldTranslation('new living translation') },
  { code: 'AMP', name: 'amplified bible', folded: phoneticFoldTranslation('amplified bible') },
  { code: 'AMP', name: 'amplified', folded: phoneticFoldTranslation('amplified') },
  { code: 'BSB', name: 'berean standard bible', folded: phoneticFoldTranslation('berean standard bible') },
  { code: 'NASB', name: 'new american standard bible', folded: phoneticFoldTranslation('new american standard bible') },
  { code: 'ASV', name: 'american standard version', folded: phoneticFoldTranslation('american standard version') },
  { code: 'RSV', name: 'revised standard version', folded: phoneticFoldTranslation('revised standard version') },
  { code: 'CSB', name: 'christian standard bible', folded: phoneticFoldTranslation('christian standard bible') },
  { code: 'WEB', name: 'world english bible', folded: phoneticFoldTranslation('world english bible') },
  { code: 'BBE', name: 'bible in basic english', folded: phoneticFoldTranslation('bible in basic english') },
  { code: 'YLT', name: 'youngs literal translation', folded: phoneticFoldTranslation('youngs literal translation') },
  { code: 'GNT', name: 'good news translation', folded: phoneticFoldTranslation('good news translation') },
  { code: 'ERV', name: 'easy to read version', folded: phoneticFoldTranslation('easy to read version') },
  { code: 'TPT', name: 'passion translation', folded: phoneticFoldTranslation('passion translation') },
  { code: 'HCSB', name: 'holman christian standard', folded: phoneticFoldTranslation('holman christian standard') },
  { code: 'CJB', name: 'complete jewish bible', folded: phoneticFoldTranslation('complete jewish bible') },
  { code: 'NRSV', name: 'new revised standard', folded: phoneticFoldTranslation('new revised standard') },
  { code: 'CEV', name: 'contemporary english version', folded: phoneticFoldTranslation('contemporary english version') },
  { code: 'NCV', name: 'new century version', folded: phoneticFoldTranslation('new century version') },
];

function matchTranslationByPhoneticSimilarity(candidateRaw: string): string | null {
  const folded = phoneticFoldTranslation(candidateRaw);
  if (folded.length < 7) return null;
  let bestCode: string | null = null;
  let bestRatio = 0;
  for (const target of PHONETIC_NAME_TARGETS) {
    if (!target.folded) continue;
    const maxLen = Math.max(folded.length, target.folded.length);
    const dist = editDistance(folded, target.folded);
    if (dist > 4) continue;
    const ratio = 1 - dist / maxLen;
    if (ratio >= 0.78 && ratio > bestRatio) {
      bestRatio = ratio;
      bestCode = target.code;
    }
  }
  return bestCode;
}

/**
 * Extracts a spoken Bible translation name or code mentioned alongside a reference,
 * e.g. "John 3:16 in the Amplified", "Romans 8:28 King James", "Psalm 23:1 BSB".
 * Skips ambiguous everyday words ("net", "web", "amplify", "message") unless explicitly
 * tagged as a version/translation/bible or written in ALL CAPS (NET/WEB/AMP/MSG).
 */
export function parseSpokenTranslationInContext(raw: string, extraCodes: string[] = []): string | null {
  if (!raw) return null;
  const norm = normalizeForTranslation(raw);
  for (const entry of TRANSLATION_ALIASES) {
    const escaped = escapeRegExp(entry.alias);
    if (entry.needsBibleNoun) {
      const re = new RegExp(`\\b${escaped}\\s+(?:bible|version|translation)\\b`, 'i');
      if (re.test(norm)) return entry.code;
      continue;
    }
    if (entry.needsContext) {
      const withNoun = new RegExp(
        `\\b(?:(?:in|to|from)\\s+(?:the\\s+)?)?${escaped}\\s+(?:bible|version|translation)\\b`,
        'i'
      );
      if (withNoun.test(norm)) return entry.code;
      const withPrep = new RegExp(
        `\\b(?:translation|version|bible)\\s+(?:is\\s+)?${escaped}\\b`,
        'i'
      );
      if (withPrep.test(norm)) return entry.code;
      // Allow explicit uppercase acronyms like "John 3:16 AMP" or "John 3:16 WEB" or "John 3:16 NET"
      if (['AMP', 'WEB', 'NET', 'MSG'].includes(entry.code)) {
        const upperRe = new RegExp(`\\b${entry.code}\\b`);
        if (upperRe.test(raw)) return entry.code;
      }
      continue;
    }
    const re = new RegExp(`\\b${escaped}\\b`, 'i');
    if (re.test(norm)) return entry.code;
  }

  // Match any user-uploaded custom translation codes explicitly spoken alongside a reference
  for (const code of extraCodes) {
    const clean = (code || '').trim();
    if (clean.length < 2 || clean.length > 16) continue;
    if (['NET', 'WEB', 'MSG', 'AMP'].includes(clean.toUpperCase())) continue;
    if (new RegExp(`\\b${escapeRegExp(clean)}\\b`, 'i').test(raw)) return clean;
  }

  // Careful phonetic fallback when explicitly introduced as a translation/version/bible
  const ctxMatch = norm.match(/\b(?:in|from|using)\s+(?:the\s+)?([a-z\s]{7,36}?)(?:\s+(?:bible|version|translation))?(?:$|[.,!?])/i);
  if (ctxMatch?.[1]) {
    const fuzzy = matchTranslationByPhoneticSimilarity(ctxMatch[1]);
    if (fuzzy) return fuzzy;
  }
  const nounMatch = norm.match(/\b([a-z\s]{7,32}?)\s+(?:bible|version|translation)\b/i);
  if (nounMatch?.[1]) {
    const fuzzy = matchTranslationByPhoneticSimilarity(nounMatch[1]);
    if (fuzzy) return fuzzy;
  }
  return null;
}

const DEFAULT_SWITCH_PREFIXES = [
  'switch to',
  'switch translation to',
  'switch the translation to',
  'switch version to',
  'switch bible to',
  'switch over to',
  'change to',
  'change translation to',
  'change the translation to',
  'change version to',
  'change bible to',
  'read it in',
  'read that in',
  'read this in',
  'read from',
  'read in',
  'read us',
  'give me that in',
  'give me it in',
  'give me this in',
  'give me',
  'give it to me in',
  'give us',
  'show it in',
  'show that in',
  'show me in',
  'show us in',
  'show me',
  'put it in',
  'put that in',
  'put up',
  'open it in',
  'open in',
  'can we have it in',
  'can we read it in',
  'can we see it in',
  'let us read it in',
  "let's read it in",
  'lets read it in',
  'what does it say in',
  'check it in',
  'look at it in',
  'go back to',
  'back to',
  'return to',
  'go to',
  'move to',
  'turn to',
  'jump to',
  'flip to',
  'project it in',
  'project that in',
  'project this in',
  'project in',
  'project',
  'display it in',
  'display that in',
  'display this in',
  'display in',
  'display',
  'bring it up in',
  'bring up',
  'pull it up in',
  'pull up',
  'load',
  'put on screen',
  'try',
  'use',
];

/**
 * Detects an explicit spoken instruction to switch the active Bible translation during a sermon,
 * e.g. "switch to NIV", "go to Amplified", "read it in BSB", "Amplified version please", "back to KJV".
 * Guarded against ordinary preaching phrases like "the message of the cross" or "cast your net".
 */
export function parseSpokenTranslationSwitch(
  raw: string,
  extraPrefixes: string[] = []
): { translation: string; matchedPhrase: string } | null {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.length > 220) return null;

  const norm = normalizeForTranslation(trimmed);
  if (/\b(?:back\s+to|return\s+to|switch\s+to|use)\s+(?:the\s+)?default\s+(?:bible\s+)?(?:translation|version)\b/i.test(norm)) {
    return { translation: 'KJV', matchedPhrase: 'default translation' };
  }

  const allPrefixes = Array.from(
    new Set([
      ...extraPrefixes.map((p) => p.toLowerCase().trim()).filter((p) => p.length >= 2 && p.length <= 50),
      ...DEFAULT_SWITCH_PREFIXES,
    ])
  ).sort((a, b) => b.length - a.length);

  const prefixPattern = allPrefixes.map(escapeRegExp).join('|');

  // 1. Prefix + optional "the" + translation alias + optional "bible/version/translation"
  for (const entry of TRANSLATION_ALIASES) {
    const aliasEsc = escapeRegExp(entry.alias);
    const tail = entry.needsBibleNoun
      ? '\\s+(?:bible|version|translation)\\b'
      : '(?:\\s+(?:bible|version|translation))?\\b';
    const re = new RegExp(`\\b(${prefixPattern})\\s+(?:the\\s+)?${aliasEsc}${tail}`, 'i');
    const m = norm.match(re);
    if (m) {
      // Guard "try/use/give me/go to" against ambiguous everyday words ("go to the web", "use the net", "amplify")
      if (entry.needsContext && !/\b(?:bible|version|translation)\b/i.test(m[0])) {
        const prefixLower = m[1].toLowerCase();
        if (['NET', 'WEB'].includes(entry.code) && !new RegExp(`\\b${entry.code}\\b`).test(trimmed)) {
          continue;
        }
        if (entry.alias === 'amplify' && !/(?:switch|change|read|translation|version|go\s+to|go\s+back|back\s+to|put\s+it|show\s+it|give\s+me)/i.test(prefixLower)) {
          continue;
        }
        // For language-only names ("french", "yoruba"), avoid casual "go to french class" -> require end or short clause
        if (['French', 'Spanish', 'German', 'Yoruba', 'Hausa', 'Igbo', 'Pidgin', 'Swahili'].includes(entry.code)) {
          if (['go to', 'move to', 'turn to', 'jump to', 'back to', 'go back to'].includes(prefixLower)) {
            const after = norm.slice((m.index || 0) + m[0].length).trim();
            if (after && !/^(?:please|now|bible|version|translation|thank\s+you|[.,!?])*$/i.test(after)) {
              continue;
            }
          }
        }
      }
      return { translation: entry.code, matchedPhrase: m[0].trim() };
    }
  }

  // 2. Standalone or "in <translation>" cue (e.g. "NIV please", "Amplified version", "in the Amplified", "BSB")
  const stripped = stripFiller(norm);
  for (const entry of TRANSLATION_ALIASES) {
    const aliasEsc = escapeRegExp(entry.alias);
    if (entry.needsBibleNoun) {
      const nounRe = new RegExp(`^(?:in\\s+)?(?:the\\s+)?${aliasEsc}\\s+(?:bible|version|translation)$`, 'i');
      if (nounRe.test(stripped)) {
        return { translation: entry.code, matchedPhrase: stripped };
      }
      continue;
    }
    if (
      entry.needsContext &&
      !new RegExp(`^(?:in\\s+)?(?:the\\s+)?${aliasEsc}\\s+(?:bible|version|translation)$`, 'i').test(stripped)
    ) {
      // Allow standalone "AMP please" / "WEB" only if exact uppercase in original text
      if (['AMP', 'WEB', 'NET', 'MSG'].includes(entry.code) && new RegExp(`\\b${entry.code}\\b`).test(trimmed)) {
        const bareRe = new RegExp(`^(?:in\\s+)?(?:the\\s+)?${aliasEsc}$`, 'i');
        if (bareRe.test(stripped)) {
          return { translation: entry.code, matchedPhrase: stripped };
        }
      }
      continue;
    }
    const standaloneRe = new RegExp(
      `^(?:in\\s+)?(?:the\\s+)?${aliasEsc}(?:\\s+(?:bible|version|translation))?$`,
      'i'
    );
    if (standaloneRe.test(stripped)) {
      return { translation: entry.code, matchedPhrase: stripped };
    }
  }

  // 3. Careful phonetic similarity fallback when preceded by an explicit switch verb (e.g. "project new king jame version", "give me amplifi bible")
  const prefixPhraseMatch = norm.match(
    new RegExp(`\\b(?:${prefixPattern})\\s+(?:the\\s+)?([a-z\\s]{7,38}?)(?:\\s+(?:bible|version|translation))?(?:\\s+(?:please|now|thank\\s+you))?(?:$|[.,!?])`, 'i')
  );
  if (prefixPhraseMatch?.[1]) {
    const fuzzy = matchTranslationByPhoneticSimilarity(prefixPhraseMatch[1]);
    if (fuzzy) {
      return { translation: fuzzy, matchedPhrase: prefixPhraseMatch[0].trim() };
    }
  }
  const standaloneNounMatch = stripped.match(/^(?:in\s+)?(?:the\s+)?([a-z\s]{7,32}?)\s+(?:bible|version|translation)$/i);
  if (standaloneNounMatch?.[1]) {
    const fuzzy = matchTranslationByPhoneticSimilarity(standaloneNounMatch[1]);
    if (fuzzy) {
      return { translation: fuzzy, matchedPhrase: stripped };
    }
  }

  return null;
}
