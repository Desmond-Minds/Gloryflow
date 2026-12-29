import { useCallback, useEffect, useRef, useState } from 'react';
import { Monitor, AlertCircle, Mic, RotateCcw, ArrowDownCircle } from 'lucide-react';
import { resolveSlideTheme } from '../shared/slideUtils.ts';
import {
  CANONICAL_BIBLE_BOOKS,
  CANONICAL_BOOK_CHAPTER_VERSES,
  extractLiveScriptureRef,
} from '../shared/bibleReferenceParser.ts';
import type {
  AnnouncementItem,
  AudioChannelRole,
  BibleVerseRecord,
  CustomCueLibraryState,
  DesktopDisplaySnapshot,
  DictionaryEntry,
  DirectorBootstrapPayload,
  ManualScriptureReference,
  PreparedSlide,
  ProjectionSlide,
  ServiceState,
  SongRecord,
  StageTypographySettings,
  UnfreezeBehavior,
  UploadedMediaItem,
  VisualTheme,
  VoiceCueRule,
} from '../shared/types.ts';
import type { DesktopUpdateState } from './desktopBridge.ts';
import './desktopBridge.ts';
import { AgentPipelineBar } from './components/AgentPipelineBar.tsx';
import { ApiProviderSettingsDrawer } from './components/ApiProviderSettingsDrawer.tsx';
import { type TranscriptSegmentMeta } from './components/AudioCapturePanel.tsx';
import { CueManagerView } from './components/CueManagerView.tsx';
import { DirectorWorkspace } from './components/DirectorWorkspace.tsx';
import { ScriptureView } from './components/ScriptureView.tsx';
import { SermonStudioView } from './components/SermonStudioView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { SlidesStudioView } from './components/SlidesStudioView.tsx';
import { StageCanvas } from './components/StageCanvas.tsx';
import { WorshipHymnalView } from './components/WorshipHymnalView.tsx';

type NavTab = 'director' | 'slides' | 'worship' | 'scripture' | 'cues' | 'sermon' | 'settings';

export interface StageLiveCaption {
  text: string;
  isInterim: boolean;
  updatedAt: number;
}

const STAGE_CHANNEL_NAME = 'gloryflow_stage_sync';

export default function App() {
  const isStageOutputWindow =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('output') === 'stage';

  const [data, setData] = useState<DirectorBootstrapPayload | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('director');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [liveInterim, setLiveInterim] = useState<{ text: string; channel: AudioChannelRole } | null>(null);
  const [stageCaption, setStageCaption] = useState<StageLiveCaption | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [displaySnapshot, setDisplaySnapshot] = useState<DesktopDisplaySnapshot | null>(null);
  const [stageCursorHidden, setStageCursorHidden] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [externalMicToggleSignal, setExternalMicToggleSignal] = useState(0);
  const [pendingActions, setPendingActions] = useState<Set<string>>(() => new Set());
  const [providerDrawerOpen, setProviderDrawerOpen] = useState(false);
  const [confirmNewSession, setConfirmNewSession] = useState(false);
  const [isResettingSession, setIsResettingSession] = useState(false);
  const [selectedSlidesStudioId, setSelectedSlidesStudioId] = useState<string | null>(null);
  const [desktopUpdateState, setDesktopUpdateState] = useState<DesktopUpdateState | null>(null);

  const channelRef = useRef<BroadcastChannel | null>(null);
  const interimInFlightRef = useRef<boolean>(false);
  const interimInFlightSinceRef = useRef<number>(0);
  const pendingInterimCueRef = useRef<{ text: string; channel: AudioChannelRole } | null>(null);
  const refinementMapRef = useRef<Map<string, string>>(new Map());
  const dismissedIdsRef = useRef<Map<string, number>>(new Map());
  const manualActionTsRef = useRef<number>(0);
  const lastAutoSlideTsRef = useRef<number>(0);
  const instantAnalysisSeqRef = useRef<number>(0);
  const manualProjectSeqRef = useRef<number>(0);
  const stepSeqRef = useRef<number>(0);
  const stepSyncInFlightRef = useRef<boolean>(false);
  const pendingStepPayloadRef = useRef<{
    delta: 1 | -1;
    book?: string;
    chapter?: number;
    verse?: number;
    translation?: string;
    seq: number;
  } | null>(null);
  const chapterVersesCacheRef = useRef<Map<string, BibleVerseRecord[]>>(new Map());
  const chapterFetchInFlightRef = useRef<Set<string>>(new Set());
  const pendingActionsRef = useRef<Set<string>>(new Set());
  const captionClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCaptionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCaptionRef = useRef<StageLiveCaption | null | undefined>(undefined);
  const lastCaptionBroadcastMsRef = useRef<number>(0);
  const showCaptionRef = useRef<boolean>(false);
  const latestDataRef = useRef<DirectorBootstrapPayload | null>(null);
  const latestCaptionRef = useRef<StageLiveCaption | null>(null);
  showCaptionRef.current = Boolean(data?.serviceState.showLiveTranscriptionOnStage);
  latestDataRef.current = data;
  latestCaptionRef.current = stageCaption;

  const prefetchChapterVerses = useCallback((book: string, chapter: number, translation: string) => {
    if (!book || !Number.isFinite(chapter) || chapter < 1 || !translation) return;
    const key = `${translation.toUpperCase()}|${book.toLowerCase()}|${chapter}`;
    if (chapterVersesCacheRef.current.has(key) || chapterFetchInFlightRef.current.has(key)) return;
    chapterFetchInFlightRef.current.add(key);
    void fetch(
      `/api/bible/chapter-verses?book=${encodeURIComponent(book)}&chapter=${chapter}&translation=${encodeURIComponent(translation)}`
    )
      .then(async (resp) => {
        if (!resp.ok) return;
        const json = (await resp.json()) as { verses?: BibleVerseRecord[] };
        if (Array.isArray(json.verses) && json.verses.length > 0) {
          if (chapterVersesCacheRef.current.size > 40) {
            const oldestKey = chapterVersesCacheRef.current.keys().next().value;
            if (oldestKey) chapterVersesCacheRef.current.delete(oldestKey);
          }
          chapterVersesCacheRef.current.set(key, json.verses);
        }
      })
      .catch(() => {})
      .finally(() => {
        chapterFetchInFlightRef.current.delete(key);
      });
  }, []);

  // Warm the local chapter verse cache whenever Live Output or the scripture anchor changes
  useEffect(() => {
    if (isStageOutputWindow || !data) return;
    const activeSlide =
      data.serviceState.displayFrozen && data.serviceState.previewSlide.type === 'scripture'
        ? data.serviceState.previewSlide
        : data.serviceState.liveSlide;
    const extracted = extractLiveScriptureRef(
      activeSlide,
      data.serviceState.primaryTranslation || 'KJV',
      data.bibleBooks,
      data.bibleTranslations
    );
    const anchor = extracted
      ? { book: extracted.book, chapter: extracted.chapter, translation: extracted.translation }
      : data.serviceState.activeScriptureAnchor
      ? {
          book: data.serviceState.activeScriptureAnchor.book,
          chapter: data.serviceState.activeScriptureAnchor.chapter,
          translation:
            data.serviceState.activeScriptureAnchor.translation ||
            data.serviceState.primaryTranslation ||
            'KJV',
        }
      : null;
    if (!anchor) return;
    prefetchChapterVerses(anchor.book, anchor.chapter, anchor.translation);
    const chCounts = CANONICAL_BOOK_CHAPTER_VERSES[anchor.book];
    if (chCounts && anchor.chapter < chCounts.length) {
      prefetchChapterVerses(anchor.book, anchor.chapter + 1, anchor.translation);
    }
    if (anchor.chapter > 1) {
      prefetchChapterVerses(anchor.book, anchor.chapter - 1, anchor.translation);
    }
  }, [
    isStageOutputWindow,
    data?.serviceState.liveSlide?.id,
    data?.serviceState.liveSlide?.title,
    data?.serviceState.previewSlide?.id,
    data?.serviceState.activeScriptureAnchor?.book,
    data?.serviceState.activeScriptureAnchor?.chapter,
    data?.serviceState.primaryTranslation,
    prefetchChapterVerses,
  ]);

  const setActionPending = useCallback((key: string, active: boolean) => {
    if (active) {
      pendingActionsRef.current.add(key);
    } else {
      pendingActionsRef.current.delete(key);
    }
    setPendingActions(new Set(pendingActionsRef.current));
  }, []);

  const pruneDismissedSuggestions = useCallback((suggestions: ProjectionSlide[]): ProjectionSlide[] => {
    const now = Date.now();
    for (const [id, ts] of dismissedIdsRef.current.entries()) {
      if (now - ts > 15_000) dismissedIdsRef.current.delete(id);
    }
    if (dismissedIdsRef.current.size === 0) return suggestions;
    return suggestions.filter((s) => !dismissedIdsRef.current.has(s.id));
  }, []);

  const fetchJsonWithTimeout = useCallback(
    async <T,>(url: string, init?: RequestInit, timeoutMs = 8000): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const resp = await fetch(url, { ...init, signal: controller.signal });
        let parsed: (T & { error?: string }) | null = null;
        try {
          parsed = (await resp.json()) as T & { error?: string };
        } catch {
          parsed = null;
        }
        if (!resp.ok) {
          return {
            ok: false,
            status: resp.status,
            data: parsed,
            error: parsed?.error || `Request failed (${resp.status})`,
          };
        }
        return { ok: true, status: resp.status, data: parsed };
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        return {
          ok: false,
          status: 0,
          data: null,
          error: isAbort ? 'Request timed out — please try again.' : 'Network error — please try again.',
        };
      } finally {
        clearTimeout(timer);
      }
    },
    []
  );

  const broadcastStage = useCallback(
    (payload: {
      serviceState: DirectorBootstrapPayload['serviceState'];
      themes: VisualTheme[];
      liveCaption?: StageLiveCaption | null;
    }) => {
      try {
        channelRef.current?.postMessage(payload);
      } catch {
        // Ignore broadcast errors in restricted contexts
      }
    },
    []
  );

  const sendCaptionNow = useCallback((caption: StageLiveCaption | null) => {
    lastCaptionBroadcastMsRef.current = Date.now();
    try {
      channelRef.current?.postMessage({ kind: 'caption', liveCaption: caption });
    } catch {
      // Ignore broadcast errors in restricted contexts
    }
    if (!isStageOutputWindow) {
      void fetch('/api/director/caption', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          caption ? { text: caption.text, isInterim: caption.isInterim } : { text: null }
        ),
      }).catch(() => {});
    }
  }, [isStageOutputWindow]);

  const broadcastCaption = useCallback(
    (caption: StageLiveCaption | null, immediate = false) => {
      const now = Date.now();
      const elapsed = now - lastCaptionBroadcastMsRef.current;
      if (immediate || !caption?.isInterim || elapsed >= 120) {
        if (pendingCaptionTimerRef.current) {
          clearTimeout(pendingCaptionTimerRef.current);
          pendingCaptionTimerRef.current = null;
        }
        pendingCaptionRef.current = undefined;
        sendCaptionNow(caption);
        return;
      }
      // Trailing flush guarantees the latest spoken interim phrase is never dropped
      pendingCaptionRef.current = caption;
      if (!pendingCaptionTimerRef.current) {
        pendingCaptionTimerRef.current = setTimeout(() => {
          pendingCaptionTimerRef.current = null;
          const queued = pendingCaptionRef.current;
          pendingCaptionRef.current = undefined;
          if (queued !== undefined) {
            sendCaptionNow(queued);
          }
        }, Math.max(25, 120 - elapsed));
      }
    },
    [sendCaptionNow]
  );

  const pushStageCaption = useCallback(
    (text: string | null, isInterim: boolean) => {
      if (captionClearTimerRef.current) {
        clearTimeout(captionClearTimerRef.current);
        captionClearTimerRef.current = null;
      }
      const clean = (text || '').replace(/\s+/g, ' ').trim();
      if (!clean) {
        if (latestCaptionRef.current !== null) {
          setStageCaption(null);
          latestCaptionRef.current = null;
        }
        if (showCaptionRef.current) {
          broadcastCaption(null, true);
        }
        return;
      }
      const next: StageLiveCaption = { text: clean, isInterim, updatedAt: Date.now() };
      latestCaptionRef.current = next;
      if (showCaptionRef.current) {
        setStageCaption(next);
        broadcastCaption(next, !isInterim);
      }
      captionClearTimerRef.current = setTimeout(() => {
        latestCaptionRef.current = null;
        if (showCaptionRef.current) {
          setStageCaption(null);
          broadcastCaption(null, true);
        }
      }, 10_000);
    },
    [broadcastCaption]
  );

  useEffect(() => {
    return () => {
      if (captionClearTimerRef.current) clearTimeout(captionClearTimerRef.current);
      if (pendingCaptionTimerRef.current) clearTimeout(pendingCaptionTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const bridge = window.gloryflowDesktop;
    if (!bridge?.isDesktop || isStageOutputWindow) return;
    let active = true;
    void bridge.getUpdateState?.().then((s) => {
      if (active && s) setDesktopUpdateState(s);
    });
    const unsub = bridge.onUpdateState?.((next) => {
      if (active) setDesktopUpdateState(next);
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, [isStageOutputWindow]);

  const fetchBootstrap = useCallback(async () => {
    try {
      const resp = await fetch('/api/state');
      if (!resp.ok) throw new Error('Failed to load GloryFlow AI state');
      const json = (await resp.json()) as DirectorBootstrapPayload;
      setData(json);
      if (json.liveCaption) {
        setStageCaption(json.liveCaption);
        latestCaptionRef.current = json.liveCaption;
      }
      if (!isStageOutputWindow) {
        broadcastStage({
          serviceState: json.serviceState,
          themes: json.visualThemes,
          liveCaption: json.serviceState.showLiveTranscriptionOnStage
            ? json.liveCaption ?? latestCaptionRef.current
            : null,
        });
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to reach backend server');
    }
  }, [broadcastStage, isStageOutputWindow]);

  useEffect(() => {
    const bc = new BroadcastChannel(STAGE_CHANNEL_NAME);
    channelRef.current = bc;
    if (isStageOutputWindow) {
      bc.onmessage = (event) => {
        const msg = event.data as {
          kind?: string;
          liveCaption?: StageLiveCaption | null;
          serviceState?: DirectorBootstrapPayload['serviceState'];
          themes?: VisualTheme[];
        };
        if (msg?.kind === 'caption') {
          setStageCaption(msg.liveCaption ?? null);
          return;
        }
        if (msg?.serviceState && msg?.themes) {
          setData((prev) =>
            prev
              ? { ...prev, serviceState: msg.serviceState!, visualThemes: msg.themes! }
              : prev
          );
          if ('liveCaption' in msg) {
            setStageCaption(msg.liveCaption ?? null);
          }
        }
      };
      // Ask any open Director window for an immediate full sync (including active live caption)
      try {
        bc.postMessage({ kind: 'stage_ready' });
      } catch {
        // Ignore restricted BroadcastChannel contexts
      }
    } else {
      bc.onmessage = (event) => {
        const msg = event.data as { kind?: string };
        if (msg?.kind === 'stage_ready' && latestDataRef.current) {
          broadcastStage({
            serviceState: latestDataRef.current.serviceState,
            themes: latestDataRef.current.visualThemes,
            liveCaption: latestDataRef.current.serviceState.showLiveTranscriptionOnStage
              ? latestCaptionRef.current
              : null,
          });
        }
      };
    }
    fetchBootstrap();
    return () => bc.close();
  }, [fetchBootstrap, isStageOutputWindow, broadcastStage]);

  // Dedicated server-sent event stream for Stage Output windows so live captions, slides,
  // and caption settings transmit reliably even across isolated popups, refreshes, or LAN projectors.
  useEffect(() => {
    if (!isStageOutputWindow || typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/stage/stream');
    es.addEventListener('state', (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent).data) as {
          serviceState?: DirectorBootstrapPayload['serviceState'];
          visualThemes?: VisualTheme[];
        };
        if (payload?.serviceState && payload?.visualThemes) {
          setData((prev) =>
            prev
              ? { ...prev, serviceState: payload.serviceState!, visualThemes: payload.visualThemes! }
              : prev
          );
        }
      } catch {
        // ignore malformed SSE frame
      }
    });
    es.addEventListener('caption', (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent).data) as {
          liveCaption?: StageLiveCaption | null;
        };
        setStageCaption(payload?.liveCaption ?? null);
      } catch {
        // ignore malformed SSE frame
      }
    });
    return () => {
      es.close();
    };
  }, [isStageOutputWindow]);

  const refreshDisplays = useCallback(() => {
    const bridge = typeof window !== 'undefined' ? window.gloryflowDesktop : undefined;
    if (!bridge?.getDisplays) return;
    void bridge.getDisplays().then((snap) => setDisplaySnapshot(snap)).catch(() => {});
  }, []);

  useEffect(() => {
    if (isStageOutputWindow) return;
    const bridge = typeof window !== 'undefined' ? window.gloryflowDesktop : undefined;
    if (!bridge) return;
    refreshDisplays();
    const unsub = bridge.onDisplaysChanged?.((snap) => setDisplaySnapshot(snap));
    return () => {
      unsub?.();
    };
  }, [isStageOutputWindow, refreshDisplays]);

  // Hide mouse pointer after brief inactivity & allow Escape to close/exit fullscreen on Stage Output
  useEffect(() => {
    if (!isStageOutputWindow) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const wakeCursor = () => {
      setStageCursorHidden(false);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setStageCursorHidden(true), 2000);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (window.gloryflowDesktop?.closeStageWindow) {
          void window.gloryflowDesktop.closeStageWindow();
        } else if (document.fullscreenElement) {
          void document.exitFullscreen?.().catch(() => {});
        }
      }
    };
    wakeCursor();
    window.addEventListener('mousemove', wakeCursor);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('mousemove', wakeCursor);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isStageOutputWindow]);

  // Lightweight poll while Auto-Listen is active so newly generated themes, mode switches,
  // speaker detection, announcements, and periodic 5–10 min key-point broadcasts sync smoothly to Stage.
  const shouldPollLiveTick = !isStageOutputWindow && isListening;

  useEffect(() => {
    if (!shouldPollLiveTick) return;
    let cancelled = false;
    let lastVersion = -1;
    const poll = async () => {
      try {
        const resp = await fetch('/api/director/live-tick');
        if (!resp.ok || cancelled) return;
        const json = (await resp.json()) as {
          version?: number;
          visualThemes?: VisualTheme[];
          serviceState?: ServiceState;
          sermon?: DirectorBootstrapPayload['sermon'];
          announcements?: AnnouncementItem[];
          bibleTranslations?: string[];
          bibleCatalog?: DirectorBootstrapPayload['bibleCatalog'];
        };
        if (cancelled || !json.serviceState || !json.visualThemes) return;
        if (typeof json.version === 'number' && lastVersion >= 0 && json.version < lastVersion) {
          return;
        }
        setData((prev) => {
          if (!prev) return prev;
          const sameVersion = typeof json.version === 'number' && json.version === lastVersion;
          const sameSlide = prev.serviceState.liveSlide.id === json.serviceState!.liveSlide.id;
          const samePreview =
            prev.serviceState.previewSlide.id === json.serviceState!.previewSlide.id;
          const sameLyricSync =
            prev.serviceState.lyricSync.songId === json.serviceState!.lyricSync.songId &&
            prev.serviceState.lyricSync.sectionId === json.serviceState!.lyricSync.sectionId &&
            prev.serviceState.lyricSync.lineIndex === json.serviceState!.lyricSync.lineIndex;
          const sameTheme = prev.serviceState.universalThemeId === json.serviceState!.universalThemeId;
          const sameAt = prev.serviceState.lastAutoThemeAt === json.serviceState!.lastAutoThemeAt;
          const sameKp = prev.serviceState.lastKeyPointBroadcastAt === json.serviceState!.lastKeyPointBroadcastAt;
          const sameNextKp = prev.serviceState.nextKeyPointBroadcastAt === json.serviceState!.nextKeyPointBroadcastAt;
          const sameMode = prev.serviceState.activeListeningMode === json.serviceState!.activeListeningMode;
          const sameReason = prev.serviceState.autoModeReason === json.serviceState!.autoModeReason;
          const sameStage = prev.serviceState.currentStage === json.serviceState!.currentStage;
          const sameSermonActive = prev.serviceState.sermonModeActive === json.serviceState!.sermonModeActive;
          const sameSermonManual = prev.serviceState.sermonModeManual === json.serviceState!.sermonModeManual;
          const sameTrans =
            prev.serviceState.primaryTranslation === json.serviceState!.primaryTranslation &&
            prev.serviceState.lastAutoTranslationNote === json.serviceState!.lastAutoTranslationNote;
          const prevAnchor = prev.serviceState.activeScriptureAnchor;
          const nextAnchor = json.serviceState!.activeScriptureAnchor;
          const sameAnchor =
            prevAnchor?.book === nextAnchor?.book &&
            prevAnchor?.chapter === nextAnchor?.chapter &&
            prevAnchor?.verse === nextAnchor?.verse;
          const sameCount = prev.visualThemes.length === json.visualThemes!.length;
          const sameAnn = !json.announcements || prev.announcements.length === json.announcements.length;
          const sameBibles =
            !json.bibleTranslations ||
            (prev.bibleTranslations.length === json.bibleTranslations.length &&
              prev.bibleTranslations.every((t, idx) => t === json.bibleTranslations![idx]));
          const sameCaptionCfg =
            prev.serviceState.showLiveTranscriptionOnStage === json.serviceState!.showLiveTranscriptionOnStage &&
            prev.serviceState.liveTranscriptionPosition === json.serviceState!.liveTranscriptionPosition &&
            prev.serviceState.liveTranscriptionFontScale === json.serviceState!.liveTranscriptionFontScale;
          const sameManualRef =
            prev.serviceState.manualScriptureRef?.book === json.serviceState!.manualScriptureRef?.book &&
            prev.serviceState.manualScriptureRef?.chapter === json.serviceState!.manualScriptureRef?.chapter &&
            prev.serviceState.manualScriptureRef?.verseStart === json.serviceState!.manualScriptureRef?.verseStart &&
            prev.serviceState.manualScriptureRef?.verseEnd === json.serviceState!.manualScriptureRef?.verseEnd &&
            prev.serviceState.manualScriptureRef?.translation === json.serviceState!.manualScriptureRef?.translation;
          const sameQuotes =
            !json.sermon ||
            (prev.sermon.quotes.length === json.sermon.quotes.length &&
              prev.sermon.quotes[0]?.id === json.sermon.quotes[0]?.id);
          const prevSug = prev.serviceState.queuedSuggestions || [];
          const nextSug = json.serviceState!.queuedSuggestions || [];
          const sameSuggestions =
            prevSug.length === nextSug.length &&
            prevSug.every((s, idx) => s.id === nextSug[idx]?.id && s.title === nextSug[idx]?.title);
          if (
            sameVersion &&
            sameSlide &&
            samePreview &&
            sameLyricSync &&
            sameTheme &&
            sameAt &&
            sameKp &&
            sameNextKp &&
            sameMode &&
            sameReason &&
            sameStage &&
            sameSermonActive &&
            sameSermonManual &&
            sameTrans &&
            sameAnchor &&
            sameManualRef &&
            sameCount &&
            sameAnn &&
            sameBibles &&
            sameCaptionCfg &&
            sameQuotes &&
            sameSuggestions
          ) {
            return prev;
          }
          if (typeof json.version === 'number') lastVersion = json.version;
          const sanitizedSuggestions = pruneDismissedSuggestions(
            json.serviceState!.queuedSuggestions || []
          );
          const prevSlideTs = Date.parse(prev.serviceState.liveSlide.timestamp || '') || 0;
          const incomingSlideTs = Date.parse(json.serviceState!.liveSlide.timestamp || '') || 0;
          const preserveRecentLive =
            Date.now() - manualActionTsRef.current < 1800 ||
            Date.now() - lastAutoSlideTsRef.current < 2200 ||
            (prevSlideTs > 0 && incomingSlideTs > 0 && prevSlideTs > incomingSlideTs);
          const mergedServiceState: ServiceState = {
            ...json.serviceState!,
            queuedSuggestions: sanitizedSuggestions,
            liveSlide: preserveRecentLive ? prev.serviceState.liveSlide : json.serviceState!.liveSlide,
          };
          const next = {
            ...prev,
            visualThemes: json.visualThemes!,
            serviceState: mergedServiceState,
            sermon: json.sermon || prev.sermon,
            announcements: json.announcements || prev.announcements,
            bibleTranslations: json.bibleTranslations || prev.bibleTranslations,
            bibleCatalog: json.bibleCatalog || prev.bibleCatalog,
          };
          broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
          return next;
        });
      } catch {
        // ignore transient poll failures
      }
    };
    const timer = setInterval(() => void poll(), 2_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [shouldPollLiveTick, broadcastStage, pruneDismissedSuggestions]);

  // Dedicated Fullscreen Stage Display Window (/?output=stage)
  if (isStageOutputWindow) {
    if (!data) {
      return <div className="w-screen h-screen bg-black" />;
    }
    const stageSlide =
      data.serviceState.displayFrozen && data.serviceState.frozenSlide
        ? data.serviceState.frozenSlide
        : data.serviceState.liveSlide;
    const liveTheme = resolveSlideTheme(
      stageSlide,
      data.visualThemes,
      data.serviceState.universalThemeId
    );

    return (
      <div
        className={`w-screen h-screen bg-black overflow-hidden ${
          stageCursorHidden ? 'cursor-none' : 'cursor-default'
        }`}
        onDoubleClick={() => {
          if (document.fullscreenElement) {
            void document.exitFullscreen?.().catch(() => {});
          } else {
            void document.documentElement.requestFullscreen?.().catch(() => {});
          }
        }}
      >
        <StageCanvas
          slide={stageSlide}
          theme={liveTheme}
          typography={data.serviceState.stageTypography}
          blackout={data.serviceState.blackout}
          clearTextOnly={data.serviceState.clearTextOnly}
          lowerThirdMode={data.serviceState.lowerThirdMode}
          motionSpeed={data.serviceState.backgroundMotionSpeed ?? 1}
          motionPaused={Boolean(data.serviceState.backgroundMotionPaused)}
          showLiveCaption={Boolean(data.serviceState.showLiveTranscriptionOnStage)}
          liveCaptionText={stageCaption?.text || null}
          liveCaptionPosition={data.serviceState.liveTranscriptionPosition || 'bottom'}
          liveCaptionIsInterim={Boolean(stageCaption?.isInterim)}
          liveCaptionScale={data.serviceState.liveTranscriptionFontScale ?? 1}
          liveLogoUrl={data.serviceState.churchLogoUrl}
          liveLogoOverlay={data.serviceState.liveLogoOverlay}
          isStageOutput
          className="w-full h-full"
        />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#0B0D11] text-neutral-300 flex flex-col items-center justify-center gap-3 text-sm">
        <img src="/icon.png" alt="GLORYFLOW AI" className="w-12 h-12 rounded-xl shadow-lg" />
        <span>Loading GLORYFLOW AI Studio…</span>
      </div>
    );
  }

  const { serviceState } = data;

  async function updateSettings(patch: Record<string, unknown>) {
    setErrorBanner(null);
    const resp = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const json = (await resp.json()) as {
      serviceState: DirectorBootstrapPayload['serviceState'];
      selectedProviders: DirectorBootstrapPayload['selectedProviders'];
      sermon: DirectorBootstrapPayload['sermon'];
    };
    setData((prev) => {
      if (!prev) return prev;
      const next = {
        ...prev,
        serviceState: json.serviceState,
        selectedProviders: json.selectedProviders,
        sermon: json.sermon,
      };
      broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
      return next;
    });
    if ('showLiveTranscriptionOnStage' in patch) {
      broadcastCaption(patch.showLiveTranscriptionOnStage ? stageCaption : null, true);
    }
    const typoPatch = patch.stageTypography as Partial<StageTypographySettings> | undefined;
    if (
      typoPatch &&
      window.gloryflowDesktop?.setDisplayConfig &&
      ('autoOpenOnExternalDisplay' in typoPatch || 'preferredDisplayId' in typoPatch)
    ) {
      const res = await window.gloryflowDesktop.setDisplayConfig({
        autoOpenStage: typoPatch.autoOpenOnExternalDisplay,
        preferredDisplayId: typoPatch.preferredDisplayId,
      });
      if (res.snapshot) setDisplaySnapshot(res.snapshot);
    }
  }

  async function handleStartNewSession() {
    if (isResettingSession) return;
    setIsResettingSession(true);
    setErrorBanner(null);
    try {
      const resp = await fetch('/api/session/new', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!resp.ok) {
        throw new Error('Failed to start a new session');
      }
      const json = (await resp.json()) as {
        serviceState: DirectorBootstrapPayload['serviceState'];
        sermon: DirectorBootstrapPayload['sermon'];
        transcripts: DirectorBootstrapPayload['transcripts'];
        announcements: DirectorBootstrapPayload['announcements'];
      };

      // Reset transient local live captions, interim buffers, and dismissed-suggestion memory
      setLiveInterim(null);
      setStageCaption(null);
      latestCaptionRef.current = null;
      pendingInterimCueRef.current = null;
      refinementMapRef.current.clear();
      dismissedIdsRef.current.clear();
      setConfirmNewSession(false);

      setData((prev) => {
        if (!prev) return prev;
        const next: DirectorBootstrapPayload = {
          ...prev,
          serviceState: json.serviceState,
          sermon: json.sermon,
          transcripts: json.transcripts || [],
          announcements: json.announcements || [],
          liveCaption: null,
        };
        broadcastStage({
          serviceState: next.serviceState,
          themes: next.visualThemes,
          liveCaption: null,
        });
        return next;
      });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to start a new session');
    } finally {
      setIsResettingSession(false);
    }
  }

  async function handleInterimTranscript(
    text: string,
    channel: AudioChannelRole,
    runCueCheck = true
  ) {
    const clean = text.trim();
    if (!clean) {
      setLiveInterim(null);
      pendingInterimCueRef.current = null;
      return;
    }
    setLiveInterim({ text: clean, channel });
    pushStageCaption(clean, true);
    if (!runCueCheck) return;
    // Self-heal if an earlier interim check hung past 5s so interim Bible detection can NEVER freeze permanently
    if (interimInFlightRef.current && Date.now() - interimInFlightSinceRef.current > 5_000) {
      interimInFlightRef.current = false;
    }
    if (interimInFlightRef.current) {
      // Queue the latest spoken interim text so Bible callouts & verbatim readings are NEVER dropped while a previous check is in flight
      pendingInterimCueRef.current = { text: clean, channel };
      return;
    }

    interimInFlightRef.current = true;
    interimInFlightSinceRef.current = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4_500);
    try {
      const resp = await fetch('/api/analyze/interim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ text: clean, channel }),
      });
      if (!resp.ok) return;
      const json = (await resp.json()) as {
        matched?: boolean;
        serviceState?: DirectorBootstrapPayload['serviceState'];
      };
      if (json.matched && json.serviceState) {
        lastAutoSlideTsRef.current = Date.now();
        setData((prev) => {
          if (!prev) return prev;
          const sanitizedSuggestions = pruneDismissedSuggestions(
            json.serviceState!.queuedSuggestions || []
          );
          const next = {
            ...prev,
            serviceState: {
              ...json.serviceState!,
              queuedSuggestions: sanitizedSuggestions,
            },
          };
          broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
          return next;
        });
      }
    } catch {
      // ignore transient interim check timeouts / failures
    } finally {
      clearTimeout(timeoutId);
      interimInFlightRef.current = false;
      const queued = pendingInterimCueRef.current;
      if (queued && queued.text !== clean) {
        pendingInterimCueRef.current = null;
        void handleInterimTranscript(queued.text, queued.channel, true);
      } else {
        pendingInterimCueRef.current = null;
      }
    }
  }

  async function handleReloadEnv(): Promise<{ ok: boolean; loadedFrom?: string | null }> {
    try {
      const resp = await fetch('/api/settings/reload-env', { method: 'POST' });
      if (!resp.ok) return { ok: false };
      const json = (await resp.json()) as {
        providers: DirectorBootstrapPayload['providers'];
        loadedFrom?: string | null;
      };
      setData((prev) => (prev ? { ...prev, providers: json.providers } : prev));
      return { ok: true, loadedFrom: json.loadedFrom ?? null };
    } catch {
      return { ok: false };
    }
  }

  function handleAudioSignal(signal: {
    kind: 'singing_detected' | 'singing_stopped';
    confidence: number;
    intensity: number;
  }) {
    void fetch('/api/analyze/audio-signal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(signal),
    })
      .then(async (resp) => {
        if (!resp.ok) return;
        const json = (await resp.json()) as { serviceState?: ServiceState };
        if (!json.serviceState) return;
        setData((prev) => {
          if (!prev) return prev;
          const next = { ...prev, serviceState: json.serviceState! };
          broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
          return next;
        });
      })
      .catch(() => {});
  }

  async function handleBroadcastKeyPointNow(): Promise<{ ok: boolean; message?: string }> {
    try {
      const resp = await fetch('/api/sermon/broadcast-key-point', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceManual: true }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        serviceState?: ServiceState;
        sermon?: DirectorBootstrapPayload['sermon'];
        slide?: { body?: string };
      };
      if (!resp.ok || !json.ok) {
        return { ok: false, message: json.error || 'No new key point ready yet.' };
      }
      setData((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          serviceState: json.serviceState || prev.serviceState,
          sermon: json.sermon || prev.sermon,
        };
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
        return next;
      });
      return { ok: true, message: json.slide?.body ? 'Key point broadcast live.' : 'Done.' };
    } catch {
      return { ok: false, message: 'Failed to broadcast key point.' };
    }
  }

  async function handleBroadcastNextAnnouncement(): Promise<{ ok: boolean; message?: string }> {
    try {
      const resp = await fetch('/api/announcements/broadcast-next', { method: 'POST' });
      const json = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        announcement?: AnnouncementItem;
        announcements?: AnnouncementItem[];
        serviceState?: ServiceState;
      };
      if (!resp.ok || !json.ok) {
        return { ok: false, message: json.error || 'No announcement available.' };
      }
      setData((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          serviceState: json.serviceState || prev.serviceState,
          announcements: json.announcements || prev.announcements,
        };
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
        return next;
      });
      return { ok: true, message: json.announcement ? `Broadcast: ${json.announcement.title}` : 'Done.' };
    } catch {
      return { ok: false, message: 'Failed to broadcast announcement.' };
    }
  }

  function handleRefineTranscript(
    refinedText: string,
    channel: AudioChannelRole,
    refinementId: string,
    meta?: { engineId?: string; confidence?: number }
  ) {
    const clean = refinedText.trim();
    if (!clean) return;
    const entryId = refinementMapRef.current.get(refinementId);
    if (entryId) {
      setData((prev) =>
        prev
          ? {
              ...prev,
              transcripts: prev.transcripts.map((t) =>
                t.id === entryId ? { ...t, text: clean } : t
              ),
            }
          : prev
      );
      void fetch(`/api/transcripts/${encodeURIComponent(entryId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: clean,
          ...(meta?.engineId ? { engineId: meta.engineId } : {}),
          ...(typeof meta?.confidence === 'number' ? { confidence: meta.confidence } : {}),
        }),
      }).catch(() => {});
    }

    // Re-check fast cue matching silently without overwriting liveInterim caption
    void fetch('/api/analyze/interim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: clean, channel, skipCaption: true }),
    })
      .then(async (resp) => {
        if (!resp.ok) return;
        const json = (await resp.json()) as {
          matched?: boolean;
          serviceState?: DirectorBootstrapPayload['serviceState'];
        };
        if (json.matched && json.serviceState) {
          setData((prev) => {
            if (!prev) return prev;
            const next = { ...prev, serviceState: json.serviceState! };
            broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
            return next;
          });
        }
      })
      .catch(() => {});
  }

  async function handleAnalyzeTranscript(
    text: string,
    channel: AudioChannelRole,
    refinementId?: string,
    meta?: TranscriptSegmentMeta
  ) {
    const analysisSeq = ++instantAnalysisSeqRef.current;
    setLiveInterim(null);
    if (text.trim()) {
      pushStageCaption(text.trim(), false);
    }
    setIsAnalyzing(true);
    setErrorBanner(null);
    const instantController = new AbortController();
    const instantTimeout = setTimeout(() => instantController.abort(), 10_000);
    try {
      // 1. Instant local/deterministic match (<50ms): queues or projects verses, hymns, lyrics, and commands immediately
      const instantResp = await fetch('/api/analyze/instant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: instantController.signal,
        body: JSON.stringify({
          text,
          channel,
          ...(meta || {}),
        }),
      });
      clearTimeout(instantTimeout);
      const instantJson = (await instantResp.json()) as {
        error?: string;
        entry?: DirectorBootstrapPayload['transcripts'][0];
        serviceState?: DirectorBootstrapPayload['serviceState'];
        sermon?: DirectorBootstrapPayload['sermon'];
        announcements?: AnnouncementItem[];
        instantMatched?: boolean;
      };
      if (!instantResp.ok && instantJson.error) {
        setErrorBanner(instantJson.error);
        setIsAnalyzing(false);
        return;
      }

      if (refinementId && instantJson.entry?.id) {
        refinementMapRef.current.set(refinementId, instantJson.entry.id);
        if (refinementMapRef.current.size > 50) {
          const oldestKey = refinementMapRef.current.keys().next().value;
          if (oldestKey !== undefined) refinementMapRef.current.delete(oldestKey);
        }
      }

      if (instantJson.instantMatched) {
        lastAutoSlideTsRef.current = Date.now();
      }
      setData((prev) => {
        if (!prev) return prev;
        const rawNext = instantJson.serviceState || prev.serviceState;
        const nextState: ServiceState = {
          ...rawNext,
          queuedSuggestions: pruneDismissedSuggestions(rawNext.queuedSuggestions || []),
        };
        if (nextState.liveSlide.id !== prev.serviceState.liveSlide.id) {
          lastAutoSlideTsRef.current = Date.now();
        }
        const next = {
          ...prev,
          serviceState: nextState,
          sermon: instantJson.sermon || prev.sermon,
          announcements: instantJson.announcements || prev.announcements,
          transcripts: instantJson.entry
            ? [...prev.transcripts, instantJson.entry].slice(-80)
            : prev.transcripts,
        };
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
        return next;
      });
      setIsAnalyzing(false);

      // 2. Non-blocking background Deep Intelligence (Gemini -> OpenAI -> Vault -> Deterministic Rolling Safety Net)
      const deepController = new AbortController();
      const deepTimeout = setTimeout(() => deepController.abort(), 18_000);
      void fetch('/api/analyze/deep', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: deepController.signal,
        body: JSON.stringify({
          text,
          channel,
          entryId: instantJson.entry?.id,
          alreadyMatchedScripture: instantJson.instantMatched,
        }),
      })
        .then(async (deepResp) => {
          clearTimeout(deepTimeout);
          if (!deepResp.ok) return;
          const deepJson = (await deepResp.json()) as {
            entry?: DirectorBootstrapPayload['transcripts'][0];
            serviceState?: DirectorBootstrapPayload['serviceState'];
            sermon?: DirectorBootstrapPayload['sermon'];
            announcements?: AnnouncementItem[];
            visualThemes?: VisualTheme[];
            aiSummaryApplied?: boolean;
          };
          if (!deepJson.aiSummaryApplied) return;
          setData((prev) => {
            if (!prev) return prev;
            const incoming = deepJson.serviceState;
            let nextState = prev.serviceState;
            if (incoming) {
              const prevSlideTs = Date.parse(prev.serviceState.liveSlide.timestamp || '') || 0;
              const incSlideTs = Date.parse(incoming.liveSlide.timestamp || '') || 0;
              const isStaleDeep = analysisSeq < instantAnalysisSeqRef.current;
              const keepCurrentLive =
                Date.now() - manualActionTsRef.current < 1800 ||
                (prevSlideTs > 0 && incSlideTs > 0 && prevSlideTs > incSlideTs) ||
                (isStaleDeep &&
                  prev.serviceState.liveSlide.id !== incoming.liveSlide.id &&
                  prevSlideTs >= incSlideTs);
              const sanitizedSuggestions = pruneDismissedSuggestions(
                incoming.queuedSuggestions || []
              );
              nextState = {
                ...incoming,
                liveSlide: keepCurrentLive ? prev.serviceState.liveSlide : incoming.liveSlide,
                previewSlide:
                  isStaleDeep && prevSlideTs > incSlideTs
                    ? prev.serviceState.previewSlide
                    : incoming.previewSlide,
                queuedSuggestions: sanitizedSuggestions,
              };
              if (!keepCurrentLive && incoming.liveSlide.id !== prev.serviceState.liveSlide.id) {
                lastAutoSlideTsRef.current = Date.now();
              }
            }
            const updatedTranscripts = deepJson.entry
              ? prev.transcripts.map((t) => (t.id === deepJson.entry!.id ? deepJson.entry! : t))
              : prev.transcripts;
            const next = {
              ...prev,
              serviceState: nextState,
              sermon: deepJson.sermon || prev.sermon,
              announcements: deepJson.announcements || prev.announcements,
              visualThemes: deepJson.visualThemes || prev.visualThemes,
              transcripts: updatedTranscripts,
            };
            broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
            return next;
          });
        })
        .catch(() => {
          clearTimeout(deepTimeout);
          // Keep instant projection intact even if background reasoning fails
        });
    } catch (err) {
      clearTimeout(instantTimeout);
      setErrorBanner(err instanceof Error ? err.message : 'Analysis request failed');
      setIsAnalyzing(false);
    }
  }

  async function handleSendCommand(command: string) {
    setErrorBanner(null);
    const resp = await fetch('/api/ai/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command }),
    });
    const json = (await resp.json()) as {
      serviceState?: DirectorBootstrapPayload['serviceState'];
      error?: string;
    };
    if (!resp.ok) {
      const msg = json.error || 'Command failed';
      setErrorBanner(msg);
      throw new Error(msg);
    }
    if (json.serviceState) {
      setData((prev) => {
        if (!prev) return prev;
        const next = { ...prev, serviceState: json.serviceState! };
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
        return next;
      });
    }
  }

  async function handleProjectSlide(slide?: ProjectionSlide, target: 'live' | 'preview' = 'live') {
    const actionKey = slide?.id ? `proj:${target}:${slide.id}` : `proj:${target}:preview-promote`;
    // Prevent accidental duplicate firing on the exact same button while never blocking other buttons
    if (pendingActionsRef.current.has(actionKey)) return;
    setActionPending(actionKey, true);
    setErrorBanner(null);

    const prevSnapshot = latestDataRef.current?.serviceState;
    // Instant optimistic UI feedback (<16ms)
    if (target === 'live') {
      manualActionTsRef.current = Date.now();
      if (slide?.id) dismissedIdsRef.current.set(slide.id, Date.now());
      setData((prev) => {
        if (!prev) return prev;
        const promoted = slide || prev.serviceState.previewSlide;
        const nextSuggestions = slide?.id
          ? prev.serviceState.queuedSuggestions.filter(
              (item) => item.id !== slide.id && !(item.type === slide.type && item.title === slide.title)
            )
          : prev.serviceState.queuedSuggestions;
        const isFrozen = Boolean(prev.serviceState.displayFrozen);
        const next = {
          ...prev,
          serviceState: isFrozen
            ? {
                ...prev.serviceState,
                previewSlide: promoted,
                latestBackgroundSlide: promoted,
                queuedSuggestions: nextSuggestions,
              }
            : {
                ...prev.serviceState,
                liveSlide: promoted,
                previewSlide: slide || prev.serviceState.previewSlide,
                queuedSuggestions: nextSuggestions,
              },
        };
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
        return next;
      });
    } else if (slide) {
      setData((prev) =>
        prev
          ? {
              ...prev,
              serviceState: { ...prev.serviceState, previewSlide: slide },
            }
          : prev
      );
    }

    try {
      const res = await fetchJsonWithTimeout<{ serviceState: DirectorBootstrapPayload['serviceState'] }>(
        '/api/projection/live',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slide, target }),
        },
        8000
      );
      if (!res.ok || !res.data?.serviceState) {
        if (slide?.id) dismissedIdsRef.current.delete(slide.id);
        if (prevSnapshot) {
          setData((prev) => (prev ? { ...prev, serviceState: prevSnapshot } : prev));
        }
        setErrorBanner(res.error || 'Could not project slide — please try again.');
        return;
      }
      setData((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          serviceState: {
            ...res.data!.serviceState,
            queuedSuggestions: pruneDismissedSuggestions(
              res.data!.serviceState.queuedSuggestions || []
            ),
          },
        };
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
        return next;
      });
    } finally {
      setActionPending(actionKey, false);
    }
  }

  async function handleProjectManualPassage(params: {
    book: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
    translation: string;
    target: 'preview' | 'live';
    pinManual?: boolean;
    optimisticSlide?: ProjectionSlide;
  }) {
    const seq = ++manualProjectSeqRef.current;
    const actionKey = `manual:${params.target}`;
    setActionPending(actionKey, true);
    setErrorBanner(null);

    const { optimisticSlide, ...serverPayload } = params;
    // Instant optimistic live/preview update (<10ms) so manual Go Live / Display feels immediate everywhere
    if (params.target === 'live') {
      manualActionTsRef.current = Date.now();
    }
    if (optimisticSlide) {
      setData((prev) => {
        if (!prev) return prev;
        const isFrozen = Boolean(prev.serviceState.displayFrozen);
        const nextState: ServiceState =
          params.target === 'live' && !isFrozen
            ? {
                ...prev.serviceState,
                liveSlide: optimisticSlide,
                previewSlide: optimisticSlide,
              }
            : {
                ...prev.serviceState,
                previewSlide: optimisticSlide,
                latestBackgroundSlide: params.target === 'live' ? optimisticSlide : prev.serviceState.latestBackgroundSlide,
              };
        const next = { ...prev, serviceState: nextState };
        if (params.target === 'live' && !isFrozen) {
          broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
        }
        return next;
      });
    }

    try {
      const res = await fetchJsonWithTimeout<{ serviceState: ServiceState; error?: string }>(
        '/api/bible/passage',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(serverPayload),
        },
        8000
      );
      if (seq !== manualProjectSeqRef.current) return;
      if (!res.ok || !res.data?.serviceState) {
        setErrorBanner(res.error || 'Could not load Bible passage.');
        return;
      }
      setData((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          serviceState: {
            ...res.data!.serviceState,
            queuedSuggestions: pruneDismissedSuggestions(
              res.data!.serviceState.queuedSuggestions || []
            ),
          },
        };
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
        return next;
      });
    } finally {
      if (seq === manualProjectSeqRef.current) {
        setActionPending(actionKey, false);
      }
    }
  }

  async function handleReturnManualRef(
    target: 'preview' | 'live' = 'live',
    ref?: ManualScriptureReference,
    translation?: string
  ) {
    const actionKey = 'manual:return';
    if (pendingActionsRef.current.has(actionKey)) return;
    setActionPending(actionKey, true);
    setErrorBanner(null);
    if (target === 'live') manualActionTsRef.current = Date.now();
    try {
      const res = await fetchJsonWithTimeout<{ serviceState: ServiceState; error?: string }>(
        '/api/bible/return-manual',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            target,
            translation,
            book: ref?.book,
            chapter: ref?.chapter,
            verseStart: ref?.verseStart,
            verseEnd: ref?.verseEnd,
          }),
        },
        8000
      );
      if (!res.ok || !res.data?.serviceState) {
        setErrorBanner(res.error || 'No pinned manual reference available.');
        return;
      }
      setData((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          serviceState: {
            ...res.data!.serviceState,
            queuedSuggestions: pruneDismissedSuggestions(
              res.data!.serviceState.queuedSuggestions || []
            ),
          },
        };
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
        return next;
      });
    } finally {
      setActionPending(actionKey, false);
    }
  }

  async function handleProjectAndReturn(
    slide?: ProjectionSlide,
    target: 'live' | 'preview' = 'live'
  ) {
    await handleProjectSlide(slide, target);
    if (target !== 'preview') {
      setActiveTab('director');
    }
  }

  async function handleSwitchTranslation(
    translation: string,
    target: 'live' | 'preview' = 'live'
  ) {
    setErrorBanner(null);
    const resp = await fetch('/api/scripture/switch-translation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ translation, target, updatePrimary: true }),
    });
    const json = (await resp.json()) as {
      serviceState?: DirectorBootstrapPayload['serviceState'];
      error?: string;
    };
    if (!resp.ok || !json.serviceState) {
      setErrorBanner(json.error || 'Could not switch Bible translation.');
      return;
    }
    setData((prev) => {
      if (!prev) return prev;
      const next = { ...prev, serviceState: json.serviceState! };
      broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
      return next;
    });
  }

  async function handleFreezeDisplay() {
    setErrorBanner(null);
    manualActionTsRef.current = Date.now();
    // Instant optimistic freeze so the live stage locks on the exact current frame in <10ms
    setData((prev) => {
      if (!prev || prev.serviceState.displayFrozen) return prev;
      const next: DirectorBootstrapPayload = {
        ...prev,
        serviceState: {
          ...prev.serviceState,
          displayFrozen: true,
          frozenSlide: { ...prev.serviceState.liveSlide },
          frozenAt: new Date().toISOString(),
          latestBackgroundSlide: null,
        },
      };
      broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
      return next;
    });

    const res = await fetchJsonWithTimeout<{ ok: boolean; serviceState?: ServiceState }>(
      '/api/display/freeze',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
      5000
    );
    if (res.ok && res.data?.serviceState) {
      setData((prev) => {
        if (!prev) return prev;
        const next = { ...prev, serviceState: res.data!.serviceState! };
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
        return next;
      });
    }
  }

  async function handleUnfreezeDisplay(behavior?: UnfreezeBehavior) {
    setErrorBanner(null);
    manualActionTsRef.current = Date.now();
    const res = await fetchJsonWithTimeout<{ ok: boolean; serviceState?: ServiceState }>(
      '/api/display/unfreeze',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ behavior }),
      },
      5000
    );
    if (!res.ok || !res.data?.serviceState) {
      setErrorBanner(res.error || 'Could not unfreeze display.');
      return;
    }
    setData((prev) => {
      if (!prev) return prev;
      const next = { ...prev, serviceState: res.data!.serviceState! };
      broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
      return next;
    });
  }

  function flushStepSyncQueue() {
    if (stepSyncInFlightRef.current) return;
    const job = pendingStepPayloadRef.current;
    if (!job) return;
    pendingStepPayloadRef.current = null;
    stepSyncInFlightRef.current = true;

    void (async () => {
      try {
        const resp = await fetch('/api/scripture/step', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(5000),
          body: JSON.stringify({
            delta: job.delta,
            book: job.book,
            chapter: job.chapter,
            verse: job.verse,
            translation: job.translation,
          }),
        });
        const json = (await resp.json()) as {
          ok?: boolean;
          serviceState?: ServiceState;
          atBoundary?: boolean;
          boundaryMessage?: string;
          error?: string;
        };
        if (!resp.ok) {
          if (job.seq === stepSeqRef.current && json.error) {
            setErrorBanner(json.error);
          }
        } else if (json.serviceState && job.seq === stepSeqRef.current && !pendingStepPayloadRef.current) {
          // Only overwrite optimistic state when this response corresponds to the very latest click
          manualActionTsRef.current = Date.now();
          setData((prev) => {
            if (!prev) return prev;
            const next = { ...prev, serviceState: json.serviceState! };
            broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
            return next;
          });
        }
      } catch (err) {
        if (job.seq === stepSeqRef.current) {
          setErrorBanner(
            err instanceof Error ? `Step verse failed: ${err.message}` : 'Could not step to adjacent verse.'
          );
        }
      } finally {
        stepSyncInFlightRef.current = false;
        if (pendingStepPayloadRef.current) {
          flushStepSyncQueue();
        }
      }
    })();
  }

  async function handleStepScripture(delta: 1 | -1) {
    setErrorBanner(null);
    manualActionTsRef.current = Date.now();
    const mySeq = ++stepSeqRef.current;
    const currentData = latestDataRef.current;

    let resolvedTarget: { book: string; chapter: number; verse: number; translation: string } | null = null;

    if (currentData) {
      const s = currentData.serviceState;
      const isFrozen = Boolean(s.displayFrozen);
      const sourceSlide = isFrozen && s.previewSlide.type === 'scripture' ? s.previewSlide : s.liveSlide;
      const extracted = extractLiveScriptureRef(
        sourceSlide,
        s.primaryTranslation || 'KJV',
        currentData.bibleBooks,
        currentData.bibleTranslations
      );
      const cur = extracted
        ? {
            book: extracted.book,
            chapter: extracted.chapter,
            verse: extracted.verseStart,
            translation: extracted.translation,
          }
        : s.activeScriptureAnchor
        ? {
            book: s.activeScriptureAnchor.book,
            chapter: s.activeScriptureAnchor.chapter,
            verse: s.activeScriptureAnchor.verse,
            translation: s.activeScriptureAnchor.translation || s.primaryTranslation || 'KJV',
          }
        : null;

      if (cur) {
        const canonicalBook =
          CANONICAL_BIBLE_BOOKS.find((b) => b.toLowerCase() === cur.book.toLowerCase()) || cur.book;
        const bookIdx = CANONICAL_BIBLE_BOOKS.indexOf(canonicalBook);
        const chapCounts = CANONICAL_BOOK_CHAPTER_VERSES[canonicalBook] || [];
        let targetBook = canonicalBook;
        let targetChapter = cur.chapter;
        let targetVerse = cur.verse + delta;
        let atHardBoundary = false;

        if (delta > 0) {
          const curChapMax = chapCounts[cur.chapter - 1] || 176;
          if (targetVerse > curChapMax) {
            if (cur.chapter < chapCounts.length) {
              targetChapter = cur.chapter + 1;
              targetVerse = 1;
            } else if (bookIdx >= 0 && bookIdx < CANONICAL_BIBLE_BOOKS.length - 1) {
              targetBook = CANONICAL_BIBLE_BOOKS[bookIdx + 1];
              targetChapter = 1;
              targetVerse = 1;
            } else {
              targetVerse = cur.verse;
              atHardBoundary = true;
            }
          }
        } else if (targetVerse < 1) {
          if (cur.chapter > 1) {
            targetChapter = cur.chapter - 1;
            targetVerse = chapCounts[targetChapter - 1] || 1;
          } else if (bookIdx > 0) {
            targetBook = CANONICAL_BIBLE_BOOKS[bookIdx - 1];
            const prevCounts = CANONICAL_BOOK_CHAPTER_VERSES[targetBook] || [1];
            targetChapter = prevCounts.length;
            targetVerse = prevCounts[targetChapter - 1] || 1;
          } else {
            targetVerse = 1;
            atHardBoundary = true;
          }
        }

        if (atHardBoundary) {
          return;
        }

        resolvedTarget = {
          book: targetBook,
          chapter: targetChapter,
          verse: targetVerse,
          translation: cur.translation,
        };

        // 0ms instant lookup from local chapter verse cache (works for BOTH Next Verse and Prev Verse!)
        const cacheKey = `${cur.translation.toUpperCase()}|${targetBook.toLowerCase()}|${targetChapter}`;
        const cachedChapter = chapterVersesCacheRef.current.get(cacheKey);
        const cachedRec = cachedChapter?.find((v) => v.verse === targetVerse);

        // Prefetch target + adjacent chapters silently for uninterrupted rapid stepping
        prefetchChapterVerses(targetBook, targetChapter, cur.translation);
        const targetChapCounts = CANONICAL_BOOK_CHAPTER_VERSES[targetBook] || [];
        if (targetChapter < targetChapCounts.length) {
          prefetchChapterVerses(targetBook, targetChapter + 1, cur.translation);
        }
        if (targetChapter > 1) {
          prefetchChapterVerses(targetBook, targetChapter - 1, cur.translation);
        }

        if (cachedRec) {
          const refTitle = `${cachedRec.book} ${cachedRec.chapter}:${cachedRec.verse}`;
          const nextOptimisticSlide: ProjectionSlide = {
            id: `slide-scripture-${cachedRec.book.toLowerCase().replace(/\s+/g, '')}-${cachedRec.chapter}-${cachedRec.verse}-${Date.now()}-fast`,
            type: 'scripture',
            title: refTitle,
            body: cachedRec.text,
            subtitle: `${refTitle} · ${cur.translation}`,
            verifiedSource: `Verified Bible Store (${cur.translation})`,
            themeId: 'theme-scripture',
            confidence: 1.0,
            similarityScore: 1.0,
            scriptureMatchKind: 'reference',
            timestamp: new Date().toISOString(),
          };

          const upcomingRec = cachedChapter?.find((v) => v.verse === targetVerse + 1);
          const upcomingPreview: ProjectionSlide | null = upcomingRec
            ? {
                id: `slide-scripture-${upcomingRec.book.toLowerCase().replace(/\s+/g, '')}-${upcomingRec.chapter}-${upcomingRec.verse}-${Date.now()}-prev`,
                type: 'scripture',
                title: `${upcomingRec.book} ${upcomingRec.chapter}:${upcomingRec.verse}`,
                body: upcomingRec.text,
                subtitle: `${upcomingRec.book} ${upcomingRec.chapter}:${upcomingRec.verse} · ${cur.translation}`,
                verifiedSource: `Verified Bible Store (${cur.translation})`,
                themeId: 'theme-scripture',
                confidence: 1.0,
                similarityScore: 1.0,
                scriptureMatchKind: 'reference',
                timestamp: new Date().toISOString(),
              }
            : null;

          setData((prev) => {
            if (!prev) return prev;
            const frozenNow = Boolean(prev.serviceState.displayFrozen);
            const anchorSnap = {
              book: cachedRec.book,
              chapter: cachedRec.chapter,
              verse: cachedRec.verse,
              translation: cur.translation,
              timestamp: new Date().toISOString(),
            };
            const nextState: ServiceState = frozenNow
              ? {
                  ...prev.serviceState,
                  previewSlide: nextOptimisticSlide,
                  latestBackgroundSlide: nextOptimisticSlide,
                  activeScriptureAnchor: anchorSnap,
                }
              : {
                  ...prev.serviceState,
                  liveSlide: nextOptimisticSlide,
                  previewSlide: upcomingPreview || prev.serviceState.previewSlide,
                  lastDisplayedScripture: anchorSnap,
                  activeScriptureAnchor: anchorSnap,
                  blackout: false,
                };
            const next = { ...prev, serviceState: nextState };
            if (!frozenNow) {
              broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
            }
            return next;
          });
        } else if (delta === 1 && !isFrozen) {
          // Fallback 0ms optimistic promotion if chapter cache hasn't finished warming yet
          setData((prev) => {
            if (!prev || prev.serviceState.displayFrozen) return prev;
            const preview = prev.serviceState.previewSlide;
            if (
              preview &&
              preview.type === 'scripture' &&
              preview.title &&
              preview.title !== prev.serviceState.liveSlide.title
            ) {
              const next = {
                ...prev,
                serviceState: {
                  ...prev.serviceState,
                  liveSlide: preview,
                  blackout: false,
                },
              };
              broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
              return next;
            }
            return prev;
          });
        }
      }
    }

    // Coalesce rapid clicks so backend sync always lands on the exact latest target without lagging or out-of-order flashes
    pendingStepPayloadRef.current = {
      delta,
      book: resolvedTarget?.book,
      chapter: resolvedTarget?.chapter,
      verse: resolvedTarget?.verse,
      translation: resolvedTarget?.translation,
      seq: mySeq,
    };
    flushStepSyncQueue();
  }

  function handleMediaUpdated(payload: {
    visualThemes?: VisualTheme[];
    uploadedMedia?: UploadedMediaItem[];
    serviceState?: ServiceState;
  }) {
    setData((prev) => {
      if (!prev) return prev;
      const next = {
        ...prev,
        visualThemes: payload.visualThemes ?? prev.visualThemes,
        uploadedMedia: payload.uploadedMedia ?? prev.uploadedMedia,
        serviceState: payload.serviceState ?? prev.serviceState,
      };
      broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
      return next;
    });
  }

  async function handleSetUniversalTheme(
    themeId: string | null,
    opts?: { manualOverride?: boolean; resumeAuto?: boolean }
  ) {
    setErrorBanner(null);
    const body: Record<string, unknown> = {
      manualOverride: opts?.manualOverride,
      resumeAuto: opts?.resumeAuto,
    };
    if (themeId !== null || !opts?.resumeAuto) {
      body.themeId = themeId;
    }
    const resp = await fetch('/api/themes/universal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await resp.json()) as {
      serviceState?: ServiceState;
      visualThemes?: VisualTheme[];
      error?: string;
    };
    if (!resp.ok || !json.serviceState) {
      setErrorBanner(json.error || 'Could not update universal theme.');
      return;
    }
    handleMediaUpdated({
      serviceState: json.serviceState,
      visualThemes: json.visualThemes,
    });
  }

  function handleSlidesChange(preparedSlides: PreparedSlide[]) {
    setData((prev) => (prev ? { ...prev, preparedSlides } : prev));
  }

  function handleSwitchToOffline() {
    void updateSettings({ engineMode: 'offline' });
  }

  async function handleDismissSuggestion(id: string) {
    const actionKey = `dismiss:${id}`;
    if (pendingActionsRef.current.has(actionKey)) return;
    setActionPending(actionKey, true);
    dismissedIdsRef.current.set(id, Date.now());
    const prevQueue = latestDataRef.current?.serviceState.queuedSuggestions;
    // Instant optimistic removal (<16ms)
    setData((prev) =>
      prev
        ? {
            ...prev,
            serviceState: {
              ...prev.serviceState,
              queuedSuggestions: prev.serviceState.queuedSuggestions.filter((q) => q.id !== id),
            },
          }
        : prev
    );
    try {
      const res = await fetchJsonWithTimeout<{ queuedSuggestions: ProjectionSlide[] }>(
        '/api/projection/dismiss-suggestion',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id }),
        },
        8000
      );
      if (!res.ok || !res.data?.queuedSuggestions) {
        dismissedIdsRef.current.delete(id);
        if (prevQueue) {
          setData((prev) =>
            prev
              ? { ...prev, serviceState: { ...prev.serviceState, queuedSuggestions: prevQueue } }
              : prev
          );
        }
        setErrorBanner(res.error || 'Could not dismiss suggestion.');
        return;
      }
      setData((prev) =>
        prev
          ? {
              ...prev,
              serviceState: {
                ...prev.serviceState,
                queuedSuggestions: pruneDismissedSuggestions(res.data!.queuedSuggestions),
              },
            }
          : prev
      );
    } finally {
      setActionPending(actionKey, false);
    }
  }

  async function handleAddScheduleItem(item: Partial<DirectorBootstrapPayload['schedule'][0]>) {
    const resp = await fetch('/api/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    });
    const json = (await resp.json()) as {
      schedule: DirectorBootstrapPayload['schedule'];
    };
    setData((prev) => (prev ? { ...prev, schedule: json.schedule } : prev));
  }

  async function handleActivateScheduleItem(id: string) {
    const resp = await fetch(`/api/schedule/${id}/activate`, { method: 'POST' });
    const json = (await resp.json()) as {
      schedule: DirectorBootstrapPayload['schedule'];
      serviceState: DirectorBootstrapPayload['serviceState'];
    };
    setData((prev) => {
      if (!prev) return prev;
      const next = { ...prev, schedule: json.schedule, serviceState: json.serviceState };
      broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
      return next;
    });
  }

  async function handleAnnouncementStatus(id: string, status: AnnouncementItem['status']) {
    const actionKey = `ann:${id}`;
    if (pendingActionsRef.current.has(actionKey)) return;
    setActionPending(actionKey, true);
    setErrorBanner(null);
    if (status === 'projected') manualActionTsRef.current = Date.now();
    const prevAnns = latestDataRef.current?.announcements;
    setData((prev) => {
      if (!prev) return prev;
      const targetAnn = prev.announcements.find((a) => a.id === id);
      const nextAnns = prev.announcements.map((a) => (a.id === id ? { ...a, status } : a));
      let nextServiceState = prev.serviceState;
      if (status === 'projected' && targetAnn) {
        const optSlide: ProjectionSlide = {
          id: `slide-ann-${targetAnn.id}`,
          type: 'announcement',
          title: targetAnn.title,
          body: targetAnn.draftCopy || targetAnn.summary,
          subtitle: `${targetAnn.dateText} · ${targetAnn.timeText} · ${targetAnn.venue}`,
          metadataLine: `${prev.serviceState.churchName} · ${targetAnn.targetGroup}`,
          themeId: 'theme-broadcast-clean',
          verifiedSource: 'Church Announcement',
          confidence: 1,
          timestamp: new Date().toISOString(),
        };
        nextServiceState = {
          ...prev.serviceState,
          liveSlide: optSlide,
          previewSlide: optSlide,
        };
      }
      const next = { ...prev, announcements: nextAnns, serviceState: nextServiceState };
      if (status === 'projected') {
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
      }
      return next;
    });
    try {
      const res = await fetchJsonWithTimeout<{
        announcements: AnnouncementItem[];
        serviceState: DirectorBootstrapPayload['serviceState'];
      }>(
        `/api/announcements/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        },
        8000
      );
      if (!res.ok || !res.data?.serviceState) {
        if (prevAnns) {
          setData((prev) => (prev ? { ...prev, announcements: prevAnns } : prev));
        }
        setErrorBanner(res.error || 'Could not update announcement.');
        return;
      }
      setData((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          announcements: res.data!.announcements,
          serviceState: res.data!.serviceState,
        };
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
        return next;
      });
    } finally {
      setActionPending(actionKey, false);
    }
  }

  async function handleQuoteStatus(id: string, status: 'approved' | 'projected' | 'dismissed') {
    const actionKey = `quote:${id}`;
    if (pendingActionsRef.current.has(actionKey)) return;
    setActionPending(actionKey, true);
    setErrorBanner(null);
    if (status === 'projected') manualActionTsRef.current = Date.now();
    const prevQuotes = latestDataRef.current?.sermon.quotes;
    // Instant optimistic status + Live Stage broadcast (<10ms)
    setData((prev) => {
      if (!prev) return prev;
      const targetQuote = prev.sermon.quotes.find((q) => q.id === id);
      const nextQuotes = prev.sermon.quotes.map((q) => (q.id === id ? { ...q, status } : q));
      let nextServiceState = prev.serviceState;
      if (status === 'projected' && targetQuote) {
        const optSlide: ProjectionSlide = {
          id: `slide-q-${targetQuote.id}`,
          type: targetQuote.contentType === 'verbatim' ? 'quotation' : 'key_point',
          title: targetQuote.contentType === 'verbatim' ? 'Sermon Quote' : 'Key Point',
          body: targetQuote.text,
          subtitle: [targetQuote.speaker, targetQuote.churchName || prev.serviceState.churchName]
            .filter(Boolean)
            .join(' · '),
          themeId: 'theme-broadcast-clean',
          verifiedSource: 'Live Sermon Key Point',
          confidence: 1,
          timestamp: new Date().toISOString(),
        };
        nextServiceState = {
          ...prev.serviceState,
          liveSlide: optSlide,
          previewSlide: optSlide,
        };
      }
      const next = {
        ...prev,
        sermon: { ...prev.sermon, quotes: nextQuotes },
        serviceState: nextServiceState,
      };
      if (status === 'projected') {
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
      }
      return next;
    });
    try {
      const res = await fetchJsonWithTimeout<{
        sermon: DirectorBootstrapPayload['sermon'];
        serviceState: DirectorBootstrapPayload['serviceState'];
      }>(
        `/api/sermon/quotes/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        },
        8000
      );
      if (!res.ok || !res.data?.serviceState) {
        if (prevQuotes) {
          setData((prev) =>
            prev ? { ...prev, sermon: { ...prev.sermon, quotes: prevQuotes } } : prev
          );
        }
        setErrorBanner(res.error || 'Could not project key point / quote.');
        return;
      }
      setData((prev) => {
        if (!prev) return prev;
        const next = { ...prev, sermon: res.data!.sermon, serviceState: res.data!.serviceState };
        broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
        return next;
      });
    } finally {
      setActionPending(actionKey, false);
    }
  }

  async function handleTranslateLiveSlide(language: string) {
    await updateSettings({ targetProjectionLanguage: language });
    if (language === 'English') return;
    setErrorBanner(null);
    const resp = await fetch('/api/ai/translate-slide', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: serviceState.liveSlide.body, targetLanguage: language }),
    });
    const json = (await resp.json()) as { translatedText?: string; error?: string };
    if (!resp.ok) {
      setErrorBanner(json.error || 'Translation failed');
      return;
    }
    if (json.translatedText) {
      await handleProjectSlide(
        {
          ...serviceState.liveSlide,
          secondaryBody: json.translatedText,
          subtitle: `${serviceState.liveSlide.subtitle || serviceState.liveSlide.title} · ${language}`,
        },
        'live'
      );
    }
  }

  async function handleCreateSong(song: SongRecord) {
    const resp = await fetch('/api/songs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(song),
    });
    const json = (await resp.json()) as {
      songs: SongRecord[];
      totalSongCount?: number;
      hymnalEditions?: DirectorBootstrapPayload['hymnalEditions'];
    };
    setData((prev) =>
      prev
        ? {
            ...prev,
            songs: json.songs,
            totalSongCount: json.totalSongCount ?? prev.totalSongCount,
            hymnalEditions: json.hymnalEditions ?? prev.hymnalEditions,
          }
        : prev
    );
  }

  async function handleCreateAnnouncement(item: Partial<AnnouncementItem>) {
    const resp = await fetch('/api/announcements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    });
    const json = (await resp.json()) as { announcements: AnnouncementItem[] };
    setData((prev) => (prev ? { ...prev, announcements: json.announcements } : prev));
  }

  async function handleAddDictionaryEntry(entry: {
    term: string;
    pronunciationHint: string;
    category: DictionaryEntry['category'];
  }) {
    const resp = await fetch('/api/dictionary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    });
    const json = (await resp.json()) as { dictionary: DictionaryEntry[] };
    setData((prev) => (prev ? { ...prev, dictionary: json.dictionary } : prev));
  }

  function openStageWindow(displayId?: string | null) {
    if (window.gloryflowDesktop?.openStageWindow) {
      void window.gloryflowDesktop
        .openStageWindow(displayId ?? serviceState.stageTypography?.preferredDisplayId ?? null, true)
        .then((res) => {
          if (res.snapshot) setDisplaySnapshot(res.snapshot);
        })
        .catch(() => {});
      return;
    }
    window.open(
      `${window.location.origin}/?output=stage`,
      'gloryflow_stage_output',
      'popup,width=1280,height=720'
    );
  }

  function closeStageWindow() {
    if (window.gloryflowDesktop?.closeStageWindow) {
      void window.gloryflowDesktop
        .closeStageWindow()
        .then((res) => {
          if (res.snapshot) setDisplaySnapshot(res.snapshot);
        })
        .catch(() => {});
    }
  }

  function handleVoiceCueRulesChanged(rules: VoiceCueRule[]) {
    setData((prev) => (prev ? { ...prev, voiceCueRules: rules } : prev));
  }

  return (
    <div className="min-h-screen bg-[#0B0D11] text-[#F4F5F7] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-white/10 bg-[#0E1117] px-6 py-3.5 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark + App Icon */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('director');
          }}
          className="inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          <img src="/icon.png" alt="" className="w-7 h-7 rounded-md shrink-0" />
          <span>GLORYFLOW AI</span>
        </a>

        {/* Zone 2: Concise single-line text nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {(
            [
              ['director', 'Director'],
              ['slides', 'Slides'],
              ['worship', 'Worship & Hymns'],
              ['scripture', 'Scripture'],
              ['cues', 'Cue Manager'],
              ['sermon', 'Sermon Studio'],
              ['settings', 'Settings'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`whitespace-nowrap shrink-0 transition-colors pb-0.5 border-b-2 ${
                activeTab === id
                  ? 'text-white border-[#D4A853]'
                  : 'text-neutral-400 border-transparent hover:text-neutral-200'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => openStageWindow()}
            className="px-4 py-2 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Monitor className="w-3.5 h-3.5" />
            {displaySnapshot?.stageOpen ? 'Stage Output Live' : 'Open Stage Output'}
          </button>
        </div>
      </header>

      {/* Workspace Mode Toolbar (below header per Top Bar Contract) */}
      <div className="border-b border-white/8 bg-[#10131B] px-6 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-neutral-400">
          <span className="font-medium text-neutral-200">{serviceState.churchName}</span>
          <span aria-hidden="true">·</span>
          <span>{serviceState.serviceTitle}</span>
          <span aria-hidden="true">·</span>
          <span className="text-[#D4A853] font-medium">{serviceState.currentStage}</span>
          {isListening && activeTab !== 'director' && (
            <div className="ml-1 inline-flex flex-nowrap items-center gap-2 rounded border border-emerald-500/35 bg-emerald-950/35 px-2.5 py-1 text-[11px] text-emerald-200 whitespace-nowrap">
              <Mic className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="font-semibold shrink-0">Auto-Listen active</span>
              <span className="w-[180px] sm:w-[220px] truncate text-emerald-100/80 italic inline-block shrink-0">
                {liveInterim?.text ? `“${liveInterim.text}”` : 'Listening…'}
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('director')}
                className="underline underline-offset-2 text-white hover:text-[#D4A853] font-medium"
              >
                Return to Director
              </button>
              <button
                type="button"
                onClick={() => setExternalMicToggleSignal((n) => n + 1)}
                className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-neutral-100 text-[10px] font-medium"
              >
                Stop
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Mobile Tab Switcher */}
          <div className="flex md:hidden items-center gap-2">
            <select
              value={activeTab}
              onChange={(e) => setActiveTab(e.target.value as NavTab)}
              className="bg-[#0B0D11] border border-white/10 rounded px-2 py-1 text-xs text-white"
            >
              <option value="director">Director</option>
              <option value="slides">Slides</option>
              <option value="worship">Worship & Hymns</option>
              <option value="scripture">Scripture</option>
              <option value="cues">Cue Manager</option>
              <option value="sermon">Sermon Studio</option>
              <option value="settings">Settings</option>
            </select>
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-[#0B0D11] rounded border border-white/10">
            {(
              [
                ['assisted', 'Assisted (Suggest)'],
                ['autonomous', 'Automatic (Live)'],
                ['manual', 'Manual'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => updateSettings({ autonomyMode: m })}
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  serviceState.autonomyMode === m
                    ? 'bg-[#D4A853] text-[#0B0D11]'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="AI Engine Mode"
            value={serviceState.engineMode}
            onChange={(e) => updateSettings({ engineMode: e.target.value })}
            className="bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1 text-[11px] text-neutral-200"
          >
            <option value="cloud_priority">Mode: Cloud Priority</option>
            <option value="maximum_accuracy">Mode: Max Accuracy</option>
            <option value="balanced">Mode: Balanced</option>
            <option value="economy">Mode: Economy</option>
            <option value="offline">Mode: Offline</option>
          </select>

          {desktopUpdateState &&
            (desktopUpdateState.status === 'available' ||
              desktopUpdateState.status === 'downloading' ||
              desktopUpdateState.status === 'verifying' ||
              desktopUpdateState.status === 'installing') && (
              <button
                type="button"
                disabled={desktopUpdateState.status !== 'available'}
                onClick={() => void window.gloryflowDesktop?.installUpdate?.()}
                title={desktopUpdateState.message}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b867] disabled:opacity-90 text-[#0B0D11] text-[11px] font-semibold transition-colors whitespace-nowrap"
              >
                <ArrowDownCircle className="w-3.5 h-3.5" />
                <span>
                  {desktopUpdateState.status === 'available'
                    ? `Update v${desktopUpdateState.latestVersion}`
                    : desktopUpdateState.status === 'downloading'
                    ? `Updating ${desktopUpdateState.progressPercent}%…`
                    : desktopUpdateState.status === 'verifying'
                    ? 'Verifying…'
                    : 'Restarting…'}
                </span>
              </button>
            )}

          {confirmNewSession ? (
            <div className="flex items-center gap-1.5 bg-red-950/50 border border-red-500/40 rounded px-2 py-1">
              <span className="text-[11px] text-red-200 whitespace-nowrap">
                Clear transcripts, suggestions &amp; summary?
              </span>
              <button
                type="button"
                disabled={isResettingSession}
                onClick={() => void handleStartNewSession()}
                className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-[11px] font-semibold whitespace-nowrap transition-colors"
              >
                {isResettingSession ? 'Resetting…' : 'Start Fresh'}
              </button>
              <button
                type="button"
                disabled={isResettingSession}
                onClick={() => setConfirmNewSession(false)}
                className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-neutral-200 text-[11px] whitespace-nowrap transition-colors"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmNewSession(true)}
              title="Start a new session: delete old transcripts, clear suggestions, and discard sermon summary & key points"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/15 hover:border-[#D4A853]/50 text-[11px] font-medium text-neutral-200 hover:text-white transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#D4A853]" />
              <span>New Session</span>
            </button>
          )}
        </div>
      </div>

      {errorBanner && (
        <div className="mx-6 mt-4 flex items-center justify-between gap-3 bg-red-950/40 border border-red-500/30 text-red-200 px-4 py-2.5 rounded-md text-xs">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-red-300 hover:text-white text-xs font-medium"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-[1600px] mx-auto px-6 py-5">
        <AgentPipelineBar
          serviceState={serviceState}
          providers={data.providers}
          selectedProviders={data.selectedProviders}
          onUpdateSettings={updateSettings}
          onOpenProviderDrawer={() => setProviderDrawerOpen(true)}
          onAgent3Completed={fetchBootstrap}
        />

        {/* Keep DirectorWorkspace mounted across tab switches so Auto-Listen, note-taking & live broadcast never drop */}
        <div className={activeTab === 'director' ? 'block' : 'hidden'}>
          <DirectorWorkspace
            serviceState={serviceState}
            providers={data.providers}
            selectedProviders={data.selectedProviders}
            preparedSlides={data.preparedSlides || []}
            themes={data.visualThemes}
            uploadedMedia={data.uploadedMedia || []}
            songs={data.songs}
            totalSongCount={data.totalSongCount || data.songs.length}
            hymnalEditions={data.hymnalEditions || []}
            bibleTranslations={data.bibleTranslations}
            bibleCatalog={data.bibleCatalog || []}
            bibleBooks={data.bibleBooks}
            sermon={data.sermon}
            announcements={data.announcements}
            schedule={data.schedule}
            transcripts={data.transcripts}
            liveInterim={liveInterim}
            stageCaption={stageCaption}
            isAnalyzing={isAnalyzing}
            dictionaryTerms={data.dictionary.map((d) => d.term)}
            externalMicToggleSignal={externalMicToggleSignal}
            onListeningStateChange={setIsListening}
            onAnalyzeTranscript={handleAnalyzeTranscript}
            onInterimTranscript={handleInterimTranscript}
            onRefineTranscript={handleRefineTranscript}
            onSendCommand={handleSendCommand}
            onUpdateSettings={updateSettings}
            onProjectSlide={handleProjectSlide}
            onProjectManualPassage={handleProjectManualPassage}
            onReturnManualRef={handleReturnManualRef}
            pendingActions={pendingActions}
            onStepScripture={handleStepScripture}
            onFreezeDisplay={handleFreezeDisplay}
            onUnfreezeDisplay={handleUnfreezeDisplay}
            onMediaUpdated={handleMediaUpdated}
            onSetUniversalTheme={handleSetUniversalTheme}
            onSwitchToOffline={handleSwitchToOffline}
            onOpenSlidesStudio={(slideId?: string) => {
              if (slideId) setSelectedSlidesStudioId(slideId);
              setActiveTab('slides');
            }}
            onDismissSuggestion={handleDismissSuggestion}
            onActivateScheduleItem={handleActivateScheduleItem}
            onAddScheduleItem={handleAddScheduleItem}
            onAnnouncementStatus={handleAnnouncementStatus}
            onQuoteStatus={handleQuoteStatus}
            onTranslateLiveSlide={handleTranslateLiveSlide}
            onSwitchTranslation={handleSwitchTranslation}
            onAudioSignal={handleAudioSignal}
            onBroadcastKeyPointNow={handleBroadcastKeyPointNow}
            onBroadcastNextAnnouncement={handleBroadcastNextAnnouncement}
            onCreateSong={handleCreateSong}
          />
        </div>

        {activeTab === 'slides' && (
          <SlidesStudioView
            slides={data.preparedSlides || []}
            initialSlideId={selectedSlidesStudioId}
            themes={data.visualThemes}
            churchName={serviceState.churchName}
            churchLogoUrl={serviceState.churchLogoUrl}
            liveLogoOverlay={serviceState.liveLogoOverlay}
            uploadedMedia={data.uploadedMedia || []}
            onSlidesChange={handleSlidesChange}
            onMediaUpdated={handleMediaUpdated}
            onUpdateLiveLogoOverlay={(patch) => updateSettings({ liveLogoOverlay: patch })}
            onSelectGlobalLogo={(url) =>
              updateSettings({
                churchLogoUrl: url,
                ...(url ? { liveLogoOverlay: { enabled: true } } : {}),
              })
            }
            onProjectSlide={handleProjectAndReturn}
          />
        )}

        {activeTab === 'worship' && (
          <WorshipHymnalView
            songs={data.songs}
            totalSongCount={data.totalSongCount || data.songs.length}
            hymnalEditions={data.hymnalEditions || []}
            uploadedHymnals={data.uploadedHymnals || []}
            activeSongId={serviceState.lyricSync.songId}
            activeSectionId={serviceState.lyricSync.sectionId}
            onProjectSlide={handleProjectAndReturn}
            onCreateSong={handleCreateSong}
            onHymnLibraryChanged={(payload) => {
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      songs: payload.songs || prev.songs,
                      totalSongCount:
                        typeof payload.totalSongCount === 'number'
                          ? payload.totalSongCount
                          : prev.totalSongCount,
                      hymnalEditions: payload.hymnalEditions || prev.hymnalEditions,
                      uploadedHymnals: payload.uploadedHymnals || prev.uploadedHymnals,
                    }
                  : prev
              );
            }}
          />
        )}

        {activeTab === 'scripture' && (
          <ScriptureView
            translations={data.bibleTranslations}
            bibleCatalog={data.bibleCatalog || []}
            books={data.bibleBooks}
            primaryTranslation={serviceState.primaryTranslation || 'KJV'}
            dualTranslationEnabled={serviceState.dualTranslationEnabled}
            onToggleDualTranslation={() =>
              updateSettings({ dualTranslationEnabled: !serviceState.dualTranslationEnabled })
            }
            onProjectSlide={handleProjectAndReturn}
            onRefreshState={fetchBootstrap}
            onBibleLibraryChanged={(payload) => {
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      bibleTranslations: payload.bibleTranslations || prev.bibleTranslations,
                      bibleCatalog: payload.bibleCatalog || prev.bibleCatalog,
                      bibleBooks: payload.bibleBooks || prev.bibleBooks,
                    }
                  : prev
              );
            }}
            onSetActivePrimaryTranslation={(code) => handleSwitchTranslation(code, 'live')}
          />
        )}

        {activeTab === 'cues' && (
          <CueManagerView
            customCueLibrary={
              data.customCueLibrary || { packs: [], entries: [], updatedAt: null }
            }
            installedTranslations={data.bibleTranslations}
            onLibraryChanged={(nextLib: CustomCueLibraryState, nextServiceState?: ServiceState) => {
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      customCueLibrary: nextLib,
                      serviceState: nextServiceState || prev.serviceState,
                    }
                  : prev
              );
            }}
            onRefreshState={fetchBootstrap}
          />
        )}

        {activeTab === 'sermon' && (
          <SermonStudioView
            sermon={data.sermon}
            announcements={data.announcements}
            churchName={serviceState.churchName}
            engineMode={serviceState.engineMode}
            providers={data.providers}
            selectedModelId={data.selectedProviders.sermon_intelligence}
            onSelectModel={(id) =>
              void updateSettings({ selectedProviders: { sermon_intelligence: id } })
            }
            onSwitchToOffline={handleSwitchToOffline}
            onQuoteStatus={handleQuoteStatus}
            onAnnouncementStatus={handleAnnouncementStatus}
            onCreateAnnouncement={handleCreateAnnouncement}
            onProjectSlide={handleProjectSlide}
            onUpdateSermonMeta={(sermonTitle, sermonSpeaker) =>
              updateSettings({ sermonTitle, sermonSpeaker })
            }
            onRefreshState={fetchBootstrap}
            autoGenerateVisualsEnabled={Boolean(serviceState.autoGenerateVisualsEnabled)}
            onToggleAutoGenerateVisuals={(enabled) =>
              void updateSettings({ autoGenerateVisualsEnabled: enabled })
            }
            onVisualApplied={handleMediaUpdated}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            serviceState={serviceState}
            providers={data.providers}
            selectedProviders={data.selectedProviders}
            themes={data.visualThemes}
            dictionary={data.dictionary}
            voiceCueRules={data.voiceCueRules || []}
            displaySnapshot={displaySnapshot}
            onUpdateSettings={updateSettings}
            onProjectSlide={handleProjectSlide}
            onAddDictionaryEntry={handleAddDictionaryEntry}
            onVoiceCueRulesChanged={handleVoiceCueRulesChanged}
            onOpenStageWindow={openStageWindow}
            onCloseStageWindow={closeStageWindow}
            onRefreshDisplays={refreshDisplays}
            onReloadEnv={handleReloadEnv}
            onMediaUpdated={handleMediaUpdated}
            onSetUniversalTheme={handleSetUniversalTheme}
            onSwitchToOffline={handleSwitchToOffline}
          />
        )}
      </main>

      <ApiProviderSettingsDrawer
        open={providerDrawerOpen}
        onClose={() => setProviderDrawerOpen(false)}
        serviceState={serviceState}
        onUpdateSettings={updateSettings}
        onProvidersChanged={() => void fetchBootstrap()}
      />
    </div>
  );
}
