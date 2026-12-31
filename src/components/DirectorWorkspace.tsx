import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  EyeOff,
  Home,
  Image as ImageIcon,
  Layers,
  Lock,
  Mic,
  Music,
  Palette,
  Play,
  Plus,
  RotateCcw,
  Search,
  Snowflake,
  Sparkles,
  Subtitles,
  Tv,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  buildChronologicalHymnCues,
  buildChronologicalHymnSlide,
  findHymnCueIndexForPosition,
  findHymnCueIndexForSlide,
  findThemeById,
  preparedSlideToProjectionSlide,
  resolveSlideTheme,
} from '../../shared/slideUtils.ts';
import type {
  AnnouncementItem,
  AudioChannelRole,
  BibleTranslationCatalogItem,
  BibleVerseRecord,
  IntelligenceCategory,
  ListeningMode,
  ManualScriptureReference,
  PreparedSlide,
  ProjectionSlide,
  ProviderModelOption,
  ScheduleItem,
  SermonModeOverride,
  SermonState,
  ServiceStage,
  ServiceState,
  SongRecord,
  TranscriptEntry,
  UnfreezeBehavior,
  UploadedMediaItem,
  VisualTheme,
} from '../../shared/types.ts';
import { AudioCapturePanel, type TranscriptSegmentMeta } from './AudioCapturePanel.tsx';
import { LiveLogoStudioPanel } from './LiveLogoStudioPanel.tsx';
import { ManualBibleNavigator } from './ManualBibleNavigator.tsx';
import { PreviewSongHymnDeck } from './PreviewSongHymnDeck.tsx';
import { DEFAULT_STAGE_TYPOGRAPHY, StageCanvas } from './StageCanvas.tsx';
import { ThemeBackdrop } from './ThemeBackdropRenderer.tsx';
import { ThemeLibraryBrowser } from './ThemeLibraryBrowser.tsx';
import {
  CollapsibleSubCard,
  usePanelCollapse,
  WorkspaceTileBoard,
  type WorkspaceTileConfig,
} from './WorkspaceTileBoard.tsx';

type BottomResourceTab = 'songs' | 'scriptures' | 'slides' | 'themes' | 'live_ai';

interface DirectorWorkspaceProps {
  serviceState: ServiceState;
  providers: ProviderModelOption[];
  selectedProviders: Record<IntelligenceCategory, string>;
  preparedSlides: PreparedSlide[];
  themes: VisualTheme[];
  uploadedMedia?: UploadedMediaItem[];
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
  stageCaption?: { text: string; isInterim: boolean; updatedAt: number } | null;
  isAnalyzing: boolean;
  dictionaryTerms: string[];
  externalMicToggleSignal?: number;
  onListeningStateChange?: (listening: boolean) => void;
  onAnalyzeTranscript: (
    text: string,
    channel: AudioChannelRole,
    refinementId?: string,
    meta?: TranscriptSegmentMeta
  ) => Promise<void>;
  onInterimTranscript: (text: string, channel: AudioChannelRole, runCueCheck?: boolean) => void;
  onRefineTranscript?: (
    text: string,
    channel: AudioChannelRole,
    refinementId: string,
    meta?: { engineId?: string; confidence?: number }
  ) => void;
  onSendCommand: (command: string) => Promise<void>;
  onUpdateSettings: (patch: Record<string, unknown>) => Promise<void>;
  onProjectSlide: (slide?: ProjectionSlide, target?: 'live' | 'preview') => Promise<void>;
  onProjectManualPassage: (params: {
    book: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
    translation: string;
    target: 'preview' | 'live';
    pinManual?: boolean;
    optimisticSlide?: ProjectionSlide;
  }) => Promise<void>;
  onReturnManualRef: (
    target?: 'preview' | 'live',
    ref?: ManualScriptureReference,
    translation?: string
  ) => Promise<void>;
  pendingActions?: Set<string>;
  onStepScripture: (delta: 1 | -1) => Promise<void>;
  onFreezeDisplay?: () => Promise<void>;
  onUnfreezeDisplay?: (behavior?: UnfreezeBehavior) => Promise<void>;
  onMediaUpdated: (payload: {
    visualThemes?: VisualTheme[];
    uploadedMedia?: UploadedMediaItem[];
    serviceState?: ServiceState;
  }) => void;
  onSetUniversalTheme: (
    themeId: string | null,
    opts?: { manualOverride?: boolean; resumeAuto?: boolean }
  ) => Promise<void>;
  onSwitchToOffline: () => void;
  onOpenSlidesStudio: (slideId?: string) => void;
  onDismissSuggestion: (id: string) => Promise<void>;
  onActivateScheduleItem: (id: string) => Promise<void>;
  onAddScheduleItem: (item: Partial<ScheduleItem>) => Promise<void>;
  onAnnouncementStatus: (id: string, status: AnnouncementItem['status']) => Promise<void>;
  onQuoteStatus: (id: string, status: 'approved' | 'projected' | 'dismissed') => Promise<void>;
  onTranslateLiveSlide: (language: string) => Promise<void>;
  onSwitchTranslation: (translation: string, target?: 'live' | 'preview') => Promise<void>;
  onAudioSignal?: (signal: {
    kind: 'singing_detected' | 'singing_stopped';
    confidence: number;
    intensity: number;
  }) => void;
  onBroadcastKeyPointNow?: () => Promise<{ ok: boolean; message?: string }>;
  onBroadcastNextAnnouncement?: () => Promise<{ ok: boolean; message?: string }>;
  onCreateSong?: (song: SongRecord) => Promise<void>;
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
  providers,
  selectedProviders,
  preparedSlides,
  themes,
  uploadedMedia = [],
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
  stageCaption = null,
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
  onProjectManualPassage,
  onReturnManualRef,
  pendingActions = new Set<string>(),
  onStepScripture,
  onFreezeDisplay,
  onUnfreezeDisplay,
  onMediaUpdated,
  onSetUniversalTheme,
  onSwitchToOffline,
  onOpenSlidesStudio,
  onDismissSuggestion,
  onActivateScheduleItem,
  onAddScheduleItem,
  onAnnouncementStatus,
  onQuoteStatus,
  onTranslateLiveSlide,
  onSwitchTranslation,
  onAudioSignal,
  onBroadcastKeyPointNow,
  onBroadcastNextAnnouncement,
  onCreateSong,
}: DirectorWorkspaceProps) {
  const [broadcastBusy, setBroadcastBusy] = useState<'kp' | 'ann' | 'overview' | null>(null);
  const [broadcastFeedback, setBroadcastFeedback] = useState<string | null>(null);
  const [logoTileCollapsed, , setLogoTileCollapsed] = usePanelCollapse(
    'director-main:persistent-live-logo',
    true
  );
  const [bottomTab, setBottomTab] = useState<BottomResourceTab>('live_ai');
  const [insightsViewTab, setInsightsViewTab] = useState<'auto' | 'sermon' | 'announcements'>('auto');

  // Quick Slide composer state directly inside Director tab
  const [quickSlideType, setQuickSlideType] = useState<
    'announcement' | 'key_point' | 'sermon_overview' | 'welcome' | 'lower_third'
  >('announcement');
  const [quickSlideTitle, setQuickSlideTitle] = useState('');
  const [quickSlideBody, setQuickSlideBody] = useState('');
  const [quickSlideSubtitle, setQuickSlideSubtitle] = useState('');
  const [quickSlideThemeId, setQuickSlideThemeId] = useState<string>('auto');
  const [quickSlideBgImageUrl, setQuickSlideBgImageUrl] = useState<string | undefined>(undefined);
  const [quickSlideBgVideoUrl, setQuickSlideBgVideoUrl] = useState<string | undefined>(undefined);
  const [quickSlideBgColor, setQuickSlideBgColor] = useState<string | undefined>(undefined);
  const [quickSlideScrimOpacity, setQuickSlideScrimOpacity] = useState<number>(0.55);
  const [quickSlideTitleSizePx, setQuickSlideTitleSizePx] = useState<number>(108);
  const [quickSlideBodySizePx, setQuickSlideBodySizePx] = useState<number>(60);
  const [quickSlideUploadingBg, setQuickSlideUploadingBg] = useState(false);
  const [quickSlideUploadError, setQuickSlideUploadError] = useState<string | null>(null);
  const [quickSlideFeedback, setQuickSlideFeedback] = useState<string | null>(null);
  const quickSlideBgInputRef = useRef<HTMLInputElement | null>(null);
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
  const [audioError, setAudioError] = useState<{
    message: string;
    showOfflineOffer: boolean;
  } | null>(null);

  // Backgrounds & Themes upload + AI generation
  const bgUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingBg, setUploadingBg] = useState(false);
  const [bgPrompt, setBgPrompt] = useState('');
  const [bgModelId, setBgModelId] = useState<string>(
    selectedProviders.visual_composition || 'auto'
  );
  const [bgApplyToAll, setBgApplyToAll] = useState(true);
  const [generatingBg, setGeneratingBg] = useState(false);
  const [generatingMsgTheme, setGeneratingMsgTheme] = useState(false);
  const [bgStatus, setBgStatus] = useState<string | null>(null);
  const [bgFailoverNote, setBgFailoverNote] = useState<string | null>(null);
  const [bgShowOfflineOffer, setBgShowOfflineOffer] = useState(false);

  useEffect(() => {
    if (serviceState.primaryTranslation) {
      setBibleTranslation(serviceState.primaryTranslation);
    }
  }, [serviceState.primaryTranslation]);

  const liveTranscriptBarScrollRef = useRef<HTMLDivElement | null>(null);
  const latestTranscriptText =
    liveInterim?.text ||
    transcripts[transcripts.length - 1]?.text ||
    'Listening live… speak clearly to see words appear instantly.';

  useEffect(() => {
    const el = liveTranscriptBarScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [latestTranscriptText]);

  useEffect(() => {
    onListeningStateChange?.(isListening);
  }, [isListening, onListeningStateChange]);

  // Inline live slide text editor
  const [editingLiveSlide, setEditingLiveSlide] = useState(false);
  const [liveEditTitle, setLiveEditTitle] = useState('');
  const [liveEditBody, setLiveEditBody] = useState('');

  const previewTheme = findThemeById(serviceState.previewSlide.themeId, themes) || themes[0];
  const activeUniversalTheme = serviceState.universalThemeId
    ? findThemeById(serviceState.universalThemeId, themes) || null
    : null;
  const motionSpeed = serviceState.backgroundMotionSpeed ?? 1;
  const motionPaused = Boolean(serviceState.backgroundMotionPaused);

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

  const visibleSongIdForSync =
    (serviceState.displayFrozen && serviceState.frozenSlide
      ? serviceState.frozenSlide.songId
      : serviceState.liveSlide.songId) || serviceState.lyricSync.songId;

  useEffect(() => {
    const syncedId = visibleSongIdForSync;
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
  }, [visibleSongIdForSync, songs, remoteSyncedSong?.id]);

  const activeBrowserSong = selectedBrowserSong || filteredSongs[0] || songs[0] || null;
  const liveSyncedSong =
    songs.find((s) => s.id === visibleSongIdForSync) ||
    (remoteSyncedSong?.id === visibleSongIdForSync ? remoteSyncedSong : null) ||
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

  function stepScripture(delta: number) {
    if (serviceState.liveSlide.type !== 'scripture' && !serviceState.activeScriptureAnchor) {
      return;
    }
    void onStepScripture(delta > 0 ? 1 : -1);
  }

  async function handleUploadBackground(file: File) {
    setUploadingBg(true);
    setBgStatus(null);
    setBgFailoverNote(null);
    setBgShowOfflineOffer(false);
    try {
      const params = new URLSearchParams({
        category: 'background',
        addAsTheme: '1',
        filename: file.name,
      });
      const resp = await fetch(`/api/media/upload?${params.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      const json = (await resp.json()) as {
        theme?: VisualTheme | null;
        visualThemes?: VisualTheme[];
        uploadedMedia?: UploadedMediaItem[];
        serviceState?: ServiceState;
        error?: string;
      };
      if (!resp.ok) {
        setBgStatus(json.error || 'Upload failed. Use PNG, JPG, WebP, GIF (≤15 MB), or MP4/WebM (≤45 MB).');
        return;
      }
      onMediaUpdated({
        visualThemes: json.visualThemes,
        uploadedMedia: json.uploadedMedia,
        serviceState: json.serviceState,
      });
      if (json.theme) {
        await onProjectSlide(
          { ...serviceState.previewSlide, themeId: json.theme.id, customSvgBackdrop: undefined },
          'preview'
        );
        setBgStatus(`Uploaded "${json.theme.name}" and applied to Preview.`);
      }
    } catch (err) {
      setBgStatus(err instanceof Error ? err.message : 'Background upload failed.');
    } finally {
      setUploadingBg(false);
    }
  }

  async function handleDeleteCustomTheme(id: string) {
    setBgStatus(null);
    try {
      const resp = await fetch(`/api/themes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const json = (await resp.json()) as {
        visualThemes?: VisualTheme[];
        uploadedMedia?: UploadedMediaItem[];
        serviceState?: ServiceState;
        error?: string;
      };
      if (!resp.ok) {
        setBgStatus(json.error || 'Could not delete theme.');
        return;
      }
      onMediaUpdated({
        visualThemes: json.visualThemes,
        uploadedMedia: json.uploadedMedia,
        serviceState: json.serviceState,
      });
    } catch (err) {
      setBgStatus(err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function handleGenerateBackground(e: React.FormEvent) {
    e.preventDefault();
    if (!bgPrompt.trim() || generatingBg) return;
    setGeneratingBg(true);
    setBgStatus(null);
    setBgFailoverNote(null);
    setBgShowOfflineOffer(false);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 55_000);
    try {
      const resp = await fetch('/api/ai/generate-visual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          moodPrompt: bgPrompt.trim(),
          stage: serviceState.currentStage,
          modelId: bgModelId,
          saveAsTheme: true,
          applyToAll: bgApplyToAll,
        }),
      });
      const json = (await resp.json()) as {
        providerUsed?: string;
        failoverNote?: string;
        allOnlineFailed?: boolean;
        visualThemes?: VisualTheme[];
        serviceState?: ServiceState;
        error?: string;
      };
      if (!resp.ok) {
        setBgStatus(json.error || 'Background generation failed.');
        if (json.allOnlineFailed) setBgShowOfflineOffer(true);
        return;
      }
      if (json.failoverNote) setBgFailoverNote(json.failoverNote);
      onMediaUpdated({
        visualThemes: json.visualThemes,
        serviceState: json.serviceState,
      });
      const dest = bgApplyToAll ? 'and applied to all slides.' : 'and sent to Preview.';
      setBgStatus(
        json.providerUsed ? `Backdrop created (${json.providerUsed}) ${dest}` : `Backdrop created ${dest}`
      );
      setBgPrompt('');
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setBgStatus('Backdrop generation timed out. Try another model or upload from PC.');
      } else {
        setBgStatus(err instanceof Error ? err.message : 'Backdrop generation failed.');
      }
    } finally {
      clearTimeout(timer);
      setGeneratingBg(false);
    }
  }

  async function handleGenerateThemeFromMessage() {
    if (generatingMsgTheme || generatingBg) return;
    setGeneratingMsgTheme(true);
    setBgStatus(null);
    setBgFailoverNote(null);
    setBgShowOfflineOffer(false);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const resp = await fetch('/api/themes/generate-from-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          modelId: bgModelId,
          applyToAll: true,
        }),
      });
      const json = (await resp.json()) as {
        theme?: VisualTheme;
        providerUsed?: string;
        failoverNote?: string;
        allOnlineFailed?: boolean;
        visualThemes?: VisualTheme[];
        serviceState?: ServiceState;
        error?: string;
      };
      if (!resp.ok) {
        setBgStatus(json.error || 'Could not generate a theme from the message.');
        if (json.allOnlineFailed) setBgShowOfflineOffer(true);
        return;
      }
      if (json.failoverNote) setBgFailoverNote(json.failoverNote);
      onMediaUpdated({
        visualThemes: json.visualThemes,
        serviceState: json.serviceState,
      });
      const label = json.theme?.name ? `"${json.theme.name}"` : 'New theme';
      setBgStatus(
        json.providerUsed
          ? `Theme ${label} generated (${json.providerUsed}) and applied to all slides.`
          : `Theme ${label} generated and applied to all slides.`
      );
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setBgStatus('Theme generation timed out. Try again or pick an existing theme.');
      } else {
        setBgStatus(err instanceof Error ? err.message : 'Could not generate a theme from the message.');
      }
    } finally {
      clearTimeout(timer);
      setGeneratingMsgTheme(false);
    }
  }

  function buildSongSlide(song: SongRecord, sectionIdx: number): ProjectionSlide {
    const cues = buildChronologicalHymnCues(song, 2);
    const sec = song.sections[sectionIdx] || song.sections[0];
    const startCueIdx = sec ? findHymnCueIndexForPosition(cues, sec.id, 0) : 0;
    const built = buildChronologicalHymnSlide(song, startCueIdx, 2);
    if (built) return built;
    return {
      id: `slide-${song.id}-${sec?.id || 's0'}-${Date.now()}`,
      type: song.category === 'hymn' ? 'hymn' : 'lyric',
      title: song.title,
      body: sec ? sec.lines.join('\n') : song.openingLine,
      subtitle: `${sec?.label || 'Verse 1'} · ${song.title}`,
      metadataLine: song.hymnalEdition
        ? `${song.hymnalEdition}${song.hymnNumber ? ` #${song.hymnNumber}` : ''}`
        : song.artistOrAuthor,
      themeId: song.category === 'hymn' ? 'theme-scripture' : 'theme-worship',
      verifiedSource: song.source,
      songId: song.id,
      sectionId: sec?.id,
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

  function collectSermonOverviewCitations(): string {
    const rawRefs: string[] = [];
    for (const item of sermon.scriptureIndex || []) {
      if (item.reference) rawRefs.push(item.reference);
    }
    for (const pt of sermon.outline || []) {
      for (const ref of pt.scriptures || []) {
        if (ref) rawRefs.push(ref);
      }
    }
    for (const q of sermon.quotes || []) {
      if (q.associatedScripture) rawRefs.push(q.associatedScripture);
    }
    if (serviceState.activeScriptureAnchor) {
      const a = serviceState.activeScriptureAnchor;
      rawRefs.push(`${a.book} ${a.chapter}:${a.verse}`);
    }
    const seen = new Set<string>();
    const clean: string[] = [];
    for (const raw of rawRefs) {
      const normalized = String(raw || '')
        .replace(/\s*\([^)]*\)\s*/g, ' ')
        .replace(/["“”].*$/, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!normalized || normalized.length > 48) continue;
      const key = normalized.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      clean.push(normalized);
      if (clean.length >= 6) break;
    }
    return clean.join(', ');
  }

  async function handleQuickSlideUploadBackground(file: File) {
    setQuickSlideUploadingBg(true);
    setQuickSlideUploadError(null);
    setQuickSlideFeedback(null);
    try {
      const params = new URLSearchParams({
        category: 'background',
        addAsTheme: '1',
        filename: file.name,
      });
      const resp = await fetch(`/api/media/upload?${params.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      const json = (await resp.json()) as {
        item?: UploadedMediaItem;
        theme?: VisualTheme | null;
        visualThemes?: VisualTheme[];
        uploadedMedia?: UploadedMediaItem[];
        serviceState?: ServiceState;
        error?: string;
      };
      if (!resp.ok) {
        setQuickSlideUploadError(
          json.error || 'Upload failed. Use PNG, JPG, WebP, GIF (≤15 MB), or MP4/WebM (≤45 MB).'
        );
        return;
      }
      onMediaUpdated({
        visualThemes: json.visualThemes,
        uploadedMedia: json.uploadedMedia,
        serviceState: json.serviceState,
      });
      if (json.theme) {
        setQuickSlideThemeId(json.theme.id);
        setQuickSlideBgImageUrl(undefined);
        setQuickSlideBgVideoUrl(undefined);
        setQuickSlideBgColor(undefined);
        setQuickSlideFeedback(
          `Uploaded "${json.theme.name}" — applied & added to Background Library.`
        );
      } else if (json.item) {
        const isVideo =
          json.item.mimeType?.toLowerCase().startsWith('video/') ||
          file.type.toLowerCase().startsWith('video/');
        setQuickSlideBgVideoUrl(isVideo ? json.item.url : undefined);
        setQuickSlideBgImageUrl(isVideo ? undefined : json.item.url);
        setQuickSlideBgColor(undefined);
        setQuickSlideFeedback(
          `Uploaded "${json.item.name}" — applied & added to Uploaded / AI.`
        );
      }
    } catch (err) {
      setQuickSlideUploadError(
        err instanceof Error ? err.message : 'Background upload failed.'
      );
    } finally {
      setQuickSlideUploadingBg(false);
    }
  }

  function buildQuickSlidePayload(): ProjectionSlide | null {
    const title = quickSlideTitle.trim();
    const body = quickSlideBody.trim();
    const subtitle = quickSlideSubtitle.trim();
    const hasCustomMedia = Boolean(
      quickSlideBgImageUrl || quickSlideBgVideoUrl || quickSlideBgColor
    );
    const hasExplicitTheme = quickSlideThemeId !== 'auto';
    if (!title && !body && !hasCustomMedia && !hasExplicitTheme) return null;

    const defaultTheme =
      quickSlideType === 'welcome'
        ? 'theme-worship'
        : quickSlideType === 'announcement'
        ? 'theme-broadcast-clean'
        : 'theme-sermon';
    const resolvedThemeId = hasExplicitTheme ? quickSlideThemeId : defaultTheme;
    const chosenTheme = findThemeById(resolvedThemeId, themes);
    const isMediaOnlyPhoto = !title && !body && (Boolean(quickSlideBgImageUrl || quickSlideBgVideoUrl) || Boolean(chosenTheme?.imageUrl || chosenTheme?.videoUrl));
    const hasCustomVisual =
      hasCustomMedia ||
      hasExplicitTheme ||
      quickSlideTitleSizePx !== 108 ||
      quickSlideBodySizePx !== 60 ||
      Math.abs(quickSlideScrimOpacity - 0.55) > 0.01;

    const resolvedTitle =
      title ||
      (isMediaOnlyPhoto
        ? ''
        : quickSlideType === 'sermon_overview'
        ? sermon.title || 'Sunday Sermon'
        : quickSlideType === 'announcement'
        ? 'Church Announcement'
        : quickSlideType === 'welcome'
        ? serviceState.churchName
        : 'Quick Slide');
    const resolvedBody =
      quickSlideType === 'sermon_overview'
        ? body || collectSermonOverviewCitations()
        : isMediaOnlyPhoto
        ? ''
        : body || title;
    const resolvedSubtitle =
      subtitle ||
      (quickSlideType === 'sermon_overview'
        ? sermon.speaker || 'Minister'
        : serviceState.churchName);

    const customLayout =
      quickSlideType !== 'sermon_overview' && quickSlideType !== 'lower_third' && hasCustomVisual
        ? {
            template: (isMediaOnlyPhoto
              ? 'photo'
              : quickSlideType === 'welcome'
              ? 'welcome'
              : quickSlideType === 'announcement'
              ? 'announcement'
              : 'custom') as PreparedSlide['template'],
            photoMode: (isMediaOnlyPhoto ? 'plain' : 'overlay') as 'plain' | 'overlay',
            photoFit: 'cover' as const,
            overlayPosition: 'center' as const,
            kicker:
              isMediaOnlyPhoto
                ? undefined
                : quickSlideType === 'announcement'
                ? 'Church Announcement'
                : quickSlideType === 'key_point'
                ? 'Key Point'
                : undefined,
            footer: isMediaOnlyPhoto ? undefined : resolvedSubtitle,
            backgroundImageUrl: quickSlideBgImageUrl,
            backgroundVideoUrl: quickSlideBgVideoUrl,
            backgroundColor: quickSlideBgColor,
            showLogo: false,
            showChurchName: false,
            fontFamily: 'sans' as const,
            fontWeight: 'bold' as const,
            textAlign: 'center' as const,
            titleSizePx: quickSlideTitleSizePx,
            bodySizePx: quickSlideBodySizePx,
            textColor: chosenTheme?.textColor || '#F8FAFC',
            accentColor: chosenTheme?.accentColor || '#D4A853',
            scrimOpacity: isMediaOnlyPhoto ? 0 : quickSlideScrimOpacity,
          }
        : undefined;

    return {
      id: `slide-quick-${Date.now()}`,
      type: quickSlideType,
      title: resolvedTitle,
      body: resolvedBody,
      subtitle: resolvedSubtitle,
      metadataLine: serviceState.churchName,
      themeId: resolvedThemeId,
      customLayout,
      verifiedSource:
        quickSlideType === 'sermon_overview' ? 'Sermon Overview' : 'Director Quick Slide',
      confidence: 1,
      timestamp: new Date().toISOString(),
    };
  }

  async function projectSermonOverview(target: 'preview' | 'live' = 'live') {
    setBroadcastBusy('overview');
    setBroadcastFeedback(null);
    try {
      const resp = await fetch('/api/sermon/overview-slide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target }),
      });
      const data = (await resp.json()) as { ok?: boolean; slide?: ProjectionSlide; error?: string };
      if (!resp.ok || !data.ok) {
        setBroadcastFeedback(data.error || 'Could not project Sermon Overview.');
      } else {
        setBroadcastFeedback(
          target === 'live' ? 'Sermon Overview projected live.' : 'Sermon Overview sent to Preview.'
        );
      }
    } catch {
      // Fallback directly via onProjectSlide if network call fails
      await onProjectSlide(
        {
          id: `slide-sermon-overview-${Date.now()}`,
          type: 'sermon_overview',
          title: sermon.title || sermon.centralTheme || 'Sunday Sermon',
          body: collectSermonOverviewCitations(),
          subtitle: sermon.speaker || 'Minister',
          metadataLine: serviceState.churchName,
          themeId: 'theme-sermon',
          verifiedSource: 'Sermon Overview',
          confidence: 1,
          timestamp: new Date().toISOString(),
        },
        target
      );
    } finally {
      setBroadcastBusy(null);
    }
  }

  const inSermonQueueMode = Boolean(serviceState.sermonModeActive);
  const allQueuedCues = serviceState.queuedSuggestions;
  const scripturalCues = allQueuedCues.filter((c) => c.type === 'scripture');
  // Global announcements remain visible in Suggestions across ALL modes (including Sermon Mode);
  // Key points, preacher quotes & sermon recaps remain strictly locked to Sermon Mode only.
  const summaryAndInsightCues = allQueuedCues.filter((c) => {
    if (c.type === 'scripture') return false;
    if (inSermonQueueMode) {
      return true;
    }
    return c.type !== 'key_point' && c.type !== 'quotation' && c.type !== 'sermon_recap';
  });
  const autoStageSummariesOn = inSermonQueueMode
    ? serviceState.autoKeyPointBroadcastEnabled !== false
    : serviceState.autoBroadcastAnnouncements !== false;
  const queueTypeLabels: Record<ProjectionSlide['type'], string> = {
    scripture: 'Scripture',
    hymn: 'Hymn',
    lyric: 'Lyric',
    quotation: 'Quote',
    key_point: 'Key Point',
    announcement: 'Announcement',
    sermon_recap: 'AI Summary',
    sermon_overview: 'Sermon Overview',
    lower_third: 'Lower 3rd',
    welcome: 'Welcome',
    blank: 'Slide',
    prepared: 'Slide',
  };

  const liveAiSubTiles: WorkspaceTileConfig[] = [
    {
      id: 'audio-capture',
      title: 'Live Audio & Speech Input',
      icon: <Mic className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: isListening ? 'Listening live' : 'Standby',
      className: 'lg:col-span-6',
      keepMountedWhenCollapsed: true,
      bodyClassName: 'p-2.5',
      content: (
        <AudioCapturePanel
          activeChannel={serviceState.activeChannel}
          engineMode={serviceState.engineMode}
          providers={providers}
          selectedLiveModel={selectedProviders.live_audio}
          onSelectLiveModel={(id) =>
            void onUpdateSettings({
              selectedProviders: { live_audio: id, transcription: id },
            })
          }
          onSwitchToOffline={onSwitchToOffline}
          onChannelChange={(channel) => onUpdateSettings({ activeChannel: channel })}
          onTranscriptReceived={(text, channel, _isFinal, refinementId, meta) =>
            onAnalyzeTranscript(text, channel, refinementId, meta)
          }
          onInterimTranscript={onInterimTranscript}
          onRefineTranscript={onRefineTranscript}
          onListeningStateChange={setIsListening}
          onErrorChange={(err) => {
            setAudioError(err);
            if (err) setBottomTab('live_ai');
          }}
          onAudioSignal={onAudioSignal}
          dictionaryTerms={dictionaryTerms}
          externalToggleSignal={micToggleSignal + externalMicToggleSignal}
        />
      ),
    },
    {
      id: 'scriptural-suggestions',
      title: '1. Scriptural Suggestions',
      icon: <BookOpen className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: `${scripturalCues.length} active`,
      accentBorderClass: 'border-[#D4A853]/30',
      className: 'lg:col-span-6',
      headerActions: (
        <span className="text-[10px] text-neutral-400 font-mono-tabular hidden sm:inline">
          70–100% auto-stages live
        </span>
      ),
      content: (
        <div className="space-y-2">
          {scripturalCues.length === 0 ? (
            <p className="text-[11px] text-neutral-500 py-1.5">
              Listening radar is armed. As preaching continues, matching passages appear here continuously—even below 40%—while only 70–100% matches go live automatically.
            </p>
          ) : (
            <div className="divide-y divide-white/8 max-h-[210px] overflow-y-auto pr-1">
              {scripturalCues.slice(0, 6).map((sug) => {
                const rawScore = sug.similarityScore ?? sug.confidence ?? 0.3;
                const pct = Math.max(1, Math.min(100, Math.round(rawScore * 100)));
                const isAutoEligible = pct >= 70;
                const isMidBand = pct >= 40 && pct < 70;
                const matchKindLabel =
                  sug.scriptureMatchKind === 'verbatim_quote'
                    ? 'Verbatim'
                    : pct < 45
                    ? 'Listening Radar'
                    : sug.scriptureMatchKind === 'reference'
                    ? 'Reference'
                    : 'Paraphrase';

                return (
                  <div
                    key={sug.id}
                    className="py-2 first:pt-0.5 last:pb-0.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                        <span className="font-bold text-white">{sug.title}</span>
                        <span aria-hidden="true" className="text-neutral-600">·</span>
                        <span
                          className={`font-mono-tabular font-semibold ${
                            isAutoEligible
                              ? 'text-emerald-400'
                              : isMidBand
                              ? 'text-amber-300'
                              : 'text-sky-300/90'
                          }`}
                        >
                          {pct}% {matchKindLabel}
                        </span>
                        <span aria-hidden="true" className="text-neutral-600">·</span>
                        <span className="text-[10px] text-neutral-400">
                          {isAutoEligible ? 'Auto-Live Eligible' : 'Suggestion Only'}
                        </span>
                      </div>
                      <div className="relative h-1.5 w-full max-w-[260px] bg-white/8 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-150 ${
                            isAutoEligible
                              ? 'bg-emerald-400'
                              : isMidBand
                              ? 'bg-amber-400'
                              : 'bg-sky-400/80'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                        <div
                          title="70% Auto-Live Threshold"
                          className="absolute top-0 bottom-0 w-px bg-white/60"
                          style={{ left: '70%' }}
                        />
                      </div>
                      <p className="text-[11px] text-neutral-300 line-clamp-2 leading-snug">
                        {sug.body}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void onProjectSlide(sug, 'preview')}
                        className="px-2 py-1 rounded bg-white/5 hover:bg-white/12 border border-white/10 text-[10px] text-neutral-200 active:scale-95 transition-transform whitespace-nowrap"
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => void onProjectSlide(sug, 'live')}
                        className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-bold active:scale-95 transition-transform whitespace-nowrap"
                      >
                        Go Live
                      </button>
                      <button
                        type="button"
                        disabled={pendingActions.has(`dismiss:${sug.id}`)}
                        onClick={() => void onDismissSuggestion(sug.id)}
                        aria-label={`Dismiss ${sug.title}`}
                        className="p-1 text-neutral-500 hover:text-white active:scale-90 transition-transform disabled:opacity-40"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ),
    },
    {
      id: 'listening-mode',
      title: 'Listening Mode & Auto-Broadcasts',
      icon: <Sparkles className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: serviceState.sermonModeActive ? 'Sermon Mode' : 'Service Mode',
      className: 'lg:col-span-6',
      headerActions: (
        <button
          type="button"
          onClick={() =>
            void onUpdateSettings({
              autoModeSwitchingEnabled: serviceState.autoModeSwitchingEnabled === false,
            })
          }
          className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
            serviceState.autoModeSwitchingEnabled !== false
              ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
              : 'bg-[#12151D] border-white/10 text-neutral-400 hover:text-white'
          }`}
        >
          Auto-Switch: {serviceState.autoModeSwitchingEnabled !== false ? 'ON' : 'OFF'}
        </button>
      ),
      content: (
        <div className="space-y-2.5">
          {(serviceState.singingDetected || serviceState.autoModeReason) && (
            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              {serviceState.singingDetected && (
                <span className="font-medium text-emerald-300">Singing heard</span>
              )}
              {serviceState.autoModeReason && (
                <span className="text-neutral-500 truncate max-w-[240px]" title={serviceState.autoModeReason}>
                  ({serviceState.autoModeReason})
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ['auto', 'Auto'],
                ['sermon', 'Sermon'],
                ['prayer', 'Prayer'],
                ['song', 'Song'],
                ['hymn', 'Hymns'],
                ['announcements', 'Announce'],
              ] as Array<[ListeningMode, string]>
            ).map(([mode, label]) => {
              const active = (serviceState.activeListeningMode || 'auto') === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  title={
                    mode === 'announcements'
                      ? 'Focus mode for Announcements & Church Notices (blocks hymns & sermon auto-display; announcement detection stays active in ALL modes)'
                      : `Switch listening mode to ${label} (announcements & church notices still stay active)`
                  }
                  onClick={() => void onUpdateSettings({ activeListeningMode: mode })}
                  className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[#D4A853] text-[#0B0D11]'
                      : 'bg-[#12151D] text-neutral-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
            <span className="ml-auto text-[10px] text-neutral-400 truncate max-w-[200px]" title={`Speaker: ${sermon.speaker} · ${serviceState.churchName}`}>
              Speaker: <strong className="font-medium text-neutral-200">{sermon.speaker}</strong>
            </span>
          </div>

          {/* Sermon Mode Rule Control */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/8 text-[10px]">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-neutral-300">Sermon Mode</span>
              <div className="inline-flex rounded bg-[#12151D] border border-white/10 p-0.5">
                {(
                  [
                    ['auto', 'Auto'],
                    ['on', 'ON'],
                    ['off', 'OFF'],
                  ] as Array<[SermonModeOverride, string]>
                ).map(([val, label]) => {
                  const selected = (serviceState.sermonModeManual || 'auto') === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => void onUpdateSettings({ sermonModeManual: val })}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                        selected
                          ? val === 'off'
                            ? 'bg-neutral-600 text-white'
                            : 'bg-emerald-500/85 text-[#0B0D11]'
                          : 'text-neutral-400 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <span
                className={
                  serviceState.sermonModeActive
                    ? 'font-semibold text-emerald-300'
                    : 'text-neutral-500'
                }
              >
                {serviceState.sermonModeActive ? 'Active' : 'Inactive'}
              </span>
            </div>
            <span className="text-neutral-400">
              {serviceState.sermonModeActive
                ? `Sermon key points, quotes & punchlines active (strict every ${serviceState.keyPointBroadcastIntervalMin ?? 5}m cooldown) · Global announcements active`
                : 'Explicit Bible references only (key points, quotes & paraphrases off) · Global smart announcements active'}
            </span>
          </div>

          {serviceState.activeHymnLocked && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-amber-500/20 text-[10px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                <span className="font-semibold text-amber-300 shrink-0">Hymn Locked</span>
                <span className="text-neutral-200 truncate">
                  {serviceState.lockedHymnTitle || serviceState.lyricSync?.songTitle || 'Active Hymn'}
                </span>
                {serviceState.lockedHymnReason && (
                  <span className="text-neutral-400 hidden sm:inline">
                    · {serviceState.lockedHymnReason}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => void onUpdateSettings({ activeHymnLocked: false })}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[10px] font-semibold transition-colors"
              >
                <Unlock className="w-3 h-3" />
                Unlock Hymn
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-white/8 text-[11px]">
            <button
              type="button"
              onClick={() =>
                void onUpdateSettings({
                  autoKeyPointBroadcastEnabled: !serviceState.autoKeyPointBroadcastEnabled,
                })
              }
              className={`px-2 py-1 rounded border text-[10px] font-semibold whitespace-nowrap ${
                serviceState.autoKeyPointBroadcastEnabled
                  ? 'bg-[#D4A853]/15 border-[#D4A853]/40 text-[#F0C76E]'
                  : 'bg-[#12151D] border-white/10 text-neutral-400'
              }`}
            >
              Auto Key Point: {serviceState.autoKeyPointBroadcastEnabled ? 'ON' : 'OFF'}
            </button>
            <select
              aria-label="Key point broadcast interval"
              value={serviceState.keyPointBroadcastIntervalMin ?? 5}
              onChange={(e) =>
                void onUpdateSettings({ keyPointBroadcastIntervalMin: Number(e.target.value) })
              }
              className="bg-[#12151D] border border-white/10 rounded px-1.5 py-1 text-[10px] text-neutral-200"
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((m) => (
                <option key={m} value={m}>
                  Every {m} min
                </option>
              ))}
            </select>
            {onBroadcastKeyPointNow && (
              <button
                type="button"
                disabled={broadcastBusy !== null || !serviceState.sermonModeActive}
                title={
                  serviceState.sermonModeActive
                    ? 'Distill and display a Sermon Key Point'
                    : 'Available exclusively during Sermon Mode'
                }
                onClick={async () => {
                  setBroadcastBusy('kp');
                  setBroadcastFeedback(null);
                  const res = await onBroadcastKeyPointNow();
                  setBroadcastFeedback(res.message || null);
                  setBroadcastBusy(null);
                }}
                className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-semibold whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {broadcastBusy === 'kp' ? 'Distilling…' : 'Broadcast Key Point Now'}
              </button>
            )}
            <button
              type="button"
              disabled={broadcastBusy !== null}
              title="Project standalone Sermon Overview Slide (Title, Bible Reference citations only, Preacher Name)"
              onClick={() => void projectSermonOverview('live')}
              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 border border-[#D4A853]/35 text-[10px] font-semibold text-[#F0C76E] whitespace-nowrap disabled:opacity-45"
            >
              {broadcastBusy === 'overview' ? 'Projecting…' : 'Sermon Overview Slide'}
            </button>
            <button
              type="button"
              onClick={() =>
                void onUpdateSettings({
                  autoBroadcastAnnouncements: !(serviceState.autoBroadcastAnnouncements !== false),
                })
              }
              title="Always-on announcement & church notice detection across ALL service modes (Auto, Sermon, Prayer, Song, Hymns & Announce)"
              className={`px-2 py-1 rounded border text-[10px] font-semibold whitespace-nowrap ${
                serviceState.autoBroadcastAnnouncements !== false
                  ? 'bg-emerald-600/15 border-emerald-500/35 text-emerald-300'
                  : 'bg-[#12151D] border-white/10 text-neutral-400'
              }`}
            >
              Auto Announce (All Modes): {serviceState.autoBroadcastAnnouncements !== false ? 'ON' : 'OFF'}
            </button>
            {onBroadcastNextAnnouncement && (
              <button
                type="button"
                disabled={broadcastBusy !== null}
                title="Display the next captured Announcement Card (works in any mode)"
                onClick={async () => {
                  setBroadcastBusy('ann');
                  setBroadcastFeedback(null);
                  const res = await onBroadcastNextAnnouncement();
                  setBroadcastFeedback(res.message || null);
                  setBroadcastBusy(null);
                }}
                className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-[10px] font-medium text-neutral-100 whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {broadcastBusy === 'ann' ? 'Sending…' : 'Broadcast Next Announce'}
              </button>
            )}
          </div>
          {serviceState.autoKeyPointBroadcastEnabled && (() => {
            const mode = serviceState.activeListeningMode || 'auto';
            const isPausedMode = !serviceState.sermonModeActive;
            const lastStr = serviceState.lastKeyPointBroadcastAt
              ? `Last sent ${new Date(serviceState.lastKeyPointBroadcastAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : null;
            let nextStr: string;
            if (isPausedMode) {
              const label =
                mode === 'auto' ? serviceState.currentStage : `${mode.charAt(0).toUpperCase()}${mode.slice(1)} mode`;
              nextStr = `Paused outside Sermon Mode (${label})`;
            } else if (serviceState.nextKeyPointBroadcastAt) {
              const minsLeft = Math.max(
                0,
                Math.ceil((Date.parse(serviceState.nextKeyPointBroadcastAt) - Date.now()) / 60_000)
              );
              nextStr = minsLeft <= 0 ? 'Next auto-broadcast ready' : `Next auto-broadcast in ~${minsLeft} min`;
            } else {
              nextStr = 'Ready when sermon starts';
            }
            return (
              <p className="text-[10px] text-neutral-400">
                {nextStr}
                {lastStr ? ` · ${lastStr}` : ''}
              </p>
            );
          })()}
          {broadcastFeedback && (
            <p className="text-[10px] text-[#F0C76E]">{broadcastFeedback}</p>
          )}
        </div>
      ),
    },
    {
      id: 'insight-suggestions',
      title: inSermonQueueMode
        ? '2. Sermon Insights & Smart Announcements'
        : '2. Smart Announcement Callouts & Recaps',
      icon: <Sparkles className="w-3.5 h-3.5 text-emerald-400" />,
      subtitle: `${summaryAndInsightCues.length} ready`,
      className: 'lg:col-span-6',
      headerActions: (
        <button
          type="button"
          onClick={() =>
            void onUpdateSettings(
              inSermonQueueMode
                ? { autoKeyPointBroadcastEnabled: !autoStageSummariesOn }
                : { autoBroadcastAnnouncements: !autoStageSummariesOn }
            )
          }
          className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors whitespace-nowrap ${
            autoStageSummariesOn
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
              : 'bg-white/5 border-white/10 text-neutral-400 hover:text-white'
          }`}
        >
          Auto-Stage: {autoStageSummariesOn ? 'ON' : 'OFF'}
        </button>
      ),
      content: (
        <div>
          {summaryAndInsightCues.length === 0 ? (
            <p className="text-[11px] text-neutral-500 py-1.5">
              {inSermonQueueMode
                ? `Sermon key points & punchlines respect the ${serviceState.keyPointBroadcastIntervalMin ?? 5}-min interval. Always-on announcement & church notice detection (weddings, events, notices, paragraphs, names, phone, email & account details) stays active throughout the entire service.`
                : 'Always-on announcement & church notice detection is active across all modes — weddings, church notices, events, schedules, paragraphs, names, phone numbers, emails & account details appear here for automatic or manual display (sermon key points stay locked to Sermon Mode).'}
            </p>
          ) : (
            <div className="divide-y divide-white/8 max-h-[195px] overflow-y-auto pr-1">
              {summaryAndInsightCues.slice(0, 6).map((sug) => {
                const label = queueTypeLabels[sug.type] || 'Cue';
                return (
                  <div
                    key={sug.id}
                    className="py-2 first:pt-0.5 last:pb-0.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                        <span
                          className={`font-semibold ${
                            sug.type === 'announcement'
                              ? 'text-amber-300'
                              : sug.type === 'sermon_recap'
                              ? 'text-emerald-300'
                              : 'text-[#D4A853]'
                          }`}
                        >
                          {label}
                        </span>
                        <span aria-hidden="true" className="text-neutral-600">·</span>
                        <span className="font-semibold text-white truncate max-w-[220px]">
                          {sug.title}
                        </span>
                        {sug.subtitle && (
                          <>
                            <span aria-hidden="true" className="text-neutral-600">·</span>
                            <span className="text-[10px] text-neutral-400 truncate max-w-[180px]">
                              {sug.subtitle}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-[11px] text-neutral-300 line-clamp-2 leading-snug">
                        {sug.body}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void onProjectSlide(sug, 'preview')}
                        className="px-2 py-1 rounded bg-white/5 hover:bg-white/12 border border-white/10 text-[10px] text-neutral-200 active:scale-95 transition-transform whitespace-nowrap"
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => void onProjectSlide(sug, 'live')}
                        className="px-2.5 py-1 rounded bg-emerald-400 hover:bg-emerald-300 text-[#0B0D11] text-[10px] font-bold active:scale-95 transition-transform whitespace-nowrap"
                      >
                        Go Live
                      </button>
                      <button
                        type="button"
                        disabled={pendingActions.has(`dismiss:${sug.id}`)}
                        onClick={() => void onDismissSuggestion(sug.id)}
                        aria-label={`Dismiss ${sug.title}`}
                        className="p-1 text-neutral-500 hover:text-white active:scale-90 transition-transform disabled:opacity-40"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ),
    },
    {
      id: 'live-transcript',
      title: 'Live Heard Transcript',
      icon: <Mic className="w-3.5 h-3.5 text-emerald-400" />,
      subtitle: isListening || liveInterim ? 'Live Stream' : `${transcripts.length} lines`,
      className: 'lg:col-span-6',
      content: (
        <div className="h-[220px] overflow-y-auto divide-y divide-white/8 pr-1 [overflow-anchor:none]">
          {liveInterim && (
            <div className="py-2 space-y-0.5 bg-[#D4A853]/10 -mx-1.5 px-1.5 rounded">
              <div className="flex justify-between text-[10px] text-emerald-400 font-semibold">
                <span>{liveInterim.channel} · Hearing Live</span>
                <span className="font-mono-tabular">NOW</span>
              </div>
              <p className="text-xs text-[#F7DF9C] break-words">{liveInterim.text}</p>
            </div>
          )}
          {transcripts.length === 0 && !liveInterim ? (
            <p className="text-xs text-neutral-500 py-8 text-center">
              Speak or play system audio with Auto-Listen ON — Bible verses, key points, and church notices appear in real time.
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
                <p className="text-xs text-neutral-200 break-words">{tr.text}</p>
                {tr.detectedIntent && (
                  <p className="text-[11px] text-[#D4A853] break-words">{tr.detectedIntent}</p>
                )}
              </div>
            ))
          )}
        </div>
      ),
    },
    {
      id: 'insights-announcements',
      title:
        insightsViewTab === 'announcements' || (insightsViewTab === 'auto' && !inSermonQueueMode)
          ? 'Live Announcement Cards'
          : 'Sermon Insights & Live Summary',
      icon: <Bookmark className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: `${announcements.filter((a) => a.status !== 'archived').length} notices · ${sermon.quotes.filter((q) => q.status !== 'dismissed').length} insights`,
      className: 'lg:col-span-6',
      headerActions: (
        <div className="flex items-center gap-1">
          <div className="flex items-center bg-[#0B0D11] border border-white/10 rounded p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setInsightsViewTab('sermon')}
              className={`px-1.5 py-0.5 rounded font-semibold transition-colors ${
                insightsViewTab === 'sermon' || (insightsViewTab === 'auto' && inSermonQueueMode)
                  ? 'bg-[#D4A853] text-[#0B0D11]'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              Sermon
            </button>
            <button
              type="button"
              onClick={() => setInsightsViewTab('announcements')}
              className={`px-1.5 py-0.5 rounded font-semibold transition-colors ${
                insightsViewTab === 'announcements' || (insightsViewTab === 'auto' && !inSermonQueueMode)
                  ? 'bg-amber-400 text-[#0B0D11]'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              Notices ({announcements.filter((a) => a.status !== 'archived').length})
            </button>
          </div>
          {announcements.filter((a) => a.status !== 'archived').length > 0 && (
            <button
              type="button"
              onClick={() => {
                void fetch('/api/announcements/broadcast-recap', {
                  method: 'POST',
                });
              }}
              className="px-2 py-0.5 rounded bg-amber-400 hover:bg-amber-300 text-[#0B0D11] text-[10px] font-bold active:scale-95 transition-transform"
            >
              Recap
            </button>
          )}
        </div>
      ),
      content: (() => {
        const visibleQuotes = sermon.quotes.filter((q) => q.status !== 'dismissed');
        const activeAnnouncements = announcements.filter((a) => a.status !== 'archived');
        const showSermonPane =
          insightsViewTab === 'sermon' || (insightsViewTab === 'auto' && inSermonQueueMode);
        const rawLiveSummary = (sermon.liveSummary || '')
          .replace(
            /^(?:based\s+on|from)\s+(?:the\s+)?(?:\d+\s+)?(?:saved\s+)?(?:service\s+)?transcript(?:\s+lines?|\s+log)?[,:\s-]*/i,
            ''
          )
          .trim();
        const cleanLiveSummary = rawLiveSummary
          ? rawLiveSummary.charAt(0).toUpperCase() + rawLiveSummary.slice(1)
          : '';
        const hasLiveSummary =
          cleanLiveSummary &&
          !cleanLiveSummary.startsWith('Awaiting sermon start');

        if (showSermonPane) {
          return (
            <div className="h-[220px] overflow-y-auto divide-y divide-white/8 pr-1 [overflow-anchor:none]">
              {hasLiveSummary && (
                <div className="pb-2.5 space-y-1">
                  <span className="text-[10px] font-semibold text-emerald-400">
                    Auto Sermon Summary · {sermon.centralTheme || sermon.title}
                  </span>
                  <p className="text-[11px] text-neutral-200 line-clamp-3 leading-relaxed">
                    {cleanLiveSummary}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void onProjectSlide(
                          {
                            id: `slide-live-sum-${Date.now()}`,
                            type: 'sermon_recap',
                            title: sermon.centralTheme || sermon.title || 'Sermon Summary',
                            body: cleanLiveSummary,
                            subtitle: `${sermon.speaker || 'Pastor'} · ${serviceState.churchName}`,
                            themeId: 'theme-broadcast-clean',
                            verifiedSource: 'Auto Summary AI',
                            confidence: 1,
                            timestamp: new Date().toISOString(),
                          },
                          'live'
                        )
                      }
                      className="px-2 py-0.5 rounded bg-emerald-400 hover:bg-emerald-300 text-[#0B0D11] text-[10px] font-bold active:scale-95 transition-transform"
                    >
                      Display Summary Live
                    </button>
                    <button
                      type="button"
                      onClick={() => void projectSermonOverview('live')}
                      className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 border border-[#D4A853]/35 text-[#F0C76E] text-[10px] font-semibold active:scale-95 transition-transform"
                    >
                      Project Sermon Overview
                    </button>
                  </div>
                </div>
              )}
              {visibleQuotes.length === 0 && !hasLiveSummary && (
                <p className="text-[11px] text-neutral-500 py-2">
                  Key points, punchlines, and sermon summaries populate here exclusively during Sermon Mode.
                </p>
              )}
              {visibleQuotes.slice(0, 10).map((q) => (
                <div key={q.id} className="py-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-semibold text-[#D4A853]">
                      {q.contentType === 'verbatim'
                        ? 'Verbatim Quote'
                        : q.contentType === 'punchline'
                        ? 'Punchline'
                        : 'Key Point'}
                      {q.id.startsWith('kp-ai-') || q.contentType === 'ai_summary' ? ' · Auto AI' : ''}
                      {q.status === 'projected' ? ' · Staged' : ''}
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
                    onClick={() => void onQuoteStatus(q.id, 'projected')}
                    className="px-2 py-0.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-semibold active:scale-95 transition-transform"
                  >
                    {q.status === 'projected'
                      ? q.contentType === 'verbatim'
                        ? 'Show Quote Again'
                        : 'Display Again'
                      : q.contentType === 'verbatim'
                      ? 'Project Quote'
                      : 'Display Key Point'}
                  </button>
                </div>
              ))}
            </div>
          );
        }

        return (
          <div className="h-[220px] overflow-y-auto divide-y divide-white/8 pr-1 [overflow-anchor:none]">
            {activeAnnouncements.length === 0 ? (
              <p className="text-[11px] text-neutral-500 py-2">
                Listening globally across all modes for notices, upcoming events, person callouts, phone numbers, email addresses, and bank account details.
              </p>
            ) : (
              activeAnnouncements.slice(0, 10).map((ann) => {
                const contactMeta = [
                  ann.contactName ? `Contact: ${ann.contactName}` : '',
                  ann.phoneNumber ? `Tel: ${ann.phoneNumber}` : '',
                  ann.emailAddress ? ann.emailAddress : '',
                  ann.accountDetails ? `Acct: ${ann.accountDetails}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <div key={ann.id} className="py-2 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-semibold text-[#D4A853] truncate">
                        {ann.broadcastTitle || ann.title}
                      </span>
                      <span className="text-neutral-400 shrink-0">
                        {ann.dateText}
                        {ann.timeText && ann.timeText !== 'TBA' ? ` · ${ann.timeText}` : ''}
                      </span>
                    </div>
                    <p className="text-[11px] text-neutral-200 line-clamp-2 leading-relaxed">
                      {ann.draftCopy || ann.summary}
                    </p>
                    {contactMeta && (
                      <p className="text-[10px] text-emerald-300 truncate">{contactMeta}</p>
                    )}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[10px] text-neutral-400 truncate">
                        {ann.venue}
                        {ann.targetGroup ? ` · ${ann.targetGroup}` : ''}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void onProjectSlide(
                              {
                                id: `slide-ann-prev-${ann.id}-${Date.now()}`,
                                type: 'announcement',
                                title: ann.broadcastTitle || ann.title,
                                body: contactMeta
                                  ? `${ann.draftCopy || ann.summary}\n${contactMeta}`
                                  : ann.draftCopy || ann.summary,
                                subtitle: [
                                  ann.dateText && ann.dateText !== 'Upcoming' ? ann.dateText : '',
                                  ann.timeText && ann.timeText !== 'TBA' ? ann.timeText : '',
                                  ann.venue || '',
                                ]
                                  .filter(Boolean)
                                  .join(' · '),
                                metadataLine: serviceState.churchName,
                                themeId: 'theme-sermon',
                                verifiedSource: 'Announcement Preview',
                                timestamp: new Date().toISOString(),
                              },
                              'preview'
                            )
                          }
                          className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-neutral-200 text-[10px] font-medium"
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => void onAnnouncementStatus(ann.id, 'projected')}
                          className="px-2 py-0.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-semibold active:scale-95 transition-transform"
                        >
                          {ann.status === 'projected' ? 'Show Again' : 'Go Live'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        );
      })(),
    },
    {
      id: 'voice-cues',
      title: 'One-Click Voice Simulation Cues',
      icon: <Play className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: isAnalyzing ? 'Analyzing…' : 'Test cues',
      className: 'lg:col-span-12',
      content: (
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
            { label: 'Speaker Intro', ch: 'Pastor' as const, txt: 'My name is Pastor Samuel Okafor and today the title of my message is Walking in Grace.' },
            { label: 'Key Point: Point 1', ch: 'Pastor' as const, txt: 'Point number one: Delay is not denial when you walk in obedience.' },
            { label: 'Sermon Quote', ch: 'Pastor' as const, txt: 'Write this down: Faith is obedience in the presence of uncertainty.' },
            { label: 'Prayer Mode Cue', ch: 'Pastor' as const, txt: 'Let us bow our heads and pray in Jesus name.' },
            { label: 'Announcement Cue', ch: 'Announcer' as const, txt: 'Announcement: Youth fellowship holds this Friday at 5 PM in the Youth Hall.' },
            { label: 'S.S & S 517 (Hymnal)', ch: 'Worship leader' as const, txt: "Let's sing Sacred Songs and Solos number five hundred and seventeen" },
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
      ),
    },
  ];

  const mainWorkspaceTiles: WorkspaceTileConfig[] = [
    {
      id: 'operator-strip',
      title: 'Operator Control Strip',
      icon: <Layers className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: serviceState.currentStage,
      className: 'xl:col-span-12',
      bodyClassName: 'px-4 py-2.5',
      content: (
        <div className="flex flex-wrap items-center justify-between gap-3">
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
      ),
    },
    {
      id: 'service-schedule',
      title: 'Service Schedule',
      icon: <Play className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: `${schedule.length} items`,
      className: 'xl:col-span-3',
      defaultPlacementClassName: 'xl:col-start-1',
      headerActions: (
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
      ),
      content: (
        <div className="flex flex-col justify-between space-y-3">
          <div className="space-y-2.5">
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
                {serviceState.queuedSuggestions.slice(0, 3).map((sug) => {
                  const isBusyLive = pendingActions.has(`proj:live:${sug.id}`);
                  const isBusyDismiss = pendingActions.has(`dismiss:${sug.id}`);
                  return (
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
                          onClick={() => void onProjectSlide(sug, 'live')}
                          className="px-2 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-bold active:scale-95 transition-transform"
                        >
                          {isBusyLive ? 'Sending…' : 'Live'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusyDismiss}
                          onClick={() => void onDismissSuggestion(sug.id)}
                          aria-label={`Dismiss ${sug.title}`}
                          className="p-1 text-neutral-500 hover:text-white active:scale-90 transition-transform disabled:opacity-40"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ),
    },
    {
      id: 'preview-monitor',
      title: 'Preview',
      icon: <Eye className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: serviceState.previewSlide.title,
      className: 'xl:col-span-4',
      defaultPlacementClassName: 'xl:col-start-4',
      headerActions: (
        <button
          type="button"
          onClick={() => void onProjectSlide()}
          className="px-2 py-0.5 rounded bg-[#D4A853]/15 hover:bg-[#D4A853]/25 border border-[#D4A853]/40 text-[10px] font-semibold text-[#F0C76E] whitespace-nowrap transition-colors"
          title="Push Preview slide directly to Live Output"
        >
          Push Live →
        </button>
      ),
      content: (
        <div className="space-y-3 flex flex-col">
          <div className="rounded-md overflow-hidden border border-white/15">
            <StageCanvas
              slide={serviceState.previewSlide}
              theme={previewTheme}
              typography={serviceState.stageTypography}
              motionSpeed={motionSpeed}
              motionPaused={motionPaused}
              liveLogoUrl={serviceState.churchLogoUrl}
              liveLogoOverlay={serviceState.liveLogoOverlay}
              isPreview
            />
          </div>
        </div>
      ),
    },
    {
      id: 'song-hymn-picker',
      title: 'Songs & Hymns',
      icon: <Music className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: `${totalSongCount.toLocaleString()} library`,
      className: 'xl:col-span-4',
      defaultPlacementClassName: 'xl:col-start-4',
      content: (
        <PreviewSongHymnDeck
          embeddedInTile
          songs={songs}
          totalSongCount={totalSongCount}
          hymnalEditions={hymnalEditions}
          liveSlide={serviceState.liveSlide}
          liveSyncedSong={liveSyncedSong}
          buildSongSlide={buildSongSlide}
          onProjectSlide={onProjectSlide}
          onCreateSong={onCreateSong}
        />
      ),
    },
    {
      id: 'live-output',
      title: 'Live Output',
      icon: <Tv className="w-3.5 h-3.5 text-[#D4A853]" />,
      accentBorderClass: 'border-[#D4A853]/35',
      className: 'xl:col-span-5',
      defaultPlacementClassName: 'xl:col-start-8',
      content: (
        <div className="space-y-3 flex flex-col">
          <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {(() => {
                const activePrimary = serviceState.primaryTranslation || bibleTranslations[0] || 'KJV';
                const uploaded = bibleCatalog.filter((c) => c.isUserUploaded && c.cachedVerseCount > 0);
                const builtIn = bibleCatalog.filter((c) => !c.isUserUploaded && c.cachedVerseCount > 0);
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
                        {uploaded.length > 0 && (
                          <optgroup label={`Uploaded Offline (${uploaded.length})`}>
                            {uploaded.map((c) => (
                              <option key={c.code} value={c.code}>
                                Bible: {c.code}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {builtIn.length > 0 && (
                          <optgroup label={`Built-in Offline (${builtIn.length})`}>
                            {builtIn.map((c) => (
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
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    autoDetectTranslation: serviceState.autoDetectTranslation === false,
                  })
                }
                title="Automatically switch to the matching installed Bible translation when spoken wording changes (stays on current translation if unavailable)"
                className={`px-2 py-0.5 rounded text-[10px] border font-medium whitespace-nowrap ${
                  serviceState.autoDetectTranslation !== false
                    ? 'bg-[#D4A853]/15 text-[#F0C76E] border-[#D4A853]/40'
                    : 'bg-[#0B0D11] text-neutral-400 border-white/10 hover:text-neutral-200'
                }`}
              >
                Auto-Ver: {serviceState.autoDetectTranslation !== false ? 'ON' : 'OFF'}
              </button>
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
                onClick={() => {
                  const willExpand = logoTileCollapsed;
                  setLogoTileCollapsed(!logoTileCollapsed);
                  if (willExpand) {
                    window.setTimeout(() => {
                      document
                        .getElementById('tile-director-main-persistent-live-logo')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }, 60);
                  }
                }}
                title="Jump to / expand the Persistent Live Output Logo tile (position, size, rotate/3D spin, shadow & glow)"
                className={`px-2 py-0.5 rounded text-[10px] border font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                  !logoTileCollapsed
                    ? 'bg-[#D4A853] text-[#0B0D11] border-[#D4A853]'
                    : serviceState.churchLogoUrl && serviceState.liveLogoOverlay?.enabled !== false
                    ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/40 hover:bg-emerald-500/25'
                    : 'bg-[#0B0D11] text-neutral-300 border-white/15 hover:border-[#D4A853]/50 hover:text-white'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                Live Logo
                {serviceState.churchLogoUrl && serviceState.liveLogoOverlay?.enabled !== false
                  ? ': ON'
                  : ''}
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    showLiveTranscriptionOnStage: !serviceState.showLiveTranscriptionOnStage,
                  })
                }
                title="Show live spoken transcription overlay on the Live Output stage"
                className={`px-2 py-0.5 rounded text-[11px] border inline-flex items-center gap-1 ${
                  serviceState.showLiveTranscriptionOnStage
                    ? 'bg-[#D4A853] text-[#0B0D11] border-[#D4A853] font-semibold'
                    : 'bg-[#0B0D11] text-neutral-400 border-white/10 hover:text-neutral-200'
                }`}
              >
                <Subtitles className="w-3 h-3" />
                {serviceState.showLiveTranscriptionOnStage ? 'Captions: ON' : 'Captions'}
              </button>
              {serviceState.showLiveTranscriptionOnStage && (() => {
                const capScale = serviceState.liveTranscriptionFontScale ?? 1;
                const capPct = Math.round(capScale * 100);
                return (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          liveTranscriptionPosition:
                            serviceState.liveTranscriptionPosition === 'top' ? 'bottom' : 'top',
                        })
                      }
                      title="Move live captions between bottom and top of stage"
                      className="px-1.5 py-0.5 rounded text-[10px] border bg-[#0B0D11] text-neutral-200 border-white/15 hover:bg-white/10"
                    >
                      {serviceState.liveTranscriptionPosition === 'top' ? 'Top' : 'Bottom'}
                    </button>
                    <div
                      className="inline-flex items-center rounded border border-white/15 bg-[#0B0D11] overflow-hidden"
                      role="group"
                      aria-label="Live caption size controls"
                    >
                      <button
                        type="button"
                        disabled={capScale <= 0.6}
                        onClick={() =>
                          void onUpdateSettings({
                            liveTranscriptionFontScale: Math.max(0.6, Number((capScale - 0.15).toFixed(2))),
                          })
                        }
                        title="Reduce live caption size"
                        className="px-1.5 py-0.5 text-[10px] font-bold text-neutral-200 hover:bg-white/10 disabled:opacity-35"
                      >
                        −
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onUpdateSettings({
                            liveTranscriptionFontScale: 1,
                          })
                        }
                        title="Reset live caption size to 100%"
                        className="px-1.5 py-0.5 text-[10px] font-mono-tabular text-[#D4A853] hover:bg-white/10 border-x border-white/10"
                      >
                        {capPct}%
                      </button>
                      <button
                        type="button"
                        disabled={capScale >= 2}
                        onClick={() =>
                          void onUpdateSettings({
                            liveTranscriptionFontScale: Math.min(2, Number((capScale + 0.15).toFixed(2))),
                          })
                        }
                        title="Increase live caption size"
                        className="px-1.5 py-0.5 text-[10px] font-bold text-neutral-200 hover:bg-white/10 disabled:opacity-35"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })()}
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
              <button
                type="button"
                onClick={() => {
                  if (serviceState.displayFrozen) {
                    void onUnfreezeDisplay?.(serviceState.unfreezeBehavior || 'keep_and_resume');
                  } else {
                    void onFreezeDisplay?.();
                  }
                }}
                title={
                  serviceState.displayFrozen
                    ? 'Unfreeze Live Display and resume normal updates'
                    : 'Freeze Live Display: lock the sanctuary screen on the current slide while AI, transcription & preview prep continue'
                }
                className={`px-2.5 py-0.5 rounded text-[11px] border font-semibold inline-flex items-center gap-1 active:scale-95 transition-all ${
                  serviceState.displayFrozen
                    ? 'bg-cyan-500 text-[#07131A] border-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.4)]'
                    : 'bg-[#0B0D11] text-cyan-200 border-cyan-500/35 hover:bg-cyan-500/15'
                }`}
              >
                {serviceState.displayFrozen ? (
                  <>
                    <Unlock className="w-3 h-3" />
                    Unfreeze Display
                  </>
                ) : (
                  <>
                    <Snowflake className="w-3 h-3" />
                    Freeze Display
                  </>
                )}
              </button>
            </div>
          </div>

          {(() => {
            const visibleLiveSlide =
              serviceState.displayFrozen && serviceState.frozenSlide
                ? serviceState.frozenSlide
                : serviceState.liveSlide;
            const visibleLiveTheme = resolveSlideTheme(
              visibleLiveSlide,
              themes,
              serviceState.universalThemeId
            );
            return (
              <div
                className={`relative rounded-md overflow-hidden border transition-colors ${
                  serviceState.displayFrozen
                    ? 'border-cyan-400/90 ring-2 ring-cyan-400/30'
                    : 'border-[#D4A853]/60'
                }`}
              >
                {serviceState.displayFrozen && (
                  <div className="absolute top-2 left-2 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-cyan-500/95 text-[#06131A] text-[10px] font-extrabold uppercase tracking-wider shadow-lg">
                    <Lock className="w-3 h-3" />
                    DISPLAY FROZEN
                  </div>
                )}
                <StageCanvas
                  slide={visibleLiveSlide}
                  theme={visibleLiveTheme}
                  typography={serviceState.stageTypography}
                  blackout={serviceState.blackout}
                  clearTextOnly={serviceState.clearTextOnly}
                  lowerThirdMode={serviceState.lowerThirdMode}
                  motionSpeed={motionSpeed}
                  motionPaused={motionPaused}
                  showLiveCaption={Boolean(serviceState.showLiveTranscriptionOnStage)}
                  liveCaptionText={stageCaption?.text || null}
                  liveCaptionPosition={serviceState.liveTranscriptionPosition || 'bottom'}
                  liveCaptionIsInterim={Boolean(stageCaption?.isInterim)}
                  liveCaptionScale={serviceState.liveTranscriptionFontScale ?? 1}
                  liveLogoUrl={serviceState.churchLogoUrl}
                  liveLogoOverlay={serviceState.liveLogoOverlay}
                />
              </div>
            );
          })()}

          {serviceState.displayFrozen && (
            <div className="rounded-md bg-cyan-950/45 border border-cyan-400/40 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-cyan-200 font-semibold">
                  <Snowflake className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span>
                    Stage locked on{' '}
                    <strong className="text-white">
                      {(serviceState.frozenSlide || serviceState.liveSlide).title}
                    </strong>
                  </span>
                </div>
                <p className="text-[10px] text-cyan-200/80">
                  Auto-Live is paused on stage while transcription, Bible detection &amp; preview prep continue.
                  {serviceState.previewSlide &&
                  serviceState.previewSlide.title !==
                    (serviceState.frozenSlide || serviceState.liveSlide).title ? (
                    <span className="text-amber-200 ml-1">
                      Prepared: <strong>{serviceState.previewSlide.title}</strong>
                    </span>
                  ) : null}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <select
                  aria-label="Unfreeze behavior"
                  value={serviceState.unfreezeBehavior || 'keep_and_resume'}
                  onChange={(e) =>
                    void onUpdateSettings({
                      unfreezeBehavior: e.target.value as UnfreezeBehavior,
                    })
                  }
                  className="bg-[#0B0D11] border border-cyan-400/40 rounded px-2 py-1 text-[10px] text-cyan-100 focus:border-cyan-300 focus:outline-none"
                >
                  <option value="keep_and_resume">On Unfreeze: Keep Current &amp; Resume</option>
                  <option value="push_prepared">On Unfreeze: Display Prepared Preview</option>
                  <option value="restore_latest">On Unfreeze: Restore Latest Active</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    void onUnfreezeDisplay?.(serviceState.unfreezeBehavior || 'keep_and_resume')
                  }
                  className="px-2.5 py-1 rounded bg-cyan-400 hover:bg-cyan-300 text-[#06131A] text-[10px] font-bold inline-flex items-center gap-1 active:scale-95 transition-transform"
                >
                  <Unlock className="w-3 h-3" />
                  Unfreeze
                </button>
              </div>
            </div>
          )}

          {serviceState.lastAutoTranslationNote && (
            <p className="text-[10px] text-emerald-300/90 px-1">
              {serviceState.lastAutoTranslationNote}
            </p>
          )}

          {/* Direct Live Verse / Chronological Hymn Line Stepper */}
          {(() => {
            const visibleSlide =
              serviceState.displayFrozen && serviceState.frozenSlide
                ? serviceState.frozenSlide
                : serviceState.liveSlide;
            const isHymnOrLyricLive =
              (visibleSlide.type === 'hymn' || visibleSlide.type === 'lyric') &&
              Boolean(liveSyncedSong && liveSyncedSong.sections.length > 0);
            const activeSongCues = isHymnOrLyricLive
              ? buildChronologicalHymnCues(liveSyncedSong!, 2)
              : [];
            const currentCueIdx = isHymnOrLyricLive
              ? findHymnCueIndexForSlide(liveSyncedSong!, visibleSlide, serviceState.lyricSync, 2)
              : -1;
            const prevCue = currentCueIdx > 0 ? activeSongCues[currentCueIdx - 1] : null;
            const nextCue =
              currentCueIdx >= 0 && currentCueIdx < activeSongCues.length - 1
                ? activeSongCues[currentCueIdx + 1]
                : null;
            const stepHymnCue = (delta: number) => {
              if (!isHymnOrLyricLive || !liveSyncedSong || activeSongCues.length === 0) return;
              const nextCueIdx = Math.min(
                activeSongCues.length - 1,
                Math.max(0, currentCueIdx + delta)
              );
              const nextSlide = buildChronologicalHymnSlide(liveSyncedSong, nextCueIdx, 2);
              if (nextSlide) {
                void onProjectSlide(nextSlide, 'live');
              }
            };
            const anchor = serviceState.activeScriptureAnchor;
            const anchorLabel = anchor ? `${anchor.book} ${anchor.chapter}:${anchor.verse}` : null;
            const canStep = isHymnOrLyricLive
              ? activeSongCues.length > 1
              : visibleSlide.type === 'scripture' ||
                serviceState.previewSlide.type === 'scripture' ||
                Boolean(anchor);
            const showAnchorNote =
              !isHymnOrLyricLive &&
              Boolean(anchorLabel) &&
              (visibleSlide.scriptureMatchKind === 'paraphrase' ||
                visibleSlide.type !== 'scripture' ||
                visibleSlide.title !== anchorLabel);
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="text-xs text-neutral-300 truncate max-w-[340px]">
                  <span className="font-semibold text-white">{visibleSlide.title}</span>
                  {visibleSlide.metadataLine && isHymnOrLyricLive ? (
                    <span className="text-[#D4A853]"> · {visibleSlide.metadataLine}</span>
                  ) : visibleSlide.verifiedSource ? (
                    <span className="text-neutral-500"> · {visibleSlide.verifiedSource}</span>
                  ) : null}
                  {isHymnOrLyricLive && activeSongCues.length > 1 && currentCueIdx >= 0 && (
                    <span className="text-neutral-400 font-mono-tabular">
                      {' '}
                      · Line {currentCueIdx + 1}/{activeSongCues.length}
                    </span>
                  )}
                  {showAnchorNote && (
                    <span className="text-[#D4A853]" title="Next/Prev Verse steps from the last explicit reference or direct quote">
                      {' '}
                      · Anchor: {anchorLabel}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isHymnOrLyricLive ? currentCueIdx <= 0 : !canStep}
                    title={
                      isHymnOrLyricLive
                        ? prevCue
                          ? `Previous: ${prevCue.sectionLabel}${
                              prevCue.chunkCount > 1
                                ? ` (${prevCue.chunkIndex + 1}/${prevCue.chunkCount})`
                                : ''
                            }`
                          : 'At start of hymn'
                        : anchorLabel
                        ? `Go to previous verse from ${anchorLabel}`
                        : 'Go to literal previous verse of this Bible passage'
                    }
                    onClick={() => (isHymnOrLyricLive ? stepHymnCue(-1) : stepScripture(-1))}
                    className="px-2.5 py-1 rounded bg-[#0B0D11] hover:bg-white/10 active:scale-[0.98] border border-white/10 text-xs text-neutral-200 inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed transition-transform"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />{' '}
                    {isHymnOrLyricLive ? 'Prev Line' : 'Prev Verse'}
                  </button>
                  <button
                    type="button"
                    disabled={
                      isHymnOrLyricLive ? currentCueIdx >= activeSongCues.length - 1 : !canStep
                    }
                    title={
                      isHymnOrLyricLive
                        ? nextCue
                          ? `Next: ${nextCue.sectionLabel}${
                              nextCue.chunkCount > 1
                                ? ` (${nextCue.chunkIndex + 1}/${nextCue.chunkCount})`
                                : ''
                            }`
                          : 'At end of hymn'
                        : anchorLabel
                        ? `Go to next verse from ${anchorLabel}`
                        : 'Go to literal next verse of this Bible passage'
                    }
                    onClick={() => (isHymnOrLyricLive ? stepHymnCue(1) : stepScripture(1))}
                    className="px-2.5 py-1 rounded bg-[#0B0D11] hover:bg-white/10 active:scale-[0.98] border border-white/10 text-xs text-neutral-200 inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed transition-transform"
                  >
                    {isHymnOrLyricLive ? 'Next Line' : 'Next Verse'}{' '}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })()}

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
                          ? { fontSizeScale: Math.min(2.2, Number((typo.fontSizeScale + 0.1).toFixed(2))) }
                          : { customFontSizePx: Math.min(220, typo.customFontSizePx + 8) },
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
        </div>
      ),
    },
    {
      id: 'bible-picker',
      title: 'Bible Picker & Search',
      icon: <BookOpen className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: serviceState.primaryTranslation || bibleTranslations[0] || 'KJV',
      accentBorderClass: 'border-[#D4A853]/30',
      className: 'xl:col-span-5',
      defaultPlacementClassName: 'xl:col-start-8',
      content: (
        <ManualBibleNavigator
          compact
          embeddedInTile
          serviceState={serviceState}
          bibleBooks={bibleBooks}
          bibleTranslations={bibleTranslations}
          bibleCatalog={bibleCatalog}
          pendingActions={pendingActions}
          onOpenFullScriptures={() => setBottomTab('scriptures')}
          onProjectManualPassage={onProjectManualPassage}
          onReturnManualRef={onReturnManualRef}
        />
      ),
    },
    {
      id: 'persistent-live-logo',
      title: 'Persistent Live Output Logo',
      icon: <Sparkles className="w-3.5 h-3.5 text-[#D4A853]" />,
      className: 'xl:col-span-3',
      defaultPlacementClassName: 'xl:col-start-1',
      accentBorderClass: 'border-[#D4A853]/30',
      defaultCollapsed: true,
      headerActions: (
        <div className="flex items-center gap-1.5">
          {serviceState.churchLogoUrl && (
            <img
              src={serviceState.churchLogoUrl}
              alt="Active church logo"
              className="w-5 h-5 object-contain rounded-sm bg-black/50 p-0.5 border border-white/10 shrink-0"
            />
          )}
          <button
            type="button"
            onClick={() =>
              void onUpdateSettings({
                liveLogoOverlay: {
                  enabled: !(serviceState.liveLogoOverlay?.enabled ?? true),
                },
              })
            }
            className={`px-2 py-0.5 rounded text-[10px] font-semibold inline-flex items-center gap-1 border whitespace-nowrap transition-colors ${
              (serviceState.liveLogoOverlay?.enabled ?? true)
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-white/5 border-white/15 text-neutral-400 hover:text-white'
            }`}
          >
            {(serviceState.liveLogoOverlay?.enabled ?? true) ? (
              <Eye className="w-3 h-3" />
            ) : (
              <EyeOff className="w-3 h-3" />
            )}
            {(serviceState.liveLogoOverlay?.enabled ?? true) ? 'On Screen' : 'Disabled'}
          </button>
        </div>
      ),
      content: (
        <LiveLogoStudioPanel
          hideHeader
          compact
          churchLogoUrl={serviceState.churchLogoUrl}
          liveLogoOverlay={serviceState.liveLogoOverlay}
          uploadedMedia={uploadedMedia}
          onUploadLogo={async (file) => {
            const params = new URLSearchParams({
              category: 'logo',
              filename: file.name,
              setAsLogo: '1',
            });
            const resp = await fetch(`/api/media/upload?${params.toString()}`, {
              method: 'POST',
              headers: { 'Content-Type': file.type || 'application/octet-stream' },
              body: file,
            });
            const json = (await resp.json()) as {
              visualThemes?: VisualTheme[];
              uploadedMedia?: UploadedMediaItem[];
              serviceState?: ServiceState;
              error?: string;
            };
            if (!resp.ok) {
              throw new Error(json.error || 'Logo upload failed');
            }
            onMediaUpdated({
              visualThemes: json.visualThemes,
              uploadedMedia: json.uploadedMedia,
              serviceState: json.serviceState,
            });
          }}
          onSelectLogoUrl={async (url) => {
            await onUpdateSettings({
              churchLogoUrl: url,
              ...(url ? { liveLogoOverlay: { enabled: true } } : {}),
            });
          }}
          onUpdateOverlay={async (patch) => {
            await onUpdateSettings({ liveLogoOverlay: patch });
          }}
        />
      ),
    },
    {
      id: 'quick-slide',
      title: 'Quick Slide',
      icon: <Edit3 className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: 'Draft, pick BG & go live',
      className: 'xl:col-span-3',
      defaultPlacementClassName: 'xl:col-start-1',
      accentBorderClass: 'border-[#D4A853]/30',
      headerActions: (
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Auto-fill Sermon Title, Major Bible Reference citations only & Preacher Name"
            onClick={() => {
              setQuickSlideType('sermon_overview');
              setQuickSlideTitle(sermon.title || sermon.centralTheme || 'Sunday Sermon');
              setQuickSlideBody(collectSermonOverviewCitations());
              setQuickSlideSubtitle(sermon.speaker || 'Minister');
              setQuickSlideFeedback('Loaded sermon overview details.');
              setTimeout(() => setQuickSlideFeedback(null), 2600);
            }}
            className="px-1.5 py-0.5 rounded bg-white/8 hover:bg-white/15 border border-white/10 text-[10px] font-medium text-[#F0C76E] whitespace-nowrap"
          >
            Sermon
          </button>
          <button
            type="button"
            onClick={() => {
              setQuickSlideTitle('');
              setQuickSlideBody('');
              setQuickSlideSubtitle('');
              setQuickSlideThemeId('auto');
              setQuickSlideBgImageUrl(undefined);
              setQuickSlideBgVideoUrl(undefined);
              setQuickSlideBgColor(undefined);
              setQuickSlideScrimOpacity(0.55);
              setQuickSlideTitleSizePx(108);
              setQuickSlideBodySizePx(60);
              setQuickSlideUploadError(null);
              setQuickSlideFeedback(null);
            }}
            className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/12 border border-white/10 text-[10px] text-neutral-300"
          >
            Clear
          </button>
        </div>
      ),
      content: (() => {
        const activeQuickTheme =
          quickSlideThemeId !== 'auto'
            ? findThemeById(quickSlideThemeId, themes)
            : findThemeById(
                quickSlideType === 'welcome'
                  ? 'theme-worship'
                  : quickSlideType === 'announcement'
                  ? 'theme-broadcast-clean'
                  : 'theme-sermon',
                themes
              );
        const canSendQuick = Boolean(
          quickSlideTitle.trim() ||
            quickSlideBody.trim() ||
            quickSlideBgImageUrl ||
            quickSlideBgVideoUrl ||
            quickSlideBgColor ||
            quickSlideThemeId !== 'auto'
        );
        return (
          <div className="space-y-2">
            {/* Compact Selected Background Preview + Quick Upload */}
            <div className="flex items-center gap-2 bg-[#0B0D11] border border-white/10 rounded-md p-1.5">
              <div
                className="w-16 h-9 rounded overflow-hidden border border-white/15 relative shrink-0 bg-[#080A0F]"
                style={{
                  background: quickSlideBgColor || activeQuickTheme?.gradientCss,
                }}
              >
                {quickSlideBgVideoUrl ? (
                  <video
                    src={quickSlideBgVideoUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-cover"
                  />
                ) : quickSlideBgImageUrl ? (
                  <img
                    src={quickSlideBgImageUrl}
                    alt="Quick slide background"
                    className="w-full h-full object-cover"
                  />
                ) : !quickSlideBgColor && activeQuickTheme ? (
                  <ThemeBackdrop theme={activeQuickTheme} isThumbnail />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold text-white truncate">
                  {quickSlideBgVideoUrl
                    ? 'Uploaded Motion Video'
                    : quickSlideBgImageUrl
                    ? 'Uploaded Image BG'
                    : quickSlideBgColor
                    ? `Solid Color (${quickSlideBgColor})`
                    : quickSlideThemeId !== 'auto' && activeQuickTheme
                    ? activeQuickTheme.name
                    : 'Auto Default BG'}
                </p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <input
                    ref={quickSlideBgInputRef}
                    type="file"
                    accept="image/*,video/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void handleQuickSlideUploadBackground(f);
                    }}
                  />
                  <button
                    type="button"
                    disabled={quickSlideUploadingBg}
                    onClick={() => quickSlideBgInputRef.current?.click()}
                    className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-[10px] font-semibold text-white inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <Upload className="w-2.5 h-2.5 text-[#D4A853]" />
                    {quickSlideUploadingBg ? 'Uploading…' : 'Upload BG'}
                  </button>
                  {(quickSlideBgImageUrl ||
                    quickSlideBgVideoUrl ||
                    quickSlideBgColor ||
                    quickSlideThemeId !== 'auto') && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickSlideThemeId('auto');
                        setQuickSlideBgImageUrl(undefined);
                        setQuickSlideBgVideoUrl(undefined);
                        setQuickSlideBgColor(undefined);
                      }}
                      className="text-[10px] text-amber-300 hover:underline"
                    >
                      Reset BG
                    </button>
                  )}
                </div>
              </div>
            </div>

            <select
              aria-label="Quick Slide Type"
              value={quickSlideType}
              onChange={(e) => {
                const next = e.target.value as
                  | 'announcement'
                  | 'key_point'
                  | 'sermon_overview'
                  | 'welcome'
                  | 'lower_third';
                setQuickSlideType(next);
                if (next === 'sermon_overview' && !quickSlideTitle.trim() && !quickSlideBody.trim()) {
                  setQuickSlideTitle(sermon.title || sermon.centralTheme || '');
                  setQuickSlideBody(collectSermonOverviewCitations());
                  setQuickSlideSubtitle(sermon.speaker || '');
                }
              }}
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-2 py-1.5 text-xs text-neutral-200 focus:outline-none focus:border-[#D4A853]"
            >
              <option value="announcement">Announcement / Notice</option>
              <option value="sermon_overview">Sermon Overview</option>
              <option value="key_point">Key Point / Custom Slide</option>
              <option value="welcome">Welcome Slide</option>
              <option value="lower_third">Lower 3rd Banner</option>
            </select>

            <input
              type="text"
              value={quickSlideTitle}
              onChange={(e) => setQuickSlideTitle(e.target.value)}
              placeholder={
                quickSlideType === 'sermon_overview'
                  ? 'Sermon Title / Topic…'
                  : 'Title / Headline…'
              }
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853]"
            />

            <textarea
              rows={2}
              value={quickSlideBody}
              onChange={(e) => setQuickSlideBody(e.target.value)}
              placeholder={
                quickSlideType === 'sermon_overview'
                  ? 'Major Bible Reference(s) — citations only (e.g. John 3:16, Romans 8:28)'
                  : 'Message, event details, contact name, phone, email, or account details…'
              }
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853] resize-y"
            />

            <input
              type="text"
              value={quickSlideSubtitle}
              onChange={(e) => setQuickSlideSubtitle(e.target.value)}
              placeholder={
                quickSlideType === 'sermon_overview'
                  ? 'Preacher Name…'
                  : 'Subtitle / Time / Contact (optional)'
              }
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853]"
            />

            {/* Full Style & Background Library Picker (matches Slides Studio) */}
            <CollapsibleSubCard
              panelId="director-quick-slide:bg-library"
              title="Background Library & Style"
              icon={<Palette className="w-3 h-3 text-[#D4A853]" />}
              defaultCollapsed
            >
              <div className="space-y-2.5">
                <ThemeLibraryBrowser
                  themes={themes}
                  selectedPreviewThemeId={
                    !quickSlideBgColor && !quickSlideBgImageUrl && !quickSlideBgVideoUrl
                      ? quickSlideThemeId !== 'auto'
                        ? quickSlideThemeId
                        : null
                      : null
                  }
                  slidePickerMode
                  uploading={quickSlideUploadingBg}
                  uploadError={quickSlideUploadError}
                  onSelectSlideTheme={(theme) => {
                    setQuickSlideThemeId(theme.id);
                    setQuickSlideBgImageUrl(undefined);
                    setQuickSlideBgVideoUrl(undefined);
                    setQuickSlideBgColor(undefined);
                    setQuickSlideFeedback(`Selected "${theme.name}".`);
                    setTimeout(() => setQuickSlideFeedback(null), 2200);
                  }}
                  onUploadFile={handleQuickSlideUploadBackground}
                />

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/8 items-end">
                  <div>
                    <label className="block text-[10px] text-neutral-400 mb-1">Solid Color BG</label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={quickSlideBgColor || '#0B0D11'}
                        onChange={(e) => {
                          setQuickSlideBgColor(e.target.value);
                          setQuickSlideBgImageUrl(undefined);
                          setQuickSlideBgVideoUrl(undefined);
                        }}
                        className="w-7 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
                      />
                      {quickSlideBgColor && (
                        <button
                          type="button"
                          onClick={() => setQuickSlideBgColor(undefined)}
                          className="text-[10px] text-neutral-400 hover:text-white"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] text-neutral-400 mb-1">
                      <span>Scrim</span>
                      <span>{Math.round(quickSlideScrimOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.92}
                      step={0.04}
                      value={quickSlideScrimOpacity}
                      onChange={(e) => setQuickSlideScrimOpacity(Number(e.target.value))}
                      className="w-full accent-[#D4A853]"
                    />
                  </div>
                </div>

                <div className="space-y-1 pt-1.5 border-t border-white/8">
                  <span className="text-[10px] text-neutral-400 block">Quick Text Size</span>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        { label: 'Normal', title: 86, body: 48 },
                        { label: 'Large', title: 112, body: 64 },
                        { label: 'XL', title: 144, body: 84 },
                        { label: 'XXL', title: 180, body: 108 },
                      ] as const
                    ).map((preset) => {
                      const active =
                        quickSlideTitleSizePx === preset.title &&
                        quickSlideBodySizePx === preset.body;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setQuickSlideTitleSizePx(preset.title);
                            setQuickSlideBodySizePx(preset.body);
                          }}
                          className={`py-1 rounded text-[10px] font-semibold border transition-colors ${
                            active
                              ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#F5D07A]'
                              : 'bg-[#0B0D11] border-white/10 text-neutral-300 hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </CollapsibleSubCard>

            <div className="flex items-center gap-1.5 pt-0.5">
              <button
                type="button"
                disabled={!canSendQuick}
                onClick={async () => {
                  const payload = buildQuickSlidePayload();
                  if (!payload) return;
                  await onProjectSlide(payload, 'preview');
                  setQuickSlideFeedback('Sent to Preview.');
                  setTimeout(() => setQuickSlideFeedback(null), 2200);
                }}
                className="flex-1 px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-40 active:scale-95 transition-transform"
              >
                Send to Preview
              </button>
              <button
                type="button"
                disabled={!canSendQuick}
                onClick={async () => {
                  const payload = buildQuickSlidePayload();
                  if (!payload) return;
                  await onProjectSlide(payload, 'live');
                  setQuickSlideFeedback('Projected Live.');
                  setTimeout(() => setQuickSlideFeedback(null), 2200);
                }}
                className="flex-1 px-2.5 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-bold whitespace-nowrap disabled:opacity-40 active:scale-95 transition-transform"
              >
                Go Live
              </button>
            </div>

            {quickSlideUploadError && (
              <p className="text-[10px] text-red-400">{quickSlideUploadError}</p>
            )}
            {quickSlideFeedback && (
              <p className="text-[10px] text-emerald-300">{quickSlideFeedback}</p>
            )}
          </div>
        );
      })(),
    },
    {
      id: 'resource-browser',
      title: 'Resource Browser & Live AI Director',
      icon: <Sparkles className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: isListening ? 'Auto-Listen Active' : 'Audio · Songs · Scriptures · Slides · Themes',
      className: 'xl:col-span-12',
      keepMountedWhenCollapsed: true,
      bodyClassName: 'p-0',
      content: (
        <div>
          {/* Bottom Browser Tabs */}
          <div className="border-b border-white/10 bg-[#0E1117] px-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto">
            {(
              [
                ['live_ai', 'Live Audio & AI Director', Sparkles],
                ['songs', 'Songs & Hymns', Music],
                ['scriptures', 'Scriptures', BookOpen],
                ['slides', `Prepared Slides (${preparedSlides.length})`, ImageIcon],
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
          {/* TAB 1: LIVE AUDIO & AI DIRECTOR (kept mounted via CSS so switching bottom tabs or collapsing never stops Auto-Listen) */}
          <div className={bottomTab === 'live_ai' ? 'block' : 'hidden'}>
            <WorkspaceTileBoard
              boardId="director-live-ai"
              tiles={liveAiSubTiles}
              gridClassName="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start"
              boardLabel="Live AI Panels"
              compact
            />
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
                      placeholder={`Search ${totalSongCount.toLocaleString()} hymns & songs (SS&S #517, title, lyrics)…`}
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

          {/* TAB 3: EASYWORSHIP-STYLE SCRIPTURE BROWSER & MANUAL SELECTOR */}
          {bottomTab === 'scriptures' && (
            <div className="space-y-3">
              <ManualBibleNavigator
                serviceState={serviceState}
                bibleBooks={bibleBooks}
                bibleTranslations={bibleTranslations}
                bibleCatalog={bibleCatalog}
                pendingActions={pendingActions}
                onProjectManualPassage={onProjectManualPassage}
                onReturnManualRef={onReturnManualRef}
              />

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
                    placeholder='Or search by phrase / paraphrase (e.g. "Psalm 23:1", "no weapon formed against me", "do not worry")'
                    className="w-full bg-[#0B0D11] border border-white/10 rounded-md pl-8 pr-3 py-1.5 text-xs text-white"
                  />
                </div>
                {(() => {
                  const uploaded = bibleCatalog.filter((c) => c.isUserUploaded && c.cachedVerseCount > 0);
                  const builtIn = bibleCatalog.filter((c) => !c.isUserUploaded && c.cachedVerseCount > 0);
                  const catalogCodes = new Set([...uploaded, ...builtIn].map((c) => c.code.toLowerCase()));
                  const extras = bibleTranslations.filter((t) => !catalogCodes.has(t.toLowerCase()));
                  return (
                    <select
                      aria-label="Scripture Phrase Search Translation"
                      value={bibleTranslation}
                      onChange={(e) => setBibleTranslation(e.target.value)}
                      className="bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-white"
                    >
                      {uploaded.length > 0 || builtIn.length > 0 ? (
                        <>
                          {uploaded.length > 0 && (
                            <optgroup label={`Uploaded Offline (${uploaded.length})`}>
                              {uploaded.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.code}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {builtIn.length > 0 && (
                            <optgroup label={`Built-in Offline (${builtIn.length})`}>
                              {builtIn.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.code}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {extras.length > 0 && (
                            <optgroup label="Imported Offline">
                              {extras.map((t) => (
                                <option key={t} value={t}>
                                  {t}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </>
                      ) : (
                        bibleTranslations.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))
                      )}
                    </select>
                  );
                })()}
                <button
                  type="submit"
                  disabled={isSearchingBible}
                  className="px-4 py-1.5 rounded-md bg-[#D4A853] text-[#0B0D11] text-xs font-semibold active:scale-95 transition-transform"
                >
                  {isSearchingBible ? 'Looking up…' : 'Search Phrase'}
                </button>
              </form>

              <div className="divide-y divide-white/8 max-h-[170px] overflow-y-auto bg-[#0B0D11] border border-white/10 rounded-md">
                {bibleResults.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-4 text-center">
                    Use the Manual Bible Selector above for exact Book → Chapter → Verse ranges, or search any phrase here.
                  </p>
                ) : (
                  bibleResults.map((v) => {
                    return (
                      <div
                        key={`${v.translation}-${v.book}-${v.chapter}-${v.verse}`}
                        onClick={() =>
                          void onProjectManualPassage({
                            book: v.book,
                            chapter: v.chapter,
                            verseStart: v.verse,
                            verseEnd: v.verse,
                            translation: v.translation,
                            target: 'preview',
                            pinManual: true,
                          })
                        }
                        onDoubleClick={() =>
                          void onProjectManualPassage({
                            book: v.book,
                            chapter: v.chapter,
                            verseStart: v.verse,
                            verseEnd: v.verse,
                            translation: v.translation,
                            target: 'live',
                            pinManual: true,
                          })
                        }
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
                            void onProjectManualPassage({
                              book: v.book,
                              chapter: v.chapter,
                              verseStart: v.verse,
                              verseEnd: v.verse,
                              translation: v.translation,
                              target: 'live',
                              pinManual: true,
                            });
                          }}
                          className="px-3 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[11px] font-semibold shrink-0 active:scale-95 transition-transform"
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

          {/* TAB 4: PREPARED SLIDES QUICK DECK */}
          {bottomTab === 'slides' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-neutral-400">
                  Single-click any prepared slide to Preview, double-click or click Go Live to project.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenSlidesStudio()}
                  className="px-3 py-1.5 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Open Slides Studio
                </button>
              </div>
              {preparedSlides.length === 0 ? (
                <div className="bg-[#0B0D11] border border-white/10 rounded-md py-8 text-center text-xs text-neutral-500">
                  No prepared slides yet. Click “Open Slides Studio” to build announcements, pastor quote cards, or event photo flyers.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                  {preparedSlides.map((ps) => {
                    const th = findThemeById(ps.themeId, themes);
                    const thumb = ps.backgroundImageUrl || ps.portraitUrl;
                    const proj = () =>
                      preparedSlideToProjectionSlide(
                        ps,
                        serviceState.churchName,
                        serviceState.churchLogoUrl
                      );
                    const isLive = serviceState.liveSlide.preparedSlideId === ps.id;
                    return (
                      <div
                        key={ps.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => void onProjectSlide(proj(), 'preview')}
                        onDoubleClick={() => void onProjectSlide(proj(), 'live')}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void onProjectSlide(proj(), 'live');
                        }}
                        className={`text-left rounded-md overflow-hidden border cursor-pointer transition-colors ${
                          isLive ? 'border-[#D4A853]' : 'border-white/10 hover:border-white/30'
                        }`}
                      >
                        <div
                          className="h-20 relative bg-[#080A0F] overflow-hidden"
                          style={{ background: ps.backgroundColor || th?.gradientCss }}
                        >
                          {ps.backgroundVideoUrl ? (
                            <video
                              src={ps.backgroundVideoUrl}
                              muted
                              playsInline
                              preload="metadata"
                              className="w-full h-full object-cover opacity-90"
                            />
                          ) : thumb ? (
                            <img
                              src={thumb}
                              alt={ps.name}
                              className="w-full h-full object-cover opacity-90"
                            />
                          ) : !ps.backgroundColor && th ? (
                            <ThemeBackdrop theme={th} isThumbnail />
                          ) : null}
                          {(ps.backgroundVideoUrl || th?.videoUrl || th?.motionSpec) && (
                            <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-black/75 text-[#D4A853] text-[8px] font-bold uppercase">
                              Motion
                            </span>
                          )}
                        </div>
                        <div className="p-2 bg-[#0B0D11] flex items-center justify-between gap-1">
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-white truncate">{ps.name}</p>
                            <p className="text-[10px] text-neutral-400 truncate capitalize">
                              {ps.template.replace('_', ' ')}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenSlidesStudio(ps.id);
                              }}
                              title="Edit slide text, background image/video, logo & text size"
                              className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-neutral-200 text-[10px] font-semibold inline-flex items-center gap-0.5"
                            >
                              <Edit3 className="w-2.5 h-2.5" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onProjectSlide(proj(), 'live');
                              }}
                              className="px-2 py-0.5 rounded bg-[#D4A853] text-[#0B0D11] text-[10px] font-bold"
                            >
                              Live
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: BACKGROUNDS & VISUAL THEMES */}
          {bottomTab === 'themes' && (
            <div className="space-y-3">
              {/* Universal Smart Sermon Theme Controls */}
              <div className="bg-[#0B0D11] border border-[#D4A853]/30 rounded-md p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={generatingMsgTheme || generatingBg}
                      onClick={() => void handleGenerateThemeFromMessage()}
                      className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {generatingMsgTheme ? 'Generating from Message…' : 'Generate Theme from Message'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateSettings({ autoThemeEnabled: !serviceState.autoThemeEnabled })
                      }
                      className={`px-2.5 py-1.5 rounded text-xs font-semibold border whitespace-nowrap ${
                        serviceState.autoThemeEnabled
                          ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                          : 'bg-[#12151D] border-white/15 text-neutral-300 hover:text-white'
                      }`}
                    >
                      Auto-Theme: {serviceState.autoThemeEnabled ? 'ON' : 'OFF'}
                    </button>
                    <span className="text-[11px] text-neutral-400">
                      Adapts scripture &amp; text contrast automatically
                    </span>
                  </div>

                  {activeUniversalTheme && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="px-1.5 py-0.5 rounded bg-[#D4A853]/15 border border-[#D4A853]/40 text-[#D4A853] font-semibold">
                        Universal: {activeUniversalTheme.name} ({activeUniversalTheme.tone === 'light' ? 'Light' : 'Dark'})
                      </span>
                      {serviceState.universalThemeManualOverride && (
                        <>
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-amber-200 font-medium">
                            Manual override
                          </span>
                          <button
                            type="button"
                            onClick={() => void onSetUniversalTheme(null, { resumeAuto: true })}
                            className="px-2 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 font-medium whitespace-nowrap"
                          >
                            Resume Auto-Theme
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void onSetUniversalTheme(null)}
                        className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-neutral-200 inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset to Default
                      </button>
                    </div>
                  )}
                </div>

                {serviceState.lastAutoThemePrompt && (
                  <p className="text-[11px] text-neutral-400 truncate" title={serviceState.lastAutoThemePrompt}>
                    Prompt from message: “{serviceState.lastAutoThemePrompt}”
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 bg-[#0B0D11] border border-white/10 rounded-md p-2.5">
                <input
                  ref={bgUploadInputRef}
                  type="file"
                  accept="image/*,video/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleUploadBackground(f);
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingBg}
                  onClick={() => bgUploadInputRef.current?.click()}
                  className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                >
                  <Upload className="w-3.5 h-3.5 text-[#D4A853]" />
                  {uploadingBg ? 'Uploading…' : 'Upload Image / GIF / Video'}
                </button>

                <form
                  onSubmit={(e) => void handleGenerateBackground(e)}
                  className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[260px]"
                >
                  <input
                    type="text"
                    value={bgPrompt}
                    onChange={(e) => setBgPrompt(e.target.value)}
                    placeholder="Generate AI backdrop (e.g. warm golden sunrise rays over dark stone)…"
                    className="flex-1 min-w-[160px] bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white placeholder:text-neutral-500"
                  />
                  <select
                    aria-label="Image Generation Model"
                    value={bgModelId}
                    onChange={(e) => setBgModelId(e.target.value)}
                    className="bg-[#12151D] border border-white/10 rounded px-2 py-1.5 text-xs text-neutral-200 max-w-[210px]"
                  >
                    <option value="auto">Auto Online</option>
                    {providers
                      .filter((p) => p.categories.includes('visual_composition'))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                          {p.requiresOnline && !p.configured ? ' (Key not set)' : ''}
                        </option>
                      ))}
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-300 px-1.5 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={bgApplyToAll}
                      onChange={(e) => setBgApplyToAll(e.target.checked)}
                      className="accent-[#D4A853]"
                    />
                    Apply to all slides
                  </label>
                  <button
                    type="submit"
                    disabled={generatingBg || generatingMsgTheme || !bgPrompt.trim()}
                    className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {generatingBg ? 'Generating…' : 'Generate'}
                  </button>
                </form>
              </div>

              {bgFailoverNote && <p className="text-xs text-amber-300">{bgFailoverNote}</p>}
              {bgStatus && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#D4A853]">
                  <span>{bgStatus}</span>
                  {bgShowOfflineOffer && (
                    <button
                      type="button"
                      onClick={() => {
                        setBgShowOfflineOffer(false);
                        setBgStatus(null);
                        setBgModelId('local-offline-svg');
                        onSwitchToOffline();
                      }}
                      className="px-2.5 py-1 rounded bg-[#D4A853] text-[#0B0D11] text-[11px] font-semibold"
                    >
                      Switch to Offline Mode
                    </button>
                  )}
                </div>
              )}

              <ThemeLibraryBrowser
                themes={themes}
                activeUniversalThemeId={serviceState.universalThemeId}
                selectedPreviewThemeId={serviceState.previewSlide.themeId}
                motionSpeed={motionSpeed}
                motionPaused={motionPaused}
                onPreviewTheme={(t) =>
                  void onProjectSlide(
                    { ...serviceState.previewSlide, themeId: t.id, customSvgBackdrop: undefined },
                    'preview'
                  )
                }
                onSetUniversalTheme={(id) =>
                  void onSetUniversalTheme(id, id ? { manualOverride: true } : undefined)
                }
                onUpdateMotion={(patch) => void onUpdateSettings(patch)}
                onUploadFile={handleUploadBackground}
                uploading={uploadingBg}
                onDeleteCustomTheme={(t) => void handleDeleteCustomTheme(t.id)}
              />
            </div>
          )}
        </div>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      {audioError && (
        <div
          role="alert"
          className="bg-red-950/50 border border-red-500/40 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-red-100"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span className="leading-snug">{audioError.message}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {audioError.showOfflineOffer && (
              <button
                type="button"
                onClick={() => {
                  setAudioError(null);
                  onSwitchToOffline();
                }}
                className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[11px] font-semibold whitespace-nowrap"
              >
                Switch to Offline Mode
              </button>
            )}
            <button
              type="button"
              onClick={() => setBottomTab('live_ai')}
              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-white text-[11px] font-medium whitespace-nowrap"
            >
              Open Live Audio
            </button>
            <button
              type="button"
              aria-label="Dismiss audio alert"
              onClick={() => setAudioError(null)}
              className="p-1 rounded hover:bg-white/10 text-red-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {(isListening || liveInterim) && (
        <div className="bg-[#12151D] border border-emerald-500/30 rounded-lg px-4 h-[52px] flex items-center gap-3 text-xs overflow-hidden shrink-0">
          <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-emerald-400 shrink-0 whitespace-nowrap">
            <Mic className="w-3 h-3" />
            Live Transcript ({liveInterim?.channel || serviceState.activeChannel})
          </span>
          <div
            ref={liveTranscriptBarScrollRef}
            className="flex-1 min-w-0 h-full overflow-y-auto py-1.5 flex items-start [overflow-anchor:none]"
          >
            <p className="text-[#F4F5F7] leading-snug break-words w-full my-auto">
              {latestTranscriptText}
            </p>
          </div>
        </div>
      )}

      <WorkspaceTileBoard
        boardId="director-main"
        tiles={mainWorkspaceTiles}
        gridClassName="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start"
        boardLabel="Director Workspace"
      />
    </div>
  );
}
