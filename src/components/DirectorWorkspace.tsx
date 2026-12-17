import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  EyeOff,
  Home,
  Layers,
  Mic,
  Music,
  Palette,
  Play,
  Plus,
  Search,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import type {
  AnnouncementItem,
  AudioChannelRole,
  BibleTranslationCatalogItem,
  BibleVerseRecord,
  ProjectionSlide,
  ScheduleItem,
  SermonState,
  ServiceStage,
  ServiceState,
  SongRecord,
  TranscriptEntry,
  VisualTheme,
} from '../../shared/types.ts';
import { AudioCapturePanel } from './AudioCapturePanel.tsx';
import { DEFAULT_STAGE_TYPOGRAPHY, StageCanvas } from './StageCanvas.tsx';

type BottomResourceTab = 'songs' | 'scriptures' | 'themes' | 'live_ai';

interface DirectorWorkspaceProps {
  serviceState: ServiceState;
  themes: VisualTheme[];
  songs: SongRecord[];
  totalSongCount: number;
  hymnalEditions: Array<{ name: string; count: number }>;
  bibleTranslations: string[];
  bibleCatalog?: BibleTranslationCatalogItem[];
  bibleBooks: string[];
  sermon: SermonState;
  announcements: AnnouncementItem[];
  schedule: ScheduleItem[];
  transcripts: TranscriptEntry[];
  liveInterim: { text: string; channel: AudioChannelRole } | null;
  isAnalyzing: boolean;
  dictionaryTerms: string[];
  externalMicToggleSignal?: number;
  onListeningStateChange?: (listening: boolean) => void;
  onAnalyzeTranscript: (
    text: string,
    channel: AudioChannelRole,
    refinementId?: string
  ) => Promise<void>;
  onInterimTranscript: (text: string, channel: AudioChannelRole, runCueCheck?: boolean) => void;
  onRefineTranscript?: (text: string, channel: AudioChannelRole, refinementId: string) => void;
  onSendCommand: (command: string) => Promise<void>;
  onUpdateSettings: (patch: Record<string, unknown>) => Promise<void>;
  onProjectSlide: (slide?: ProjectionSlide, target?: 'live' | 'preview') => Promise<void>;
  onDismissSuggestion: (id: string) => Promise<void>;
  onActivateScheduleItem: (id: string) => Promise<void>;
  onAddScheduleItem: (item: Partial<ScheduleItem>) => Promise<void>;
  onAnnouncementStatus: (id: string, status: AnnouncementItem['status']) => Promise<void>;
  onQuoteStatus: (id: string, status: 'approved' | 'projected' | 'dismissed') => Promise<void>;
  onTranslateLiveSlide: (language: string) => Promise<void>;
  onSwitchTranslation: (translation: string, target?: 'live' | 'preview') => Promise<void>;
}

const ALL_STAGES: ServiceStage[] = [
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

export function DirectorWorkspace({
  serviceState,
  themes,
  songs,
  totalSongCount,
  hymnalEditions,
  bibleTranslations,
  bibleCatalog = [],
  bibleBooks,
  sermon,
  announcements,
  schedule,
  transcripts,
  liveInterim,
  isAnalyzing,
  dictionaryTerms,
  externalMicToggleSignal = 0,
  onListeningStateChange,
  onAnalyzeTranscript,
  onInterimTranscript,
  onRefineTranscript,
  onSendCommand,
  onUpdateSettings,
  onProjectSlide,
  onDismissSuggestion,
  onActivateScheduleItem,
  onAddScheduleItem,
  onAnnouncementStatus,
  onQuoteStatus,
  onTranslateLiveSlide,
  onSwitchTranslation,
}: DirectorWorkspaceProps) {
  const [bottomTab, setBottomTab] = useState<BottomResourceTab>('live_ai');
  const [songQuery, setSongQuery] = useState('');
  const [songEdition, setSongEdition] = useState('all');
  const [filteredSongs, setFilteredSongs] = useState<SongRecord[]>(songs);
  const [totalSongMatches, setTotalSongMatches] = useState<number>(totalSongCount);
  const [selectedBrowserSong, setSelectedBrowserSong] = useState<SongRecord | null>(songs[0] || null);
  const [remoteSyncedSong, setRemoteSyncedSong] = useState<SongRecord | null>(null);

  // EasyWorship-style quick scripture browser state
  const [bibleQuery, setBibleQuery] = useState('John 3:16');
  const [bibleTranslation, setBibleTranslation] = useState(
    serviceState.primaryTranslation || bibleTranslations[0] || 'KJV'
  );
  const [bibleResults, setBibleResults] = useState<Array<BibleVerseRecord & { score: number }>>([]);
  const [isSearchingBible, setIsSearchingBible] = useState(false);

  // Command bar & mic toggle
  const [commandInput, setCommandInput] = useState('');
  const [commandStatus, setCommandStatus] = useState<string | null>(null);
  const [micToggleSignal, setMicToggleSignal] = useState(0);
  const [isListening, setIsListening] = useState(false);

  useEffect(() => {
    if (serviceState.primaryTranslation) {
      setBibleTranslation(serviceState.primaryTranslation);
    }
  }, [serviceState.primaryTranslation]);

  useEffect(() => {
    onListeningStateChange?.(isListening);
  }, [isListening, onListeningStateChange]);

  // Inline live slide text editor
  const [editingLiveSlide, setEditingLiveSlide] = useState(false);
  const [liveEditTitle, setLiveEditTitle] = useState('');
  const [liveEditBody, setLiveEditBody] = useState('');

  const liveTheme = themes.find((t) => t.id === serviceState.liveSlide.themeId) || themes[0];
  const previewTheme = themes.find((t) => t.id === serviceState.previewSlide.themeId) || themes[0];

  useEffect(() => {
    const q = songQuery.trim();
    if (!q && songEdition === 'all') {
      setFilteredSongs(songs);
      setTotalSongMatches(totalSongCount);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({
        q,
        edition: songEdition,
        limit: '80',
      });
      const resp = await fetch(`/api/songs/search?${params.toString()}`);
      if (!resp.ok) return;
      const json = (await resp.json()) as { songs: SongRecord[]; totalMatched: number };
      if (!cancelled) {
        setFilteredSongs(json.songs);
        setTotalSongMatches(json.totalMatched);
      }
    }, 110);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [songQuery, songEdition, songs, totalSongCount]);

  useEffect(() => {
    const syncedId = serviceState.lyricSync.songId;
    if (!syncedId) return;
    if (songs.some((s) => s.id === syncedId) || remoteSyncedSong?.id === syncedId) return;

    let cancelled = false;
    fetch(`/api/songs/${encodeURIComponent(syncedId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { song?: SongRecord } | null) => {
        if (!cancelled && json?.song) setRemoteSyncedSong(json.song);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [serviceState.lyricSync.songId, songs, remoteSyncedSong?.id]);

  const activeBrowserSong = selectedBrowserSong || filteredSongs[0] || songs[0] || null;
  const liveSyncedSong =
    songs.find((s) => s.id === serviceState.lyricSync.songId) ||
    (remoteSyncedSong?.id === serviceState.lyricSync.songId ? remoteSyncedSong : null) ||
    activeBrowserSong;

  async function runBibleSearch(q = bibleQuery, trans = bibleTranslation) {
    setIsSearchingBible(true);
    try {
      const resp = await fetch('/api/bible/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, translation: trans }),
      });
      const data = (await resp.json()) as { results: Array<BibleVerseRecord & { score: number }> };
      setBibleResults(data.results || []);
    } finally {
      setIsSearchingBible(false);
    }
  }

  async function stepScripture(delta: number) {
    const curTitle = serviceState.liveSlide.type === 'scripture'
      ? serviceState.liveSlide.title
      : serviceState.previewSlide.type === 'scripture'
      ? serviceState.previewSlide.title
      : bibleQuery;
    const m = curTitle.match(/^(.+?)\s+(\d+):(\d+)/);
    if (!m) return;
    const nextVerse = Math.max(1, Number(m[3]) + delta);
    const nextQuery = `${m[1]} ${m[2]}:${nextVerse}`;
    setBibleQuery(nextQuery);
    const liveSub = serviceState.liveSlide.type === 'scripture' ? serviceState.liveSlide.subtitle || '' : '';
    const fbMatch = liveSub.match(/\((?:Offline\s+)?Fallback\s+for\s+([A-Za-z0-9]+)\)/i);
    const subCodeMatch = liveSub.match(/·\s*([A-Za-z0-9]+)/);
    const activeTrans =
      fbMatch?.[1] || subCodeMatch?.[1] || serviceState.primaryTranslation || bibleTranslation;
    const resp = await fetch('/api/bible/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: nextQuery, translation: activeTrans }),
    });
    const data = (await resp.json()) as { results: Array<BibleVerseRecord & { score: number }> };
    const verse = data.results?.[0];
    if (verse) {
      setBibleResults(data.results);
      await onProjectSlide(
        {
          id: `slide-bib-${Date.now()}`,
          type: 'scripture',
          title: `${verse.book} ${verse.chapter}:${verse.verse}`,
          body: verse.text,
          subtitle: `${verse.book} ${verse.chapter}:${verse.verse} · ${verse.translation}`,
          themeId: 'theme-scripture',
          verifiedSource: `Verified Bible Store (${verse.translation})`,
          confidence: 1.0,
          timestamp: new Date().toISOString(),
        },
        'live'
      );
    }
  }

  function buildSongSlide(song: SongRecord, sectionIdx: number): ProjectionSlide {
    const sec = song.sections[sectionIdx] || song.sections[0];
    const nextLine = song.sections[sectionIdx + 1]?.lines[0];
    return {
      id: `slide-${song.id}-${sec.id}-${Date.now()}`,
      type: song.category === 'hymn' ? 'hymn' : 'lyric',
      title: song.title,
      body: sec.lines.join('\n'),
      subtitle: `${sec.label} · ${song.title}`,
      nextLinePreview: nextLine,
      metadataLine: song.hymnalEdition
        ? `${song.hymnalEdition} #${song.hymnNumber}`
        : song.artistOrAuthor,
      themeId: song.category === 'hymn' ? 'theme-scripture' : 'theme-worship',
      verifiedSource: song.source,
      confidence: 1.0,
      timestamp: new Date().toISOString(),
    };
  }

  async function projectWelcomeLogo() {
    await onProjectSlide(
      {
        id: `slide-logo-${Date.now()}`,
        type: 'welcome',
        title: serviceState.churchName,
        body: serviceState.serviceTitle,
        subtitle: `${serviceState.churchName} · Sanctuary Display`,
        themeId: 'theme-worship',
        verifiedSource: 'Church Welcome Slide',
        timestamp: new Date().toISOString(),
      },
      'live'
    );
  }

  async function handleCommandSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!commandInput.trim()) return;
    setCommandStatus('Working…');
    try {
      await onSendCommand(commandInput.trim());
      setCommandInput('');
      setCommandStatus('Done');
      setTimeout(() => setCommandStatus(null), 2000);
    } catch (err) {
      setCommandStatus(err instanceof Error ? err.message : 'Failed');
    }
  }

  return (
    <div className="space-y-4">
      {/* EasyWorship-style Operator Control Strip */}
      <div className="bg-[#12151D] border border-white/10 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onProjectSlide()}
            className="px-4 py-2 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <ArrowRight className="w-4 h-4" />
            Go Live
          </button>

          <button
            type="button"
            onClick={() => setMicToggleSignal((n) => n + 1)}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 border whitespace-nowrap ${
              isListening
                ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                : 'bg-[#0B0D11] border-white/15 text-white hover:bg-white/10'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            {isListening ? 'Auto-Listen ON' : 'Start Auto-Listen'}
          </button>

          <div
            className="inline-flex items-center p-0.5 rounded-md bg-[#0B0D11] border border-white/15"
            role="group"
            aria-label="Projection trigger mode"
          >
            <button
              type="button"
              onClick={() => onUpdateSettings({ autonomyMode: 'assisted' })}
              title="Queue detected verses, phrases, and hymns under Suggestions first before going live"
              className={`px-2.5 py-1.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                serviceState.autonomyMode === 'assisted'
                  ? 'bg-[#D4A853] text-[#0B0D11]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              Assisted
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ autonomyMode: 'autonomous' })}
              title="Automatically send verified verses and hymns straight to Live"
              className={`px-2.5 py-1.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                serviceState.autonomyMode === 'autonomous'
                  ? 'bg-emerald-500 text-[#0B0D11]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              Automatic
            </button>
          </div>

          <button
            type="button"
            onClick={projectWelcomeLogo}
            className="px-3 py-2 rounded-md bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-xs font-medium text-neutral-200 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Home className="w-3.5 h-3.5" />
            Logo
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ blackout: !serviceState.blackout })}
            className={`px-3 py-2 rounded-md text-xs font-medium border inline-flex items-center gap-1.5 whitespace-nowrap ${
              serviceState.blackout
                ? 'bg-red-600/25 border-red-500/40 text-red-200'
                : 'bg-[#0B0D11] border-white/10 text-neutral-200 hover:bg-white/10'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" />
            Black
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ clearTextOnly: !serviceState.clearTextOnly })}
            className={`px-3 py-2 rounded-md text-xs font-medium border whitespace-nowrap ${
              serviceState.clearTextOnly
                ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                : 'bg-[#0B0D11] border-white/10 text-neutral-200 hover:bg-white/10'
            }`}
          >
            Clear
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ lowerThirdMode: !serviceState.lowerThirdMode })}
            className={`px-3 py-2 rounded-md text-xs font-medium border inline-flex items-center gap-1.5 whitespace-nowrap ${
              serviceState.lowerThirdMode
                ? 'bg-[#D4A853]/20 border-[#D4A853]/40 text-[#D4A853]'
                : 'bg-[#0B0D11] border-white/10 text-neutral-200 hover:bg-white/10'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Lower 3rd
          </button>
        </div>

        {/* Right side: Quick Natural Language Bar + Stage Dropdown */}
        <div className="flex flex-wrap items-center gap-2 flex-1 max-w-xl justify-end">
          <form onSubmit={handleCommandSubmit} className="flex gap-1.5 flex-1 min-w-[220px]">
            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder='Ask AI Director: "Show Psalm 23:1" or "Go to Chorus"'
              className="flex-1 min-w-0 bg-[#0B0D11] border border-white/10 rounded-md px-3 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853]"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15 text-xs font-medium text-white whitespace-nowrap"
            >
              {commandStatus || 'Run'}
            </button>
          </form>

          <select
            aria-label="Current Service Stage"
            value={serviceState.currentStage}
            onChange={(e) => onUpdateSettings({ currentStage: e.target.value })}
            className="bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-[#D4A853] font-medium"
          >
            {ALL_STAGES.map((st) => (
              <option key={st} value={st}>
                Stage: {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      {(isListening || liveInterim) && (
        <div className="bg-[#12151D] border border-emerald-500/30 rounded-lg px-4 py-2 flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-emerald-400 shrink-0">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            Live Transcript ({liveInterim?.channel || serviceState.activeChannel})
          </span>
          <p className="text-[#F4F5F7] flex-1 min-w-0 leading-relaxed">
            {liveInterim?.text || transcripts[transcripts.length - 1]?.text || 'Listening live… speak clearly to see words appear instantly.'}
            {liveInterim?.text && (
              <span className="inline-block w-1.5 h-3.5 bg-[#D4A853] ml-1 align-middle animate-pulse" />
            )}
          </p>
        </div>
      )}

      {/* TOP WORKSPACE: Schedule (Left) + Preview Stage (Middle) + Live Stage (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* 1. SERVICE SCHEDULE (EasyWorship Left Column) */}
        <section className="xl:col-span-3 bg-[#12151D] border border-white/10 rounded-lg p-3.5 flex flex-col justify-between space-y-3">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-300">
                Service Schedule
              </h2>
              <button
                type="button"
                onClick={() =>
                  onAddScheduleItem({
                    title: `Scripture: ${serviceState.liveSlide.title}`,
                    stage: serviceState.currentStage,
                    durationMinutes: 5,
                    assignee: serviceState.activeChannel,
                  })
                }
                className="text-[11px] text-[#D4A853] hover:underline inline-flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Add Current
              </button>
            </div>

            <div className="divide-y divide-white/8 max-h-[300px] overflow-y-auto pr-1">
              {schedule.map((item) => (
                <div
                  key={item.id}
                  onClick={() => onActivateScheduleItem(item.id)}
                  onDoubleClick={async () => {
                    await onActivateScheduleItem(item.id);
                    await onProjectSlide();
                  }}
                  className={`py-2 px-2 rounded cursor-pointer transition-colors flex items-center justify-between gap-2 ${
                    item.status === 'active'
                      ? 'bg-[#D4A853]/15 text-white'
                      : 'hover:bg-white/5 text-neutral-300'
                  }`}
                >
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-medium truncate ${
                        item.status === 'active' ? 'text-[#D4A853]' : 'text-neutral-200'
                      }`}
                    >
                      {item.order}. {item.title}
                    </p>
                    <p className="text-[11px] text-neutral-500 truncate">
                      {item.assignee} · {item.durationMinutes}m
                    </p>
                  </div>
                  <Play className="w-3 h-3 text-neutral-500 shrink-0" />
                </div>
              ))}
            </div>
          </div>

          {/* Pending AI Suggestions (if any queued) */}
          {serviceState.queuedSuggestions.length > 0 && (
            <div className="pt-2.5 border-t border-white/10 space-y-1.5">
              <p className="text-[11px] font-semibold text-[#D4A853]">
                AI Ready Cues ({serviceState.queuedSuggestions.length})
              </p>
              <div className="space-y-1.5 max-h-[120px] overflow-y-auto">
                {serviceState.queuedSuggestions.slice(0, 3).map((sug) => (
                  <div
                    key={sug.id}
                    className="bg-[#0B0D11] border border-white/10 rounded p-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-white truncate">{sug.title}</p>
                      <p className="text-[10px] text-neutral-400 truncate">{sug.body}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onProjectSlide(sug, 'live')}
                        className="px-2 py-1 rounded bg-[#D4A853] text-[#0B0D11] text-[10px] font-bold"
                      >
                        Live
                      </button>
                      <button
                        type="button"
                        onClick={() => onDismissSuggestion(sug.id)}
                        className="p-1 text-neutral-500 hover:text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 2. PREVIEW MONITOR + CLICKABLE SLIDE TILES */}
        <section className="xl:col-span-4 bg-[#12151D] border border-white/10 rounded-lg p-3.5 space-y-3 flex flex-col">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold uppercase tracking-wider text-neutral-300">
              Preview
            </span>
            <span className="text-[11px] text-neutral-400 truncate max-w-[200px]">
              {serviceState.previewSlide.title}
            </span>
          </div>

          <div className="rounded-md overflow-hidden border border-white/15">
            <StageCanvas
              slide={serviceState.previewSlide}
              theme={previewTheme}
              typography={serviceState.stageTypography}
              isPreview
            />
          </div>

          {/* Clickable Song / Slide Tiles (EasyWorship style) */}
          <div className="flex-1 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-neutral-400">
              <span>
                {liveSyncedSong ? `Slides: ${liveSyncedSong.title}` : 'Quick Slide Cues'}
              </span>
              <button
                type="button"
                onClick={() => onProjectSlide()}
                className="text-[#D4A853] hover:underline font-medium"
              >
                Push Preview Live →
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5 max-h-[120px] overflow-y-auto pr-1">
              {liveSyncedSong?.sections.map((sec, idx) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => onProjectSlide(buildSongSlide(liveSyncedSong, idx), 'preview')}
                  onDoubleClick={() => onProjectSlide(buildSongSlide(liveSyncedSong, idx), 'live')}
                  className="text-left p-2 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 transition-colors"
                >
                  <p className="text-[11px] font-semibold text-[#D4A853] truncate">{sec.label}</p>
                  <p className="text-[10px] text-neutral-400 truncate">{sec.lines[0]}</p>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 3. LIVE SANCTUARY OUTPUT MONITOR + STEP CONTROLS */}
        <section className="xl:col-span-5 bg-[#12151D] border border-[#D4A853]/35 rounded-lg p-3.5 space-y-3 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold uppercase tracking-wider text-[#D4A853] inline-flex items-center gap-1.5">
              <Tv className="w-3.5 h-3.5" />
              Live Output
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(() => {
                const activePrimary = serviceState.primaryTranslation || bibleTranslations[0] || 'KJV';
                const installed = bibleCatalog.filter((c) => c.cachedVerseCount > 0);
                const importable = bibleCatalog.filter((c) => c.cachedVerseCount === 0);
                const catalogCodes = new Set(bibleCatalog.map((c) => c.code));
                const extraCodes = bibleTranslations.filter((t) => !catalogCodes.has(t));
                return (
                  <select
                    aria-label="Primary Bible Translation"
                    title="Switch primary Bible translation for live projection and voice detection"
                    value={activePrimary}
                    onChange={(e) => void onSwitchTranslation(e.target.value, 'live')}
                    className="bg-[#0B0D11] border border-[#D4A853]/40 rounded px-2 py-0.5 text-[11px] font-semibold text-[#D4A853] max-w-[155px]"
                  >
                    {bibleCatalog.length > 0 ? (
                      <>
                        {installed.length > 0 && (
                          <optgroup label="Installed Offline">
                            {installed.map((c) => (
                              <option key={c.code} value={c.code}>
                                Bible: {c.code}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {extraCodes.length > 0 && (
                          <optgroup label="Imported">
                            {extraCodes.map((code) => (
                              <option key={code} value={code}>
                                Bible: {code}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {importable.length > 0 && (
                          <optgroup label="Licensed (import / fallback)">
                            {importable.map((c) => (
                              <option key={c.code} value={c.code}>
                                Bible: {c.code} (fallback)
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </>
                    ) : (
                      bibleTranslations.map((t) => (
                        <option key={t} value={t}>
                          Bible: {t}
                        </option>
                      ))
                    )}
                  </select>
                );
              })()}
              <select
                aria-label="Live Translation Language"
                value={serviceState.targetProjectionLanguage}
                onChange={(e) => onTranslateLiveSlide(e.target.value)}
                className="bg-[#0B0D11] border border-white/10 rounded px-2 py-0.5 text-[11px] text-neutral-200"
              >
                <option value="English">Lang: English</option>
                <option value="Yoruba">Translate: Yoruba</option>
                <option value="Hausa">Translate: Hausa</option>
                <option value="Igbo">Translate: Igbo</option>
                <option value="French">Translate: French</option>
                <option value="Nigerian Pidgin">Translate: Pidgin</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ dualTranslationEnabled: !serviceState.dualTranslationEnabled })
                }
                className={`px-2 py-0.5 rounded text-[11px] border ${
                  serviceState.dualTranslationEnabled
                    ? 'bg-[#D4A853] text-[#0B0D11] border-[#D4A853] font-semibold'
                    : 'bg-[#0B0D11] text-neutral-400 border-white/10'
                }`}
              >
                Dual Bible
              </button>
            </div>
          </div>

          <div className="rounded-md overflow-hidden border border-[#D4A853]/60">
            <StageCanvas
              slide={serviceState.liveSlide}
              theme={liveTheme}
              typography={serviceState.stageTypography}
              blackout={serviceState.blackout}
              clearTextOnly={serviceState.clearTextOnly}
              lowerThirdMode={serviceState.lowerThirdMode}
            />
          </div>

          {(() => {
            if (serviceState.liveSlide.type !== 'scripture') return null;
            const fbMatch = serviceState.liveSlide.subtitle?.match(
              /·\s*([A-Za-z0-9]+)\s*\((?:Offline\s+)?Fallback\s+for\s+([A-Za-z0-9]+)\)/i
            );
            if (!fbMatch) return null;
            return (
              <p className="text-[10px] text-amber-300/90 bg-amber-950/30 border border-amber-500/25 rounded px-2.5 py-1">
                Showing {fbMatch[1]} fallback for {fbMatch[2]} — import a licensed {fbMatch[2]} file in the Scripture tab for its exact text.
              </p>
            );
          })()}

          {/* Direct Live Verse / Section Stepper */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-xs text-neutral-300 truncate max-w-[260px]">
              <span className="font-semibold text-white">{serviceState.liveSlide.title}</span>
              {serviceState.liveSlide.verifiedSource && (
                <span className="text-neutral-500"> · {serviceState.liveSlide.verifiedSource}</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => stepScripture(-1)}
                className="px-2.5 py-1 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Prev Verse
              </button>
              <button
                type="button"
                onClick={() => stepScripture(1)}
                className="px-2.5 py-1 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 inline-flex items-center gap-1"
              >
                Next Verse <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Quick Live Stage Text Sizing, Boldness & Inline Edit Bar */}
          {(() => {
            const typo = { ...DEFAULT_STAGE_TYPOGRAPHY, ...(serviceState.stageTypography || {}) };
            const isAuto = typo.fontSizeMode === 'auto';
            return (
              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-white/8 text-[11px]">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateSettings({
                        stageTypography: {
                          fontSizeMode: isAuto ? 'custom' : 'auto',
                        },
                      })
                    }
                    className={`px-2 py-0.5 rounded border font-medium ${
                      isAuto
                        ? 'bg-[#D4A853]/15 border-[#D4A853]/40 text-[#D4A853]'
                        : 'bg-[#0B0D11] border-white/10 text-neutral-300'
                    }`}
                    title="Toggle Auto-Fit Full Screen vs Custom Fixed Size"
                  >
                    {isAuto ? 'Auto-Fit' : `${Math.round(typo.customFontSizePx)}px`}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateSettings({
                        stageTypography: isAuto
                          ? { fontSizeScale: Math.max(0.6, Number((typo.fontSizeScale - 0.1).toFixed(2))) }
                          : { customFontSizePx: Math.max(36, typo.customFontSizePx - 8) },
                      })
                    }
                    className="px-2 py-0.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-neutral-200 font-semibold"
                    title="Decrease stage text size"
                  >
                    A−
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateSettings({
                        stageTypography: isAuto
                          ? { fontSizeScale: Math.min(1.6, Number((typo.fontSizeScale + 0.1).toFixed(2))) }
                          : { customFontSizePx: Math.min(160, typo.customFontSizePx + 8) },
                      })
                    }
                    className="px-2 py-0.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-neutral-200 font-semibold"
                    title="Increase stage text size"
                  >
                    A+
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateSettings({
                        stageTypography: {
                          fontWeight:
                            typo.fontWeight === 'extrabold'
                              ? 'bold'
                              : typo.fontWeight === 'bold'
                              ? 'semibold'
                              : 'extrabold',
                        },
                      })
                    }
                    className={`px-2 py-0.5 rounded border font-extrabold ${
                      typo.fontWeight === 'extrabold'
                        ? 'bg-[#D4A853]/15 border-[#D4A853]/40 text-[#D4A853]'
                        : 'bg-[#0B0D11] border-white/10 text-neutral-200'
                    }`}
                    title={`Weight: ${typo.fontWeight} (click to cycle)`}
                  >
                    {typo.fontWeight === 'extrabold' ? 'B+' : 'B'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateSettings({
                        stageTypography: {
                          textTransform: typo.textTransform === 'uppercase' ? 'none' : 'uppercase',
                        },
                      })
                    }
                    className={`px-2 py-0.5 rounded border font-semibold ${
                      typo.textTransform === 'uppercase'
                        ? 'bg-[#D4A853]/15 border-[#D4A853]/40 text-[#D4A853]'
                        : 'bg-[#0B0D11] border-white/10 text-neutral-300'
                    }`}
                    title="Toggle ALL CAPS on stage output"
                  >
                    AA
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateSettings({
                        stageTypography: {
                          fontFamily: typo.fontFamily === 'serif' ? 'sans' : 'serif',
                        },
                      })
                    }
                    className="px-2 py-0.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-neutral-300"
                    title="Switch between Bold Sans and Classic Serif"
                  >
                    {typo.fontFamily === 'serif' ? 'Serif' : 'Sans'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (editingLiveSlide) {
                      setEditingLiveSlide(false);
                    } else {
                      setLiveEditTitle(serviceState.liveSlide.title);
                      setLiveEditBody(serviceState.liveSlide.body);
                      setEditingLiveSlide(true);
                    }
                  }}
                  className={`px-2 py-0.5 rounded border inline-flex items-center gap-1 ${
                    editingLiveSlide
                      ? 'bg-[#D4A853] text-[#0B0D11] border-[#D4A853] font-semibold'
                      : 'bg-[#0B0D11] hover:bg-white/10 border-white/10 text-neutral-300'
                  }`}
                >
                  <Edit3 className="w-3 h-3" />
                  Edit Text
                </button>
              </div>
            );
          })()}

          {editingLiveSlide && (
            <div className="bg-[#0B0D11] border border-[#D4A853]/40 rounded-md p-2.5 space-y-2">
              <input
                type="text"
                value={liveEditTitle}
                onChange={(e) => setLiveEditTitle(e.target.value)}
                placeholder="Slide title / reference"
                className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1 text-xs text-white"
              />
              <textarea
                rows={3}
                value={liveEditBody}
                onChange={(e) => setLiveEditBody(e.target.value)}
                placeholder="Slide text shown on stage output…"
                className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1 text-xs text-white resize-y"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditingLiveSlide(false)}
                  className="px-2 py-1 rounded text-[11px] text-neutral-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onProjectSlide(
                      {
                        ...serviceState.liveSlide,
                        title: liveEditTitle.trim() || serviceState.liveSlide.title,
                        body: liveEditBody,
                      },
                      'live'
                    );
                    setEditingLiveSlide(false);
                  }}
                  className="px-2.5 py-1 rounded bg-[#D4A853] text-[#0B0D11] text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <Check className="w-3 h-3" /> Apply Live
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* BOTTOM DOCKED EASYWORSHIP RESOURCE BROWSER */}
      <section className="bg-[#12151D] border border-white/10 rounded-lg overflow-hidden">
        {/* Bottom Browser Tabs */}
        <div className="border-b border-white/10 bg-[#0E1117] px-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            {(
              [
                ['live_ai', 'Live Audio & AI Director', Sparkles],
                ['songs', 'Songs & Hymns', Music],
                ['scriptures', 'Scriptures', BookOpen],
                ['themes', 'Backgrounds & Themes', Palette],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setBottomTab(id)}
                className={`px-3.5 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${
                  bottomTab === id
                    ? 'text-white border-[#D4A853] bg-[#12151D]'
                    : 'text-neutral-400 border-transparent hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 text-[#D4A853]" />
                {label}
                {id === 'live_ai' && isListening && bottomTab !== 'live_ai' && (
                  <span className="text-[10px] font-semibold text-emerald-400">(Listening)</span>
                )}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-neutral-500">
            Double-click any song slide, verse, or theme to project live immediately
          </span>
        </div>

        <div className="p-4">
          {/* TAB 1: LIVE AUDIO & AI DIRECTOR (kept mounted via CSS so switching bottom tabs never stops Auto-Listen) */}
          <div
            className={
              bottomTab === 'live_ai'
                ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 items-start'
                : 'hidden'
            }
          >
              <div className="lg:col-span-6 space-y-3">
                <AudioCapturePanel
                  activeChannel={serviceState.activeChannel}
                  onChannelChange={(channel) => onUpdateSettings({ activeChannel: channel })}
                  onTranscriptReceived={(text, channel, _isFinal, refinementId) =>
                    onAnalyzeTranscript(text, channel, refinementId)
                  }
                  onInterimTranscript={onInterimTranscript}
                  onRefineTranscript={onRefineTranscript}
                  onListeningStateChange={setIsListening}
                  dictionaryTerms={dictionaryTerms}
                  externalToggleSignal={micToggleSignal + externalMicToggleSignal}
                />

                {/* Quick 1-click Spoken Service Tests */}
                <div className="bg-[#0B0D11] border border-white/10 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-neutral-400">
                    <span>One-Click Voice Simulation Cues</span>
                    {isAnalyzing && <span className="text-[#D4A853]">Analyzing…</span>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'Verse: John 3:16', ch: 'Pastor' as const, txt: 'Open your Bibles to John chapter 3 verse 16' },
                      { label: 'Cue: "Next"', ch: 'Pastor' as const, txt: 'Next' },
                      { label: 'Cue: "Next verse"', ch: 'Pastor' as const, txt: 'Read the next verse please' },
                      { label: 'Cue: "Go back"', ch: 'Pastor' as const, txt: 'Go back' },
                      { label: 'Cue: "Back to v.5"', ch: 'Pastor' as const, txt: 'Go back to verse five' },
                      { label: 'Cue: "Switch to BSB"', ch: 'Pastor' as const, txt: 'Switch to BSB' },
                      { label: 'Cue: "Read in ASV"', ch: 'Pastor' as const, txt: 'Read it in ASV' },
                      { label: 'Cue: "Back to KJV"', ch: 'Pastor' as const, txt: 'Back to King James' },
                      { label: 'Quote (No Ref): Shepherd', ch: 'Pastor' as const, txt: 'The Lord is my shepherd I shall not want' },
                      { label: 'Quote (No Ref): Rom 8:31', ch: 'Pastor' as const, txt: 'If God be for us who can be against us' },
                      { label: 'Key Point: Point 1', ch: 'Pastor' as const, txt: 'Point number one: Delay is not denial when you walk in obedience.' },
                      { label: 'Sermon Quote', ch: 'Pastor' as const, txt: 'Write this down: Faith is obedience in the presence of uncertainty.' },
                      { label: 'S.S & S 120 (Hymnal)', ch: 'Worship leader' as const, txt: "Let's sing Sacred Songs and Solos number one hundred and twenty" },
                    ].map((cue) => (
                      <button
                        key={cue.label}
                        type="button"
                        disabled={isAnalyzing}
                        onClick={() => onAnalyzeTranscript(cue.txt, cue.ch)}
                        className="px-2.5 py-1 rounded bg-[#12151D] hover:bg-white/10 border border-white/10 text-[11px] text-neutral-200"
                      >
                        {cue.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Suggested Verses + Scrolling Live Transcript & Detected Quotes/Announcements */}
              <div className="lg:col-span-6 space-y-3">
                <div className="bg-[#0B0D11] border border-[#D4A853]/30 rounded-lg p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-[#D4A853] inline-flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5" />
                      Suggested / AI Ready Cues
                      {serviceState.queuedSuggestions.length > 0 && (
                        <span className="text-[10px] font-mono-tabular text-neutral-300">
                          ({serviceState.queuedSuggestions.length})
                        </span>
                      )}
                    </h4>
                    <span className="text-[10px] text-neutral-400">
                      {serviceState.autonomyMode === 'autonomous'
                        ? 'Automatic mode: verified cues also go live'
                        : 'Assisted mode: review & click Go Live'}
                    </span>
                  </div>
                  {(() => {
                    const allCues = serviceState.queuedSuggestions;
                    const typeLabels: Record<ProjectionSlide['type'], string> = {
                      scripture: 'Scripture',
                      hymn: 'Hymn',
                      lyric: 'Lyric',
                      quotation: 'Quote',
                      key_point: 'Key Point',
                      announcement: 'Announcement',
                      sermon_recap: 'Recap',
                      lower_third: 'Lower 3rd',
                      welcome: 'Welcome',
                      blank: 'Slide',
                    };
                    if (allCues.length === 0) {
                      return (
                        <p className="text-[11px] text-neutral-500 py-2">
                          Listening focuses on sermons, Bible references, verbatim/near-verbatim Bible quotations (no reference needed), and live sermon key points. Hymnal passages are only suggested when you explicitly say “hymn”, “hymnal”, “Sacred Songs and Solos”, or “S.S &amp; S”.
                        </p>
                      );
                    }
                    return (
                      <div className="grid grid-cols-1 gap-2 max-h-[220px] overflow-y-auto pr-1">
                        {allCues.slice(0, 6).map((sug) => (
                          <div
                            key={sug.id}
                            className="bg-[#12151D] border border-white/10 rounded-md p-2.5 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-300 bg-white/8 px-1.5 py-0.5 rounded">
                                  {typeLabels[sug.type] || 'Cue'}
                                </span>
                                <span className="text-xs font-bold text-white">{sug.title}</span>
                                <span className="text-[10px] text-[#D4A853]">
                                  {sug.subtitle || `${Math.round((sug.confidence || 0.75) * 100)}% Match`}
                                </span>
                              </div>
                              <p className="text-[11px] text-neutral-300 line-clamp-2">{sug.body}</p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                              <button
                                type="button"
                                onClick={() => onProjectSlide(sug, 'preview')}
                                className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-neutral-200"
                              >
                                Preview
                              </button>
                              <button
                                type="button"
                                onClick={() => onProjectSlide(sug, 'live')}
                                className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-bold"
                              >
                                Go Live
                              </button>
                              <button
                                type="button"
                                onClick={() => onDismissSuggestion(sug.id)}
                                aria-label={`Dismiss ${sug.title}`}
                                className="p-1 text-neutral-500 hover:text-white"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-[#0B0D11] border border-white/10 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-white">Live Heard Transcript</h4>
                    {(isListening || liveInterim) && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        Live Stream
                      </span>
                    )}
                  </div>
                  <div className="max-h-[210px] overflow-y-auto divide-y divide-white/8 pr-1">
                    {liveInterim && (
                      <div className="py-2 space-y-0.5 bg-[#D4A853]/10 -mx-1.5 px-1.5 rounded">
                        <div className="flex justify-between text-[10px] text-emerald-400 font-semibold">
                          <span>{liveInterim.channel} · Hearing Live</span>
                          <span className="font-mono-tabular">NOW</span>
                        </div>
                        <p className="text-xs text-[#F7DF9C]">
                          {liveInterim.text}
                          <span className="inline-block w-1.5 h-3 bg-[#D4A853] ml-1 align-middle animate-pulse" />
                        </p>
                      </div>
                    )}
                    {transcripts.length === 0 && !liveInterim ? (
                      <p className="text-xs text-neutral-500 py-8 text-center">
                        Speak any speech, Bible reference, quotation/paraphrase (no ref needed), or hymn title/number (e.g. “SS&amp;S 120”) with Auto-Listen ON.
                      </p>
                    ) : (
                      [...transcripts].reverse().map((tr) => (
                        <div key={tr.id} className="py-2 space-y-0.5">
                          <div className="flex justify-between text-[10px] text-neutral-500">
                            <span>{tr.channel}</span>
                            <span className="font-mono-tabular">
                              {new Date(tr.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="text-xs text-neutral-200">{tr.text}</p>
                          {tr.detectedIntent && (
                            <p className="text-[11px] text-[#D4A853]">{tr.detectedIntent}</p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="bg-[#0B0D11] border border-white/10 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-white">
                      Sermon Key Points, Quotes &amp; Announcements
                    </h4>
                    {sermon.quotes.length > 0 && (
                      <span className="text-[10px] font-mono-tabular text-[#D4A853]">
                        {sermon.quotes.length} captured
                      </span>
                    )}
                  </div>
                  <div className="max-h-[210px] overflow-y-auto divide-y divide-white/8 pr-1">
                    {sermon.quotes.slice(0, 5).map((q) => (
                      <div key={q.id} className="py-2 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[10px] font-semibold text-[#D4A853]">
                            {q.contentType === 'verbatim' ? 'Verbatim Quote' : 'Key Point'}
                            {q.status === 'projected' ? ' · Shown' : ''}
                          </p>
                          <span className="text-[10px] text-neutral-500 font-mono-tabular">
                            {new Date(q.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-200 line-clamp-2">
                          {q.contentType === 'verbatim' ? `“${q.text}”` : q.text}
                        </p>
                        <button
                          type="button"
                          onClick={() => onQuoteStatus(q.id, 'projected')}
                          className="px-2 py-0.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-semibold"
                        >
                          {q.contentType === 'verbatim' ? 'Project Quote' : 'Display Key Point'}
                        </button>
                      </div>
                    ))}
                    {announcements.slice(0, 3).map((ann) => (
                      <div key={ann.id} className="py-2 space-y-1">
                        <p className="text-xs font-semibold text-white">{ann.title}</p>
                        <p className="text-[11px] text-neutral-400 line-clamp-2">{ann.summary}</p>
                        <button
                          type="button"
                          onClick={() => onAnnouncementStatus(ann.id, 'projected')}
                          className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 text-white text-[10px]"
                        >
                          Project Announcement
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
                </div>
              </div>
          </div>

          {/* TAB 2: EASYWORSHIP-STYLE SONGS & HYMNS BROWSER */}
          {bottomTab === 'songs' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-5 space-y-2">
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={songQuery}
                      onChange={(e) => setSongQuery(e.target.value)}
                      placeholder={`Search ${totalSongCount.toLocaleString()} hymns & songs (SS&S #120, title, lyrics)…`}
                      className="w-full bg-[#0B0D11] border border-white/10 rounded-md pl-8 pr-3 py-1.5 text-xs text-white"
                    />
                  </div>
                  <select
                    aria-label="Filter Hymnal Edition"
                    value={songEdition}
                    onChange={(e) => setSongEdition(e.target.value)}
                    className="max-w-[170px] bg-[#0B0D11] border border-white/10 rounded-md px-2 py-1.5 text-xs text-neutral-200"
                  >
                    <option value="all">All ({totalSongCount.toLocaleString()})</option>
                    {hymnalEditions.map((ed) => (
                      <option key={ed.name} value={ed.name}>
                        {ed.name} ({ed.count.toLocaleString()})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="text-[11px] text-neutral-500 flex items-center justify-between px-0.5">
                  <span>
                    Showing {filteredSongs.length} of {totalSongMatches.toLocaleString()} matches
                  </span>
                  <span>Double-click to go live</span>
                </div>
                <div className="divide-y divide-white/8 max-h-[195px] overflow-y-auto border border-white/10 rounded-md bg-[#0B0D11]">
                  {filteredSongs.map((sg) => (
                    <button
                      key={sg.id}
                      type="button"
                      onClick={() => setSelectedBrowserSong(sg)}
                      onDoubleClick={() => onProjectSlide(buildSongSlide(sg, 0), 'live')}
                      className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                        activeBrowserSong?.id === sg.id
                          ? 'bg-[#D4A853]/15 text-white'
                          : 'hover:bg-white/5 text-neutral-300'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="truncate font-medium block">{sg.title}</span>
                        <span className="text-[10px] text-neutral-500 truncate block">
                          {sg.hymnalEdition || sg.artistOrAuthor}
                        </span>
                      </div>
                      <span className="text-[11px] text-[#D4A853] font-mono-tabular shrink-0">
                        {sg.hymnNumber ? `#${sg.hymnNumber}` : sg.language}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="md:col-span-7 space-y-2">
                {activeBrowserSong && (
                  <>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white">
                        {activeBrowserSong.title} — {activeBrowserSong.artistOrAuthor}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onAddScheduleItem({
                            title: activeBrowserSong.title,
                            stage: activeBrowserSong.category === 'hymn' ? 'Congregational hymns' : 'Slow worship',
                            durationMinutes: 6,
                            assignee: 'Worship Team',
                            linkedSongId: activeBrowserSong.id,
                          })
                        }
                        className="text-[11px] text-[#D4A853] hover:underline"
                      >
                        + Add to Schedule
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[210px] overflow-y-auto pr-1">
                      {activeBrowserSong.sections.map((sec, idx) => (
                        <div
                          key={sec.id}
                          onClick={() => onProjectSlide(buildSongSlide(activeBrowserSong, idx), 'preview')}
                          onDoubleClick={() => onProjectSlide(buildSongSlide(activeBrowserSong, idx), 'live')}
                          className="p-2.5 rounded bg-[#0B0D11] hover:border-[#D4A853]/50 border border-white/10 cursor-pointer flex flex-col justify-between gap-2"
                        >
                          <div>
                            <p className="text-[11px] font-semibold text-[#D4A853]">{sec.label}</p>
                            <p className="text-xs text-neutral-200 whitespace-pre-line mt-1 line-clamp-3">
                              {sec.lines.join('\n')}
                            </p>
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onProjectSlide(buildSongSlide(activeBrowserSong, idx), 'preview');
                              }}
                              className="px-2 py-0.5 rounded bg-white/5 text-[10px] text-neutral-200"
                            >
                              Preview
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onProjectSlide(buildSongSlide(activeBrowserSong, idx), 'live');
                              }}
                              className="px-2 py-0.5 rounded bg-[#D4A853] text-[#0B0D11] text-[10px] font-semibold"
                            >
                              Go Live
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: EASYWORSHIP-STYLE SCRIPTURE BROWSER */}
          {bottomTab === 'scriptures' && (
            <div className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runBibleSearch();
                }}
                className="flex flex-wrap gap-2"
              >
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={bibleQuery}
                    onChange={(e) => setBibleQuery(e.target.value)}
                    placeholder='Search by reference or quote/paraphrase (e.g. "Psalm 23:1", "no weapon formed against me", "do not worry")'
                    className="w-full bg-[#0B0D11] border border-white/10 rounded-md pl-8 pr-3 py-1.5 text-xs text-white"
                  />
                </div>
                <select
                  value={bibleTranslation}
                  onChange={(e) => setBibleTranslation(e.target.value)}
                  className="bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-white"
                >
                  {bibleTranslations.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={isSearchingBible}
                  className="px-4 py-1.5 rounded-md bg-[#D4A853] text-[#0B0D11] text-xs font-semibold"
                >
                  {isSearchingBible ? 'Looking up…' : 'Lookup Verse'}
                </button>
              </form>

              <div className="flex flex-wrap gap-1">
                {bibleBooks.slice(0, 18).map((bk) => (
                  <button
                    key={bk}
                    type="button"
                    onClick={() => {
                      const q = `${bk} 1:1`;
                      setBibleQuery(q);
                      runBibleSearch(q, bibleTranslation);
                    }}
                    className="px-2 py-0.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/8 text-[11px] text-neutral-300"
                  >
                    {bk}
                  </button>
                ))}
              </div>

              <div className="divide-y divide-white/8 max-h-[170px] overflow-y-auto bg-[#0B0D11] border border-white/10 rounded-md">
                {bibleResults.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-5 text-center">
                    Lookup any verse across all 66 books — single-click to Preview, double-click or click Go Live to project.
                  </p>
                ) : (
                  bibleResults.map((v) => {
                    const slide: ProjectionSlide = {
                      id: `slide-bib-${v.book}-${v.chapter}-${v.verse}-${Date.now()}`,
                      type: 'scripture',
                      title: `${v.book} ${v.chapter}:${v.verse}`,
                      body: v.text,
                      subtitle: `${v.book} ${v.chapter}:${v.verse} · ${v.translation}`,
                      themeId: 'theme-scripture',
                      verifiedSource: `Verified Bible Store (${v.translation})`,
                      confidence: 1.0,
                      timestamp: new Date().toISOString(),
                    };
                    return (
                      <div
                        key={`${v.translation}-${v.book}-${v.chapter}-${v.verse}`}
                        onClick={() => onProjectSlide(slide, 'preview')}
                        onDoubleClick={() => onProjectSlide(slide, 'live')}
                        className="px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-white/5 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <span className="text-xs font-semibold text-[#D4A853]">
                            {v.book} {v.chapter}:{v.verse} ({v.translation})
                          </span>
                          <p className="text-xs text-neutral-200 line-clamp-2">{v.text}</p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onProjectSlide(slide, 'live');
                          }}
                          className="px-3 py-1 rounded bg-[#D4A853] text-[#0B0D11] text-[11px] font-semibold shrink-0"
                        >
                          Go Live
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 4: BACKGROUNDS & VISUAL THEMES */}
          {bottomTab === 'themes' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
              {themes.map((t) => {
                const isLive = serviceState.liveSlide.themeId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      onProjectSlide(
                        { ...serviceState.previewSlide, themeId: t.id, customSvgBackdrop: undefined },
                        'preview'
                      )
                    }
                    onDoubleClick={() =>
                      onProjectSlide(
                        { ...serviceState.liveSlide, themeId: t.id, customSvgBackdrop: undefined },
                        'live'
                      )
                    }
                    className={`text-left rounded-md overflow-hidden border transition-colors ${
                      isLive ? 'border-[#D4A853]' : 'border-white/10 hover:border-white/30'
                    }`}
                  >
                    <div className="h-16 relative bg-[#080A0F]" style={{ background: t.gradientCss }}>
                      {t.imageUrl && (
                        <img
                          src={t.imageUrl}
                          alt={t.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover opacity-85"
                        />
                      )}
                    </div>
                    <div className="p-2 bg-[#0B0D11]">
                      <p className="text-[11px] font-semibold text-white truncate">{t.name}</p>
                      <p className="text-[10px] text-neutral-400 truncate">{t.stageAffinity}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
