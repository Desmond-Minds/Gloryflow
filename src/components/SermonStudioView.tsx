import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, BookOpen, Check, Download, Edit3, FileText, Quote, Sparkles, Subtitles, X } from 'lucide-react';
import type {
  AIEngineMode,
  AnnouncementItem,
  ProjectionSlide,
  ProviderModelOption,
  SermonState,
  ServiceState,
  VisualTheme,
} from '../../shared/types.ts';
import { AiVisualsGeneratorPanel } from './AiVisualsGeneratorPanel.tsx';
import { SavedTranscriptAnalystPanel } from './SavedTranscriptAnalystPanel.tsx';
import { WorkspaceTileBoard, type WorkspaceTileConfig } from './WorkspaceTileBoard.tsx';

interface SermonStudioViewProps {
  sermon: SermonState;
  announcements: AnnouncementItem[];
  churchName: string;
  engineMode: AIEngineMode;
  providers: ProviderModelOption[];
  selectedModelId?: string;
  autoGenerateVisualsEnabled?: boolean;
  onToggleAutoGenerateVisuals?: (enabled: boolean) => void;
  onVisualApplied?: (payload: { visualThemes?: VisualTheme[]; serviceState?: ServiceState }) => void;
  onSelectModel?: (id: string) => void;
  onSwitchToOffline?: () => void;
  onQuoteStatus: (id: string, status: 'approved' | 'projected' | 'dismissed') => Promise<void>;
  onAnnouncementStatus: (id: string, status: AnnouncementItem['status']) => Promise<void>;
  onCreateAnnouncement: (item: Partial<AnnouncementItem>) => Promise<void>;
  onProjectSlide: (slide: ProjectionSlide, target?: 'live' | 'preview') => Promise<void>;
  onUpdateSermonMeta: (title: string, speaker: string) => Promise<void>;
  onRefreshState: () => Promise<void>;
}

export function SermonStudioView({
  sermon,
  announcements,
  churchName,
  engineMode,
  providers,
  selectedModelId,
  autoGenerateVisualsEnabled = false,
  onToggleAutoGenerateVisuals,
  onVisualApplied,
  onSelectModel,
  onSwitchToOffline,
  onQuoteStatus,
  onAnnouncementStatus,
  onCreateAnnouncement,
  onProjectSlide,
  onUpdateSermonMeta,
  onRefreshState,
}: SermonStudioViewProps) {
  const [titleInput, setTitleInput] = useState(sermon.title);
  const [speakerInput, setSpeakerInput] = useState(sermon.speaker);
  const [modelChoice, setModelChoice] = useState<string>(() =>
    engineMode === 'offline' ? 'local-offline-extractive' : selectedModelId || 'auto'
  );
  const [recapDraft, setRecapDraft] = useState<{
    centralMessage: string;
    closingMessage: string;
    majorPoints: string[];
    socialCaption: string;
    providerUsed?: string;
  } | null>(null);
  const [generatingRecap, setGeneratingRecap] = useState(false);
  const [failoverNote, setFailoverNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showOfflineOffer, setShowOfflineOffer] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // Inline Announcement editing state
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [editAnnDraft, setEditAnnDraft] = useState<{
    broadcastTitle: string;
    dateText: string;
    timeText: string;
    venue: string;
    summary: string;
  }>({ broadcastTitle: '', dateText: '', timeText: '', venue: '', summary: '' });

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (engineMode === 'offline') {
      setModelChoice('local-offline-extractive');
      setShowOfflineOffer(false);
    }
  }, [engineMode]);

  // Add Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annDate, setAnnDate] = useState('');
  const [annTime, setAnnTime] = useState('');
  const [annVenue, setAnnVenue] = useState('');
  const [annSummary, setAnnSummary] = useState('');

  async function handlePunchlineAction(
    id: string,
    status: 'approved' | 'projected' | 'dismissed',
    mode?: 'quote_card' | 'lower_third'
  ) {
    const res = await fetch(`/api/sermon/punchlines/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, mode }),
    });
    if (res.ok) {
      await onRefreshState();
    }
  }

  async function handleSaveAnnouncementEdit(id: string) {
    const res = await fetch(`/api/announcements/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        broadcastTitle: editAnnDraft.broadcastTitle,
        dateText: editAnnDraft.dateText,
        timeText: editAnnDraft.timeText,
        venue: editAnnDraft.venue,
        summary: editAnnDraft.summary,
      }),
    });
    if (res.ok) {
      setEditingAnnId(null);
      await onRefreshState();
    }
  }

  function handleCancelRecap() {
    abortRef.current?.abort();
    abortRef.current = null;
    setGeneratingRecap(false);
    setErrorMsg('Recap generation cancelled.');
  }

  async function handleGenerateRecap(overrideModel?: string) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), 50_000);

    setGeneratingRecap(true);
    setErrorMsg(null);
    setFailoverNote(null);
    setShowOfflineOffer(false);

    try {
      const chosen = overrideModel || modelChoice;
      const resp = await fetch('/api/ai/sermon-recap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ modelId: chosen }),
      });
      const raw = await resp.text();
      let data: {
        recap?: typeof recapDraft;
        providerUsed?: string;
        failoverNote?: string;
        allOnlineFailed?: boolean;
        error?: string;
      } = {};
      try {
        data = JSON.parse(raw);
      } catch {
        data = { error: `Unexpected server response (HTTP ${resp.status}).` };
      }

      if (!resp.ok) {
        setErrorMsg(data.error || 'Failed to generate sermon recap.');
        if (data.allOnlineFailed && onSwitchToOffline) {
          setShowOfflineOffer(true);
        }
      } else if (data.recap) {
        setRecapDraft({
          ...data.recap,
          providerUsed: data.providerUsed || data.recap.providerUsed,
        });
        if (data.failoverNote) setFailoverNote(data.failoverNote);
        await onRefreshState();
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setErrorMsg('Sermon recap timed out or was cancelled. Try a faster model or Offline Mode.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Recap generation error');
      }
    } finally {
      clearTimeout(timeoutId);
      if (abortRef.current === controller) abortRef.current = null;
      setGeneratingRecap(false);
    }
  }

  async function projectRecapSlide() {
    const points = recapDraft?.majorPoints || sermon.keyTakeaways.slice(0, 5);
    await onProjectSlide(
      {
        id: `slide-recap-${Date.now()}`,
        type: 'sermon_recap',
        title: sermon.title,
        body: points.length
          ? points.map((p, i) => `${i + 1}. ${p}`).join('\n')
          : (() => {
              const c = (sermon.liveSummary || '')
                .replace(
                  /^(?:based\s+on|from)\s+(?:the\s+)?(?:\d+\s+)?(?:saved\s+)?(?:service\s+)?transcript(?:\s+lines?|\s+log)?[,:\s-]*/i,
                  ''
                )
                .trim();
              return c ? c.charAt(0).toUpperCase() + c.slice(1) : '';
            })(),
        subtitle: `${sermon.speaker} · ${sermon.date}`,
        metadataLine: churchName,
        themeId: 'theme-sermon',
        verifiedSource: 'Sermon Recap Engine',
        timestamp: new Date().toISOString(),
      },
      'live'
    );
  }

  async function projectSermonOverviewSlide() {
    const rawRefs = [
      ...(sermon.scriptureIndex || []).map((s) => s.reference),
      ...(sermon.outline || []).flatMap((o) => o.scriptures || []),
      ...(sermon.quotes || []).map((q) => q.associatedScripture || ''),
    ];
    const seen = new Set<string>();
    const citations: string[] = [];
    for (const raw of rawRefs) {
      const clean = String(raw || '')
        .replace(/\s*\([^)]*\)\s*/g, ' ')
        .replace(/["“”].*$/, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!clean || clean.length > 48) continue;
      const k = clean.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      citations.push(clean);
      if (citations.length >= 6) break;
    }
    await onProjectSlide(
      {
        id: `slide-sermon-overview-${Date.now()}`,
        type: 'sermon_overview',
        title: sermon.title || sermon.centralTheme || 'Sunday Sermon',
        body: citations.join(', '),
        subtitle: sermon.speaker || 'Minister',
        metadataLine: churchName,
        themeId: 'theme-sermon',
        verifiedSource: 'Sermon Overview',
        timestamp: new Date().toISOString(),
      },
      'live'
    );
  }

  async function handleAddAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    if (!annTitle.trim() || !annSummary.trim()) return;
    await onCreateAnnouncement({
      title: annTitle.trim(),
      dateText: annDate.trim() || 'Upcoming',
      timeText: annTime.trim() || 'TBA',
      venue: annVenue.trim() || 'Main Sanctuary',
      summary: annSummary.trim(),
    });
    setAnnTitle('');
    setAnnDate('');
    setAnnTime('');
    setAnnVenue('');
    setAnnSummary('');
  }

  return (
    <WorkspaceTileBoard
      boardId="sermon-studio"
      boardLabel="Sermon & Announcements Studio"
      gridClassName="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
      tiles={[
        {
          id: 'saved-transcript-analyst',
          title: 'Saved Transcript Archive & Analyst',
          icon: <FileText className="w-4 h-4 text-[#D4A853]" />,
          className: 'lg:col-span-8',
          content: (
            <SavedTranscriptAnalystPanel
              churchName={churchName}
              speakerName={sermon.speaker}
              sermonTitle={sermon.title}
              onProjectSlide={onProjectSlide}
              onRefreshState={onRefreshState}
            />
          ),
        },
        {
          id: 'sermon-intelligence',
          title: 'Real-Time Sermon Intelligence',
          icon: <Sparkles className="w-4 h-4 text-[#D4A853]" />,
          className: 'lg:col-span-8',
          headerActions: (
            <div className="flex flex-wrap items-center gap-1.5">
              {(['md', 'txt', 'srt', 'rtf'] as const).map((fmt) => (
                <a
                  key={fmt}
                  href={`/api/export/sermon/${fmt}`}
                  download
                  className="px-2 py-1 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-[11px] text-neutral-200 inline-flex items-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  {fmt.toUpperCase()}
                </a>
              ))}
              <button
                type="button"
                onClick={() => window.print()}
                className="px-2 py-1 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-[11px] text-neutral-200 inline-flex items-center gap-1"
              >
                <FileText className="w-3 h-3" />
                Print PDF
              </button>
            </div>
          ),
          content: (
            <div className="space-y-4">
              <p className="text-xs text-neutral-400">
                Continuous hierarchical outline, verbatim punchline verification, and live summary.
              </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder="Sermon Title"
              className="sm:col-span-2 bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={speakerInput}
                onChange={(e) => setSpeakerInput(e.target.value)}
                placeholder="Speaker"
                className="flex-1 min-w-0 bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => onUpdateSermonMeta(titleInput, speakerInput)}
                className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/15 text-xs text-white whitespace-nowrap"
              >
                Save
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <div className="space-y-1">
              <p className="text-[11px] font-medium text-[#D4A853]">Central Theme</p>
              <p className="text-xs text-neutral-200 leading-relaxed">{sermon.centralTheme}</p>
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-medium text-[#D4A853]">Live Summary So Far</p>
              <p className="text-xs text-neutral-200 leading-relaxed">
                {(() => {
                  const c = (sermon.liveSummary || '')
                    .replace(
                      /^(?:based\s+on|from)\s+(?:the\s+)?(?:\d+\s+)?(?:saved\s+)?(?:service\s+)?transcript(?:\s+lines?|\s+log)?[,:\s-]*/i,
                      ''
                    )
                    .trim();
                  return c ? c.charAt(0).toUpperCase() + c.slice(1) : '';
                })()}
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-white/8">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Summarizer Model"
                value={modelChoice}
                onChange={(e) => {
                  const next = e.target.value;
                  setModelChoice(next);
                  onSelectModel?.(next);
                }}
                className="bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-2 text-xs text-neutral-200 max-w-[260px]"
              >
                <option value="auto">Auto Online Failover</option>
                {providers
                  .filter((p) => p.categories.includes('sermon_intelligence'))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                      {p.requiresOnline && !p.configured ? ' (Key not set)' : ''}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={generatingRecap}
                onClick={() => void handleGenerateRecap()}
                className="px-3.5 py-2 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {generatingRecap ? 'Synthesizing Final Recap…' : 'Generate Final Sermon Recap'}
              </button>
              {generatingRecap && (
                <button
                  type="button"
                  onClick={handleCancelRecap}
                  className="px-3 py-2 rounded-md bg-red-600/20 hover:bg-red-600/30 border border-red-500/30 text-red-200 text-xs font-semibold"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={projectRecapSlide}
                className="px-3.5 py-2 rounded-md bg-white/10 hover:bg-white/15 text-white text-xs font-medium"
              >
                Project Recap Slide
              </button>
              <button
                type="button"
                onClick={projectSermonOverviewSlide}
                className="px-3.5 py-2 rounded-md bg-white/10 hover:bg-white/15 border border-[#D4A853]/35 text-[#F0C76E] text-xs font-semibold"
              >
                Project Sermon Overview
              </button>
            </div>
            {failoverNote && <p className="text-xs text-amber-300">{failoverNote}</p>}
            {errorMsg && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-red-400">
                <span>{errorMsg}</span>
                {showOfflineOffer && onSwitchToOffline && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowOfflineOffer(false);
                      setErrorMsg(null);
                      setModelChoice('local-offline-extractive');
                      onSwitchToOffline();
                    }}
                    className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[11px] font-semibold"
                  >
                    Switch to Offline Mode
                  </button>
                )}
              </div>
            )}
          </div>

          {recapDraft && (
            <div className="bg-[#0B0D11] border border-[#D4A853]/30 rounded-md p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#D4A853]">
                  Final Sermon Recap &amp; Editable Social Caption Draft
                </p>
                {recapDraft.providerUsed && (
                  <span className="text-[11px] text-emerald-400">
                    {recapDraft.providerUsed}
                  </span>
                )}
              </div>
              <p className="text-xs text-neutral-200">{recapDraft.centralMessage}</p>
              <ul className="list-disc list-inside text-xs text-neutral-300 space-y-1">
                {recapDraft.majorPoints.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ul>
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  Editable Social Media Caption (Never auto-published)
                </label>
                <textarea
                  rows={3}
                  defaultValue={recapDraft.socialCaption}
                  className="w-full bg-[#12151D] border border-white/10 rounded px-3 py-2 text-xs text-neutral-200"
                />
              </div>
            </div>
          )}
            </div>
          ),
        },
        {
          id: 'quotation-queue',
          title: 'Punchline & Quotation Queue (Faithful Policy)',
          icon: <Quote className="w-4 h-4 text-[#D4A853]" />,
          subtitle: 'Verbatim words only',
          className: 'lg:col-span-8',
          content: (
            <div className="space-y-3">

          {sermon.quotes.length === 0 ? (
            <p className="text-xs text-neutral-500 py-5 text-center">
              Memorable pastor punchlines and key teaching points detected during the sermon appear here.
            </p>
          ) : (
            <div className="divide-y divide-white/8">
              {sermon.quotes.map((q) => (
                <div key={q.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 max-w-2xl">
                    <div className="flex items-center gap-2 text-[11px] text-neutral-400">
                      <span className="font-semibold text-[#D4A853]">
                        {q.contentType === 'verbatim'
                          ? 'Verbatim Quotation'
                          : q.contentType === 'key_point'
                          ? 'Key Point'
                          : 'AI Summary'}
                      </span>
                      <span>·</span>
                      <span className="font-mono-tabular">{Math.round(q.confidence * 100)}%</span>
                      <span>·</span>
                      <span>Status: {q.status}</span>
                    </div>
                    <p className="text-sm text-white">
                      {q.contentType === 'verbatim' ? `“${q.text}”` : q.text}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onQuoteStatus(q.id, 'projected')}
                      className="px-3 py-1.5 rounded bg-[#D4A853] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> Project
                    </button>
                    <button
                      type="button"
                      onClick={() => onQuoteStatus(q.id, 'dismissed')}
                      className="p-1.5 rounded bg-white/5 text-neutral-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
            </div>
          ),
        },
        {
          id: 'outline-prayers-index',
          title: 'Structured Outline, Prayers & Scripture Index',
          icon: <BookOpen className="w-4 h-4 text-[#D4A853]" />,
          className: 'lg:col-span-8',
          content: (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-[#D4A853]">Structured Outline & Takeaways</h4>
            {sermon.outline.length === 0 && sermon.keyTakeaways.length === 0 ? (
              <p className="text-xs text-neutral-500">No outline points recorded yet.</p>
            ) : (
              <div className="space-y-2 text-xs text-neutral-200">
                {sermon.outline.map((o, idx) => (
                  <div key={o.id}>
                    <p className="font-semibold text-white">
                      {idx + 1}. {o.title}
                    </p>
                    {o.subpoints.map((s, si) => (
                      <p key={si} className="text-neutral-400 pl-3">
                        — {s}
                      </p>
                    ))}
                  </div>
                ))}
                {sermon.keyTakeaways.map((t, i) => (
                  <p key={i} className="text-neutral-300">
                    • {t}
                  </p>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <h4 className="text-xs font-semibold text-[#D4A853] mb-1">
                Pastor Prayer Points vs AI-Suggested Prayers
              </h4>
              {sermon.pastorPrayerPoints.length === 0 && sermon.aiSuggestedPrayers.length === 0 ? (
                <p className="text-xs text-neutral-500">No prayer points captured yet.</p>
              ) : (
                <div className="space-y-1 text-xs">
                  {sermon.pastorPrayerPoints.map((p, i) => (
                    <p key={i} className="text-white">
                      Pastor requested: {p}
                    </p>
                  ))}
                  {sermon.aiSuggestedPrayers.map((p, i) => (
                    <p key={i} className="text-neutral-400 italic">
                      AI suggested prayer: {p}
                    </p>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#D4A853] mb-1 inline-flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5" /> Scripture Index
              </h4>
              {sermon.scriptureIndex.length === 0 ? (
                <p className="text-xs text-neutral-500">No scriptures indexed yet.</p>
              ) : (
                <div className="space-y-1 text-xs text-neutral-300">
                  {sermon.scriptureIndex.slice(0, 8).map((s, i) => (
                    <p key={i}>
                      <span className="font-semibold text-white">{s.reference}</span> ({s.translation})
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>
            </div>
          ),
        },
        {
          id: 'pastor-punchlines',
          title: `Pastor’s Punchlines & Quotable Declarations (${(sermon.punchlines || []).filter((p) => p.status !== 'dismissed').length})`,
          icon: <Sparkles className="w-4 h-4 text-[#D4A853]" />,
          subtitle: sermon.lastAgent3RunAt ? `Updated ${sermon.lastAgent3RunAt.slice(11, 19)}` : undefined,
          className: 'lg:col-span-8',
          content: (
            <div className="space-y-3">
          {!(sermon.punchlines && sermon.punchlines.some((p) => p.status !== 'dismissed')) ? (
            <p className="text-xs text-neutral-500 py-4 text-center">
              Agent 3 automatically extracts exact timestamped pastor punchlines during preaching for 1-click Quote Card or Lower-Third projection.
            </p>
          ) : (
            <div className="divide-y divide-white/8">
              {(sermon.punchlines || [])
                .filter((p) => p.status !== 'dismissed')
                .map((pl) => (
                  <div key={pl.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-400">
                        <span className="font-mono text-[#D4A853]">{pl.elapsedFormatted}</span>
                        <span>·</span>
                        <span className="font-mono">{Math.round(pl.confidence * 100)}% faithful</span>
                        {pl.associatedScripture && (
                          <>
                            <span>·</span>
                            <span className="text-sky-300">{pl.associatedScripture}</span>
                          </>
                        )}
                      </div>
                      <p className="text-sm font-medium text-white">“{pl.cleanedCaption}”</p>
                      {pl.exactQuote !== pl.cleanedCaption && (
                        <p className="text-[11px] text-neutral-500 italic">Exact: {pl.exactQuote}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handlePunchlineAction(pl.id, 'projected', 'quote_card')}
                        className="px-2.5 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Quote className="w-3 h-3" /> Quote Card
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePunchlineAction(pl.id, 'projected', 'lower_third')}
                        className="px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/15 text-white text-xs font-medium inline-flex items-center gap-1"
                      >
                        <Subtitles className="w-3 h-3" /> Lower Third
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePunchlineAction(pl.id, 'dismissed')}
                        className="p-1.5 rounded bg-white/5 text-neutral-400 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
            </div>
          ),
        },
        {
          id: 'ai-visuals-generator',
          title: 'AI Visuals & Background Generator',
          icon: <Sparkles className="w-4 h-4 text-[#D4A853]" />,
          className: 'lg:col-span-8',
          content: (
            <AiVisualsGeneratorPanel
              sermonTheme={sermon.centralTheme || sermon.title}
              autoGenerateEnabled={autoGenerateVisualsEnabled}
              onToggleAutoGenerate={onToggleAutoGenerateVisuals}
              onApplied={onVisualApplied}
            />
          ),
        },
        {
          id: 'announcements-slot',
          title: `Announcements Slot (${announcements.filter((a) => a.status !== 'archived').length})`,
          icon: <AlertTriangle className="w-4 h-4 text-[#D4A853]" />,
          subtitle: 'Agent 3 Radar',
          className: 'lg:col-span-4',
          content: (
            <div className="space-y-3">
          <div className="divide-y divide-white/8 max-h-[480px] overflow-y-auto pr-1">
            {announcements.map((ann) => {
              const isEditing = editingAnnId === ann.id;
              return (
                <div key={ann.id} className="py-3 space-y-1.5">
                  {isEditing ? (
                    <div className="space-y-2 bg-[#0B0D11] p-2.5 rounded border border-white/10">
                      <input
                        type="text"
                        value={editAnnDraft.broadcastTitle}
                        onChange={(e) =>
                          setEditAnnDraft((d) => ({ ...d, broadcastTitle: e.target.value }))
                        }
                        placeholder="Broadcast Title"
                        className="w-full bg-[#141821] border border-white/10 rounded px-2 py-1 text-xs text-white"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={editAnnDraft.dateText}
                          onChange={(e) =>
                            setEditAnnDraft((d) => ({ ...d, dateText: e.target.value }))
                          }
                          placeholder="Date"
                          className="bg-[#141821] border border-white/10 rounded px-2 py-1 text-xs text-white"
                        />
                        <input
                          type="text"
                          value={editAnnDraft.timeText}
                          onChange={(e) =>
                            setEditAnnDraft((d) => ({ ...d, timeText: e.target.value }))
                          }
                          placeholder="Time"
                          className="bg-[#141821] border border-white/10 rounded px-2 py-1 text-xs text-white"
                        />
                      </div>
                      <input
                        type="text"
                        value={editAnnDraft.venue}
                        onChange={(e) => setEditAnnDraft((d) => ({ ...d, venue: e.target.value }))}
                        placeholder="Venue"
                        className="w-full bg-[#141821] border border-white/10 rounded px-2 py-1 text-xs text-white"
                      />
                      <textarea
                        rows={2}
                        value={editAnnDraft.summary}
                        onChange={(e) =>
                          setEditAnnDraft((d) => ({ ...d, summary: e.target.value }))
                        }
                        className="w-full bg-[#141821] border border-white/10 rounded px-2 py-1 text-xs text-white"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSaveAnnouncementEdit(ann.id)}
                          className="px-2.5 py-1 rounded text-[11px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 font-semibold"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingAnnId(null)}
                          className="px-2.5 py-1 rounded text-[11px] bg-white/5 text-neutral-300"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-white">
                          {ann.broadcastTitle || ann.title}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {ann.isImplicit && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              Contextual
                            </span>
                          )}
                          <span className="text-[10px] uppercase tracking-wider text-[#D4A853]">
                            {ann.status}
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-neutral-400">
                        {ann.dateText} · {ann.timeText} · {ann.venue}
                      </p>
                      {ann.uncertainFields && ann.uncertainFields.length > 0 && (
                        <div className="inline-flex items-center gap-1 text-[10px] text-amber-300 bg-amber-500/10 border border-amber-500/25 px-1.5 py-0.5 rounded">
                          <AlertTriangle className="w-3 h-3" />
                          Verify: {ann.uncertainFields.join(', ')}
                        </div>
                      )}
                      <p className="text-xs text-neutral-200 leading-relaxed">
                        {ann.draftCopy || ann.summary}
                      </p>
                      {ann.sourceExcerpt && (
                        <p className="text-[11px] text-neutral-500 italic">
                          Heard: “{ann.sourceExcerpt}”
                        </p>
                      )}
                      <p className="text-[11px] text-neutral-500">
                        Organizer: {ann.organizer} · Target: {ann.targetGroup}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {ann.status === 'detected' && (
                          <button
                            type="button"
                            onClick={() => void onAnnouncementStatus(ann.id, 'approved')}
                            className="px-2 py-1 rounded text-[11px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 font-semibold"
                          >
                            Approve
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onAnnouncementStatus(ann.id, 'projected')}
                          className="px-2.5 py-1 rounded text-[11px] bg-[#D4A853] text-[#0B0D11] font-semibold"
                        >
                          Project Now
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAnnId(ann.id);
                            setEditAnnDraft({
                              broadcastTitle: ann.broadcastTitle || ann.title,
                              dateText: ann.dateText || '',
                              timeText: ann.timeText || '',
                              venue: ann.venue || '',
                              summary: ann.draftCopy || ann.summary || '',
                            });
                          }}
                          className="px-2 py-1 rounded text-[11px] bg-white/8 text-neutral-200 hover:bg-white/15 inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void onAnnouncementStatus(ann.id, 'archived')}
                          className="px-2 py-1 rounded text-[11px] bg-white/5 text-neutral-400 hover:text-white"
                        >
                          Reject
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
            </div>
          ),
        },
        {
          id: 'add-announcement',
          title: 'Add Structured Announcement',
          icon: <Edit3 className="w-4 h-4 text-[#D4A853]" />,
          className: 'lg:col-span-4',
          content: (
            <form onSubmit={handleAddAnnouncement} className="space-y-2.5">
          <input
            type="text"
            required
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            placeholder="Event / Announcement Title"
            className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={annDate}
              onChange={(e) => setAnnDate(e.target.value)}
              placeholder="Date (e.g. Friday)"
              className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
            />
            <input
              type="text"
              value={annTime}
              onChange={(e) => setAnnTime(e.target.value)}
              placeholder="Time (e.g. 5:00 PM)"
              className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
            />
          </div>
          <input
            type="text"
            value={annVenue}
            onChange={(e) => setAnnVenue(e.target.value)}
            placeholder="Venue / Location"
            className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
          />
          <textarea
            rows={3}
            required
            value={annSummary}
            onChange={(e) => setAnnSummary(e.target.value)}
            placeholder="Concise congregation-ready announcement summary"
            className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
          />
          <button
            type="submit"
            className="w-full py-2 rounded bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
          >
            Save Announcement
          </button>
            </form>
          ),
        },
      ] satisfies WorkspaceTileConfig[]}
    />
  );
}
