import { useCallback, useEffect, useRef, useState } from 'react';
import { Monitor, AlertCircle, Mic } from 'lucide-react';
import { resolveSlideTheme } from '../shared/slideUtils.ts';
import type {
  AnnouncementItem,
  AudioChannelRole,
  DesktopDisplaySnapshot,
  DictionaryEntry,
  DirectorBootstrapPayload,
  PreparedSlide,
  ProjectionSlide,
  ServiceState,
  SongRecord,
  StageTypographySettings,
  UploadedMediaItem,
  VisualTheme,
  VoiceCueRule,
} from '../shared/types.ts';
import './desktopBridge.ts';
import { DirectorWorkspace } from './components/DirectorWorkspace.tsx';
import { ScriptureView } from './components/ScriptureView.tsx';
import { SermonStudioView } from './components/SermonStudioView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { SlidesStudioView } from './components/SlidesStudioView.tsx';
import { StageCanvas } from './components/StageCanvas.tsx';
import { WorshipHymnalView } from './components/WorshipHymnalView.tsx';

type NavTab = 'director' | 'slides' | 'worship' | 'scripture' | 'sermon' | 'settings';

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

  const channelRef = useRef<BroadcastChannel | null>(null);
  const interimInFlightRef = useRef<boolean>(false);
  const refinementMapRef = useRef<Map<string, string>>(new Map());
  const captionClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCaptionBroadcastMsRef = useRef<number>(0);
  const showCaptionRef = useRef<boolean>(false);
  showCaptionRef.current = Boolean(data?.serviceState.showLiveTranscriptionOnStage);

  const broadcastStage = useCallback(
    (payload: {
      serviceState: DirectorBootstrapPayload['serviceState'];
      themes: VisualTheme[];
    }) => {
      try {
        channelRef.current?.postMessage(payload);
      } catch {
        // Ignore broadcast errors in restricted contexts
      }
    },
    []
  );

  const broadcastCaption = useCallback((caption: StageLiveCaption | null, immediate = false) => {
    const now = Date.now();
    if (!immediate && caption?.isInterim && now - lastCaptionBroadcastMsRef.current < 120) {
      return;
    }
    lastCaptionBroadcastMsRef.current = now;
    try {
      channelRef.current?.postMessage({ kind: 'caption', liveCaption: caption });
    } catch {
      // Ignore broadcast errors in restricted contexts
    }
  }, []);

  const pushStageCaption = useCallback(
    (text: string | null, isInterim: boolean) => {
      if (captionClearTimerRef.current) {
        clearTimeout(captionClearTimerRef.current);
        captionClearTimerRef.current = null;
      }
      const clean = (text || '').replace(/\s+/g, ' ').trim();
      if (!clean) {
        setStageCaption(null);
        broadcastCaption(null, true);
        return;
      }
      const next: StageLiveCaption = { text: clean, isInterim, updatedAt: Date.now() };
      setStageCaption(next);
      if (showCaptionRef.current) {
        broadcastCaption(next, !isInterim);
      }
      captionClearTimerRef.current = setTimeout(() => {
        setStageCaption(null);
        broadcastCaption(null, true);
      }, 10_000);
    },
    [broadcastCaption]
  );

  useEffect(() => {
    return () => {
      if (captionClearTimerRef.current) clearTimeout(captionClearTimerRef.current);
    };
  }, []);

  const fetchBootstrap = useCallback(async () => {
    try {
      const resp = await fetch('/api/state');
      if (!resp.ok) throw new Error('Failed to load GloryFlow AI state');
      const json = (await resp.json()) as DirectorBootstrapPayload;
      setData(json);
      broadcastStage({ serviceState: json.serviceState, themes: json.visualThemes });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to reach backend server');
    }
  }, [broadcastStage]);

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
        }
      };
    }
    fetchBootstrap();
    return () => bc.close();
  }, [fetchBootstrap, isStageOutputWindow]);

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
        };
        if (cancelled || !json.serviceState || !json.visualThemes) return;
        setData((prev) => {
          if (!prev) return prev;
          const sameVersion = typeof json.version === 'number' && json.version === lastVersion;
          const sameSlide = prev.serviceState.liveSlide.id === json.serviceState!.liveSlide.id;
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
          const sameQuotes =
            !json.sermon ||
            (prev.sermon.quotes.length === json.sermon.quotes.length &&
              prev.sermon.quotes[0]?.id === json.sermon.quotes[0]?.id);
          if (
            sameVersion &&
            sameSlide &&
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
            sameCount &&
            sameAnn &&
            sameQuotes
          ) {
            return prev;
          }
          if (typeof json.version === 'number') lastVersion = json.version;
          const next = {
            ...prev,
            visualThemes: json.visualThemes!,
            serviceState: json.serviceState!,
            sermon: json.sermon || prev.sermon,
            announcements: json.announcements || prev.announcements,
          };
          broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
          return next;
        });
      } catch {
        // ignore transient poll failures
      }
    };
    const timer = setInterval(() => void poll(), 6_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [shouldPollLiveTick, broadcastStage]);

  // Dedicated Fullscreen Stage Display Window (/?output=stage)
  if (isStageOutputWindow) {
    if (!data) {
      return <div className="w-screen h-screen bg-black" />;
    }
    const liveTheme = resolveSlideTheme(
      data.serviceState.liveSlide,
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
          slide={data.serviceState.liveSlide}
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
          isStageOutput
          className="w-full h-full"
        />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#0B0D11] text-neutral-300 flex items-center justify-center text-sm">
        Loading GLORYFLOW AI Studio…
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

  async function handleInterimTranscript(
    text: string,
    channel: AudioChannelRole,
    runCueCheck = true
  ) {
    const clean = text.trim();
    if (!clean) {
      setLiveInterim(null);
      return;
    }
    setLiveInterim({ text: clean, channel });
    pushStageCaption(clean, true);
    if (!runCueCheck || interimInFlightRef.current) return;

    interimInFlightRef.current = true;
    try {
      const resp = await fetch('/api/analyze/interim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean, channel }),
      });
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
    } catch {
      // ignore transient interim check failures
    } finally {
      interimInFlightRef.current = false;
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
    refinementId: string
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
        body: JSON.stringify({ text: clean }),
      }).catch(() => {});
    }

    // Re-check fast cue matching silently without overwriting liveInterim caption
    void fetch('/api/analyze/interim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: clean, channel }),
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
    refinementId?: string
  ) {
    setLiveInterim(null);
    if (text.trim()) {
      pushStageCaption(text.trim(), false);
    }
    setIsAnalyzing(true);
    setErrorBanner(null);
    try {
      // 1. Instant local/deterministic match (<50ms): queues or projects verses, hymns, lyrics, and commands immediately
      const instantResp = await fetch('/api/analyze/instant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, channel }),
      });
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

      setData((prev) => {
        if (!prev) return prev;
        const nextState = instantJson.serviceState || prev.serviceState;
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

      // 2. Non-blocking background Deep Intelligence (Gemini when online, Ollama / Offline Summarizer when offline)
      void fetch('/api/analyze/deep', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          channel,
          entryId: instantJson.entry?.id,
          alreadyMatchedScripture: instantJson.instantMatched,
        }),
      })
        .then(async (deepResp) => {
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
            const nextState = deepJson.serviceState || prev.serviceState;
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
          // Keep instant projection intact even if background reasoning fails
        });
    } catch (err) {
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
    const resp = await fetch('/api/projection/live', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slide, target }),
    });
    const json = (await resp.json()) as {
      serviceState: DirectorBootstrapPayload['serviceState'];
    };
    setData((prev) => {
      if (!prev) return prev;
      const next = { ...prev, serviceState: json.serviceState };
      broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
      return next;
    });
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

  async function handleStepScripture(delta: 1 | -1) {
    setErrorBanner(null);
    const resp = await fetch('/api/scripture/step', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta }),
    });
    const json = (await resp.json()) as {
      serviceState?: ServiceState;
      atBoundary?: boolean;
      error?: string;
    };
    if (!resp.ok) {
      if (json.error && !json.atBoundary) setErrorBanner(json.error);
      else if (json.atBoundary && json.error) setErrorBanner(json.error);
      return;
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
    const resp = await fetch('/api/projection/dismiss-suggestion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const json = (await resp.json()) as { queuedSuggestions: ProjectionSlide[] };
    setData((prev) =>
      prev
        ? {
            ...prev,
            serviceState: { ...prev.serviceState, queuedSuggestions: json.queuedSuggestions },
          }
        : prev
    );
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
    const resp = await fetch(`/api/announcements/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const json = (await resp.json()) as {
      announcements: AnnouncementItem[];
      serviceState: DirectorBootstrapPayload['serviceState'];
    };
    setData((prev) => {
      if (!prev) return prev;
      const next = {
        ...prev,
        announcements: json.announcements,
        serviceState: json.serviceState,
      };
      broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
      return next;
    });
  }

  async function handleQuoteStatus(id: string, status: 'approved' | 'projected' | 'dismissed') {
    const resp = await fetch(`/api/sermon/quotes/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const json = (await resp.json()) as {
      sermon: DirectorBootstrapPayload['sermon'];
      serviceState: DirectorBootstrapPayload['serviceState'];
    };
    setData((prev) => {
      if (!prev) return prev;
      const next = { ...prev, sermon: json.sermon, serviceState: json.serviceState };
      broadcastStage({ serviceState: next.serviceState, themes: next.visualThemes });
      return next;
    });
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
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('director');
          }}
          className="font-display text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          GLORYFLOW AI
        </a>

        {/* Zone 2: Concise single-line text nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {(
            [
              ['director', 'Director'],
              ['slides', 'Slides'],
              ['worship', 'Worship & Hymns'],
              ['scripture', 'Scripture'],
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
            <div className="ml-1 inline-flex flex-wrap items-center gap-2 rounded border border-emerald-500/35 bg-emerald-950/35 px-2.5 py-1 text-[11px] text-emerald-200">
              <Mic className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="font-semibold">Auto-Listen active</span>
              {liveInterim?.text && (
                <span className="max-w-[240px] truncate text-emerald-100/80 italic">
                  “{liveInterim.text}”
                </span>
              )}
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
        {/* Keep DirectorWorkspace mounted across tab switches so Auto-Listen, note-taking & live broadcast never drop */}
        <div className={activeTab === 'director' ? 'block' : 'hidden'}>
          <DirectorWorkspace
            serviceState={serviceState}
            providers={data.providers}
            selectedProviders={data.selectedProviders}
            preparedSlides={data.preparedSlides || []}
            themes={data.visualThemes}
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
            onStepScripture={handleStepScripture}
            onMediaUpdated={handleMediaUpdated}
            onSetUniversalTheme={handleSetUniversalTheme}
            onSwitchToOffline={handleSwitchToOffline}
            onOpenSlidesStudio={() => setActiveTab('slides')}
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
          />
        </div>

        {activeTab === 'slides' && (
          <SlidesStudioView
            slides={data.preparedSlides || []}
            themes={data.visualThemes}
            churchName={serviceState.churchName}
            churchLogoUrl={serviceState.churchLogoUrl}
            uploadedMedia={data.uploadedMedia || []}
            onSlidesChange={handleSlidesChange}
            onMediaUpdated={handleMediaUpdated}
            onProjectSlide={handleProjectAndReturn}
          />
        )}

        {activeTab === 'worship' && (
          <WorshipHymnalView
            songs={data.songs}
            totalSongCount={data.totalSongCount || data.songs.length}
            hymnalEditions={data.hymnalEditions || []}
            activeSongId={serviceState.lyricSync.songId}
            activeSectionId={serviceState.lyricSync.sectionId}
            onProjectSlide={handleProjectAndReturn}
            onCreateSong={handleCreateSong}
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
    </div>
  );
}
