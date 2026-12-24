import fs from 'fs';
import path from 'path';
import type {
  AudioChannelRole,
  SavedTranscriptAnalysis,
  SavedTranscriptLine,
  SavedTranscriptSession,
  SavedTranscriptSessionMeta,
  TranscriptAnalystMode,
  TranscriptArchiveSummaryPayload,
  TranscriptEntry,
} from '../shared/types.ts';
import { DATA_DIR } from './data/persistence.ts';

const ARCHIVE_DIR = path.join(DATA_DIR, 'saved-transcripts');
const INDEX_PATH = path.join(ARCHIVE_DIR, 'index.json');

interface ArchiveIndexFile {
  activeSessionId: string;
  autoAnalyzeEnabled: boolean;
  preferredAiMode: TranscriptAnalystMode;
  sessions: SavedTranscriptSessionMeta[];
}

function ensureArchiveDir() {
  if (!fs.existsSync(ARCHIVE_DIR)) {
    fs.mkdirSync(ARCHIVE_DIR, { recursive: true });
  }
}

function countWords(text: string): number {
  return (text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '');
}

function stripSummaryMetaPrefix(raw: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(
      /^(?:based\s+on|from)\s+(?:the\s+)?(?:\d+\s+)?(?:saved\s+)?(?:service\s+)?transcript(?:\s+lines?|\s+log)?[,:\s-]*/i,
      ''
    )
    .trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function toMeta(session: SavedTranscriptSession): SavedTranscriptSessionMeta {
  const cleanSummary = session.analysis?.summary
    ? stripSummaryMetaPrefix(session.analysis.summary)
    : session.summaryPreview
    ? stripSummaryMetaPrefix(session.summaryPreview)
    : undefined;
  return {
    id: session.id,
    title: session.title,
    speaker: session.speaker,
    serviceDate: session.serviceDate,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    lineCount: session.lineCount,
    wordCount: session.wordCount,
    lastAnalyzedAt: session.analysis?.analyzedAt || session.lastAnalyzedAt,
    lastEngineUsed: session.analysis?.engineUsed || session.lastEngineUsed,
    summaryPreview: cleanSummary ? cleanSummary.slice(0, 180) : undefined,
    keyPointCount: session.analysis?.keyPoints?.length ?? session.keyPointCount ?? 0,
    announcementCount:
      session.analysis?.draftedAnnouncements?.length ?? session.announcementCount ?? 0,
  };
}

class TranscriptArchiveStore {
  private index: ArchiveIndexFile = {
    activeSessionId: '',
    autoAnalyzeEnabled: true,
    preferredAiMode: 'auto',
    sessions: [],
  };
  private cache = new Map<string, SavedTranscriptSession>();
  private linesSinceLastAnalysis = new Map<string, number>();

  constructor() {
    this.loadIndex();
  }

  private sessionJsonPath(id: string): string {
    return path.join(ARCHIVE_DIR, `${sanitizeId(id)}.json`);
  }

  private sessionTxtPath(id: string): string {
    return path.join(ARCHIVE_DIR, `${sanitizeId(id)}.txt`);
  }

  private loadIndex() {
    try {
      ensureArchiveDir();
      if (fs.existsSync(INDEX_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf-8')) as Partial<ArchiveIndexFile>;
        this.index = {
          activeSessionId: typeof parsed.activeSessionId === 'string' ? parsed.activeSessionId : '',
          autoAnalyzeEnabled: parsed.autoAnalyzeEnabled !== false,
          preferredAiMode:
            parsed.preferredAiMode === 'online' || parsed.preferredAiMode === 'offline'
              ? parsed.preferredAiMode
              : 'auto',
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        };
      }
    } catch {
      this.index = {
        activeSessionId: '',
        autoAnalyzeEnabled: true,
        preferredAiMode: 'auto',
        sessions: [],
      };
    }
  }

  private persistIndex() {
    try {
      ensureArchiveDir();
      fs.writeFileSync(INDEX_PATH, JSON.stringify(this.index, null, 2), 'utf-8');
    } catch {
      // Non-fatal
    }
  }

  private persistSession(session: SavedTranscriptSession) {
    try {
      ensureArchiveDir();
      fs.writeFileSync(this.sessionJsonPath(session.id), JSON.stringify(session, null, 2), 'utf-8');
      fs.writeFileSync(this.sessionTxtPath(session.id), this.buildDownloadText(session), 'utf-8');
      const meta = toMeta(session);
      const idx = this.index.sessions.findIndex((s) => s.id === session.id);
      if (idx >= 0) {
        this.index.sessions[idx] = meta;
      } else {
        this.index.sessions.unshift(meta);
      }
      this.index.sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      this.persistIndex();
    } catch {
      // Non-fatal
    }
  }

  getSettings(): { autoAnalyzeEnabled: boolean; preferredAiMode: TranscriptAnalystMode } {
    return {
      autoAnalyzeEnabled: this.index.autoAnalyzeEnabled,
      preferredAiMode: this.index.preferredAiMode,
    };
  }

  updateSettings(patch: {
    autoAnalyzeEnabled?: boolean;
    preferredAiMode?: TranscriptAnalystMode;
  }) {
    if (typeof patch.autoAnalyzeEnabled === 'boolean') {
      this.index.autoAnalyzeEnabled = patch.autoAnalyzeEnabled;
    }
    if (
      patch.preferredAiMode === 'auto' ||
      patch.preferredAiMode === 'online' ||
      patch.preferredAiMode === 'offline'
    ) {
      this.index.preferredAiMode = patch.preferredAiMode;
    }
    this.persistIndex();
    return this.getSettings();
  }

  getSession(id: string): SavedTranscriptSession | null {
    const cleanId = sanitizeId(id);
    if (!cleanId) return null;
    const cached = this.cache.get(cleanId);
    if (cached) return cached;
    try {
      const p = this.sessionJsonPath(cleanId);
      if (!fs.existsSync(p)) return null;
      const parsed = JSON.parse(fs.readFileSync(p, 'utf-8')) as SavedTranscriptSession;
      if (!Array.isArray(parsed.lines)) parsed.lines = [];
      if (parsed.analysis?.summary) {
        parsed.analysis.summary = stripSummaryMetaPrefix(parsed.analysis.summary);
      }
      if (parsed.summaryPreview) {
        parsed.summaryPreview = stripSummaryMetaPrefix(parsed.summaryPreview);
      }
      this.cache.set(cleanId, parsed);
      return parsed;
    } catch {
      return null;
    }
  }

  ensureActiveSession(meta?: { title?: string; speaker?: string }): SavedTranscriptSession {
    if (this.index.activeSessionId) {
      const existing = this.getSession(this.index.activeSessionId);
      if (existing) return existing;
    }
    if (this.index.sessions.length > 0) {
      const latest = this.getSession(this.index.sessions[0].id);
      if (latest) {
        this.index.activeSessionId = latest.id;
        this.persistIndex();
        return latest;
      }
    }
    return this.startNewSession(meta?.title, meta?.speaker);
  }

  /**
   * One-time seed from existing in-memory store transcripts if archive is empty,
   * so the user immediately sees previously captured sermon lines in the Saved Transcript Archive.
   */
  seedFromExistingTranscriptsIfEmpty(
    existing: TranscriptEntry[],
    meta?: { title?: string; speaker?: string }
  ) {
    if (this.index.sessions.length > 0 || !existing || existing.length === 0) return;
    const session = this.startNewSession(meta?.title || 'Live Service Transcript', meta?.speaker || 'Pastor');
    for (const t of existing) {
      const clean = (t.text || '').trim();
      if (!clean) continue;
      session.lines.push({
        id: t.id,
        text: clean,
        correctedText: t.contextualCorrection,
        channel: t.channel,
        timestamp: t.timestamp,
        detectedIntent: t.detectedIntent,
      });
    }
    session.lineCount = session.lines.length;
    session.wordCount = session.lines.reduce(
      (sum, l) => sum + countWords(l.correctedText || l.text),
      0
    );
    session.updatedAt = new Date().toISOString();
    this.cache.set(session.id, session);
    this.persistSession(session);
  }

  startNewSession(title?: string, speaker?: string): SavedTranscriptSession {
    const now = new Date();
    const iso = now.toISOString();
    const dateStr = iso.slice(0, 10);
    const id = `session-${dateStr}-${now.getTime().toString(36)}`;
    const session: SavedTranscriptSession = {
      id,
      title: (title || '').trim() || `Service Transcript (${dateStr})`,
      speaker: (speaker || '').trim() || 'Pastor',
      serviceDate: dateStr,
      createdAt: iso,
      updatedAt: iso,
      lineCount: 0,
      wordCount: 0,
      keyPointCount: 0,
      announcementCount: 0,
      lines: [],
    };
    this.cache.set(id, session);
    this.index.activeSessionId = id;
    this.linesSinceLastAnalysis.set(id, 0);
    this.persistSession(session);
    return session;
  }

  appendLine(
    entry: {
      id: string;
      text: string;
      correctedText?: string;
      channel: AudioChannelRole;
      timestamp: string;
      elapsedFormatted?: string;
      providerId?: string;
      confidence?: number;
      detectedIntent?: string;
    },
    sermonMeta?: { title?: string; speaker?: string }
  ): { session: SavedTranscriptSession; newLinesSinceAnalysis: number } {
    const session = this.ensureActiveSession(sermonMeta);
    const cleanText = (entry.text || '').trim();
    if (!cleanText) {
      return {
        session,
        newLinesSinceAnalysis: this.linesSinceLastAnalysis.get(session.id) || 0,
      };
    }

    if (sermonMeta?.title && sermonMeta.title.trim() && session.title.startsWith('Service Transcript')) {
      session.title = sermonMeta.title.trim();
    }
    if (sermonMeta?.speaker && sermonMeta.speaker.trim()) {
      session.speaker = sermonMeta.speaker.trim();
    }

    const existingIdx = session.lines.findIndex((l) => l.id === entry.id);
    const lineObj: SavedTranscriptLine = {
      id: entry.id,
      text: cleanText,
      correctedText: entry.correctedText,
      channel: entry.channel,
      timestamp: entry.timestamp || new Date().toISOString(),
      elapsedFormatted: entry.elapsedFormatted,
      providerId: entry.providerId,
      confidence: entry.confidence,
      detectedIntent: entry.detectedIntent,
    };

    if (existingIdx >= 0) {
      session.lines[existingIdx] = { ...session.lines[existingIdx], ...lineObj };
    } else {
      session.lines.push(lineObj);
      const prevDelta = this.linesSinceLastAnalysis.get(session.id) || 0;
      this.linesSinceLastAnalysis.set(session.id, prevDelta + 1);
    }

    session.lineCount = session.lines.length;
    session.wordCount = session.lines.reduce(
      (sum, l) => sum + countWords(l.correctedText || l.text),
      0
    );
    session.updatedAt = new Date().toISOString();
    this.cache.set(session.id, session);
    this.persistSession(session);

    return {
      session,
      newLinesSinceAnalysis: this.linesSinceLastAnalysis.get(session.id) || 0,
    };
  }

  updateLine(entryId: string, patch: { text?: string; correctedText?: string; detectedIntent?: string }) {
    const session = this.index.activeSessionId ? this.getSession(this.index.activeSessionId) : null;
    if (!session) return;
    const line = session.lines.find((l) => l.id === entryId);
    if (!line) return;
    if (typeof patch.text === 'string' && patch.text.trim()) line.text = patch.text.trim();
    if (typeof patch.correctedText === 'string') line.correctedText = patch.correctedText;
    if (typeof patch.detectedIntent === 'string') line.detectedIntent = patch.detectedIntent;
    session.wordCount = session.lines.reduce(
      (sum, l) => sum + countWords(l.correctedText || l.text),
      0
    );
    session.updatedAt = new Date().toISOString();
    this.persistSession(session);
  }

  saveAnalysis(sessionId: string, analysis: SavedTranscriptAnalysis): SavedTranscriptSession | null {
    const session = this.getSession(sessionId);
    if (!session) return null;
    session.analysis = analysis;
    session.lastAnalyzedAt = analysis.analyzedAt;
    session.lastEngineUsed = analysis.engineUsed;
    session.summaryPreview = analysis.summary.slice(0, 180);
    session.keyPointCount = analysis.keyPoints.length;
    session.announcementCount = analysis.draftedAnnouncements.length;
    session.updatedAt = new Date().toISOString();
    this.linesSinceLastAnalysis.set(session.id, 0);
    this.cache.set(session.id, session);
    this.persistSession(session);
    return session;
  }

  getNewLinesSinceAnalysis(sessionId: string): number {
    return this.linesSinceLastAnalysis.get(sessionId) || 0;
  }

  deleteSession(id: string): TranscriptArchiveSummaryPayload {
    const cleanId = sanitizeId(id);
    this.cache.delete(cleanId);
    this.linesSinceLastAnalysis.delete(cleanId);
    this.index.sessions = this.index.sessions.filter((s) => s.id !== cleanId);
    try {
      const jp = this.sessionJsonPath(cleanId);
      const tp = this.sessionTxtPath(cleanId);
      if (fs.existsSync(jp)) fs.unlinkSync(jp);
      if (fs.existsSync(tp)) fs.unlinkSync(tp);
    } catch {
      // Non-fatal
    }
    if (this.index.activeSessionId === cleanId) {
      this.index.activeSessionId = this.index.sessions[0]?.id || '';
    }
    this.persistIndex();
    return this.getSummaryPayload();
  }

  getSummaryPayload(): TranscriptArchiveSummaryPayload {
    const activeSession = this.index.activeSessionId
      ? this.getSession(this.index.activeSessionId)
      : this.index.sessions[0]
      ? this.getSession(this.index.sessions[0].id)
      : null;
    if (activeSession && !this.index.activeSessionId) {
      this.index.activeSessionId = activeSession.id;
      this.persistIndex();
    }
    return {
      activeSessionId: this.index.activeSessionId,
      autoAnalyzeEnabled: this.index.autoAnalyzeEnabled,
      preferredAiMode: this.index.preferredAiMode,
      sessions: [...this.index.sessions],
      activeSession,
    };
  }

  buildDownloadText(session: SavedTranscriptSession): string {
    const lines: string[] = [
      `====================================================================`,
      `SAVED SERVICE TRANSCRIPT ARCHIVE`,
      `Title:   ${session.title}`,
      `Speaker: ${session.speaker}`,
      `Date:    ${session.serviceDate}`,
      `Lines:   ${session.lineCount} | Words: ${session.wordCount}`,
      `====================================================================`,
      '',
    ];

    if (session.analysis) {
      lines.push(`--- AI SERMON SUMMARY (${session.analysis.engineUsed}) ---`);
      if (session.analysis.centralTheme) {
        lines.push(`Central Theme: ${session.analysis.centralTheme}`);
      }
      lines.push(session.analysis.summary || '(No summary yet)');
      lines.push('');

      if (session.analysis.keyPoints.length > 0) {
        lines.push(`--- DISTILLED KEY POINTS ---`);
        session.analysis.keyPoints.forEach((kp, idx) => {
          lines.push(`${idx + 1}. ${kp}`);
        });
        lines.push('');
      }

      if (session.analysis.draftedAnnouncements.length > 0) {
        lines.push(`--- DRAFTED CHURCH ANNOUNCEMENTS (IMPLICIT & EXPLICIT) ---`);
        session.analysis.draftedAnnouncements.forEach((ann, idx) => {
          const tag = ann.isImplicit ? '[IMPLICIT]' : '[EXPLICIT]';
          lines.push(`${idx + 1}. ${tag} ${ann.title}`);
          lines.push(`   When/Where: ${ann.dateText} | ${ann.timeText} | ${ann.venue} (${ann.targetGroup})`);
          lines.push(`   Draft Copy: ${ann.draftCopy || ann.summary}`);
          if (ann.sourceExcerpt) {
            lines.push(`   Heard In Transcript: "${ann.sourceExcerpt}"`);
          }
          lines.push('');
        });
      }
    }

    lines.push(`--- FULL SAVED TRANSCRIPTION LOG ---`);
    for (const l of session.lines) {
      const ts = l.timestamp ? l.timestamp.slice(11, 19) : '';
      const txt = l.correctedText || l.text;
      lines.push(`[${ts}] (${l.channel}) ${txt}`);
    }
    return lines.join('\n') + '\n';
  }
}

export const transcriptArchiveStore = new TranscriptArchiveStore();
