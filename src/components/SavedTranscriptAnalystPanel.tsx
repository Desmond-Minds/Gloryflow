import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronUp,
  Download,
  Megaphone,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AnnouncementItem,
  ProjectionSlide,
  SavedTranscriptSession,
  TranscriptAnalystMode,
  TranscriptArchiveSummaryPayload,
} from '../../shared/types.ts';

interface SavedTranscriptAnalystPanelProps {
  churchName: string;
  speakerName: string;
  sermonTitle: string;
  onProjectSlide: (slide: ProjectionSlide, target?: 'live' | 'preview') => Promise<void>;
  onRefreshState: () => Promise<void>;
}

export function SavedTranscriptAnalystPanel({
  churchName,
  speakerName,
  sermonTitle,
  onProjectSlide,
  onRefreshState,
}: SavedTranscriptAnalystPanelProps) {
  const [archive, setArchive] = useState<TranscriptArchiveSummaryPayload | null>(null);
  const [selectedSession, setSelectedSession] = useState<SavedTranscriptSession | null>(null);
  const [aiMode, setAiMode] = useState<TranscriptAnalystMode>('auto');
  const [autoAnalyze, setAutoAnalyze] = useState<boolean>(true);
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [showTranscriptLog, setShowTranscriptLog] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const fetchArchive = useCallback(async (keepSelectedId?: string) => {
    setLoading(true);
    try {
      const resp = await fetch('/api/transcript-archive/sessions');
      if (!resp.ok) return;
      const data = (await resp.json()) as TranscriptArchiveSummaryPayload;
      setArchive(data);
      setAiMode(data.preferredAiMode || 'auto');
      setAutoAnalyze(data.autoAnalyzeEnabled !== false);

      const targetId = keepSelectedId || data.activeSessionId;
      if (targetId && data.activeSession && data.activeSession.id === targetId) {
        setSelectedSession(data.activeSession);
      } else if (targetId) {
        const sResp = await fetch(`/api/transcript-archive/sessions/${encodeURIComponent(targetId)}`);
        if (sResp.ok) {
          const sJson = (await sResp.json()) as { session?: SavedTranscriptSession };
          if (sJson.session) setSelectedSession(sJson.session);
        }
      } else {
        setSelectedSession(data.activeSession || null);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchArchive();
  }, [fetchArchive]);

  async function handleSelectSession(id: string) {
    setErrorMsg(null);
    setStatusNote(null);
    try {
      const resp = await fetch(`/api/transcript-archive/sessions/${encodeURIComponent(id)}`);
      if (!resp.ok) return;
      const json = (await resp.json()) as { session?: SavedTranscriptSession };
      if (json.session) setSelectedSession(json.session);
    } catch {
      setErrorMsg('Could not load saved transcript session.');
    }
  }

  async function handleStartNewSession() {
    setErrorMsg(null);
    setStatusNote(null);
    try {
      const resp = await fetch('/api/transcript-archive/sessions/new', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: sermonTitle, speaker: speakerName }),
      });
      if (!resp.ok) return;
      const json = (await resp.json()) as {
        session?: SavedTranscriptSession;
        archive?: TranscriptArchiveSummaryPayload;
      };
      if (json.archive) setArchive(json.archive);
      if (json.session) setSelectedSession(json.session);
      setStatusNote('Started a fresh saved transcript session.');
    } catch {
      setErrorMsg('Failed to create a new transcript session.');
    }
  }

  async function handleDeleteSession(id: string) {
    setErrorMsg(null);
    setStatusNote(null);
    try {
      const resp = await fetch(`/api/transcript-archive/sessions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!resp.ok) return;
      const json = (await resp.json()) as { archive?: TranscriptArchiveSummaryPayload };
      if (json.archive) {
        setArchive(json.archive);
        setSelectedSession(json.archive.activeSession || null);
      }
      setStatusNote('Deleted archived transcript session.');
    } catch {
      setErrorMsg('Failed to delete saved session.');
    }
  }

  async function handleSaveSettings(next: {
    autoAnalyzeEnabled?: boolean;
    preferredAiMode?: TranscriptAnalystMode;
  }) {
    if (typeof next.autoAnalyzeEnabled === 'boolean') setAutoAnalyze(next.autoAnalyzeEnabled);
    if (next.preferredAiMode) setAiMode(next.preferredAiMode);
    try {
      await fetch('/api/transcript-archive/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
    } catch {
      // Non-fatal
    }
  }

  async function handleRunAnalysis() {
    setAnalyzing(true);
    setErrorMsg(null);
    setStatusNote(null);
    try {
      const resp = await fetch('/api/transcript-archive/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: selectedSession?.id,
          mode: aiMode,
        }),
      });
      const json = (await resp.json()) as {
        error?: string;
        session?: SavedTranscriptSession;
        archive?: TranscriptArchiveSummaryPayload;
      };
      if (!resp.ok) {
        setErrorMsg(json.error || 'Analysis failed.');
      } else {
        if (json.archive) setArchive(json.archive);
        if (json.session) setSelectedSession(json.session);
        const annCount = json.session?.analysis?.draftedAnnouncements?.length || 0;
        const kpCount = json.session?.analysis?.keyPoints?.length || 0;
        setStatusNote(
          `Analyzed ${json.session?.lineCount || 0} saved lines → ${kpCount} key point${
            kpCount === 1 ? '' : 's'
          } & ${annCount} church announcement${annCount === 1 ? '' : 's'} drafted.`
        );
        await onRefreshState();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to analyze saved transcript.');
    } finally {
      setAnalyzing(false);
    }
  }

  async function projectKeyPoint(point: string) {
    await onProjectSlide(
      {
        id: `slide-saved-kp-${Date.now()}`,
        type: 'key_point',
        title: selectedSession?.analysis?.centralTheme || sermonTitle || 'Key Point',
        body: point,
        subtitle: `${selectedSession?.speaker || speakerName} · ${churchName}`,
        metadataLine: churchName,
        themeId: 'theme-sermon',
        verifiedSource: selectedSession?.analysis?.engineUsed || 'Dedicated Transcript Analyst AI',
        timestamp: new Date().toISOString(),
      },
      'live'
    );
  }

  async function projectDraftedAnnouncement(ann: AnnouncementItem) {
    await onProjectSlide(
      {
        id: `slide-draft-ann-${ann.id}`,
        type: 'announcement',
        title: ann.title,
        body: ann.draftCopy || ann.summary,
        subtitle: `${ann.dateText} · ${ann.timeText} · ${ann.venue}`,
        metadataLine: `${churchName} · ${ann.targetGroup}`,
        themeId: 'theme-broadcast-clean',
        verifiedSource: ann.isImplicit
          ? 'Implicit Church Announcement AI'
          : 'Church Announcement AI',
        timestamp: new Date().toISOString(),
      },
      'live'
    );
  }

  const analysis = selectedSession?.analysis;
  const filteredLines = (selectedSession?.lines || []).filter((l) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return (l.correctedText || l.text).toLowerCase().includes(q);
  });

  return (
    <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-4">
      {/* Header & Session Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/8 pb-3">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
            <Archive className="w-4 h-4 text-[#D4A853]" />
            Saved Transcript Archive &amp; Dedicated Summary / Announcement AI
          </h2>
          <p className="text-xs text-neutral-400">
            All live transcription text is saved persistently to disk. A dedicated secondary AI
            summarizes key points and catches implicit or explicit church announcements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void fetchArchive(selectedSession?.id)}
            disabled={loading}
            className="px-2.5 py-1.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 inline-flex items-center gap-1"
            title="Refresh saved transcripts"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void handleStartNewSession()}
            className="px-2.5 py-1.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 inline-flex items-center gap-1"
          >
            <Plus className="w-3 h-3" />
            New Session
          </button>
          {selectedSession && (
            <a
              href={`/api/transcript-archive/sessions/${encodeURIComponent(selectedSession.id)}/download`}
              download
              className="px-2.5 py-1.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 inline-flex items-center gap-1"
            >
              <Download className="w-3 h-3" />
              Save .TXT
            </a>
          )}
          {selectedSession && (archive?.sessions.length || 0) > 1 && (
            <button
              type="button"
              onClick={() => void handleDeleteSession(selectedSession.id)}
              className="px-2 py-1.5 rounded bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-xs text-red-300 inline-flex items-center gap-1"
              title="Delete this archived session"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Session Selector + Dedicated AI Controls */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
        <div className="md:col-span-5">
          <select
            aria-label="Saved Transcript Session"
            value={selectedSession?.id || ''}
            onChange={(e) => void handleSelectSession(e.target.value)}
            className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-3 py-2 text-xs text-white"
          >
            {(archive?.sessions || []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.id === archive?.activeSessionId ? '● [Live] ' : ''}
                {s.title} ({s.serviceDate}) — {s.lineCount} lines · {s.wordCount} words
              </option>
            ))}
            {(archive?.sessions?.length || 0) === 0 && (
              <option value="">No saved transcript sessions yet</option>
            )}
          </select>
        </div>

        <div className="md:col-span-3">
          <select
            aria-label="Dedicated Analyst AI Engine"
            value={aiMode}
            onChange={(e) =>
              void handleSaveSettings({
                preferredAiMode: e.target.value as TranscriptAnalystMode,
              })
            }
            className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-2 text-xs text-neutral-200"
          >
            <option value="auto">AI Engine: Auto (API + Offline)</option>
            <option value="online">AI Engine: Online API (Gemini)</option>
            <option value="offline">AI Engine: Offline Local AI</option>
          </select>
        </div>

        <div className="md:col-span-4 flex flex-wrap items-center justify-end gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-neutral-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoAnalyze}
              onChange={(e) =>
                void handleSaveSettings({ autoAnalyzeEnabled: e.target.checked })
              }
              className="rounded border-white/20 bg-[#0B0D11] accent-[#D4A853]"
            />
            Auto-Listen
          </label>
          <button
            type="button"
            disabled={analyzing || !selectedSession || selectedSession.lineCount === 0}
            onClick={() => void handleRunAnalysis()}
            className="px-3.5 py-2 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {analyzing ? 'Analyzing Transcript…' : 'Analyze Saved Transcript'}
          </button>
        </div>
      </div>

      {statusNote && <p className="text-xs text-emerald-400">{statusNote}</p>}
      {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}

      {/* Dedicated AI Output: Summary + Key Points + Implicit/Explicit Drafted Announcements */}
      {analysis ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* Summary & Key Points */}
          <div className="bg-[#0B0D11] border border-white/10 rounded-md p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#D4A853]">
                AI Summary &amp; Key Points
              </p>
              <span className="text-[11px] text-emerald-400">{analysis.engineUsed}</span>
            </div>
            {analysis.centralTheme && (
              <p className="text-xs font-semibold text-white">{analysis.centralTheme}</p>
            )}
            <p className="text-xs text-neutral-300 leading-relaxed">
              {(() => {
                const cleaned = (analysis.summary || '')
                  .replace(/^based\s+on\s+(?:\d+\s+)?(?:saved\s+)?transcript(?:\s+lines?)?[,:\s-]*/i, '')
                  .trim();
                return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : '';
              })()}
            </p>
            {analysis.keyPoints.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-white/8">
                <p className="text-[11px] font-medium text-neutral-400">
                  Distilled Key Points ({analysis.keyPoints.length})
                </p>
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {analysis.keyPoints.map((kp, idx) => (
                    <div
                      key={idx}
                      className="flex items-start justify-between gap-2 bg-[#12151D] border border-white/6 rounded px-2.5 py-2"
                    >
                      <p className="text-xs text-neutral-200 leading-snug">
                        <span className="text-[#D4A853] font-semibold mr-1">{idx + 1}.</span>
                        {kp}
                      </p>
                      <button
                        type="button"
                        onClick={() => void projectKeyPoint(kp)}
                        className="shrink-0 px-2 py-1 rounded bg-white/10 hover:bg-[#D4A853] hover:text-[#0B0D11] text-[11px] text-neutral-200 font-medium"
                      >
                        Project
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Implicit & Explicit Drafted Church Announcements */}
          <div className="bg-[#0B0D11] border border-white/10 rounded-md p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#D4A853] inline-flex items-center gap-1.5">
                <Megaphone className="w-3.5 h-3.5" />
                Drafted Church Announcements ({analysis.draftedAnnouncements.length})
              </p>
              <span className="text-[11px] text-neutral-400">
                Catches implicit &amp; casual mentions
              </span>
            </div>

            {analysis.draftedAnnouncements.length === 0 ? (
              <p className="text-xs text-neutral-500 py-6 text-center">
                No church announcements (implicit or explicit) detected in this saved transcript yet.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {analysis.draftedAnnouncements.map((ann) => (
                  <div
                    key={ann.id}
                    className="bg-[#12151D] border border-white/8 rounded p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">{ann.title}</span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                          ann.isImplicit
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        }`}
                      >
                        {ann.isImplicit ? 'Implicit Draft' : 'Explicit'}
                      </span>
                    </div>
                    <p className="text-[11px] text-neutral-400">
                      {ann.dateText} · {ann.timeText} · {ann.venue} · {ann.targetGroup}
                    </p>
                    <p className="text-xs text-neutral-100 leading-relaxed">
                      {ann.draftCopy || ann.summary}
                    </p>
                    {ann.sourceExcerpt && (
                      <p className="text-[11px] text-neutral-500 italic">
                        Heard: “{ann.sourceExcerpt}”
                      </p>
                    )}
                    <div className="pt-1 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void projectDraftedAnnouncement(ann)}
                        className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[11px] font-semibold"
                      >
                        Project Live
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-[#0B0D11] border border-white/8 rounded-md p-4 text-xs text-neutral-400">
          {selectedSession && selectedSession.lineCount > 0 ? (
            <>
              <span className="text-white font-medium">
                {selectedSession.lineCount} lines ({selectedSession.wordCount} words)
              </span>{' '}
              saved in this session. Click{' '}
              <span className="text-[#D4A853] font-medium">Analyze Saved Transcript</span> to
              generate a full summary, key points, and drafted church announcements.
            </>
          ) : (
            'Saved transcript lines will appear here automatically as soon as live speech is captured.'
          )}
        </div>
      )}

      {/* Expandable Full Saved Transcript Viewer */}
      <div className="border-t border-white/8 pt-3 space-y-2.5">
        <button
          type="button"
          onClick={() => setShowTranscriptLog((v) => !v)}
          className="w-full flex items-center justify-between text-xs text-neutral-300 hover:text-white"
        >
          <span className="font-medium">
            View Full Saved Transcription Text ({selectedSession?.lineCount || 0} lines ·{' '}
            {selectedSession?.wordCount || 0} words)
          </span>
          {showTranscriptLog ? (
            <ChevronUp className="w-4 h-4 text-neutral-400" />
          ) : (
            <ChevronDown className="w-4 h-4 text-neutral-400" />
          )}
        </button>

        {showTranscriptLog && (
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search inside saved transcript..."
                className="w-full bg-[#0B0D11] border border-white/10 rounded pl-8 pr-3 py-1.5 text-xs text-white"
              />
            </div>
            <div className="bg-[#0B0D11] border border-white/10 rounded-md p-3 max-h-64 overflow-y-auto space-y-1.5 font-mono text-[11px]">
              {filteredLines.length === 0 ? (
                <p className="text-neutral-500 text-center py-4">No matching saved lines.</p>
              ) : (
                filteredLines.map((line) => (
                  <div key={line.id} className="leading-relaxed text-neutral-200">
                    <span className="text-neutral-500 mr-2">
                      [{line.timestamp ? line.timestamp.slice(11, 19) : '--:--:--'}]
                    </span>
                    <span className="text-[#D4A853] mr-1.5">({line.channel})</span>
                    <span>{line.correctedText || line.text}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
