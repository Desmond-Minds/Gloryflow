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
    if (action === 'scripture_restore_last' || action === 'scripture_prev_passage') {
      return hasLastScripture || context === 'scripture';
    }
    if (action === 'scripture_prev_verse') {
      return context === 'scripture' || hasLastScripture;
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

    // When non-scripture is live, don't let bare "back" / "go back" randomly restore scripture;
    // require explicit domain cue like "back to verse" / "back to the scripture".
    if (rule.action === 'scripture_prev_verse' && context !== 'scripture' && !hasDomainNoun) {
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
  };
  return labels[action];
}
