import type {
  AnnouncementItem,
  SavedTranscriptAnalysis,
  SavedTranscriptLine,
  SavedTranscriptSession,
  SermonPunchline,
  TranscriptAnalystMode,
} from '../shared/types.ts';
import { ai, isGeminiConfigured, isOpenAIConfigured } from './aiClient.ts';
import { withTimeout } from './aiProviders.ts';
import { agentEventBus } from './agentEventBus.ts';
import { invokeUniversalText } from './universalAiAdapters.ts';

interface AnalystAiJsonOutput {
  centralTheme?: string;
  summary?: string;
  keyPoints?: string[];
  punchlines?: Array<{
    exactQuote: string;
    cleanedCaption?: string;
    elapsedFormatted?: string;
    confidence?: number;
    associatedScripture?: string;
  }>;
  announcements?: Array<{
    title: string;
    broadcastTitle?: string;
    draftCopy: string;
    dateText?: string;
    rawDatePhrase?: string;
    timeText?: string;
    venue?: string;
    organizer?: string;
    targetGroup?: string;
    registrationDeadline?: string;
    contactName?: string;
    phoneNumber?: string;
    accountDetails?: string;
    emailAddress?: string;
    isImplicit?: boolean;
    confidence?: number;
    uncertainFields?: string[];
    sourceExcerpt?: string;
  }>;
}

const IMPLICIT_ANNOUNCEMENT_CUE_REGEX =
  /\b(?:next\s+(?:sunday|week|saturday|friday|thursday|wednesday|tuesday|monday|month)|this\s+(?:sunday|saturday|friday|thursday|wednesday|tuesday|monday|evening|afternoon|week)|tomorrow|on\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|by\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)|(?:choir|youth|men'?s|women'?s|workers?|ushers?|teens?|children|singles?|couples?|elders?|deacons?|leaders?|pastors?|prayer\s+band|media\s+team|evangelism|protocol|welfare|sanitation)\s+(?:meeting|rehearsal|practice|fellowship|breakfast|dinner|retreat|conference|hangout|vigil|outreach|class|training|notice)|(?:don'?t\s+forget|do\s+not\s+forget|remember\s+(?:to|that|our|we)|remind\s+(?:the|everyone|our)|before\s+(?:we\s+close|we\s+share\s+the\s+grace|i\s+forget|you\s+leave)|please\s+(?:note|be\s+informed|be\s+reminded|wait\s+behind|stay\s+back)|kindly\s+(?:note|be\s+informed|take\s+note|wait\s+behind)|take\s+note|this\s+is\s+to\s+(?:inform|announce|remind|notify)|we\s+(?:want|wish|are\s+(?:pleased|happy|glad)|gladly|regret)\s+to\s+(?:announce|inform|notify|invite)|attention\s+(?:please|everyone|all|members)|moved\s+to|rescheduled|postponed|cancell?ed|registration\s+(?:closes|ends|opens|is\s+open|starts)|sign\s+up|(?:forms?|tickets?|books?|t-?shirts?|devotionals?)\s+(?:are|is)\s+(?:now\s+)?available|welcome\s+desk|information\s+desk|church\s+office|secretariat|lost\s+and\s+found|church\s+bus(?:es)?|dress\s+code|colou?r\s+of\s+the\s+day|wedding|weddings|holy\s+matrimony|marriage\s+banns?|wedding\s+banns?|solemnization|(?:first|second|third|1st|2nd|3rd)\s+(?:calling|reading)|cordially\s+invites?|invites?\s+(?:the\s+)?(?:entire\s+)?church|everyone\s+is\s+invited|reception\s+follows|thanksgiving\s+(?:service|celebration)|communion\s+service|holy\s+communion|baptism|child\s+dedication|baby\s+dedication|naming\s+ceremony|funeral|burial|service\s+of\s+songs|wake\s*keep|memorial\s+service|celebration\s+of\s+life|condolence|bereavement|passed\s+away|called\s+to\s+glory|night\s+vigil|fasting\s+and\s+prayer|prayer\s+and\s+fasting|crusade|convention|harvest|revival|seminar|workshop|outreach|midweek\s+service|bible\s+study|digging\s+deep|cell\s+meeting|house\s+fellowship|membership\s+class|believers?'?\s+class|announcement|announcements|church\s+notices?|weekly\s+notices?|parish\s+notices?|special\s+notice|important\s+notice|notice|notices|intimations?|bulletin|family\s+news)|account\s+(?:number|no\.?|name|details?)|bank\s+(?:account|details?|transfer)|zelle|cash\s*app|venmo|paypal|paybill|m-?pesa|gtbank|zenith|access\s+bank|first\s+bank|uba|opay|palmpay|kuda|moniepoint|@[a-z0-9.-]+\.[a-z]{2,}|(?:\+?\d[\d\s\-()]{7,16}\d)|(?:please\s+|kindly\s+)?(?:see|contact|call|meet)\s+(?:pastor|brother|sister|deacon|deaconess|elder|mr\.?|mrs\.?|miss|dr\.?))\b/i;

const EXPLICIT_ANNOUNCEMENT_HEADER_REGEX =
  /\b(?:announcement|announcements|church\s+notices?|weekly\s+notices?|parish\s+notices?|special\s+notices?|important\s+notices?|notice|notices|intimations?|bulletin|family\s+news|for\s+our\s+(?:announcements|notices)|listen\s+to\s+(?:these|the\s+following)\s+(?:announcements|notices)|marriage\s+banns?|wedding\s+banns?)\b/i;

const PUNCHLINE_SIGNAL_REGEX =
  /\b(?:write\s+this\s+down|hear\s+me\s+well|listen\s+to\s+me|never\s+forget|remember\s+this|your\s+(?:faith|grace|destiny|purpose|praise|worship|obedience|prayer|season|breakthrough|testimony|delay|trial|valley|storm)|god\s+(?:never|always|does\s+not|will\s+not|is\s+not)|faith\s+(?:is\s+not|does\s+not|never|always)|grace\s+(?:is\s+not|does\s+not|never|always)|delay\s+is\s+not\s+denial|what\s+god\s+starts|when\s+god\s+speaks|if\s+god\s+said\s+it|don'?t\s+let\s+your|stop\s+begging\s+for|you\s+cannot\s+(?:carry|walk|enter|receive))\b/i;

export function hasPotentialChurchAnnouncementSignal(text: string): boolean {
  if (!text || text.trim().length < 18) return false;
  return IMPLICIT_ANNOUNCEMENT_CUE_REGEX.test(text);
}

const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/**
 * Resolves relative calendar phrases like "next Wednesday", "this Saturday", or "tomorrow"
 * against the active service date (e.g. "2026-12-20").
 */
export function resolveRelativeChurchDate(rawPhrase: string, baseDateIso?: string): {
  resolvedDate: string;
  wasRelative: boolean;
} {
  const phrase = (rawPhrase || '').trim();
  if (!phrase || phrase.toLowerCase() === 'upcoming') {
    return { resolvedDate: phrase || 'Upcoming', wasRelative: false };
  }

  const base = baseDateIso ? new Date(`${baseDateIso.slice(0, 10)}T12:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) {
    return { resolvedDate: phrase, wasRelative: false };
  }

  const fmt = (d: Date) =>
    d.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });

  const lower = phrase.toLowerCase();
  if (lower === 'today') {
    return { resolvedDate: fmt(base), wasRelative: true };
  }
  if (lower === 'tomorrow') {
    const d = new Date(base);
    d.setDate(d.getDate() + 1);
    return { resolvedDate: fmt(d), wasRelative: true };
  }

  const relMatch = lower.match(/\b(this|next|on)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (relMatch) {
    const qualifier = relMatch[1] || '';
    const targetDay = WEEKDAY_NAMES.indexOf(relMatch[2]);
    if (targetDay >= 0) {
      const currentDay = base.getDay();
      let delta = (targetDay - currentDay + 7) % 7;
      if (delta === 0) delta = 7;
      if (qualifier === 'next' && delta <= 2 && targetDay !== currentDay) {
        delta += 7;
      }
      const d = new Date(base);
      d.setDate(d.getDate() + delta);
      return { resolvedDate: fmt(d), wasRelative: true };
    }
  }

  return { resolvedDate: phrase, wasRelative: false };
}

function buildBroadcastAnnouncementTitle(title: string, dateText: string, timeText: string): string {
  const cleanTitle = title.trim().toUpperCase();
  const parts: string[] = [cleanTitle];
  const schedule: string[] = [];
  if (dateText && dateText.toLowerCase() !== 'upcoming') {
    schedule.push(dateText.toUpperCase());
  }
  if (timeText && timeText.toLowerCase() !== 'tba') {
    schedule.push(timeText.toUpperCase());
  }
  if (schedule.length > 0) {
    parts.push(schedule.join(', '));
  }
  return parts.join(' — ');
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

function stripSummaryMetaPrefix(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(
      /^(?:based\s+on|from)\s+(?:the\s+)?(?:\d+\s+)?(?:saved\s+)?(?:service\s+)?transcript(?:\s+lines?|\s+log)?[,:\s-]*/i,
      ''
    )
    .trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function buildTranscriptBlock(lines: SavedTranscriptLine[], maxChars = 24000): string {
  const formatted = lines.map((l) => {
    const ts = l.elapsedFormatted || (l.timestamp ? `[${l.timestamp.slice(11, 19)}]` : '[00:00:00]');
    const txt = (l.correctedText || l.text || '').trim();
    return `${ts} (${l.channel}) ${txt}`;
  });
  const joined = formatted.join('\n');
  if (joined.length <= maxChars) return joined;
  const headChars = Math.floor(maxChars * 0.25);
  const tailChars = maxChars - headChars;
  return `${joined.slice(0, headChars)}\n...[earlier middle section omitted]...\n${joined.slice(-tailChars)}`;
}

const DEDICATED_ANALYST_SYSTEM_INSTRUCTION = `You are Agent 3 of GLORYFLOW AI — a dedicated Church Sermon Intelligence Analyst, Pastor's Punchline Curator, and Contextual Church Announcement Extractor.
You operate strictly on the SAVED TIMESTAMPED TRANSCRIPTION LOG of a church service. You run asynchronously in the background and never interfere with live scripture projection.

YOUR THREE PRIMARY MISSIONS:
1. SERMON SUMMARY & KEY POINTS (STRUCTURED OUTLINE):
   - centralTheme: A concise 4–12 word overarching sermon theme/title.
   - summary: A crisp, well-written 2–4 sentence running summary of the message so far. Write the summary directly without any meta-preface (never begin with "Based on X saved transcript lines", "Based on the transcript", or similar filler).
   - keyPoints: 4–10 clear, chronological, congregation-ready sermon outline points (each 8–26 words, faithful to what the speaker taught, zero duplicate points).

2. PASTOR'S PUNCHLINES & QUOTABLE DECLARATIONS:
   - Extract 1–6 memorable, high-impact, quotable declarations directly spoken by the pastor (e.g., spiritual principles, crisp aphorisms, bold declarations).
   - For each punchline return:
     * exactQuote: The exact faithful wording from the transcript (DO NOT fabricate quotes!).
     * cleanedCaption: Slightly polished broadcast-ready caption (preserving exact meaning and voice).
     * elapsedFormatted: The [HH:MM:SS] timestamp from the transcript line where it appeared.
     * confidence: 0.70–0.99 faithfulness score.
     * associatedScripture: Optional Bible reference if tied to one.

3. ALL CHURCH ANNOUNCEMENTS & CHURCH NOTICES — ZERO MISSED (CRITICAL):
   - NEVER limit announcements to contact details! Capture EVERY announcement and church notice spoken in any form (cue words, short phrases, implicit reminders, OR full multi-sentence paragraphs):
     * Weddings, marriage banns (1st/2nd/3rd calling), solemnization of holy matrimony, engagements, reception details, wedding anniversaries
     * Child/baby dedications, naming ceremonies, water baptisms, thanksgiving celebrations, birthdays, graduations
     * Memorial services, funerals, burials, service of songs, condolences, bereavement notices
     * Meetings, choir rehearsals, youth/men/women/workers/ushers/children/singles/couples fellowships, midweek services, Bible study, night vigils, fasting & prayer, holy communion, conferences, retreats, revivals, crusades, outreach, welfare/charity drives
     * Schedule changes, postponements, cancellations, new venues/times, registration deadlines, forms/books/tickets available, membership/believers classes, church bus/transport, dress code, lost & found, parking/vehicle notices
     * Personal callouts, contact names, phone numbers, bank/giving account details, and email addresses (preserve exact names, phone numbers, account numbers/banks, and emails verbatim!)
   - Detect announcements EVEN WHEN the speaker never says the word "announcement" or "notice".
   - For EVERY detected announcement or church notice:
     * title: Concise, specific headline (e.g., "Wedding Announcement — Bro. Daniel & Sis. Grace", "Midweek Communion Service", "Church Giving Account Details", "Memorial & Condolence Notice").
     * broadcastTitle: Clean uppercase broadcast title (e.g., "WEDDING ANNOUNCEMENT — SATURDAY, 10:00 AM").
     * draftCopy: Warm, polished 1–3 sentence ready-to-project church notice copy preserving ALL key facts (couple names, dates, times, venues, exact phone numbers, account numbers, and emails).
     * dateText & rawDatePhrase: Date mentioned in speech.
     * timeText, venue, targetGroup, organizer, registrationDeadline, contactName, phoneNumber, accountDetails, emailAddress.
     * uncertainFields: Array of field names (e.g. ["time", "venue"]) that were missing or unclear in speech.
     * isImplicit: true if mentioned casually/indirectly without an explicit announcement/notice header.
     * confidence: 0.65–0.99.
     * sourceExcerpt: Exact short quote from transcript.
   - NEVER invent fake announcements and NEVER treat Bible stories as church announcements!`;

const ANALYST_JSON_SCHEMA = {
  type: 'object',
  properties: {
    centralTheme: { type: 'string' },
    summary: { type: 'string' },
    keyPoints: {
      type: 'array',
      items: { type: 'string' },
    },
    punchlines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          exactQuote: { type: 'string' },
          cleanedCaption: { type: 'string' },
          elapsedFormatted: { type: 'string' },
          confidence: { type: 'number' },
          associatedScripture: { type: 'string' },
        },
        required: ['exactQuote'],
      },
    },
    announcements: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          broadcastTitle: { type: 'string' },
          draftCopy: { type: 'string' },
          dateText: { type: 'string' },
          rawDatePhrase: { type: 'string' },
          timeText: { type: 'string' },
          venue: { type: 'string' },
          organizer: { type: 'string' },
          targetGroup: { type: 'string' },
          registrationDeadline: { type: 'string' },
          contactName: { type: 'string' },
          phoneNumber: { type: 'string' },
          accountDetails: { type: 'string' },
          emailAddress: { type: 'string' },
          isImplicit: { type: 'boolean' },
          confidence: { type: 'number' },
          uncertainFields: { type: 'array', items: { type: 'string' } },
          sourceExcerpt: { type: 'string' },
        },
        required: ['title', 'draftCopy'],
      },
    },
  },
  required: ['summary', 'keyPoints', 'announcements'],
};

function convertToPunchlines(rawList: AnalystAiJsonOutput['punchlines']): SermonPunchline[] {
  if (!Array.isArray(rawList)) return [];
  const now = new Date().toISOString();
  const out: SermonPunchline[] = [];
  const seen: string[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    const exactQuote = (item?.exactQuote || '').trim();
    if (!exactQuote || exactQuote.split(/\s+/).length < 5) continue;
    if (isNearDuplicate(exactQuote, seen)) continue;
    seen.push(exactQuote);
    const cleanedCaption = polishSentence(item.cleanedCaption || exactQuote);
    out.push({
      id: `punch-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      exactQuote,
      cleanedCaption,
      timestamp: now,
      elapsedFormatted: (item.elapsedFormatted || '').trim() || agentEventBus.getElapsedFormatted(),
      confidence:
        typeof item.confidence === 'number' && Number.isFinite(item.confidence)
          ? Math.max(0.6, Math.min(0.99, Number(item.confidence.toFixed(2))))
          : 0.88,
      associatedScripture: (item.associatedScripture || '').trim() || undefined,
      status: 'detected',
    });
  }
  return out.slice(0, 12);
}

function convertToAnnouncementItems(
  rawList: AnalystAiJsonOutput['announcements'],
  sessionId: string,
  serviceDate?: string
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

    const rawDatePhrase = (item.rawDatePhrase || item.dateText || '').trim() || 'Upcoming';
    const { resolvedDate } = resolveRelativeChurchDate(rawDatePhrase, serviceDate);
    const timeText = (item.timeText || '').trim() || 'TBA';
    const venue = (item.venue || '').trim() || 'Main Sanctuary';

    const uncertainFields: string[] = Array.isArray(item.uncertainFields)
      ? item.uncertainFields.map((u) => String(u).trim()).filter(Boolean)
      : [];
    if (resolvedDate === 'Upcoming' && !uncertainFields.includes('date')) uncertainFields.push('date');
    if (timeText === 'TBA' && !uncertainFields.includes('time')) uncertainFields.push('time');

    const broadcastTitle =
      (item.broadcastTitle || '').trim() || buildBroadcastAnnouncementTitle(title, resolvedDate, timeText);

    out.push({
      id: `ann-ai-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      title,
      broadcastTitle,
      dateText: resolvedDate,
      rawDatePhrase,
      resolvedDate,
      timeText,
      venue,
      organizer: (item.organizer || '').trim() || 'Church Office',
      targetGroup: (item.targetGroup || '').trim() || 'Entire Congregation',
      registrationDeadline: (item.registrationDeadline || '').trim() || undefined,
      contactName: (item.contactName || '').trim() || undefined,
      phoneNumber: (item.phoneNumber || '').trim() || undefined,
      accountDetails: (item.accountDetails || '').trim() || undefined,
      emailAddress: (item.emailAddress || '').trim() || undefined,
      summary: draftCopy,
      draftCopy,
      rawTranscript: (item.sourceExcerpt || draftCopy).trim(),
      sourceExcerpt: (item.sourceExcerpt || '').trim() || undefined,
      isImplicit: typeof item.isImplicit === 'boolean' ? item.isImplicit : true,
      confidence:
        typeof item.confidence === 'number' && Number.isFinite(item.confidence)
          ? Math.max(0.5, Math.min(0.99, Number(item.confidence.toFixed(2))))
          : 0.85,
      uncertainFields: uncertainFields.length > 0 ? uncertainFields : undefined,
      elapsedFormatted: agentEventBus.getElapsedFormatted(),
      sessionId,
      status: 'detected',
      createdAt: now,
    });
  }
  return out;
}

/**
 * Zero-weight deterministic offline extractive summarizer, punchline detector,
 * and contextual church announcement drafter (zero external processes or APIs).
 */
export function runOfflineTranscriptAnalysis(
  session: SavedTranscriptSession
): SavedTranscriptAnalysis {
  const now = new Date().toISOString();
  const lines = session.lines || [];
  const fullTexts = lines
    .map((l) => (l.correctedText || l.text || '').trim())
    .filter((t) => t.length > 0);

  // 1. Extract Implicit & Explicit Church Announcements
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
    if (/\b(?:marriage\s+banns?|wedding\s+banns?|banns?\s+of\s+marriage|(?:first|second|third|1st|2nd|3rd)\s+(?:calling|reading))\b/i.test(s)) return 'Wedding Banns Notice';
    if (/\b(?:wedding|holy\s+matrimony|solemnization|traditional\s+marriage|engagement\s+ceremony|bridal\s+shower)\b/i.test(s)) {
      return /\banniversary\b/i.test(s) ? 'Wedding Anniversary Notice' : 'Wedding Announcement';
    }
    if (/\b(?:funeral|burial|service\s+of\s+songs|wake\s*keep|memorial\s+service|celebration\s+of\s+life|condolence|bereavement|passed\s+away|called\s+to\s+glory)\b/i.test(s)) return 'Memorial & Condolence Notice';
    if (/\b(?:lost\s+and\s+found|(?:was|has\s+been)\s+found)\b/i.test(s)) return 'Lost & Found Notice';
    if (/\b(?:church\s+bus(?:es)?|buses?\s+(?:will\s+)?(?:leave|depart))\b/i.test(s)) return 'Church Transport Notice';
    if (/\bchoir\b.{0,25}\b(?:rehearsal|practice)\b/i.test(s)) return 'Choir Rehearsal Notice';
    if (/\bfasting\s+and\s+prayer|prayer\s+and\s+fasting\b/i.test(s)) return 'Fasting & Prayer Program';
    if (/\bnight\s+vigil|vigil\b/i.test(s)) return 'Church Night Vigil';
    if (/\bthanksgiving\b/i.test(s)) return 'Thanksgiving Service';
    if (/\bmidweek\s+communion|holy\s+communion|communion\b/i.test(s)) return 'Holy Communion Service';
    if (/\bbaptism\b/i.test(s)) return 'Water Baptism Service';
    if (/\b(?:child|baby)\s+dedication|naming\s+ceremony\b/i.test(s)) return 'Child Dedication Notice';
    if (/\bmarriage\s+seminar|couples?\s+(?:seminar|conference|dinner)\b/i.test(s)) return 'Marriage & Couples Seminar';
    if (/\bbreakfast\b/i.test(s)) return `${group} Breakfast`;
    if (/\b(?:outreach|evangelism|crusade)\b/i.test(s)) return 'Evangelism & Community Outreach';
    if (/\b(?:retreat|camp|conference|convention|revival|summit)\b/i.test(s)) {
      const ev = s.match(/\b([a-z]+\s+)?(retreat|camp|conference|convention|revival|summit|seminar|workshop)\b/i);
      return ev ? ev[0].replace(/\b\w/g, (c) => c.toUpperCase()) : 'Special Church Program';
    }
    if (/\b(?:midweek\s+service|bible\s+study|digging\s+deep|prayer\s+meeting|cell\s+meeting|house\s+fellowship)\b/i.test(s)) {
      const ev = s.match(/\b(midweek\s+service|bible\s+study|digging\s+deep|prayer\s+meeting|cell\s+meeting|house\s+fellowship)\b/i);
      return ev ? ev[0].replace(/\b\w/g, (c) => c.toUpperCase()) : 'Midweek Fellowship';
    }
    if (/\bregistration\b/i.test(s)) return 'Event Registration Notice';
    if (/\bmeeting\b/i.test(s) && group !== 'Entire Congregation') return `${group} Meeting`;
    if (/\b(?:moved\s+to|rescheduled|postponed|cancell?ed)\b/i.test(s)) return `${group} Schedule Update`;
    if (/\b(?:account\s+(?:number|no\.?|details?)|bank\s+(?:account|details?|transfer))\b/i.test(s)) return 'Church Account Details';
    return `${group === 'Entire Congregation' ? 'Church' : group} Notice`;
  };

  const draftCleanAnnouncementCopy = (
    raw: string,
    title: string,
    dateText: string,
    timeText: string,
    venue: string,
    group: string
  ): string => {
    let cleaned = raw.trim();
    const openerPatterns = [
      /^(?:oh\s*,?\s*|well\s*,?\s*|and\s+|also\s+|by\s+the\s+way\s*,?\s*|just\s+quickly\s*,?\s*|quickly\s*,?\s*)/i,
      /^(?:before\s+(?:we\s+close|we\s+go|we\s+share\s+the\s+grace|i\s+forget|you\s+leave|we\s+wrap\s+up)\s*,?\s*)/i,
      /^(?:please\s+)?(?:don'?t\s+forget\s+(?:that\s+)?|do\s+not\s+forget\s+(?:that\s+)?|remember\s+(?:that\s+)?|remind\s+(?:the\s+[a-z]+\s+|everyone\s+|our\s+[a-z]+\s+)?(?:that\s+)?|tell\s+(?:the\s+[a-z]+\s+|everyone\s+)?(?:that\s+)?|just\s+a\s+quick\s+reminder\s+(?:that\s+)?|let\s+me\s+remind\s+(?:you|us)\s+(?:that\s+)?|please\s+(?:take\s+)?note\s+(?:that\s+)?|kindly\s+(?:take\s+)?note\s+(?:that\s+)?)/i,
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
    if (chunk.length < 20 || chunk.length > 1600) return false;
    if (!IMPLICIT_ANNOUNCEMENT_CUE_REGEX.test(chunk)) return false;
    if (/^(?:turn|open|read)\s+(?:your\s+bibles?\s+)?to\s+/i.test(chunk)) return false;
    const hasStrongStandaloneNotice =
      /\b(?:announcement|announcements|church\s+notices?|weekly\s+notices?|parish\s+notices?|special\s+notice|important\s+notice|notice\s+to|intimations?|bulletin|family\s+news|wedding|weddings|holy\s+matrimony|marriage\s+banns?|wedding\s+banns?|solemnization|cordially\s+invites?|everyone\s+is\s+invited|child\s+dedication|baby\s+dedication|naming\s+ceremony|funeral|burial|service\s+of\s+songs|wake\s*keep|memorial\s+service|celebration\s+of\s+life|condolence|bereavement|passed\s+away|called\s+to\s+glory|lost\s+and\s+found|church\s+bus(?:es)?|postponed|rescheduled|cancell?ed|(?:forms?|tickets?|books?|t-?shirts?|devotionals?)\s+(?:are|is)\s+(?:now\s+)?available|welcome\s+desk|information\s+desk|church\s+office|secretariat|we\s+(?:want|wish|are\s+(?:pleased|happy|glad)|gladly|regret)\s+to\s+(?:announce|inform|notify|invite)|this\s+is\s+to\s+(?:inform|announce|remind|notify)|please\s+be\s+(?:informed|reminded)|attention\s+(?:please|everyone|all))\b/i.test(
        chunk
      );
    const hasChurchEventOrGroup =
      /\b(?:choir|youth|men'?s|women'?s|workers?|ushers?|teens?|children|singles?|couples?|meeting|rehearsal|practice|fellowship|breakfast|dinner|retreat|conference|vigil|outreach|thanksgiving|communion|baptism|dedication|fasting|crusade|convention|harvest|revival|seminar|workshop|midweek|bible\s+study|digging\s+deep|cell\s+meeting|house\s+fellowship|membership\s+class|believers?'?\s+class|registration|sign\s+up|announcement|notice|notices|service)\b/i.test(
        chunk
      );
    const hasTimeOrReminder =
      /\b(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|tomorrow|today|next\s+week|this\s+week|next\s+month|\d{1,2}(?::\d{2})?\s*(?:am|pm)|moved\s+to|rescheduled|postponed|cancell?ed|closes|deadline|remind|don'?t\s+forget|do\s+not\s+forget|remember|before\s+we\s+close|after\s+service|wait\s+behind|stay\s+back|announcement|notice|venue|hall|annex|sanctuary|auditorium|zoom|online)\b/i.test(
        chunk
      );
    const hasContactOrAccountDetails =
      /\b(?:account\s+(?:number|no\.?|name|details?)|bank\s+(?:account|details?|transfer)|zelle|cash\s*app|venmo|paypal|paybill|m-?pesa|gtbank|zenith|access\s+bank|first\s+bank|uba|opay|palmpay|kuda|moniepoint|@[a-z0-9.-]+\.[a-z]{2,}|(?:\+?\d[\d\s\-()]{7,16}\d)|(?:please\s+|kindly\s+)?(?:see|contact|call|meet)\s+(?:pastor|brother|sister|deacon|deaconess|elder|mr\.?|mrs\.?|miss|dr\.?))\b/i.test(
        chunk
      );
    if (
      !hasStrongStandaloneNotice &&
      !hasContactOrAccountDetails &&
      (!hasChurchEventOrGroup || !hasTimeOrReminder)
    ) {
      return false;
    }
    if (isNearDuplicate(chunk, seenExcerpts)) return false;
    seenExcerpts.push(chunk);

    const rawDatePhrase = extractDate(chunk);
    const { resolvedDate } = resolveRelativeChurchDate(rawDatePhrase, session.serviceDate);
    const timeText = extractTime(chunk);
    const venue = extractVenue(chunk);
    const targetGroup = extractGroup(chunk);
    const title = inferTitle(chunk, targetGroup);
    const isImplicit = !EXPLICIT_ANNOUNCEMENT_HEADER_REGEX.test(chunk);
    const draftCopy = draftCleanAnnouncementCopy(chunk, title, resolvedDate, timeText, venue, targetGroup);

    rawAnnCandidates.push({
      title,
      broadcastTitle: buildBroadcastAnnouncementTitle(title, resolvedDate, timeText),
      draftCopy,
      dateText: resolvedDate,
      rawDatePhrase,
      timeText,
      venue,
      organizer: targetGroup === 'Entire Congregation' ? 'Church Office' : targetGroup,
      targetGroup,
      isImplicit,
      confidence: isImplicit ? 0.84 : 0.94,
      sourceExcerpt: chunk.slice(0, 480),
    });
    return true;
  };

  const matchedLineIndices = new Set<number>();
  for (let i = 0; i < fullTexts.length; i++) {
    if (evaluateAnnouncementChunk(fullTexts[i])) {
      matchedLineIndices.add(i);
    }
  }
  // Also evaluate 2-line and 3-line multi-sentence notice paragraphs
  for (let i = 0; i + 1 < fullTexts.length; i++) {
    if (matchedLineIndices.has(i) && matchedLineIndices.has(i + 1)) continue;
    const pair = `${fullTexts[i]} ${fullTexts[i + 1]}`;
    if (pair.length <= 1200 && evaluateAnnouncementChunk(pair)) {
      matchedLineIndices.add(i);
      matchedLineIndices.add(i + 1);
      continue;
    }
    if (i + 2 < fullTexts.length && !matchedLineIndices.has(i + 2)) {
      const triple = `${fullTexts[i]} ${fullTexts[i + 1]} ${fullTexts[i + 2]}`;
      if (triple.length <= 1500 && evaluateAnnouncementChunk(triple)) {
        matchedLineIndices.add(i);
        matchedLineIndices.add(i + 1);
        matchedLineIndices.add(i + 2);
      }
    }
  }

  // 2. Pastor's Punchlines & Quotable Declarations (exact wording + [HH:MM:SS])
  const punchlineCandidates: NonNullable<AnalystAiJsonOutput['punchlines']> = [];
  const annSnippetSet = seenExcerpts.map((e) => normalizeForDedup(e));

  for (const lineObj of lines) {
    const rawLine = (lineObj.correctedText || lineObj.text || '').trim();
    if (!rawLine) continue;
    const elapsed = lineObj.elapsedFormatted || `[${(lineObj.timestamp || '').slice(11, 19) || '00:00:00'}]`;
    const sentences = rawLine.split(/(?<=[.!?])\s+/).map((s) => s.trim());
    for (const sentence of sentences) {
      const words = sentence.split(/\s+/).filter(Boolean);
      if (words.length < 6 || words.length > 26) continue;
      const norm = normalizeForDedup(sentence);
      if (annSnippetSet.some((a) => a && (a.includes(norm) || norm.includes(a)))) continue;
      if (PUNCHLINE_SIGNAL_REGEX.test(sentence)) {
        punchlineCandidates.push({
          exactQuote: sentence,
          cleanedCaption: polishSentence(sentence),
          elapsedFormatted: elapsed,
          confidence: 0.86,
        });
      }
    }
  }

  // 3. Extractive Sermon Key Points & Summary
  const teachingSentences: Array<{ text: string; score: number }> = [];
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

  if (keyPoints.length === 0 && fullTexts.length > 0) {
    for (const line of fullTexts) {
      if (line.split(/\s+/).length >= 6 && !isNearDuplicate(line, keyPoints)) {
        keyPoints.push(polishSentence(line));
        if (keyPoints.length >= 4) break;
      }
    }
  }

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

  const fallbackExcerpt = fullTexts
    .slice(0, 2)
    .map((t) => polishSentence(t))
    .filter(Boolean)
    .join(' ');

  const summary =
    keyPoints.length > 0
      ? `The message centers on ${centralTheme.toLowerCase()}. ${keyPoints
          .slice(0, 2)
          .join(' ')}`
      : fallbackExcerpt
      ? fallbackExcerpt
      : 'Start listening to capture and summarize the service message.';

  const draftedAnnouncements = convertToAnnouncementItems(rawAnnCandidates, session.id, session.serviceDate);
  const punchlines = convertToPunchlines(punchlineCandidates);

  return {
    analyzedAt: now,
    engineUsed: 'Lightweight Offline Extractive Analyst',
    lineCountAnalyzed: lines.length,
    summary,
    centralTheme,
    keyPoints,
    punchlines,
    draftedAnnouncements,
  };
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
          model: 'gemini-4-hydrogen',
          system_instruction: DEDICATED_ANALYST_SYSTEM_INSTRUCTION,
          input: `Service Session: "${session.title}" | Speaker: ${session.speaker} | Current Service Date: ${session.serviceDate} | Total Saved Lines: ${session.lines.length}

TIMESTAMPED SAVED TRANSCRIPTION LOG:
${transcriptBlock}

Produce JSON with:
1. centralTheme & running summary of the sermon so far.
2. keyPoints: chronological structured outline takeaways (no duplicates).
3. punchlines: exact faithful pastor quotes/declarations with their [HH:MM:SS] timestamp & polished caption.
4. announcements: EVERY explicit OR implicit church announcement, schedule reminder, meeting, rehearsal, fasting/prayer week, or event mentioned anywhere in the transcript, with clean broadcastTitle & resolved dates.`,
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
      'Agent 3 Sermon & Announcement Analyst (Gemini 4 Hydrogen)'
    );

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as AnalystAiJsonOutput;
    return {
      analyzedAt: new Date().toISOString(),
      engineUsed: 'Agent 3 Cloud Analyst (Gemini 4 Hydrogen)',
      lineCountAnalyzed: session.lines.length,
      summary: stripSummaryMetaPrefix(parsed.summary || ''),
      centralTheme: (parsed.centralTheme || '').trim() || session.title,
      keyPoints: Array.isArray(parsed.keyPoints)
        ? parsed.keyPoints.map((k) => String(k).trim()).filter(Boolean).slice(0, 12)
        : [],
      punchlines: convertToPunchlines(parsed.punchlines),
      draftedAnnouncements: convertToAnnouncementItems(parsed.announcements, session.id, session.serviceDate),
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
            content: `Current Service Date: ${session.serviceDate}. Return JSON with keys centralTheme, summary, keyPoints (string[]), punchlines (array of {exactQuote, cleanedCaption, elapsedFormatted, confidence, associatedScripture}), announcements (array of {title, broadcastTitle, draftCopy, dateText, rawDatePhrase, timeText, venue, organizer, targetGroup, isImplicit, confidence, uncertainFields, sourceExcerpt}).\n\nSAVED TRANSCRIPT:\n${transcriptBlock}`,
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
      engineUsed: 'Agent 3 Cloud Analyst (OpenAI GPT-4o Mini)',
      lineCountAnalyzed: session.lines.length,
      summary: stripSummaryMetaPrefix(parsed.summary || ''),
      centralTheme: (parsed.centralTheme || '').trim() || session.title,
      keyPoints: Array.isArray(parsed.keyPoints)
        ? parsed.keyPoints.map((k) => String(k).trim()).filter(Boolean).slice(0, 12)
        : [],
      punchlines: convertToPunchlines(parsed.punchlines),
      draftedAnnouncements: convertToAnnouncementItems(parsed.announcements, session.id, session.serviceDate),
    };
  } catch {
    return null;
  }
}

async function tryUniversalVaultTranscriptAnalysis(
  session: SavedTranscriptSession,
  transcriptBlock: string
): Promise<SavedTranscriptAnalysis | null> {
  try {
    const res = await invokeUniversalText({
      fn: 'sermon_analysis',
      systemPrompt: DEDICATED_ANALYST_SYSTEM_INSTRUCTION,
      userPrompt: `Current Service Date: ${session.serviceDate}. Return JSON with keys centralTheme, summary, keyPoints (string[]), punchlines (array of {exactQuote, cleanedCaption, elapsedFormatted, confidence, associatedScripture}), announcements (array of {title, broadcastTitle, draftCopy, dateText, rawDatePhrase, timeText, venue, organizer, targetGroup, isImplicit, confidence, uncertainFields, sourceExcerpt}).\n\nSAVED TRANSCRIPT:\n${transcriptBlock}`,
      jsonMode: true,
      maxTokens: 1600,
    });
    if (!res.ok || !res.text) return null;
    const jsonMatch = res.text.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : res.text) as AnalystAiJsonOutput;
    return {
      analyzedAt: new Date().toISOString(),
      engineUsed: `Universal AI (${res.keyLabel || res.providerId} · ${res.modelId})`,
      lineCountAnalyzed: session.lines.length,
      summary: stripSummaryMetaPrefix(parsed.summary || ''),
      centralTheme: (parsed.centralTheme || '').trim() || session.title,
      keyPoints: Array.isArray(parsed.keyPoints)
        ? parsed.keyPoints.map((k) => String(k).trim()).filter(Boolean).slice(0, 12)
        : [],
      punchlines: convertToPunchlines(parsed.punchlines),
      draftedAnnouncements: convertToAnnouncementItems(parsed.announcements, session.id, session.serviceDate),
    };
  } catch {
    return null;
  }
}

/**
 * Main entry point for Agent 3: Periodic Sermon Intelligence, Punchlines & Contextual Announcements.
 * Cloud-first (Universal Vault -> Gemini 4 Hydrogen -> OpenAI GPT-4o Mini) with zero-weight deterministic offline fallback.
 */
export async function analyzeSavedTranscriptSession(
  session: SavedTranscriptSession,
  mode: TranscriptAnalystMode = 'auto'
): Promise<{ ok: true; analysis: SavedTranscriptAnalysis } | { ok: false; error: string }> {
  agentEventBus.emit('sermon.analysis.started', {
    sessionId: session.id,
    lineCount: session.lines?.length || 0,
    mode,
  });
  agentEventBus.updateAgent('agent3_sermon', {
    status: 'processing',
    detail: `Analyzing ${session.lines?.length || 0} saved transcript lines...`,
  });

  if (!session.lines || session.lines.length === 0) {
    const emptyAnalysis: SavedTranscriptAnalysis = {
      analyzedAt: new Date().toISOString(),
      engineUsed: mode === 'offline' ? 'Lightweight Offline Analyst' : 'Agent 3 Sermon Analyst',
      lineCountAnalyzed: 0,
      summary: 'No saved transcript lines yet. Start live listening to capture and analyze the service.',
      centralTheme: session.title || 'Live Service',
      keyPoints: [],
      punchlines: [],
      draftedAnnouncements: [],
    };
    agentEventBus.updateAgent('agent3_sermon', { status: 'idle', detail: 'Awaiting transcript lines' });
    return { ok: true, analysis: emptyAnalysis };
  }

  const transcriptBlock = buildTranscriptBlock(session.lines);
  let analysis: SavedTranscriptAnalysis | null = null;

  if (mode === 'offline') {
    analysis = runOfflineTranscriptAnalysis(session);
  } else {
    const universal = await tryUniversalVaultTranscriptAnalysis(session, transcriptBlock);
    if (universal) {
      analysis = universal;
    } else {
      const gemini = await tryGeminiTranscriptAnalysis(session, transcriptBlock);
      if (gemini) {
        const localCheck = runOfflineTranscriptAnalysis(session);
        if (gemini.draftedAnnouncements.length === 0 && localCheck.draftedAnnouncements.length > 0) {
          gemini.draftedAnnouncements = localCheck.draftedAnnouncements;
        }
        if ((!gemini.punchlines || gemini.punchlines.length === 0) && localCheck.punchlines && localCheck.punchlines.length > 0) {
          gemini.punchlines = localCheck.punchlines;
        }
        analysis = gemini;
      } else {
        const openai = await tryOpenAiTranscriptAnalysis(session, transcriptBlock);
        if (openai) {
          analysis = openai;
        } else if (mode === 'online') {
          agentEventBus.updateAgent('agent3_sermon', {
            status: 'error',
            detail: 'Cloud AI unavailable for Agent 3',
          });
          return {
            ok: false,
            error:
              'Cloud AI API is currently unavailable or not configured. Switch Agent 3 mode to Auto or Offline to summarize and draft announcements locally.',
          };
        } else {
          analysis = runOfflineTranscriptAnalysis(session);
        }
      }
    }
  }

  agentEventBus.updateAgent('agent3_sermon', {
    status: 'active',
    incrementCount: true,
    activeProvider: analysis.engineUsed,
    detail: `${analysis.keyPoints.length} points · ${analysis.punchlines?.length || 0} punchlines · ${analysis.draftedAnnouncements.length} announcements`,
  });
  agentEventBus.emit('sermon.analysis.completed', {
    sessionId: session.id,
    engineUsed: analysis.engineUsed,
    keyPointsCount: analysis.keyPoints.length,
    punchlinesCount: analysis.punchlines?.length || 0,
    announcementsCount: analysis.draftedAnnouncements.length,
  });

  if (analysis.punchlines && analysis.punchlines.length > 0) {
    agentEventBus.emit('sermon.punchline.detected', {
      count: analysis.punchlines.length,
      latest: analysis.punchlines[0].cleanedCaption,
    });
  }
  if (analysis.draftedAnnouncements.length > 0) {
    agentEventBus.emit('announcement.detected', {
      count: analysis.draftedAnnouncements.length,
      titles: analysis.draftedAnnouncements.map((a) => a.broadcastTitle || a.title),
    });
  }

  return { ok: true, analysis };
}
