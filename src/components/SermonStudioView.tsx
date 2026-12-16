import { useState } from 'react';
import { BookOpen, Check, Download, FileText, Quote, Sparkles, X } from 'lucide-react';
import type { AnnouncementItem, ProjectionSlide, SermonState } from '../../shared/types.ts';

interface SermonStudioViewProps {
  sermon: SermonState;
  announcements: AnnouncementItem[];
  churchName: string;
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
  onQuoteStatus,
  onAnnouncementStatus,
  onCreateAnnouncement,
  onProjectSlide,
  onUpdateSermonMeta,
  onRefreshState,
}: SermonStudioViewProps) {
  const [titleInput, setTitleInput] = useState(sermon.title);
  const [speakerInput, setSpeakerInput] = useState(sermon.speaker);
  const [recapDraft, setRecapDraft] = useState<{
    centralMessage: string;
    closingMessage: string;
    majorPoints: string[];
    socialCaption: string;
    providerUsed?: string;
  } | null>(null);
  const [generatingRecap, setGeneratingRecap] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Add Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annDate, setAnnDate] = useState('');
  const [annTime, setAnnTime] = useState('');
  const [annVenue, setAnnVenue] = useState('');
  const [annSummary, setAnnSummary] = useState('');

  async function handleGenerateRecap() {
    setGeneratingRecap(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/ai/sermon-recap', { method: 'POST' });
      const data = (await resp.json()) as {
        recap?: typeof recapDraft;
        providerUsed?: string;
        error?: string;
      };
      if (!resp.ok) {
        setErrorMsg(data.error || 'Failed to generate sermon recap');
      } else if (data.recap) {
        setRecapDraft({
          ...data.recap,
          providerUsed: data.providerUsed || data.recap.providerUsed,
        });
        await onRefreshState();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Recap generation error');
    } finally {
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
          : sermon.liveSummary,
        subtitle: `${sermon.speaker} · ${sermon.date}`,
        metadataLine: churchName,
        themeId: 'theme-sermon',
        verifiedSource: 'Sermon Recap Engine',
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Sermon Intelligence, Summary, Outline & Faithful Quotations */}
      <div className="lg:col-span-8 space-y-5">
        <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-3">
            <div>
              <h2 className="text-base font-semibold text-white">Real-Time Sermon Intelligence</h2>
              <p className="text-xs text-neutral-400">
                Continuous hierarchical outline, verbatim punchline verification, and live summary.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['md', 'txt', 'srt', 'rtf'] as const).map((fmt) => (
                <a
                  key={fmt}
                  href={`/api/export/sermon/${fmt}`}
                  download
                  className="px-2.5 py-1.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 inline-flex items-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  {fmt.toUpperCase()}
                </a>
              ))}
              <button
                type="button"
                onClick={() => window.print()}
                className="px-2.5 py-1.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 inline-flex items-center gap-1"
              >
                <FileText className="w-3 h-3" />
                Print PDF
              </button>
            </div>
          </div>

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
              <p className="text-xs text-neutral-200 leading-relaxed">{sermon.liveSummary}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/8">
            <button
              type="button"
              disabled={generatingRecap}
              onClick={handleGenerateRecap}
              className="px-3.5 py-2 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {generatingRecap ? 'Synthesizing Final Recap…' : 'Generate Final Sermon Recap'}
            </button>
            <button
              type="button"
              onClick={projectRecapSlide}
              className="px-3.5 py-2 rounded-md bg-white/10 hover:bg-white/15 text-white text-xs font-medium"
            >
              Project Recap Slide
            </button>
            {errorMsg && <span className="text-xs text-red-400">{errorMsg}</span>}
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
        </section>

        {/* Faithful Quotation Policy Queue */}
        <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
              <Quote className="w-4 h-4 text-[#D4A853]" />
              Punchline & Quotation Queue (Faithful Policy)
            </h3>
            <span className="text-xs text-neutral-400">
              Quotation marks are reserved strictly for verified verbatim words
            </span>
          </div>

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
        </section>

        {/* Outline, Takeaways, Action Points, Prayers, Scripture Index */}
        <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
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
        </section>
      </div>

      {/* Right: Automatic & Manual Church Announcements Studio */}
      <div className="lg:col-span-4 space-y-5">
        <section className="bg-[#12151D] border border-white/10 rounded-lg p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white">Structured Church Announcements</h3>
          <div className="divide-y divide-white/8 max-h-[420px] overflow-y-auto pr-1">
            {announcements.map((ann) => (
              <div key={ann.id} className="py-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">{ann.title}</span>
                  <span className="text-[11px] text-[#D4A853]">{ann.status}</span>
                </div>
                <p className="text-[11px] text-neutral-400">
                  {ann.dateText} · {ann.timeText} · {ann.venue}
                </p>
                <p className="text-xs text-neutral-200 leading-relaxed">{ann.summary}</p>
                <p className="text-[11px] text-neutral-500">
                  Organizer: {ann.organizer} · Target: {ann.targetGroup}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onAnnouncementStatus(ann.id, 'projected')}
                    className="px-2.5 py-1 rounded text-[11px] bg-[#D4A853] text-[#0B0D11] font-semibold"
                  >
                    Project Slide
                  </button>
                  <button
                    type="button"
                    onClick={() => onAnnouncementStatus(ann.id, 'archived')}
                    className="px-2.5 py-1 rounded text-[11px] bg-white/5 text-neutral-300 hover:text-white"
                  >
                    Archive
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <form
          onSubmit={handleAddAnnouncement}
          className="bg-[#12151D] border border-white/10 rounded-lg p-4 space-y-2.5"
        >
          <h4 className="text-xs font-semibold text-white">Add Structured Announcement</h4>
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
      </div>
    </div>
  );
}
