import type {
  AnnouncementItem,
  SavedTranscriptAnalysis,
  SavedTranscriptLine,
  SavedTranscriptSession,
  TranscriptAnalystMode,
} from '../shared/types.ts';
import { ai, isGeminiConfigured, isOpenAIConfigured } from './aiClient.ts';
import { withTimeout } from './aiProviders.ts';

interface AnalystAiJsonOutput {
  centralTheme?: string;
  summary?: string;
  keyPoints?: string[];
  announcements?: Array<{
    title: string;
    draftCopy: string;
    dateText?: string;
    timeText?: string;
    venue?: string;
    organizer?: string;
    targetGroup?: string;
    registrationDeadline?: string;
    isImplicit?: boolean;
    confidence?: number;
    sourceExcerpt?: string;
  }>;
}

const IMPLICIT_ANNOUNCEMENT_CUE_REGEX =
  /\b(?:next\s+(?:sunday|week|saturday|friday|thursday|wednesday|tuesday|monday|month)|this\s+(?:sunday|saturday|friday|thursday|wednesday|tuesday|monday|evening|afternoon|week)|tomorrow|on\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|by\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)|(?:choir|youth|men'?s|women'?s|workers?|ushers?|teens?|children|singles?|couples?|elders?|deacons?|leaders?|pastors?|prayer\s+band|media\s+team|evangelism)\s+(?:meeting|rehearsal|practice|fellowship|breakfast|dinner|retreat|conference|hangout|vigil|outreach|class|training)|(?:don'?t\s+forget|remember\s+(?:to|that|our|we)|remind\s+(?:the|everyone|our)|before\s+(?:we\s+close|i\s+forget|you\s+leave)|please\s+note|take\s+note|moved\s+to|rescheduled|registration\s+(?:closes|ends|opens|is\s+open)|sign\s+up|thanksgiving\s+service|communion\s+service|baptism|child\s+dedication|baby\s+dedication|night\s+vigil|fasting\s+and\s+prayer|prayer\s+and\s+fasting|crusade|convention|harvest|revival|seminar|workshop|outreach|midweek\s+service|bible\s+study|cell\s+meeting|house\s+fellowship|announcement|announcements|notice))\b/i;

const EXPLICIT_ANNOUNCEMENT_HEADER_REGEX =
  /\b(?:announcement|announcements|church\s+notice|family\s+news|for\s+our\s+announcements|listen\s+to\s+these\s+announcements)\b/i;

export function hasPotentialChurchAnnouncementSignal(text: string): boolean {
  if (!text || text.trim().length < 18) return false;
  return IMPLICIT_ANNOUNCEMENT_CUE_REGEX.test(text);
}

function normalizeForDedup(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isNearDuplicate(a: string, existingList: string[]): boolean {
  const na = normalizeForDedup(a);
  if (!na) return true;
  const wordsA = new Set(na.split(' ').filter((w) => w.length >= 3));
  for (const b of existingList) {
    const nb = normalizeForDedup(b);
    if (!nb) continue;
    if (na === nb || na.includes(nb) || nb.includes(na)) return true;
    const wordsB = new Set(nb.split(' ').filter((w) => w.length >= 3));
    if (wordsA.size === 0 || wordsB.size === 0) continue;
    let overlap = 0;
    for (const w of wordsA) if (wordsB.has(w)) overlap++;
    const ratio = overlap / Math.min(wordsA.size, wordsB.size);
    if (ratio >= 0.72) return true;
  }
  return false;
}

function polishSentence(raw: string): string {
  let s = (raw || '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:and|so|but|okay|ok|now|well|uh|um|you know|listen|hallelujah|amen|praise the lord)[,\s]+/i, '')
    .trim();
  if (!s) return '';
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) s += '.';
  return s;
}

function buildTranscriptBlock(lines: SavedTranscriptLine[], maxChars = 24000): string {
  const formatted = lines.map((l) => {
    const ts = l.timestamp ? l.timestamp.slice(11, 19) : '';
    const txt = (l.correctedText || l.text || '').trim();
    return `[${ts}] (${l.channel}) ${txt}`;
  });
  const joined = formatted.join('\n');
  if (joined.length <= maxChars) return joined;
  // Keep beginning context (first 25%) + most recent 75% so both opening themes and latest announcements are covered
  const headChars = Math.floor(maxChars * 0.25);
  const tailChars = maxChars - headChars;
  return `${joined.slice(0, headChars)}\n...[earlier middle section omitted]...\n${joined.slice(-tailChars)}`;
}

const DEDICATED_ANALYST_SYSTEM_INSTRUCTION = `You are a dedicated Church Service Transcript Analyst, Sermon Summarizer, and Implicit Church Announcement Drafter.
You operate strictly on the SAVED TRANSCRIPTION LOG of a church service. You are completely separate from the live Bible-verse projector.

YOUR TWO PRIMARY MISSIONS:
1. SERMON SUMMARY & KEY POINTS:
   - Read the saved transcript holistically and produce:
     a) centralTheme: A concise 4–12 word overarching sermon theme/title.
     b) summary: A crisp, well-written 2–4 sentence executive summary of the message so far.
     c) keyPoints: 4–10 clear, complete, congregation-ready bullet takeaways (each 8–26 words, grammatically complete, faithful to what the speaker actually taught — never invent theology not in the transcript).

2. IMPLICIT & EXPLICIT CHURCH ANNOUNCEMENT RADAR & DRAFTER (CRITICAL):
   - Actively listen across EVERY line of the saved transcript for ANYTHING that sounds like an announcement, schedule update, ministry meeting, fellowship event, fasting/prayer call, special service, registration deadline, choir/youth/men/women/workers notice, or congregation reminder — EVEN WHEN MENTIONED CASUALLY OR IMPLICITLY inside preaching, prayer, or transitions!
   - Examples of IMPLICIT church announcements you MUST catch and draft:
     * "Oh before we close, remind the youth we're meeting at the annex Saturday morning at 9." -> Draft a polished Youth Fellowship Meeting announcement (isImplicit=true).
     * "Don't forget next Sunday is our thanksgiving service, invite your friends and family." -> Draft a warm Thanksgiving Sunday announcement (isImplicit=true).
     * "By the way choir rehearsal has moved to Friday evening at 6pm." -> Draft a Choir Rehearsal Schedule Update announcement (isImplicit=true).
     * "We are entering 3 days of fasting and prayer starting Monday." -> Draft a 3-Day Fasting & Prayer announcement (isImplicit=true).
     * "Registration for the marriage seminar closes this Wednesday." -> Draft a Marriage Seminar Registration Deadline announcement (isImplicit=true).
   - For EVERY detected announcement (implicit OR explicit):
     * title: Clear, short announcement headline (e.g. "Youth Fellowship Meeting", "Choir Rehearsal Schedule Update").
     * draftCopy: A polished, warm, complete 1–2 sentence ready-to-read / ready-to-project church announcement drafted cleanly from the implicit cue (do NOT leave rough conversational fillers like "oh before I forget" or "tell them").
     * dateText, timeText, venue, targetGroup, organizer, registrationDeadline: Extract accurately when mentioned (use "Upcoming" / "TBA" / "Main Sanctuary" / "Entire Congregation" only when unspecified).
     * isImplicit: true if mentioned indirectly/casually without an explicit "Announcement:" introduction; false if formally announced.
     * confidence: 0.65–0.99.
     * sourceExcerpt: The exact short quote from the saved transcript where you heard it.
   - Do NOT invent fake announcements if genuinely none exist in the transcript. Never treat pure Bible stories (e.g. "Abraham went to Mount Moriah") as church announcements!`;

const ANALYST_JSON_SCHEMA = {
  type: 'object',
  properties: {
    centralTheme: { type: 'string' },
    summary: { type: 'string' },
    keyPoints: {
      type: 'array',
      items: { type: 'string' },
    },
    announcements: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          draftCopy: { type: 'string' },
          dateText: { type: 'string' },
          timeText: { type: 'string' },
          venue: { type: 'string' },
          organizer: { type: 'string' },
          targetGroup: { type: 'string' },
          registrationDeadline: { type: 'string' },
          isImplicit: { type: 'boolean' },
          confidence: { type: 'number' },
          sourceExcerpt: { type: 'string' },
        },
        required: ['title', 'draftCopy'],
      },
    },
  },
  required: ['summary', 'keyPoints', 'announcements'],
};

function convertToAnnouncementItems(
  rawList: AnalystAiJsonOutput['announcements'],
  sessionId: string
): AnnouncementItem[] {
  if (!Array.isArray(rawList)) return [];
  const now = new Date().toISOString();
  const out: AnnouncementItem[] = [];
  const seenKeys: string[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    const title = (item?.title || '').trim();
    const draftCopy = (item?.draftCopy || '').trim();
    if (!title || !draftCopy) continue;
    if (isNearDuplicate(`${title} ${draftCopy}`, seenKeys)) continue;
    seenKeys.push(`${title} ${draftCopy}`);

    out.push({
      id: `ann-ai-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      title,
      dateText: (item.dateText || '').trim() || 'Upcoming',
      timeText: (item.timeText || '').trim() || 'TBA',
      venue: (item.venue || '').trim() || 'Main Sanctuary',
      organizer: (item.organizer || '').trim() || 'Church Office',
      targetGroup: (item.targetGroup || '').trim() || 'Entire Congregation',
      registrationDeadline: (item.registrationDeadline || '').trim() || undefined,
      summary: draftCopy,
      draftCopy,
      rawTranscript: (item.sourceExcerpt || draftCopy).trim(),
      sourceExcerpt: (item.sourceExcerpt || '').trim() || undefined,
      isImplicit: typeof item.isImplicit === 'boolean' ? item.isImplicit : true,
      confidence:
        typeof item.confidence === 'number' && Number.isFinite(item.confidence)
          ? Math.max(0.5, Math.min(0.99, Number(item.confidence.toFixed(2))))
          : 0.85,
      sessionId,
      status: 'detected',
      createdAt: now,
    });
  }
  return out;
}

/**
 * Deterministic Offline Extractive Summarizer & Implicit Church Announcement Drafter.
 * Works 100% locally with zero API/internet requirements.
 */
export function runOfflineTranscriptAnalysis(
  session: SavedTranscriptSession
): SavedTranscriptAnalysis {
  const now = new Date().toISOString();
  const lines = session.lines || [];
  const fullTexts = lines
    .map((l) => (l.correctedText || l.text || '').trim())
    .filter((t) => t.length > 0);

  // 1. Extract Implicit & Explicit Church Announcements by scanning each line + adjacent 2-line window
  const rawAnnCandidates: NonNullable<AnalystAiJsonOutput['announcements']> = [];
  const seenExcerpts: string[] = [];

  const extractDate = (s: string): string => {
    const m =
      s.match(
        /\b((?:this|next)\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|week|month)|tomorrow|today|on\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)|(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:january|february|march|april|may|june|july|august|september|october|november|december))\b/i
      );
    return m ? m[1].replace(/^on\s+/i, '').trim() : 'Upcoming';
  };

  const extractTime = (s: string): string => {
    const m =
      s.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.))\b/i) ||
      s.match(/\b(morning|afternoon|evening|night|after\s+service|immediately\s+after\s+service)\b/i);
    return m ? m[1].trim() : 'TBA';
  };

  const extractVenue = (s: string): string => {
    const m =
      s.match(
        /\b(?:at|in)\s+(?:the\s+)?((?:(?:main|upper|lower|new|old|church|youth|fellowship|multipurpose|conference|prayer|main\s+church)\s+)?(?:sanctuary|auditorium|fellowship\s+hall|multipurpose\s+hall|conference\s+room|youth\s+center|youth\s+centre|church\s+premises|hall|annex|chapel|courtyard|basement|gallery|boardroom))\b/i
      );
    if (m) return m[1].replace(/[.,;!?]+$/, '').trim();
    if (/\bzoom|online|livestream\b/i.test(s)) return 'Online / Zoom';
    return 'Main Sanctuary';
  };

  const extractGroup = (s: string): string => {
    if (/\byouths?|teens?|young\s+adults?\b/i.test(s)) return 'Youth & Young Adults';
    if (/\bchoir|worship\s+team|singers?|choristers?\b/i.test(s)) return 'Choir & Worship Team';
    if (/\bmen'?s\s+fellowship|\bmen\b/i.test(s)) return "Men's Fellowship";
    if (/\bwomen'?s\s+fellowship|\bwomen\b|\bmothers?\b/i.test(s)) return "Women's Fellowship";
    if (/\bworkers?|ushers?|volunteers?|stewards?|protocol|media\s+team\b/i.test(s)) return 'Church Workers & Ministers';
    if (/\bchildren|kids|sunday\s+school\b/i.test(s)) return "Children's Ministry";
    if (/\bcouples?|marriage|husbands?\s+and\s+wives?\b/i.test(s)) return 'Couples & Families';
    if (/\bsingles?\b/i.test(s)) return 'Singles Ministry';
    if (/\bfirst[- ]?timers?|visitors?|guests?|new\s+members?\b/i.test(s)) return 'First-Time Guests & New Members';
    if (/\belders?|deacons?|leaders?|pastors?\b/i.test(s)) return 'Church Leadership';
    return 'Entire Congregation';
  };

  const inferTitle = (s: string, group: string): string => {
    if (/\bchoir\b.{0,25}\b(?:rehearsal|practice)\b/i.test(s)) return 'Choir Rehearsal Notice';
    if (/\bfasting\s+and\s+prayer|prayer\s+and\s+fasting\b/i.test(s)) return 'Fasting & Prayer Program';
    if (/\bnight\s+vigil|vigil\b/i.test(s)) return 'Church Night Vigil';
    if (/\bthanksgiving\b/i.test(s)) return 'Thanksgiving Service';
    if (/\bcommunion\b/i.test(s)) return 'Holy Communion Service';
    if (/\bbaptism\b/i.test(s)) return 'Water Baptism Service';
    if (/\b(?:child|baby)\s+dedication\b/i.test(s)) return 'Child Dedication Notice';
    if (/\bmarriage\s+seminar|couples?\s+(?:seminar|conference|dinner)\b/i.test(s)) return 'Marriage & Couples Seminar';
    if (/\bbreakfast\b/i.test(s)) return `${group} Breakfast`;
    if (/\b(?:outreach|evangelism|crusade)\b/i.test(s)) return 'Evangelism & Community Outreach';
    if (/\b(?:retreat|camp|conference|convention|revival|summit)\b/i.test(s)) {
      const ev = s.match(/\b([a-z]+\s+)?(retreat|camp|conference|convention|revival|summit|seminar|workshop)\b/i);
      return ev ? ev[0].replace(/\b\w/g, (c) => c.toUpperCase()) : 'Special Church Program';
    }
    if (/\b(?:midweek\s+service|bible\s+study|prayer\s+meeting|cell\s+meeting|house\s+fellowship)\b/i.test(s)) {
      const ev = s.match(/\b(midweek\s+service|bible\s+study|prayer\s+meeting|cell\s+meeting|house\s+fellowship)\b/i);
      return ev ? ev[0].replace(/\b\w/g, (c) => c.toUpperCase()) : 'Midweek Fellowship';
    }
    if (/\bregistration\b/i.test(s)) return 'Event Registration Deadline';
    if (/\bmeeting\b/i.test(s) && group !== 'Entire Congregation') return `${group} Meeting`;
    if (/\b(?:moved\s+to|rescheduled)\b/i.test(s)) return `${group} Schedule Update`;
    return `${group} Notice`;
  };

  const draftCleanAnnouncementCopy = (
    raw: string,
    title: string,
    dateText: string,
    timeText: string,
    venue: string,
    group: string
  ): string => {
    // Iteratively strip informal verbal intros ("oh before we close, remind the youth that...", "by the way, ...")
    let cleaned = raw.trim();
    const openerPatterns = [
      /^(?:oh\s*,?\s*|well\s*,?\s*|and\s+|also\s+|by\s+the\s+way\s*,?\s*|just\s+quickly\s*,?\s*|quickly\s*,?\s*)/i,
      /^(?:before\s+(?:we\s+close|we\s+go|i\s+forget|you\s+leave|we\s+wrap\s+up)\s*,?\s*)/i,
      /^(?:please\s+)?(?:don'?t\s+forget\s+(?:that\s+)?|do\s+not\s+forget\s+(?:that\s+)?|remember\s+(?:that\s+)?|remind\s+(?:the\s+[a-z]+\s+|everyone\s+|our\s+[a-z]+\s+)?(?:that\s+)?|tell\s+(?:the\s+[a-z]+\s+|everyone\s+)?(?:that\s+)?|just\s+a\s+quick\s+reminder\s+(?:that\s+)?|let\s+me\s+remind\s+(?:you|us)\s+(?:that\s+)?|please\s+note\s+(?:that\s+)?)/i,
    ];
    for (let pass = 0; pass < 3; pass++) {
      let changed = false;
      for (const pat of openerPatterns) {
        const next = cleaned.replace(pat, '').trim();
        if (next.length >= 16 && next !== cleaned) {
          cleaned = next;
          changed = true;
        }
      }
      if (!changed) break;
    }
    cleaned = polishSentence(cleaned.replace(/\s+/g, ' ').trim());

    const scheduleBits: string[] = [];
    if (dateText !== 'Upcoming' && !cleaned.toLowerCase().includes(dateText.toLowerCase())) {
      scheduleBits.push(`Date: ${dateText}`);
    }
    if (timeText !== 'TBA' && !cleaned.toLowerCase().includes(timeText.toLowerCase())) {
      scheduleBits.push(`Time: ${timeText}`);
    }
    if (venue !== 'Main Sanctuary' && !cleaned.toLowerCase().includes(venue.toLowerCase())) {
      scheduleBits.push(`Venue: ${venue}`);
    }

    const prefix = group !== 'Entire Congregation' ? `Attention ${group}: ` : '';
    const suffix = scheduleBits.length > 0 ? ` (${scheduleBits.join(' · ')})` : '';
    return `${prefix}${cleaned || `${title} is scheduled for ${dateText}.`}${suffix}`.trim();
  };

  const evaluateAnnouncementChunk = (chunk: string): boolean => {
    if (chunk.length < 22) return false;
    if (!IMPLICIT_ANNOUNCEMENT_CUE_REGEX.test(chunk)) return false;
    if (/^(?:turn|open|read)\s+(?:your\s+bibles?\s+)?to\s+/i.test(chunk)) return false;
    const hasChurchEventOrGroup =
      /\b(?:choir|youth|men'?s|women'?s|workers?|ushers?|teens?|children|singles?|couples?|meeting|rehearsal|practice|fellowship|breakfast|dinner|retreat|conference|vigil|outreach|thanksgiving|communion|baptism|dedication|fasting|crusade|convention|harvest|revival|seminar|workshop|midweek|bible\s+study|cell\s+meeting|registration|sign\s+up|announcement|notice|service)\b/i.test(
        chunk
      );
    const hasTimeOrReminder =
      /\b(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|tomorrow|next\s+week|this\s+week|\d{1,2}(?::\d{2})?\s*(?:am|pm)|moved\s+to|rescheduled|closes|deadline|remind|don'?t\s+forget|do\s+not\s+forget|remember|before\s+we\s+close|announcement|venue|hall|annex|sanctuary|auditorium|zoom)\b/i.test(
        chunk
      );
    if (!hasChurchEventOrGroup || !hasTimeOrReminder) return false;
    if (isNearDuplicate(chunk, seenExcerpts)) return false;
    seenExcerpts.push(chunk);

    const dateText = extractDate(chunk);
    const timeText = extractTime(chunk);
    const venue = extractVenue(chunk);
    const targetGroup = extractGroup(chunk);
    const title = inferTitle(chunk, targetGroup);
    const isImplicit = !EXPLICIT_ANNOUNCEMENT_HEADER_REGEX.test(chunk);
    const draftCopy = draftCleanAnnouncementCopy(chunk, title, dateText, timeText, venue, targetGroup);

    rawAnnCandidates.push({
      title,
      draftCopy,
      dateText,
      timeText,
      venue,
      organizer: targetGroup === 'Entire Congregation' ? 'Church Office' : targetGroup,
      targetGroup,
      isImplicit,
      confidence: isImplicit ? 0.84 : 0.93,
      sourceExcerpt: chunk.slice(0, 240),
    });
    return true;
  };

  // Pass 1: Scan individual lines first (so a sermon line never pollutes an adjacent announcement line)
  const matchedLineIndices = new Set<number>();
  for (let i = 0; i < fullTexts.length; i++) {
    if (evaluateAnnouncementChunk(fullTexts[i])) {
      matchedLineIndices.add(i);
    }
  }
  // Pass 2: Scan adjacent short pairs ONLY where neither line already matched solo (for split 2-part announcements)
  for (let i = 0; i + 1 < fullTexts.length; i++) {
    if (matchedLineIndices.has(i) || matchedLineIndices.has(i + 1)) continue;
    if (fullTexts[i].length < 130 && fullTexts[i + 1].length < 130) {
      evaluateAnnouncementChunk(`${fullTexts[i]} ${fullTexts[i + 1]}`);
    }
  }

  // 2. Extractive Sermon Key Points & Summary (excluding logistics/announcement lines)
  const teachingSentences: Array<{ text: string; score: number }> = [];
  const annSnippetSet = seenExcerpts.map((e) => normalizeForDedup(e));

  for (const rawLine of fullTexts) {
    const parts = rawLine.split(/(?<=[.!?])\s+/).map((p) => p.trim());
    for (const part of parts) {
      const words = part.split(/\s+/).filter(Boolean);
      if (words.length < 7 || words.length > 42) continue;
      const norm = normalizeForDedup(part);
      if (annSnippetSet.some((a) => a && (a.includes(norm) || norm.includes(a)))) continue;

      let score = 0;
      if (/\b(?:point\s+(?:one|two|three|four|five|\d)|first|second|third|remember\s+this|understand\s+that|truth\s+is|key\s+is|lesson|established|must\s+be|never|always|purpose|calling|grace|faith|mercy|justice|sacrifice|covenant|kingdom|revelation|salvation|obedience|prayer|worship|love|jesus|christ|god|lord|spirit|bible|scripture)\b/i.test(part)) {
        score += 3;
      }
      if (/\b(?:because|therefore|means\s+that|is\s+not|is\s+the|will\s+not|cannot|when\s+you|if\s+you)\b/i.test(part)) {
        score += 2;
      }
      if (words.length >= 10 && words.length <= 26) score += 2;
      if (score >= 3) {
        teachingSentences.push({ text: polishSentence(part), score });
      }
    }
  }

  teachingSentences.sort((a, b) => b.score - a.score);
  const keyPoints: string[] = [];
  for (const cand of teachingSentences) {
    if (keyPoints.length >= 7) break;
    if (!isNearDuplicate(cand.text, keyPoints)) {
      keyPoints.push(cand.text);
    }
  }

  // Fallback if few sentences passed high score
  if (keyPoints.length === 0 && fullTexts.length > 0) {
    for (const line of fullTexts) {
      if (line.split(/\s+/).length >= 6 && !isNearDuplicate(line, keyPoints)) {
        keyPoints.push(polishSentence(line));
        if (keyPoints.length >= 4) break;
      }
    }
  }

  // Extract top recurring theological keywords for centralTheme
  const stopWords = new Set([
    'the','and','that','this','with','from','have','your','they','their','there','what','when','where','which','will','would','could','should','about','into','than','then','them','been','were','being','also','just','like','more','some','very','only','because','after','before','over','under','between','through','during','without','within','people','today','church','going','want','know','think','make','look','come','take','give','said','says','tell','told','here','every','many','much','such','must','need','does','dont','cant','wont','lets','okay','amen','chapter','verse','verses','book','open','turn','read','word','words','bible','scripture',
  ]);
  const freq = new Map<string, number>();
  for (const line of fullTexts) {
    const words = line.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/);
    for (const w of words) {
      if (w.length < 4 || stopWords.has(w)) continue;
      freq.set(w, (freq.get(w) || 0) + 1);
    }
  }
  const topTerms = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));

  const centralTheme =
    topTerms.length >= 2
      ? `${topTerms.slice(0, 3).join(', ')} in the Word`
      : session.title || 'Live Sermon Message';

  const summary =
    keyPoints.length > 0
      ? `Based on ${lines.length} saved transcript lines, the message centers on ${centralTheme.toLowerCase()}. ${keyPoints
          .slice(0, 2)
          .join(' ')}`
      : lines.length > 0
      ? `Captured ${lines.length} transcript lines (${session.wordCount} words) from ${session.speaker}.`
      : 'No saved transcript text yet. Start listening to automatically save and analyze the service transcript.';

  const draftedAnnouncements = convertToAnnouncementItems(rawAnnCandidates, session.id);

  return {
    analyzedAt: now,
    engineUsed: 'Offline Local Analyst (Extractive + Implicit Announcement Engine)',
    lineCountAnalyzed: lines.length,
    summary,
    centralTheme,
    keyPoints,
    draftedAnnouncements,
  };
}

async function tryOllamaTranscriptAnalysis(
  session: SavedTranscriptSession,
  transcriptBlock: string
): Promise<SavedTranscriptAnalysis | null> {
  const ollamaUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const ollamaModel = process.env.OLLAMA_MODEL || 'llama3.2';

  try {
    const resp = await fetch(`${ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        model: ollamaModel,
        stream: false,
        format: 'json',
        messages: [
          { role: 'system', content: DEDICATED_ANALYST_SYSTEM_INSTRUCTION },
          {
            role: 'user',
            content: `Analyze this saved church service transcript and return JSON with keys: centralTheme (string), summary (string), keyPoints (string[]), announcements (array of {title, draftCopy, dateText, timeText, venue, organizer, targetGroup, isImplicit, confidence, sourceExcerpt}).\n\nTRANSCRIPT:\n${transcriptBlock}`,
          },
        ],
      }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { message?: { content?: string } };
    const raw = (data.message?.content || '').trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AnalystAiJsonOutput;
    return {
      analyzedAt: new Date().toISOString(),
      engineUsed: `Local Offline AI (Ollama · ${ollamaModel})`,
      lineCountAnalyzed: session.lines.length,
      summary: (parsed.summary || '').trim() || 'Summary generated from saved transcript.',
      centralTheme: (parsed.centralTheme || '').trim() || session.title,
      keyPoints: Array.isArray(parsed.keyPoints)
        ? parsed.keyPoints.map((k) => String(k).trim()).filter(Boolean).slice(0, 12)
        : [],
      draftedAnnouncements: convertToAnnouncementItems(parsed.announcements, session.id),
    };
  } catch {
    return null;
  }
}

async function tryGeminiTranscriptAnalysis(
  session: SavedTranscriptSession,
  transcriptBlock: string
): Promise<SavedTranscriptAnalysis | null> {
  if (!isGeminiConfigured()) return null;

  try {
    const interaction = await withTimeout(
      ai.interactions.create(
        {
          model: 'gemini-helium',
          system_instruction: DEDICATED_ANALYST_SYSTEM_INSTRUCTION,
          input: `Service Session: "${session.title}" | Speaker: ${session.speaker} | Date: ${session.serviceDate} | Total Saved Lines: ${session.lines.length}

FULL SAVED TRANSCRIPTION LOG:
${transcriptBlock}

Produce:
1. centralTheme & executive summary of the message.
2. keyPoints: crisp, standalone sermon takeaways.
3. announcements: EVERY explicit OR implicit church announcement, schedule reminder, meeting, rehearsal, fasting/prayer week, or event mentioned anywhere in the transcript, drafted into warm, ready-to-project announcement copy.`,
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: ANALYST_JSON_SCHEMA,
          },
        },
        { timeout: 18_000 }
      ),
      20_000,
      'Dedicated transcript summary & implicit announcement AI'
    );

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as AnalystAiJsonOutput;
    return {
      analyzedAt: new Date().toISOString(),
      engineUsed: 'Gemini Dedicated Analyst (gemini-helium)',
      lineCountAnalyzed: session.lines.length,
      summary: (parsed.summary || '').trim() || 'Summary generated from saved transcript.',
      centralTheme: (parsed.centralTheme || '').trim() || session.title,
      keyPoints: Array.isArray(parsed.keyPoints)
        ? parsed.keyPoints.map((k) => String(k).trim()).filter(Boolean).slice(0, 12)
        : [],
      draftedAnnouncements: convertToAnnouncementItems(parsed.announcements, session.id),
    };
  } catch {
    return null;
  }
}

async function tryOpenAiTranscriptAnalysis(
  session: SavedTranscriptSession,
  transcriptBlock: string
): Promise<SavedTranscriptAnalysis | null> {
  if (!isOpenAIConfigured()) return null;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  try {
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(18_000),
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: DEDICATED_ANALYST_SYSTEM_INSTRUCTION },
          {
            role: 'user',
            content: `Return JSON with keys centralTheme, summary, keyPoints (string[]), announcements (array of {title, draftCopy, dateText, timeText, venue, organizer, targetGroup, isImplicit, confidence, sourceExcerpt}).\n\nSAVED TRANSCRIPT:\n${transcriptBlock}`,
          },
        ],
      }),
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = (json.choices?.[0]?.message?.content || '').trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AnalystAiJsonOutput;
    return {
      analyzedAt: new Date().toISOString(),
      engineUsed: 'OpenAI Dedicated Analyst (gpt-4o-mini)',
      lineCountAnalyzed: session.lines.length,
      summary: (parsed.summary || '').trim() || 'Summary generated from saved transcript.',
      centralTheme: (parsed.centralTheme || '').trim() || session.title,
      keyPoints: Array.isArray(parsed.keyPoints)
        ? parsed.keyPoints.map((k) => String(k).trim()).filter(Boolean).slice(0, 12)
        : [],
      draftedAnnouncements: convertToAnnouncementItems(parsed.announcements, session.id),
    };
  } catch {
    return null;
  }
}

/**
 * Main entry point for the Dedicated Summary, Key Points & Implicit Announcement AI.
 * Supports:
 * - 'auto': tries Online API (Gemini -> OpenAI) and seamlessly falls back to Offline Local AI (Ollama -> Extractive/Implicit NLP).
 * - 'online': tries Online API (Gemini -> OpenAI) and returns an explicit error if online API is unavailable.
 * - 'offline': runs 100% locally (Ollama if running -> Deterministic Extractive & Implicit Church Announcement AI).
 */
export async function analyzeSavedTranscriptSession(
  session: SavedTranscriptSession,
  mode: TranscriptAnalystMode = 'auto'
): Promise<{ ok: true; analysis: SavedTranscriptAnalysis } | { ok: false; error: string }> {
  if (!session.lines || session.lines.length === 0) {
    return {
      ok: true,
      analysis: {
        analyzedAt: new Date().toISOString(),
        engineUsed: mode === 'offline' ? 'Offline Local Analyst' : 'Dedicated Transcript Analyst',
        lineCountAnalyzed: 0,
        summary: 'No saved transcript lines yet. Start live listening to capture and analyze the service.',
        centralTheme: session.title || 'Live Service',
        keyPoints: [],
        draftedAnnouncements: [],
      },
    };
  }

  const transcriptBlock = buildTranscriptBlock(session.lines);

  if (mode === 'offline') {
    const ollama = await tryOllamaTranscriptAnalysis(session, transcriptBlock);
    if (ollama) return { ok: true, analysis: ollama };
    return { ok: true, analysis: runOfflineTranscriptAnalysis(session) };
  }

  // Online API path (for both 'online' and 'auto')
  const gemini = await tryGeminiTranscriptAnalysis(session, transcriptBlock);
  if (gemini) {
    // Also merge any high-confidence local implicit announcement missed by online pass if empty
    if (gemini.draftedAnnouncements.length === 0) {
      const localCheck = runOfflineTranscriptAnalysis(session);
      if (localCheck.draftedAnnouncements.length > 0) {
        gemini.draftedAnnouncements = localCheck.draftedAnnouncements;
      }
    }
    return { ok: true, analysis: gemini };
  }

  const openai = await tryOpenAiTranscriptAnalysis(session, transcriptBlock);
  if (openai) return { ok: true, analysis: openai };

  if (mode === 'online') {
    return {
      ok: false,
      error:
        'Online AI API is currently unavailable or not configured. Switch the Analyst AI mode to Auto or Offline Local to summarize and draft announcements locally.',
    };
  }

  // Auto mode seamlessly fails over to Offline Local AI
  const ollama = await tryOllamaTranscriptAnalysis(session, transcriptBlock);
  if (ollama) return { ok: true, analysis: ollama };
  return { ok: true, analysis: runOfflineTranscriptAnalysis(session) };
}
