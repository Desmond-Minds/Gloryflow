import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import {
  buildChronologicalHymnCues,
  buildChronologicalHymnSlide,
  createDefaultPreparedSlide,
  DEFAULT_LIVE_LOGO_OVERLAY,
  findHymnCueIndexForSlide,
  isSafeMediaUrl,
  isSafeVideoUrl,
  preparedSlideToProjectionSlide,
  sanitizeHexColor,
  sanitizeLiveLogoOverlay,
} from '../shared/slideUtils.ts';
import type {
  AIEngineMode,
  AnnouncementAutomationPolicy,
  AnnouncementItem,
  AudioChannelRole,
  AutonomyMode,
  CloudProviderId,
  CustomCueNativeActionType,
  IntelligenceCategory,
  ListeningMode,
  LiveLogoOverlayConfig,
  PreparedSlide,
  ProjectionSlide,
  ResolvedCustomCueAction,
  ScheduleItem,
  SermonModeOverride,
  ServiceStage,
  ServiceState,
  SlideTemplateType,
  SongRecord,
  StageTypographySettings,
  SttProviderId,
  TranscriptAnalystMode,
  TranscriptEntry,
  UnfreezeBehavior,
  VisualAspectRatio,
  VisualStylePreset,
  VisualTheme,
  VoiceCueAction,
  VoiceCueCategory,
  VoiceCueRule,
} from '../shared/types.ts';
import { parseFlexibleBibleReference } from '../shared/bibleReferenceParser.ts';
import { agentEventBus } from './agentEventBus.ts';
import { hotStandbyOrchestrator, runFailoverTestSuite } from './hotStandbyOrchestrator.ts';
import {
  autoDetectAndValidateKey,
  universalAiVault,
} from './universalAiRegistry.ts';
import { invokeUniversalText } from './universalAiAdapters.ts';
import {
  getOfflineWhisperStatus,
  transcribeOfflineWhisperPcm16,
  triggerOfflineWhisperPreload,
} from './offlineWhisperEngine.ts';
import type {
  AiFunctionSlot,
  FailoverFailureReason,
  FunctionAssignmentRule,
  HotStandbyConfig,
  PricingTierKind,
  UniversalProviderKind,
} from '../shared/types.ts';
import {
  ai,
  applyVaultKeysToRuntimeEnv,
  createProviderRegistry,
  extractGeminiErrorMessage,
  getEnvStatusSummary,
  isAssemblyAIConfigured,
  isAzureConfigured,
  isDeepgramConfigured,
  isGeminiConfigured,
  isHuggingFaceConfigured,
  isOpenAIConfigured,
  reloadAiEnv,
  resolveModelForTask,
} from './aiClient.ts';
import {
  distillBestKeyPointFromWindow,
  generateImageWithFailover,
  generateUniversalThemeFromMessage,
  getProviderHealthSnapshot,
  isOfflineAllowed,
  isOfflineModelId,
  markProviderFailure,
  markProviderSuccess,
  orderCandidatesWithHealth,
  summarizeSermonWithFailover,
  svgToSafeDataUrl,
  transcribeAudioWithFailover,
  withTimeout,
} from './aiProviders.ts';
import { matchBiblicalStoryCue } from './biblicalStoryMatcher.ts';
import {
  buildVisualPromptForStyle,
  deleteGeneratedVisual,
  getGeneratedVisualById,
  listGeneratedVisuals,
  markGeneratedVisualUsage,
  renameGeneratedVisual,
  resolveGeneratedVisualFile,
  saveGeneratedVisualAsset,
} from './generatedVisualsStore.ts';
import { sttProviderManager } from './sttProviderManager.ts';
import {
  deleteMediaFile,
  isValidMediaCategory,
  MAX_VIDEO_UPLOAD_BYTES,
  resolveMediaFilePath,
  sanitizeGeneratedSvg,
  saveValidatedMediaBuffer,
} from './mediaStore.ts';
import {
  buildOfflineExtractiveSummary,
  detectListeningModeFromText,
  detectLiveSermonKeyPoint,
  extractAnnouncementFromText,
  extractChurchNameFromTranscript,
  extractSpeakerNameFromTranscript,
  isGrammaticallyCompleteSentence,
  isNearDuplicateText,
  polishGrammaticalSentence,
  tryHuggingFaceSummary,
} from './openSourceAi.ts';
import {
  buildChurchWelcomeSlide,
  buildScriptureSlide,
  buildScriptureSlideAsync,
  buildSongSectionSlide,
  computeSermonModeActive,
  getKeyPointIntervalMs,
  isKeyPointIntervalElapsed,
  ServiceContextEngine,
  themeIdForStage,
} from './contextEngine.ts';
import { bibleStore } from './data/bibleStore.ts';
import { songStore } from './data/hymnAndSongStore.ts';
import {
  DEFAULT_STAGE_TYPOGRAPHY,
  getAllVisualThemes,
  themeExists,
} from './data/persistence.ts';
import {
  cloneDefaultVoiceCueRules,
  matchVoiceCueRule,
  parseSpokenTranslationSwitch,
  parseSpokenVerseJump,
  VALID_VOICE_CUE_ACTIONS,
} from './voiceCueEngine.ts';
import {
  runAsyncContextualCorrection,
  runDeterministicContextualCorrection,
} from './contextualCorrector.ts';
import {
  ALL_OFFLINE_AI_FUNCTIONS,
  ALLOWED_OFFLINE_MODEL_EXTS,
  BLOCKED_OFFLINE_MODEL_EXTS,
  getResourceHealthSnapshot,
  getWritableModelDir,
  offlineModelRegistry,
  sanitizeModelSlotId,
  USER_MODELS_ROOT,
} from './offlineModelRegistry.ts';
import { transcriptManager } from './transcriptManager.ts';
import { cueManagerStore, interpretCueActionLocally } from './cueManagerStore.ts';
import { transcriptArchiveStore } from './transcriptArchiveStore.ts';
import {
  analyzeSavedTranscriptSession,
  hasPotentialChurchAnnouncementSignal,
} from './sermonAnalystAi.ts';

interface StructuredTranscriptAnalysis {
  detectedStage?: ServiceStage;
  stageConfidence?: number;
  ambiguityNote?: string;
  scriptureReference?: {
    book: string;
    chapter: number;
    verse: number;
    translation?: string;
    isImplicitQuote?: boolean;
    matchCategory?: 'reference' | 'verbatim_quote' | 'paraphrase' | 'biblical_story';
    confidence?: number;
    reason?: string;
  } | null;
  suggestedScriptures?: Array<{
    book: string;
    chapter: number;
    verse: number;
    translation?: string;
    confidence?: number;
    matchCategory?: 'reference' | 'verbatim_quote' | 'paraphrase' | 'biblical_story';
    reason?: string;
  }>;
  relativeScriptureNav?: 'next_verse' | 'prev_verse' | 'switch_translation' | 'show_both' | null;
  requestedTranslation?: string | null;
  songOrHymnCue?: {
    titleOrNumber?: string;
    hymnalEdition?: string;
    requestedStanzaNumbers?: number[];
    repeatRefrain?: boolean;
  } | null;
  sermonPoint?: {
    outlineTitle?: string;
    subpoint?: string;
    takeaway?: string;
    actionPoint?: string;
    pastorPrayerPoint?: string;
    aiSuggestedPrayer?: string;
    verbatimQuote?: string;
    quoteType?: 'verbatim' | 'key_point' | 'punchline' | 'ai_summary';
    quoteConfidence?: number;
    sermonThemeUpdate?: string;
  } | null;
  detectedSpeakerName?: string | null;
  detectedChurchName?: string | null;
  announcements?: Array<{
    title: string;
    dateText: string;
    timeText: string;
    venue: string;
    organizer: string;
    targetGroup: string;
    registrationDeadline?: string;
    summary: string;
  }>;
  directorCommand?: {
    action: 'none' | 'show_scripture' | 'show_song' | 'blackout' | 'clear_text' | 'unblank' | 'next_slide' | 'prev_slide' | 'switch_theme';
    targetArg?: string;
  } | null;
  matchedCustomCue?: {
    cue: string;
    rawAction?: string;
    nativeActionType?: string;
    translationCode?: string;
    book?: string;
    chapter?: number;
    verse?: number;
    listeningMode?: ListeningMode;
    serviceStage?: ServiceStage;
    autonomyMode?: AutonomyMode;
    hymnQuery?: string;
    bannerTitle?: string;
    bannerBody?: string;
  } | null;
  liveSummaryUpdate?: string | null;
}

function hasExplicitHymnalKeyword(text: string): boolean {
  if (!text) return false;
  const normalized = songStore.normalizeHymnUtterance(text);
  if (!normalized) return false;
  if (
    /\b(?:congregational\s+hymns?|opening\s+hymns?|closing\s+hymns?|processional\s+hymns?|recessional\s+hymns?|offertory\s+hymns?|communion\s+hymns?|church\s+hymns?|hymn\s+(?:number|no\.?|page|\d)|open\s+(?:to\s+)?(?:your\s+)?hymn|turn\s+to\s+hymn|sing\s+(?:a\s+|the\s+|our\s+)?hymn|hymns?|hymnals?|hymn[\s-]*books?|sacred\s+songs?(?:\s*(?:&|and)\s*solos?)?|s\.?\s*s\.?\s*&\s*s|ss&s|sankey|worship\s+(?:and|&)\s+service(?:\s+hymnal)?|wsh|north\s+american(?:\s+hymnal)?|nah|ancient\s+and\s+modern|christ\s+in\s+song|chants?\s+joyeux|himnos|redemption\s+hymn(?:al|book)?|redeemed\s+hymn|baptist\s+hymn(?:al|\s*book)?|methodist\s+hymn(?:al|\s*book)?|catholic\s+hymn(?:al|\s*book)?|deeper\s+life\s+hymn(?:al|\s*book)?|cac\s+hymn(?:al|\s*book)?|ecwa\s+hymn(?:al|\s*book)?|advent\s+hymn(?:al|\s*book)?|anglican\s+hymn(?:al|\s*book)?|gospel\s+hymns?|favorite\s+hymns?|hausa\s+hymn(?:al)?|living\s+god\s+hymn(?:al)?|world\s+classic\s+hymn(?:al)?|mhb|rch)\b/i.test(
      normalized
    )
  ) {
    return true;
  }
  return Boolean(songStore.detectHymnalEdition(normalized));
}

function hasSpokenSongLeadIn(text: string): boolean {
  if (!text) return false;
  return /\b(?:let'?s\s+sing|let\s+us\s+sing|shall\s+we\s+sing|we\s+(?:will|are\s+going\s+to)\s+sing|we'?re\s+going\s+to\s+sing|sing\s+(?:the\s+song|a\s+song|this\s+song|with\s+me|together|along)|our\s+(?:next\s+|special\s+)?song\s+is|take\s+the\s+song|sing\s+this\s+together|lead\s+us\s+in\s+singing)\b/i.test(
    text
  );
}

function isOperatorPinnedMode(s: ServiceState): boolean {
  return (
    Boolean(s.activeListeningMode) &&
    s.activeListeningMode !== 'auto' &&
    s.autoModeReason === 'Selected by operator'
  );
}

/**
 * Strictly blocks ALL automatic hymn & song detection / projection when the active mode
 * is Announcements (manual or auto), Prayer, or Sermon — so spoken phrases, times, dates,
 * or background music NEVER trigger hymns when it isn't hymn/worship time.
 */
function isHymnOrSongAutoBlocked(s: ServiceState): boolean {
  const mode = s.activeListeningMode || 'auto';
  if (mode === 'announcements' || mode === 'prayer' || mode === 'sermon') {
    return true;
  }
  if (mode === 'auto' && s.currentStage === 'Announcements') {
    return true;
  }
  return false;
}

interface ModeDetectionPolicy {
  sermonModeActive: boolean;
  isHymnOrSongMode: boolean;
  isScreenProtected: boolean;
  allowParaphraseAndStory: boolean;
  allowRadar: boolean;
  verbatimInterruptMinScore: number;
}

/**
 * Mode-Gated Auto-Detection & Screen Lock Policy:
 * - Sermon Mode (Scripture Reading & Main Sermon): full Bible auto-detection
 *   (explicit references, verbatim quotes, >=80% paraphrases, biblical stories, radar, and reading continuations).
 * - Outside Sermon Mode (Prayer, Worship/Song, Hymnals, Choir, Announcements, Welcome, Offering, Prepared Slides, etc.):
 *   STRICTLY EXPLICIT SCRIPTURE REFERENCES ONLY! Verbatim Bible quotations, paraphrases, stories, radar,
 *   and reading continuations are NEVER auto-displayed or pushed to Live/Preview outside Sermon Mode.
 */
function getModeDetectionPolicy(s: ServiceState): ModeDetectionPolicy {
  const sermonModeActive = computeSermonModeActive(s);
  const mode = s.activeListeningMode || 'auto';
  const liveType = s.liveSlide?.type;
  const isHymnOrSongMode =
    mode === 'hymn' ||
    mode === 'song' ||
    liveType === 'hymn' ||
    liveType === 'lyric' ||
    Boolean(s.singingDetected);
  const isPreparedOrOtherSlide =
    liveType === 'prepared' || liveType === 'announcement';
  const isOtherLockedMode = mode === 'prayer' || mode === 'announcements';
  const isExplicitSermon = s.sermonModeManual === 'on' || mode === 'sermon';

  const allowParaphraseAndStory =
    sermonModeActive &&
    !isHymnOrSongMode &&
    !isOtherLockedMode &&
    (isExplicitSermon || !isPreparedOrOtherSlide);
  const isScreenProtected = isHymnOrSongMode || isPreparedOrOtherSlide || isOtherLockedMode;

  return {
    sermonModeActive,
    isHymnOrSongMode,
    isScreenProtected,
    allowParaphraseAndStory,
    allowRadar: allowParaphraseAndStory,
    verbatimInterruptMinScore: isScreenProtected ? 0.86 : 0.8,
  };
}

function detectServicePresetTransitionCue(text: string): {
  presetKey: import('../shared/types.ts').PreparedSlidePresetKey;
  mode: ListeningMode;
  stage: ServiceStage;
  label: string;
  confidence: number;
} | null {
  const clean = (text || '').trim();
  if (clean.length < 6) return null;

  // High-confidence intentional service transition cues only (noise-guarded so casual remarks never trigger)
  if (
    /\b(?:time\s+for\s+(?:the\s+|our\s+)?choir(?:\s+(?:selection|ministration|special))?|choir\s+(?:selection|ministration|special\s+number)|welcome\s+(?:the\s+)?(?:sanctuary\s+)?choir|invite\s+(?:the\s+)?(?:sanctuary\s+)?choir(?:\s+to\s+minister|\s+forward)?|sanctuary\s+choir\s+please\s+(?:come|minister))\b/i.test(
      clean
    )
  ) {
    return {
      presetKey: 'choir_selection',
      mode: 'song',
      stage: 'Choir ministration',
      label: 'Choir Selection',
      confidence: 0.94,
    };
  }

  if (
    /\b(?:time\s+for\s+(?:our\s+)?(?:high\s+)?praise\s+and\s+worship|praise\s+and\s+worship\s+(?:session|team)|welcome\s+(?:the\s+)?(?:praise\s+and\s+worship|worship)\s+team|enter\s+into\s+(?:a\s+time\s+of\s+)?praise\s+and\s+worship|lead\s+us\s+in\s+praise\s+and\s+worship)\b/i.test(
      clean
    )
  ) {
    return {
      presetKey: 'praise_worship',
      mode: 'song',
      stage: 'High-energy praise',
      label: 'Praise and Worship',
      confidence: 0.93,
    };
  }

  if (
    /\b(?:time\s+for\s+(?:our\s+|the\s+)?(?:announcements?|church\s+notices?|weekly\s+notices?|notices?|intimations?|family\s+news)|church\s+(?:announcements?|notices?)|weekly\s+notices?|parish\s+notices?|special\s+notices?|family\s+(?:announcements?|news)|here\s+are\s+(?:today'?s|our|the)\s+(?:announcements?|notices?|church\s+notices?)|take\s+the\s+following\s+(?:announcements?|notices?)|listen\s+to\s+the\s+(?:following\s+)?(?:announcements?|notices?|church\s+notices?)|marriage\s+banns?|wedding\s+banns?)\b/i.test(
      clean
    )
  ) {
    return {
      presetKey: 'announcements',
      mode: 'announcements',
      stage: 'Announcements',
      label: 'Announcements & Notices',
      confidence: 0.94,
    };
  }

  if (
    /\b(?:time\s+for\s+(?:our\s+|a\s+)?prayer\s+session|prayer\s+session|enter\s+into\s+(?:a\s+time\s+of\s+|our\s+)?(?:corporate\s+|intercessory\s+)?prayer|time\s+(?:of|for)\s+(?:opening|intercessory|corporate)\s+prayer|shall\s+we\s+(?:all\s+)?rise\s+(?:up\s+)?(?:for|to)\s+pray(?:er)?|let\s+us\s+go\s+into\s+prayer)\b/i.test(
      clean
    )
  ) {
    return {
      presetKey: 'prayer_session',
      mode: 'prayer',
      stage: 'Intercessory prayer',
      label: 'Prayer Session',
      confidence: 0.93,
    };
  }

  return null;
}

const PARAPHRASE_AUTO_THRESHOLD = 0.8;

function shouldAutoProjectBibleQuote(
  matches: Array<{ score: number; matchedKeywords: number; matchType: string; textualSimilarity?: number }>,
  opts: { sermonModeActive: boolean; threshold?: number }
): boolean {
  // STRICT MODE GATE: Verbatim Bible quotes and paraphrases NEVER auto-display outside Sermon Mode
  // (e.g. during Prayer, Worship, Hymns, Announcements). Outside Sermon Mode, ONLY explicit references display.
  if (!opts.sermonModeActive) return false;
  const top = matches[0];
  if (!top) return false;
  const sim = typeof top.textualSimilarity === 'number' ? top.textualSimilarity : top.score;
  // Section 5.2 — 80% Automatic Broadcast Routing Rule (Sermon Mode only):
  // Any verified match >= 80% (or operator threshold >= 80%) qualifies for auto-broadcast;
  // anything < 80% stays strictly in the Suggestions Panel sorted by score!
  const threshold = Math.max(0.8, opts.threshold ?? PARAPHRASE_AUTO_THRESHOLD);
  if (top.matchType === 'verbatim_quote') {
    if (sim >= threshold && top.matchedKeywords >= 3) return true;
    if (top.score >= 0.85 && top.matchedKeywords >= 2) return true;
    return false;
  }
  if (sim < threshold || top.score < threshold) return false;
  if (top.matchedKeywords >= 3) {
    const second = matches[1];
    if (!second || top.score - second.score >= 0.03 || sim >= 0.84) return true;
  }
  return false;
}

export function createDirectorRouter(engine: ServiceContextEngine) {
  const router = express.Router();
  let lastHeuristicKeyPointAt = 0;
  let lastVoiceNav: { key: string; atMs: number } = { key: '', atMs: 0 };
  let autoThemeInFlight = false;
  let lastAutoThemeAttemptMs = 0;
  let lastAutoThemeTranscriptCount = 0;
  let keyPointBroadcastInFlight = false;
  let liveTickVersion = 1;
  let lastLiveScriptureAtMs = 0;
  let lastSingingDetectedAtMs = 0;
  let nonSingingProseStreak = 0;
  let lastRollingKeyPointAtMs = 0;
  let lastRollingKeyPointTranscriptCount = 0;
  let rollingKeyPointInFlight = false;
  let transcriptAnalystInFlight = false;
  let lastTranscriptAnalystAtMs = 0;
  let lastSpokenHymnalContext: { edition: string | null; atMs: number } = {
    edition: null,
    atMs: 0,
  };
  let lastAutoServicePresetAtMs = 0;
  let lastAutoServicePresetKey = '';
  let lastTranscriptActivityAtMs = Date.now();
  let nextWelcomeLullAtMs = Date.now() + (240_000 + Math.floor(Math.random() * 240_000));
  let lastSermonOverviewAutoAtMs = 0;

  // Bootstrap Saved Transcript Archive from any existing session lines on first startup
  transcriptArchiveStore.seedFromExistingTranscriptsIfEmpty(engine.getStore().transcripts, {
    title: engine.getStore().sermon.title,
    speaker: engine.getStore().sermon.speaker,
  });

  let lastAutoStagedAnalystSig = '';
  let lastAutoStagedAnalystAtMs = 0;

  function applySavedTranscriptAnalysisToStore(
    analysis: import('../shared/types.ts').SavedTranscriptAnalysis,
    opts: { allowAutoStage?: boolean } = {}
  ) {
    const store = engine.getStore();
    const inSermonMode = computeSermonModeActive(store.serviceState);
    const nowIso = new Date().toISOString();
    const speakerAttr = formatAttributionSubtitle(store.sermon.speaker, store.serviceState.churchName);
    const metaAttr = formatAttributionMeta(store.serviceState.churchName, store.sermon.title);
    let newestAutoStageCandidate: ProjectionSlide | null = null;
    let changedAnything = false;

    const nowMs = Date.now();
    const kpIntervalReady = inSermonMode && !store.serviceState.singingDetected && isKeyPointIntervalElapsed(store.serviceState, nowMs);

    // Strict Mode Separation + Interval Lock:
    // Sermon summary metadata updates in Sermon Mode; key points, punchlines & recap slide generation
    // strictly respect BOTH Sermon Mode AND the configured X-minute key-point cooldown.
    if (inSermonMode) {
      if (analysis.summary && analysis.lineCountAnalyzed > 0) {
        const prevSummary = (store.sermon.liveSummary || '').trim();
        const rawNextSummary = analysis.summary
          .trim()
          .replace(
            /^(?:based\s+on|from)\s+(?:the\s+)?(?:\d+\s+)?(?:saved\s+)?(?:service\s+)?transcript(?:\s+lines?|\s+log)?[,:\s-]*/i,
            ''
          )
          .trim();
        const nextSummary = rawNextSummary
          ? rawNextSummary.charAt(0).toUpperCase() + rawNextSummary.slice(1)
          : '';
        if (nextSummary && nextSummary !== prevSummary) {
          store.sermon.liveSummary = nextSummary;
          changedAnything = true;
        }
        if (kpIntervalReady && analysis.lineCountAnalyzed >= 2 && nextSummary.length >= 24) {
          const recapSlide: ProjectionSlide = {
            id: `slide-ai-recap-${analysis.lineCountAnalyzed}-${Date.now()}`,
            type: 'sermon_recap',
            title: analysis.centralTheme || store.sermon.title || 'Live Sermon Summary',
            body: nextSummary,
            subtitle: `${speakerAttr} · AI Summary`,
            metadataLine: metaAttr,
            themeId: 'theme-broadcast-clean',
            verifiedSource: `Auto Summary AI (${analysis.engineUsed})`,
            confidence: 0.92,
            timestamp: nowIso,
          };
          engine.enqueueSuggestion(recapSlide);
          newestAutoStageCandidate = recapSlide;
          changedAnything = true;
        }
      }

      if (analysis.centralTheme && analysis.lineCountAnalyzed >= 2) {
        store.sermon.centralTheme = analysis.centralTheme;
      }

      // Push freshly distilled AI Key Points ONLY when the X-minute interval has elapsed
      if (kpIntervalReady && analysis.keyPoints.length > 0) {
        const existingQuoteTexts = store.sermon.quotes.map((q) => q.text);
        for (const kp of [...analysis.keyPoints].reverse()) {
          const clean = kp.trim();
          if (clean.length < 10) continue;

          if (!isNearDuplicateText(clean, store.sermon.keyTakeaways)) {
            store.sermon.keyTakeaways.unshift(clean);
            changedAnything = true;
          }

          if (!isNearDuplicateText(clean, existingQuoteTexts)) {
            existingQuoteTexts.unshift(clean);
            const kpQuoteId = `kp-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            store.sermon.quotes.unshift({
              id: kpQuoteId,
              text: clean,
              speaker: store.sermon.speaker || 'Pastor',
              churchName: store.serviceState.churchName,
              sermonTitle: store.sermon.title,
              confidence: 0.91,
              timestamp: nowIso,
              status: 'pending',
              contentType: 'key_point',
            });
            const kpSlide: ProjectionSlide = {
              id: `slide-ai-kp-${kpQuoteId}`,
              type: 'key_point',
              title: 'Key Point',
              body: clean,
              subtitle: speakerAttr,
              metadataLine: `${metaAttr} · Auto Key Point`,
              themeId: 'theme-broadcast-clean',
              verifiedSource: `Auto Summary AI (${analysis.engineUsed})`,
              confidence: 0.91,
              timestamp: nowIso,
            };
            engine.enqueueSuggestion(kpSlide);
            newestAutoStageCandidate = kpSlide;
            changedAnything = true;
          }
        }
        if (store.sermon.keyTakeaways.length > 30) {
          store.sermon.keyTakeaways = store.sermon.keyTakeaways.slice(0, 30);
        }
        if (store.sermon.quotes.length > 40) {
          store.sermon.quotes = store.sermon.quotes.slice(0, 40);
        }
      }

      // Store Agent 3's Running Summary & Pastor's Punchlines (strictly inside Sermon Mode + interval guard)
      if (analysis.summary && analysis.lineCountAnalyzed > 0) {
        const cleanedRunning = analysis.summary
          .trim()
          .replace(
            /^(?:based\s+on|from)\s+(?:the\s+)?(?:\d+\s+)?(?:saved\s+)?(?:service\s+)?transcript(?:\s+lines?|\s+log)?[,:\s-]*/i,
            ''
          )
          .trim();
        store.sermon.runningSummary = cleanedRunning
          ? cleanedRunning.charAt(0).toUpperCase() + cleanedRunning.slice(1)
          : '';
      }

      if (kpIntervalReady && analysis.punchlines && analysis.punchlines.length > 0) {
        if (!Array.isArray(store.sermon.punchlines)) store.sermon.punchlines = [];
        const existingPunchTexts = store.sermon.punchlines.map((p) => p.exactQuote);
        for (const pl of analysis.punchlines) {
          if (!pl.exactQuote || isNearDuplicateText(pl.exactQuote, existingPunchTexts)) continue;
          existingPunchTexts.unshift(pl.exactQuote);
          store.sermon.punchlines.unshift(pl);
          changedAnything = true;
        }
        if (store.sermon.punchlines.length > 30) {
          store.sermon.punchlines = store.sermon.punchlines.slice(0, 30);
        }
      }
    }

    store.sermon.lastAgent3RunAt = analysis.analyzedAt || nowIso;
    store.sermon.lastAnalyzedLineCount = analysis.lineCountAnalyzed;
    const intervalMin =
      typeof store.serviceState.agent3IntervalMin === 'number'
        ? store.serviceState.agent3IntervalMin
        : 5;
    store.sermon.nextAgent3RunAt =
      intervalMin > 0 ? new Date(Date.now() + intervalMin * 60_000).toISOString() : null;
    agentEventBus.updateAgent('agent3_sermon', { nextRunAt: store.sermon.nextAgent3RunAt });

    // Global Announcement Detection (Mode-Independent): active across Sermon, Prayer, Hymn, Worship & Announcements
    if (analysis.draftedAnnouncements.length > 0) {
      const existingCheck = store.announcements.flatMap((a) => [
        a.title,
        a.summary,
        a.draftCopy || '',
      ]);
      for (const ann of analysis.draftedAnnouncements) {
        const probe = `${ann.title} ${ann.draftCopy || ann.summary}`;
        if (isNearDuplicateText(probe, existingCheck)) continue;
        existingCheck.push(probe);
        store.announcements.unshift(ann);
        const annSlide = buildAnnouncementCardSlide(
          ann,
          store.serviceState.churchName,
          ann.isImplicit ? 'Smart Announcement' : 'Church Announcement AI'
        );
        engine.enqueueSuggestion(annSlide);
        store.serviceState.previewSlide = annSlide;
        newestAutoStageCandidate = annSlide;
        changedAnything = true;
      }
      if (store.announcements.length > 40) {
        store.announcements = store.announcements.slice(0, 40);
      }
    }

    const candidateIsAnnouncement = newestAutoStageCandidate?.type === 'announcement';
    const allowAutoStage =
      opts.allowAutoStage !== false &&
      store.serviceState.autonomyMode === 'autonomous' &&
      !store.serviceState.displayFrozen &&
      (candidateIsAnnouncement
        ? store.serviceState.autoBroadcastAnnouncements !== false
        : inSermonMode &&
          !store.serviceState.activeHymnLocked &&
          !store.serviceState.singingDetected &&
          !store.serviceState.scriptureLocked &&
          !store.serviceState.autoScripturePaused &&
          store.serviceState.autoKeyPointBroadcastEnabled !== false &&
          isKeyPointIntervalElapsed(store.serviceState, nowMs));

    if (allowAutoStage && newestAutoStageCandidate) {
      const sig = `${newestAutoStageCandidate.type}:${newestAutoStageCandidate.body.slice(0, 80).toLowerCase()}`;
      const scriptureQuiet = candidateIsAnnouncement ? true : nowMs - lastLiveScriptureAtMs >= 12_000;
      const autoStageCooldownOk = candidateIsAnnouncement
        ? nowMs - lastAutoStagedAnalystAtMs >= 3_000
        : isKeyPointIntervalElapsed(store.serviceState, nowMs);
      if (scriptureQuiet && autoStageCooldownOk && sig !== lastAutoStagedAnalystSig) {
        lastAutoStagedAnalystSig = sig;
        lastAutoStagedAnalystAtMs = nowMs;
        if (candidateIsAnnouncement) {
          engine.applySlideToPreviewOrLive(newestAutoStageCandidate, true, {
            isManual: false,
            keepInSuggestions: true,
          });
          store.serviceState.lastAnnouncementBroadcastAt = nowIso;
        } else {
          const { projectedLive } = engine.applySlideToPreviewOrLive(newestAutoStageCandidate, false, {
            isManual: false,
          });
          if (projectedLive) {
            const ivMs = getKeyPointIntervalMs(store.serviceState);
            store.serviceState.lastKeyPointBroadcastAt = nowIso;
            store.serviceState.nextKeyPointBroadcastAt = new Date(nowMs + ivMs).toISOString();
            if (newestAutoStageCandidate.type === 'key_point') {
              const matchingQuote = store.sermon.quotes.find(
                (q) => q.text.trim().toLowerCase() === newestAutoStageCandidate!.body.trim().toLowerCase()
              );
              if (matchingQuote) {
                matchingQuote.status = 'projected';
                matchingQuote.broadcastedAt = nowIso;
              }
            }
          }
        }
        changedAnything = true;
      }
    }

    if (changedAnything) {
      liveTickVersion++;
      notifyStageStateChanged();
    }
    engine.persist();
  }

  function maybeTriggerDedicatedTranscriptAnalyst(sessionId: string, latestText: string) {
    const settings = transcriptArchiveStore.getSettings();
    const store = engine.getStore();
    const intervalMin =
      typeof store.serviceState.agent3IntervalMin === 'number'
        ? store.serviceState.agent3IntervalMin
        : 5;
    // intervalMin === 0 means Manual Only for periodic runs (still detects urgent implicit announcements if autoAnalyzeEnabled)
    if (!settings.autoAnalyzeEnabled || transcriptAnalystInFlight) return;

    const nowMs = Date.now();
    const newLines = transcriptArchiveStore.getNewLinesSinceAnalysis(sessionId);
    const hasImplicitSignal = hasPotentialChurchAnnouncementSignal(latestText);
    if (intervalMin === 0 && !hasImplicitSignal) return;

    const configuredIntervalMs = Math.max(1, intervalMin) * 60_000;
    const minIntervalMs = hasImplicitSignal ? 8_000 : configuredIntervalMs;
    if (nowMs - lastTranscriptAnalystAtMs < minIntervalMs) return;
    if (!hasImplicitSignal && newLines < 2) return;

    const session = transcriptArchiveStore.getSession(sessionId);
    if (!session || session.lines.length === 0) return;

    transcriptAnalystInFlight = true;
    lastTranscriptAnalystAtMs = nowMs;

    const effectiveMode: TranscriptAnalystMode =
      settings.preferredAiMode === 'auto' && store.serviceState.engineMode === 'offline'
        ? 'offline'
        : settings.preferredAiMode;

    void analyzeSavedTranscriptSession(session, effectiveMode)
      .then((res) => {
        if (res.ok) {
          transcriptArchiveStore.saveAnalysis(sessionId, res.analysis);
          applySavedTranscriptAnalysisToStore(res.analysis, { allowAutoStage: true });
        }
      })
      .catch(() => {
        // Non-fatal background analyst
      })
      .finally(() => {
        transcriptAnalystInFlight = false;
      });
  }

  // Lightweight background timer for Agent 3 periodic schedule (3 / 5 / 10 min)
  const agent3SchedulerTimer = setInterval(() => {
    const store = engine.getStore();
    const intervalMin =
      typeof store.serviceState.agent3IntervalMin === 'number'
        ? store.serviceState.agent3IntervalMin
        : 5;
    if (intervalMin <= 0 || transcriptAnalystInFlight) return;
    const settings = transcriptArchiveStore.getSettings();
    if (!settings.autoAnalyzeEnabled) return;
    if (Date.now() - lastTranscriptAnalystAtMs < intervalMin * 60_000) return;
    const active = transcriptArchiveStore.ensureActiveSession({
      title: store.sermon.title,
      speaker: store.sermon.speaker,
    });
    if (!active || transcriptArchiveStore.getNewLinesSinceAnalysis(active.id) < 1) return;
    maybeTriggerDedicatedTranscriptAnalyst(active.id, '');
  }, 30_000);
  if (typeof agent3SchedulerTimer.unref === 'function') {
    agent3SchedulerTimer.unref();
  }

  // In-memory real-time Stage Output relay (SSE + live caption cache, zero disk writes)
  const CAPTION_TTL_MS = 12_000;
  let liveCaptionState: { text: string; isInterim: boolean; updatedAt: number } | null = null;
  let liveCaptionExpireTimer: ReturnType<typeof setTimeout> | null = null;
  const stageStreamClients = new Set<express.Response>();

  function getActiveLiveCaption(): { text: string; isInterim: boolean; updatedAt: number } | null {
    if (!liveCaptionState) return null;
    if (Date.now() - liveCaptionState.updatedAt > CAPTION_TTL_MS) {
      liveCaptionState = null;
      return null;
    }
    return liveCaptionState;
  }

  function broadcastStageEvent(event: 'caption' | 'state', payload: unknown) {
    if (stageStreamClients.size === 0) return;
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of Array.from(stageStreamClients)) {
      if (client.writableEnded || client.destroyed) {
        stageStreamClients.delete(client);
        continue;
      }
      try {
        client.write(frame);
      } catch {
        stageStreamClients.delete(client);
      }
    }
  }

  function setLiveCaption(next: { text: string; isInterim: boolean } | null) {
    if (liveCaptionExpireTimer) {
      clearTimeout(liveCaptionExpireTimer);
      liveCaptionExpireTimer = null;
    }
    const clean = (next?.text || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) {
      if (liveCaptionState === null) return;
      liveCaptionState = null;
      broadcastStageEvent('caption', { liveCaption: null });
      return;
    }
    const clipped = clean.length > 400 ? clean.slice(-400) : clean;
    liveCaptionState = {
      text: clipped,
      isInterim: Boolean(next?.isInterim),
      updatedAt: Date.now(),
    };
    broadcastStageEvent('caption', { liveCaption: liveCaptionState });
    liveCaptionExpireTimer = setTimeout(() => {
      liveCaptionExpireTimer = null;
      liveCaptionState = null;
      broadcastStageEvent('caption', { liveCaption: null });
    }, CAPTION_TTL_MS);
  }

  function notifyStageStateChanged() {
    if (stageStreamClients.size === 0) return;
    const store = engine.getStore();
    broadcastStageEvent('state', {
      serviceState: engine.getState(),
      visualThemes: getAllVisualThemes(store),
    });
  }

  const NON_KEYPOINT_STAGES = new Set<ServiceStage>([
    'Intercessory prayer',
    'Opening prayer',
    'Altar call',
    'Benediction',
    'Slow worship',
    'High-energy praise',
    'Congregational hymns',
  ]);

  function formatAttributionSubtitle(speaker: string, churchName: string): string {
    const sp = (speaker || '').trim();
    const ch = (churchName || '').trim();
    if (sp && ch) return `${sp} · ${ch}`;
    return sp || ch || 'Live Message';
  }

  function formatAttributionMeta(churchName: string, sermonTitle: string): string {
    const ch = (churchName || '').trim();
    const st = (sermonTitle || '').trim();
    if (ch && st) return `${ch} · ${st}`;
    return ch || st || 'GLORYFLOW AI';
  }

  function applyDetectedSpeakerAndChurch(text: string, aiSpeaker?: string | null, aiChurch?: string | null) {
    const store = engine.getStore();
    const speaker = (aiSpeaker && aiSpeaker.trim().length >= 3 ? aiSpeaker.trim().slice(0, 60) : null) ||
      extractSpeakerNameFromTranscript(text);
    if (speaker && speaker.toLowerCase() !== (store.sermon.speaker || '').trim().toLowerCase()) {
      store.sermon.speaker = speaker;
      liveTickVersion++;
    }
    const church = (aiChurch && aiChurch.trim().length >= 6 ? aiChurch.trim().slice(0, 72) : null) ||
      extractChurchNameFromTranscript(text);
    if (church && (store.serviceState.churchName === 'Grace Covenant Sanctuary' || !store.serviceState.churchName)) {
      store.serviceState.churchName = church;
      liveTickVersion++;
    }
  }

  function lockActiveHymn(song: SongRecord, reason: string) {
    const s = engine.getStore().serviceState;
    s.activeHymnLocked = true;
    s.lockedHymnId = song.id;
    s.lockedHymnTitle = song.hymnNumber ? `#${song.hymnNumber} ${song.title}` : song.title;
    s.lockedHymnReason = reason;
    liveTickVersion++;
  }

  function unlockActiveHymn() {
    const s = engine.getStore().serviceState;
    lastSpokenHymnalContext = { edition: null, atMs: 0 };
    if (!s.activeHymnLocked && !s.lockedHymnId) return;
    s.activeHymnLocked = false;
    s.lockedHymnId = null;
    s.lockedHymnTitle = null;
    s.lockedHymnReason = null;
    liveTickVersion++;
  }

  function buildAnnouncementCardSlide(
    ann: AnnouncementItem,
    churchName: string,
    verifiedSource = 'Live Announcement Card'
  ): ProjectionSlide {
    const detailParts = [
      ann.dateText && ann.dateText !== 'Upcoming' ? ann.dateText : '',
      ann.timeText && ann.timeText !== 'TBA' ? ann.timeText : '',
      ann.venue && ann.venue !== 'Main Sanctuary' ? ann.venue : ann.venue || '',
    ].filter(Boolean);
    const contactLines: string[] = [];
    if (ann.contactName) contactLines.push(`Contact: ${ann.contactName}`);
    if (ann.phoneNumber) contactLines.push(`Phone: ${ann.phoneNumber}`);
    if (ann.emailAddress) contactLines.push(`Email: ${ann.emailAddress}`);
    if (ann.accountDetails) contactLines.push(`Account: ${ann.accountDetails}`);

    const baseBody = (ann.draftCopy || ann.summary || '').trim();
    const bodyLower = baseBody.toLowerCase();
    const missingContacts = contactLines.filter((line) => {
      const value = line.split(':').slice(1).join(':').trim().toLowerCase();
      return value.length > 0 && !bodyLower.includes(value);
    });
    const combinedBody =
      missingContacts.length > 0
        ? [baseBody, missingContacts.join(' · ')].filter(Boolean).join('\n')
        : baseBody;

    const subtitleParts = [
      ...detailParts,
      ...(ann.phoneNumber && !detailParts.some((p) => p.includes(ann.phoneNumber!)) ? [ann.phoneNumber] : []),
      ...(ann.emailAddress && !detailParts.some((p) => p.includes(ann.emailAddress!)) ? [ann.emailAddress] : []),
    ];

    return {
      id: `slide-ann-${ann.id}-${Date.now()}`,
      type: 'announcement',
      title: ann.broadcastTitle || ann.title,
      body: combinedBody,
      subtitle: subtitleParts.join(' · ') || 'Church Notice · Main Sanctuary',
      metadataLine: [churchName, ann.contactName || ann.targetGroup].filter(Boolean).join(' · '),
      themeId: 'theme-sermon',
      verifiedSource,
      confidence: ann.confidence ?? 0.94,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Dedicated Sermon Overview Slide:
   * - Sermon Title / Topic
   * - Major Bible Reference(s) — CITATIONS ONLY (e.g., "John 3:16, Romans 8:28"), ZERO verse text
   * - Name of the Preacher
   */
  function buildSermonOverviewSlide(
    store: ReturnType<ServiceContextEngine['getStore']>,
    overrides?: { title?: string; references?: string[]; speaker?: string }
  ): ProjectionSlide {
    const s = store.serviceState;
    const rawRefs: string[] = [];
    if (Array.isArray(overrides?.references) && overrides!.references.length > 0) {
      rawRefs.push(...overrides!.references);
    } else {
      for (const item of store.sermon.scriptureIndex || []) {
        if (item.reference) rawRefs.push(item.reference);
      }
      for (const point of store.sermon.outline || []) {
        for (const ref of point.scriptures || []) {
          if (ref) rawRefs.push(ref);
        }
      }
      for (const quote of store.sermon.quotes || []) {
        if (quote.associatedScripture) rawRefs.push(quote.associatedScripture);
      }
      if (s.activeScriptureAnchor) {
        const a = s.activeScriptureAnchor;
        rawRefs.push(`${a.book} ${a.chapter}:${a.verse}`);
      }
    }

    // Deduplicate & keep strictly canonical citation strings (strip any accidental verse text)
    const seen = new Set<string>();
    const cleanCitations: string[] = [];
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
      cleanCitations.push(normalized);
      if (cleanCitations.length >= 6) break;
    }

    const sermonTitle =
      (overrides?.title || store.sermon.title || store.sermon.centralTheme || 'Sunday Sermon').trim();
    const preacherName =
      (overrides?.speaker || store.sermon.speaker || 'Minister').trim();

    return {
      id: `slide-sermon-overview-${Date.now()}`,
      type: 'sermon_overview',
      title: sermonTitle,
      body: cleanCitations.join(', '),
      subtitle: preacherName,
      metadataLine: s.churchName || 'Sermon Overview',
      themeId: 'theme-sermon',
      verifiedSource: 'Sermon Overview',
      confidence: 1,
      timestamp: new Date().toISOString(),
    };
  }

  function buildAnnouncementRecapSlide(
    announcements: AnnouncementItem[],
    churchName: string
  ): ProjectionSlide | null {
    const active = (announcements || []).filter((a) => a.status !== 'archived');
    if (active.length === 0) return null;
    const top = active.slice(0, 5);
    const lines = top.map((ann, idx) => {
      const whenParts = [
        ann.dateText && ann.dateText !== 'Upcoming' ? ann.dateText : '',
        ann.timeText && ann.timeText !== 'TBA' ? ann.timeText : '',
      ].filter(Boolean);
      const wherePart = ann.venue && ann.venue !== 'Main Sanctuary' ? ann.venue : ann.venue || '';
      const meta = [whenParts.join(', '), wherePart].filter(Boolean).join(' · ');
      return `${idx + 1}. ${ann.broadcastTitle || ann.title}${meta ? ` — ${meta}` : ''}`;
    });
    return {
      id: `slide-ann-recap-${Date.now()}`,
      type: 'announcement',
      title: 'Announcement Summary',
      body: lines.join('\n'),
      subtitle: `${active.length} Active Notice${active.length === 1 ? '' : 's'} · ${churchName}`,
      metadataLine: 'Periodic Announcement Recap',
      themeId: 'theme-sermon',
      verifiedSource: 'Periodic Announcement Recap',
      confidence: 0.96,
      timestamp: new Date().toISOString(),
    };
  }

  function broadcastAnnouncementRecap(forceLive = true, isManual = false) {
    const store = engine.getStore();
    const s = store.serviceState;
    const recapSlide = buildAnnouncementRecapSlide(store.announcements, s.churchName);
    if (!recapSlide) {
      return {
        ok: false as const,
        status: 404,
        error: 'No active announcements available for recap.',
      };
    }
    const nowIso = new Date().toISOString();
    if (forceLive) {
      engine.applySlideToPreviewOrLive(recapSlide, true, { isManual, keepInSuggestions: true });
      notifyStageStateChanged();
    } else {
      s.previewSlide = recapSlide;
      engine.enqueueSuggestion(recapSlide);
    }
    s.lastAnnouncementRecapAt = nowIso;
    s.lastAnnouncementBroadcastAt = nowIso;
    liveTickVersion++;
    engine.persist();
    return {
      ok: true as const,
      slide: recapSlide,
      announcements: store.announcements,
      serviceState: engine.getState(),
    };
  }

  function handleSermonModeBoundaryTransition(wasSermon: boolean, nowSermon: boolean) {
    if (wasSermon === nowSermon) return;
    const store = engine.getStore();
    const s = store.serviceState;
    const nowIso = new Date().toISOString();

    if (!wasSermon && nowSermon) {
      // Entering Sermon Mode: keep announcements available globally; stage a fresh Sermon Overview suggestion
      const overviewSlide = buildSermonOverviewSlide(store);
      engine.enqueueSuggestion(overviewSlide);
      if (
        !engine.isManualLiveActive() &&
        (s.liveSlide?.type === 'welcome' || s.liveSlide?.type === 'blank') &&
        s.autonomyMode === 'autonomous' &&
        !s.displayFrozen
      ) {
        engine.applySlideToPreviewOrLive(overviewSlide, true, { isManual: false, keepInSuggestions: true });
        lastSermonOverviewAutoAtMs = Date.now();
        notifyStageStateChanged();
      }
      liveTickVersion++;
      return;
    }

    if (wasSermon && !nowSermon) {
      // Leaving Sermon Mode: strictly clear sermon key points, quotes & recaps from queue
      s.queuedSuggestions = s.queuedSuggestions.filter(
        (item) => item.type !== 'key_point' && item.type !== 'quotation' && item.type !== 'sermon_recap'
      );
      const recapSlide = buildAnnouncementRecapSlide(store.announcements, s.churchName);
      if (recapSlide) {
        engine.enqueueSuggestion(recapSlide);
        s.previewSlide = recapSlide;
        if (
          s.autonomyMode === 'autonomous' &&
          !s.displayFrozen &&
          !s.activeHymnLocked &&
          !s.singingDetected &&
          !engine.isManualLiveActive() &&
          s.autoBroadcastAnnouncements !== false &&
          s.activeListeningMode !== 'song' &&
          s.activeListeningMode !== 'hymn' &&
          s.activeListeningMode !== 'prayer'
        ) {
          engine.applySlideToPreviewOrLive(recapSlide, true, { isManual: false, keepInSuggestions: true });
          s.lastAnnouncementRecapAt = nowIso;
          s.lastAnnouncementBroadcastAt = nowIso;
          notifyStageStateChanged();
        }
      }
      liveTickVersion++;
    }
  }

  function setListeningMode(
    mode: ListeningMode,
    reason: string | null,
    stage?: ServiceStage,
    channel?: AudioChannelRole
  ) {
    const store = engine.getStore();
    const s = store.serviceState;
    const wasSermon = computeSermonModeActive(s);
    const prev = s.activeListeningMode || 'auto';
    if (prev !== mode) {
      s.activeListeningMode = mode;
      s.autoModeReason = reason;
      s.autoModeSwitchedAt = new Date().toISOString();
      liveTickVersion++;
    } else if (reason && reason !== s.autoModeReason) {
      s.autoModeReason = reason;
    }
    if (stage) {
      engine.proposeStageTransition(stage, 0.94, channel || s.activeChannel, null);
    }
    if (mode === 'sermon' && s.autoKeyPointBroadcastEnabled && !s.nextKeyPointBroadcastAt) {
      const intervalMin = Math.min(10, Math.max(1, Number(s.keyPointBroadcastIntervalMin) || 5));
      s.nextKeyPointBroadcastAt = new Date(Date.now() + intervalMin * 60_000).toISOString();
    }
    const nowSermon = computeSermonModeActive(s);
    s.sermonModeActive = nowSermon;
    handleSermonModeBoundaryTransition(wasSermon, nowSermon);
  }

  async function executeKeyPointBroadcast(opts: { forceManual?: boolean }) {
    if (keyPointBroadcastInFlight) {
      return { ok: false as const, status: 409, error: 'A key-point broadcast is already being prepared.' };
    }
    const store = engine.getStore();
    const s = store.serviceState;
    const nowMs = Date.now();
    if (!computeSermonModeActive(s) || s.singingDetected) {
      return {
        ok: false as const,
        status: 409,
        error: 'Key points, preacher quotes, and punchlines are enabled exclusively during Sermon Mode.',
      };
    }
    if (!opts.forceManual && !isKeyPointIntervalElapsed(s, nowMs)) {
      return {
        ok: false as const,
        status: 429,
        error: `Key point cooldown active (${s.keyPointBroadcastIntervalMin || 5} min interval).`,
      };
    }
    keyPointBroadcastInFlight = true;
    try {
      const excludeTexts = [
        ...store.sermon.quotes.filter((q) => q.broadcastedAt || q.status === 'projected').map((q) => q.text),
      ];
      const result = await distillBestKeyPointFromWindow({
        sermon: store.sermon,
        transcripts: store.transcripts,
        churchName: s.churchName,
        engineMode: s.engineMode,
        preferredModelId: store.selectedProviders.sermon_intelligence,
        excludeTexts,
        windowMinutes: 10,
        allowFallbackToRecent: Boolean(opts.forceManual),
      });

      const intervalMin = Math.min(10, Math.max(1, Number(s.keyPointBroadcastIntervalMin) || 5));
      const nowIso = new Date().toISOString();
      if (!result.ok) {
        if (!opts.forceManual && result.emptyWindow) {
          // Reschedule slightly sooner (2 min) when window was quiet
          s.nextKeyPointBroadcastAt = new Date(Date.now() + 2 * 60_000).toISOString();
          engine.persist();
        }
        return result;
      }

      if (result.speakerName && result.speakerName.trim().length >= 3) {
        store.sermon.speaker = result.speakerName.trim();
      }
      const speaker = store.sermon.speaker || 'Guest Minister';
      const churchName = s.churchName || 'Grace Covenant Sanctuary';
      const quoteId = `q-kp-${Date.now()}`;
      const isPunch = result.contentType === 'punchline';
      const slide: ProjectionSlide = {
        id: `slide-${quoteId}`,
        type: 'key_point',
        title: isPunch ? 'Punchline' : 'Key Point',
        body: result.text,
        subtitle: formatAttributionSubtitle(speaker, churchName),
        metadataLine: formatAttributionMeta(churchName, store.sermon.title),
        themeId: 'theme-sermon',
        isVerbatimQuote: false,
        verifiedSource: `${result.providerUsed} · Last 10 Min`,
        confidence: 0.94,
        timestamp: nowIso,
      };

      const shouldGoLive = Boolean(opts.forceManual) || (s.keyPointBroadcastTarget !== 'suggestion' && s.autonomyMode !== 'manual');
      let projectedLive = false;
      if (shouldGoLive) {
        const resApply = engine.applySlideToPreviewOrLive(slide, true, { isManual: Boolean(opts.forceManual) });
        projectedLive = resApply.projectedLive;
      } else {
        engine.enqueueSuggestion(slide);
        s.previewSlide = slide;
      }

      const existing = store.sermon.quotes.find(
        (q) => q.text.trim().toLowerCase() === result.text.trim().toLowerCase()
      );
      if (existing) {
        existing.broadcastedAt = nowIso;
        existing.churchName = churchName;
        if (projectedLive) existing.status = 'projected';
      } else {
        store.sermon.quotes.unshift({
          id: quoteId,
          contentType: result.contentType,
          text: result.text,
          speaker,
          churchName,
          sermonTitle: store.sermon.title,
          associatedScripture: result.associatedScripture || undefined,
          confidence: 0.94,
          status: projectedLive ? 'projected' : 'approved',
          broadcastedAt: nowIso,
          timestamp: nowIso,
        });
      }
      if (!isNearDuplicateText(result.text, store.sermon.keyTakeaways)) {
        store.sermon.keyTakeaways.unshift(result.text);
        if (store.sermon.keyTakeaways.length > 24) {
          store.sermon.keyTakeaways = store.sermon.keyTakeaways.slice(0, 24);
        }
      }

      s.lastKeyPointBroadcastAt = nowIso;
      s.nextKeyPointBroadcastAt = new Date(Date.now() + intervalMin * 60_000).toISOString();
      liveTickVersion++;
      engine.persist();
      return {
        ok: true as const,
        slide,
        projectedLive,
        providerUsed: result.providerUsed,
        serviceState: engine.getState(),
        sermon: store.sermon,
      };
    } finally {
      keyPointBroadcastInFlight = false;
    }
  }

  function isKeyPointModeAllowed(s: ServiceState): boolean {
    return computeSermonModeActive(s) && !s.singingDetected;
  }

  function releaseAutoSongModeIfExpired(nowMs: number, maxAgeMs: number): boolean {
    const s = engine.getStore().serviceState;
    if (!s.singingDetected) return false;
    if (lastSingingDetectedAtMs === 0 || nowMs - lastSingingDetectedAtMs > maxAgeMs) {
      s.singingDetected = false;
      nonSingingProseStreak = 0;
      if (s.activeListeningMode === 'song' && s.autoModeReason === 'Melodic singing detected') {
        setListeningMode('auto', 'Singing ended — resumed auto detection');
      }
      return true;
    }
    return false;
  }

  async function maybeDistillRollingKeyPoint(): Promise<void> {
    if (rollingKeyPointInFlight || keyPointBroadcastInFlight) return;
    const store = engine.getStore();
    const s = store.serviceState;
    const nowMs = Date.now();
    // STRICT SERMON-MODE + INTERVAL LOCK: never generate rolling key points outside Sermon Mode or before X-min cooldown elapses
    if (s.singingDetected || !isKeyPointModeAllowed(s) || !isKeyPointIntervalElapsed(s, nowMs)) return;

    const intervalMs = getKeyPointIntervalMs(s);
    if (nowMs - lastRollingKeyPointAtMs < intervalMs) return;

    const finalCount = store.transcripts.length;
    if (finalCount - lastRollingKeyPointTranscriptCount < 4) return;

    const cutoffMs = nowMs - 6 * 60_000;
    const recentWords = store.transcripts
      .filter((t) => Date.parse(t.timestamp) >= cutoffMs)
      .map((t) => t.text.trim())
      .filter(Boolean)
      .join(' ')
      .split(/\s+/)
      .filter(Boolean).length;
    if (recentWords < 40) return;

    rollingKeyPointInFlight = true;
    lastRollingKeyPointAtMs = nowMs;
    lastRollingKeyPointTranscriptCount = finalCount;
    try {
      const excludeTexts = [
        ...store.sermon.quotes.slice(0, 20).map((q) => q.text),
        ...store.sermon.keyTakeaways.slice(0, 12),
      ];
      const result = await distillBestKeyPointFromWindow({
        sermon: store.sermon,
        transcripts: store.transcripts,
        churchName: s.churchName,
        engineMode: s.engineMode,
        preferredModelId: store.selectedProviders.sermon_intelligence,
        excludeTexts,
        windowMinutes: 6,
        allowFallbackToRecent: true,
      });
      if (!result.ok || !result.text || isNearDuplicateText(result.text, excludeTexts)) return;

      if (result.speakerName && result.speakerName.trim().length >= 3) {
        store.sermon.speaker = result.speakerName.trim();
      }
      const speaker = store.sermon.speaker || 'Guest Minister';
      const churchName = s.churchName || 'Grace Covenant Sanctuary';
      const nowIso = new Date().toISOString();
      const quoteId = `q-roll-${Date.now()}`;
      const isPunch = result.contentType === 'punchline';

      store.sermon.quotes.unshift({
        id: quoteId,
        contentType: result.contentType,
        text: result.text,
        speaker,
        churchName,
        sermonTitle: store.sermon.title,
        associatedScripture: result.associatedScripture || undefined,
        confidence: 0.9,
        status: 'pending',
        broadcastedAt: null,
        timestamp: nowIso,
      });
      if (!isNearDuplicateText(result.text, store.sermon.keyTakeaways)) {
        store.sermon.keyTakeaways.unshift(result.text);
        if (store.sermon.keyTakeaways.length > 24) {
          store.sermon.keyTakeaways = store.sermon.keyTakeaways.slice(0, 24);
        }
      }
      // Queue as a suggestion without interrupting Live output (periodic broadcast sends live)
      engine.enqueueSuggestion({
        id: `slide-${quoteId}`,
        type: 'key_point',
        title: isPunch ? 'Punchline' : 'Key Point',
        body: result.text,
        subtitle: formatAttributionSubtitle(speaker, churchName),
        metadataLine: formatAttributionMeta(churchName, store.sermon.title),
        themeId: 'theme-sermon',
        isVerbatimQuote: false,
        verifiedSource: `${result.providerUsed} · Rolling Capture`,
        confidence: 0.9,
        timestamp: nowIso,
      });
      liveTickVersion++;
      engine.persist();
    } catch {
      // Rolling distillation is non-blocking; retry on next eligible window
    } finally {
      rollingKeyPointInFlight = false;
    }
  }

  function broadcastNextAnnouncement(isManual = false) {
    const store = engine.getStore();
    const s = store.serviceState;
    const active = (store.announcements || []).filter((a) => a.status !== 'archived');
    if (active.length === 0) {
      return { ok: false as const, status: 404, error: 'No announcements available to broadcast.' };
    }
    const target =
      active.find((a) => a.status === 'approved') ||
      active.find((a) => a.status === 'detected') ||
      active[active.length - 1];
    target.status = 'projected';
    const nowIso = new Date().toISOString();
    const slide = buildAnnouncementCardSlide(target, s.churchName, 'Church Announcement');
    engine.applySlideToPreviewOrLive(slide, true, { isManual, keepInSuggestions: true });
    notifyStageStateChanged();
    s.lastAnnouncementBroadcastAt = nowIso;
    liveTickVersion++;
    engine.persist();
    return {
      ok: true as const,
      announcement: target,
      slide,
      announcements: store.announcements,
      serviceState: engine.getState(),
    };
  }

  function pruneAutoThemes() {
    const store = engine.getStore();
    if (!Array.isArray(store.customThemes)) return;
    const activeId = store.serviceState.universalThemeId;
    const autoThemes = store.customThemes.filter((t) => t.isAutoGenerated);
    if (autoThemes.length <= 6) return;
    const toDrop = new Set(
      autoThemes
        .slice(0, autoThemes.length - 6)
        .filter((t) => t.id !== activeId)
        .map((t) => t.id)
    );
    if (toDrop.size === 0) return;
    for (const t of store.customThemes) {
      if (toDrop.has(t.id) && t.mediaFilename) {
        deleteMediaFile('background', t.mediaFilename);
      }
    }
    store.customThemes = store.customThemes.filter((t) => !toDrop.has(t.id));
  }

  function maybeTriggerAutoTheme() {
    const store = engine.getStore();
    const s = store.serviceState;
    if (autoThemeInFlight) return;
    if (!s.autoThemeEnabled || s.universalThemeManualOverride) return;
    const now = Date.now();
    if (lastAutoThemeAttemptMs > 0 && now - lastAutoThemeAttemptMs < 180_000) return;

    const totalCount = store.transcripts.length;
    if (totalCount < lastAutoThemeTranscriptCount + 3) return;
    const newEntries = store.transcripts
      .slice(lastAutoThemeTranscriptCount)
      .filter((t) => t.isFinal && (t.channel === 'Pastor' || t.channel === 'Master sound mixer' || totalCount <= 12));
    if (newEntries.length < 3) return;
    const wordCount = newEntries.reduce((sum, t) => sum + t.text.trim().split(/\s+/).filter(Boolean).length, 0);
    if (wordCount < 25) return;

    autoThemeInFlight = true;
    lastAutoThemeAttemptMs = now;
    lastAutoThemeTranscriptCount = totalCount;

    void generateUniversalThemeFromMessage({
      sermon: store.sermon,
      transcripts: store.transcripts,
      stage: s.currentStage,
      engineMode: s.engineMode,
      preferredImageModelId: store.selectedProviders.visual_composition,
      isAuto: true,
    })
      .then((res) => {
        if (!res.ok) return;
        const latest = engine.getStore();
        // Respect if operator switched off auto-theme or manually picked a theme while generating
        if (!latest.serviceState.autoThemeEnabled || latest.serviceState.universalThemeManualOverride) {
          if (res.theme.mediaFilename) deleteMediaFile('background', res.theme.mediaFilename);
          return;
        }
        if (!Array.isArray(latest.customThemes)) latest.customThemes = [];
        latest.customThemes.push(res.theme);
        pruneAutoThemes();
        latest.serviceState.lastAutoThemePrompt = res.prompt;
        latest.serviceState.lastAutoThemeAt = new Date().toISOString();
        engine.setUniversalTheme(res.theme.id, false);
      })
      .catch(() => {
        // Non-blocking background auto-theme; ignore transient errors silently
      })
      .finally(() => {
        autoThemeInFlight = false;
      });
  }

  function getPrimaryTranslation(): string {
    const saved = engine.getState().primaryTranslation || 'KJV';
    const valid = canonicalizeTranslation(saved);
    return valid || 'KJV';
  }

  function getDualTranslation(): string | undefined {
    const s = engine.getState();
    return s.dualTranslationEnabled ? s.secondaryTranslation || 'WEB' : undefined;
  }

  function canonicalizeTranslation(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const clean = raw.trim();
    if (!clean || clean.length > 32) return null;
    const available = bibleStore.getTranslations();
    const hit = available.find((t) => t.toLowerCase() === clean.toLowerCase());
    return hit || null;
  }

  function getActiveScriptureTranslation(): string {
    const s = engine.getState();
    if (s.liveSlide.type === 'scripture') {
      const fb = s.liveSlide.subtitle?.match(/\((?:Offline\s+)?Fallback\s+for\s+([^)]+)\)/i);
      if (fb?.[1]) return fb[1].trim();
      const m = s.liveSlide.subtitle?.match(/·\s*([^+·/(\n]+)/);
      if (m?.[1]) return m[1].trim();
    }
    return s.lastDisplayedScripture?.translation || s.primaryTranslation || 'KJV';
  }

  function resolveScriptureAnchor(
    s: ServiceState
  ): { book: string; chapter: number; verse: number; translation?: string } | null {
    if (s.activeScriptureAnchor) {
      return s.activeScriptureAnchor;
    }
    if (s.liveSlide.type === 'scripture' && s.liveSlide.scriptureMatchKind !== 'paraphrase') {
      const parsed = bibleStore.parseSpokenReference(s.liveSlide.title);
      if (parsed) return parsed;
    }
    if (s.lastDisplayedScripture && s.liveSlide.scriptureMatchKind !== 'paraphrase') {
      return s.lastDisplayedScripture;
    }
    return null;
  }

  function maybeAutoSwitchTranslationFromWording(
    spokenText: string,
    book: string,
    chapter: number,
    verse: number
  ): string | null {
    const s = engine.getStore().serviceState;
    if (s.autoDetectTranslation === false) return null;
    const current = s.primaryTranslation || 'KJV';
    const detected = bibleStore.detectTranslationFromWording(spokenText, book, chapter, verse, current);
    if (!detected) return null;
    if (detected.translation.toLowerCase() === current.toLowerCase()) return null;
    if (!bibleStore.isTranslationInstalled(detected.translation)) return null;
    s.primaryTranslation = detected.translation;
    s.lastAutoTranslationNote = `Auto-switched to ${detected.translation} from wording (${Math.round(
      detected.confidence * 100
    )}%)`;
    liveTickVersion++;
    return detected.translation;
  }

  async function switchBibleTranslation(
    targetCode: string,
    options: { forceLive: boolean; target?: 'live' | 'preview'; updatePrimary?: boolean }
  ): Promise<{ translation: string; slide: ProjectionSlide | null; fallbackUsed: boolean } | null> {
    const canonical = canonicalizeTranslation(targetCode);
    if (!canonical) return null;
    const store = engine.getStore();
    const s = store.serviceState;
    if (options.updatePrimary !== false) {
      s.primaryTranslation = canonical;
      s.lastAutoTranslationNote = null;
    }
    const dualTrans = getDualTranslation();

    // Refresh preview slide if it currently holds a scripture
    let rebuiltPreview: ProjectionSlide | null = null;
    if (s.previewSlide.type === 'scripture') {
      const prevRef = bibleStore.parseSpokenReference(s.previewSlide.title);
      if (prevRef) {
        rebuiltPreview = await buildScriptureSlideAsync(
          prevRef.book,
          prevRef.chapter,
          prevRef.verse,
          canonical,
          dualTrans
        );
        if (rebuiltPreview) {
          s.previewSlide = rebuiltPreview;
        }
      }
    }

    let slide: ProjectionSlide | null = null;
    if (options.target === 'preview') {
      if (rebuiltPreview) {
        slide = rebuiltPreview;
      } else if (s.liveSlide.type === 'scripture') {
        const cur = bibleStore.parseSpokenReference(s.liveSlide.title);
        if (cur) {
          slide = await buildScriptureSlideAsync(cur.book, cur.chapter, cur.verse, canonical, dualTrans);
          if (slide) s.previewSlide = slide;
        }
      }
    } else if (s.liveSlide.type === 'scripture') {
      const cur = bibleStore.parseSpokenReference(s.liveSlide.title);
      if (cur) {
        slide = await buildScriptureSlideAsync(cur.book, cur.chapter, cur.verse, canonical, dualTrans);
        if (slide) {
          slide.scriptureMatchKind = s.liveSlide.scriptureMatchKind;
          slide.similarityScore = s.liveSlide.similarityScore;
          engine.applySlideToPreviewOrLive(slide, options.forceLive);
          if (!options.forceLive) {
            engine.enqueueSuggestion(slide);
          }
          // Refresh next-verse preview in the new translation when switching live
          if (options.forceLive) {
            const nextV = await bibleStore.lookupAdjacentVerseVerified(
              cur.book,
              cur.chapter,
              cur.verse,
              1,
              canonical
            );
            if (nextV) {
              const nextPreview = await buildScriptureSlideAsync(
                nextV.book,
                nextV.chapter,
                nextV.verse,
                canonical,
                dualTrans
              );
              if (nextPreview) s.previewSlide = nextPreview;
            }
          }
        }
      }
    } else if (s.lastDisplayedScripture) {
      const snap = s.lastDisplayedScripture;
      slide = await buildScriptureSlideAsync(snap.book, snap.chapter, snap.verse, canonical, dualTrans);
      if (slide) {
        s.previewSlide = slide;
        if (!options.forceLive) {
          engine.enqueueSuggestion(slide);
        }
      }
    }

    store.customVerses = bibleStore.getCustomVerses();
    const fallbackUsed = Boolean(slide?.subtitle && /Fallback\s+for/i.test(slide.subtitle));
    return { translation: canonical, slide, fallbackUsed };
  }

  function isNavDebounced(key: string): boolean {
    const now = Date.now();
    if (lastVoiceNav.key === key && now - lastVoiceNav.atMs < 900) {
      return true;
    }
    lastVoiceNav = { key, atMs: now };
    return false;
  }

  async function executeResolvedCustomCueAction(
    resolved: ResolvedCustomCueAction,
    meta: {
      cueLabel: string;
      matchedPhrase: string;
      spokenText: string;
      activeChannel?: AudioChannelRole;
      forceLive: boolean;
      isInterim?: boolean;
      skipDebounce?: boolean;
    }
  ): Promise<{ handled: boolean; intent?: string; slide?: ProjectionSlide | null; isScripture?: boolean }> {
    const store = engine.getStore();
    const s = store.serviceState;
    const channel = meta.activeChannel || s.activeChannel;
    const dualTrans = getDualTranslation();
    const activeTrans = getActiveScriptureTranslation();
    const anchor = resolveScriptureAnchor(s);
    const anchorTrans =
      s.liveSlide.type === 'scripture' && s.liveSlide.scriptureMatchKind !== 'paraphrase'
        ? activeTrans
        : getPrimaryTranslation();

    const debounceKey = `custom:${resolved.type}:${resolved.translationCode || ''}:${resolved.book || ''}:${resolved.chapter || ''}:${resolved.verse || ''}:${resolved.serviceStage || ''}:${resolved.listeningMode || ''}`;
    if (!meta.skipDebounce && isNavDebounced(debounceKey)) {
      return {
        handled: true,
        isScripture:
          resolved.type === 'switch_translation' ||
          resolved.type === 'project_scripture' ||
          resolved.type.startsWith('scripture_'),
      };
    }

    switch (resolved.type) {
      case 'switch_translation': {
        if (!resolved.translationCode) return { handled: false };
        const switched = await switchBibleTranslation(resolved.translationCode, {
          forceLive: meta.forceLive,
          updatePrimary: true,
        });
        if (!switched) return { handled: false };
        return {
          handled: true,
          slide: switched.slide,
          isScripture: true,
          intent: `Custom Cue → ${switched.translation} ("${meta.matchedPhrase}")`,
        };
      }

      case 'select_bible_book': {
        if (!resolved.book) return { handled: false };
        const customCueTrans = cueManagerStore.resolveCustomTranslationInUtterance(meta.spokenText);
        const targetTrans = resolved.translationCode || customCueTrans || getPrimaryTranslation();
        if (customCueTrans || resolved.translationCode) {
          s.primaryTranslation = targetTrans;
        }
        // Check if the spoken utterance also contains a chapter/verse once normalized (e.g. "josh wa chapter 1 verse 8")
        const normSpoken = cueManagerStore.normalizeSpokenTextWithCustomCues(meta.spokenText).text;
        const fullRef =
          bibleStore.parseSpokenReference(normSpoken) ||
          bibleStore.parseSpokenReference(`${resolved.book} ${normSpoken}`);
        const targetBook = fullRef?.book || resolved.book;
        const targetChapter = fullRef?.chapter || 1;
        const targetVerse = fullRef?.verse || 1;
        const slide = await buildScriptureSlideAsync(
          targetBook,
          targetChapter,
          targetVerse,
          targetTrans,
          dualTrans
        );
        if (!slide) return { handled: false };
        slide.scriptureMatchKind = 'reference';
        slide.similarityScore = 1.0;
        const nowIso = new Date().toISOString();
        const refSnap = {
          book: targetBook,
          chapter: targetChapter,
          verse: targetVerse,
          translation: targetTrans,
          timestamp: nowIso,
        };
        s.activeScriptureAnchor = refSnap;
        s.lastDisplayedScripture = refSnap;
        engine.proposeStageTransition('Scripture reading', 0.9, channel, null);
        engine.applySlideToPreviewOrLive(slide, meta.forceLive);
        store.customVerses = bibleStore.getCustomVerses();
        return {
          handled: true,
          slide,
          isScripture: true,
          intent: `Custom Cue: Book → ${targetBook} (${slide.title} · ${targetTrans})`,
        };
      }

      case 'project_scripture': {
        if (!resolved.book || !resolved.chapter || !resolved.verse) return { handled: false };
        const targetTrans = resolved.translationCode || getPrimaryTranslation();
        if (resolved.translationCode) {
          s.primaryTranslation = resolved.translationCode;
        }
        const slide = await buildScriptureSlideAsync(
          resolved.book,
          resolved.chapter,
          resolved.verse,
          targetTrans,
          dualTrans
        );
        if (!slide) return { handled: false };
        slide.scriptureMatchKind = 'reference';
        slide.similarityScore = 1.0;
        engine.applySlideToPreviewOrLive(slide, meta.forceLive);
        store.customVerses = bibleStore.getCustomVerses();
        return {
          handled: true,
          slide,
          isScripture: true,
          intent: `Custom Cue: ${slide.title} (${targetTrans})`,
        };
      }

      case 'scripture_next_verse':
      case 'scripture_prev_verse':
      case 'scripture_next_chapter':
      case 'scripture_prev_chapter':
      case 'scripture_jump_chapter':
      case 'scripture_jump_verse':
      case 'scripture_restore_last':
      case 'scripture_prev_passage': {
        let targetRec = null;
        let targetTrans = anchorTrans;
        if (resolved.type === 'scripture_next_verse' && anchor) {
          targetRec = await bibleStore.lookupAdjacentVerseVerified(
            anchor.book,
            anchor.chapter,
            anchor.verse,
            1,
            targetTrans
          );
        } else if (resolved.type === 'scripture_prev_verse') {
          if (anchor) {
            targetRec = await bibleStore.lookupAdjacentVerseVerified(
              anchor.book,
              anchor.chapter,
              anchor.verse,
              -1,
              targetTrans
            );
          } else if (s.lastDisplayedScripture) {
            const snap = s.lastDisplayedScripture;
            targetTrans = snap.translation || activeTrans;
            targetRec = await bibleStore.lookupVerseVerified(
              snap.book,
              snap.chapter,
              snap.verse,
              targetTrans
            );
          }
        } else if (resolved.type === 'scripture_next_chapter' && anchor) {
          targetRec = await bibleStore.lookupVerseVerified(
            anchor.book,
            anchor.chapter + 1,
            1,
            targetTrans
          );
        } else if (resolved.type === 'scripture_prev_chapter' && anchor && anchor.chapter > 1) {
          targetRec = await bibleStore.lookupVerseVerified(
            anchor.book,
            anchor.chapter - 1,
            1,
            targetTrans
          );
        } else if (resolved.type === 'scripture_jump_chapter' && anchor && resolved.chapter) {
          targetRec = await bibleStore.lookupVerseVerified(
            anchor.book,
            resolved.chapter,
            1,
            targetTrans
          );
        } else if (resolved.type === 'scripture_jump_verse' && anchor && resolved.verse) {
          targetRec = await bibleStore.lookupVerseVerified(
            anchor.book,
            anchor.chapter,
            resolved.verse,
            targetTrans
          );
        } else if (resolved.type === 'scripture_restore_last') {
          const snap = s.activeScriptureAnchor || s.lastDisplayedScripture;
          if (snap) {
            targetTrans = snap.translation || targetTrans;
            targetRec = await bibleStore.lookupVerseVerified(
              snap.book,
              snap.chapter,
              snap.verse,
              targetTrans
            );
          }
        } else if (resolved.type === 'scripture_prev_passage') {
          const prev = engine.getPreviousDistinctPassage(anchor);
          if (prev) {
            targetTrans = prev.translation || targetTrans;
            targetRec = await bibleStore.lookupVerseVerified(
              prev.book,
              prev.chapter,
              prev.verse,
              targetTrans
            );
          }
        }
        if (targetRec) {
          const slide = await buildScriptureSlideAsync(
            targetRec.book,
            targetRec.chapter,
            targetRec.verse,
            targetTrans,
            dualTrans
          );
          if (slide) {
            slide.scriptureMatchKind = 'reference';
            slide.similarityScore = 1.0;
            engine.applySlideToPreviewOrLive(slide, meta.forceLive);
            if (resolved.type === 'scripture_restore_last' && meta.forceLive) {
              s.clearTextOnly = false;
              s.blackout = false;
            }
            store.customVerses = bibleStore.getCustomVerses();
            return {
              handled: true,
              slide,
              isScripture: true,
              intent: `Custom Cue: ${slide.title} ("${meta.matchedPhrase}")`,
            };
          }
        }
        return {
          handled: true,
          isScripture: true,
          intent: `Custom Cue: ${resolved.label}`,
        };
      }

      case 'stage_blackout':
        s.blackout = true;
        return { handled: true, intent: `Custom Cue: Stage Blackout ("${meta.matchedPhrase}")` };

      case 'stage_clear_text':
        s.clearTextOnly = true;
        return { handled: true, intent: `Custom Cue: Clear Text ("${meta.matchedPhrase}")` };

      case 'stage_restore':
        s.blackout = false;
        s.clearTextOnly = false;
        return { handled: true, intent: `Custom Cue: Restore Stage ("${meta.matchedPhrase}")` };

      case 'stage_lower_third_on':
        s.lowerThirdMode = true;
        return { handled: true, intent: `Custom Cue: Lower Third On` };

      case 'stage_lower_third_off':
        s.lowerThirdMode = false;
        return { handled: true, intent: `Custom Cue: Full-Screen Stage` };

      case 'stage_toggle_lower_third':
        s.lowerThirdMode = !s.lowerThirdMode;
        return {
          handled: true,
          intent: `Custom Cue: ${s.lowerThirdMode ? 'Lower Third On' : 'Full-Screen Stage'}`,
        };

      case 'stage_dual_bible_on':
      case 'stage_dual_bible_off':
      case 'stage_toggle_dual_bible': {
        s.dualTranslationEnabled =
          resolved.type === 'stage_dual_bible_on'
            ? true
            : resolved.type === 'stage_dual_bible_off'
            ? false
            : !s.dualTranslationEnabled;
        if (s.liveSlide.type === 'scripture') {
          const cur = bibleStore.parseSpokenReference(s.liveSlide.title);
          if (cur) {
            const refreshed = await buildScriptureSlideAsync(
              cur.book,
              cur.chapter,
              cur.verse,
              activeTrans,
              s.dualTranslationEnabled ? s.secondaryTranslation || 'WEB' : undefined
            );
            if (refreshed) engine.applySlideToPreviewOrLive(refreshed, true);
          }
        }
        return {
          handled: true,
          isScripture: true,
          intent: `Custom Cue: Dual Bible ${s.dualTranslationEnabled ? 'On' : 'Off'}`,
        };
      }

      case 'hymn_open': {
        if (!resolved.hymnQuery || isHymnOrSongAutoBlocked(s)) return { handled: false };
        const found = songStore.findHymnBySpokenInstruction(resolved.hymnQuery);
        if (found) {
          const idx = Math.min(
            found.song.sections.length - 1,
            Math.max(0, found.requestedSectionIndex ?? 0)
          );
          const sec = found.song.sections[idx];
          const nextSec = found.song.sections[idx + 1] || null;
          const slide = buildSongSectionSlide(
            found.song,
            sec,
            0,
            sec.lines[1] || nextSec?.lines[0] || null
          );
          s.lyricSync.songId = found.song.id;
          s.lyricSync.songTitle = found.song.title;
          s.lyricSync.sectionId = sec.id;
          s.lyricSync.sectionLabel = sec.label;
          s.lyricSync.lineIndex = 0;
          s.lyricSync.nextLineText = nextSec?.lines[0] || null;
          engine.applySlideToPreviewOrLive(slide, meta.forceLive);
          if (meta.forceLive && nextSec) {
            s.previewSlide = buildSongSectionSlide(found.song, nextSec, 0, nextSec.lines[1] || null);
          }
          return {
            handled: true,
            slide,
            intent: `Custom Cue: ${found.song.title} (${sec.label})`,
          };
        }
        return { handled: false };
      }

      case 'scripture_open_bible_mode': {
        engine.proposeStageTransition('Scripture reading', 0.96, channel, null);
        setListeningMode('sermon', `Custom Cue: ${meta.cueLabel}`, 'Scripture reading', channel);
        return {
          handled: true,
          isScripture: true,
          intent: `Custom Cue: Scripture Reading Mode`,
        };
      }

      case 'stage_take_live': {
        if (s.previewSlide) {
          engine.applySlideToPreviewOrLive(s.previewSlide, true);
          s.blackout = false;
          s.clearTextOnly = false;
          return {
            handled: true,
            slide: s.liveSlide,
            intent: `Custom Cue: Take Live (${s.liveSlide.title})`,
          };
        }
        return { handled: false };
      }

      case 'stage_next_slide':
      case 'stage_prev_slide': {
        const delta = resolved.type === 'stage_next_slide' ? 1 : -1;
        if (s.liveSlide.type === 'scripture' && anchor) {
          const adj = await bibleStore.lookupAdjacentVerseVerified(
            anchor.book,
            anchor.chapter,
            anchor.verse,
            delta,
            anchorTrans
          );
          if (adj) {
            const slide = await buildScriptureSlideAsync(
              adj.book,
              adj.chapter,
              adj.verse,
              anchorTrans,
              dualTrans
            );
            if (slide) {
              engine.applySlideToPreviewOrLive(slide, meta.forceLive);
              return { handled: true, slide, isScripture: true, intent: `Custom Cue: ${slide.title}` };
            }
          }
        } else if ((s.liveSlide.type === 'hymn' || s.liveSlide.type === 'lyric') && s.lyricSync.songId) {
          return executeResolvedCustomCueAction(
            {
              ...resolved,
              type: delta > 0 ? 'hymn_next_section' : 'hymn_prev_section',
            },
            { ...meta, skipDebounce: true }
          );
        }
        return { handled: false };
      }

      case 'hymn_next_section':
      case 'hymn_prev_section':
      case 'hymn_first_section':
      case 'hymn_last_section':
      case 'hymn_chorus':
      case 'hymn_bridge': {
        if (!s.lyricSync.songId) return { handled: false };
        const activeSong = songStore.getSongById(s.lyricSync.songId);
        if (!activeSong || activeSong.sections.length === 0) return { handled: false };
        const curIdx = Math.max(
          0,
          activeSong.sections.findIndex((sec) => sec.id === s.lyricSync.sectionId)
        );
        let targetIdx = curIdx;
        if (resolved.type === 'hymn_next_section') {
          targetIdx = Math.min(activeSong.sections.length - 1, curIdx + 1);
        } else if (resolved.type === 'hymn_prev_section') {
          targetIdx = Math.max(0, curIdx - 1);
        } else if (resolved.type === 'hymn_first_section') {
          targetIdx = 0;
        } else if (resolved.type === 'hymn_last_section') {
          targetIdx = activeSong.sections.length - 1;
        } else if (resolved.type === 'hymn_chorus') {
          const idx = activeSong.sections.findIndex(
            (sec) => sec.type === 'refrain' || sec.type === 'chorus' || /refrain|chorus/i.test(sec.label)
          );
          if (idx >= 0) targetIdx = idx;
        } else if (resolved.type === 'hymn_bridge') {
          const idx = activeSong.sections.findIndex(
            (sec) => sec.type === 'bridge' || /bridge/i.test(sec.label)
          );
          if (idx >= 0) targetIdx = idx;
        }
        const targetSec = activeSong.sections[targetIdx];
        const nextSec = activeSong.sections[targetIdx + 1] || null;
        const slide = buildSongSectionSlide(
          activeSong,
          targetSec,
          0,
          targetSec.lines[1] || nextSec?.lines[0] || null
        );
        s.lyricSync.sectionId = targetSec.id;
        s.lyricSync.sectionLabel = targetSec.label;
        s.lyricSync.lineIndex = 0;
        s.lyricSync.nextLineText = nextSec?.lines[0] || null;
        engine.applySlideToPreviewOrLive(slide, meta.forceLive);
        if (meta.forceLive && nextSec) {
          s.previewSlide = buildSongSectionSlide(activeSong, nextSec, 0, nextSec.lines[1] || null);
        }
        return {
          handled: true,
          slide,
          intent: `Custom Cue: ${activeSong.title} · ${targetSec.label}`,
        };
      }

      case 'sermon_capture_point': {
        const cleanPoint = polishGrammaticalSentence(meta.spokenText) || meta.spokenText.trim();
        if (cleanPoint.length >= 12) {
          if (!store.sermon.keyTakeaways.includes(cleanPoint)) {
            store.sermon.keyTakeaways.unshift(cleanPoint);
            if (store.sermon.keyTakeaways.length > 25) {
              store.sermon.keyTakeaways = store.sermon.keyTakeaways.slice(0, 25);
            }
          }
          store.sermon.quotes.unshift({
            id: `qt-cue-${Date.now()}`,
            text: cleanPoint,
            speaker: store.sermon.speaker || 'Pastor',
            sermonTitle: store.sermon.title || 'Live Sermon',
            contentType: 'key_point',
            confidence: 0.94,
            timestamp: new Date().toISOString(),
            status: 'pending',
          });
        }
        return {
          handled: true,
          intent: `Custom Cue: Captured Sermon Point`,
        };
      }

      case 'scripture_keyword_alias':
      case 'phonetic_rewrite': {
        return {
          handled: true,
          intent: `Normalized "${meta.matchedPhrase}" → "${resolved.rewriteTo || meta.cueLabel}"`,
        };
      }

      case 'set_listening_mode': {
        if (!resolved.listeningMode) return { handled: false };
        setListeningMode(
          resolved.listeningMode,
          `Custom Cue: ${meta.cueLabel}`,
          undefined,
          channel
        );
        return {
          handled: true,
          intent: `Custom Cue: Listening Mode → ${resolved.listeningMode}`,
        };
      }

      case 'set_service_stage': {
        if (!resolved.serviceStage) return { handled: false };
        engine.proposeStageTransition(resolved.serviceStage, 0.99, channel, null);
        if (meta.forceLive) {
          s.currentStage = resolved.serviceStage;
          s.liveSlide.themeId = themeIdForStage(resolved.serviceStage);
        }
        return {
          handled: true,
          intent: `Custom Cue: Stage → ${resolved.serviceStage}`,
        };
      }

      case 'set_autonomy_mode': {
        if (!resolved.autonomyMode) return { handled: false };
        s.autonomyMode = resolved.autonomyMode;
        return {
          handled: true,
          intent: `Custom Cue: Director Mode → ${resolved.autonomyMode}`,
        };
      }

      case 'display_banner': {
        const slide: ProjectionSlide = {
          id: `slide-custom-cue-${Date.now()}`,
          type: 'announcement',
          title: resolved.bannerTitle || meta.cueLabel,
          body: resolved.bannerBody || meta.cueLabel,
          subtitle: s.churchName || 'Custom Cue',
          themeId: themeIdForStage(s.currentStage),
          verifiedSource: `Cue Manager (${meta.cueLabel})`,
          timestamp: new Date().toISOString(),
          confidence: 0.95,
        };
        engine.applySlideToPreviewOrLive(slide, meta.forceLive);
        return {
          handled: true,
          slide,
          intent: `Custom Cue Banner: ${slide.title}`,
        };
      }

      default:
        return { handled: false };
    }
  }

  async function executeAiMatchedCustomCue(
    aiCue: NonNullable<StructuredTranscriptAnalysis['matchedCustomCue']>,
    spokenText: string,
    activeChannel: AudioChannelRole
  ): Promise<{ handled: boolean; intent?: string; slide?: ProjectionSlide | null; isScripture?: boolean }> {
    const installed = bibleStore.getTranslations();
    const installedByLower = new Map(installed.map((c) => [c.toLowerCase(), c]));
    const store = engine.getStore();
    const s = store.serviceState;
    const forceLive =
      s.autonomyMode === 'autonomous' ||
      (s.autonomyMode === 'assisted' && Boolean(s.autoStepNavInAssisted));

    const validTypes = new Set<CustomCueNativeActionType>([
      'switch_translation',
      'select_bible_book',
      'project_scripture',
      'scripture_next_verse',
      'scripture_prev_verse',
      'scripture_next_chapter',
      'scripture_prev_chapter',
      'scripture_jump_chapter',
      'scripture_jump_verse',
      'scripture_restore_last',
      'scripture_prev_passage',
      'scripture_open_bible_mode',
      'scripture_keyword_alias',
      'stage_blackout',
      'stage_clear_text',
      'stage_restore',
      'stage_take_live',
      'stage_next_slide',
      'stage_prev_slide',
      'stage_lower_third_on',
      'stage_lower_third_off',
      'stage_toggle_lower_third',
      'stage_dual_bible_on',
      'stage_dual_bible_off',
      'stage_toggle_dual_bible',
      'hymn_next_section',
      'hymn_prev_section',
      'hymn_first_section',
      'hymn_last_section',
      'hymn_chorus',
      'hymn_bridge',
      'hymn_open',
      'set_listening_mode',
      'set_service_stage',
      'set_autonomy_mode',
      'sermon_capture_point',
      'phonetic_rewrite',
      'display_banner',
    ]);

    let resolved: ResolvedCustomCueAction | null = null;
    if (aiCue.nativeActionType && validTypes.has(aiCue.nativeActionType as CustomCueNativeActionType)) {
      let transCode: string | undefined;
      if (aiCue.translationCode) {
        transCode =
          installedByLower.get(aiCue.translationCode.toLowerCase()) ||
          interpretCueActionLocally(aiCue.translationCode, aiCue.cue, installed).translationCode;
      }
      if (aiCue.nativeActionType !== 'switch_translation' || transCode) {
        resolved = {
          type: aiCue.nativeActionType as CustomCueNativeActionType,
          label: `${aiCue.nativeActionType}${transCode ? ` → ${transCode}` : ''}`,
          translationCode: transCode,
          book: aiCue.book ? bibleStore.normalizeBook(aiCue.book) || aiCue.book : undefined,
          chapter: aiCue.chapter,
          verse: aiCue.verse,
          listeningMode: aiCue.listeningMode,
          serviceStage: aiCue.serviceStage,
          autonomyMode: aiCue.autonomyMode,
          hymnQuery: aiCue.hymnQuery,
          bannerTitle: aiCue.bannerTitle,
          bannerBody: aiCue.bannerBody,
          confidence: 0.94,
          mappedBy: 'semantic-ai',
          reasoning: 'Matched & semantically resolved by dedicated Bible-detection AI',
        };
      }
    }

    if (!resolved) {
      resolved = interpretCueActionLocally(
        aiCue.rawAction || aiCue.nativeActionType || aiCue.cue,
        aiCue.cue,
        installed
      );
    }

    return executeResolvedCustomCueAction(resolved, {
      cueLabel: aiCue.cue,
      matchedPhrase: aiCue.cue,
      spokenText,
      activeChannel,
      forceLive,
    });
  }

  async function tryExecuteVoiceCue(
    text: string,
    options: { isInterim: boolean; directParsedRef: boolean; explicitHymnal: boolean; hasQuoteSignal?: boolean }
  ): Promise<{ handled: boolean; intent?: string; slide?: ProjectionSlide | null; isScripture?: boolean }> {
    const store = engine.getStore();
    const s = store.serviceState;
    const rules = store.voiceCueRules || [];
    const liveType = s.liveSlide.type;
    const context: 'scripture' | 'hymn' | 'other' =
      liveType === 'scripture'
        ? 'scripture'
        : liveType === 'hymn' || liveType === 'lyric'
        ? 'hymn'
        : 'other';
    const shouldForceLive =
      s.autonomyMode === 'autonomous' ||
      (s.autonomyMode === 'assisted' && Boolean(s.autoStepNavInAssisted));
    const dualTrans = getDualTranslation();
    const activeTrans = getActiveScriptureTranslation();
    const anchor = resolveScriptureAnchor(s);
    const anchorTrans =
      context === 'scripture' && s.liveSlide.scriptureMatchKind !== 'paraphrase'
        ? activeTrans
        : getPrimaryTranslation();

    // 0. HIGHEST PRIORITY: Active Detection Memory from Cue Manager (uploaded custom Bible book, translation & church cues)
    const customMatch = cueManagerStore.matchCustomCueInSpeech(text, {
      isInterim: options.isInterim,
      hasQuoteSignal: options.hasQuoteSignal,
    });
    if (customMatch) {
      const { entry: cueEntry, matchedPhrase } = customMatch;
      // If the utterance ALSO contains a full explicit Bible reference OR a detected Bible quotation:
      // - For switch_translation: switch primaryTranslation smoothly and let Bible detection project the exact verse!
      // - For select_bible_book: let step 2 project the exact parsed chapter:verse instead of chapter 1:1!
      if (
        (options.directParsedRef || options.hasQuoteSignal) &&
        cueEntry.resolvedAction.type === 'switch_translation' &&
        cueEntry.resolvedAction.translationCode
      ) {
        s.primaryTranslation = cueEntry.resolvedAction.translationCode;
      } else if (options.directParsedRef && cueEntry.resolvedAction.type === 'select_bible_book') {
        // Fall through cleanly so step 2 projects the exact book + chapter + verse
      } else {
        const execResult = await executeResolvedCustomCueAction(cueEntry.resolvedAction, {
          cueLabel: cueEntry.cue,
          matchedPhrase,
          spokenText: text,
          activeChannel: s.activeChannel,
          forceLive: shouldForceLive,
          isInterim: options.isInterim,
        });
        if (execResult.handled) {
          return execResult;
        }
      }
    }

    // A. Explicit spoken chapter+verse or verse jump within the anchored book/chapter
    // (e.g. after "Turn to Josh wa", preacher says "chapter 1 verse 8" or "verse 8")
    if (!options.directParsedRef && !options.explicitHymnal && context !== 'hymn' && anchor) {
      if (/\bchapters?\b/i.test(text)) {
        const anchoredChapterRef = bibleStore.parseSpokenReference(`${anchor.book} ${text}`);
        if (anchoredChapterRef && anchoredChapterRef.book === anchor.book) {
          if (
            isNavDebounced(
              `chapjump:${anchoredChapterRef.book}:${anchoredChapterRef.chapter}:${anchoredChapterRef.verse}`
            )
          ) {
            return { handled: true, isScripture: true };
          }
          const rec = await bibleStore.lookupVerseVerified(
            anchoredChapterRef.book,
            anchoredChapterRef.chapter,
            anchoredChapterRef.verse,
            anchorTrans
          );
          if (rec) {
            const slide = await buildScriptureSlideAsync(
              rec.book,
              rec.chapter,
              rec.verse,
              anchorTrans,
              dualTrans
            );
            if (slide) {
              slide.scriptureMatchKind = 'reference';
              slide.similarityScore = 1.0;
              engine.applySlideToPreviewOrLive(slide, shouldForceLive);
              store.customVerses = bibleStore.getCustomVerses();
              return {
                handled: true,
                slide,
                isScripture: true,
                intent: `Scripture Nav: ${slide.title}`,
              };
            }
          }
        }
      }
      const jumpVerse = parseSpokenVerseJump(text);
      if (jumpVerse !== null) {
        if (isNavDebounced(`jump:${anchor.book}:${anchor.chapter}:${jumpVerse}`)) {
          return { handled: true, isScripture: true };
        }
        const rec = await bibleStore.lookupVerseVerified(anchor.book, anchor.chapter, jumpVerse, anchorTrans);
        if (rec) {
          const slide = await buildScriptureSlideAsync(
            rec.book,
            rec.chapter,
            rec.verse,
            anchorTrans,
            dualTrans
          );
          if (slide) {
            slide.scriptureMatchKind = 'reference';
            slide.similarityScore = 1.0;
            engine.applySlideToPreviewOrLive(slide, shouldForceLive);
            store.customVerses = bibleStore.getCustomVerses();
            return {
              handled: true,
              slide,
              isScripture: true,
              intent: `Scripture Nav: ${slide.title} (verse ${jumpVerse})`,
            };
          }
        }
      }
    }

    // A2. Spoken Bible translation switch cue (e.g. "switch to NIV", "read it in Amplified", "back to KJV")
    if (!options.directParsedRef && !options.explicitHymnal) {
      const switchRules = rules.filter(
        (r) => r.enabled && r.action === 'scripture_switch_translation'
      );
      if (switchRules.length > 0) {
        const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
        if (!options.isInterim || wordCount >= 2) {
          const extraPrefixes = switchRules.flatMap((r) => r.phrases || []);
          const sw = parseSpokenTranslationSwitch(text, extraPrefixes);
          if (sw) {
            const alreadyOnTarget =
              s.primaryTranslation?.toLowerCase() === sw.translation.toLowerCase() &&
              (s.liveSlide.type !== 'scripture' ||
                getActiveScriptureTranslation().toLowerCase() === sw.translation.toLowerCase());
            if (alreadyOnTarget && isNavDebounced(`trans:${sw.translation}`)) {
              return { handled: true, isScripture: true };
            }
            const switched = await switchBibleTranslation(sw.translation, {
              forceLive: shouldForceLive,
              updatePrimary: true,
            });
            if (switched) {
              return {
                handled: true,
                slide: switched.slide,
                isScripture: true,
                intent: `Translation: ${switched.translation} ("${sw.matchedPhrase}")`,
              };
            }
          }
        }
      }
    }

    // B. Match customizable voice cue rules (with standalone & false-positive guards)
    const matched = matchVoiceCueRule(text, rules, context, {
      isInterim: options.isInterim,
      hasLastScripture: Boolean(anchor || s.lastDisplayedScripture),
    });
    if (!matched) return { handled: false };

    const { rule, matchedPhrase } = matched;
    const action = rule.action;

    // Projection / Stage control actions (skip on unstable interim unless final)
    if (action.startsWith('stage_')) {
      if (options.isInterim) return { handled: false };
      if (isNavDebounced(`stage:${action}`)) return { handled: true };
      if (action === 'stage_blackout') {
        s.blackout = true;
        return { handled: true, intent: `Director Cue: ${rule.label}` };
      }
      if (action === 'stage_clear_text') {
        s.clearTextOnly = true;
        return { handled: true, intent: `Director Cue: ${rule.label}` };
      }
      if (action === 'stage_restore') {
        s.blackout = false;
        s.clearTextOnly = false;
        return { handled: true, intent: `Director Cue: ${rule.label}` };
      }
      if (action === 'stage_toggle_lower_third') {
        s.lowerThirdMode = /\bfull\s+screen\b/i.test(text) ? false : !s.lowerThirdMode;
        return {
          handled: true,
          intent: `Director Cue: ${s.lowerThirdMode ? 'Lower Third On' : 'Full-Screen Stage'}`,
        };
      }
      if (action === 'stage_toggle_dual_bible') {
        s.dualTranslationEnabled = !s.dualTranslationEnabled;
        if (s.liveSlide.type === 'scripture') {
          const cur = bibleStore.parseSpokenReference(s.liveSlide.title);
          if (cur) {
            const refreshed = await buildScriptureSlideAsync(
              cur.book,
              cur.chapter,
              cur.verse,
              activeTrans,
              s.dualTranslationEnabled ? s.secondaryTranslation || 'WEB' : undefined
            );
            if (refreshed) {
              engine.applySlideToPreviewOrLive(refreshed, true);
            }
          }
        }
        return {
          handled: true,
          intent: `Director Cue: Dual Bible ${s.dualTranslationEnabled ? 'On' : 'Off'}`,
        };
      }
    }

    // Scripture navigation actions — ALWAYS anchored to the last explicit/verbatim Bible passage,
    // never to a paraphrased suggestion detected or displayed in between.
    if (action.startsWith('scripture_') && !options.directParsedRef && !options.explicitHymnal) {
      if (isNavDebounced(`sc:${action}`)) return { handled: true, isScripture: true };
      const cur = anchor;
      let targetRec = null;
      let targetTrans = anchorTrans;

      if (action === 'scripture_next_verse' && cur) {
        targetRec = await bibleStore.lookupAdjacentVerseVerified(
          cur.book,
          cur.chapter,
          cur.verse,
          1,
          targetTrans
        );
      } else if (action === 'scripture_prev_verse') {
        if (cur) {
          targetRec = await bibleStore.lookupAdjacentVerseVerified(
            cur.book,
            cur.chapter,
            cur.verse,
            -1,
            targetTrans
          );
        } else if (s.lastDisplayedScripture) {
          const snap = s.lastDisplayedScripture;
          targetTrans = snap.translation || activeTrans;
          targetRec = await bibleStore.lookupVerseVerified(snap.book, snap.chapter, snap.verse, targetTrans);
        }
      } else if (action === 'scripture_next_chapter' && cur) {
        targetRec = await bibleStore.lookupVerseVerified(cur.book, cur.chapter + 1, 1, targetTrans);
      } else if (action === 'scripture_prev_chapter' && cur && cur.chapter > 1) {
        targetRec = await bibleStore.lookupVerseVerified(cur.book, cur.chapter - 1, 1, targetTrans);
      } else if (action === 'scripture_restore_last') {
        const snap = s.activeScriptureAnchor || s.lastDisplayedScripture;
        if (snap) {
          targetTrans = snap.translation || targetTrans;
          targetRec = await bibleStore.lookupVerseVerified(snap.book, snap.chapter, snap.verse, targetTrans);
        }
      } else if (action === 'scripture_prev_passage') {
        const prev = engine.getPreviousDistinctPassage(cur);
        if (prev) {
          targetTrans = prev.translation || targetTrans;
          targetRec = await bibleStore.lookupVerseVerified(prev.book, prev.chapter, prev.verse, targetTrans);
        }
      }

      if (targetRec) {
        const slide = await buildScriptureSlideAsync(
          targetRec.book,
          targetRec.chapter,
          targetRec.verse,
          targetTrans,
          dualTrans
        );
        if (slide) {
          slide.scriptureMatchKind = 'reference';
          slide.similarityScore = 1.0;
          engine.applySlideToPreviewOrLive(slide, shouldForceLive);
          // Clear blackout/clearTextOnly if user explicitly asked to restore scripture
          if (action === 'scripture_restore_last' && shouldForceLive) {
            s.clearTextOnly = false;
            s.blackout = false;
          }
          store.customVerses = bibleStore.getCustomVerses();
          return {
            handled: true,
            slide,
            isScripture: true,
            intent: `Scripture Nav: ${slide.title} ("${matchedPhrase}")`,
          };
        }
      }
      return { handled: true, isScripture: true };
    }

    // Active hymn / song section navigation (only when hymn/lyric is live)
    if (action.startsWith('hymn_') && context === 'hymn' && s.lyricSync.songId) {
      if (options.isInterim) return { handled: false };
      if (isNavDebounced(`hy:${action}`)) return { handled: true };
      const activeSong = songStore.getSongById(s.lyricSync.songId);
      if (!activeSong || activeSong.sections.length === 0) return { handled: false };
      const curIdx = Math.max(
        0,
        activeSong.sections.findIndex((sec) => sec.id === s.lyricSync.sectionId)
      );
      let targetIdx = curIdx;
      if (action === 'hymn_next_section') {
        targetIdx = Math.min(activeSong.sections.length - 1, curIdx + 1);
      } else if (action === 'hymn_prev_section') {
        targetIdx = Math.max(0, curIdx - 1);
      } else if (action === 'hymn_first_section') {
        targetIdx = 0;
      } else if (action === 'hymn_last_section') {
        targetIdx = activeSong.sections.length - 1;
      } else if (action === 'hymn_chorus') {
        const idx = activeSong.sections.findIndex(
          (sec) => sec.type === 'refrain' || sec.type === 'chorus' || /refrain|chorus/i.test(sec.label)
        );
        if (idx >= 0) targetIdx = idx;
      } else if (action === 'hymn_bridge') {
        const idx = activeSong.sections.findIndex(
          (sec) => sec.type === 'bridge' || /bridge/i.test(sec.label)
        );
        if (idx >= 0) targetIdx = idx;
      }
      const targetSec = activeSong.sections[targetIdx];
      const nextSec = activeSong.sections[targetIdx + 1] || null;
      const slide = buildSongSectionSlide(
        activeSong,
        targetSec,
        0,
        targetSec.lines[1] || nextSec?.lines[0] || null
      );
      slide.confidence = 0.96;
      s.lyricSync.sectionId = targetSec.id;
      s.lyricSync.sectionLabel = targetSec.label;
      s.lyricSync.lineIndex = 0;
      s.lyricSync.nextLineText = nextSec?.lines[0] || null;
      const shouldProject = s.autonomyMode === 'autonomous';
      engine.applySlideToPreviewOrLive(slide, shouldProject);
      if (shouldProject && nextSec) {
        s.previewSlide = buildSongSectionSlide(activeSong, nextSec, 0, nextSec.lines[1] || null);
      }
      return {
        handled: true,
        slide,
        intent: `Hymnal Nav: ${activeSong.title} (${targetSec.label})`,
      };
    }

    return { handled: false };
  }

  function sanitizeSlideInput(raw: Partial<PreparedSlide>, base: PreparedSlide): PreparedSlide {
    const str = (v: unknown, fb: string, max = 2000) =>
      typeof v === 'string' ? v.slice(0, max) : fb;
    const num = (v: unknown, min: number, max: number, fb: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fb;
    const template: SlideTemplateType =
      raw.template === 'announcement' ||
      raw.template === 'pastor_quote' ||
      raw.template === 'photo' ||
      raw.template === 'welcome' ||
      raw.template === 'custom'
        ? raw.template
        : base.template;

    const presetKey =
      raw.presetKey === 'prayer_session' ||
      raw.presetKey === 'choir_selection' ||
      raw.presetKey === 'praise_worship' ||
      raw.presetKey === 'announcements'
        ? raw.presetKey
        : base.presetKey;

    return {
      ...base,
      name: str(raw.name, base.name, 100).trim() || base.name,
      template,
      presetKey,
      kicker: str(raw.kicker, base.kicker, 120),
      title: str(raw.title, base.title, 400),
      body: str(raw.body, base.body, 2500),
      footer: str(raw.footer, base.footer, 200),
      speakerName: str(raw.speakerName, base.speakerName, 120),
      speakerRole: str(raw.speakerRole, base.speakerRole, 120),
      themeId: str(raw.themeId, base.themeId, 100) || 'theme-broadcast-clean',
      backgroundImageUrl:
        'backgroundImageUrl' in raw
          ? isSafeMediaUrl(raw.backgroundImageUrl)
            ? raw.backgroundImageUrl
            : undefined
          : base.backgroundImageUrl,
      backgroundVideoUrl:
        'backgroundVideoUrl' in raw
          ? isSafeVideoUrl(raw.backgroundVideoUrl)
            ? raw.backgroundVideoUrl
            : undefined
          : base.backgroundVideoUrl,
      backgroundColor:
        'backgroundColor' in raw
          ? raw.backgroundColor
            ? sanitizeHexColor(raw.backgroundColor, '#0B0D11')
            : undefined
          : base.backgroundColor,
      scrimOpacity: num(raw.scrimOpacity, 0, 0.92, base.scrimOpacity),
      photoMode: raw.photoMode === 'plain' ? 'plain' : raw.photoMode === 'overlay' ? 'overlay' : base.photoMode,
      photoFit: raw.photoFit === 'contain' ? 'contain' : raw.photoFit === 'cover' ? 'cover' : base.photoFit,
      overlayPosition:
        raw.overlayPosition === 'top' ||
        raw.overlayPosition === 'center' ||
        raw.overlayPosition === 'bottom'
          ? raw.overlayPosition
          : base.overlayPosition,
      portraitUrl:
        'portraitUrl' in raw
          ? isSafeMediaUrl(raw.portraitUrl)
            ? raw.portraitUrl
            : undefined
          : base.portraitUrl,
      portraitSide:
        raw.portraitSide === 'right' ? 'right' : raw.portraitSide === 'left' ? 'left' : base.portraitSide,
      portraitFit:
        raw.portraitFit === 'contain' ? 'contain' : raw.portraitFit === 'cover' ? 'cover' : base.portraitFit,
      showLogo: typeof raw.showLogo === 'boolean' ? raw.showLogo : base.showLogo,
      logoUrl:
        'logoUrl' in raw
          ? isSafeMediaUrl(raw.logoUrl)
            ? raw.logoUrl
            : undefined
          : base.logoUrl,
      logoPosition:
        raw.logoPosition === 'top-left' ||
        raw.logoPosition === 'top-right' ||
        raw.logoPosition === 'bottom-left' ||
        raw.logoPosition === 'bottom-right'
          ? raw.logoPosition
          : base.logoPosition,
      logoSize:
        raw.logoSize === 'sm' || raw.logoSize === 'md' || raw.logoSize === 'lg'
          ? raw.logoSize
          : base.logoSize,
      showChurchName:
        typeof raw.showChurchName === 'boolean' ? raw.showChurchName : base.showChurchName,
      churchNameOverride: str(raw.churchNameOverride, base.churchNameOverride, 120),
      fontFamily:
        raw.fontFamily === 'sans' ||
        raw.fontFamily === 'serif' ||
        raw.fontFamily === 'display' ||
        raw.fontFamily === 'mono'
          ? raw.fontFamily
          : base.fontFamily,
      fontWeight:
        raw.fontWeight === 'semibold' ||
        raw.fontWeight === 'bold' ||
        raw.fontWeight === 'extrabold'
          ? raw.fontWeight
          : base.fontWeight,
      titleSizePx: num(raw.titleSizePx, 24, 240, base.titleSizePx),
      bodySizePx: num(raw.bodySizePx, 18, 180, base.bodySizePx),
      textColor: sanitizeHexColor(raw.textColor, base.textColor),
      accentColor: sanitizeHexColor(raw.accentColor, base.accentColor),
      textAlign:
        raw.textAlign === 'left' || raw.textAlign === 'center' || raw.textAlign === 'right'
          ? raw.textAlign
          : base.textAlign,
      order: num(raw.order, 0, 10000, base.order),
      updatedAt: new Date().toISOString(),
    };
  }

  function sanitizeProjectionSlide(slide: ProjectionSlide): ProjectionSlide {
    const clean: ProjectionSlide = { ...slide };
    if (clean.customSvgBackdrop) {
      if (isSafeMediaUrl(clean.customSvgBackdrop)) {
        // valid raster data URL or /api/media path
      } else {
        const sanitized = sanitizeGeneratedSvg(clean.customSvgBackdrop);
        clean.customSvgBackdrop = sanitized || undefined;
      }
    }
    if (clean.customLayout) {
      const l = { ...clean.customLayout };
      l.backgroundImageUrl = isSafeMediaUrl(l.backgroundImageUrl) ? l.backgroundImageUrl : undefined;
      l.backgroundVideoUrl = isSafeVideoUrl(l.backgroundVideoUrl) ? l.backgroundVideoUrl : undefined;
      l.logoUrl = isSafeMediaUrl(l.logoUrl) ? l.logoUrl : undefined;
      l.portraitUrl = isSafeMediaUrl(l.portraitUrl) ? l.portraitUrl : undefined;
      if (l.backgroundColor) l.backgroundColor = sanitizeHexColor(l.backgroundColor, '#0B0D11');
      if (l.textColor) l.textColor = sanitizeHexColor(l.textColor, '#F8FAFC');
      if (l.accentColor) l.accentColor = sanitizeHexColor(l.accentColor, '#D4A853');
      clean.customLayout = l;
    }
    return clean;
  }

  // Bootstrap full studio state
  router.get('/state', (_req, res) => {
    const store = engine.getStore();
    res.json({
      serviceState: engine.getState(),
      liveCaption: getActiveLiveCaption(),
      providers: createProviderRegistry(),
      selectedProviders: store.selectedProviders,
      visualThemes: getAllVisualThemes(store),
      songs: songStore.getFeaturedSongs(150),
      totalSongCount: songStore.getTotalCount(),
      hymnalEditions: songStore.getEditions(),
      uploadedHymnals: songStore.getUploadedHymnals(),
      bibleTranslations: bibleStore.getTranslations(),
      bibleCatalog: bibleStore.getTranslationCatalog(),
      bibleBooks: bibleStore.getBooks(),
      sermon: store.sermon,
      announcements: store.announcements,
      schedule: store.schedule,
      dictionary: store.dictionary,
      voiceCueRules: store.voiceCueRules || cloneDefaultVoiceCueRules(),
      customCueLibrary: cueManagerStore.getState(),
      transcripts: store.transcripts.slice(-80),
      preparedSlides: store.preparedSlides || [],
      uploadedMedia: store.uploadedMedia || [],
    });
  });

  // Real-time Server-Sent Events stream for Stage Output windows (syncs captions, slides & settings across popups/LAN)
  router.get('/stage/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const store = engine.getStore();
    stageStreamClients.add(res);
    res.write(
      `event: state\ndata: ${JSON.stringify({
        serviceState: engine.getState(),
        visualThemes: getAllVisualThemes(store),
      })}\n\n`
    );
    res.write(`event: caption\ndata: ${JSON.stringify({ liveCaption: getActiveLiveCaption() })}\n\n`);

    const keepAlive = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        clearInterval(keepAlive);
        stageStreamClients.delete(res);
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        stageStreamClients.delete(res);
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      stageStreamClients.delete(res);
    });
  });

  // Live stage caption relay endpoints (in-memory only, zero disk persistence)
  router.get('/director/caption', (_req, res) => {
    res.json({ liveCaption: getActiveLiveCaption() });
  });

  router.post('/director/caption', (req, res) => {
    const body = (req.body || {}) as { text?: unknown; isInterim?: unknown };
    if (body.text === null || body.text === undefined || body.text === '') {
      setLiveCaption(null);
      res.json({ ok: true, liveCaption: null });
      return;
    }
    if (typeof body.text !== 'string') {
      res.status(400).json({ error: 'Caption text must be a string or null' });
      return;
    }
    setLiveCaption({ text: body.text, isInterim: Boolean(body.isInterim) });
    res.json({ ok: true, liveCaption: getActiveLiveCaption() });
  });

  // Update engine mode, autonomy mode, provider registry, or church settings
  router.patch('/settings', (req, res) => {
    const store = engine.getStore();
    const {
      autonomyMode,
      engineMode,
      activeChannel,
      currentStage,
      targetProjectionLanguage,
      primaryTranslation,
      secondaryTranslation,
      dualTranslationEnabled,
      blackout,
      clearTextOnly,
      lowerThirdMode,
      minimumQuoteDurationSec,
      autoProjectVerbatimQuotes,
      leadTimeMs,
      churchName,
      churchLogoUrl,
      liveLogoOverlay,
      serviceTitle,
      selectedProviders,
      sermonTitle,
      sermonSpeaker,
      unfreezeBehavior,
      autoStepNavInAssisted,
      stageTypography,
      autoThemeEnabled,
      universalThemeId,
      universalThemeManualOverride,
      backgroundMotionSpeed,
      backgroundMotionPaused,
      activeListeningMode,
      autoModeSwitchingEnabled,
      sermonModeManual,
      autoDetectTranslation,
      clearScriptureAnchor,
      lastAutoTranslationNote,
      autoKeyPointBroadcastEnabled,
      keyPointBroadcastIntervalMin,
      keyPointBroadcastTarget,
      showLiveTranscriptionOnStage,
      liveTranscriptionPosition,
      liveTranscriptionFontScale,
      autoBroadcastAnnouncements,
      announcementBroadcastIntervalMin,
      paraphraseAutoThreshold,
      backgroundVerificationEnabled,
      contextualCorrectionEnabled,
      primaryOfflineSttModelId,
      secondaryOfflineSttModelId,
      scriptureLocked,
      activeHymnLocked,
      autoScripturePaused,
      agent3IntervalMin,
      announcementPolicy,
      autoGenerateVisualsEnabled,
    } = req.body as {
      autonomyMode?: AutonomyMode;
      engineMode?: AIEngineMode;
      activeChannel?: AudioChannelRole;
      currentStage?: ServiceStage;
      targetProjectionLanguage?: string;
      primaryTranslation?: string;
      secondaryTranslation?: string;
      dualTranslationEnabled?: boolean;
      blackout?: boolean;
      clearTextOnly?: boolean;
      lowerThirdMode?: boolean;
      minimumQuoteDurationSec?: number;
      autoProjectVerbatimQuotes?: boolean;
      autoStepNavInAssisted?: boolean;
      stageTypography?: Partial<StageTypographySettings>;
      autoThemeEnabled?: boolean;
      universalThemeId?: string | null;
      universalThemeManualOverride?: boolean;
      backgroundMotionSpeed?: number;
      backgroundMotionPaused?: boolean;
      activeListeningMode?: ListeningMode;
      autoModeSwitchingEnabled?: boolean;
      sermonModeManual?: SermonModeOverride;
      autoDetectTranslation?: boolean;
      clearScriptureAnchor?: boolean;
      lastAutoTranslationNote?: string | null;
      autoKeyPointBroadcastEnabled?: boolean;
      keyPointBroadcastIntervalMin?: number;
      keyPointBroadcastTarget?: 'live' | 'suggestion';
      showLiveTranscriptionOnStage?: boolean;
      liveTranscriptionPosition?: 'bottom' | 'top';
      liveTranscriptionFontScale?: number;
      autoBroadcastAnnouncements?: boolean;
      announcementBroadcastIntervalMin?: number;
      leadTimeMs?: number;
      churchName?: string;
      churchLogoUrl?: string | null;
      liveLogoOverlay?: Partial<LiveLogoOverlayConfig>;
      serviceTitle?: string;
      selectedProviders?: Partial<Record<IntelligenceCategory, string>>;
      sermonTitle?: string;
      sermonSpeaker?: string;
      unfreezeBehavior?: 'keep_and_resume' | 'push_prepared' | 'restore_latest';
      paraphraseAutoThreshold?: number;
      backgroundVerificationEnabled?: boolean;
      contextualCorrectionEnabled?: boolean;
      primaryOfflineSttModelId?: string;
      secondaryOfflineSttModelId?: string;
      scriptureLocked?: boolean;
      activeHymnLocked?: boolean;
      autoScripturePaused?: boolean;
      agent3IntervalMin?: 0 | 3 | 5 | 10;
      announcementPolicy?: AnnouncementAutomationPolicy;
      autoGenerateVisualsEnabled?: boolean;
    };

    const s = store.serviceState;
    const wasSermonMode = computeSermonModeActive(s);
    if (autonomyMode) s.autonomyMode = autonomyMode;
    if (engineMode) s.engineMode = engineMode;
    if (activeChannel) s.activeChannel = activeChannel;
    if (currentStage) engine.proposeStageTransition(currentStage, 0.99, s.activeChannel, null);
    if (targetProjectionLanguage) s.targetProjectionLanguage = targetProjectionLanguage;
    if (primaryTranslation) {
      const canon = canonicalizeTranslation(primaryTranslation);
      if (canon) {
        const changedTrans = canon.toLowerCase() !== (s.primaryTranslation || '').toLowerCase();
        s.primaryTranslation = canon;
        s.lastAutoTranslationNote = null;
        if (changedTrans && s.liveSlide?.type === 'scripture') {
          void switchBibleTranslation(canon, { forceLive: true, updatePrimary: false }).then(() => {
            liveTickVersion++;
            notifyStageStateChanged();
          }).catch(() => {});
        }
      }
    }
    if (secondaryTranslation) {
      const canon = canonicalizeTranslation(secondaryTranslation);
      if (canon) s.secondaryTranslation = canon;
    }
    if (typeof dualTranslationEnabled === 'boolean') s.dualTranslationEnabled = dualTranslationEnabled;
    if (typeof paraphraseAutoThreshold === 'number' && Number.isFinite(paraphraseAutoThreshold)) {
      s.paraphraseAutoThreshold = Math.round(Math.max(0.65, Math.min(0.95, paraphraseAutoThreshold)) * 100) / 100;
      liveTickVersion++;
    }
    if (typeof backgroundVerificationEnabled === 'boolean') {
      s.backgroundVerificationEnabled = backgroundVerificationEnabled;
      transcriptManager.setConfig({ backgroundVerificationActive: backgroundVerificationEnabled });
      liveTickVersion++;
    }
    if (typeof contextualCorrectionEnabled === 'boolean') {
      s.contextualCorrectionEnabled = contextualCorrectionEnabled;
      transcriptManager.setConfig({ contextualCorrectionActive: contextualCorrectionEnabled });
      liveTickVersion++;
    }
    if (typeof primaryOfflineSttModelId === 'string' && primaryOfflineSttModelId.trim()) {
      s.primaryOfflineSttModelId = primaryOfflineSttModelId.trim().slice(0, 80);
      transcriptManager.setConfig({ primaryEngine: s.primaryOfflineSttModelId });
    }
    if (typeof secondaryOfflineSttModelId === 'string' && secondaryOfflineSttModelId.trim()) {
      s.secondaryOfflineSttModelId = secondaryOfflineSttModelId.trim().slice(0, 80);
      transcriptManager.setConfig({ standbyEngine: s.secondaryOfflineSttModelId });
    }
    if (typeof scriptureLocked === 'boolean') {
      s.scriptureLocked = scriptureLocked;
      liveTickVersion++;
    }
    if (typeof activeHymnLocked === 'boolean') {
      if (!activeHymnLocked) {
        unlockActiveHymn();
      } else {
        s.activeHymnLocked = true;
        liveTickVersion++;
      }
    }
    if (typeof autoScripturePaused === 'boolean') {
      s.autoScripturePaused = autoScripturePaused;
      liveTickVersion++;
    }
    if (agent3IntervalMin === 0 || agent3IntervalMin === 3 || agent3IntervalMin === 5 || agent3IntervalMin === 10) {
      s.agent3IntervalMin = agent3IntervalMin;
      agentEventBus.updateAgent('agent3_sermon', {
        detail: agent3IntervalMin === 0 ? 'Manual only' : `Scheduled every ${agent3IntervalMin} min`,
        nextRunAt: agent3IntervalMin > 0 ? new Date(Date.now() + agent3IntervalMin * 60_000).toISOString() : null,
      });
      liveTickVersion++;
    }
    if (
      announcementPolicy === 'detection_only' ||
      announcementPolicy === 'approval_required' ||
      announcementPolicy === 'approved_auto_project' ||
      announcementPolicy === 'scheduled_auto_display'
    ) {
      s.announcementPolicy = announcementPolicy;
      liveTickVersion++;
    }
    if (typeof autoGenerateVisualsEnabled === 'boolean') {
      s.autoGenerateVisualsEnabled = autoGenerateVisualsEnabled;
    }
    if (typeof blackout === 'boolean') s.blackout = blackout;
    if (typeof clearTextOnly === 'boolean') s.clearTextOnly = clearTextOnly;
    if (typeof lowerThirdMode === 'boolean') s.lowerThirdMode = lowerThirdMode;
    if (typeof minimumQuoteDurationSec === 'number') s.minimumQuoteDurationSec = minimumQuoteDurationSec;
    if (typeof autoProjectVerbatimQuotes === 'boolean') s.autoProjectVerbatimQuotes = autoProjectVerbatimQuotes;
    if (typeof autoStepNavInAssisted === 'boolean') s.autoStepNavInAssisted = autoStepNavInAssisted;
    if (typeof autoThemeEnabled === 'boolean') s.autoThemeEnabled = autoThemeEnabled;
    if (typeof universalThemeManualOverride === 'boolean') {
      s.universalThemeManualOverride = universalThemeManualOverride;
    }
    if (typeof backgroundMotionSpeed === 'number' && Number.isFinite(backgroundMotionSpeed)) {
      s.backgroundMotionSpeed = Math.min(2.5, Math.max(0.25, Math.round(backgroundMotionSpeed * 20) / 20));
    }
    if (typeof backgroundMotionPaused === 'boolean') {
      s.backgroundMotionPaused = backgroundMotionPaused;
    }
    if (typeof autoModeSwitchingEnabled === 'boolean') {
      s.autoModeSwitchingEnabled = autoModeSwitchingEnabled;
    }
    if (sermonModeManual === 'auto' || sermonModeManual === 'on' || sermonModeManual === 'off') {
      s.sermonModeManual = sermonModeManual;
      if (sermonModeManual === 'on') unlockActiveHymn();
      liveTickVersion++;
    }
    if (typeof autoDetectTranslation === 'boolean') {
      s.autoDetectTranslation = autoDetectTranslation;
    }
    if (clearScriptureAnchor === true) {
      s.activeScriptureAnchor = null;
      s.lastDisplayedScripture = null;
      liveTickVersion++;
    }
    if (lastAutoTranslationNote === null) {
      s.lastAutoTranslationNote = null;
    }
    const validListeningModes: ListeningMode[] = ['auto', 'sermon', 'prayer', 'song', 'hymn', 'announcements'];
    if (activeListeningMode && validListeningModes.includes(activeListeningMode)) {
      if (activeListeningMode !== s.activeListeningMode) {
        // Manual mode switch always releases the active hymn lock
        unlockActiveHymn();
      }
      // Selecting a non-music mode clears stale hymnal context & singing detection immediately
      if (
        activeListeningMode === 'announcements' ||
        activeListeningMode === 'prayer' ||
        activeListeningMode === 'sermon'
      ) {
        lastSpokenHymnalContext = { edition: null, atMs: 0 };
        s.singingDetected = false;
        nonSingingProseStreak = 0;
      }
      // Selecting a non-sermon mode explicitly suppresses Sermon Mode even if sermonModeManual was previously 'on'
      if (
        (activeListeningMode === 'prayer' ||
          activeListeningMode === 'song' ||
          activeListeningMode === 'hymn' ||
          activeListeningMode === 'announcements') &&
        s.sermonModeManual === 'on'
      ) {
        s.sermonModeManual = 'auto';
      }
      setListeningMode(
        activeListeningMode,
        activeListeningMode === 'auto' ? 'Automatic service detection' : 'Selected by operator'
      );
    }
    const nowSermonMode = computeSermonModeActive(s);
    s.sermonModeActive = nowSermonMode;
    handleSermonModeBoundaryTransition(wasSermonMode, nowSermonMode);
    if (typeof autoKeyPointBroadcastEnabled === 'boolean') {
      s.autoKeyPointBroadcastEnabled = autoKeyPointBroadcastEnabled;
      if (autoKeyPointBroadcastEnabled && !s.nextKeyPointBroadcastAt) {
        const iv = Math.min(10, Math.max(1, Number(s.keyPointBroadcastIntervalMin) || 5));
        const baseMs = s.lastKeyPointBroadcastAt ? Date.parse(s.lastKeyPointBroadcastAt) : Date.now();
        s.nextKeyPointBroadcastAt = new Date((Number.isFinite(baseMs) ? baseMs : Date.now()) + iv * 60_000).toISOString();
      } else if (!autoKeyPointBroadcastEnabled) {
        s.nextKeyPointBroadcastAt = null;
      }
    }
    if (typeof keyPointBroadcastIntervalMin === 'number' && Number.isFinite(keyPointBroadcastIntervalMin)) {
      const iv = Math.min(10, Math.max(1, Math.round(keyPointBroadcastIntervalMin)));
      s.keyPointBroadcastIntervalMin = iv;
      if (s.autoKeyPointBroadcastEnabled) {
        const baseMs = s.lastKeyPointBroadcastAt ? Date.parse(s.lastKeyPointBroadcastAt) : Date.now();
        s.nextKeyPointBroadcastAt = new Date((Number.isFinite(baseMs) ? baseMs : Date.now()) + iv * 60_000).toISOString();
      }
    }
    if (keyPointBroadcastTarget === 'live' || keyPointBroadcastTarget === 'suggestion') {
      s.keyPointBroadcastTarget = keyPointBroadcastTarget;
    }
    if (typeof showLiveTranscriptionOnStage === 'boolean') {
      s.showLiveTranscriptionOnStage = showLiveTranscriptionOnStage;
    }
    if (liveTranscriptionPosition === 'top' || liveTranscriptionPosition === 'bottom') {
      s.liveTranscriptionPosition = liveTranscriptionPosition;
    }
    if (typeof liveTranscriptionFontScale === 'number' && Number.isFinite(liveTranscriptionFontScale)) {
      s.liveTranscriptionFontScale = Math.min(2, Math.max(0.6, Math.round(liveTranscriptionFontScale * 100) / 100));
    }
    if (typeof autoBroadcastAnnouncements === 'boolean') {
      s.autoBroadcastAnnouncements = autoBroadcastAnnouncements;
    }
    if (typeof announcementBroadcastIntervalMin === 'number' && Number.isFinite(announcementBroadcastIntervalMin)) {
      s.announcementBroadcastIntervalMin = Math.min(30, Math.max(5, Math.round(announcementBroadcastIntervalMin)));
    }
    if (universalThemeId !== undefined) {
      if (universalThemeId === null || universalThemeId === '') {
        engine.setUniversalTheme(null, false);
      } else if (typeof universalThemeId === 'string' && themeExists(store, universalThemeId)) {
        engine.setUniversalTheme(
          universalThemeId,
          typeof universalThemeManualOverride === 'boolean' ? universalThemeManualOverride : true
        );
      }
    }
    if (stageTypography && typeof stageTypography === 'object') {
      const prev = { ...DEFAULT_STAGE_TYPOGRAPHY, ...(s.stageTypography || {}) };
      const clampNum = (v: unknown, min: number, max: number, fb: number) =>
        typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fb;
      s.stageTypography = {
        ...prev,
        fontSizeMode: stageTypography.fontSizeMode === 'custom' ? 'custom' : stageTypography.fontSizeMode === 'auto' ? 'auto' : prev.fontSizeMode,
        fontSizeScale: clampNum(stageTypography.fontSizeScale, 0.55, 2.2, prev.fontSizeScale),
        customFontSizePx: clampNum(stageTypography.customFontSizePx, 28, 220, prev.customFontSizePx),
        fontWeight:
          stageTypography.fontWeight === 'semibold' ||
          stageTypography.fontWeight === 'bold' ||
          stageTypography.fontWeight === 'extrabold'
            ? stageTypography.fontWeight
            : prev.fontWeight,
        fontFamily:
          stageTypography.fontFamily === 'auto' ||
          stageTypography.fontFamily === 'sans' ||
          stageTypography.fontFamily === 'serif'
            ? stageTypography.fontFamily
            : prev.fontFamily,
        textAlign: stageTypography.textAlign === 'left' || stageTypography.textAlign === 'center' ? stageTypography.textAlign : prev.textAlign,
        textTransform:
          stageTypography.textTransform === 'uppercase' || stageTypography.textTransform === 'none'
            ? stageTypography.textTransform
            : prev.textTransform,
        textShadow:
          stageTypography.textShadow === 'none' ||
          stageTypography.textShadow === 'soft' ||
          stageTypography.textShadow === 'strong'
            ? stageTypography.textShadow
            : prev.textShadow,
        lineHeight: clampNum(stageTypography.lineHeight, 1.0, 1.65, prev.lineHeight),
        referenceScale: clampNum(stageTypography.referenceScale, 0.7, 1.8, prev.referenceScale),
        paddingPercent: clampNum(stageTypography.paddingPercent, 2, 10, prev.paddingPercent),
        showTopHeader:
          typeof stageTypography.showTopHeader === 'boolean'
            ? stageTypography.showTopHeader
            : prev.showTopHeader,
        autoOpenOnExternalDisplay:
          typeof stageTypography.autoOpenOnExternalDisplay === 'boolean'
            ? stageTypography.autoOpenOnExternalDisplay
            : prev.autoOpenOnExternalDisplay,
        preferredDisplayId:
          'preferredDisplayId' in stageTypography
            ? typeof stageTypography.preferredDisplayId === 'string' && stageTypography.preferredDisplayId.trim()
              ? stageTypography.preferredDisplayId.trim()
              : null
            : prev.preferredDisplayId,
      };
    }
    if (typeof leadTimeMs === 'number') s.lyricSync.leadTimeMs = leadTimeMs;
    if (churchName) s.churchName = churchName;
    if (churchLogoUrl !== undefined) {
      if (churchLogoUrl === null || churchLogoUrl === '') {
        s.churchLogoUrl = null;
      } else if (isSafeMediaUrl(churchLogoUrl)) {
        s.churchLogoUrl = churchLogoUrl;
      }
    }
    if (liveLogoOverlay && typeof liveLogoOverlay === 'object') {
      s.liveLogoOverlay = sanitizeLiveLogoOverlay(liveLogoOverlay, s.liveLogoOverlay);
    }
    if (serviceTitle) s.serviceTitle = serviceTitle;
    if (selectedProviders) {
      const normalizedPatch = { ...selectedProviders };
      if (normalizedPatch.live_audio && !normalizedPatch.transcription) {
        normalizedPatch.transcription = normalizedPatch.live_audio;
      } else if (normalizedPatch.transcription && !normalizedPatch.live_audio) {
        normalizedPatch.live_audio = normalizedPatch.transcription;
      }
      store.selectedProviders = { ...store.selectedProviders, ...normalizedPatch };
      if (normalizedPatch.live_audio) {
        agentEventBus.updateAgent('agent1_transcription', {
          activeProvider: normalizedPatch.live_audio,
          detail: `Listening & transcription model: ${normalizedPatch.live_audio}`,
        });
      }
      if (normalizedPatch.scripture_reasoning) {
        agentEventBus.updateAgent('agent2_scripture', {
          activeProvider: normalizedPatch.scripture_reasoning,
        });
      }
      if (normalizedPatch.sermon_intelligence) {
        agentEventBus.updateAgent('agent3_sermon', {
          activeProvider: normalizedPatch.sermon_intelligence,
        });
      }
    }
    if (sermonTitle) store.sermon.title = sermonTitle;
    if (sermonSpeaker) store.sermon.speaker = sermonSpeaker;
    if (
      unfreezeBehavior === 'keep_and_resume' ||
      unfreezeBehavior === 'push_prepared' ||
      unfreezeBehavior === 'restore_latest'
    ) {
      s.unfreezeBehavior = unfreezeBehavior;
    }

    s.sermonModeActive = computeSermonModeActive(s);
    engine.persist();
    notifyStageStateChanged();
    if (typeof showLiveTranscriptionOnStage === 'boolean' && !showLiveTranscriptionOnStage) {
      broadcastStageEvent('caption', { liveCaption: null });
    } else if (typeof showLiveTranscriptionOnStage === 'boolean' && showLiveTranscriptionOnStage) {
      broadcastStageEvent('caption', { liveCaption: getActiveLiveCaption() });
    }
    res.json({ serviceState: s, selectedProviders: store.selectedProviders, sermon: store.sermon });
  });

  // Safe read-only .env status summary (NEVER returns secret API key values)
  router.get('/settings/env-status', (_req, res) => {
    res.json(getEnvStatusSummary());
  });

  // Hot-reload allowlisted variables from local .env without restarting
  router.post('/settings/reload-env', (_req, res) => {
    const result = reloadAiEnv();
    universalAiVault.syncHighestPriorityKeysToRuntime();
    res.json({
      ...result,
      providers: createProviderRegistry(),
      envStatus: getEnvStatusSummary(),
    });
  });

  // Switch active Bible translation (updates primaryTranslation and refreshes live/preview scripture)
  router.post('/scripture/switch-translation', async (req, res) => {
    const { translation, target, updatePrimary } = req.body as {
      translation?: string;
      target?: 'live' | 'preview';
      updatePrimary?: boolean;
    };
    const canonical = canonicalizeTranslation(translation);
    if (!canonical) {
      res.status(400).json({ error: 'Unsupported or unknown Bible translation code.' });
      return;
    }
    const result = await switchBibleTranslation(canonical, {
      forceLive: target !== 'preview',
      target,
      updatePrimary: updatePrimary !== false,
    });
    if (!result) {
      res.status(404).json({ error: 'Could not switch Bible translation.' });
      return;
    }
    engine.persist();
    notifyStageStateChanged();
    res.json({
      serviceState: engine.getState(),
      translation: result.translation,
      fallbackUsed: result.fallbackUsed,
    });
  });

  // Freeze & Unfreeze Live Sanctuary Display (locks visible stage output while AI/transcription/prep continue uninterrupted)
  router.post('/display/freeze', (_req, res) => {
    const state = engine.freezeDisplay();
    liveTickVersion++;
    notifyStageStateChanged();
    res.json({ ok: true, serviceState: state });
  });

  router.post('/display/unfreeze', (req, res) => {
    const rawBehavior = (req.body as { behavior?: unknown } | undefined)?.behavior;
    const behavior: UnfreezeBehavior | undefined =
      rawBehavior === 'keep_and_resume' ||
      rawBehavior === 'push_prepared' ||
      rawBehavior === 'restore_latest'
        ? rawBehavior
        : undefined;
    const state = engine.unfreezeDisplay(behavior);
    liveTickVersion++;
    notifyStageStateChanged();
    res.json({ ok: true, serviceState: state });
  });

  // Instant synchronous adjacent verse stepping for Live Output Next Verse / Prev Verse (<1ms)
  // Supports both plain { delta: 1 | -1 } and coalesced direct target { book, chapter, verse, translation }
  router.post('/scripture/step', (req, res) => {
    const {
      delta,
      translation,
      book: directBook,
      chapter: directChapter,
      verse: directVerse,
    } = (req.body || {}) as {
      delta?: number;
      translation?: string;
      book?: string;
      chapter?: number;
      verse?: number;
    };
    const step = delta === -1 || (typeof delta === 'number' && delta < 0) ? -1 : 1;
    const s = engine.getState();

    const activeSlideForRef = s.displayFrozen
      ? s.previewSlide.type === 'scripture'
        ? s.previewSlide
        : s.liveSlide
      : s.liveSlide;

    const cur =
      (activeSlideForRef.type === 'scripture'
        ? bibleStore.parseSpokenReference(activeSlideForRef.title)
        : null) || resolveScriptureAnchor(s);

    const requestedTrans =
      canonicalizeTranslation(translation) ||
      (activeSlideForRef.type === 'scripture'
        ? getActiveScriptureTranslation()
        : s.activeScriptureAnchor?.translation || getPrimaryTranslation());
    const dualTrans = getDualTranslation();

    let targetVerse: { book: string; chapter: number; verse: number; text: string; translation: string } | null = null;
    let atBoundary = false;
    let boundaryMessage: string | undefined;

    // Fast path: client already coalesced rapid clicks to an exact book/chapter/verse
    if (
      typeof directBook === 'string' &&
      directBook.trim() &&
      typeof directChapter === 'number' &&
      Number.isFinite(directChapter) &&
      directChapter >= 1 &&
      typeof directVerse === 'number' &&
      Number.isFinite(directVerse) &&
      directVerse >= 1
    ) {
      targetVerse = bibleStore.lookupVerse(
        directBook.trim(),
        Math.round(directChapter),
        Math.round(directVerse),
        requestedTrans
      );
    }

    if (!targetVerse) {
      if (!cur) {
        res.status(400).json({
          error: 'No active Bible passage anchor is available to step from.',
        });
        return;
      }
      const stepRes = bibleStore.lookupAdjacentVerseWithBoundary(
        cur.book,
        cur.chapter,
        cur.verse,
        step,
        requestedTrans
      );
      targetVerse = stepRes.verse;
      atBoundary = Boolean(stepRes.atBoundary);
      boundaryMessage = stepRes.boundaryMessage;
    }

    if (!targetVerse) {
      res.json({
        ok: true,
        atBoundary: true,
        boundaryMessage: cur
          ? step > 0
            ? `Reached the end of ${cur.book} (${cur.chapter}:${cur.verse}).`
            : `Already at the start of ${cur.book} (${cur.chapter}:${cur.verse}).`
          : 'Reached scripture boundary.',
        serviceState: s,
      });
      return;
    }

    const buildSlideDirect = (
      primary: { book: string; chapter: number; verse: number; text: string; translation: string },
      idSuffix: string
    ): ProjectionSlide => {
      let secondaryBody: string | undefined;
      let subtitle = `${primary.book} ${primary.chapter}:${primary.verse} · ${primary.translation}`;
      if (
        dualTrans &&
        dualTrans.toLowerCase() !== primary.translation.toLowerCase() &&
        !primary.translation.toLowerCase().startsWith(`${dualTrans.toLowerCase()} (`)
      ) {
        const secondary = bibleStore.lookupVerse(primary.book, primary.chapter, primary.verse, dualTrans);
        if (secondary) {
          secondaryBody = secondary.text;
          subtitle = `${primary.book} ${primary.chapter}:${primary.verse} · ${primary.translation} / ${secondary.translation}`;
        }
      }
      return {
        id: `slide-scripture-${primary.book.toLowerCase().replace(/\s+/g, '')}-${primary.chapter}-${primary.verse}-${Date.now()}-${idSuffix}`,
        type: 'scripture',
        title: `${primary.book} ${primary.chapter}:${primary.verse}`,
        body: primary.text,
        secondaryBody,
        subtitle,
        verifiedSource: `Verified Bible Store (${primary.translation})`,
        themeId: 'theme-scripture',
        confidence: 1.0,
        timestamp: new Date().toISOString(),
      };
    };

    const nextSlide = buildSlideDirect(targetVerse, 'live');
    nextSlide.scriptureMatchKind = 'reference';
    nextSlide.similarityScore = 1.0;

    // Respect Freeze Display: if frozen, only update Preview & latestBackgroundSlide without replacing frozen Live Output
    engine.applySlideToPreviewOrLive(nextSlide, true);
    engine.markManualScriptureStep();

    // Prevent a delayed spoken "next/previous verse" cue right after a manual click from double-stepping
    lastVoiceNav = {
      key: step > 0 ? 'sc:scripture_next_verse' : 'sc:scripture_prev_verse',
      atMs: Date.now(),
    };
    lastInterimSig = `ref:${targetVerse.book}:${targetVerse.chapter}:${targetVerse.verse}:${requestedTrans}`;
    lastInterimAt = Date.now();

    // Queue the literal next verse in Preview synchronously (only when not frozen so Preview stays on the stepped verse when frozen)
    if (!s.displayFrozen) {
      const upcoming = bibleStore.lookupAdjacentVerseFast(
        targetVerse.book,
        targetVerse.chapter,
        targetVerse.verse,
        1,
        requestedTrans
      );
      if (
        upcoming &&
        (upcoming.book !== targetVerse.book ||
          upcoming.chapter !== targetVerse.chapter ||
          upcoming.verse !== targetVerse.verse)
      ) {
        const previewSlide = buildSlideDirect(upcoming, 'prev');
        previewSlide.scriptureMatchKind = 'reference';
        previewSlide.similarityScore = 1.0;
        s.previewSlide = previewSlide;
      }
    }

    liveTickVersion++;
    res.json({
      ok: true,
      serviceState: s,
      slide: nextSlide,
      atBoundary,
      boundaryMessage,
    });

    // Defer disk persistence & SSE fan-out off the HTTP response critical path for instant response
    setImmediate(() => {
      engine.persist();
      notifyStageStateChanged();
    });
  });

  // Online AI provider health/cooldown snapshot
  router.get('/ai/provider-health', (_req, res) => {
    res.json({
      health: getProviderHealthSnapshot(),
      providers: createProviderRegistry(),
    });
  });

  // Safe local PC media upload (any standard image format incl. PNG/JPG/WEBP/GIF/BMP/AVIF/TIFF/ICO/sanitized SVG + motion videos MP4/WebM/MOV/OGV)
  router.post(
    '/media/upload',
    express.raw({
      type: [
        'image/*',
        'video/*',
        'application/octet-stream',
      ],
      limit: `${Math.ceil(MAX_VIDEO_UPLOAD_BYTES / (1024 * 1024)) + 1}mb`,
    }),
    (req, res) => {
      const category = String(req.query.category || '').trim();
      const originalName = String(req.query.filename || req.headers['x-filename'] || '').trim();
      const addAsTheme = req.query.addAsTheme === '1' || req.query.addAsTheme === 'true';
      const setAsLogo = req.query.setAsLogo === '1' || req.query.setAsLogo === 'true';

      if (!isValidMediaCategory(category)) {
        res.status(400).json({ error: 'Invalid media category. Expected background, logo, portrait, or flyer.' });
        return;
      }

      let buffer: Buffer | null = null;
      if (Buffer.isBuffer(req.body)) {
        buffer = req.body;
      } else if (req.body && typeof req.body === 'object' && typeof (req.body as { imageBase64?: unknown }).imageBase64 === 'string') {
        const rawB64 = String((req.body as { imageBase64: string }).imageBase64);
        const stripped = rawB64.includes(',') ? rawB64.split(',')[1] : rawB64;
        buffer = Buffer.from(stripped, 'base64');
      }

      if (!buffer || buffer.length === 0) {
        res.status(400).json({ error: 'Missing media file payload.' });
        return;
      }

      const saved = saveValidatedMediaBuffer(category, buffer, originalName);
      if (!saved.ok) {
        res.status(saved.status).json({ error: saved.error });
        return;
      }

      const store = engine.getStore();
      if (!Array.isArray(store.uploadedMedia)) store.uploadedMedia = [];
      store.uploadedMedia.unshift(saved.item);

      let createdTheme: VisualTheme | null = null;
      if (category === 'background' && addAsTheme) {
        if (!Array.isArray(store.customThemes)) store.customThemes = [];
        const mediaKind = saved.isVideo
          ? 'video'
          : saved.item.mimeType === 'image/gif'
          ? 'gif'
          : 'image';
        createdTheme = {
          id: `theme-custom-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          name: saved.item.name,
          stageAffinity: 'Uploaded',
          mediaKind,
          category: 'Uploaded',
          tone: 'dark',
          imageUrl: saved.isVideo ? undefined : saved.item.url,
          videoUrl: saved.isVideo ? saved.item.url : undefined,
          gradientCss: 'linear-gradient(155deg, #101319 0%, #07090d 100%)',
          scrimOpacity: 0.42,
          textColor: '#F8FAFC',
          accentColor: '#D4A853',
          fontStyle: 'sans',
          isCustom: true,
          mediaFilename: saved.item.filename,
        };
        store.customThemes.push(createdTheme);
      }

      if (category === 'logo' && setAsLogo) {
        store.serviceState.churchLogoUrl = saved.item.url;
        store.serviceState.liveLogoOverlay = {
          ...DEFAULT_LIVE_LOGO_OVERLAY,
          ...(store.serviceState.liveLogoOverlay || {}),
          enabled: true,
        };
      }

      engine.persist();
      res.json({
        item: saved.item,
        theme: createdTheme,
        visualThemes: getAllVisualThemes(store),
        uploadedMedia: store.uploadedMedia,
        serviceState: store.serviceState,
      });
    }
  );

  router.get('/media/:category/:filename', (req, res) => {
    const { category, filename } = req.params;
    if (!isValidMediaCategory(category)) {
      res.status(400).json({ error: 'Invalid media category.' });
      return;
    }
    const resolved = resolveMediaFilePath(category, filename);
    if (!resolved || !fs.existsSync(resolved.filePath)) {
      res.status(404).json({ error: 'Media file not found.' });
      return;
    }
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved.filePath);
    } catch {
      res.status(404).json({ error: 'Media file not found.' });
      return;
    }
    const fileSize = stat.size;
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=86400');

    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const spec = rangeHeader.slice(6).split(',')[0].trim();
      const [startRaw, endRaw] = spec.split('-');
      let start = startRaw ? Number.parseInt(startRaw, 10) : NaN;
      let end = endRaw ? Number.parseInt(endRaw, 10) : NaN;
      if (Number.isNaN(start) && !Number.isNaN(end)) {
        // suffix range bytes=-N
        start = Math.max(0, fileSize - end);
        end = fileSize - 1;
      } else {
        if (Number.isNaN(end)) end = fileSize - 1;
      }
      if (
        Number.isNaN(start) ||
        Number.isNaN(end) ||
        start < 0 ||
        end < start ||
        start >= fileSize ||
        fileSize === 0
      ) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      end = Math.min(end, fileSize - 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(end - start + 1));
      const stream = fs.createReadStream(resolved.filePath, { start, end });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
      });
      stream.pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(fileSize));
    const stream = fs.createReadStream(resolved.filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    stream.pipe(res);
  });

  router.delete('/media/:category/:filename', (req, res) => {
    const { category, filename } = req.params;
    if (!isValidMediaCategory(category)) {
      res.status(400).json({ error: 'Invalid media category.' });
      return;
    }
    const resolved = resolveMediaFilePath(category, filename);
    if (!resolved) {
      res.status(400).json({ error: 'Invalid media filename.' });
      return;
    }
    deleteMediaFile(category, filename);
    const store = engine.getStore();
    const url = `/api/media/${category}/${filename}`;
    const removedThemeIds = new Set(
      (store.customThemes || []).filter((t) => t.imageUrl === url || t.videoUrl === url).map((t) => t.id)
    );
    store.uploadedMedia = (store.uploadedMedia || []).filter((m) => m.url !== url);
    store.customThemes = (store.customThemes || []).filter((t) => t.imageUrl !== url && t.videoUrl !== url);
    if (store.serviceState.churchLogoUrl === url) {
      store.serviceState.churchLogoUrl = null;
    }
    if (store.serviceState.universalThemeId && removedThemeIds.has(store.serviceState.universalThemeId)) {
      store.serviceState.universalThemeId = null;
      store.serviceState.universalThemeManualOverride = false;
    }
    engine.persist();
    res.json({
      ok: true,
      visualThemes: getAllVisualThemes(store),
      uploadedMedia: store.uploadedMedia,
      serviceState: store.serviceState,
    });
  });

  // Lightweight universal theme status endpoint (used while auto-theme is polling during live listening)
  router.get('/themes/status', (_req, res) => {
    const store = engine.getStore();
    const s = store.serviceState;
    res.json({
      universalThemeId: s.universalThemeId ?? null,
      autoThemeEnabled: Boolean(s.autoThemeEnabled),
      universalThemeManualOverride: Boolean(s.universalThemeManualOverride),
      lastAutoThemePrompt: s.lastAutoThemePrompt ?? null,
      lastAutoThemeAt: s.lastAutoThemeAt ?? null,
      autoThemeInFlight,
      visualThemes: getAllVisualThemes(store),
      serviceState: s,
    });
  });

  // Set, override, resume-auto, or clear the universal background theme applied to all non-prepared slides
  router.post('/themes/universal', (req, res) => {
    const store = engine.getStore();
    const s = store.serviceState;
    const { themeId, manualOverride, resumeAuto } = (req.body || {}) as {
      themeId?: string | null;
      manualOverride?: boolean;
      resumeAuto?: boolean;
    };

    if (resumeAuto === true) {
      s.universalThemeManualOverride = false;
      s.autoThemeEnabled = true;
      if (themeId === undefined) {
        engine.persist();
        res.json({ serviceState: engine.getState(), visualThemes: getAllVisualThemes(store) });
        return;
      }
    }

    if (themeId === null || themeId === '') {
      engine.setUniversalTheme(null, false);
      res.json({ serviceState: engine.getState(), visualThemes: getAllVisualThemes(store) });
      return;
    }

    if (typeof themeId !== 'string' || !themeExists(store, themeId)) {
      res.status(404).json({ error: 'Theme not found.' });
      return;
    }

    engine.setUniversalTheme(themeId, resumeAuto === true ? false : Boolean(manualOverride ?? true));
    res.json({ serviceState: engine.getState(), visualThemes: getAllVisualThemes(store) });
  });

  // Generate a sermon-matched universal background theme (prompt + contrast-safe palette + backdrop)
  router.post('/themes/generate-from-message', async (req, res) => {
    const store = engine.getStore();
    const s = store.serviceState;
    const { modelId, applyToAll, customPrompt, isAuto } = (req.body || {}) as {
      modelId?: string;
      applyToAll?: boolean;
      customPrompt?: string;
      isAuto?: boolean;
    };

    const preferred = modelId || store.selectedProviders.visual_composition;
    try {
      const result = await generateUniversalThemeFromMessage({
        sermon: store.sermon,
        transcripts: store.transcripts,
        stage: s.currentStage,
        engineMode: s.engineMode,
        preferredImageModelId: preferred,
        customPrompt: typeof customPrompt === 'string' ? customPrompt.trim().slice(0, 320) : undefined,
        isAuto: Boolean(isAuto),
      });

      if (!result.ok) {
        res.status(result.status).json({
          error: result.error,
          allOnlineFailed: result.allOnlineFailed,
          noOnlineConfigured: result.noOnlineConfigured,
        });
        return;
      }

      if (!Array.isArray(store.customThemes)) store.customThemes = [];
      store.customThemes.push(result.theme);
      if (isAuto) pruneAutoThemes();

      s.lastAutoThemePrompt = result.prompt;
      s.lastAutoThemeAt = new Date().toISOString();
      lastAutoThemeAttemptMs = Date.now();
      lastAutoThemeTranscriptCount = store.transcripts.length;

      if (applyToAll !== false) {
        engine.setUniversalTheme(result.theme.id, false);
      } else {
        s.previewSlide = {
          ...s.previewSlide,
          themeId: result.theme.id,
          customSvgBackdrop: undefined,
        };
        engine.persist();
      }

      res.json({
        theme: result.theme,
        prompt: result.prompt,
        providerUsed: result.providerUsed,
        plannerUsed: result.plannerUsed,
        failoverNote: result.failoverNote,
        visualThemes: getAllVisualThemes(store),
        serviceState: engine.getState(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate theme from message.',
      });
    }
  });

  router.delete('/themes/:id', (req, res) => {
    const store = engine.getStore();
    const id = req.params.id;
    const target = (store.customThemes || []).find((t) => t.id === id && t.isCustom);
    if (!target) {
      res.status(404).json({ error: 'Custom theme not found.' });
      return;
    }
    if (target.mediaFilename) {
      deleteMediaFile('background', target.mediaFilename);
      store.uploadedMedia = (store.uploadedMedia || []).filter(
        (m) =>
          m.url !== target.imageUrl &&
          m.url !== target.videoUrl &&
          m.filename !== target.mediaFilename
      );
    }
    store.customThemes = (store.customThemes || []).filter((t) => t.id !== id);
    if (store.serviceState.universalThemeId === id) {
      store.serviceState.universalThemeId = null;
      store.serviceState.universalThemeManualOverride = false;
    }
    if (store.serviceState.liveSlide.themeId === id) {
      store.serviceState.liveSlide = { ...store.serviceState.liveSlide, themeId: 'theme-worship' };
    }
    if (store.serviceState.previewSlide.themeId === id) {
      store.serviceState.previewSlide = { ...store.serviceState.previewSlide, themeId: 'theme-worship' };
    }
    engine.persist();
    res.json({
      ok: true,
      visualThemes: getAllVisualThemes(store),
      uploadedMedia: store.uploadedMedia,
      serviceState: store.serviceState,
    });
  });

  // Prepared Slides Studio CRUD (announcements, pastor quote portraits, plain/overlay event photos, welcome slides)
  router.get('/slides', (_req, res) => {
    const store = engine.getStore();
    const slides = [...(store.preparedSlides || [])].sort((a, b) => a.order - b.order);
    res.json({ preparedSlides: slides });
  });

  router.post('/slides', (req, res) => {
    const store = engine.getStore();
    if (!Array.isArray(store.preparedSlides)) store.preparedSlides = [];
    const body = (req.body || {}) as Partial<PreparedSlide>;
    const template: SlideTemplateType =
      body.template === 'pastor_quote' ||
      body.template === 'photo' ||
      body.template === 'welcome' ||
      body.template === 'custom'
        ? body.template
        : 'announcement';
    const base = createDefaultPreparedSlide(
      template,
      store.preparedSlides.length,
      store.serviceState.churchName,
      store.serviceState.churchLogoUrl
    );
    const created = sanitizeSlideInput(body, base);
    store.preparedSlides.push(created);
    engine.persist();
    res.json({ slide: created, preparedSlides: store.preparedSlides });
  });

  router.patch('/slides/:id', (req, res) => {
    const store = engine.getStore();
    const idx = (store.preparedSlides || []).findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Prepared slide not found.' });
      return;
    }
    const updated = sanitizeSlideInput(
      (req.body || {}) as Partial<PreparedSlide>,
      store.preparedSlides[idx]
    );
    store.preparedSlides[idx] = updated;
    engine.persist();
    res.json({ slide: updated, preparedSlides: store.preparedSlides });
  });

  router.delete('/slides/:id', (req, res) => {
    const store = engine.getStore();
    const before = (store.preparedSlides || []).length;
    store.preparedSlides = (store.preparedSlides || [])
      .filter((s) => s.id !== req.params.id)
      .map((s, i) => ({ ...s, order: i }));
    if (store.preparedSlides.length === before) {
      res.status(404).json({ error: 'Prepared slide not found.' });
      return;
    }
    engine.persist();
    res.json({ ok: true, preparedSlides: store.preparedSlides });
  });

  router.post('/slides/reorder', (req, res) => {
    const store = engine.getStore();
    const { orderedIds } = (req.body || {}) as { orderedIds?: string[] };
    if (!Array.isArray(orderedIds)) {
      res.status(400).json({ error: 'orderedIds array is required.' });
      return;
    }
    const byId = new Map((store.preparedSlides || []).map((s) => [s.id, s]));
    const reordered: PreparedSlide[] = [];
    for (const id of orderedIds) {
      const found = byId.get(id);
      if (found) {
        reordered.push(found);
        byId.delete(id);
      }
    }
    for (const leftover of byId.values()) {
      reordered.push(leftover);
    }
    store.preparedSlides = reordered.map((s, i) => ({ ...s, order: i }));
    engine.persist();
    res.json({ preparedSlides: store.preparedSlides });
  });

  const MAX_OFFLINE_MODEL_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB streaming limit
  const VALID_OFFLINE_AI_FUNCTIONS = new Set(ALL_OFFLINE_AI_FUNCTIONS.map((f) => f.id));

  // Simplified Offline Model Upload & Assignment Library (no built-in downloads or bundled engines)
  router.get('/offline-models', (_req, res) => {
    res.json({
      models: offlineModelRegistry.list(),
      supportedFunctions: ALL_OFFLINE_AI_FUNCTIONS,
      modelsRoot: USER_MODELS_ROOT,
      resources: getResourceHealthSnapshot(),
    });
  });

  // Compatibility alias for AudioCapturePanel — returns ONLY user-uploaded offline models
  router.get('/ai/models/registry', (_req, res) => {
    res.json({
      models: offlineModelRegistry.list(),
      supportedFunctions: ALL_OFFLINE_AI_FUNCTIONS,
      modelsRoot: USER_MODELS_ROOT,
      supervisor: transcriptManager.getStatus(),
      resources: getResourceHealthSnapshot(),
    });
  });

  const handleOfflineModelUpload: express.RequestHandler = (req, res) => {
    const rawFilename = typeof req.query.filename === 'string' ? req.query.filename.trim() : '';
    const customName =
      typeof req.query.name === 'string'
        ? req.query.name.trim().slice(0, 80)
        : typeof req.query.customName === 'string'
          ? req.query.customName.trim().slice(0, 80)
          : '';
    const replaceIdRaw =
      typeof req.query.replaceId === 'string' ? req.query.replaceId.trim() : '';
    const assignedFnRaw =
      typeof req.query.assignedFunction === 'string'
        ? req.query.assignedFunction.trim()
        : req.query.customType === 'stt'
          ? 'speech_to_text'
          : '';

    const safeBaseName = path.basename(rawFilename).replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!safeBaseName || safeBaseName.startsWith('.') || safeBaseName.includes('..')) {
      res.status(400).json({ ok: false, error: 'Invalid model filename.' });
      return;
    }
    const ext = path.extname(safeBaseName).toLowerCase();
    if (BLOCKED_OFFLINE_MODEL_EXTS.has(ext) || !ALLOWED_OFFLINE_MODEL_EXTS.has(ext)) {
      res.status(400).json({
        ok: false,
        error: `Unsupported model file format (${ext || 'none'}). Upload .onnx, .gguf, .ggml, .bin, .tflite, .safetensors, .ckpt, .pt, .pth, .model, or .zip.`,
      });
      return;
    }

    const existingToReplace = replaceIdRaw ? offlineModelRegistry.getById(replaceIdRaw) : null;
    if (replaceIdRaw && !existingToReplace) {
      res.status(404).json({ ok: false, error: 'Model to replace was not found.' });
      return;
    }

    const slotId = existingToReplace
      ? existingToReplace.id
      : sanitizeModelSlotId(
          `offline-${(customName || path.basename(safeBaseName, ext))
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .slice(0, 32)}-${Date.now().toString(36)}`
        );

    const targetDir = getWritableModelDir(slotId);
    if (!slotId || !targetDir) {
      res.status(400).json({ ok: false, error: 'Invalid model target identifier.' });
      return;
    }

    const finalPath = path.resolve(targetDir, safeBaseName);
    if (!finalPath.startsWith(path.resolve(targetDir) + path.sep)) {
      res.status(400).json({ ok: false, error: 'Invalid destination path.' });
      return;
    }

    const contentLengthHeader = req.headers['content-length'];
    const declaredLength = contentLengthHeader ? Number(contentLengthHeader) : NaN;
    if (Number.isFinite(declaredLength) && declaredLength > MAX_OFFLINE_MODEL_UPLOAD_BYTES) {
      res.status(413).json({
        ok: false,
        error: 'Uploaded model exceeds the 2 GB size limit.',
      });
      return;
    }

    try {
      fs.mkdirSync(targetDir, { recursive: true });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to prepare model storage directory.',
      });
      return;
    }

    const partPath = `${finalPath}.${Date.now()}.part`;
    const ws = fs.createWriteStream(partPath);
    let received = 0;
    let settled = false;

    const cleanupPart = () => {
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {
        // ignore cleanup error
      }
    };

    const fail = (statusCode: number, message: string) => {
      if (settled) return;
      settled = true;
      ws.destroy();
      cleanupPart();
      if (!res.headersSent) {
        res.status(statusCode).json({ ok: false, error: message });
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      received += chunk.length;
      if (received > MAX_OFFLINE_MODEL_UPLOAD_BYTES) {
        fail(413, 'Upload exceeded 2 GB limit.');
        req.destroy();
        return;
      }
      if (!ws.write(chunk)) {
        req.pause();
        ws.once('drain', () => req.resume());
      }
    });

    req.on('error', () => fail(400, 'Upload connection interrupted.'));
    ws.on('error', () => fail(500, 'Failed writing model file to disk.'));

    req.on('end', () => {
      if (settled) return;
      if (received === 0) {
        fail(400, 'Uploaded file is empty.');
        return;
      }
      ws.end(() => {
        if (settled) return;
        try {
          fs.renameSync(partPath, finalPath);
          const requestedFn =
            assignedFnRaw && VALID_OFFLINE_AI_FUNCTIONS.has(assignedFnRaw as never)
              ? (assignedFnRaw as
                  | 'speech_to_text'
                  | 'scripture_matching'
                  | 'contextual_correction'
                  | 'sermon_summary'
                  | 'visual_generation')
              : existingToReplace
                ? undefined
                : null;

          const registered = offlineModelRegistry.registerUploadedModel({
            id: slotId,
            replaceId: existingToReplace ? existingToReplace.id : undefined,
            name: customName || existingToReplace?.name || path.basename(safeBaseName, ext),
            fileName: safeBaseName,
            filePath: finalPath,
            storageDir: targetDir,
            sizeBytes: received,
            requestedFunction: requestedFn,
            autoEnable: false,
          });

          settled = true;
          res.status(201).json({
            ok: true,
            modelId: registered.model.id,
            model: registered.model,
            compatibilityWarning: registered.compatibilityWarning,
            message: existingToReplace
              ? `Replaced model file for "${registered.model.name}" with ${safeBaseName}.`
              : `Uploaded "${registered.model.name}" (${safeBaseName}) to the offline model library.`,
            bytes: received,
            models: offlineModelRegistry.list(),
          });
        } catch (err) {
          fail(500, err instanceof Error ? err.message : 'Failed finalizing uploaded model.');
        }
      });
    });
  };

  router.post('/offline-models/upload', handleOfflineModelUpload);
  router.post('/ai/models/upload', handleOfflineModelUpload);

  const handlePatchOfflineModel: express.RequestHandler = (req, res) => {
    const { id } = req.params;
    const body = (req.body || {}) as {
      name?: string;
      assignedFunction?: string | null;
      enabled?: boolean;
      role?: 'primary' | 'secondary' | 'background' | 'disabled';
    };

    let assignedFunction:
      | 'speech_to_text'
      | 'scripture_matching'
      | 'contextual_correction'
      | 'sermon_summary'
      | 'visual_generation'
      | null
      | undefined = undefined;

    if (body.assignedFunction !== undefined) {
      if (body.assignedFunction === null || body.assignedFunction === '') {
        assignedFunction = null;
      } else if (VALID_OFFLINE_AI_FUNCTIONS.has(body.assignedFunction as never)) {
        assignedFunction = body.assignedFunction as
          | 'speech_to_text'
          | 'scripture_matching'
          | 'contextual_correction'
          | 'sermon_summary'
          | 'visual_generation';
      } else {
        res.status(400).json({ ok: false, error: 'Unsupported AI function selected.' });
        return;
      }
    }

    const result = offlineModelRegistry.updateModel(id, {
      name: body.name,
      assignedFunction,
      enabled: body.enabled,
      role: body.role,
    });
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }

    if (result.model.assignedFunction === 'speech_to_text') {
      const s = engine.getState();
      if (result.model.enabled) {
        s.primaryOfflineSttModelId = result.model.id;
      } else if (s.primaryOfflineSttModelId === result.model.id) {
        s.primaryOfflineSttModelId = undefined;
      }
      engine.persist();
    }

    res.json({
      ok: true,
      model: result.model,
      models: offlineModelRegistry.list(),
      supervisor: transcriptManager.getStatus(),
    });
  };

  router.patch('/offline-models/:id', handlePatchOfflineModel);
  router.patch('/ai/models/registry/:id', handlePatchOfflineModel);

  const handleDeleteOfflineModel: express.RequestHandler = (req, res) => {
    const { id } = req.params;
    const removed = offlineModelRegistry.deleteModel(id);
    if (!removed) {
      res.status(404).json({ ok: false, error: 'Uploaded offline model not found.' });
      return;
    }
    const s = engine.getState();
    if (s.primaryOfflineSttModelId === id) {
      s.primaryOfflineSttModelId = undefined;
      engine.persist();
    }
    res.json({ ok: true, models: offlineModelRegistry.list() });
  };

  router.delete('/offline-models/:id', handleDeleteOfflineModel);
  router.delete('/ai/models/registry/:id', handleDeleteOfflineModel);

  router.get('/supervisor/status', (_req, res) => {
    res.json({
      supervisor: transcriptManager.getStatus(),
      resources: getResourceHealthSnapshot(),
    });
  });

  router.post('/supervisor/event', (req, res) => {
    const body = (req.body || {}) as {
      kind?: 'failover' | 'heartbeat' | 'buffer';
      fromEngine?: string;
      toEngine?: string;
      reason?: string;
      recoveredFromMs?: number;
      replayedChunks?: number;
      durationMs?: number;
      activeEngine?: string;
      standbyEngine?: string | null;
      bufferDurationSec?: number;
      bufferChunkCount?: number;
      lastConfirmedAudioMs?: number;
      latencyMs?: number;
    };
    if (typeof body.bufferDurationSec === 'number' || typeof body.bufferChunkCount === 'number') {
      transcriptManager.recordBufferStats({
        durationSec: body.bufferDurationSec,
        chunkCount: body.bufferChunkCount,
      });
    }
    if (body.kind === 'failover' && body.fromEngine && body.toEngine) {
      const ev = transcriptManager.recordFailoverEvent({
        fromEngine: String(body.fromEngine).slice(0, 64),
        toEngine: String(body.toEngine).slice(0, 64),
        reason: String(body.reason || 'Engine failover').slice(0, 180),
        recoveredFromMs: typeof body.recoveredFromMs === 'number' ? Math.round(body.recoveredFromMs) : undefined,
        replayedChunks: typeof body.replayedChunks === 'number' ? Math.round(body.replayedChunks) : undefined,
        durationMs: typeof body.durationMs === 'number' ? Math.round(body.durationMs) : undefined,
      });
      offlineModelRegistry.setRuntimeStatus(body.fromEngine, 'degraded');
      offlineModelRegistry.setRuntimeStatus(body.toEngine, 'active');
      res.json({ ok: true, event: ev, supervisor: transcriptManager.getStatus() });
      return;
    }
    if (body.activeEngine) {
      transcriptManager.setConfig({
        activeEngine: String(body.activeEngine).slice(0, 64),
        standbyEngine: body.standbyEngine === null ? null : typeof body.standbyEngine === 'string' ? body.standbyEngine.slice(0, 64) : undefined,
      });
      offlineModelRegistry.setRuntimeStatus(body.activeEngine, 'active');
    }
    if (typeof body.lastConfirmedAudioMs === 'number') {
      transcriptManager.recordConfirmedAudio(body.lastConfirmedAudioMs, body.latencyMs, body.activeEngine);
      if (body.activeEngine && typeof body.latencyMs === 'number') {
        offlineModelRegistry.recordLatency(body.activeEngine, body.latencyMs);
      }
    }
    res.json({ ok: true, supervisor: transcriptManager.getStatus(), resources: getResourceHealthSnapshot() });
  });

  router.post('/ai/contextual-check', async (req, res) => {
    const { text, contextTail } = req.body as {
      text?: string;
      contextTail?: string;
    };
    if (!text || !text.trim()) {
      res.status(400).json({ error: 'text is required' });
      return;
    }
    const result = await runAsyncContextualCorrection({
      text: text.trim(),
      contextTail,
    });
    res.json({ result });
  });

  // Non-destructive transcript refinement from background accent-sensitive Whisper or secondary pass
  router.patch('/transcripts/:id', (req, res) => {
    const { id } = req.params;
    const { text, engineId, confidence } = req.body as {
      text?: string;
      engineId?: string;
      confidence?: number;
    };
    const clean = typeof text === 'string' ? text.trim() : '';
    if (!clean) {
      res.status(400).json({ error: 'Missing text' });
      return;
    }
    const store = engine.getStore();
    const entry = store.transcripts.find((t) => t.id === id);
    if (!entry) {
      res.status(404).json({ error: 'Transcript entry not found' });
      return;
    }
    const mergeResult = transcriptManager.applyRefinement(entry, clean, {
      engineId: typeof engineId === 'string' ? engineId.slice(0, 64) : 'faster-whisper-large-v3-turbo',
      confidence: typeof confidence === 'number' && Number.isFinite(confidence) ? confidence : 0.9,
    });
    if (store.serviceState.contextualCorrectionEnabled !== false) {
      const ctxCheck = runDeterministicContextualCorrection(entry.text);
      if (ctxCheck.changed) {
        transcriptManager.applyContextualCorrection(entry, ctxCheck.correctedText, ctxCheck.reason);
      }
    }
    transcriptArchiveStore.updateLine(entry.id, {
      text: entry.text,
      correctedText: entry.contextualCorrection,
    });
    engine.persist();
    res.json({ entry: mergeResult.entry, updated: mergeResult.updated });
  });

  // Projection controls (Send preview to live, push slide to preview/live, dismiss queue)
  router.post('/projection/live', (req, res) => {
    const { slide, target } = req.body as { slide?: ProjectionSlide; target?: 'live' | 'preview' };
    const s = engine.getState();
    if (!slide) {
      engine.promotePreviewToLive();
      const liveNow = engine.getState().liveSlide;
      if (liveNow.type === 'hymn' || liveNow.type === 'lyric') {
        const song = liveNow.songId ? songStore.getSongById(liveNow.songId) : null;
        if (song) {
          lockActiveHymn(song, 'Loaded manually by operator');
        }
      } else {
        unlockActiveHymn();
      }
      engine.persist();
      notifyStageStateChanged();
    } else {
      const safeSlide = sanitizeProjectionSlide(slide);
      if (target === 'preview') {
        s.previewSlide = safeSlide;
        engine.persist();
      } else {
        if (safeSlide.type === 'hymn' || safeSlide.type === 'lyric') {
          const song = safeSlide.songId ? songStore.getSongById(safeSlide.songId) : null;
          if (song) {
            lockActiveHymn(song, 'Loaded manually by operator');
          }
        } else {
          unlockActiveHymn();
        }
        engine.applySlideToPreviewOrLive(safeSlide, true);
        notifyStageStateChanged();
      }
    }
    res.json({ serviceState: engine.getState() });
  });

  router.post('/projection/dismiss-suggestion', (req, res) => {
    const { id } = req.body as { id: string };
    const s = engine.getState();
    s.queuedSuggestions = s.queuedSuggestions.filter((item) => item.id !== id);
    engine.persist();
    res.json({ queuedSuggestions: s.queuedSuggestions });
  });

  // Real-time audio clip transcription with selectable model & strict online-to-online failover
  router.post('/ai/transcribe-audio', async (req, res) => {
    const { audioBase64, mimeType, channel, languageHint, modelId } = req.body as {
      audioBase64: string;
      mimeType: string;
      channel?: AudioChannelRole;
      languageHint?: string;
      modelId?: string;
    };
    if (!audioBase64) {
      res.status(400).json({ error: 'Missing audioBase64 payload' });
      return;
    }

    const store = engine.getStore();
    const baseDictHints = store.dictionary.map((d) => `${d.term} (${d.pronunciationHint})`);
    const customCueHints = cueManagerStore.getSttVocabularyHints(40);
    const dictHints = [...baseDictHints, ...customCueHints].join('; ');
    const preferred = modelId || store.selectedProviders.transcription;

    const startedAt = Date.now();
    try {
      const result = await transcribeAudioWithFailover({
        audioBase64,
        mimeType: mimeType || 'audio/wav',
        channel,
        languageHint,
        dictionaryHints: dictHints,
        engineMode: store.serviceState.engineMode,
        preferredModelId: preferred,
      });
      const latencyMs = Date.now() - startedAt;
      if (!result.ok) {
        for (const failedId of result.triedProviderIds || []) {
          offlineModelRegistry.setRuntimeStatus(failedId, 'degraded');
        }
        res.status(result.status).json({
          error: result.error,
          allOnlineFailed: result.allOnlineFailed,
          noOnlineConfigured: result.noOnlineConfigured,
          triedProviders: result.triedProviders,
        });
        return;
      }
      offlineModelRegistry.recordLatency(result.providerId, latencyMs);
      offlineModelRegistry.setRuntimeStatus(result.providerId, 'active');
      if (result.failedFromProviderId) {
        offlineModelRegistry.setRuntimeStatus(result.failedFromProviderId, 'degraded');
        transcriptManager.recordFailoverEvent({
          fromEngine: result.failedFromProviderId,
          toEngine: result.providerId,
          reason: result.failoverNote || 'Online API failover',
          durationMs: latencyMs,
        });
      }
      const normalizedProv = sttProviderManager.normalizeProviderId(result.providerId);
      if (normalizedProv && normalizedProv !== 'gemini-visuals') {
        hotStandbyOrchestrator.recordActiveHeartbeat(normalizedProv as SttProviderId, {
          latencyMs,
          receivedTranscript: Boolean(result.transcript),
        });
      }
      const reconciled = result.transcript
        ? hotStandbyOrchestrator.reconcileTranscriptSegment({
            providerId: result.providerId,
            text: result.transcript,
          })
        : { accepted: true, deduped: false, trimmedText: '', overlapWordsRemoved: 0 };

      res.json({
        transcript: reconciled.accepted ? reconciled.trimmedText : '',
        deduped: reconciled.deduped,
        overlapWordsRemoved: reconciled.overlapWordsRemoved,
        providerUsed: result.providerUsed,
        providerId: result.providerId,
        failoverNote: result.failoverNote,
        failedFromProviderId: result.failedFromProviderId,
        latencyMs,
      });
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  async function runInstantAnalysis(
    text: string,
    channel?: AudioChannelRole,
    language?: string,
    meta?: { startMs?: number; endMs?: number; engineId?: string; confidence?: number; latencyMs?: number }
  ) {
    const store = engine.getStore();
    const activeChannel = channel || store.serviceState.activeChannel;
    const timestamp = new Date().toISOString();
    lastTranscriptActivityAtMs = Date.now();

    const rawTrimmed = text.trim();
    const dedup = transcriptManager.deduplicateIncoming(store.transcripts, rawTrimmed, {
      startMs: meta?.startMs,
      endMs: meta?.endMs,
    });
    const effectiveRaw = dedup.text || rawTrimmed;

    // Non-destructive contextual theological & Nigerian-English homophone check (<2ms offline)
    const ctxEnabled = store.serviceState.contextualCorrectionEnabled !== false;
    const ctxResult = ctxEnabled ? runDeterministicContextualCorrection(effectiveRaw) : null;
    if (ctxResult?.changed) {
      text = ctxResult.correctedText;
    } else if (dedup.text) {
      text = dedup.text;
    }

    const elapsedFormatted = agentEventBus.getElapsedFormatted();
    const resolvedProviderId = meta?.engineId || sttProviderManager.getActiveSttProviderId();
    const entry: TranscriptEntry = {
      id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp,
      elapsedFormatted,
      providerId: resolvedProviderId,
      channel: activeChannel,
      language: language || 'English',
      text: effectiveRaw,
      rawText: rawTrimmed,
      contextualCorrection: ctxResult?.changed ? ctxResult.correctedText : undefined,
      correctionReason: ctxResult?.changed ? ctxResult.reason : undefined,
      engineId: resolvedProviderId,
      confidence: typeof meta?.confidence === 'number' ? meta.confidence : undefined,
      startMs: typeof meta?.startMs === 'number' ? Math.round(meta.startMs) : undefined,
      endMs: typeof meta?.endMs === 'number' ? Math.round(meta.endMs) : undefined,
      segmentStatus: meta?.confidence && meta.confidence >= 0.85 ? 'confirmed' : 'provisional',
      isFinal: true,
    };

    if (typeof meta?.endMs === 'number') {
      transcriptManager.recordConfirmedAudio(meta.endMs, meta.latencyMs, resolvedProviderId);
    }

    if (dedup.text) {
      store.transcripts.push(entry);
      if (store.transcripts.length > 250) {
        store.transcripts = store.transcripts.slice(-250);
      }
      // Agent 1: Immediately log [HH:MM:SS] timestamped line to persistent transcript archive & emit non-blocking event
      const archived = transcriptArchiveStore.appendLine(
        {
          id: entry.id,
          text: entry.text,
          correctedText: entry.contextualCorrection,
          channel: entry.channel,
          timestamp: entry.timestamp,
          elapsedFormatted,
          providerId: resolvedProviderId,
          confidence: entry.confidence,
          detectedIntent: entry.detectedIntent,
        },
        {
          title: store.sermon.title,
          speaker: store.sermon.speaker,
        }
      );
      agentEventBus.updateAgent('agent1_transcription', {
        status: 'active',
        incrementCount: true,
        activeProvider: resolvedProviderId,
        detail: `${elapsedFormatted} Logged (${archived.session.lineCount} lines)`,
      });
      agentEventBus.emit(
        'transcription.segment.finalized',
        {
          segmentId: entry.id,
          providerId: resolvedProviderId,
          elapsedFormatted,
          text: entry.contextualCorrection || entry.text,
        },
        { dedupeKey: `seg:${(entry.contextualCorrection || entry.text).toLowerCase().slice(0, 60)}` }
      );
      maybeTriggerDedicatedTranscriptAnalyst(archived.session.id, entry.contextualCorrection || entry.text);
    }

    // Keep raw spoken text untouched for Bible quote/paraphrase detection so custom cue normalizations
    // can NEVER corrupt spoken scripture wording!
    const rawSpokenText = text;
    const lowerText = rawSpokenText.toLowerCase();
    const hymnAutoBlockedEarly = isHymnOrSongAutoBlocked(store.serviceState);
    const explicitHymnal = !hymnAutoBlockedEarly && hasExplicitHymnalKeyword(rawSpokenText);
    const spokenSongLeadIn = !hymnAutoBlockedEarly && !explicitHymnal && hasSpokenSongLeadIn(rawSpokenText);
    if (explicitHymnal) {
      const detectedEdition = songStore.detectHymnalEdition(rawSpokenText);
      lastSpokenHymnalContext = {
        edition: detectedEdition || lastSpokenHymnalContext.edition,
        atMs: Date.now(),
      };
    }
    const customNorm = cueManagerStore.normalizeSpokenTextWithCustomCues(rawSpokenText);
    const normalizedText = customNorm.changed ? customNorm.text : rawSpokenText;
    // Never let Bible book "Numbers" or incidental Bible words hijack an explicit hymnal announcement
    const rawParsedRef = explicitHymnal ? null : bibleStore.parseSpokenReference(normalizedText);
    const directParsedRef = rawParsedRef;
    if (customNorm.changed && directParsedRef && !entry.contextualCorrection) {
      entry.contextualCorrection = normalizedText;
      entry.correctionReason = `Cue Manager phonetic match (${customNorm.appliedRules
        .map((r) => `${r.from} → ${r.to}`)
        .join(', ')})`;
    }
    const refText = normalizedText;
    const hymnModeActive = !hymnAutoBlockedEarly && store.serviceState.activeListeningMode === 'hymn';
    const recentHymnalContext =
      !hymnAutoBlockedEarly && Date.now() - lastSpokenHymnalContext.atMs <= 90_000;
    const allowHymnalLookup =
      !hymnAutoBlockedEarly && (explicitHymnal || spokenSongLeadIn || hymnModeActive || recentHymnalContext);

    // Pre-check Bible quotation/paraphrase signal on raw spoken text BEFORE custom cues run
    // so uploaded cues (e.g. BOOK_MARK, BOOK_ACTS, BOOK_JOB, church phrases) NEVER hijack spoken Bible verses!
    const preQuoteMatches =
      !directParsedRef && !explicitHymnal
        ? bibleStore.findPossibleVersesFromQuote(rawSpokenText, getPrimaryTranslation(), 4, {
            strictLiveMode: true,
          })
        : [];
    const hasQuoteSignal = preQuoteMatches.length > 0 && preQuoteMatches[0].score >= 0.62;

    // 0. Customizable Voice Cue Words & Direct Verse Navigation ("next", "next verse", "go back", "back to verse", etc.)
    const cueResult = await tryExecuteVoiceCue(refText, {
      isInterim: false,
      directParsedRef: Boolean(directParsedRef),
      explicitHymnal,
      hasQuoteSignal,
    });
    if (cueResult.handled) {
      if (cueResult.intent) entry.detectedIntent = cueResult.intent;
      if (customNorm.changed && !entry.contextualCorrection) {
        entry.contextualCorrection = normalizedText;
        entry.correctionReason = `Cue Manager phonetic match (${customNorm.appliedRules
          .map((r) => `${r.from} → ${r.to}`)
          .join(', ')})`;
      }
      engine.persist();
      return {
        entry,
        activeChannel,
        timestamp,
        verifiedScriptureSlide: cueResult.isScripture ? cueResult.slide || null : null,
        suggestedVerseCount: 0,
        activeSongAction: null,
        serviceState: engine.getState(),
        sermon: store.sermon,
        announcements: store.announcements,
      };
    }

    // Use normalized refText only when it parsed as a reference; otherwise keep rawSpokenText for clean quote & sermon analysis
    text = directParsedRef ? refText : rawSpokenText;

    // Detect speaker / church name introductions immediately
    applyDetectedSpeakerAndChurch(text);

    // Expire stale singing flag so a missed stop signal cannot trap the app in Song mode
    releaseAutoSongModeIfExpired(Date.now(), 20_000);

    const hymnLocked = Boolean(
      store.serviceState.activeHymnLocked && store.serviceState.lockedHymnId
    );

    // Automatic listening mode switching (sermon / prayer / song / hymn / announcements)
    // Never auto-switch away while an active hymn is hard-locked OR while the operator manually pinned a mode
    const operatorPinnedMode = isOperatorPinnedMode(store.serviceState);
    if (store.serviceState.autoModeSwitchingEnabled !== false && !hymnLocked && !operatorPinnedMode) {
      const modeHit = detectListeningModeFromText(
        text,
        store.serviceState.activeListeningMode || 'auto',
        explicitHymnal
      );
      if (modeHit) {
        const keepSinging =
          Boolean(store.serviceState.singingDetected) &&
          store.serviceState.activeListeningMode === 'song' &&
          modeHit.mode !== 'hymn' &&
          modeHit.mode !== 'prayer';
        if (!keepSinging) {
          setListeningMode(modeHit.mode, modeHit.reason, modeHit.stage, activeChannel);
        }
      } else if (
        !store.serviceState.singingDetected &&
        !explicitHymnal &&
        text.trim().split(/\s+/).filter(Boolean).length >= 7
      ) {
        nonSingingProseStreak++;
        if (
          nonSingingProseStreak >= 2 &&
          store.serviceState.activeListeningMode === 'song' &&
          store.serviceState.autoModeReason === 'Melodic singing detected'
        ) {
          nonSingingProseStreak = 0;
          setListeningMode('sermon', 'Spoken preaching resumed', 'Main sermon', activeChannel);
        }
      }
    }

    // Fast deterministic stage hints (skip when operator manually pinned a listening mode)
    if (!hymnLocked && !operatorPinnedMode) {
      if (/\b(open your bibles?|turn (?:your bibles? )?to)\b/i.test(lowerText)) {
        engine.proposeStageTransition('Scripture reading', 0.88, activeChannel, null);
      } else if (explicitHymnal) {
        engine.proposeStageTransition('Congregational hymns', 0.88, activeChannel, null);
      } else if (/\b(take our offering|time for offering|tithes? and offering)\b/i.test(lowerText)) {
        engine.proposeStageTransition('Offering', 0.88, activeChannel, null);
      } else if (/\b(share the grace|may the grace|benediction)\b/i.test(lowerText)) {
        engine.proposeStageTransition('Benediction', 0.88, activeChannel, null);
      } else if (/\b(give your life to christ|altar call|come forward for prayer)\b/i.test(lowerText)) {
        engine.proposeStageTransition('Altar call', 0.88, activeChannel, null);
      }
    }

    // Context-aware automatic service transition to built-in Prepared Slides
    // (Prayer Session, Choir Selection, Praise and Worship, Announcements) with Noise & False-Trigger Guard
    if (
      !hymnLocked &&
      !operatorPinnedMode &&
      !directParsedRef &&
      !explicitHymnal &&
      store.serviceState.autoModeSwitchingEnabled !== false &&
      store.serviceState.autonomyMode !== 'manual'
    ) {
      const presetCue = detectServicePresetTransitionCue(text);
      const nowMs = Date.now();
      const presetCooldownOk =
        presetCue &&
        (presetCue.presetKey !== lastAutoServicePresetKey || nowMs - lastAutoServicePresetAtMs > 25_000) &&
        nowMs - lastAutoServicePresetAtMs > 12_000;
      const activeHymnProtected =
        (store.serviceState.liveSlide.type === 'hymn' || store.serviceState.liveSlide.type === 'lyric') &&
        Boolean(store.serviceState.singingDetected);
      if (presetCue && presetCooldownOk && (!activeHymnProtected || presetCue.confidence >= 0.94)) {
        const matchedPrepared = (store.preparedSlides || []).find(
          (ps) =>
            ps.presetKey === presetCue.presetKey ||
            ps.name.trim().toLowerCase() === presetCue.label.toLowerCase()
        );
        if (matchedPrepared) {
          setListeningMode(presetCue.mode, `Service transition: ${presetCue.label}`, presetCue.stage, activeChannel);
          const presetSlide = preparedSlideToProjectionSlide(
            matchedPrepared,
            store.serviceState.churchName,
            store.serviceState.churchLogoUrl
          );
          presetSlide.confidence = presetCue.confidence;
          presetSlide.verifiedSource = `Auto Service Transition (${presetCue.label})`;
          const shouldAutoProjectPreset =
            store.serviceState.autonomyMode === 'autonomous' && !store.serviceState.displayFrozen;
          engine.applySlideToPreviewOrLive(presetSlide, shouldAutoProjectPreset);
          lastAutoServicePresetAtMs = nowMs;
          lastAutoServicePresetKey = presetCue.presetKey;
          liveTickVersion++;
          entry.detectedIntent = `Service Transition: ${presetCue.label}`;
        }
      }
    }

    const channelTranscripts = store.transcripts.filter((t) => t.channel === activeChannel);
    const rollingWindowText = channelTranscripts
      .slice(-3)
      .map((t) => t.text)
      .join(' ');
    const lastTwoWindowText = channelTranscripts
      .slice(-2)
      .map((t) => t.text)
      .join(' ');
    const prevChannelEntry = channelTranscripts.length >= 2 ? channelTranscripts[channelTranscripts.length - 2] : null;

    const lowerTrimmed = lowerText.trim();
    const hymnAutoBlockedNow = isHymnOrSongAutoBlocked(store.serviceState);
    const effectiveHymnModeActive = !hymnAutoBlockedNow && store.serviceState.activeListeningMode === 'hymn';
    const effectiveRecentHymnal = !hymnAutoBlockedNow && recentHymnalContext;
    const effectiveAllowHymnal = !hymnAutoBlockedNow && (allowHymnalLookup || effectiveHymnModeActive);
    const preferredHymnalEdition =
      !hymnAutoBlockedNow
        ? songStore.detectHymnalEdition(text) ||
          (effectiveRecentHymnal ? lastSpokenHymnalContext.edition : null)
        : null;
    // Tier 1 Spoken Cue Trigger: strictly requires explicit hymnal cue or Hymn Mode — NEVER triggers
    // from bare numbers (dates/times/rooms) or when Announcements/Prayer/Sermon mode is active.
    const directSpokenHymn =
      !hymnLocked && !hymnAutoBlockedNow && effectiveAllowHymnal && !directParsedRef
        ? songStore.findHymnBySpokenInstruction(text, {
            allowBareNumber: effectiveHymnModeActive || effectiveRecentHymnal,
            preferredEdition: preferredHymnalEdition,
            hymnModeActive: effectiveHymnModeActive || effectiveRecentHymnal,
          })
        : null;

    const isRelativeHymnNav =
      !directSpokenHymn &&
      !directParsedRef &&
      !hymnAutoBlockedNow &&
      (store.serviceState.liveSlide.type === 'hymn' || store.serviceState.liveSlide.type === 'lyric') &&
      Boolean(store.serviceState.lyricSync.songId) &&
      /\b(?:next\s+(?:line|stanza|verse|slide)|previous\s+(?:line|stanza|verse|slide)|go\s+(?:back\s+)?to\s+(?:the\s+)?(?:chorus|refrain|bridge|stanza|verse)|(?:first|second|third|fourth|fifth|last|final)\s+(?:stanza|verse)|(?:stanza|verse)\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)|^(?:the\s+)?(?:refrain|chorus|bridge)$)\b/i.test(
        lowerTrimmed
      );

    const isRelativeScriptureNav = false;

    let directQuoteMatches =
      !directParsedRef && !isRelativeHymnNav && !isRelativeScriptureNav && !explicitHymnal && !directSpokenHymn
        ? preQuoteMatches
        : [];
    // Catch verbatim & paraphrased Bible quotations split across two consecutive speech chunks
    if (
      directQuoteMatches.length === 0 &&
      !directParsedRef &&
      !directSpokenHymn &&
      !isRelativeHymnNav &&
      !isRelativeScriptureNav &&
      !explicitHymnal &&
      !effectiveHymnModeActive &&
      !hasExplicitHymnalKeyword(lastTwoWindowText) &&
      lastTwoWindowText.length > rawSpokenText.trim().length + 4
    ) {
      const splitMatches = bibleStore.findPossibleVersesFromQuote(
        lastTwoWindowText,
        getPrimaryTranslation(),
        4,
        { strictLiveMode: true }
      );
      if (splitMatches.length > 0 && splitMatches[0].score >= 0.72) {
        const topRef = `${splitMatches[0].book} ${splitMatches[0].chapter}:${splitMatches[0].verse}`;
        if (!prevChannelEntry?.detectedIntent?.includes(topRef)) {
          directQuoteMatches = splitMatches;
        }
      }
    }

    // Allow split-chunk hymnal cues for BOTH numbers AND titles across all hymnals (ignored while locked or blocked)
    const allowRollingHymn =
      !hymnLocked &&
      !hymnAutoBlockedNow &&
      !directSpokenHymn &&
      !directParsedRef &&
      !isRelativeHymnNav &&
      !isRelativeScriptureNav &&
      directQuoteMatches.length === 0 &&
      (hasExplicitHymnalKeyword(lastTwoWindowText) || effectiveHymnModeActive || effectiveRecentHymnal) &&
      !/\bpoint\s+(?:number\s+)?/i.test(text);
    const rollingSpokenHymn = allowRollingHymn
      ? songStore.findHymnBySpokenInstruction(lastTwoWindowText, {
          allowBareNumber: effectiveHymnModeActive || effectiveRecentHymnal,
          preferredEdition: preferredHymnalEdition,
          hymnModeActive: true,
        })
      : null;

    // 1. Two-Tier Hymn Detection Engine (Spoken Cue Trigger + 80% Live Singing Match + Hard Lock)
    const spokenHymn =
      directSpokenHymn ||
      (rollingSpokenHymn &&
      (rollingSpokenHymn.matchReason === 'number' ||
        rollingSpokenHymn.matchReason === 'hymnal_title' ||
        rollingSpokenHymn.matchReason === 'title_cue' ||
        rollingSpokenHymn.matchReason === 'title_exact')
        ? rollingSpokenHymn
        : null);

    // Tier 2: Active singing unlocks full-database hymn & song lyric matching at >= 80% threshold
    // Strictly disabled whenever Announcements, Prayer, or Sermon mode is active
    const isExplicitWorshipSinging =
      !hymnAutoBlockedNow &&
      (store.serviceState.activeListeningMode === 'song' ||
        effectiveHymnModeActive ||
        Boolean(store.serviceState.singingDetected) ||
        (['Worship leader', 'Choir'].includes(activeChannel) &&
          ['High-energy praise', 'Slow worship', 'Choir ministration', 'Congregational hymns'].includes(
            store.serviceState.currentStage
          )));

    const shouldSkipLyricAlign =
      hymnLocked ||
      isRelativeHymnNav ||
      isRelativeScriptureNav ||
      Boolean(directParsedRef) ||
      Boolean(spokenHymn) ||
      !isExplicitWorshipSinging ||
      (directQuoteMatches.length > 0 && directQuoteMatches[0].score >= 0.72);

    let lyricSyncResult = shouldSkipLyricAlign
      ? null
      : songStore.alignLiveLyrics(
          text,
          store.serviceState.lyricSync.songId,
          store.serviceState.lyricSync.sectionId
        );
    // Also evaluate rolling 2-line singing window if single chunk didn't yet cross 80%
    if (
      !shouldSkipLyricAlign &&
      (!lyricSyncResult || lyricSyncResult.confidence < 0.8) &&
      lastTwoWindowText.length > text.length + 6
    ) {
      const windowSync = songStore.alignLiveLyrics(
        lastTwoWindowText,
        store.serviceState.lyricSync.songId,
        store.serviceState.lyricSync.sectionId
      );
      if (windowSync && (!lyricSyncResult || windowSync.confidence > lyricSyncResult.confidence)) {
        lyricSyncResult = windowSync;
      }
    }

    // Strict 80% singing match threshold to automatically load a hymn/song onto the display
    const SINGING_MATCH_THRESHOLD = 0.8;
    const validLyricSync =
      lyricSyncResult && lyricSyncResult.confidence >= SINGING_MATCH_THRESHOLD
        ? lyricSyncResult
        : null;

    const preferSpokenHymn =
      Boolean(spokenHymn) &&
      (spokenHymn!.matchReason === 'number' ||
        spokenHymn!.matchReason === 'hymnal_title' ||
        spokenHymn!.matchReason === 'title_cue' ||
        spokenHymn!.matchReason === 'title_exact' ||
        spokenHymn!.requestedSectionIndex !== undefined ||
        !validLyricSync);

    let activeSongAction: Record<string, unknown> | null = null;
    if (!hymnLocked && spokenHymn && preferSpokenHymn) {
      const targetIdx = Math.min(
        spokenHymn.song.sections.length - 1,
        Math.max(0, spokenHymn.requestedSectionIndex ?? 0)
      );
      const targetSection = spokenHymn.song.sections[targetIdx];
      const nextSection = spokenHymn.song.sections[targetIdx + 1] || null;
      const nextLine = targetSection.lines[1] || nextSection?.lines[0] || null;

      const slide = buildSongSectionSlide(spokenHymn.song, targetSection, 0, nextLine);
      slide.confidence = 0.96;

      const ls = store.serviceState.lyricSync;
      ls.songId = spokenHymn.song.id;
      ls.songTitle = spokenHymn.song.title;
      ls.sectionId = targetSection.id;
      ls.sectionLabel = targetSection.label;
      ls.lineIndex = 0;
      ls.nextLineText = nextLine;
      ls.confidence = 0.96;
      ls.matchedTokens = [];
      if (!ls.songHistoryIds.includes(spokenHymn.song.id)) {
        ls.songHistoryIds.push(spokenHymn.song.id);
      }

      if (store.serviceState.autoModeSwitchingEnabled !== false && spokenHymn.song.category === 'hymn') {
        setListeningMode('hymn', `Hymn detected: ${spokenHymn.song.title}`, 'Congregational hymns', activeChannel);
      }

      const shouldProject =
        store.serviceState.autonomyMode === 'autonomous' && !store.serviceState.displayFrozen;
      engine.applySlideToPreviewOrLive(slide, shouldProject);
      // Hard Screen Lock: the instant a hymn is loaded via spoken cue, lock it until operator manually overrides
      lockActiveHymn(spokenHymn.song, 'Spoken cue trigger');
      if (shouldProject && nextSection) {
        store.serviceState.previewSlide = buildSongSectionSlide(
          spokenHymn.song,
          nextSection,
          0,
          nextSection.lines[1] || spokenHymn.song.sections[targetIdx + 2]?.lines[0] || null
        );
      }
      liveTickVersion++;
      entry.detectedIntent = `Hymnal Cue (Locked): ${spokenHymn.song.title} (${targetSection.label})`;
      activeSongAction = {
        songTitle: spokenHymn.song.title,
        section: targetSection.label,
        confidence: 0.96,
        locked: true,
      };
    } else if (!hymnLocked && validLyricSync) {
      const ls = store.serviceState.lyricSync;
      const isRepeatSection =
        ls.songId === validLyricSync.song.id &&
        ls.sectionId === validLyricSync.section.id;
      const isMedleySwitch = Boolean(ls.songId && ls.songId !== validLyricSync.song.id);

      ls.songId = validLyricSync.song.id;
      ls.songTitle = validLyricSync.song.title;
      ls.sectionId = validLyricSync.section.id;
      ls.sectionLabel = validLyricSync.section.label;
      ls.lineIndex = validLyricSync.lineIndex;
      ls.nextLineText = validLyricSync.nextLineText;
      ls.confidence = validLyricSync.confidence;
      ls.repetitionCount = isRepeatSection ? ls.repetitionCount + 1 : 1;
      ls.matchedTokens = validLyricSync.matchedTokens;
      ls.isSpontaneousOrMedley = isMedleySwitch;
      if (!ls.songHistoryIds.includes(validLyricSync.song.id)) {
        ls.songHistoryIds.push(validLyricSync.song.id);
      }

      const slide = buildSongSectionSlide(
        validLyricSync.song,
        validLyricSync.section,
        validLyricSync.lineIndex,
        validLyricSync.nextLineText
      );
      slide.confidence = validLyricSync.confidence;

      if (store.serviceState.autoModeSwitchingEnabled !== false && validLyricSync.song.category === 'hymn') {
        setListeningMode(
          'hymn',
          `Live singing matched (${Math.round(validLyricSync.confidence * 100)}%): ${validLyricSync.song.title}`,
          'Congregational hymns',
          activeChannel
        );
      }

      const autoProjectMatchedHymn =
        store.serviceState.autonomyMode === 'autonomous' && !store.serviceState.displayFrozen;
      engine.applySlideToPreviewOrLive(slide, autoProjectMatchedHymn);
      // Hard Screen Lock: the instant a hymn reaches >=80% singing match and loads, lock it
      lockActiveHymn(
        validLyricSync.song,
        `Live singing match (${Math.round(validLyricSync.confidence * 100)}%)`
      );
      if (autoProjectMatchedHymn) {
        const curSecIdx = validLyricSync.song.sections.findIndex(
          (sec) => sec.id === validLyricSync.section.id
        );
        const nextSec = curSecIdx >= 0 ? validLyricSync.song.sections[curSecIdx + 1] || null : null;
        if (nextSec) {
          store.serviceState.previewSlide = buildSongSectionSlide(
            validLyricSync.song,
            nextSec,
            0,
            nextSec.lines[1] || null
          );
        }
      }
      liveTickVersion++;
      entry.detectedIntent =
        validLyricSync.song.category === 'hymn'
          ? `Live Singing Match (${Math.round(validLyricSync.confidence * 100)}%, Locked): ${validLyricSync.song.title} (${validLyricSync.section.label})`
          : `Lyric Sync (${Math.round(validLyricSync.confidence * 100)}%, Locked): ${validLyricSync.song.title} (${validLyricSync.section.label})`;
      activeSongAction = {
        songTitle: validLyricSync.song.title,
        section: validLyricSync.section.label,
        confidence: validLyricSync.confidence,
        medleyDetected: isMedleySwitch,
        locked: true,
      };
    }

    // 2. Immediate Verified Bible Reference Check (latest text + rolling window only when current chunk continues a ref)
    const currentWordsCount = text.trim().split(/\s+/).filter(Boolean).length;
    const hasStrongDirectQuote = directQuoteMatches.length > 0 && directQuoteMatches[0].score >= 0.72;
    const hasRefKeyword = /\b(?:verse|chapter|vs\.?|v\.?\s*\d|\d{1,3})\b/i.test(text);
    const hasSmallNumberWord = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(text);
    const prevWasScripture = Boolean(prevChannelEntry?.detectedIntent?.startsWith('Scripture:'));
    const looksLikeRefContinuation =
      !explicitHymnal &&
      !isRelativeScriptureNav &&
      !isRelativeHymnNav &&
      !hasStrongDirectQuote &&
      !prevWasScripture &&
      (hasRefKeyword || (hasSmallNumberWord && currentWordsCount <= 5)) &&
      !/\b(?:point\s+(?:number\s+)?|write\s+this\s+down|quote\s+this|key\s+point|take\s+note|remember\s+this)\b/i.test(
        text
      );
    const rollingParsedRef =
      !directParsedRef && looksLikeRefContinuation
        ? bibleStore.parseSpokenReference(lastTwoWindowText)
        : null;
    const rollingRefTitle = rollingParsedRef
      ? `${rollingParsedRef.book} ${rollingParsedRef.chapter}:${rollingParsedRef.verse}`
      : '';
    const parsedRef =
      directParsedRef ||
      (rollingParsedRef && prevChannelEntry?.detectedIntent !== `Scripture: ${rollingRefTitle}`
        ? rollingParsedRef
        : null);

    let verifiedScriptureSlide: ProjectionSlide | null = null;
    if (parsedRef) {
      const customCueTrans = cueManagerStore.resolveCustomTranslationInUtterance(text);
      if (customCueTrans) {
        store.serviceState.primaryTranslation = customCueTrans;
      }
      const inferredFromRefLine =
        !parsedRef.translation && !customCueTrans
          ? maybeAutoSwitchTranslationFromWording(
              text,
              parsedRef.book,
              parsedRef.chapter,
              parsedRef.verse
            )
          : null;
      const primaryTrans =
        customCueTrans || parsedRef.translation || inferredFromRefLine || getPrimaryTranslation();
      const dualTrans = getDualTranslation();
      verifiedScriptureSlide = await buildScriptureSlideAsync(
        parsedRef.book,
        parsedRef.chapter,
        parsedRef.verse,
        primaryTrans,
        dualTrans
      );
      if (verifiedScriptureSlide) {
        verifiedScriptureSlide.scriptureMatchKind = 'reference';
        verifiedScriptureSlide.similarityScore = 1.0;
        verifiedScriptureSlide.matchReason = '100% Explicit Scripture Reference';
        if (inferredFromRefLine) {
          verifiedScriptureSlide.inferredTranslation = inferredFromRefLine;
        }
        const inProtectedNonSermonStage = [
          'Opening prayer',
          'Intercessory prayer',
          'Altar call',
          'Announcements',
          'Offering',
          'Benediction',
          'Choir ministration',
          'Congregational hymns',
          'High-energy praise',
          'Slow worship',
        ].includes(store.serviceState.currentStage);
        if (
          store.serviceState.autoModeSwitchingEnabled !== false &&
          (store.serviceState.activeListeningMode === 'song' ||
            store.serviceState.activeListeningMode === 'auto') &&
          !inProtectedNonSermonStage &&
          store.serviceState.autoModeReason !== 'Selected by operator' &&
          !store.serviceState.singingDetected
        ) {
          setListeningMode('sermon', 'Scripture reference detected', 'Main sermon', activeChannel);
        }
        const manualOverrideBlocking =
          Boolean(store.serviceState.scriptureLocked) || Boolean(store.serviceState.autoScripturePaused);
        const shouldAutoProject =
          store.serviceState.autonomyMode === 'autonomous' && !manualOverrideBlocking;
        engine.applySlideToPreviewOrLive(verifiedScriptureSlide, shouldAutoProject);
        if (manualOverrideBlocking) {
          engine.enqueueSuggestion(verifiedScriptureSlide);
        }
        agentEventBus.updateAgent('agent2_scripture', {
          status: 'active',
          incrementCount: true,
          detail: manualOverrideBlocking
            ? `Queued ${verifiedScriptureSlide.title} (Live Locked/Paused)`
            : `${shouldAutoProject ? 'Live' : 'Preview'}: ${verifiedScriptureSlide.title} (100%)`,
        });
        agentEventBus.emit('scripture.broadcast.ready', {
          reference: verifiedScriptureSlide.title,
          score: 100,
          autoProjected: shouldAutoProject,
          locked: manualOverrideBlocking,
        });
        if (shouldAutoProject) {
          const nextV = await bibleStore.lookupAdjacentVerseVerified(
            parsedRef.book,
            parsedRef.chapter,
            parsedRef.verse,
            1,
            primaryTrans
          );
          if (nextV) {
            const nextPreview = await buildScriptureSlideAsync(
              nextV.book,
              nextV.chapter,
              nextV.verse,
              primaryTrans,
              dualTrans
            );
            if (nextPreview) {
              store.serviceState.previewSlide = nextPreview;
            }
          }
        }
        entry.detectedIntent = `Scripture: ${verifiedScriptureSlide.title}`;
        store.sermon.scriptureIndex.unshift({
          reference: verifiedScriptureSlide.title,
          translation: primaryTrans,
          context: text.slice(0, 90),
          timestamp,
        });
        store.customVerses = bibleStore.getCustomVerses();
      }
    } else if (
      !activeSongAction &&
      (store.serviceState.liveSlide.type === 'hymn' || store.serviceState.liveSlide.type === 'lyric') &&
      store.serviceState.lyricSync.songId &&
      /\b(?:next\s+(?:line|stanza|verse|slide)|previous\s+(?:line|stanza|verse|slide)|go\s+(?:back\s+)?to\s+(?:chorus|refrain|bridge|stanza|verse)|(?:first|second|third|fourth|fifth|last|final)\s+(?:stanza|verse)|(?:stanza|verse)\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)|refrain|chorus|bridge)\b/i.test(text)
    ) {
      const activeSong = songStore.getSongById(store.serviceState.lyricSync.songId);
      if (activeSong && activeSong.sections.length > 0) {
        const cues = buildChronologicalHymnCues(activeSong, 2);
        const curCueIdx = findHymnCueIndexForSlide(
          activeSong,
          store.serviceState.liveSlide,
          store.serviceState.lyricSync,
          2
        );
        const curIdx = Math.max(
          0,
          activeSong.sections.findIndex((sec) => sec.id === store.serviceState.lyricSync.sectionId)
        );
        let targetCueIdx: number | null = null;
        let targetIdx = curIdx;

        if (/\b(?:next\s+(?:line|slide))\b/i.test(lowerText)) {
          targetCueIdx = Math.min(cues.length - 1, curCueIdx + 1);
        } else if (/\b(?:previous\s+(?:line|slide)|go\s+back)\b/i.test(lowerText) && !/\b(?:stanza|verse|chorus|refrain|bridge)\b/i.test(lowerText)) {
          targetCueIdx = Math.max(0, curCueIdx - 1);
        } else if (/\b(?:refrain|chorus)\b/i.test(lowerText)) {
          const idx = activeSong.sections.findIndex(
            (s) => s.type === 'refrain' || s.type === 'chorus' || /refrain|chorus/i.test(s.label)
          );
          if (idx >= 0) targetIdx = idx;
        } else if (/\bbridge\b/i.test(lowerText)) {
          const idx = activeSong.sections.findIndex(
            (s) => s.type === 'bridge' || /bridge/i.test(s.label)
          );
          if (idx >= 0) targetIdx = idx;
        } else if (/\b(?:last|final)\s+(?:stanza|verse)\b/i.test(lowerText)) {
          targetIdx = activeSong.sections.length - 1;
        } else if (/\b(?:previous|go back)\b/i.test(lowerText)) {
          targetIdx = Math.max(0, curIdx - 1);
        } else if (/\bnext\b/i.test(lowerText)) {
          targetIdx = Math.min(activeSong.sections.length - 1, curIdx + 1);
        } else {
          const m =
            lowerText.match(/\b(?:stanza|verse)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b/i) ||
            lowerText.match(/\b(first|second|third|fourth|fifth)\s+(?:stanza|verse)\b/i);
          if (m) {
            const mapOrd: Record<string, number> = {
              one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4,
              five: 5, fifth: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
            };
            const n = /^\d+$/.test(m[1]) ? Number(m[1]) : mapOrd[m[1].toLowerCase()];
            if (n && n >= 1) {
              const labelIdx = activeSong.sections.findIndex((s) =>
                new RegExp(`\\b(?:stanza|verse)\\s+${n}\\b`, 'i').test(s.label)
              );
              if (labelIdx >= 0) {
                targetIdx = labelIdx;
              } else {
                const stanzas = activeSong.sections
                  .map((sec, idx) => ({ sec, idx }))
                  .filter(({ sec }) => sec.type === 'stanza' || sec.type === 'verse' || /stanza|verse/i.test(sec.label));
                if (stanzas[n - 1]) targetIdx = stanzas[n - 1].idx;
              }
            }
          }
        }

        const slide =
          targetCueIdx !== null && cues.length > 0
            ? buildChronologicalHymnSlide(activeSong, targetCueIdx, 2)!
            : buildSongSectionSlide(
                activeSong,
                activeSong.sections[targetIdx],
                0,
                activeSong.sections[targetIdx].lines[1] || activeSong.sections[targetIdx + 1]?.lines[0] || null
              );
        slide.confidence = 0.96;
        const resolvedCueIdx = typeof slide.hymnCueIndex === 'number' ? slide.hymnCueIndex : 0;
        const resolvedCue = cues[resolvedCueIdx];
        store.serviceState.lyricSync.sectionId = slide.sectionId || activeSong.sections[targetIdx].id;
        store.serviceState.lyricSync.sectionLabel = resolvedCue?.sectionLabel || activeSong.sections[targetIdx].label;
        store.serviceState.lyricSync.lineIndex = slide.lineIndex ?? 0;
        store.serviceState.lyricSync.nextLineText = slide.nextLinePreview || null;

        const shouldProject = store.serviceState.autonomyMode === 'autonomous';
        engine.applySlideToPreviewOrLive(slide, shouldProject);
        if (shouldProject && resolvedCueIdx + 1 < cues.length) {
          const nextCueSlide = buildChronologicalHymnSlide(activeSong, resolvedCueIdx + 1, 2);
          if (nextCueSlide) store.serviceState.previewSlide = nextCueSlide;
        }
        entry.detectedIntent = `Hymnal Nav: ${activeSong.title} (${slide.subtitle?.split('·')[0].trim() || activeSong.sections[targetIdx].label})`;
        activeSongAction = { songTitle: activeSong.title, section: slide.subtitle?.split('·')[0].trim() || '', confidence: 0.96 };
      }
    }

    // 2b. Follow-up reading translation detection right after an explicit anchor reference
    if (
      !parsedRef &&
      !verifiedScriptureSlide &&
      !activeSongAction &&
      !explicitHymnal &&
      store.serviceState.activeScriptureAnchor &&
      store.serviceState.autoDetectTranslation !== false
    ) {
      const anchor = store.serviceState.activeScriptureAnchor;
      const anchorAgeMs = Date.now() - Date.parse(anchor.timestamp || '');
      if (
        Number.isFinite(anchorAgeMs) &&
        anchorAgeMs >= 0 &&
        anchorAgeMs <= 45_000 &&
        text.trim().split(/\s+/).length >= 5
      ) {
        const switched = maybeAutoSwitchTranslationFromWording(
          text,
          anchor.book,
          anchor.chapter,
          anchor.verse
        );
        if (switched) {
          const anchorTitle = `${anchor.book} ${anchor.chapter}:${anchor.verse}`;
          if (
            store.serviceState.liveSlide.type === 'scripture' &&
            store.serviceState.liveSlide.title.toLowerCase() === anchorTitle.toLowerCase()
          ) {
            const refreshed = await buildScriptureSlideAsync(
              anchor.book,
              anchor.chapter,
              anchor.verse,
              switched,
              getDualTranslation()
            );
            if (refreshed) {
              refreshed.scriptureMatchKind = store.serviceState.liveSlide.scriptureMatchKind || 'reference';
              refreshed.inferredTranslation = switched;
              engine.applySlideToPreviewOrLive(refreshed, true);
              verifiedScriptureSlide = refreshed;
              entry.detectedIntent = `Translation Auto-Detected: ${switched} (${anchorTitle})`;
            }
          }
        }
      }
    }

    // 2b. Active-Passage Continuation Detector (STRICTLY Sermon Mode ONLY):
    // When the preacher is reading aloud from an active scripture anchor and continues into the next verse
    // without repeating the reference, detect the continuation immediately during Sermon Mode.
    const modePolicy = getModeDetectionPolicy(store.serviceState);
    if (
      modePolicy.allowParaphraseAndStory &&
      !parsedRef &&
      !verifiedScriptureSlide &&
      !activeSongAction &&
      !explicitHymnal &&
      store.serviceState.activeScriptureAnchor
    ) {
      const anchor = store.serviceState.activeScriptureAnchor;
      const anchorAgeMs = Date.now() - Date.parse(anchor.timestamp || '');
      const spokenWordCount = rawSpokenText.trim().split(/\s+/).filter(Boolean).length;
      if (Number.isFinite(anchorAgeMs) && anchorAgeMs >= 0 && anchorAgeMs <= 180_000 && spokenWordCount >= 5) {
        const primaryTrans = getPrimaryTranslation();
        let bestNext: { verse: number; sim: number } | null = null;
        for (let offset = 1; offset <= 3; offset++) {
          const candVerse = anchor.verse + offset;
          const exists = bibleStore.lookupVerse(anchor.book, anchor.chapter, candVerse, primaryTrans);
          if (!exists) break;
          const sim = Math.max(
            bibleStore.computeVerseSimilarity(rawSpokenText, anchor.book, anchor.chapter, candVerse, primaryTrans),
            bibleStore.computeVerseSimilarity(lastTwoWindowText, anchor.book, anchor.chapter, candVerse, primaryTrans)
          );
          if (sim >= 0.5 && (!bestNext || sim > bestNext.sim)) {
            bestNext = { verse: candVerse, sim };
          }
        }
        if (bestNext) {
          const nextSlide = await buildScriptureSlideAsync(
            anchor.book,
            anchor.chapter,
            bestNext.verse,
            primaryTrans,
            getDualTranslation()
          );
          if (nextSlide) {
            const pct = Math.round(bestNext.sim * 100);
            const isVerbatimCont = bestNext.sim >= 0.68;
            nextSlide.confidence = bestNext.sim;
            nextSlide.similarityScore = bestNext.sim;
            nextSlide.scriptureMatchKind = isVerbatimCont ? 'verbatim_quote' : 'paraphrase';
            nextSlide.matchReason = `${pct}% Reading Continuation (${anchor.book} ${anchor.chapter}:${bestNext.verse})`;
            nextSlide.subtitle = `${nextSlide.subtitle || `${nextSlide.title} · ${primaryTrans}`} · ${pct}% Continuation`;
            nextSlide.verifiedSource = `Reading Continuation (${primaryTrans})`;
            const manualOverrideBlocking =
              Boolean(store.serviceState.scriptureLocked) || Boolean(store.serviceState.autoScripturePaused);
            const shouldAutoAdvance =
              store.serviceState.autonomyMode === 'autonomous' &&
              !manualOverrideBlocking &&
              bestNext.sim >= 0.66;
            if (shouldAutoAdvance) {
              engine.applySlideToPreviewOrLive(nextSlide, true);
              verifiedScriptureSlide = nextSlide;
              lastLiveScriptureAtMs = Date.now();
            } else {
              engine.enqueueSuggestion(nextSlide);
              if (!manualOverrideBlocking) {
                store.serviceState.previewSlide = nextSlide;
              }
            }
            entry.detectedIntent = `Scripture Continuation: ${nextSlide.title} (${pct}%)`;
          }
        }
      }
    }

    // 3. Agent 2: Mode-Gated Verbatim/Paraphrase/Story Detector + Screen Lock Guard
    // - Sermon Mode: full detection (references, verbatim quotes, >=80% paraphrases, stories, radar)
    // - Outside Sermon Mode (Prayer, Worship, Hymns, Slides, Choir, Announcements, etc.):
    //   EXPLICIT SCRIPTURE REFERENCES ONLY — quotes, paraphrases, stories, and radar are strictly disabled!
    const blockedByHighConfWorship =
      Boolean(spokenHymn) ||
      (Boolean(activeSongAction) &&
        Boolean(store.serviceState.singingDetected) &&
        Number(activeSongAction?.confidence || 0) >= 0.88);
    let suggestedVerseCount = 0;
    if (
      modePolicy.allowParaphraseAndStory &&
      !parsedRef &&
      !verifiedScriptureSlide &&
      !isRelativeScriptureNav &&
      !isRelativeHymnNav &&
      !blockedByHighConfWorship
    ) {
      const dualTrans = getDualTranslation();
      let strongQuoteMatches = directQuoteMatches;

      // Also scan 3-sentence rolling window when a longer Bible quote/paraphrase spans multiple speech chunks
      if (
        strongQuoteMatches.length === 0 &&
        !explicitHymnal &&
        !hasExplicitHymnalKeyword(rollingWindowText) &&
        rollingWindowText.length > lastTwoWindowText.length + 6
      ) {
        const windowMatches = bibleStore.findPossibleVersesFromQuote(
          rollingWindowText,
          getPrimaryTranslation(),
          3,
          { strictLiveMode: true }
        );
        if (windowMatches.length > 0 && windowMatches[0].score >= 0.72) {
          const topRef = `${windowMatches[0].book} ${windowMatches[0].chapter}:${windowMatches[0].verse}`;
          if (!prevChannelEntry?.detectedIntent?.includes(topRef)) {
            strongQuoteMatches = windowMatches;
          }
        }
      }

      const excludeRefs = new Set(
        strongQuoteMatches.map((m) => `${m.book}|${m.chapter}|${m.verse}`)
      );

      // Biblical story / parable cue runs ONLY in Sermon Mode (disabled in Hymn/Song and all other modes)
      const storyCue = modePolicy.allowParaphraseAndStory
        ? matchBiblicalStoryCue(rawSpokenText) ||
          matchBiblicalStoryCue(lastTwoWindowText || rawSpokenText) ||
          matchBiblicalStoryCue(rollingWindowText || rawSpokenText)
        : null;
      const storySlideList: ProjectionSlide[] = [];
      if (storyCue && !excludeRefs.has(`${storyCue.book}|${storyCue.chapter}|${storyCue.verse}`)) {
        const storySlide = await buildScriptureSlideAsync(
          storyCue.book,
          storyCue.chapter,
          storyCue.verse,
          getPrimaryTranslation(),
          dualTrans
        );
        if (storySlide) {
          const pct = Math.round(storyCue.score * 100);
          storySlide.confidence = storyCue.score;
          storySlide.similarityScore = storyCue.score;
          storySlide.scriptureMatchKind = 'paraphrase';
          storySlide.matchReason = storyCue.reason;
          storySlide.subtitle = `${storySlide.subtitle || `${storyCue.book} ${storyCue.chapter}:${storyCue.verse}`} · ${pct}% Story Match`;
          storySlide.verifiedSource = `Agent 2 Story Match (${storyCue.storyTitle})`;
          storySlideList.push(storySlide);
          excludeRefs.add(`${storyCue.book}|${storyCue.chapter}|${storyCue.verse}`);
        }
      }

      // If strong scripture quote or biblical story was spoken, release any accidental auto-detected Song mode
      if (
        (strongQuoteMatches.length > 0 && strongQuoteMatches[0].score >= 0.78) ||
        storySlideList.length > 0
      ) {
        if (
          store.serviceState.activeListeningMode === 'song' &&
          store.serviceState.autoModeReason === 'Melodic singing detected'
        ) {
          store.serviceState.singingDetected = false;
          setListeningMode('sermon', 'Bible quote/story detected', 'Main sermon', activeChannel);
        }
      }

      // Radar suggestions run ONLY in Sermon Mode (never interrupt Hymns, Prayer, Choir, or Prepared Slides)
      const suppressRadarForHymn =
        !modePolicy.allowRadar ||
        explicitHymnal ||
        (hymnModeActive && strongQuoteMatches.length === 0 && storySlideList.length === 0);
      const radarSource =
        !suppressRadarForHymn && rawSpokenText.trim().split(/\s+/).length >= 3
          ? rawSpokenText
          : !suppressRadarForHymn && lastTwoWindowText.trim().split(/\s+/).length >= 4
          ? lastTwoWindowText
          : '';
      const radarMatches =
        !suppressRadarForHymn && strongQuoteMatches.length < 3 && radarSource
          ? bibleStore.findScripturalRadarSuggestions(
              radarSource,
              getPrimaryTranslation(),
              Math.max(1, 3 - strongQuoteMatches.length),
              excludeRefs
            )
          : [];

      const quoteMatches = [...strongQuoteMatches, ...radarMatches];

      if (quoteMatches.length > 0 || storySlideList.length > 0) {
        const inferredQuoteTrans =
          strongQuoteMatches.length > 0 && strongQuoteMatches[0].score >= 0.75
            ? maybeAutoSwitchTranslationFromWording(
                text,
                strongQuoteMatches[0].book,
                strongQuoteMatches[0].chapter,
                strongQuoteMatches[0].verse
              )
            : null;
        const displayTrans = inferredQuoteTrans || getPrimaryTranslation();
        suggestedVerseCount = quoteMatches.length + storySlideList.length;
        const builtSlides: ProjectionSlide[] = [...storySlideList];
        for (let idx = 0; idx < quoteMatches.length; idx++) {
          const qm = quoteMatches[idx];
          const targetTrans = displayTrans || qm.translation;
          const slide = await buildScriptureSlideAsync(
            qm.book,
            qm.chapter,
            qm.verse,
            targetTrans,
            dualTrans
          );
          if (slide) {
            const isVerbatim = qm.matchType === 'verbatim_quote';
            const sim = qm.textualSimilarity ?? qm.score;
            const pct = Math.round(sim * 100);
            const isRadar = pct < 45 && !isVerbatim;
            slide.confidence = qm.score;
            slide.similarityScore = sim;
            slide.scriptureMatchKind = isVerbatim ? 'verbatim_quote' : 'paraphrase';
            slide.matchReason = isVerbatim
              ? `${pct}% Verbatim Bible Quote (${targetTrans})`
              : isRadar
              ? `${pct}% Keyword & Thematic Radar`
              : `${pct}% Paraphrase Match (${targetTrans})`;
            if (idx === 0 && inferredQuoteTrans) {
              slide.inferredTranslation = inferredQuoteTrans;
            }
            slide.subtitle = `${slide.subtitle || `${qm.book} ${qm.chapter}:${qm.verse} · ${targetTrans}`} · ${pct}% ${
              isVerbatim ? 'Verbatim' : isRadar ? 'Radar' : 'Paraphrase'
            }`;
            slide.verifiedSource = isVerbatim
              ? `Direct Bible Quote (${targetTrans})`
              : isRadar
              ? `Scriptural Radar (${targetTrans})`
              : `Bible Paraphrase (${targetTrans})`;
            builtSlides.push(slide);
          }
        }

        // Sort candidate slides strictly descending by similarity/confidence score
        builtSlides.sort(
          (a, b) =>
            (b.similarityScore ?? b.confidence ?? 0) - (a.similarityScore ?? a.confidence ?? 0)
        );

        // Enqueue this utterance's candidates (sorted descending within this turn, newest turn ALWAYS at top)
        // so stale 100% references from earlier in the sermon NEVER starve or bury fresh paraphrases/stories!
        for (let i = builtSlides.length - 1; i >= 0; i--) {
          const sugSlide = builtSlides[i];
          engine.enqueueSuggestion(sugSlide);
        }

        const topSlide = builtSlides[0];
        const topScore = topSlide ? (topSlide.similarityScore ?? topSlide.confidence ?? 0) : 0;
        const effectiveThreshold = Math.max(
          0.8,
          typeof store.serviceState.paraphraseAutoThreshold === 'number'
            ? store.serviceState.paraphraseAutoThreshold
            : PARAPHRASE_AUTO_THRESHOLD
        );
        const manualOverrideBlocking =
          Boolean(store.serviceState.scriptureLocked) || Boolean(store.serviceState.autoScripturePaused);

        if (topSlide) {
          agentEventBus.emit('scripture.match.scored', {
            reference: topSlide.title,
            score: Math.round(topScore * 100),
            threshold: Math.round(effectiveThreshold * 100),
            reason: topSlide.matchReason,
          });
          // Pre-load Preview immediately for all detected quotes, paraphrases (>=56%), and stories
          // while keeping the strict >=80% gate for Auto-Live broadcast.
          if (!activeSongAction && !manualOverrideBlocking && (topScore >= 0.56 || storySlideList.length > 0)) {
            store.serviceState.previewSlide = topSlide;
          }
          const sermonModeActive = computeSermonModeActive(store.serviceState);
          store.serviceState.sermonModeActive = sermonModeActive;

          // Section 5.2 — 80% Automatic Broadcast Routing Rule (STRICTLY Sermon Mode ONLY)
          const meets80Rule =
            sermonModeActive &&
            modePolicy.allowParaphraseAndStory &&
            strongQuoteMatches.length > 0 &&
            shouldAutoProjectBibleQuote(strongQuoteMatches, {
              sermonModeActive,
              threshold: effectiveThreshold,
            });
          const canAutoBroadcast =
            store.serviceState.autonomyMode === 'autonomous' &&
            !manualOverrideBlocking &&
            meets80Rule;

          if (canAutoBroadcast) {
            engine.applySlideToPreviewOrLive(topSlide, true);
            lastLiveScriptureAtMs = Date.now();
            agentEventBus.updateAgent('agent2_scripture', {
              status: 'active',
              incrementCount: true,
              detail: `Auto-Live ${topSlide.title} (${Math.round(topScore * 100)}%)`,
            });
            agentEventBus.emit('scripture.broadcast.ready', {
              reference: topSlide.title,
              score: Math.round(topScore * 100),
              autoProjected: true,
            });
          } else {
            agentEventBus.updateAgent('agent2_scripture', {
              status: 'active',
              incrementCount: true,
              detail: `Suggested ${topSlide.title} (${Math.round(topScore * 100)}% < 80% gate)`,
            });
            agentEventBus.emit('scripture.suggestion.updated', {
              topReference: topSlide.title,
              score: Math.round(topScore * 100),
              count: builtSlides.length,
            });
          }
        }
        entry.detectedIntent =
          builtSlides.length > 0
            ? `Scripture Match: ${builtSlides
                .slice(0, 3)
                .map((m) => `${m.title} (${Math.round((m.similarityScore ?? m.confidence ?? 0) * 100)}%)`)
                .join(' · ')}`
            : undefined;
      }
    }

    if (store.serviceState.liveSlide.type === 'scripture' && verifiedScriptureSlide) {
      lastLiveScriptureAtMs = Date.now();
    }

    // 4. Live Sermon Key Point, Punchline & Verbatim Quote Detector
    // STRICTLY Sermon Mode ONLY + STRICT X-minute cooldown (blocks both generation and projection until elapsed)
    const isWorshipOnlyChannel = ['Worship leader', 'Choir', 'Instruments'].includes(activeChannel);
    const hasStrongBibleQuote = directQuoteMatches.length > 0 && directQuoteMatches[0].score >= 0.72;
    const inSermonModeNow = computeSermonModeActive(store.serviceState);
    const nowKeyPointMs = Date.now();
    const modeAllowsKeyPoints =
      inSermonModeNow &&
      !store.serviceState.singingDetected &&
      isKeyPointIntervalElapsed(store.serviceState, nowKeyPointMs);
    if (
      modeAllowsKeyPoints &&
      !parsedRef &&
      !verifiedScriptureSlide &&
      !activeSongAction &&
      !explicitHymnal &&
      !isRelativeHymnNav &&
      !isRelativeScriptureNav &&
      !isWorshipOnlyChannel &&
      !hasStrongBibleQuote &&
      !entry.detectedIntent?.startsWith('Director Cue:')
    ) {
      const existingPoints = [
        ...store.sermon.quotes.slice(0, 12).map((q) => q.text),
        ...store.sermon.keyTakeaways.slice(0, 8),
      ];
      const nowMs = nowKeyPointMs;
      const allowHeuristic = nowMs - lastHeuristicKeyPointAt >= getKeyPointIntervalMs(store.serviceState);
      const detected =
        detectLiveSermonKeyPoint(text, existingPoints, allowHeuristic) ||
        (lastTwoWindowText.length > text.length + 10
          ? detectLiveSermonKeyPoint(lastTwoWindowText, existingPoints, allowHeuristic)
          : null);
      if (detected) {
        lastHeuristicKeyPointAt = nowMs;
        const isVerbatim = detected.contentType === 'verbatim';
        const quoteId = `q-${nowMs}`;
        const speaker = store.sermon.speaker || 'Guest Minister';
        const churchName = store.serviceState.churchName || 'Grace Covenant Sanctuary';
        const pointSlide: ProjectionSlide = {
          id: `slide-kp-${quoteId}`,
          type: isVerbatim ? 'quotation' : 'key_point',
          title: isVerbatim ? speaker : detected.label,
          body: detected.text,
          subtitle: formatAttributionSubtitle(speaker, churchName),
          metadataLine: formatAttributionMeta(churchName, store.sermon.title),
          themeId: 'theme-sermon',
          isVerbatimQuote: isVerbatim,
          verifiedSource: isVerbatim
            ? 'Verbatim Spoken Quote'
            : `${detected.label} · ${Math.round(detected.confidence * 100)}%`,
          confidence: detected.confidence,
          timestamp,
        };
        const { projectedLive } = engine.applySlideToPreviewOrLive(pointSlide, false, { isManual: false });
        if (projectedLive) {
          const ivMs = getKeyPointIntervalMs(store.serviceState);
          store.serviceState.lastKeyPointBroadcastAt = timestamp;
          store.serviceState.nextKeyPointBroadcastAt = new Date(nowMs + ivMs).toISOString();
        }
        store.sermon.quotes.unshift({
          id: quoteId,
          contentType: detected.contentType,
          text: detected.text,
          speaker,
          churchName,
          sermonTitle: store.sermon.title,
          confidence: detected.confidence,
          status: projectedLive ? 'projected' : 'pending',
          broadcastedAt: projectedLive ? timestamp : null,
          timestamp,
        });
        if (!isVerbatim && !isNearDuplicateText(detected.text, store.sermon.keyTakeaways)) {
          store.sermon.keyTakeaways.unshift(detected.text);
          if (store.sermon.keyTakeaways.length > 24) {
            store.sermon.keyTakeaways = store.sermon.keyTakeaways.slice(0, 24);
          }
        }
        if (
          detected.isNumberedPoint &&
          !store.sermon.outline.some((o) => o.title.toLowerCase() === detected.text.toLowerCase())
        ) {
          store.sermon.outline.push({
            id: `out-${nowMs}`,
            title: detected.text,
            subpoints: [],
            scriptures: [],
            illustrations: [],
          });
        }
        entry.detectedIntent = isVerbatim
          ? `Verbatim Quote: ${detected.text.slice(0, 48)}…`
          : `${detected.label}: ${detected.text.slice(0, 48)}…`;
      }
    }

    // 5. ALWAYS-ON Global Live Announcement & Church Notice Detection (Runs throughout the ENTIRE service
    // across Auto, Sermon, Prayer, Song, Hymns, and Announcements — NEVER disabled by another listening mode).
    // Captures ALL announcements & church notices: explicit cues, implicit notices, weddings & marriage banns, dedications,
    // memorials/condolences, church programs, schedules/changes, multi-sentence paragraphs, AND contact/account callouts.
    // Always retains every detected notice in Announcements, Preview & Suggestions so the operator never misses one.
    const inAnnouncementModeNow =
      store.serviceState.activeListeningMode === 'announcements' ||
      (store.serviceState.activeListeningMode === 'auto' &&
        store.serviceState.currentStage === 'Announcements');

    {
      const existingAnnTexts = [
        ...store.announcements.map((a) => a.summary),
        ...store.announcements.map((a) => a.draftCopy || ''),
      ].filter(Boolean);
      const extractOpts = { inAnnouncementMode: inAnnouncementModeNow };
      const extractedAnn =
        extractAnnouncementFromText(text, existingAnnTexts, extractOpts) ||
        (lastTwoWindowText.length > text.length + 8
          ? extractAnnouncementFromText(lastTwoWindowText, existingAnnTexts, extractOpts)
          : null) ||
        (rollingWindowText.length > lastTwoWindowText.length + 8
          ? extractAnnouncementFromText(rollingWindowText, existingAnnTexts, extractOpts)
          : null);
      if (extractedAnn) {
        const newAnn: AnnouncementItem = {
          id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          ...extractedAnn,
          status: 'detected',
          createdAt: timestamp,
        };
        store.announcements.unshift(newAnn);
        if (store.announcements.length > 40) {
          store.announcements = store.announcements.slice(0, 40);
        }
        const annCardSlide = buildAnnouncementCardSlide(
          newAnn,
          store.serviceState.churchName,
          newAnn.contactName || newAnn.phoneNumber || newAnn.accountDetails || newAnn.emailAddress
            ? 'Live Church Notice · Contact Details'
            : 'Live Church Notice'
        );
        // Always stage into Suggestions & Preview so the operator can display or re-display manually anytime
        engine.enqueueSuggestion(annCardSlide);
        const sameLineExplicitJump = Boolean(!inAnnouncementModeNow && (parsedRef || verifiedScriptureSlide || activeSongAction));
        if (!sameLineExplicitJump) {
          store.serviceState.previewSlide = annCardSlide;
        }

        const manualRecentlyPinned =
          engine.isManualLiveActive() && Date.now() - engine.getLastManualLiveAtMs() < 15_000;
        const shouldAutoProjectAnnouncement =
          !sameLineExplicitJump &&
          store.serviceState.autonomyMode === 'autonomous' &&
          !store.serviceState.displayFrozen &&
          !manualRecentlyPinned &&
          store.serviceState.autoBroadcastAnnouncements !== false;
        if (shouldAutoProjectAnnouncement) {
          newAnn.status = 'projected';
          engine.applySlideToPreviewOrLive(annCardSlide, true, {
            isManual: false,
            keepInSuggestions: true,
          });
          store.serviceState.lastAnnouncementBroadcastAt = timestamp;
          notifyStageStateChanged();
        }
        if (!entry.detectedIntent) {
          entry.detectedIntent = `Church Notice: ${newAnn.title}`;
        }
        liveTickVersion++;
      }
    }

    if (inSermonModeNow && isKeyPointIntervalElapsed(store.serviceState, Date.now())) {
      void maybeDistillRollingKeyPoint();
    }

    engine.persist();
    return {
      entry,
      activeChannel,
      timestamp,
      verifiedScriptureSlide,
      suggestedVerseCount,
      activeSongAction,
      serviceState: engine.getState(),
      sermon: store.sermon,
      announcements: store.announcements,
    };
  }

  let lastInterimSig = '';
  let lastInterimAt = 0;

  /**
   * Millisecond Interim Suggestion Route (<10ms):
   * Evaluates live partial speech (interim text) to surface Bible verses, quotes, and hymns
   * BEFORE the speaker finishes the sentence, without polluting finalized transcript history.
   */
  router.post('/analyze/interim', async (req, res) => {
    const started = Date.now();
    const { text, channel, skipCaption } = req.body as {
      text: string;
      channel?: AudioChannelRole;
      skipCaption?: boolean;
    };
    const clean = (text || '').trim();
    if (!clean || clean.length < 4) {
      res.json({ matched: false, latencyMs: Date.now() - started });
      return;
    }
    lastTranscriptActivityAtMs = Date.now();

    if (!skipCaption && engine.getState().showLiveTranscriptionOnStage) {
      setLiveCaption({ text: clean, isInterim: true });
    }

    const store = engine.getStore();
    if (
      store.serviceState.autonomyMode === 'autonomous' &&
      store.serviceState.liveSlide.type === 'scripture' &&
      engine.isInManualStepGuard()
    ) {
      res.json({ matched: false, guarded: true, latencyMs: Date.now() - started });
      return;
    }
    const activeChannel = channel || store.serviceState.activeChannel;
    const timestamp = new Date().toISOString();
    const dualTrans = getDualTranslation();

    let changed = false;
    let matchedTitle = '';

    // 1. Apply Cue Manager phonetic normalizer + deterministic STT biblical error corrector
    // (e.g. "effecient choetr 3 veses 4" -> "Ephesians chapter 3 verse 4", "josh wa" -> "Joshua")
    const interimNorm = cueManagerStore.normalizeSpokenTextWithCustomCues(clean);
    const interimCorrected = runDeterministicContextualCorrection(
      interimNorm.changed ? interimNorm.text : clean
    );
    const effectiveClean = interimCorrected.changed
      ? interimCorrected.correctedText
      : interimNorm.changed
      ? interimNorm.text
      : clean;
    const prevChannelLine = store.transcripts
      .filter((t) => t.channel === activeChannel)
      .slice(-1)[0]?.text || '';
    const interimHymnAutoBlocked = isHymnOrSongAutoBlocked(store.serviceState);
    const interimOperatorPinned = isOperatorPinnedMode(store.serviceState);
    const explicitHymnalEarly = !interimHymnAutoBlocked && hasExplicitHymnalKeyword(clean);
    const spokenSongLeadInEarly =
      !interimHymnAutoBlocked && !explicitHymnalEarly && hasSpokenSongLeadIn(clean);
    if (explicitHymnalEarly) {
      const ed = songStore.detectHymnalEdition(clean);
      lastSpokenHymnalContext = {
        edition: ed || lastSpokenHymnalContext.edition,
        atMs: Date.now(),
      };
      // Immediately prime Hymn Mode when a hymnal keyword is spoken in interim captions (unless locked or operator-pinned)
      const interimLockedCheck = Boolean(
        store.serviceState.activeHymnLocked && store.serviceState.lockedHymnId
      );
      if (
        !interimLockedCheck &&
        !interimOperatorPinned &&
        store.serviceState.autoModeSwitchingEnabled !== false &&
        store.serviceState.activeListeningMode !== 'hymn'
      ) {
        setListeningMode('hymn', 'Explicit hymnal cue spoken', 'Congregational hymns', activeChannel);
      }
    }
    const interimHymnModeEarly =
      !interimHymnAutoBlocked && store.serviceState.activeListeningMode === 'hymn';
    const interimRecentHymnalEarly =
      !interimHymnAutoBlocked && Date.now() - lastSpokenHymnalContext.atMs <= 90_000;
    const looksLikeInterimRefContinuation =
      !explicitHymnalEarly &&
      !interimHymnModeEarly &&
      !interimRecentHymnalEarly &&
      /\b(?:chapter|choet\w*|chptr|chater|chapta|verse|veses?|vesses?|vases?|vs\.?|v\.?\s*\d|\d{1,3})\b/i.test(effectiveClean) &&
      prevChannelLine.length > 0;
    const parsedRef = explicitHymnalEarly
      ? null
      : bibleStore.parseSpokenReference(effectiveClean) ||
        bibleStore.parseSpokenReference(clean) ||
        (looksLikeInterimRefContinuation
          ? bibleStore.parseSpokenReference(`${prevChannelLine} ${effectiveClean}`)
          : null);
    if (parsedRef) {
      const customInterimTrans = cueManagerStore.resolveCustomTranslationInUtterance(clean);
      if (customInterimTrans) {
        store.serviceState.primaryTranslation = customInterimTrans;
      }
      const sig = `ref:${parsedRef.book}:${parsedRef.chapter}:${parsedRef.verse}:${customInterimTrans || parsedRef.translation || ''}`;
      const expectedRefTitle = `${parsedRef.book} ${parsedRef.chapter}:${parsedRef.verse}`.toLowerCase();
      const alreadyLive =
        store.serviceState.autonomyMode !== 'autonomous' ||
        store.serviceState.liveSlide.title.toLowerCase() === expectedRefTitle;
      if (sig === lastInterimSig && Date.now() - lastInterimAt < 2500 && alreadyLive) {
        res.json({ matched: false, deduplicated: true, latencyMs: Date.now() - started });
        return;
      }
      const primaryTrans = customInterimTrans || parsedRef.translation || getPrimaryTranslation();
      const slide = await buildScriptureSlideAsync(
        parsedRef.book,
        parsedRef.chapter,
        parsedRef.verse,
        primaryTrans,
        dualTrans
      );
      if (slide) {
        slide.scriptureMatchKind = 'reference';
        slide.similarityScore = 1.0;
        lastInterimSig = sig;
        lastInterimAt = Date.now();
        matchedTitle = slide.title;
        const manualOverrideBlocking =
          Boolean(store.serviceState.scriptureLocked) || Boolean(store.serviceState.autoScripturePaused);
        const shouldAutoProject =
          store.serviceState.autonomyMode === 'autonomous' && !manualOverrideBlocking;
        engine.applySlideToPreviewOrLive(slide, shouldAutoProject);
        if (manualOverrideBlocking) {
          engine.enqueueSuggestion(slide);
        }
        changed = true;
      }
    } else {
      // 1b. Pre-check Bible quotation signal so custom cues never hijack spoken Bible quotes in interim captions
      const explicitHymnal = explicitHymnalEarly;
      const interimHymnMode = interimHymnModeEarly;
      const interimRecentHymnal = interimRecentHymnalEarly;
      const allowInterimHymnal =
        !interimHymnAutoBlocked &&
        (explicitHymnal ||
          spokenSongLeadInEarly ||
          interimHymnMode ||
          interimRecentHymnal ||
          hasExplicitHymnalKeyword(prevChannelLine));
      const interimQuotes = !explicitHymnal
        ? bibleStore.findPossibleVersesFromQuote(clean, getPrimaryTranslation(), 4, {
            strictLiveMode: true,
          })
        : [];
      const hasInterimQuoteSignal = interimQuotes.length > 0 && interimQuotes[0].score >= 0.62;

      const interimCue = await tryExecuteVoiceCue(effectiveClean, {
        isInterim: true,
        directParsedRef: false,
        explicitHymnal,
        hasQuoteSignal: hasInterimQuoteSignal,
      });
      if (interimCue.handled) {
        res.json({
          matched: Boolean(interimCue.slide),
          matchedTitle: interimCue.slide?.title || '',
          serviceState: store.serviceState,
          latencyMs: Date.now() - started,
        });
        return;
      }

      // 2. Spoken hymnal cue — strictly disabled when Announcements/Prayer/Sermon mode is active or locked
      const interimHymnLocked = Boolean(
        store.serviceState.activeHymnLocked && store.serviceState.lockedHymnId
      );
      const isInterimRelativeHymnNav =
        !interimHymnAutoBlocked &&
        (store.serviceState.liveSlide.type === 'hymn' || store.serviceState.liveSlide.type === 'lyric') &&
        Boolean(store.serviceState.lyricSync.songId) &&
        /\b(?:next\s+(?:stanza|verse|slide)|previous\s+(?:stanza|verse|slide)|go\s+(?:back\s+)?to\s+(?:the\s+)?(?:chorus|refrain|bridge|stanza|verse)|(?:first|second|third|fourth|fifth|last|final)\s+(?:stanza|verse)|(?:stanza|verse)\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)|^(?:the\s+)?(?:refrain|chorus|bridge)$)\b/i.test(
          clean.trim()
        );
      const interimPrefEdition = !interimHymnAutoBlocked
        ? songStore.detectHymnalEdition(clean) ||
          (interimRecentHymnal ? lastSpokenHymnalContext.edition : null)
        : null;
      const spokenHymn =
        !interimHymnLocked &&
        !interimHymnAutoBlocked &&
        allowInterimHymnal &&
        !isInterimRelativeHymnNav
          ? songStore.findHymnBySpokenInstruction(clean, {
              allowBareNumber: interimHymnMode || interimRecentHymnal,
              preferredEdition: interimPrefEdition,
              hymnModeActive: interimHymnMode || interimRecentHymnal,
            }) ||
            (prevChannelLine && allowInterimHymnal
              ? songStore.findHymnBySpokenInstruction(`${prevChannelLine} ${clean}`, {
                  allowBareNumber: interimHymnMode || interimRecentHymnal,
                  preferredEdition: interimPrefEdition,
                  hymnModeActive: true,
                })
              : null)
          : null;

      if (
        !interimHymnLocked &&
        spokenHymn &&
        (spokenHymn.matchReason === 'number' ||
          spokenHymn.matchReason === 'hymnal_title' ||
          spokenHymn.matchReason === 'title_cue' ||
          spokenHymn.matchReason === 'title_exact')
      ) {
        const targetIdx = Math.min(
          spokenHymn.song.sections.length - 1,
          Math.max(0, spokenHymn.requestedSectionIndex ?? 0)
        );
        const sec = spokenHymn.song.sections[targetIdx];
        const nextSec = spokenHymn.song.sections[targetIdx + 1] || null;
        const sig = `hymn:${spokenHymn.song.id}:${sec.id}`;
        if (sig !== lastInterimSig || Date.now() - lastInterimAt >= 2500) {
          lastInterimSig = sig;
          lastInterimAt = Date.now();
          matchedTitle = spokenHymn.song.title;
          const nextLine = sec.lines[1] || nextSec?.lines[0] || null;
          const slide = buildSongSectionSlide(spokenHymn.song, sec, 0, nextLine);
          slide.confidence = 0.95;
          const ls = store.serviceState.lyricSync;
          ls.songId = spokenHymn.song.id;
          ls.songTitle = spokenHymn.song.title;
          ls.sectionId = sec.id;
          ls.sectionLabel = sec.label;
          ls.lineIndex = 0;
          ls.nextLineText = nextLine;
          ls.confidence = 0.95;
          if (!ls.songHistoryIds.includes(spokenHymn.song.id)) {
            ls.songHistoryIds.push(spokenHymn.song.id);
          }
          if (store.serviceState.autoModeSwitchingEnabled !== false && spokenHymn.song.category === 'hymn') {
            setListeningMode('hymn', `Hymn detected: ${spokenHymn.song.title}`, 'Congregational hymns', activeChannel);
          }
          const shouldProject =
            store.serviceState.autonomyMode === 'autonomous' && !store.serviceState.displayFrozen;
          engine.applySlideToPreviewOrLive(slide, shouldProject);
          lockActiveHymn(spokenHymn.song, 'Spoken cue trigger');
          if (shouldProject && nextSec) {
            store.serviceState.previewSlide = buildSongSectionSlide(
              spokenHymn.song,
              nextSec,
              0,
              nextSec.lines[1] || spokenHymn.song.sections[targetIdx + 2]?.lines[0] || null
            );
          }
          changed = true;
        }
      } else if (!explicitHymnal) {
        // 3. Mode-Gated Bible quotation / paraphrase candidate detection (STRICTLY Sermon Mode ONLY;
        // outside Sermon Mode such as Prayer/Worship/Announcements, ONLY explicit references display!)
        const interimPolicy = getModeDetectionPolicy(store.serviceState);
        const quoteMatches = interimPolicy.allowParaphraseAndStory ? interimQuotes : [];
        if (quoteMatches.length > 0) {
          const top = quoteMatches[0];
          const sig = `quote:${top.book}:${top.chapter}:${top.verse}`;
          if (sig !== lastInterimSig || Date.now() - lastInterimAt >= 2200) {
            lastInterimSig = sig;
            lastInterimAt = Date.now();
            matchedTitle = `${top.book} ${top.chapter}:${top.verse}`;
            const builtSlides: ProjectionSlide[] = [];
            const inferredTrans =
              top.score >= 0.72
                ? maybeAutoSwitchTranslationFromWording(clean, top.book, top.chapter, top.verse)
                : null;
            const displayTrans = inferredTrans || getPrimaryTranslation();
            for (let idx = 0; idx < quoteMatches.length; idx++) {
              const qm = quoteMatches[idx];
              const targetTrans = displayTrans || qm.translation;
              const s = await buildScriptureSlideAsync(
                qm.book,
                qm.chapter,
                qm.verse,
                targetTrans,
                dualTrans
              );
              if (s) {
                const isVerbatim = qm.matchType === 'verbatim_quote';
                const sim = qm.textualSimilarity ?? qm.score;
                s.confidence = qm.score;
                s.similarityScore = sim;
                s.scriptureMatchKind = isVerbatim ? 'verbatim_quote' : 'paraphrase';
                if (idx === 0 && inferredTrans) s.inferredTranslation = inferredTrans;
                s.subtitle = `${s.subtitle || `${qm.book} ${qm.chapter}:${qm.verse} · ${targetTrans}`} · ${Math.round(
                  sim * 100
                )}% ${isVerbatim ? 'Verbatim' : 'Paraphrase'}`;
                s.verifiedSource = isVerbatim
                  ? `Direct Bible Quote (${targetTrans})`
                  : `Bible Paraphrase (${targetTrans})`;
                s.timestamp = timestamp;
                builtSlides.push(s);
              }
            }
            for (let i = builtSlides.length - 1; i >= 0; i--) {
              const sugSlide = builtSlides[i];
              engine.enqueueSuggestion(sugSlide);
            }
            const manualOverrideBlocking =
              Boolean(store.serviceState.scriptureLocked) || Boolean(store.serviceState.autoScripturePaused);
            if (builtSlides[0]) {
              if (!manualOverrideBlocking) {
                store.serviceState.previewSlide = builtSlides[0];
              }
              const sermonModeActive = computeSermonModeActive(store.serviceState);
              store.serviceState.sermonModeActive = sermonModeActive;
              const baseThreshold =
                typeof store.serviceState.paraphraseAutoThreshold === 'number'
                  ? store.serviceState.paraphraseAutoThreshold
                  : PARAPHRASE_AUTO_THRESHOLD;
              const effectiveInterimThreshold = interimPolicy.isScreenProtected
                ? Math.max(baseThreshold, interimPolicy.verbatimInterruptMinScore)
                : baseThreshold;
              if (
                store.serviceState.autonomyMode === 'autonomous' &&
                !manualOverrideBlocking &&
                shouldAutoProjectBibleQuote(quoteMatches, {
                  sermonModeActive,
                  threshold: effectiveInterimThreshold,
                })
              ) {
                engine.applySlideToPreviewOrLive(builtSlides[0], true);
              }
            }
            changed = true;
          }
        } else {
          // 3b. Biblical story / parable cue runs ONLY in Sermon Mode
          const interimStory = interimPolicy.allowParaphraseAndStory ? matchBiblicalStoryCue(clean) : null;
          if (interimStory) {
            const sig = `story:${interimStory.book}:${interimStory.chapter}:${interimStory.verse}`;
            if (sig !== lastInterimSig || Date.now() - lastInterimAt >= 2800) {
              const storySlide = await buildScriptureSlideAsync(
                interimStory.book,
                interimStory.chapter,
                interimStory.verse,
                getPrimaryTranslation(),
                dualTrans
              );
              if (storySlide) {
                lastInterimSig = sig;
                lastInterimAt = Date.now();
                matchedTitle = storySlide.title;
                const pct = Math.round(interimStory.score * 100);
                storySlide.confidence = interimStory.score;
                storySlide.similarityScore = interimStory.score;
                storySlide.scriptureMatchKind = 'paraphrase';
                storySlide.matchReason = interimStory.reason;
                storySlide.subtitle = `${storySlide.subtitle || storySlide.title} · ${pct}% Story Match`;
                storySlide.verifiedSource = `Story Match (${interimStory.storyTitle})`;
                storySlide.timestamp = timestamp;
                engine.enqueueSuggestion(storySlide);
                if (!store.serviceState.scriptureLocked && !store.serviceState.autoScripturePaused) {
                  store.serviceState.previewSlide = storySlide;
                }
                changed = true;
              }
            }
          } else if (
            !interimHymnLocked &&
            !interimHymnAutoBlocked &&
            (store.serviceState.activeListeningMode === 'song' ||
              interimHymnMode ||
              Boolean(store.serviceState.singingDetected) ||
              (['Worship leader', 'Choir'].includes(activeChannel) &&
                ['High-energy praise', 'Slow worship', 'Choir ministration', 'Congregational hymns'].includes(
                  store.serviceState.currentStage
                )))
          ) {
            const lyricMatch = songStore.alignLiveLyrics(
              clean,
              store.serviceState.lyricSync.songId,
              store.serviceState.lyricSync.sectionId
            );
            if (lyricMatch && lyricMatch.confidence >= 0.8) {
              const sig = `lyric:${lyricMatch.song.id}:${lyricMatch.section.id}:${lyricMatch.lineIndex}`;
              if (sig !== lastInterimSig || Date.now() - lastInterimAt >= 2000) {
                lastInterimSig = sig;
                lastInterimAt = Date.now();
                matchedTitle = lyricMatch.song.title;
                const slide = buildSongSectionSlide(
                  lyricMatch.song,
                  lyricMatch.section,
                  lyricMatch.lineIndex,
                  lyricMatch.nextLineText
                );
                slide.confidence = lyricMatch.confidence;
                const ls = store.serviceState.lyricSync;
                ls.songId = lyricMatch.song.id;
                ls.songTitle = lyricMatch.song.title;
                ls.sectionId = lyricMatch.section.id;
                ls.sectionLabel = lyricMatch.section.label;
                ls.lineIndex = lyricMatch.lineIndex;
                ls.nextLineText = lyricMatch.nextLineText;
                ls.confidence = lyricMatch.confidence;
                const autoProjectHymnLyric =
                  store.serviceState.autonomyMode === 'autonomous' && !store.serviceState.displayFrozen;
                engine.applySlideToPreviewOrLive(slide, autoProjectHymnLyric);
                lockActiveHymn(
                  lyricMatch.song,
                  `Live singing match (${Math.round(lyricMatch.confidence * 100)}%)`
                );
                changed = true;
              }
            }
          }
        }
      }
    }

    if (changed) {
      liveTickVersion++;
      engine.persist();
      notifyStageStateChanged();
    }
    res.json({
      matched: changed,
      matchedTitle,
      latencyMs: Date.now() - started,
      serviceState: changed ? engine.getState() : undefined,
    });
  });

  /**
   * Ultra-Fast Instant Projection Route (<15ms for offline/cached items).
   * Never blocks on cloud LLM calls so verses, lyrics, hymns, and commands fire immediately.
   */
  router.post('/analyze/instant', async (req, res) => {
    const { text, channel, language, startMs, endMs, engineId, confidence, latencyMs } = req.body as {
      text: string;
      channel?: AudioChannelRole;
      language?: string;
      startMs?: number;
      endMs?: number;
      engineId?: string;
      confidence?: number;
      latencyMs?: number;
    };
    if (!text || !text.trim()) {
      res.status(400).json({ error: 'Transcript text is required' });
      return;
    }

    if (engine.getState().showLiveTranscriptionOnStage) {
      setLiveCaption({ text: text.trim(), isInterim: false });
    }
    const result = await runInstantAnalysis(text, channel, language, {
      startMs,
      endMs,
      engineId,
      confidence,
      latencyMs,
    });
    notifyStageStateChanged();
    res.json({
      entry: result.entry,
      serviceState: result.serviceState,
      sermon: result.sermon,
      announcements: result.announcements,
      activeSongAction: result.activeSongAction,
      instantMatched: Boolean(
        result.verifiedScriptureSlide || result.entry.detectedIntent?.startsWith('Hymnal ')
      ),
      suggestedVerseCount: result.suggestedVerseCount,
      aiSummaryApplied: false,
    });
  });

  let deepAnalysisInFlightCount = 0;

  function parseLooseDeepJson(raw: string): StructuredTranscriptAnalysis | null {
    const trimmed = (raw || '').trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed) as StructuredTranscriptAnalysis;
    } catch {
      const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
      const candidate = fenced ? fenced[1].trim() : trimmed;
      const firstBrace = candidate.indexOf('{');
      const lastBrace = candidate.lastIndexOf('}');
      if (firstBrace >= 0 && lastBrace > firstBrace) {
        try {
          return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as StructuredTranscriptAnalysis;
        } catch {
          return null;
        }
      }
      return null;
    }
  }

  function isTrivialFillerUtterance(raw: string): boolean {
    const clean = (raw || '').trim();
    if (!clean) return true;
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length >= 4) return false;
    if (/\d/.test(clean)) return false;
    if (/\b(?:chapter|verse|bible|scripture|psalm|proverb|genesis|exodus|matthew|mark|luke|john|romans|acts|hebrews|revelation|david|goliath|moses|elijah|daniel|jonah|lazarus|prodigal|samaritan|jericho|abraham|isaac|jacob|esther|gideon|job|paul|peter)\b/i.test(clean)) {
      return false;
    }
    return /^(?:amen|hallelujah|praise\s+(?:the\s+)?lord|praise\s+god|thank\s+you(?:\s+(?:jesus|lord))?|yes(?:\s+(?:lord|sir|amen))?|glory(?:\s+to\s+god)?|okay|ok|alright|right|yeah|uh|um|mm|hmm|church|hello|hi)[\s.!?,]*$/i.test(
      clean
    );
  }

  /**
   * Deterministic rolling-window scripture fallback when cloud AI is offline, cooling down,
   * or skipped — guarantees Bible references, verbatim quotes, paraphrases, and stories keep
   * working continuously whenever transcription is active.
   */
  async function runRollingDeterministicScriptureSafetyNet(params: {
    store: ReturnType<ServiceContextEngine['getStore']>;
    rollingWindow: string;
    latestText: string;
    timestamp: string;
    entry?: TranscriptEntry;
  }): Promise<boolean> {
    const { store, rollingWindow, latestText, timestamp, entry } = params;
    const primaryTrans = getPrimaryTranslation();
    const dualTrans = getDualTranslation();
    const manualOverrideBlocking =
      Boolean(store.serviceState.scriptureLocked) || Boolean(store.serviceState.autoScripturePaused);

    if (hasExplicitHymnalKeyword(latestText)) return false;

    // 1. Check multi-sentence spoken reference (e.g. book spoken in previous chunk, chapter/verse in current)
    const refInWindow = bibleStore.parseSpokenReference(rollingWindow);
    if (refInWindow) {
      const refTitle = `${refInWindow.book} ${refInWindow.chapter}:${refInWindow.verse}`;
      const alreadyLive =
        store.serviceState.liveSlide.type === 'scripture' &&
        store.serviceState.liveSlide.title.toLowerCase() === refTitle.toLowerCase();
      if (!alreadyLive) {
        const slide = await buildScriptureSlideAsync(
          refInWindow.book,
          refInWindow.chapter,
          refInWindow.verse,
          refInWindow.translation || primaryTrans,
          dualTrans
        );
        if (slide) {
          slide.scriptureMatchKind = 'reference';
          slide.similarityScore = 1.0;
          slide.confidence = 0.96;
          slide.matchReason = '100% Rolling Transcript Reference';
          const shouldAuto = store.serviceState.autonomyMode === 'autonomous' && !manualOverrideBlocking;
          engine.applySlideToPreviewOrLive(slide, shouldAuto);
          if (manualOverrideBlocking) engine.enqueueSuggestion(slide);
          if (entry && !entry.detectedIntent) entry.detectedIntent = `Scripture: ${slide.title}`;
          return true;
        }
      }
    }

    const safetyPolicy = getModeDetectionPolicy(store.serviceState);
    // STRICT MODE GATE: outside Sermon Mode (Prayer, Worship, Hymns, Announcements, etc.),
    // ONLY explicit scripture references (Step 1 above) are detected/displayed.
    if (!safetyPolicy.allowParaphraseAndStory) {
      return false;
    }

    // 2. Check biblical story / parable cue across rolling window (ONLY in Sermon Mode)
    const storyCue = matchBiblicalStoryCue(rollingWindow);
    if (storyCue) {
      const storySlide = await buildScriptureSlideAsync(
        storyCue.book,
        storyCue.chapter,
        storyCue.verse,
        primaryTrans,
        dualTrans
      );
      if (storySlide) {
        const pct = Math.round(storyCue.score * 100);
        storySlide.scriptureMatchKind = 'paraphrase';
        storySlide.similarityScore = storyCue.score;
        storySlide.confidence = storyCue.score;
        storySlide.matchReason = storyCue.reason;
        storySlide.subtitle = `${storySlide.subtitle || storySlide.title} · ${pct}% Story Match`;
        storySlide.verifiedSource = `Story Match (${storyCue.storyTitle})`;
        storySlide.timestamp = timestamp;
        engine.enqueueSuggestion(storySlide);
        if (!manualOverrideBlocking) {
          store.serviceState.previewSlide = storySlide;
        }
        if (entry && !entry.detectedIntent) {
          entry.detectedIntent = `Story Match: ${storySlide.title} (${pct}%)`;
        }
        return true;
      }
    }

    // 3. Check rolling quote / paraphrase match (STRICTLY Sermon Mode ONLY)
    const quoteHits = bibleStore.findPossibleVersesFromQuote(rollingWindow, primaryTrans, 3, {
      strictLiveMode: true,
    });
    if (quoteHits.length > 0) {
      let updated = false;
      for (let i = quoteHits.length - 1; i >= 0; i--) {
        const qm = quoteHits[i];
        const s = await buildScriptureSlideAsync(qm.book, qm.chapter, qm.verse, primaryTrans, dualTrans);
        if (!s) continue;
        const isVerbatim = qm.matchType === 'verbatim_quote';
        const sim = qm.textualSimilarity ?? qm.score;
        const pct = Math.round(sim * 100);
        s.confidence = qm.score;
        s.similarityScore = sim;
        s.scriptureMatchKind = isVerbatim ? 'verbatim_quote' : 'paraphrase';
        s.subtitle = `${s.subtitle || s.title} · ${pct}% ${isVerbatim ? 'Verbatim' : 'Paraphrase'}`;
        s.verifiedSource = isVerbatim
          ? `Direct Bible Quote (${primaryTrans})`
          : `Bible Paraphrase (${primaryTrans})`;
        s.timestamp = timestamp;
        engine.enqueueSuggestion(s);
        if (i === 0) {
          if (!manualOverrideBlocking) store.serviceState.previewSlide = s;
          const sermonModeActive = computeSermonModeActive(store.serviceState);
          if (
            sermonModeActive &&
            store.serviceState.autonomyMode === 'autonomous' &&
            !manualOverrideBlocking &&
            shouldAutoProjectBibleQuote(quoteHits, {
              sermonModeActive,
              threshold:
                typeof store.serviceState.paraphraseAutoThreshold === 'number'
                  ? store.serviceState.paraphraseAutoThreshold
                  : PARAPHRASE_AUTO_THRESHOLD,
            })
          ) {
            engine.applySlideToPreviewOrLive(s, true);
          }
          if (entry && !entry.detectedIntent) {
            entry.detectedIntent = `Scripture Match: ${s.title} (${pct}%)`;
          }
        }
        updated = true;
      }
      return updated;
    }

    return false;
  }

  /**
   * Asynchronous Deep Intelligence Route with Automatic Multi-Provider Failover:
   * Runs non-blockingly in the background for Bible references, verbatim quotes, paraphrases,
   * biblical stories, sermon outline, quotes, stage detection, and announcements.
   * Automatically fails over across Gemini models -> OpenAI -> Universal AI Vault -> deterministic rolling engine
   * so Bible auto-detection never stops working after extended live transcription.
   */
  router.post('/analyze/deep', async (req, res) => {
    const { text, channel, entryId, alreadyMatchedScripture } = req.body as {
      text: string;
      channel?: AudioChannelRole;
      entryId?: string;
      alreadyMatchedScripture?: boolean;
    };
    if (!text || !text.trim()) {
      res.status(400).json({ error: 'Transcript text is required' });
      return;
    }

    const store = engine.getStore();
    const activeChannel = channel || store.serviceState.activeChannel;
    const timestamp = new Date().toISOString();
    const selectedSermonModel = store.selectedProviders.sermon_intelligence;
    const allowOffline = isOfflineAllowed(store.serviceState.engineMode, selectedSermonModel);
    const entry = entryId ? store.transcripts.find((t) => t.id === entryId) : undefined;

    const channelRecent = store.transcripts
      .filter((t) => t.channel === activeChannel)
      .slice(-4);
    const recentTexts = channelRecent.map((t) => t.contextualCorrection || t.text);
    if (!recentTexts.some((t) => t.trim() === text.trim())) {
      recentTexts.push(text.trim());
    }
    const rollingDeepWindow = recentTexts.slice(-4).join(' ').trim();

    // Save cloud RPM quota on trivial 1–2 word filler interjections ("Amen", "Hallelujah")
    if (isTrivialFillerUtterance(text)) {
      res.json({
        entry,
        serviceState: store.serviceState,
        sermon: store.sermon,
        announcements: store.announcements,
        aiSummaryApplied: false,
        skippedFiller: true,
      });
      return;
    }

    const runRollingAnnouncementSafetyNet = (): boolean => {
      const inAnnMode =
        store.serviceState.activeListeningMode === 'announcements' ||
        (store.serviceState.activeListeningMode === 'auto' &&
          store.serviceState.currentStage === 'Announcements');
      const existingAnnTexts = [
        ...store.announcements.map((a) => a.summary),
        ...store.announcements.map((a) => a.draftCopy || ''),
      ].filter(Boolean);
      const extracted =
        extractAnnouncementFromText(text.trim(), existingAnnTexts, { inAnnouncementMode: inAnnMode }) ||
        (rollingDeepWindow.length > text.trim().length + 8
          ? extractAnnouncementFromText(rollingDeepWindow, existingAnnTexts, {
              inAnnouncementMode: inAnnMode,
            })
          : null);
      if (!extracted) return false;
      const newAnn: AnnouncementItem = {
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        ...extracted,
        status: 'detected',
        createdAt: timestamp,
      };
      store.announcements.unshift(newAnn);
      if (store.announcements.length > 40) {
        store.announcements = store.announcements.slice(0, 40);
      }
      const annCardSlide = buildAnnouncementCardSlide(
        newAnn,
        store.serviceState.churchName,
        'Live Church Notice'
      );
      engine.enqueueSuggestion(annCardSlide);
      store.serviceState.previewSlide = annCardSlide;
      const manualRecentlyPinned =
        engine.isManualLiveActive() && Date.now() - engine.getLastManualLiveAtMs() < 15_000;
      if (
        store.serviceState.autonomyMode === 'autonomous' &&
        !store.serviceState.displayFrozen &&
        !manualRecentlyPinned &&
        store.serviceState.autoBroadcastAnnouncements !== false
      ) {
        newAnn.status = 'projected';
        engine.applySlideToPreviewOrLive(annCardSlide, true, {
          isManual: false,
          keepInSuggestions: true,
        });
        store.serviceState.lastAnnouncementBroadcastAt = timestamp;
      }
      if (entry && !entry.detectedIntent) {
        entry.detectedIntent = `Church Notice: ${newAnn.title}`;
      }
      return true;
    };

    if (allowOffline) {
      let changedOffline = false;
      if (!alreadyMatchedScripture) {
        changedOffline = await runRollingDeterministicScriptureSafetyNet({
          store,
          rollingWindow: rollingDeepWindow,
          latestText: text.trim(),
          timestamp,
          entry,
        });
      }
      if (runRollingAnnouncementSafetyNet()) {
        changedOffline = true;
      }
      const localRecap = buildOfflineExtractiveSummary(store.sermon, store.transcripts);
      if (localRecap.centralMessage) store.sermon.liveSummary = localRecap.centralMessage;
      if (localRecap.majorPoints.length > 0) {
        const seen = new Set(store.sermon.keyTakeaways.map((k) => k.trim().toLowerCase()));
        const merged = [...store.sermon.keyTakeaways];
        for (const pt of localRecap.majorPoints) {
          const norm = pt.trim().toLowerCase();
          if (norm && !seen.has(norm)) {
            seen.add(norm);
            merged.push(pt.trim());
          }
        }
        store.sermon.keyTakeaways = merged.slice(0, 20);
      }
      if (changedOffline) {
        liveTickVersion++;
        notifyStageStateChanged();
      }
      engine.persist();
      maybeTriggerAutoTheme();
      res.json({
        entry,
        serviceState: store.serviceState,
        sermon: store.sermon,
        announcements: store.announcements,
        visualThemes: getAllVisualThemes(store),
        aiSummaryApplied: true,
        providerUsed: localRecap.providerUsed,
      });
      return;
    }

    // Prevent concurrent LLM burst pile-up during rapid speech while keeping headroom for live preaching
    if (deepAnalysisInFlightCount >= 4) {
      let localFound = !alreadyMatchedScripture
        ? await runRollingDeterministicScriptureSafetyNet({
            store,
            rollingWindow: rollingDeepWindow,
            latestText: text.trim(),
            timestamp,
            entry,
          })
        : false;
      if (runRollingAnnouncementSafetyNet()) {
        localFound = true;
      }
      if (localFound) {
        liveTickVersion++;
        engine.persist();
        notifyStageStateChanged();
      }
      res.json({
        entry,
        serviceState: store.serviceState,
        sermon: store.sermon,
        announcements: store.announcements,
        visualThemes: getAllVisualThemes(store),
        aiSummaryApplied: localFound,
        throttled: !localFound,
      });
      return;
    }

    const recentTranscripts = store.transcripts
      .slice(-6)
      .map((t) => `[${t.channel}] ${t.contextualCorrection || t.text}`)
      .join('\n');
    const dictionaryList = store.dictionary.map((d) => d.term).join(', ');
    const installedTranslations = bibleStore.getTranslations();
    const customCuePromptBlock = cueManagerStore.buildDetectionSystemInstructionBlock(
      installedTranslations
    );
    const translationsScopeText =
      installedTranslations.length > 0
        ? installedTranslations.join(', ')
        : 'KJV, NKJV, NIV, NLT, ESV, BSB, WEB, AMP, MSG, NASB, RSV';

    const systemInstruction = `You are GLORYFLOW AI, an expert real-time Scripture Cue & Sermon Intelligence Director.
You read timestamped live speech-to-text (STT) transcripts simultaneously as they arrive and immediately pick up Bible cues so the verse can be loaded on stage.

PRIMARY CONCERN: Bible passages and biblical terms spread across ALL available Bible translations (${translationsScopeText}, plus classic and modern renderings).
Always aggressively accommodate and repair heavy ASR/STT transcription errors, accent mishearings, split words, and phonetic mangling across ALL four categories:
  (a) Explicit or garbled Bible references — repair misheard book names, chapters, and verses even when heavily corrupted by speech recognition! Examples: "effecient choetr 3 veses 4" -> Ephesians 3:4; "collasions chater 1 vese 16" -> Colossians 1:16; "fast corintians 13" -> 1 Corinthians 13; "romance 8 28" -> Romans 8:28; "axe 2 4" -> Acts 2:4; "palms 23" / "sams 23" -> Psalms 23; "hebruise 11 1" -> Hebrews 11:1; "filemon 6" -> Philemon 1:6; or references split across adjacent transcript lines.
  (b) Verbatim or near-verbatim Bible quotations across ANY translation (KJV, NKJV, NIV, NLT, ESV, AMP, MSG, BSB, WEB, NASB, etc.) — even when the STT garbled individual words (e.g. "shadow of debt" -> Psalms 23:4, "blood of the lamp" -> Revelation 12:11, "no weapon form against" -> Isaiah 54:17, "begotten sun" -> John 3:16) and even without any reference spoken.
  (c) Conceptual or modern paraphrases of Bible verses in ANY translation style (e.g. "don't worry about tomorrow, God feeds the birds" -> Matthew 6:26 / 6:34; "God works everything out for good for those who love Him" -> Romans 8:28; "you can do anything through Christ who strengthens you" -> Philippians 4:13).
  (d) Biblical stories, parables, characters, or events recounted during preaching (even with garbled STT names, e.g. Prodigal Son -> Luke 15:11, David & Goliath -> 1 Samuel 17:45, Daniel in the lions' den -> Daniel 6:16, Three Hebrew boys / fiery furnace -> Daniel 3:17, Woman with the issue of blood -> Mark 5:25, Lazarus -> John 11:43, Valley of dry bones -> Ezekiel 37:3, Good Samaritan -> Luke 10:30, Walls of Jericho -> Joshua 6:20, Red Sea -> Exodus 14:13, Feeding the 5,000 -> John 6:9, Jonah -> Jonah 1:17, Abraham & Isaac -> Genesis 22:7, Esther -> Esther 4:14, Blind Bartimaeus -> Mark 10:46, Zacchaeus -> Luke 19:2, Woman at the well -> John 4:7, etc.).

CRITICAL POLICIES:
1. NEVER invent or fabricate Bible verse text or song lyrics. Only output canonical book/chapter/verse references (e.g. "Ephesians", "Psalms", "1 Corinthians", "John") or song identifiers.
2. STRICT HYMNAL GUARD: NEVER suggest, quote, or return songOrHymnCue for ANY hymn or hymnal wording UNLESS the speaker explicitly says a hymnal keyword such as "hymn", "hymnal", "hymnbook", "Sacred Songs and Solos", or "S.S & S" ("SS&S"). Even if a spoken phrase also appears in a hymn (e.g. "The Lord is my shepherd", "Holy holy holy", "Great is thy faithfulness", "Amazing grace"), focus strictly on Bible passages and sermon key points — omit songOrHymnCue.
3. HIGHEST-PROBABILITY BIBLE DETECTION (REFERENCES, VERBATIM, PARAPHRASES & STORIES): Whenever the speaker cites (even with heavy STT errors), quotes, paraphrases, or retells a biblical story/event across the latest utterance or rolling transcript context, return up to 3 candidate references in suggestedScriptures sorted strictly from highest to lowest probability (with calibrated confidence 0.0–1.0 and matchCategory), AND put the #1 highest-probability canonical verse in scriptureReference (with isImplicitQuote=false for explicit/repaired references and isImplicitQuote=true for verbatim/paraphrase/story cues, plus matchCategory and calibrated confidence 0.0–1.0).
4. LIVE SERMON KEY POINTS, PUNCHLINES & GRAMMAR POLICY: Whenever the preacher shares a clear teaching point, numbered point, memorable punchline, or takeaway, paraphrase or polish it into ONE grammatically complete, meaningful, stand-alone declarative sentence (8–24 words, proper punctuation, zero fillers like "um/you know", zero dangling fragments or stage directions) in sermonPoint.takeaway / sermonPoint.outlineTitle and/or sermonPoint.verbatimQuote. Only set quoteType='verbatim' if verbatimQuote matches the speaker's actual words; otherwise set quoteType='punchline', 'key_point', or 'ai_summary'.
5. SPEAKER & CHURCH DETECTION: If the speaker introduces themselves or is introduced by name (e.g. "My name is Pastor..."), set detectedSpeakerName. If a church/ministry name is explicitly announced, set detectedChurchName. Otherwise omit them.
6. GLOBAL ANNOUNCEMENTS & CHURCH NOTICES (ZERO MISSED — NOT LIMITED TO PERSONAL DETAILS): At ANY point in the service (including during Sermon, Prayer, Hymn, Worship, or Announcements), capture EVERY church announcement or church notice in full — whether spoken as a cue word, short phrase, implicit reminder, OR multi-sentence paragraph. Include ALL categories: weddings & marriage banns (1st/2nd/3rd calling, couple names, reception details), child/baby dedications, naming ceremonies, water baptisms, thanksgiving, birthdays/anniversaries, funerals/burials/memorials/condolences, meetings, rehearsals, department/fellowship notices, midweek/Bible study/vigils/fasting/communion, conferences/retreats/outreach, schedule changes/postponements/cancellations, registration/forms/tickets/books available, church bus/transport, dress code, lost & found, parking/vehicle notices, welfare/giving/bank account details, AND personal/contact callouts (populate contactName, phoneNumber, accountDetails, emailAddress whenever spoken). Never miss any announcement or church notice.
7. Recognize West African / Nigerian / International church expressions, accents, code-switching, and local names. Vocabulary hints: ${dictionaryList}.${customCuePromptBlock}
Return ONLY valid JSON matching the requested structure.`;

    const userInput = `Current Service State:
- Stage: ${store.serviceState.currentStage}
- Active Channel: ${activeChannel}
- Current Live Slide: ${store.serviceState.liveSlide.type} — ${store.serviceState.liveSlide.title}
- Current Sermon Title: ${store.sermon.title} by ${store.sermon.speaker}
- Current Sermon Theme: ${store.sermon.centralTheme}

Recent Transcript Context:
${recentTranscripts}

Latest Utterance (${activeChannel}):
"${text.trim()}"`;

    const deepResponseSchema = {
      type: 'object',
      properties: {
        detectedStage: { type: 'string' },
        stageConfidence: { type: 'number' },
        ambiguityNote: { type: 'string' },
        scriptureReference: {
          type: 'object',
          properties: {
            book: { type: 'string' },
            chapter: { type: 'integer' },
            verse: { type: 'integer' },
            translation: { type: 'string' },
            isImplicitQuote: { type: 'boolean' },
            matchCategory: {
              type: 'string',
              enum: ['reference', 'verbatim_quote', 'paraphrase', 'biblical_story'],
            },
            confidence: { type: 'number' },
            reason: { type: 'string' },
          },
          required: ['book', 'chapter', 'verse'],
        },
        suggestedScriptures: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              book: { type: 'string' },
              chapter: { type: 'integer' },
              verse: { type: 'integer' },
              translation: { type: 'string' },
              confidence: { type: 'number' },
              matchCategory: {
                type: 'string',
                enum: ['reference', 'verbatim_quote', 'paraphrase', 'biblical_story'],
              },
              reason: { type: 'string' },
            },
            required: ['book', 'chapter', 'verse'],
          },
        },
        songOrHymnCue: {
          type: 'object',
          properties: {
            titleOrNumber: { type: 'string' },
            hymnalEdition: { type: 'string' },
            requestedStanzaNumbers: {
              type: 'array',
              items: { type: 'integer' },
            },
            repeatRefrain: { type: 'boolean' },
          },
        },
        sermonPoint: {
          type: 'object',
          properties: {
            outlineTitle: { type: 'string' },
            subpoint: { type: 'string' },
            takeaway: { type: 'string' },
            actionPoint: { type: 'string' },
            pastorPrayerPoint: { type: 'string' },
            aiSuggestedPrayer: { type: 'string' },
            verbatimQuote: { type: 'string' },
            quoteType: { type: 'string', enum: ['verbatim', 'key_point', 'punchline', 'ai_summary'] },
            quoteConfidence: { type: 'number' },
            sermonThemeUpdate: { type: 'string' },
          },
        },
        detectedSpeakerName: { type: 'string' },
        detectedChurchName: { type: 'string' },
        announcements: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              dateText: { type: 'string' },
              timeText: { type: 'string' },
              venue: { type: 'string' },
              organizer: { type: 'string' },
              targetGroup: { type: 'string' },
              registrationDeadline: { type: 'string' },
              contactName: { type: 'string' },
              phoneNumber: { type: 'string' },
              accountDetails: { type: 'string' },
              emailAddress: { type: 'string' },
              summary: { type: 'string' },
            },
            required: ['title', 'summary'],
          },
        },
        matchedCustomCue: {
          type: 'object',
          properties: {
            cue: { type: 'string' },
            rawAction: { type: 'string' },
            nativeActionType: { type: 'string' },
            translationCode: { type: 'string' },
            book: { type: 'string' },
            chapter: { type: 'integer' },
            verse: { type: 'integer' },
            listeningMode: { type: 'string' },
            serviceStage: { type: 'string' },
            autonomyMode: { type: 'string' },
            hymnQuery: { type: 'string' },
            bannerTitle: { type: 'string' },
            bannerBody: { type: 'string' },
          },
          required: ['cue'],
        },
        liveSummaryUpdate: { type: 'string' },
      },
    };

    // Build health-aware failover candidate list across all configured online LLM providers,
    // honoring Agent 2's manually selected Scripture Reasoning model first!
    const selectedScriptureModel = store.selectedProviders.scripture_reasoning || selectedSermonModel;
    const resolvedModel = resolveModelForTask(
      store.serviceState.engineMode,
      'scripture_reasoning',
      store.selectedProviders
    );
    const rawCandidates: string[] = [];
    if (isGeminiConfigured()) {
      const prefGemini =
        resolvedModel === 'gemini-3.5-flash-lite' ||
        resolvedModel === 'gemini-4-hydrogen' ||
        resolvedModel === 'gemini-helium'
          ? resolvedModel
          : 'gemini-4-hydrogen';
      rawCandidates.push(prefGemini, 'gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-helium');
    }
    if (isOpenAIConfigured()) {
      if (selectedScriptureModel.startsWith('openai-') || selectedSermonModel.startsWith('openai-')) {
        rawCandidates.unshift('openai-gpt-4o-mini');
      } else {
        rawCandidates.push('openai-gpt-4o-mini');
      }
    }
    const hasVaultProvider =
      universalAiVault.getEligibleProvidersForFunction('bible_matching').length > 0 ||
      universalAiVault.getEligibleProvidersForFunction('sermon_analysis').length > 0;
    if (hasVaultProvider) {
      rawCandidates.push('universal-vault');
    }

    const candidates = orderCandidatesWithHealth(rawCandidates);

    deepAnalysisInFlightCount++;
    try {
      let analysis: StructuredTranscriptAnalysis | null = null;
      let providerUsed = '';
      let lastError: unknown = null;

      for (const candId of candidates) {
        try {
          if (
            candId === 'gemini-4-hydrogen' ||
            candId === 'gemini-3.5-flash-lite' ||
            candId === 'gemini-helium'
          ) {
            const interaction = await withTimeout(
              ai.interactions.create(
                {
                  model: candId,
                  system_instruction: systemInstruction,
                  input: userInput,
                  generation_config: { thinking_level: 'low' },
                  store: false,
                  response_format: {
                    type: 'text',
                    mime_type: 'application/json',
                    schema: deepResponseSchema,
                  },
                },
                { timeout: 11_000 }
              ),
              13_000,
              `Deep analysis (${candId})`
            );
            const parsed = parseLooseDeepJson(interaction.output_text || '');
            if (!parsed) throw new Error(`${candId} returned empty or invalid JSON`);
            analysis = parsed;
            providerUsed = candId;
            markProviderSuccess(candId);
            break;
          } else if (candId === 'openai-gpt-4o-mini') {
            const apiKey = process.env.OPENAI_API_KEY?.trim();
            if (!apiKey) throw new Error('OPENAI_API_KEY missing');
            const resp = await fetch('https://api.openai.com/v1/chat/completions', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
              },
              signal: AbortSignal.timeout(12_000),
              body: JSON.stringify({
                model: 'gpt-4o-mini',
                response_format: { type: 'json_object' },
                max_tokens: 700,
                messages: [
                  {
                    role: 'system',
                    content: `${systemInstruction}\nOutput JSON with optional keys: detectedStage, stageConfidence, scriptureReference { book, chapter, verse, translation, isImplicitQuote, matchCategory, confidence, reason }, suggestedScriptures [{ book, chapter, verse, translation, confidence, matchCategory, reason }], sermonPoint { outlineTitle, takeaway, verbatimQuote, quoteType, quoteConfidence, sermonThemeUpdate }, detectedSpeakerName, detectedChurchName, announcements, liveSummaryUpdate.`,
                  },
                  { role: 'user', content: userInput },
                ],
              }),
            });
            if (!resp.ok) throw new Error(`OpenAI HTTP ${resp.status}`);
            const data = (await resp.json()) as {
              choices?: Array<{ message?: { content?: string } }>;
            };
            const parsed = parseLooseDeepJson(data.choices?.[0]?.message?.content || '');
            if (!parsed) throw new Error('OpenAI returned invalid JSON');
            analysis = parsed;
            providerUsed = 'openai-gpt-4o-mini';
            markProviderSuccess(candId);
            break;
          } else if (candId === 'universal-vault') {
            const vaultFn =
              universalAiVault.getEligibleProvidersForFunction('bible_matching').length > 0
                ? 'bible_matching'
                : 'sermon_analysis';
            const vaultRes = await invokeUniversalText({
              fn: vaultFn,
              systemPrompt: `${systemInstruction}\nOutput JSON with optional keys: detectedStage, stageConfidence, scriptureReference { book, chapter, verse, translation, isImplicitQuote, matchCategory, confidence, reason }, suggestedScriptures [{ book, chapter, verse, translation, confidence, matchCategory, reason }], sermonPoint { outlineTitle, takeaway, verbatimQuote, quoteType, quoteConfidence, sermonThemeUpdate }, detectedSpeakerName, detectedChurchName, announcements, liveSummaryUpdate.`,
              userPrompt: userInput,
              jsonMode: true,
              maxTokens: 750,
            });
            if (!vaultRes.ok) throw new Error(vaultRes.error || 'Universal AI Vault call failed');
            const parsed = parseLooseDeepJson(vaultRes.text);
            if (!parsed) throw new Error('Universal AI Vault returned invalid JSON');
            analysis = parsed;
            providerUsed = vaultRes.keyLabel || vaultRes.providerId || 'universal-vault';
            markProviderSuccess(candId);
            break;
          }
        } catch (err) {
          lastError = err;
          markProviderFailure(candId, err instanceof Error ? err.message : String(err));
        }
      }

      // If all cloud LLM candidates failed or none are configured, run our deterministic rolling-window safety net
      // so Bible detection NEVER stops working while transcription is running!
      if (!analysis) {
        let safetyChanged = false;
        if (!alreadyMatchedScripture) {
          safetyChanged = await runRollingDeterministicScriptureSafetyNet({
            store,
            rollingWindow: rollingDeepWindow,
            latestText: text.trim(),
            timestamp,
            entry,
          });
        }
        if (safetyChanged) {
          liveTickVersion++;
          engine.persist();
          notifyStageStateChanged();
          res.json({
            entry,
            serviceState: store.serviceState,
            sermon: store.sermon,
            announcements: store.announcements,
            visualThemes: getAllVisualThemes(store),
            aiSummaryApplied: true,
            providerUsed: 'deterministic-rolling-fallback',
          });
          return;
        }
        if (lastError) {
          const mapped = extractGeminiErrorMessage(lastError);
          engine.persist();
          res.status(mapped.status).json({
            error: mapped.message,
            serviceState: store.serviceState,
          });
          return;
        }
        res.json({
          entry,
          serviceState: store.serviceState,
          sermon: store.sermon,
          announcements: store.announcements,
          aiSummaryApplied: false,
          onlineUnavailable: true,
        });
        return;
      }

      if (analysis.matchedCustomCue?.cue) {
        const aiCueRes = await executeAiMatchedCustomCue(
          analysis.matchedCustomCue,
          text,
          activeChannel
        );
        if (aiCueRes.handled && entry && aiCueRes.intent) {
          entry.detectedIntent = aiCueRes.intent;
        }
      }

      applyDetectedSpeakerAndChurch(text, analysis.detectedSpeakerName, analysis.detectedChurchName);

      if (analysis.detectedStage && typeof analysis.stageConfidence === 'number') {
        engine.proposeStageTransition(
          analysis.detectedStage,
          analysis.stageConfidence,
          activeChannel,
          analysis.ambiguityNote || null
        );
      }

      const manualOverrideBlocking =
        Boolean(store.serviceState.scriptureLocked) || Boolean(store.serviceState.autoScripturePaused);
      let stateMutated = false;

      const deepPolicy = getModeDetectionPolicy(store.serviceState);

      if (analysis.scriptureReference && !alreadyMatchedScripture) {
        const ref = analysis.scriptureReference;
        const isStory = ref.matchCategory === 'biblical_story';
        const isVerbatim = ref.matchCategory === 'verbatim_quote';
        const isParaphrase = ref.matchCategory === 'paraphrase' || (Boolean(ref.isImplicitQuote) && !isVerbatim && !isStory);
        const isImplicit = Boolean(ref.isImplicitQuote) || isStory || isParaphrase || isVerbatim;
        // STRICT MODE GATE: outside Sermon Mode (Prayer, Worship, Hymns, Announcements, etc.),
        // block ALL non-reference matches (verbatim quotes, paraphrases, stories) — ONLY explicit references display!
        const blockedByModeGate = !deepPolicy.allowParaphraseAndStory && isImplicit;
        const targetTrans = ref.translation || getPrimaryTranslation();
        const slide = blockedByModeGate
          ? null
          : await buildScriptureSlideAsync(
              ref.book,
              ref.chapter,
              ref.verse,
              targetTrans,
              getDualTranslation()
            );
        if (slide) {
          if (isImplicit) {
            const lexicalSim = Math.max(
              bibleStore.computeVerseSimilarity(text, ref.book, ref.chapter, ref.verse, targetTrans),
              bibleStore.computeVerseSimilarity(rollingDeepWindow, ref.book, ref.chapter, ref.verse, targetTrans)
            );
            const rawAiConf =
              typeof ref.confidence === 'number' && Number.isFinite(ref.confidence)
                ? Math.max(0.4, Math.min(0.98, ref.confidence))
                : isStory
                ? 0.84
                : 0.78;
            // Combine lexical overlap with calibrated semantic confidence so conceptual paraphrases
            // and biblical stories aren't crushed to 15% and dropped!
            const effectiveScore = Number(
              Math.min(
                0.96,
                Math.max(
                  lexicalSim,
                  isStory
                    ? rawAiConf * 0.92
                    : isVerbatim
                    ? rawAiConf * 0.94
                    : rawAiConf >= 0.86
                    ? rawAiConf * 0.91
                    : rawAiConf * 0.84
                )
              ).toFixed(2)
            );
            const pct = Math.round(effectiveScore * 100);
            slide.scriptureMatchKind = isVerbatim ? 'verbatim_quote' : 'paraphrase';
            slide.similarityScore = effectiveScore;
            slide.confidence = effectiveScore;
            const kindBadge = isStory ? 'Story Match' : isVerbatim ? 'Verbatim' : 'Paraphrase';
            slide.subtitle = `${slide.subtitle || `${slide.title} · ${targetTrans}`} · ${pct}% ${kindBadge}`;
            slide.matchReason = ref.reason || `${pct}% AI ${kindBadge} (${targetTrans})`;
            slide.verifiedSource = isStory
              ? `AI Story Match (${targetTrans})`
              : isVerbatim
              ? `AI Verbatim Match (${targetTrans})`
              : `AI Bible Paraphrase (${targetTrans})`;

            const threshold = Math.max(
              0.8,
              typeof store.serviceState.paraphraseAutoThreshold === 'number'
                ? store.serviceState.paraphraseAutoThreshold
                : PARAPHRASE_AUTO_THRESHOLD
            );
            const canAutoLive =
              deepPolicy.sermonModeActive &&
              deepPolicy.allowParaphraseAndStory &&
              store.serviceState.autonomyMode === 'autonomous' &&
              !manualOverrideBlocking &&
              effectiveScore >= threshold;

            if (canAutoLive) {
              engine.applySlideToPreviewOrLive(slide, true);
              lastLiveScriptureAtMs = Date.now();
            } else {
              engine.enqueueSuggestion(slide);
              if (!manualOverrideBlocking) {
                store.serviceState.previewSlide = slide;
              }
            }
          } else {
            slide.scriptureMatchKind = 'reference';
            slide.similarityScore = 1.0;
            slide.confidence = 0.96;
            slide.matchReason = '100% Explicit Scripture Reference (AI Verified)';
            const shouldAutoProject =
              store.serviceState.autonomyMode === 'autonomous' && !manualOverrideBlocking;
            engine.applySlideToPreviewOrLive(slide, shouldAutoProject);
            if (manualOverrideBlocking) {
              engine.enqueueSuggestion(slide);
            } else if (shouldAutoProject) {
              lastLiveScriptureAtMs = Date.now();
            }
          }
          store.sermon.scriptureIndex.unshift({
            reference: slide.title,
            translation: targetTrans,
            context: text.slice(0, 90),
            timestamp,
          });
          if (entry && !entry.detectedIntent) entry.detectedIntent = `Scripture: ${slide.title}`;
          stateMutated = true;
        }
      }

      if (analysis.suggestedScriptures?.length && !alreadyMatchedScripture) {
        const liveTitleLower = store.serviceState.liveSlide.title.trim().toLowerCase();
        const rankedSuggestions = [...analysis.suggestedScriptures]
          .sort((a, b) => (b.confidence ?? 0.7) - (a.confidence ?? 0.7))
          .slice(0, 3);
        for (const sug of [...rankedSuggestions].reverse()) {
          const isSugStory = sug.matchCategory === 'biblical_story';
          const isSugVerbatim = sug.matchCategory === 'verbatim_quote';
          const isSugRef = sug.matchCategory === 'reference';
          // Outside Sermon Mode, drop ALL non-reference suggestions (quotes, paraphrases, stories)
          if (!deepPolicy.allowParaphraseAndStory && !isSugRef) continue;
          const targetTrans = sug.translation || getPrimaryTranslation();
          const sugSlide = await buildScriptureSlideAsync(
            sug.book,
            sug.chapter,
            sug.verse,
            targetTrans,
            getDualTranslation()
          );
          if (sugSlide) {
            if (sugSlide.title.trim().toLowerCase() === liveTitleLower) continue;
            const isStory = isSugStory;
            const isVerbatim = isSugVerbatim;
            const rawConf =
              typeof sug.confidence === 'number' && Number.isFinite(sug.confidence)
                ? Math.max(0.35, Math.min(0.95, sug.confidence))
                : 0.72;
            const lexicalSim = Math.max(
              bibleStore.computeVerseSimilarity(text, sug.book, sug.chapter, sug.verse, targetTrans),
              bibleStore.computeVerseSimilarity(rollingDeepWindow, sug.book, sug.chapter, sug.verse, targetTrans)
            );
            const effectiveScore = Number(
              Math.min(0.94, Math.max(lexicalSim, rawConf * (isStory ? 0.9 : 0.85))).toFixed(2)
            );
            const pct = Math.round(effectiveScore * 100);
            const kindBadge = isStory ? 'Story Match' : isVerbatim ? 'Verbatim' : 'Paraphrase';
            sugSlide.scriptureMatchKind = isVerbatim ? 'verbatim_quote' : 'paraphrase';
            sugSlide.similarityScore = effectiveScore;
            sugSlide.confidence = effectiveScore;
            sugSlide.matchReason = sug.reason || `${pct}% AI ${kindBadge}`;
            sugSlide.subtitle = `${sugSlide.subtitle || `${sugSlide.title} · ${targetTrans}`} · ${pct}% ${kindBadge}`;
            sugSlide.verifiedSource = sug.reason
              ? `AI Possible Verse: ${sug.reason}`
              : `AI ${kindBadge} (${targetTrans})`;
            engine.enqueueSuggestion(sugSlide);
            if (!analysis.scriptureReference && !manualOverrideBlocking) {
              store.serviceState.previewSlide = sugSlide;
            }
            stateMutated = true;
          }
        }
        if (entry && !entry.detectedIntent) {
          entry.detectedIntent = `Possible Verse: ${rankedSuggestions
            .map((s) => `${s.book} ${s.chapter}:${s.verse}`)
            .join(' · ')}`;
        }
      }

      // If the LLM returned no scripture hit for this chunk, run the deterministic rolling-window
      // safety net so verbatim quotes, paraphrases, and stories spanning 2-4 chunks are still caught.
      if (
        !alreadyMatchedScripture &&
        !analysis.scriptureReference &&
        (!analysis.suggestedScriptures || analysis.suggestedScriptures.length === 0)
      ) {
        const rollingCaught = await runRollingDeterministicScriptureSafetyNet({
          store,
          rollingWindow: rollingDeepWindow,
          latestText: text.trim(),
          timestamp,
          entry,
        });
        if (rollingCaught) {
          stateMutated = true;
        }
      }

      const deepHymnLocked = Boolean(
        store.serviceState.activeHymnLocked && store.serviceState.lockedHymnId
      );
      const deepHymnAutoBlocked = isHymnOrSongAutoBlocked(store.serviceState);
      const deepInSermonMode = computeSermonModeActive(store.serviceState);
      const deepAllowHymnal =
        !deepHymnAutoBlocked &&
        (hasExplicitHymnalKeyword(text) ||
          store.serviceState.activeListeningMode === 'hymn' ||
          Date.now() - lastSpokenHymnalContext.atMs <= 45_000);
      if (
        !deepHymnLocked &&
        !deepHymnAutoBlocked &&
        analysis.songOrHymnCue &&
        deepAllowHymnal &&
        !alreadyMatchedScripture &&
        !entry?.detectedIntent
      ) {
        const cue = analysis.songOrHymnCue;
        const cueStr = [
          cue.hymnalEdition || '',
          cue.titleOrNumber || '',
          cue.repeatRefrain ? 'refrain' : '',
          cue.requestedStanzaNumbers?.[0] ? `stanza ${cue.requestedStanzaNumbers[0]}` : '',
        ]
          .filter(Boolean)
          .join(' ');
        const matchedHymn =
          songStore.findHymnBySpokenInstruction(cueStr, {
            allowBareNumber: true,
            preferredEdition: lastSpokenHymnalContext.edition,
            hymnModeActive: true,
          }) ||
          (() => {
            const s = songStore.searchSongs(
              cue.titleOrNumber || '',
              cue.hymnalEdition,
              'all',
              1
            ).songs[0];
            return s ? { song: s, requestedSectionIndex: undefined } : null;
          })();
        if (matchedHymn) {
          const secIdx = Math.min(
            matchedHymn.song.sections.length - 1,
            Math.max(0, matchedHymn.requestedSectionIndex ?? 0)
          );
          const sec = matchedHymn.song.sections[secIdx];
          const nextSec = matchedHymn.song.sections[secIdx + 1] || null;
          const slide = buildSongSectionSlide(
            matchedHymn.song,
            sec,
            0,
            sec.lines[1] || nextSec?.lines[0] || null
          );
          slide.confidence = 0.9;
          store.serviceState.lyricSync.songId = matchedHymn.song.id;
          store.serviceState.lyricSync.songTitle = matchedHymn.song.title;
          store.serviceState.lyricSync.sectionId = sec.id;
          store.serviceState.lyricSync.sectionLabel = sec.label;
          const shouldProject =
            store.serviceState.autonomyMode === 'autonomous' && !store.serviceState.displayFrozen;
          engine.applySlideToPreviewOrLive(slide, shouldProject);
          lockActiveHymn(matchedHymn.song, 'Spoken cue trigger (AI)');
          if (shouldProject && nextSec) {
            store.serviceState.previewSlide = buildSongSectionSlide(
              matchedHymn.song,
              nextSec,
              0,
              nextSec.lines[1] || null
            );
          }
          if (entry) entry.detectedIntent = `Hymnal Cue (Locked): ${matchedHymn.song.title} (${sec.label})`;
          stateMutated = true;
        }
      }

      // Strict Mode Separation + Interval Lock: Sermon Points & Quotes ONLY in Sermon Mode + after X-min cooldown
      const deepNowMs = Date.now();
      const deepKpIntervalReady =
        deepInSermonMode &&
        !store.serviceState.singingDetected &&
        isKeyPointIntervalElapsed(store.serviceState, deepNowMs);
      if (deepInSermonMode && analysis.sermonPoint) {
        const sp = analysis.sermonPoint;
        if (sp.sermonThemeUpdate) store.sermon.centralTheme = sp.sermonThemeUpdate;
        if (sp.outlineTitle) {
          const existing = store.sermon.outline.find(
            (o) => o.title.toLowerCase() === sp.outlineTitle?.toLowerCase()
          );
          if (existing) {
            if (sp.subpoint && !existing.subpoints.includes(sp.subpoint)) {
              existing.subpoints.push(sp.subpoint);
            }
          } else {
            store.sermon.outline.push({
              id: `out-${Date.now()}`,
              title: sp.outlineTitle,
              subpoints: sp.subpoint ? [sp.subpoint] : [],
              scriptures: analysis.scriptureReference
                ? [`${analysis.scriptureReference.book} ${analysis.scriptureReference.chapter}:${analysis.scriptureReference.verse}`]
                : [],
              illustrations: [],
            });
          }
        }
        if (sp.takeaway && !store.sermon.keyTakeaways.includes(sp.takeaway)) {
          store.sermon.keyTakeaways.push(sp.takeaway);
        }
        if (sp.actionPoint && !store.sermon.actionPoints.includes(sp.actionPoint)) {
          store.sermon.actionPoints.push(sp.actionPoint);
        }
        if (sp.pastorPrayerPoint && !store.sermon.pastorPrayerPoints.includes(sp.pastorPrayerPoint)) {
          store.sermon.pastorPrayerPoints.push(sp.pastorPrayerPoint);
        }
        if (sp.aiSuggestedPrayer && !store.sermon.aiSuggestedPrayers.includes(sp.aiSuggestedPrayer)) {
          store.sermon.aiSuggestedPrayers.push(sp.aiSuggestedPrayer);
        }
        if (deepKpIntervalReady) {
          const rawPointBody = (sp.verbatimQuote || sp.takeaway || sp.outlineTitle || '').trim();
          const qType = sp.verbatimQuote ? sp.quoteType || 'key_point' : sp.quoteType === 'punchline' ? 'punchline' : 'key_point';
          const pointBody = polishGrammaticalSentence(rawPointBody);
          const grammarOk = pointBody.length >= 20 && (qType === 'verbatim' || isGrammaticallyCompleteSentence(pointBody));
          const isDuplicatePoint =
            pointBody.length > 0 &&
            isNearDuplicateText(pointBody, store.sermon.quotes.map((q) => q.text));
          if (grammarOk && !isDuplicatePoint && !hasExplicitHymnalKeyword(text)) {
            const quoteId = `q-${deepNowMs}`;
            const speaker = store.sermon.speaker || 'Guest Minister';
            const churchName = store.serviceState.churchName || 'Grace Covenant Sanctuary';
            const quoteSlide: ProjectionSlide = {
              id: `slide-quote-${quoteId}`,
              type: qType === 'verbatim' ? 'quotation' : 'key_point',
              title: qType === 'verbatim' ? speaker : qType === 'punchline' ? 'Punchline' : sp.outlineTitle || 'Key Point',
              body: pointBody,
              subtitle: formatAttributionSubtitle(speaker, churchName),
              metadataLine: formatAttributionMeta(churchName, store.sermon.title),
              themeId: 'theme-sermon',
              isVerbatimQuote: qType === 'verbatim',
              verifiedSource:
                qType === 'verbatim'
                  ? 'Verbatim Spoken Transcript'
                  : qType === 'punchline'
                  ? 'Sermon Punchline'
                  : 'Sermon Key Point',
              confidence: sp.quoteConfidence ?? 0.86,
              timestamp,
            };
            const { projectedLive } = engine.applySlideToPreviewOrLive(quoteSlide, false, { isManual: false });
            if (projectedLive) {
              const ivMs = getKeyPointIntervalMs(store.serviceState);
              store.serviceState.lastKeyPointBroadcastAt = timestamp;
              store.serviceState.nextKeyPointBroadcastAt = new Date(deepNowMs + ivMs).toISOString();
            }
            store.sermon.quotes.unshift({
              id: quoteId,
              contentType: qType,
              text: pointBody,
              speaker,
              churchName,
              sermonTitle: store.sermon.title,
              associatedScripture: analysis.scriptureReference
                ? `${analysis.scriptureReference.book} ${analysis.scriptureReference.chapter}:${analysis.scriptureReference.verse}`
                : undefined,
              confidence: sp.quoteConfidence ?? 0.86,
              status: projectedLive ? 'projected' : 'pending',
              broadcastedAt: projectedLive ? timestamp : null,
              timestamp,
            });
            if (entry && !entry.detectedIntent) {
              entry.detectedIntent = `Sermon ${qType}: ${pointBody.slice(0, 48)}…`;
            }
            stateMutated = true;
          }
        }
      }

      if (deepInSermonMode && analysis.liveSummaryUpdate) {
        store.sermon.liveSummary = analysis.liveSummaryUpdate;
      }

      // Global Announcement & Church Notice Detection (Mode-Independent — works during Sermon, Prayer, Hymn, Worship & Announcements)
      if (analysis.announcements && analysis.announcements.length > 0) {
        const existingAnnProbes = store.announcements.flatMap((existing) => [
          existing.summary,
          existing.draftCopy || '',
          `${existing.title} ${existing.summary}`,
        ]).filter(Boolean);
        for (const ann of analysis.announcements) {
          const candidateProbe = `${ann.title || ''} ${ann.summary || ''}`.trim();
          const duplicate =
            !candidateProbe ||
            isNearDuplicateText(ann.summary || ann.title, existingAnnProbes) ||
            isNearDuplicateText(candidateProbe, existingAnnProbes);
          if (!duplicate) {
            existingAnnProbes.push(candidateProbe);
            const annAny = ann as typeof ann & {
              contactName?: string;
              phoneNumber?: string;
              accountDetails?: string;
              emailAddress?: string;
            };
            const newAnn: AnnouncementItem = {
              id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              title: ann.title,
              dateText: ann.dateText || 'Upcoming',
              timeText: ann.timeText || 'TBA',
              venue: ann.venue || 'Main Sanctuary',
              organizer: ann.organizer || 'Church Office',
              targetGroup: ann.targetGroup || 'Entire Congregation',
              registrationDeadline: ann.registrationDeadline,
              contactName: annAny.contactName,
              phoneNumber: annAny.phoneNumber,
              accountDetails: annAny.accountDetails,
              emailAddress: annAny.emailAddress,
              summary: ann.summary,
              rawTranscript: text,
              status: 'detected',
              createdAt: timestamp,
            };
            store.announcements.unshift(newAnn);
            const annCardSlide = buildAnnouncementCardSlide(
              newAnn,
              store.serviceState.churchName,
              'AI Announcement Card'
            );
            engine.enqueueSuggestion(annCardSlide);
            store.serviceState.previewSlide = annCardSlide;
            const manualRecentlyPinned =
              engine.isManualLiveActive() && Date.now() - engine.getLastManualLiveAtMs() < 15_000;
            if (
              store.serviceState.autonomyMode === 'autonomous' &&
              !store.serviceState.displayFrozen &&
              !manualRecentlyPinned &&
              store.serviceState.autoBroadcastAnnouncements !== false
            ) {
              newAnn.status = 'projected';
              engine.applySlideToPreviewOrLive(annCardSlide, true, {
                isManual: false,
                keepInSuggestions: true,
              });
              store.serviceState.lastAnnouncementBroadcastAt = timestamp;
            }
            stateMutated = true;
          }
        }
        if (entry && !entry.detectedIntent) {
          entry.detectedIntent = `Extracted ${analysis.announcements.length} Announcement(s)`;
        }
      }

      if (stateMutated) {
        liveTickVersion++;
        notifyStageStateChanged();
      }
      engine.persist();
      maybeTriggerAutoTheme();
      res.json({
        entry,
        serviceState: store.serviceState,
        sermon: store.sermon,
        announcements: store.announcements,
        visualThemes: getAllVisualThemes(store),
        aiSummaryApplied: true,
        providerUsed,
      });
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      engine.persist();
      res.status(mapped.status).json({
        error: mapped.message,
        serviceState: store.serviceState,
      });
    } finally {
      deepAnalysisInFlightCount = Math.max(0, deepAnalysisInFlightCount - 1);
    }
  });

  /**
   * Core Autonomous Context & Intelligence Pipeline (Combined Legacy Endpoint):
   */
  router.post('/analyze/transcript-chunk', async (req, res) => {
    const { text, channel, language } = req.body as {
      text: string;
      channel?: AudioChannelRole;
      language?: string;
    };

    if (!text || !text.trim()) {
      res.status(400).json({ error: 'Transcript text is required' });
      return;
    }

    const instant = await runInstantAnalysis(text, channel, language);
    const store = engine.getStore();
    const { entry, activeChannel, timestamp, verifiedScriptureSlide, activeSongAction } = instant;

    // 3. Offline Mode deterministic fallback (only when explicitly set to offline)
    if (store.serviceState.engineMode === 'offline') {
      engine.persist();
      res.json({
        entry,
        serviceState: store.serviceState,
        sermon: store.sermon,
        announcements: store.announcements,
        activeSongAction,
        aiSummaryApplied: false,
      });
      return;
    }

    // 4. Cloud AI Multimodal Reasoning via Gemini 4 Hydrogen (Structured Output)
    const model = resolveModelForTask(
      store.serviceState.engineMode,
      'sermon_intelligence',
      store.selectedProviders
    );

    const recentTranscripts = store.transcripts
      .slice(-6)
      .map((t) => `[${t.channel}] ${t.text}`)
      .join('\n');

    const dictionaryList = store.dictionary.map((d) => d.term).join(', ');
    const customCuePromptBlock = cueManagerStore.buildDetectionSystemInstructionBlock(
      bibleStore.getTranslations()
    );

    try {
      const interaction = await ai.interactions.create({
        model: model === 'local-phonetic-dtw' ? 'gemini-4-hydrogen' : model,
        system_instruction: `You are GLORYFLOW AI, an expert sermon-focused church media director.
Analyze the latest church service transcript chunk in context.
PRIMARY FOCUS: Sermons, Bible references, verbatim or near-verbatim Bible quotations (with or without references), and concise live sermon key points / takeaways.
CRITICAL POLICIES:
1. NEVER invent or fabricate Bible verse text or song lyrics. Only output book/chapter/verse references or song identifiers.
2. STRICT HYMNAL GUARD: Do NOT suggest or quote hymns or hymnal wordings unless the speaker explicitly says "hymn", "hymnal", "hymnbook", "Sacred Songs and Solos", or "S.S & S" ("SS&S"). Focus strictly on Bible passages and sermon key points.
3. FAITHFUL QUOTATION POLICY: Only set quoteType='verbatim' if the verbatimQuote matches the speaker's actual words in the transcript. If you synthesize a teaching point or summarize, set quoteType='key_point' or 'ai_summary'.
4. GLOBAL ANNOUNCEMENTS & CHURCH NOTICES (ZERO MISSED): At ANY point in the service, capture EVERY announcement and church notice (cue words, phrases, implicit reminders, or full paragraphs) — including weddings & marriage banns, dedications, baptisms, thanksgiving, memorials/condolences, meetings, rehearsals, fasting/communion/vigils, conferences/outreach, schedule changes/cancellations, forms/registration, transport/bus, lost & found, parking/vehicle notices, welfare/giving, AND any personal/contact/phone/account/email callouts. Never limit announcements to contact details alone.
5. Recognize West African / Nigerian / International church expressions, code-switching, and local names. Vocabulary hints: ${dictionaryList}.${customCuePromptBlock}`,
        input: `Current Service State:
- Stage: ${store.serviceState.currentStage}
- Active Channel: ${activeChannel}
- Current Live Slide: ${store.serviceState.liveSlide.type} — ${store.serviceState.liveSlide.title}
- Current Sermon Title: ${store.sermon.title} by ${store.sermon.speaker}
- Current Sermon Theme: ${store.sermon.centralTheme}

Recent Transcript Context:
${recentTranscripts}

Latest Utterance (${activeChannel}):
"${text.trim()}"`,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              detectedStage: {
                type: 'string',
                description: 'One of the 20 church service stages if clearly evidenced, else omit or keep current.',
              },
              stageConfidence: { type: 'number' },
              ambiguityNote: { type: 'string' },
              scriptureReference: {
                type: 'object',
                properties: {
                  book: { type: 'string' },
                  chapter: { type: 'integer' },
                  verse: { type: 'integer' },
                  translation: { type: 'string' },
                  isImplicitQuote: { type: 'boolean' },
                },
                required: ['book', 'chapter', 'verse'],
              },
              relativeScriptureNav: {
                type: 'string',
                enum: ['next_verse', 'prev_verse', 'switch_translation', 'show_both'],
              },
              requestedTranslation: { type: 'string' },
              sermonPoint: {
                type: 'object',
                properties: {
                  outlineTitle: { type: 'string' },
                  subpoint: { type: 'string' },
                  takeaway: { type: 'string' },
                  actionPoint: { type: 'string' },
                  pastorPrayerPoint: { type: 'string' },
                  aiSuggestedPrayer: { type: 'string' },
                  verbatimQuote: { type: 'string' },
                  quoteType: { type: 'string', enum: ['verbatim', 'key_point', 'ai_summary'] },
                  quoteConfidence: { type: 'number' },
                  sermonThemeUpdate: { type: 'string' },
                },
              },
              announcements: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    dateText: { type: 'string' },
                    timeText: { type: 'string' },
                    venue: { type: 'string' },
                    organizer: { type: 'string' },
                    targetGroup: { type: 'string' },
                    registrationDeadline: { type: 'string' },
                    contactName: { type: 'string' },
                    phoneNumber: { type: 'string' },
                    accountDetails: { type: 'string' },
                    emailAddress: { type: 'string' },
                    summary: { type: 'string' },
                  },
                  required: ['title', 'summary'],
                },
              },
              directorCommand: {
                type: 'object',
                properties: {
                  action: {
                    type: 'string',
                    enum: ['none', 'show_scripture', 'show_song', 'blackout', 'clear_text', 'unblank', 'next_slide', 'prev_slide', 'switch_theme'],
                  },
                  targetArg: { type: 'string' },
                },
              },
              matchedCustomCue: {
                type: 'object',
                properties: {
                  cue: { type: 'string' },
                  rawAction: { type: 'string' },
                  nativeActionType: { type: 'string' },
                  translationCode: { type: 'string' },
                  book: { type: 'string' },
                  chapter: { type: 'integer' },
                  verse: { type: 'integer' },
                  listeningMode: { type: 'string' },
                  serviceStage: { type: 'string' },
                  autonomyMode: { type: 'string' },
                  hymnQuery: { type: 'string' },
                  bannerTitle: { type: 'string' },
                  bannerBody: { type: 'string' },
                },
                required: ['cue'],
              },
              liveSummaryUpdate: { type: 'string' },
            },
          },
        },
      }, { timeout: 12_000 });

      const analysis = JSON.parse(interaction.output_text || '{}') as StructuredTranscriptAnalysis;

      if (analysis.matchedCustomCue?.cue) {
        const aiCueRes = await executeAiMatchedCustomCue(
          analysis.matchedCustomCue,
          text,
          activeChannel
        );
        if (aiCueRes.handled && aiCueRes.intent) {
          entry.detectedIntent = aiCueRes.intent;
        }
      }

      // Apply Stage Transition with Stability Hysteresis
      if (analysis.detectedStage && typeof analysis.stageConfidence === 'number') {
        engine.proposeStageTransition(
          analysis.detectedStage,
          analysis.stageConfidence,
          activeChannel,
          analysis.ambiguityNote || null
        );
      }

      // Apply Relative Scripture Navigation ("Read the next verse", "Go back to verse 5", "Show both translations")
      if (analysis.relativeScriptureNav && store.serviceState.liveSlide.type === 'scripture' && !verifiedScriptureSlide) {
        if (analysis.relativeScriptureNav === 'switch_translation' && analysis.requestedTranslation) {
          await switchBibleTranslation(analysis.requestedTranslation, {
            forceLive: store.serviceState.autonomyMode === 'autonomous',
            updatePrimary: true,
          });
        } else {
          const curRef = resolveScriptureAnchor(store.serviceState);
          if (curRef) {
            const delta =
              analysis.relativeScriptureNav === 'next_verse'
                ? 1
                : analysis.relativeScriptureNav === 'prev_verse'
                ? -1
                : 0;
            const targetTrans = analysis.requestedTranslation || getActiveScriptureTranslation();
            const nextRec = await bibleStore.lookupAdjacentVerseVerified(
              curRef.book,
              curRef.chapter,
              curRef.verse,
              delta,
              targetTrans
            );
            if (nextRec) {
              const dual =
                analysis.relativeScriptureNav === 'show_both'
                  ? store.serviceState.secondaryTranslation || 'WEB'
                  : getDualTranslation();
              const slide = await buildScriptureSlideAsync(
                nextRec.book,
                nextRec.chapter,
                nextRec.verse,
                targetTrans,
                dual
              );
              if (slide) {
                slide.scriptureMatchKind = 'reference';
                slide.similarityScore = 1.0;
                engine.applySlideToPreviewOrLive(slide, store.serviceState.autonomyMode === 'autonomous');
              }
            }
          }
        }
      } else if (analysis.scriptureReference && !verifiedScriptureSlide) {
        // Verify AI-detected implicit or explicit scripture STRICTLY against verified BibleStore / bible-api
        const ref = analysis.scriptureReference;
        const syncPolicy = getModeDetectionPolicy(store.serviceState);
        const isImplicit =
          Boolean(ref.isImplicitQuote) ||
          ref.matchCategory === 'verbatim_quote' ||
          ref.matchCategory === 'paraphrase' ||
          ref.matchCategory === 'biblical_story';
        // Outside Sermon Mode, ONLY explicit scripture references are displayed
        if (!isImplicit || syncPolicy.allowParaphraseAndStory) {
          const targetTrans = ref.translation || getPrimaryTranslation();
          const slide = await buildScriptureSlideAsync(
            ref.book,
            ref.chapter,
            ref.verse,
            targetTrans,
            getDualTranslation()
          );
          if (slide) {
            if (isImplicit) {
              const sim = bibleStore.computeVerseSimilarity(text, ref.book, ref.chapter, ref.verse, targetTrans);
              slide.scriptureMatchKind = ref.matchCategory === 'verbatim_quote' ? 'verbatim_quote' : 'paraphrase';
              slide.similarityScore = sim;
              slide.confidence = sim;
            } else {
              slide.scriptureMatchKind = 'reference';
              slide.similarityScore = 1.0;
              slide.confidence = 0.96;
            }
            engine.applySlideToPreviewOrLive(
              slide,
              !isImplicit && store.serviceState.autonomyMode === 'autonomous'
            );
            store.sermon.scriptureIndex.unshift({
              reference: slide.title,
              translation: targetTrans,
              context: text.slice(0, 90),
              timestamp,
            });
            entry.detectedIntent = entry.detectedIntent || `Scripture: ${slide.title}`;
          }
        }
      }

      // Apply Sermon Intelligence (Outline, Punchline Policy, Takeaways, Prayers) — STRICTLY Sermon Mode + Interval Lock
      const syncInSermonMode = computeSermonModeActive(store.serviceState);
      const syncNowMs = Date.now();
      const syncKpIntervalReady =
        syncInSermonMode &&
        !store.serviceState.singingDetected &&
        isKeyPointIntervalElapsed(store.serviceState, syncNowMs);
      if (syncInSermonMode && analysis.sermonPoint) {
        const sp = analysis.sermonPoint;
        if (sp.sermonThemeUpdate) store.sermon.centralTheme = sp.sermonThemeUpdate;
        if (sp.outlineTitle) {
          const existing = store.sermon.outline.find(
            (o) => o.title.toLowerCase() === sp.outlineTitle?.toLowerCase()
          );
          if (existing) {
            if (sp.subpoint && !existing.subpoints.includes(sp.subpoint)) {
              existing.subpoints.push(sp.subpoint);
            }
          } else {
            store.sermon.outline.push({
              id: `out-${Date.now()}`,
              title: sp.outlineTitle,
              subpoints: sp.subpoint ? [sp.subpoint] : [],
              scriptures: analysis.scriptureReference
                ? [`${analysis.scriptureReference.book} ${analysis.scriptureReference.chapter}:${analysis.scriptureReference.verse}`]
                : [],
              illustrations: [],
            });
          }
        }
        if (sp.takeaway && !store.sermon.keyTakeaways.includes(sp.takeaway)) {
          store.sermon.keyTakeaways.push(sp.takeaway);
        }
        if (sp.actionPoint && !store.sermon.actionPoints.includes(sp.actionPoint)) {
          store.sermon.actionPoints.push(sp.actionPoint);
        }
        if (sp.pastorPrayerPoint && !store.sermon.pastorPrayerPoints.includes(sp.pastorPrayerPoint)) {
          store.sermon.pastorPrayerPoints.push(sp.pastorPrayerPoint);
        }
        if (sp.aiSuggestedPrayer && !store.sermon.aiSuggestedPrayers.includes(sp.aiSuggestedPrayer)) {
          store.sermon.aiSuggestedPrayers.push(sp.aiSuggestedPrayer);
        }
        if (syncKpIntervalReady && sp.verbatimQuote) {
          const qType = sp.quoteType || 'key_point';
          const quoteId = `q-${syncNowMs}`;
          const quoteSlide: ProjectionSlide = {
            id: `slide-quote-${quoteId}`,
            type: qType === 'verbatim' ? 'quotation' : 'key_point',
            title: qType === 'verbatim' ? store.sermon.speaker : 'Key Teaching Point',
            body: sp.verbatimQuote,
            subtitle: store.sermon.title,
            metadataLine: `${store.serviceState.churchName} · ${store.sermon.date}`,
            themeId: 'theme-sermon',
            isVerbatimQuote: qType === 'verbatim',
            verifiedSource: qType === 'verbatim' ? 'Verbatim Spoken Transcript' : 'Sermon Key Point',
            confidence: sp.quoteConfidence ?? 0.86,
            timestamp,
          };

          const { projectedLive } = engine.applySlideToPreviewOrLive(quoteSlide, false, { isManual: false });
          if (projectedLive) {
            const ivMs = getKeyPointIntervalMs(store.serviceState);
            store.serviceState.lastKeyPointBroadcastAt = timestamp;
            store.serviceState.nextKeyPointBroadcastAt = new Date(syncNowMs + ivMs).toISOString();
          }
          store.sermon.quotes.unshift({
            id: quoteId,
            contentType: qType,
            text: sp.verbatimQuote,
            speaker: store.sermon.speaker,
            sermonTitle: store.sermon.title,
            associatedScripture: analysis.scriptureReference
              ? `${analysis.scriptureReference.book} ${analysis.scriptureReference.chapter}:${analysis.scriptureReference.verse}`
              : undefined,
            confidence: sp.quoteConfidence ?? 0.86,
            status: projectedLive ? 'projected' : 'pending',
            broadcastedAt: projectedLive ? timestamp : null,
            timestamp,
          });
          entry.detectedIntent = entry.detectedIntent || `Sermon ${qType}: ${sp.verbatimQuote.slice(0, 48)}…`;
        }
      }

      if (syncInSermonMode && analysis.liveSummaryUpdate) {
        store.sermon.liveSummary = analysis.liveSummaryUpdate;
      }

      // Global Automatic Announcements & Church Notices Extraction (Mode-Independent)
      if (analysis.announcements && analysis.announcements.length > 0) {
        const existingAnnProbes = store.announcements.flatMap((existing) => [
          existing.summary,
          existing.draftCopy || '',
          `${existing.title} ${existing.summary}`,
        ]).filter(Boolean);
        for (const ann of analysis.announcements) {
          const candidateProbe = `${ann.title || ''} ${ann.summary || ''}`.trim();
          const duplicate =
            !candidateProbe ||
            isNearDuplicateText(ann.summary || ann.title, existingAnnProbes) ||
            isNearDuplicateText(candidateProbe, existingAnnProbes);
          if (!duplicate) {
            existingAnnProbes.push(candidateProbe);
            const annAny = ann as typeof ann & {
              contactName?: string;
              phoneNumber?: string;
              accountDetails?: string;
              emailAddress?: string;
            };
            const newAnn: AnnouncementItem = {
              id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              title: ann.title,
              dateText: ann.dateText || 'Upcoming',
              timeText: ann.timeText || 'TBA',
              venue: ann.venue || 'Main Sanctuary',
              organizer: ann.organizer || 'Church Office',
              targetGroup: ann.targetGroup || 'Entire Congregation',
              registrationDeadline: ann.registrationDeadline,
              contactName: annAny.contactName,
              phoneNumber: annAny.phoneNumber,
              accountDetails: annAny.accountDetails,
              emailAddress: annAny.emailAddress,
              summary: ann.summary,
              rawTranscript: text,
              status: 'detected',
              createdAt: timestamp,
            };
            store.announcements.unshift(newAnn);
            const annCardSlide = buildAnnouncementCardSlide(
              newAnn,
              store.serviceState.churchName,
              'AI Announcement Card'
            );
            engine.enqueueSuggestion(annCardSlide);
            store.serviceState.previewSlide = annCardSlide;
            const manualRecentlyPinned =
              engine.isManualLiveActive() && Date.now() - engine.getLastManualLiveAtMs() < 15_000;
            if (
              store.serviceState.autonomyMode === 'autonomous' &&
              !store.serviceState.displayFrozen &&
              !manualRecentlyPinned &&
              store.serviceState.autoBroadcastAnnouncements !== false
            ) {
              newAnn.status = 'projected';
              engine.applySlideToPreviewOrLive(annCardSlide, true, {
                isManual: false,
                keepInSuggestions: true,
              });
              store.serviceState.lastAnnouncementBroadcastAt = timestamp;
            }
          }
        }
        entry.detectedIntent = `Extracted ${analysis.announcements.length} Announcement(s)`;
      }

      // Apply Explicit Director Voice/NL Commands
      if (analysis.directorCommand && analysis.directorCommand.action !== 'none') {
        const cmd = analysis.directorCommand;
        if (cmd.action === 'blackout') store.serviceState.blackout = true;
        if (cmd.action === 'unblank') {
          store.serviceState.blackout = false;
          store.serviceState.clearTextOnly = false;
        }
        if (cmd.action === 'clear_text') store.serviceState.clearTextOnly = true;
      }

      engine.persist();
      res.json({
        entry,
        serviceState: store.serviceState,
        sermon: store.sermon,
        announcements: store.announcements,
        activeSongAction,
        aiSummaryApplied: true,
      });
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      engine.persist();
      res.status(mapped.status).json({
        error: mapped.message,
        entry,
        serviceState: store.serviceState,
      });
    }
  });

  // Natural Language Media Director Command Bar
  router.post('/ai/command', async (req, res) => {
    const { command } = req.body as { command: string };
    if (!command || !command.trim()) {
      res.status(400).json({ error: 'Command cannot be empty' });
      return;
    }

    const store = engine.getStore();
    const s = store.serviceState;

    // Try fast deterministic checks first (verified scriptures/hymns/songs/blackout) in <15ms
    const lower = command.toLowerCase();
    if (lower.includes('blackout') || lower.includes('blank screen')) {
      s.blackout = true;
      engine.persist();
      res.json({ message: 'Stage output blacked out.', serviceState: s });
      return;
    }
    if (lower.includes('unblank') || lower.includes('restore screen') || lower.includes('resume screen')) {
      s.blackout = false;
      s.clearTextOnly = false;
      engine.persist();
      res.json({ message: 'Stage output restored.', serviceState: s });
      return;
    }
    if (lower.includes('clear text') || lower.includes('clear screen')) {
      s.clearTextOnly = true;
      engine.persist();
      res.json({ message: 'Slide text cleared.', serviceState: s });
      return;
    }

    const cmdCueNorm = cueManagerStore.normalizeSpokenTextWithCustomCues(command);
    const effectiveCommand = cmdCueNorm.changed ? cmdCueNorm.text : command;
    const parsed = bibleStore.parseSpokenReference(effectiveCommand);
    if (parsed) {
      const customCueTrans = cueManagerStore.resolveCustomTranslationInUtterance(command);
      if (customCueTrans) {
        s.primaryTranslation = customCueTrans;
      }
      const targetTrans = customCueTrans || parsed.translation || getPrimaryTranslation();
      const slide = await buildScriptureSlideAsync(
        parsed.book,
        parsed.chapter,
        parsed.verse,
        targetTrans,
        getDualTranslation()
      );
      if (slide) {
        engine.applySlideToPreviewOrLive(slide, true);
        store.customVerses = bibleStore.getCustomVerses();
        engine.persist();
        res.json({ message: `Projected ${slide.title} (${targetTrans}).`, serviceState: s });
        return;
      }
    }

    const customCmdMatch = cueManagerStore.matchCustomCueInSpeech(command);
    if (customCmdMatch) {
      const exec = await executeResolvedCustomCueAction(customCmdMatch.entry.resolvedAction, {
        cueLabel: customCmdMatch.entry.cue,
        matchedPhrase: customCmdMatch.matchedPhrase,
        spokenText: command,
        activeChannel: s.activeChannel,
        forceLive: true,
        skipDebounce: true,
      });
      if (exec.handled) {
        engine.persist();
        res.json({
          message: exec.intent || `Executed custom cue "${customCmdMatch.entry.cue}".`,
          serviceState: engine.getState(),
        });
        return;
      }
    }

    const cmdTransSwitch = parseSpokenTranslationSwitch(command);
    if (cmdTransSwitch) {
      const switched = await switchBibleTranslation(cmdTransSwitch.translation, {
        forceLive: true,
        updatePrimary: true,
      });
      if (switched) {
        engine.persist();
        res.json({
          message: `Switched primary Bible translation to ${switched.translation}.`,
          serviceState: engine.getState(),
        });
        return;
      }
    }

    const hymn = songStore.findHymnBySpokenInstruction(command);
    if (hymn) {
      const secMatch = hymn.song.sections.find((sec) =>
        lower.includes(sec.label.toLowerCase())
      );
      const sec =
        (hymn.requestedSectionIndex !== undefined
          ? hymn.song.sections[hymn.requestedSectionIndex]
          : undefined) ||
        secMatch ||
        hymn.song.sections[0];
      const nextSec = hymn.song.sections[hymn.song.sections.indexOf(sec) + 1] || null;
      const slide = buildSongSectionSlide(hymn.song, sec, 0, sec.lines[1] || nextSec?.lines[0] || null);
      s.lyricSync.songId = hymn.song.id;
      s.lyricSync.songTitle = hymn.song.title;
      s.lyricSync.sectionId = sec.id;
      s.lyricSync.sectionLabel = sec.label;
      engine.applySlideToPreviewOrLive(slide, true);
      if (nextSec) {
        s.previewSlide = buildSongSectionSlide(hymn.song, nextSec, 0, nextSec.lines[1] || null);
      }
      res.json({ message: `Projected ${hymn.song.title} (${sec.label}).`, serviceState: s });
      return;
    }

    if (s.engineMode === 'offline') {
      res.status(404).json({ error: 'Could not match offline command to a verified Bible verse or song.' });
      return;
    }

    try {
      const customCuePromptBlock = cueManagerStore.buildDetectionSystemInstructionBlock(
        bibleStore.getTranslations()
      );
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction: `You interpret natural-language church media director commands.
Available visual theme IDs: ${getAllVisualThemes(engine.getStore()).map((t) => `${t.id} (${t.name})`).join(', ')}.
Available featured songs: ${songStore.getFeaturedSongs(40).map((sg) => `${sg.id}: ${sg.title}`).join('; ')}.
Available offline Bible translations: ${bibleStore.getTranslations().join(', ')}.${customCuePromptBlock}`,
        input: `Director Command: "${command}"
Current Live Slide: ${s.liveSlide.type} - ${s.liveSlide.title}
Current Stage: ${s.currentStage}`,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              intent: {
                type: 'string',
                enum: [
                  'project_scripture',
                  'project_song_section',
                  'switch_stage',
                  'switch_theme',
                  'toggle_dual_translation',
                  'generate_recap_slide',
                  'blackout',
                  'restore',
                  'unknown',
                ],
              },
              book: { type: 'string' },
              chapter: { type: 'integer' },
              verse: { type: 'integer' },
              translation: { type: 'string' },
              secondaryTranslation: { type: 'string' },
              songId: { type: 'string' },
              sectionKeyword: { type: 'string' },
              stage: { type: 'string' },
              themeId: { type: 'string' },
              explanation: { type: 'string' },
            },
            required: ['intent', 'explanation'],
          },
        },
      });

      const cmd = JSON.parse(interaction.output_text || '{}') as {
        intent: string;
        book?: string;
        chapter?: number;
        verse?: number;
        translation?: string;
        secondaryTranslation?: string;
        songId?: string;
        sectionKeyword?: string;
        stage?: ServiceStage;
        themeId?: string;
        explanation: string;
      };

      if (cmd.intent === 'project_scripture' && cmd.book && cmd.chapter && cmd.verse) {
        const slide = await buildScriptureSlideAsync(
          cmd.book,
          cmd.chapter,
          cmd.verse,
          cmd.translation || getPrimaryTranslation(),
          cmd.secondaryTranslation || getDualTranslation()
        );
        if (!slide) {
          res.status(404).json({ error: `Verified verse ${cmd.book} ${cmd.chapter}:${cmd.verse} could not be retrieved from verified Bible sources.` });
          return;
        }
        engine.applySlideToPreviewOrLive(slide, true);
      } else if (cmd.intent === 'project_song_section' && cmd.songId) {
        const song = songStore.getSongById(cmd.songId);
        if (song) {
          const sec =
            song.sections.find((x) =>
              cmd.sectionKeyword ? x.label.toLowerCase().includes(cmd.sectionKeyword.toLowerCase()) : false
            ) || song.sections[0];
          const slide = buildSongSectionSlide(song, sec);
          s.lyricSync.songId = song.id;
          s.lyricSync.songTitle = song.title;
          s.lyricSync.sectionId = sec.id;
          s.lyricSync.sectionLabel = sec.label;
          engine.applySlideToPreviewOrLive(slide, true);
        }
      } else if (cmd.intent === 'switch_stage' && cmd.stage) {
        engine.proposeStageTransition(cmd.stage, 0.99, s.activeChannel, null);
        s.liveSlide.themeId = themeIdForStage(cmd.stage);
      } else if (cmd.intent === 'switch_theme' && cmd.themeId) {
        s.liveSlide = { ...s.liveSlide, themeId: cmd.themeId };
      } else if (cmd.intent === 'toggle_dual_translation') {
        s.dualTranslationEnabled = !s.dualTranslationEnabled;
      } else if (cmd.intent === 'blackout') {
        s.blackout = true;
      } else if (cmd.intent === 'restore') {
        s.blackout = false;
        s.clearTextOnly = false;
      } else if (cmd.intent === 'generate_recap_slide') {
        const points = store.sermon.keyTakeaways.slice(0, 5);
        const slide: ProjectionSlide = {
          id: `slide-recap-${Date.now()}`,
          type: 'sermon_recap',
          title: `Sermon Recap: ${store.sermon.title}`,
          body: points.length ? points.map((p, i) => `${i + 1}. ${p}`).join('\n') : store.sermon.liveSummary,
          subtitle: `${store.sermon.speaker} · ${store.sermon.date}`,
          themeId: 'theme-sermon',
          verifiedSource: 'Sermon Summary Engine',
          timestamp: new Date().toISOString(),
        };
        engine.applySlideToPreviewOrLive(slide, true);
      }

      engine.persist();
      res.json({ message: cmd.explanation, serviceState: s });
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Multilingual Slide Translation
  router.post('/ai/translate-slide', async (req, res) => {
    const { text, targetLanguage } = req.body as { text: string; targetLanguage: string };
    if (!text || !targetLanguage) {
      res.status(400).json({ error: 'text and targetLanguage are required' });
      return;
    }
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          system_instruction: 'Translate the church presentation slide text accurately and reverently into the requested language. Return only the translated text.',
          input: `Target Language: ${targetLanguage}\n\nText:\n${text}`,
          generation_config: { thinking_level: 'low' },
          store: false,
        }),
        20_000,
        'Slide translation'
      );
      res.json({ translatedText: (interaction.output_text || '').trim() });
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Generate Final Sermon Recap + Editable Social Captions (selectable model, hard timeouts, strict online-only unless offline selected)
  router.post('/ai/sermon-recap', async (req, res) => {
    const store = engine.getStore();
    const { modelId } = (req.body || {}) as { modelId?: string };
    const preferred = modelId || store.selectedProviders.sermon_intelligence;

    try {
      const result = await summarizeSermonWithFailover({
        sermon: store.sermon,
        transcripts: store.transcripts,
        engineMode: store.serviceState.engineMode,
        preferredModelId: preferred,
      });

      if (!result.ok) {
        res.status(result.status).json({
          error: result.error,
          allOnlineFailed: result.allOnlineFailed,
          noOnlineConfigured: result.noOnlineConfigured,
          triedProviders: result.triedProviders,
        });
        return;
      }

      store.sermon.liveSummary = result.recap.centralMessage;
      if (result.recap.majorPoints?.length) {
        store.sermon.keyTakeaways = result.recap.majorPoints;
      }
      engine.persist();
      res.json({
        recap: result.recap,
        sermon: store.sermon,
        providerUsed: result.recap.providerUsed,
        providerId: result.providerId,
        failoverNote: result.failoverNote,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate sermon recap',
      });
    }
  });

  // Intelligent Visual Background Composer (selectable model, hard timeouts, strict online-only unless offline selected)
  router.post('/ai/generate-visual', async (req, res) => {
    const { moodPrompt, stage, modelId, saveAsTheme, applyToAll } = (req.body || {}) as {
      moodPrompt?: string;
      stage?: ServiceStage;
      modelId?: string;
      saveAsTheme?: boolean;
      applyToAll?: boolean;
    };
    if (!moodPrompt || !moodPrompt.trim()) {
      res.status(400).json({ error: 'moodPrompt is required' });
      return;
    }

    const store = engine.getStore();
    const s = store.serviceState;
    const preferred = modelId || store.selectedProviders.visual_composition;

    try {
      const result = await generateImageWithFailover({
        moodPrompt: moodPrompt.trim(),
        stage,
        engineMode: s.engineMode,
        preferredModelId: preferred,
      });

      if (!result.ok) {
        res.status(result.status).json({
          error: result.error,
          allOnlineFailed: result.allOnlineFailed,
          noOnlineConfigured: result.noOnlineConfigured,
          triedProviders: result.triedProviders,
        });
        return;
      }

      let createdTheme: VisualTheme | null = null;
      const isRasterMedia = result.backdrop.startsWith('/api/media/background/');
      const isRasterData = result.backdrop.startsWith('data:image/');
      const safeSvgUrl = !isRasterMedia && !isRasterData ? svgToSafeDataUrl(result.backdrop) : null;

      if ((saveAsTheme || applyToAll) && (isRasterMedia || isRasterData || safeSvgUrl)) {
        if (!Array.isArray(store.customThemes)) store.customThemes = [];
        createdTheme = {
          id: `theme-ai-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          name: moodPrompt.trim().slice(0, 38),
          stageAffinity: result.providerUsed,
          imageUrl: isRasterMedia || isRasterData ? result.backdrop : undefined,
          svgDataUrl: safeSvgUrl || undefined,
          tone: 'dark',
          gradientCss: 'linear-gradient(155deg, #101319 0%, #07090d 100%)',
          scrimOpacity: 0.48,
          textColor: '#F8FAFC',
          accentColor: '#F0C76E',
          fontStyle: 'sans',
          isCustom: true,
          generatedPrompt: moodPrompt.trim().slice(0, 320),
          mediaFilename: isRasterMedia ? path.basename(result.backdrop) : undefined,
        };
        store.customThemes.push(createdTheme);
        if (applyToAll) {
          engine.setUniversalTheme(createdTheme.id, true);
        } else {
          s.previewSlide = { ...s.previewSlide, themeId: createdTheme.id, customSvgBackdrop: undefined };
        }
      } else {
        s.previewSlide = { ...s.previewSlide, customSvgBackdrop: result.backdrop };
      }

      engine.persist();
      res.json({
        svg: result.backdrop,
        providerUsed: result.providerUsed,
        providerId: result.providerId,
        failoverNote: result.failoverNote,
        theme: createdTheme,
        visualThemes: getAllVisualThemes(store),
        serviceState: engine.getState(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Visual generation failed',
      });
    }
  });

  // Verified Bible Search, Offline Pack Cache & Import
  router.post('/bible/search', async (req, res) => {
    try {
      const { query, translation } = (req.body || {}) as { query?: string; translation?: string };
      const results = await bibleStore.searchByTextOrPhraseAsync(query || '', translation || 'KJV', 12);
      res.json({ results });
    } catch (err) {
      res.status(500).json({
        results: [],
        error: err instanceof Error ? err.message : 'Scripture search failed',
      });
    }
  });

  // Instant chapter & verse counts for all 66 books (EasyWorship-style interconnected selectors)
  router.get('/bible/chapters', (req, res) => {
    const book = typeof req.query.book === 'string' ? req.query.book : 'Genesis';
    const translation =
      typeof req.query.translation === 'string' && req.query.translation.trim()
        ? req.query.translation.trim()
        : getPrimaryTranslation();
    const info = bibleStore.getBookChapterStructure(book, translation);
    res.json(info);
  });

  // Fast O(1) full-chapter verse fetch for client-side zero-latency Prev/Next Verse stepping
  router.get('/bible/chapter-verses', (req, res) => {
    const book = typeof req.query.book === 'string' ? req.query.book.trim() : 'Genesis';
    const chapter = Math.max(1, Math.round(Number(req.query.chapter) || 1));
    const translation =
      typeof req.query.translation === 'string' && req.query.translation.trim()
        ? canonicalizeTranslation(req.query.translation.trim()) || req.query.translation.trim()
        : getPrimaryTranslation();
    const verses = bibleStore.getChapterVerses(book, chapter, translation);
    res.json({
      book: bibleStore.normalizeBook(book) || book,
      chapter,
      translation,
      verses,
    });
  });

  // Flexible natural Bible reference parser + live DB validation + disambiguation
  router.post('/bible/parse-reference', async (req, res) => {
    const { input, translation } = (req.body || {}) as {
      input?: string;
      translation?: string;
    };
    if (!input || typeof input !== 'string' || !input.trim()) {
      res.status(400).json({ ok: false, error: 'Please enter a Bible reference.' });
      return;
    }

    const parsed = parseFlexibleBibleReference(
      input.trim(),
      bibleStore.getBooks(),
      bibleStore.getTranslations()
    );
    if (!parsed) {
      res.status(400).json({
        ok: false,
        error:
          'Could not understand that Bible reference. Try e.g. "John 3:16", "john 3 16", "Psal 23 verse 3", or "1 Cor 13 4-7".',
      });
      return;
    }

    const resolvedTrans =
      canonicalizeTranslation(parsed.translationHint || translation) || getPrimaryTranslation();

    // Verify top candidate against the real Bible database
    let passage = await bibleStore.lookupPassageRangeVerified(
      parsed.book,
      parsed.chapter,
      parsed.verseStart,
      parsed.verseEnd,
      resolvedTrans
    );

    let chosen = parsed;
    const verifiedAlternatives: typeof parsed.alternatives = [];

    // Also verify any disambiguation alternatives against the real DB
    for (const alt of parsed.alternatives) {
      const altCheck = bibleStore.lookupVerse(alt.book, alt.chapter, alt.verseStart, resolvedTrans);
      if (altCheck) {
        if (!passage) {
          passage = await bibleStore.lookupPassageRangeVerified(
            alt.book,
            alt.chapter,
            alt.verseStart,
            alt.verseEnd,
            resolvedTrans
          );
          chosen = {
            ...parsed,
            book: alt.book,
            chapter: alt.chapter,
            verseStart: alt.verseStart,
            verseEnd: alt.verseEnd,
            normalizedLabel:
              alt.verseEnd > alt.verseStart
                ? `${alt.book} ${alt.chapter}:${alt.verseStart}–${alt.verseEnd}`
                : `${alt.book} ${alt.chapter}:${alt.verseStart}`,
            isValidInCanon: alt.isValidInCanon,
          };
        } else {
          verifiedAlternatives.push(alt);
        }
      }
    }

    if (!passage) {
      res.status(404).json({
        ok: false,
        error:
          parsed.validationWarning ||
          `Could not find ${parsed.normalizedLabel} in ${resolvedTrans}.`,
        parsed: {
          ...parsed,
          translation: resolvedTrans,
          alternatives: verifiedAlternatives,
        },
      });
      return;
    }

    res.json({
      ok: true,
      parsed: {
        ...chosen,
        translation: passage.translation || resolvedTrans,
        alternatives: verifiedAlternatives,
      },
      passage,
    });
  });

  // Lookup, Preview, or Project any single Bible verse or verse range (e.g. John 3:16–18) with persistent manual reference tracking
  router.post('/bible/passage', async (req, res) => {
    const {
      book,
      chapter,
      verseStart,
      verseEnd,
      translation,
      target,
      pinManual = true,
    } = (req.body || {}) as {
      book?: string;
      chapter?: number;
      verseStart?: number;
      verseEnd?: number;
      translation?: string;
      target?: 'lookup' | 'preview' | 'live';
      pinManual?: boolean;
    };

    if (!book || typeof book !== 'string') {
      res.status(400).json({ error: 'Book name is required.' });
      return;
    }
    const ch = Number(chapter);
    const vStart = Number(verseStart);
    const vEnd = verseEnd !== undefined ? Number(verseEnd) : vStart;
    if (!Number.isFinite(ch) || ch < 1 || !Number.isFinite(vStart) || vStart < 1) {
      res.status(400).json({ error: 'Valid chapter and starting verse are required.' });
      return;
    }

    const reqTrans = canonicalizeTranslation(translation) || getPrimaryTranslation();
    const passage = await bibleStore.lookupPassageRangeVerified(
      book,
      ch,
      vStart,
      Number.isFinite(vEnd) ? vEnd : vStart,
      reqTrans
    );
    if (!passage) {
      res.status(404).json({ error: `Could not find ${book} ${ch}:${vStart} in ${reqTrans}.` });
      return;
    }

    const dualTrans = getDualTranslation();
    let secondaryBody: string | undefined;
    if (dualTrans && dualTrans.toLowerCase() !== passage.translation.toLowerCase()) {
      const sec = await bibleStore.lookupPassageRangeVerified(
        passage.book,
        passage.chapter,
        passage.verseStart,
        passage.verseEnd,
        dualTrans
      );
      if (sec) secondaryBody = sec.combinedText;
    }

    const subtitle =
      dualTrans && secondaryBody
        ? `${passage.referenceLabel} · ${passage.translation} + ${dualTrans}`
        : `${passage.referenceLabel} · ${passage.translation}`;

    const slide: ProjectionSlide = {
      id: `slide-man-${passage.book}-${passage.chapter}-${passage.verseStart}-${passage.verseEnd}-${Date.now()}`,
      type: 'scripture',
      title: passage.referenceLabel,
      body: passage.combinedText,
      secondaryBody,
      subtitle,
      themeId: 'theme-scripture',
      verifiedSource: `Manual Bible Selection (${passage.translation})`,
      confidence: 1.0,
      similarityScore: 1.0,
      scriptureMatchKind: 'manual',
      timestamp: new Date().toISOString(),
    };

    const s = engine.getState();
    const mode = target || 'lookup';

    if (pinManual && (mode === 'live' || mode === 'preview')) {
      engine.recordManualScripture({
        book: passage.book,
        chapter: passage.chapter,
        verseStart: passage.verseStart,
        verseEnd: passage.verseEnd,
        translation: passage.translation,
      });
    }

    if (mode === 'live') {
      engine.markManualScriptureStep();
      engine.applySlideToPreviewOrLive(slide, true);
      liveTickVersion++;
      notifyStageStateChanged();
    } else if (mode === 'preview') {
      s.previewSlide = slide;
      engine.persist();
      notifyStageStateChanged();
    } else {
      engine.persist();
    }

    res.json({
      passage,
      slide,
      serviceState: engine.getState(),
    });
  });

  // Instantly return to the operator's persistent manual reference (or a recent manual passage)
  router.post('/bible/return-manual', async (req, res) => {
    const s = engine.getState();
    const {
      target = 'live',
      translation,
      book,
      chapter,
      verseStart,
      verseEnd,
    } = (req.body || {}) as {
      target?: 'live' | 'preview';
      translation?: string;
      book?: string;
      chapter?: number;
      verseStart?: number;
      verseEnd?: number;
    };

    const ref =
      book && Number.isFinite(Number(chapter)) && Number.isFinite(Number(verseStart))
        ? {
            book,
            chapter: Number(chapter),
            verseStart: Number(verseStart),
            verseEnd: Number.isFinite(Number(verseEnd)) ? Number(verseEnd) : Number(verseStart),
            translation: canonicalizeTranslation(translation) || getPrimaryTranslation(),
          }
        : s.manualScriptureRef
        ? {
            ...s.manualScriptureRef,
            translation: canonicalizeTranslation(translation) || s.manualScriptureRef.translation,
          }
        : null;

    if (!ref) {
      res.status(404).json({ error: 'No saved manual Bible reference yet. Select a passage first.' });
      return;
    }

    const passage = await bibleStore.lookupPassageRangeVerified(
      ref.book,
      ref.chapter,
      ref.verseStart,
      ref.verseEnd,
      ref.translation
    );
    if (!passage) {
      res.status(404).json({ error: `Could not load ${ref.book} ${ref.chapter}:${ref.verseStart}.` });
      return;
    }

    const dualTrans = getDualTranslation();
    let secondaryBody: string | undefined;
    if (dualTrans && dualTrans.toLowerCase() !== passage.translation.toLowerCase()) {
      const sec = await bibleStore.lookupPassageRangeVerified(
        passage.book,
        passage.chapter,
        passage.verseStart,
        passage.verseEnd,
        dualTrans
      );
      if (sec) secondaryBody = sec.combinedText;
    }

    const slide: ProjectionSlide = {
      id: `slide-ret-${passage.book}-${passage.chapter}-${passage.verseStart}-${passage.verseEnd}-${Date.now()}`,
      type: 'scripture',
      title: passage.referenceLabel,
      body: passage.combinedText,
      secondaryBody,
      subtitle: dualTrans && secondaryBody
        ? `${passage.referenceLabel} · ${passage.translation} + ${dualTrans}`
        : `${passage.referenceLabel} · ${passage.translation}`,
      themeId: 'theme-scripture',
      verifiedSource: `Manual Bible Return (${passage.translation})`,
      confidence: 1.0,
      similarityScore: 1.0,
      scriptureMatchKind: 'manual',
      timestamp: new Date().toISOString(),
    };

    engine.recordManualScripture({
      book: passage.book,
      chapter: passage.chapter,
      verseStart: passage.verseStart,
      verseEnd: passage.verseEnd,
      translation: passage.translation,
    });

    if (target === 'preview') {
      s.previewSlide = slide;
      engine.persist();
    } else {
      engine.markManualScriptureStep();
      engine.applySlideToPreviewOrLive(slide, true);
      liveTickVersion++;
    }
    notifyStageStateChanged();
    res.json({ passage, slide, serviceState: engine.getState() });
  });

  router.post('/bible/download-pack', async (req, res) => {
    const { translationCode } = req.body as { translationCode?: string };
    try {
      const result = await bibleStore.downloadOfflinePack(translationCode || 'KJV');
      const store = engine.getStore();
      store.customVerses = bibleStore.getCustomVerses();
      engine.persist();
      res.json({
        ...result,
        bibleCatalog: bibleStore.getTranslationCatalog(),
        bibleTranslations: bibleStore.getTranslations(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to cache offline Bible pack' });
    }
  });

  const ALLOWED_BIBLE_IMPORT_FORMATS = new Set([
    'auto',
    'json',
    'xml',
    'csv',
    'tsv',
    'usfm',
    'osis',
    'zefania',
    'usx',
    'txt',
  ]);
  type BibleImportFormat =
    | 'auto'
    | 'json'
    | 'xml'
    | 'csv'
    | 'tsv'
    | 'usfm'
    | 'osis'
    | 'zefania'
    | 'usx'
    | 'txt';

  function runBibleImport(
    res: express.Response,
    params: {
      format?: string;
      translationName?: string;
      content?: string;
      fileName?: string;
      replace?: boolean;
    }
  ) {
    const rawFormat = (params.format || 'auto').trim().toLowerCase();
    const format: BibleImportFormat = ALLOWED_BIBLE_IMPORT_FORMATS.has(rawFormat)
      ? (rawFormat as BibleImportFormat)
      : 'auto';
    const translationName = (params.translationName || '').trim();
    const content = typeof params.content === 'string' ? params.content : '';
    const fileName = params.fileName ? params.fileName.slice(0, 200) : undefined;
    const replace = Boolean(params.replace);

    if (!translationName || !content) {
      res.status(400).json({ error: 'Translation code and Bible file content are required.' });
      return;
    }
    try {
      const detectedFormat =
        format === 'auto' ? bibleStore.detectImportFormat(content, fileName) : format;
      const count = bibleStore.importFromContent(format, translationName, content, fileName, {
        replace,
      });
      const canonicalCode =
        bibleStore
          .getTranslations()
          .find((t) => t.toLowerCase() === translationName.toLowerCase()) ||
        translationName;
      const store = engine.getStore();
      store.customVerses = bibleStore.getCustomVerses();
      cueManagerStore.rebindAgainstInstalledTranslations(bibleStore.getTranslations());
      liveTickVersion++;
      engine.persist();
      notifyStageStateChanged();
      res.json({
        importedCount: count,
        detectedFormat,
        replaced: replace,
        translationName: canonicalCode,
        translations: bibleStore.getTranslations(),
        bibleCatalog: bibleStore.getTranslationCatalog(),
        books: bibleStore.getBooks(),
        serviceState: engine.getState(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to parse Bible file' });
    }
  }

  router.post('/bible/import', (req, res) => {
    const { format = 'auto', translationName, content, fileName, replace } = req.body as {
      format?: string;
      translationName?: string;
      content?: string;
      fileName?: string;
      replace?: boolean;
    };
    runBibleImport(res, { format, translationName, content, fileName, replace: Boolean(replace) });
  });

  router.post(
    '/bible/import-raw',
    express.text({ type: () => true, limit: '60mb' }),
    (req, res) => {
      const format = typeof req.query.format === 'string' ? req.query.format : 'auto';
      const translationName =
        typeof req.query.translationName === 'string' ? req.query.translationName : '';
      const fileName = typeof req.query.fileName === 'string' ? req.query.fileName : undefined;
      const replace = req.query.replace === 'true' || req.query.replace === '1';
      const content = typeof req.body === 'string' ? req.body : '';
      runBibleImport(res, { format, translationName, content, fileName, replace });
    }
  );

  router.patch('/bible/uploaded/:code', (req, res) => {
    const oldCode = decodeURIComponent(req.params.code || '').trim();
    const { newCode, name, language } = (req.body || {}) as {
      newCode?: string;
      name?: string;
      language?: string;
    };
    if (!oldCode) {
      res.status(400).json({ error: 'Translation code is required.' });
      return;
    }
    try {
      const updated = bibleStore.updateUploadedTranslation(oldCode, { newCode, name, language });
      const store = engine.getStore();
      if (store.serviceState.primaryTranslation?.toLowerCase() === oldCode.toLowerCase()) {
        store.serviceState.primaryTranslation = updated.code;
      }
      if (store.serviceState.secondaryTranslation?.toLowerCase() === oldCode.toLowerCase()) {
        store.serviceState.secondaryTranslation = updated.code;
      }
      store.customVerses = bibleStore.getCustomVerses();
      cueManagerStore.rebindAgainstInstalledTranslations(bibleStore.getTranslations());
      liveTickVersion++;
      engine.persist();
      res.json({
        updated,
        translations: bibleStore.getTranslations(),
        bibleCatalog: bibleStore.getTranslationCatalog(),
        books: bibleStore.getBooks(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update uploaded Bible.' });
    }
  });

  router.delete('/bible/uploaded/:code', (req, res) => {
    const code = decodeURIComponent(req.params.code || '').trim();
    if (!code) {
      res.status(400).json({ error: 'Translation code is required.' });
      return;
    }
    try {
      const result = bibleStore.deleteUploadedTranslation(code);
      const store = engine.getStore();
      if (store.serviceState.primaryTranslation?.toLowerCase() === result.deletedCode.toLowerCase()) {
        store.serviceState.primaryTranslation = 'KJV';
      }
      if (store.serviceState.secondaryTranslation?.toLowerCase() === result.deletedCode.toLowerCase()) {
        store.serviceState.secondaryTranslation = 'WEB';
      }
      store.customVerses = bibleStore.getCustomVerses();
      cueManagerStore.rebindAgainstInstalledTranslations(bibleStore.getTranslations());
      liveTickVersion++;
      engine.persist();
      res.json({
        ...result,
        translations: bibleStore.getTranslations(),
        bibleCatalog: bibleStore.getTranslationCatalog(),
        books: bibleStore.getBooks(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete uploaded Bible.' });
    }
  });

  // Songs & Hymnals Search, CRUD + Alignment Testing
  router.get('/songs/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const edition = typeof req.query.edition === 'string' ? req.query.edition : 'all';
    const categoryRaw = typeof req.query.category === 'string' ? req.query.category : 'all';
    const category =
      categoryRaw === 'hymn' || categoryRaw === 'worship' ? categoryRaw : 'all';
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 80));

    const result = songStore.searchSongs(q, edition, category, limit);
    res.json({
      songs: result.songs,
      totalMatched: result.totalMatched,
      totalSongCount: songStore.getTotalCount(),
    });
  });

  router.get('/songs/:id', (req, res) => {
    const song = songStore.getSongById(req.params.id);
    if (!song) {
      res.status(404).json({ error: 'Song not found' });
      return;
    }
    res.json({ song });
  });

  router.post('/songs', (req, res) => {
    const song = req.body as SongRecord;
    if (!song.title || !song.sections?.length) {
      res.status(400).json({ error: 'Song title and at least one section are required' });
      return;
    }
    const created = songStore.addOrUpdateSong({
      ...song,
      id: song.id || `song-${Date.now()}`,
      openingLine: song.openingLine || song.sections[0]?.lines[0] || '',
      defaultArrangement: song.defaultArrangement?.length
        ? song.defaultArrangement
        : song.sections.map((s) => s.id),
    });
    const store = engine.getStore();
    if (!store.customSongs.some((c) => c.id === created.id)) {
      store.customSongs.push(created);
    }
    engine.persist();
    res.json({
      song: created,
      songs: songStore.getFeaturedSongs(150),
      totalSongCount: songStore.getTotalCount(),
      hymnalEditions: songStore.getEditions(),
    });
  });

  // Uploaded Hymnals management (JSON, XML, TXT)
  function runHymnalImport(
    res: express.Response,
    params: { format?: string; hymnalName?: string; content?: string; fileName?: string }
  ) {
    const rawFormat = (params.format || 'auto').trim().toLowerCase();
    const format: 'auto' | 'json' | 'xml' | 'txt' =
      rawFormat === 'json' || rawFormat === 'xml' || rawFormat === 'txt' ? rawFormat : 'auto';
    const hymnalName = (params.hymnalName || '').trim();
    const content = typeof params.content === 'string' ? params.content : '';
    const fileName = params.fileName ? params.fileName.slice(0, 180) : undefined;

    if (!hymnalName || !content.trim()) {
      res.status(400).json({ error: 'Hymnal book name and file content are required.' });
      return;
    }
    try {
      const result = songStore.importHymnalFromContent(format, hymnalName, content, fileName);
      liveTickVersion++;
      res.json({
        info: result.info,
        importedCount: result.importedCount,
        songs: songStore.getFeaturedSongs(150),
        totalSongCount: songStore.getTotalCount(),
        hymnalEditions: songStore.getEditions(),
        uploadedHymnals: songStore.getUploadedHymnals(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to parse hymnal file.',
      });
    }
  }

  router.get('/songs/uploaded-hymnals', (_req, res) => {
    res.json({
      uploadedHymnals: songStore.getUploadedHymnals(),
      hymnalEditions: songStore.getEditions(),
      totalSongCount: songStore.getTotalCount(),
    });
  });

  router.post('/songs/upload-hymnal', (req, res) => {
    const { format = 'auto', hymnalName, content, fileName } = (req.body || {}) as {
      format?: string;
      hymnalName?: string;
      content?: string;
      fileName?: string;
    };
    runHymnalImport(res, { format, hymnalName, content, fileName });
  });

  router.post(
    '/songs/upload-hymnal-raw',
    express.text({ type: () => true, limit: '25mb' }),
    (req, res) => {
      const format = typeof req.query.format === 'string' ? req.query.format : 'auto';
      const hymnalName = typeof req.query.hymnalName === 'string' ? req.query.hymnalName : '';
      const fileName = typeof req.query.fileName === 'string' ? req.query.fileName : undefined;
      const content = typeof req.body === 'string' ? req.body : '';
      runHymnalImport(res, { format, hymnalName, content, fileName });
    }
  );

  router.delete('/songs/uploaded-hymnal/:id', (req, res) => {
    const packId = decodeURIComponent(req.params.id || '').trim();
    if (!packId) {
      res.status(400).json({ error: 'Hymnal pack ID is required.' });
      return;
    }
    try {
      const result = songStore.deleteUploadedHymnal(packId);
      liveTickVersion++;
      res.json({
        ...result,
        songs: songStore.getFeaturedSongs(150),
        totalSongCount: songStore.getTotalCount(),
        hymnalEditions: songStore.getEditions(),
        uploadedHymnals: songStore.getUploadedHymnals(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to delete uploaded hymnal.',
      });
    }
  });

  router.post('/songs/align', (req, res) => {
    const { sungPhrase, songId } = req.body as { sungPhrase: string; songId?: string };
    const match = songStore.alignLiveLyrics(sungPhrase || '', songId || null, null);
    res.json({ match });
  });

  // Announcements management
  router.post('/announcements', (req, res) => {
    const store = engine.getStore();
    const item = req.body as Partial<AnnouncementItem>;
    const created: AnnouncementItem = {
      id: `ann-${Date.now()}`,
      title: item.title || 'Church Announcement',
      dateText: item.dateText || 'Upcoming',
      timeText: item.timeText || 'TBA',
      venue: item.venue || 'Main Sanctuary',
      organizer: item.organizer || 'Church Office',
      targetGroup: item.targetGroup || 'Congregation',
      registrationDeadline: item.registrationDeadline,
      summary: item.summary || '',
      rawTranscript: item.rawTranscript || item.summary || '',
      status: 'approved',
      createdAt: new Date().toISOString(),
    };
    store.announcements.unshift(created);
    engine.persist();
    res.json({ announcement: created, announcements: store.announcements });
  });

  router.patch('/announcements/:id', (req, res) => {
    const store = engine.getStore();
    const { id } = req.params;
    const body = (req.body || {}) as Partial<AnnouncementItem>;
    const target = store.announcements.find((a) => a.id === id);
    if (!target) {
      res.status(404).json({ error: 'Announcement not found' });
      return;
    }
    if (typeof body.title === 'string' && body.title.trim()) target.title = body.title.trim();
    if (typeof body.broadcastTitle === 'string') target.broadcastTitle = body.broadcastTitle.trim();
    if (typeof body.dateText === 'string') target.dateText = body.dateText.trim();
    if (typeof body.timeText === 'string') target.timeText = body.timeText.trim();
    if (typeof body.venue === 'string') target.venue = body.venue.trim();
    if (typeof body.targetGroup === 'string') target.targetGroup = body.targetGroup.trim();
    if (typeof body.summary === 'string') {
      target.summary = body.summary.trim();
      target.draftCopy = body.summary.trim();
    }
    if (body.scheduledFor !== undefined) target.scheduledFor = body.scheduledFor;
    if (body.status) target.status = body.status;

    if (body.status === 'approved') {
      agentEventBus.emit('announcement.approved', { id: target.id, title: target.broadcastTitle || target.title });
    }
    if (body.status === 'projected') {
      if (computeSermonModeActive(store.serviceState)) {
        res.status(409).json({
          error: 'Announcements cannot be displayed while Sermon Mode is active.',
          announcements: store.announcements,
          serviceState: store.serviceState,
        });
        return;
      }
      engine.applySlideToPreviewOrLive(
        buildAnnouncementCardSlide(target, store.serviceState.churchName, 'Verified Church Announcement'),
        true
      );
      store.serviceState.lastAnnouncementBroadcastAt = new Date().toISOString();
      agentEventBus.emit('announcement.broadcast.triggered', {
        id: target.id,
        title: target.broadcastTitle || target.title,
      });
    }
    engine.persist();
    if (body.status === 'projected') notifyStageStateChanged();
    res.json({ announcement: target, announcements: store.announcements, serviceState: store.serviceState });
  });

  // Sermon quote approval / projection (Faithful Quotation Policy)
  router.patch('/sermon/quotes/:id', (req, res) => {
    const store = engine.getStore();
    const { id } = req.params;
    const { status } = req.body as { status: 'approved' | 'projected' | 'dismissed' };
    const q = store.sermon.quotes.find((item) => item.id === id);
    if (!q) {
      res.status(404).json({ error: 'Quote not found' });
      return;
    }
    q.status = status;
    if (status === 'projected') {
      const churchName = q.churchName || store.serviceState.churchName;
      q.broadcastedAt = new Date().toISOString();
      engine.applySlideToPreviewOrLive(
        {
          id: `slide-q-${q.id}`,
          type: q.contentType === 'verbatim' ? 'quotation' : 'key_point',
          title:
            q.contentType === 'verbatim'
              ? q.speaker
              : q.contentType === 'punchline'
              ? 'Punchline'
              : 'Key Point',
          body: q.text,
          subtitle: formatAttributionSubtitle(q.speaker, churchName),
          metadataLine: formatAttributionMeta(churchName, q.sermonTitle),
          themeId: 'theme-sermon',
          isVerbatimQuote: q.contentType === 'verbatim',
          verifiedSource: q.contentType === 'verbatim' ? 'Operator Verified Verbatim Quote' : 'Operator Approved Key Point',
          confidence: q.confidence,
          timestamp: new Date().toISOString(),
        },
        true
      );
    }
    engine.persist();
    if (status === 'projected') notifyStageStateChanged();
    res.json({ quote: q, sermon: store.sermon, serviceState: store.serviceState });
  });

  // Acoustic singing signal from live audio capture (switches straight into Song mode)
  router.post('/analyze/audio-signal', (req, res) => {
    const store = engine.getStore();
    const s = store.serviceState;
    const { kind, intensity } = (req.body || {}) as {
      kind?: 'singing_detected' | 'singing_stopped';
      confidence?: number;
      intensity?: number;
    };
    if (kind === 'singing_detected') {
      // Never override an operator-pinned non-music mode (Announce, Prayer, Sermon) or Announcements mode with melodic singing
      if (isOperatorPinnedMode(s) && s.activeListeningMode !== 'song' && s.activeListeningMode !== 'hymn') {
        res.json({ ok: true, ignoredByManualMode: true, serviceState: engine.getState() });
        return;
      }
      if (isHymnOrSongAutoBlocked(s)) {
        res.json({ ok: true, ignoredByMode: true, serviceState: engine.getState() });
        return;
      }
      lastSingingDetectedAtMs = Date.now();
      nonSingingProseStreak = 0;
      s.singingDetected = true;
      const lvl = typeof intensity === 'number' && Number.isFinite(intensity) ? Math.min(100, Math.max(0, Math.round(intensity))) : 60;
      s.worshipIntensity = Math.max(s.worshipIntensity, lvl);
      if (s.autoModeSwitchingEnabled !== false && !isOperatorPinnedMode(s) && s.activeListeningMode !== 'hymn') {
        const stage: ServiceStage = lvl > 68 ? 'High-energy praise' : 'Slow worship';
        setListeningMode('song', 'Melodic singing detected', stage);
      }
      engine.persist();
      res.json({ ok: true, serviceState: engine.getState() });
      return;
    }
    if (kind === 'singing_stopped') {
      s.singingDetected = false;
      nonSingingProseStreak = 0;
      if (s.activeListeningMode === 'song' && s.autoModeReason === 'Melodic singing detected') {
        setListeningMode('auto', 'Singing ended — resumed auto detection');
      }
      engine.persist();
      res.json({ ok: true, serviceState: engine.getState() });
      return;
    }
    res.status(400).json({ error: 'Expected kind "singing_detected" or "singing_stopped".' });
  });

  // Distill & broadcast ONE polished key point / punchline from the last 10 minutes
  router.post('/sermon/broadcast-key-point', async (req, res) => {
    const forceManual = (req.body as { forceManual?: boolean } | undefined)?.forceManual !== false;
    const result = await executeKeyPointBroadcast({ forceManual });
    if (!result.ok) {
      res.status(result.status === 204 ? 200 : result.status).json(result);
      return;
    }
    res.json(result);
  });

  // Generate & project/preview the dedicated standalone Sermon Overview Slide
  // (Sermon Title / Topic, Major Bible Reference citations ONLY, Preacher Name)
  router.post('/sermon/overview-slide', (req, res) => {
    const store = engine.getStore();
    const body = (req.body || {}) as {
      title?: string;
      references?: string[] | string;
      speaker?: string;
      target?: 'live' | 'preview';
    };
    if (typeof body.title === 'string' && body.title.trim()) {
      store.sermon.title = body.title.trim();
    }
    if (typeof body.speaker === 'string' && body.speaker.trim()) {
      store.sermon.speaker = body.speaker.trim();
    }
    const parsedRefs = Array.isArray(body.references)
      ? body.references
      : typeof body.references === 'string'
      ? body.references
          .split(/[,;\n]+/)
          .map((r) => r.trim())
          .filter(Boolean)
      : undefined;

    const slide = buildSermonOverviewSlide(store, {
      title: body.title,
      references: parsedRefs,
      speaker: body.speaker,
    });
    const target = body.target === 'preview' ? 'preview' : 'live';
    if (target === 'live') {
      engine.applySlideToPreviewOrLive(slide, true, { isManual: true, keepInSuggestions: true });
      notifyStageStateChanged();
    } else {
      store.serviceState.previewSlide = slide;
      engine.enqueueSuggestion(slide);
    }
    liveTickVersion++;
    engine.persist();
    res.json({
      ok: true,
      slide,
      serviceState: engine.getState(),
      sermon: store.sermon,
    });
  });

  // Broadcast the next approved or detected announcement to Live
  router.post('/announcements/broadcast-next', (_req, res) => {
    const result = broadcastNextAnnouncement(true);
    if (!result.ok) {
      res.status(result.status).json(result);
      return;
    }
    res.json(result);
  });

  // Broadcast the running Announcement Summary List (Periodic Announcement Recap) to Live
  router.post('/announcements/broadcast-recap', (_req, res) => {
    const result = broadcastAnnouncementRecap(true, true);
    if (!result.ok) {
      res.status(result.status).json(result);
      return;
    }
    res.json(result);
  });

  // Lightweight live-tick endpoint polled every ~6s while actively listening
  router.get('/director/live-tick', (_req, res) => {
    const store = engine.getStore();
    const s = store.serviceState;
    const now = Date.now();

    if (releaseAutoSongModeIfExpired(now, 25_000)) {
      engine.persist();
    }

    const inSermonMode = computeSermonModeActive(s);
    s.sermonModeActive = inSermonMode;

    // Non-blocking rolling key-point capture — STRICTLY Sermon Mode + X-minute interval ONLY
    if (inSermonMode && !s.singingDetected && isKeyPointModeAllowed(s) && isKeyPointIntervalElapsed(s, now)) {
      void maybeDistillRollingKeyPoint();
    }

    // Periodic key-point broadcast — STRICTLY Sermon Mode + X-minute cooldown ONLY
    if (
      inSermonMode &&
      s.autoKeyPointBroadcastEnabled &&
      isKeyPointModeAllowed(s) &&
      isKeyPointIntervalElapsed(s, now) &&
      !keyPointBroadcastInFlight &&
      now - lastLiveScriptureAtMs >= 12_000
    ) {
      const dueMs = s.nextKeyPointBroadcastAt ? Date.parse(s.nextKeyPointBroadcastAt) : NaN;
      if (!Number.isFinite(dueMs)) {
        const iv = Math.min(10, Math.max(1, Number(s.keyPointBroadcastIntervalMin) || 5));
        s.nextKeyPointBroadcastAt = new Date(now + iv * 60_000).toISOString();
      } else if (now >= dueMs) {
        void executeKeyPointBroadcast({ forceManual: false });
      }
    }

    // Auto-stage dedicated Sermon Overview Slide as a clean visual anchor once sermon details exist
    if (
      inSermonMode &&
      lastSermonOverviewAutoAtMs === 0 &&
      (store.sermon.title || store.sermon.speaker || (store.sermon.scriptureIndex?.length || 0) > 0)
    ) {
      const overviewSlide = buildSermonOverviewSlide(store);
      engine.enqueueSuggestion(overviewSlide);
      lastSermonOverviewAutoAtMs = now;
      if (
        s.autonomyMode === 'autonomous' &&
        !s.displayFrozen &&
        !engine.isManualLiveActive() &&
        (s.liveSlide.type === 'welcome' || s.liveSlide.type === 'blank')
      ) {
        engine.applySlideToPreviewOrLive(overviewSlide, true, { isManual: false, keepInSuggestions: true });
        notifyStageStateChanged();
      }
    }

    // Global Periodic Announcement Callouts & Summary Recap (mode-independent, respects active hymns/scripture/manual lock)
    if (
      s.autoBroadcastAnnouncements !== false &&
      !s.displayFrozen &&
      !s.singingDetected &&
      !s.activeHymnLocked &&
      !engine.isManualLiveActive() &&
      s.liveSlide.type !== 'hymn' &&
      s.liveSlide.type !== 'lyric' &&
      now - lastLiveScriptureAtMs >= 15_000
    ) {
      const activeAnnouncements = (store.announcements || []).filter((a) => a.status !== 'archived');
      if (activeAnnouncements.length > 0) {
        const hasPendingAnn = activeAnnouncements.some(
          (a) => a.status === 'approved' || a.status === 'detected'
        );
        const lastBroadcastMs = s.lastAnnouncementBroadcastAt
          ? Date.parse(s.lastAnnouncementBroadcastAt)
          : 0;
        const lastRecapMs = s.lastAnnouncementRecapAt ? Date.parse(s.lastAnnouncementRecapAt) : 0;
        const ivMs =
          Math.min(30, Math.max(2, Number(s.announcementBroadcastIntervalMin) || 6)) * 60_000;
        const recapIntervalMs = Math.max(120_000, ivMs);

        if (hasPendingAnn && (!lastBroadcastMs || now - lastBroadcastMs >= Math.min(ivMs, 180_000))) {
          broadcastNextAnnouncement(false);
        } else if (!inSermonMode && (!lastRecapMs || now - lastRecapMs >= recapIntervalMs)) {
          if (s.autonomyMode === 'autonomous') {
            broadcastAnnouncementRecap(true, false);
          } else {
            broadcastAnnouncementRecap(false, false);
          }
        }
      }
    }

    // Occasional Gentle Church Welcome Slide during natural lulls in the service
    // Never abruptly overrides active scriptures, announcements, hymns/lyrics, prepared slides, or manually locked/pushed live slides
    const activeProtectedLiveTypes = new Set([
      'scripture',
      'announcement',
      'hymn',
      'lyric',
      'prepared',
      'welcome',
      'sermon_overview',
    ]);
    if (
      now >= nextWelcomeLullAtMs &&
      s.autonomyMode === 'autonomous' &&
      !s.blackout &&
      !s.displayFrozen &&
      !s.clearTextOnly &&
      !s.scriptureLocked &&
      !s.activeHymnLocked &&
      !s.singingDetected &&
      !engine.isManualLiveActive() &&
      !activeProtectedLiveTypes.has(s.liveSlide.type) &&
      now - lastTranscriptActivityAtMs >= 25_000 &&
      now - engine.getLastSlideChangeMs() >= 60_000
    ) {
      const welcomeSlide = buildChurchWelcomeSlide(s, store.preparedSlides);
      engine.applySlideToPreviewOrLive(welcomeSlide, true, { isManual: false });
      nextWelcomeLullAtMs = now + (240_000 + Math.floor(Math.random() * 240_000));
      liveTickVersion++;
      notifyStageStateChanged();
      engine.persist();
    } else if (now >= nextWelcomeLullAtMs) {
      // Gently postpone the next welcome lull check by 2–4 minutes if something active is on screen
      nextWelcomeLullAtMs = now + (120_000 + Math.floor(Math.random() * 120_000));
    }

    res.json({
      serviceState: engine.getState(),
      liveCaption: getActiveLiveCaption(),
      sermon: store.sermon,
      announcements: store.announcements,
      visualThemes: getAllVisualThemes(store),
      bibleTranslations: bibleStore.getTranslations(),
      bibleCatalog: bibleStore.getTranslationCatalog(),
      version: liveTickVersion,
      autoThemeInFlight,
      keyPointBroadcastInFlight,
    });
  });

  // Service Schedule management
  router.post('/schedule', (req, res) => {
    const store = engine.getStore();
    const item = req.body as Partial<ScheduleItem>;
    const newItem: ScheduleItem = {
      id: `sched-${Date.now()}`,
      order: store.schedule.length + 1,
      title: item.title || 'New Service Item',
      stage: item.stage || 'Welcome',
      durationMinutes: item.durationMinutes || 10,
      assignee: item.assignee || 'Media Team',
      linkedSongId: item.linkedSongId,
      linkedScripture: item.linkedScripture,
      status: 'upcoming',
    };
    store.schedule.push(newItem);
    engine.persist();
    res.json({ schedule: store.schedule });
  });

  router.post('/schedule/:id/activate', (req, res) => {
    const store = engine.getStore();
    const { id } = req.params;
    const target = store.schedule.find((s) => s.id === id);
    if (!target) {
      res.status(404).json({ error: 'Schedule item not found' });
      return;
    }
    for (const item of store.schedule) {
      if (item.id === id) item.status = 'active';
      else if (item.order < target.order) item.status = 'completed';
      else item.status = 'upcoming';
    }
    engine.proposeStageTransition(target.stage, 0.99, store.serviceState.activeChannel, null);

    if (target.linkedSongId) {
      const song = songStore.getSongById(target.linkedSongId);
      if (song) {
        const slide = buildSongSectionSlide(song, song.sections[0]);
        store.serviceState.previewSlide = slide;
      }
    } else if (target.linkedScripture) {
      const ref = bibleStore.parseSpokenReference(target.linkedScripture);
      if (ref) {
        const slide = buildScriptureSlide(
          ref.book,
          ref.chapter,
          ref.verse,
          ref.translation || getPrimaryTranslation(),
          getDualTranslation()
        );
        if (slide) store.serviceState.previewSlide = slide;
      }
    }

    engine.persist();
    res.json({ schedule: store.schedule, serviceState: store.serviceState });
  });

  // Pronunciation dictionary
  router.post('/dictionary', (req, res) => {
    const store = engine.getStore();
    const { term, pronunciationHint, category } = req.body as {
      term: string;
      pronunciationHint: string;
      category: 'biblical' | 'pastor' | 'church' | 'song_phrase' | 'local_language';
    };
    if (!term) {
      res.status(400).json({ error: 'Term is required' });
      return;
    }
    store.dictionary.unshift({
      id: `dict-${Date.now()}`,
      term,
      pronunciationHint: pronunciationHint || term,
      category: category || 'church',
    });
    engine.persist();
    res.json({ dictionary: store.dictionary });
  });

  // Customizable Voice Cue Words & Automatic Functions
  router.get('/cue-rules', (_req, res) => {
    const store = engine.getStore();
    res.json({ voiceCueRules: store.voiceCueRules || cloneDefaultVoiceCueRules() });
  });

  router.post('/cue-rules', (req, res) => {
    const store = engine.getStore();
    const { label, phrases, action, category, description, enabled, standaloneOnly } = req.body as {
      label?: string;
      phrases?: string[] | string;
      action?: VoiceCueAction;
      category?: VoiceCueCategory;
      description?: string;
      enabled?: boolean;
      standaloneOnly?: boolean;
    };
    const parsedPhrases = (Array.isArray(phrases) ? phrases : String(phrases || '').split(','))
      .map((p) => String(p).trim().toLowerCase())
      .filter((p) => p.length > 0 && p.length <= 80);
    if (!label?.trim() || parsedPhrases.length === 0 || !action || !VALID_VOICE_CUE_ACTIONS.has(action)) {
      res.status(400).json({ error: 'Label, at least one cue phrase, and a valid action are required.' });
      return;
    }
    const validCategories: VoiceCueCategory[] = ['scripture', 'sermon', 'worship', 'projection'];
    const rule: VoiceCueRule = {
      id: `cue-custom-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      label: label.trim().slice(0, 80),
      phrases: Array.from(new Set(parsedPhrases)).slice(0, 25),
      action,
      category: validCategories.includes(category as VoiceCueCategory)
        ? (category as VoiceCueCategory)
        : 'scripture',
      description: (description || '').trim().slice(0, 240) || `Runs ${action.replace(/_/g, ' ')}.`,
      enabled: enabled !== false,
      standaloneOnly: Boolean(standaloneOnly),
      builtIn: false,
    };
    store.voiceCueRules = [rule, ...(store.voiceCueRules || [])];
    engine.persist();
    res.json({ voiceCueRules: store.voiceCueRules, created: rule });
  });

  router.post('/cue-rules/reset', (_req, res) => {
    const store = engine.getStore();
    store.voiceCueRules = cloneDefaultVoiceCueRules();
    engine.persist();
    res.json({ voiceCueRules: store.voiceCueRules });
  });

  router.patch('/cue-rules/:id', (req, res) => {
    const store = engine.getStore();
    const { id } = req.params;
    const list = store.voiceCueRules || [];
    const idx = list.findIndex((r) => r.id === id);
    if (idx < 0) {
      res.status(404).json({ error: 'Voice cue rule not found.' });
      return;
    }
    const prev = list[idx];
    const body = req.body as Partial<{
      label: string;
      phrases: string[] | string;
      action: VoiceCueAction;
      category: VoiceCueCategory;
      description: string;
      enabled: boolean;
      standaloneOnly: boolean;
    }>;
    let nextPhrases = prev.phrases;
    if (body.phrases !== undefined) {
      const parsed = (Array.isArray(body.phrases) ? body.phrases : String(body.phrases).split(','))
        .map((p) => String(p).trim().toLowerCase())
        .filter((p) => p.length > 0 && p.length <= 80);
      if (parsed.length > 0) nextPhrases = Array.from(new Set(parsed)).slice(0, 25);
    }
    const validCategories: VoiceCueCategory[] = ['scripture', 'sermon', 'worship', 'projection'];
    list[idx] = {
      ...prev,
      label: typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 80) : prev.label,
      phrases: nextPhrases,
      action: body.action && VALID_VOICE_CUE_ACTIONS.has(body.action) ? body.action : prev.action,
      category:
        body.category && validCategories.includes(body.category) ? body.category : prev.category,
      description:
        typeof body.description === 'string' ? body.description.trim().slice(0, 240) : prev.description,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : prev.enabled,
      standaloneOnly:
        typeof body.standaloneOnly === 'boolean' ? body.standaloneOnly : prev.standaloneOnly,
    };
    store.voiceCueRules = list;
    engine.persist();
    res.json({ voiceCueRules: store.voiceCueRules, updated: list[idx] });
  });

  router.delete('/cue-rules/:id', (req, res) => {
    const store = engine.getStore();
    store.voiceCueRules = (store.voiceCueRules || []).filter((r) => r.id !== req.params.id);
    engine.persist();
    res.json({ voiceCueRules: store.voiceCueRules });
  });

  // =========================================================================
  // Cue Manager: Custom Bible, Translation & Church Cue File Upload + AI Memory
  // =========================================================================
  router.get('/cue-manager', (_req, res) => {
    const installed = bibleStore.getTranslations();
    res.json({
      customCueLibrary: cueManagerStore.getState(),
      systemInstructionPreview: cueManagerStore.buildDetectionSystemInstructionBlock(installed),
      installedTranslations: installed,
    });
  });

  router.post('/cue-manager/upload', async (req, res) => {
    const { content, fileName, mode } = (req.body || {}) as {
      content?: string;
      fileName?: string;
      mode?: 'merge' | 'replace';
    };
    if (!content || !content.trim()) {
      res.status(400).json({ error: 'Uploaded cue file content cannot be empty.' });
      return;
    }
    try {
      const installed = bibleStore.getTranslations();
      const result = await cueManagerStore.uploadCueFile({
        content,
        fileName,
        mode: mode === 'replace' ? 'replace' : 'merge',
        installedTranslations: installed,
      });
      res.json({
        pack: result.pack,
        importedCount: result.importedCount,
        aiMappedCount: result.aiMappedCount,
        customCueLibrary: result.state,
        systemInstructionPreview: cueManagerStore.buildDetectionSystemInstructionBlock(installed),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to parse uploaded cue file.',
      });
    }
  });

  router.post('/cue-manager/entries', async (req, res) => {
    const { cue, phonetics, rawAction, category } = (req.body || {}) as {
      cue?: string;
      phonetics?: string | string[];
      rawAction?: string;
      category?: string;
    };
    try {
      const installed = bibleStore.getTranslations();
      const result = await cueManagerStore.addManualEntry({
        cue: cue || '',
        phonetics: phonetics || '',
        rawAction: rawAction || '',
        category,
        installedTranslations: installed,
      });
      res.json({
        entry: result.entry,
        customCueLibrary: result.state,
        systemInstructionPreview: cueManagerStore.buildDetectionSystemInstructionBlock(installed),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to add custom cue entry.',
      });
    }
  });

  router.patch('/cue-manager/entries/:id', async (req, res) => {
    const { cue, phonetics, rawAction, category, enabled } = (req.body || {}) as {
      cue?: string;
      phonetics?: string | string[];
      rawAction?: string;
      category?: string;
      enabled?: boolean;
    };
    try {
      const installed = bibleStore.getTranslations();
      const result = await cueManagerStore.updateEntry(
        req.params.id,
        { cue, phonetics, rawAction, category, enabled },
        installed
      );
      res.json({
        entry: result.entry,
        customCueLibrary: result.state,
        systemInstructionPreview: cueManagerStore.buildDetectionSystemInstructionBlock(installed),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update custom cue entry.',
      });
    }
  });

  router.delete('/cue-manager/entries/:id', (req, res) => {
    const installed = bibleStore.getTranslations();
    const state = cueManagerStore.deleteEntry(req.params.id);
    res.json({
      customCueLibrary: state,
      systemInstructionPreview: cueManagerStore.buildDetectionSystemInstructionBlock(installed),
    });
  });

  router.delete('/cue-manager/packs/:packId', (req, res) => {
    const installed = bibleStore.getTranslations();
    const state = cueManagerStore.deletePack(req.params.packId);
    res.json({
      customCueLibrary: state,
      systemInstructionPreview: cueManagerStore.buildDetectionSystemInstructionBlock(installed),
    });
  });

  router.post('/cue-manager/rebind', async (_req, res) => {
    try {
      const installed = bibleStore.getTranslations();
      const result = await cueManagerStore.rebindAllWithAi(installed);
      res.json({
        updatedCount: result.updatedCount,
        customCueLibrary: result.state,
        systemInstructionPreview: cueManagerStore.buildDetectionSystemInstructionBlock(installed),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to re-map custom cue actions.',
      });
    }
  });

  router.post('/cue-manager/clear', (_req, res) => {
    const installed = bibleStore.getTranslations();
    const state = cueManagerStore.clearAll();
    res.json({
      customCueLibrary: state,
      systemInstructionPreview: cueManagerStore.buildDetectionSystemInstructionBlock(installed),
    });
  });

  router.post('/cue-manager/test', async (req, res) => {
    const { phrase, execute } = (req.body || {}) as {
      phrase?: string;
      execute?: boolean;
    };
    if (!phrase || !phrase.trim()) {
      res.status(400).json({ error: 'Enter a spoken phrase or mishearing to test.' });
      return;
    }
    const rawPhrase = phrase.trim();
    const normRes = cueManagerStore.normalizeSpokenTextWithCustomCues(rawPhrase);
    const match = cueManagerStore.matchCustomCueInSpeech(rawPhrase, { includeRewrites: true });
    if (!match && !normRes.changed) {
      res.json({
        matched: null,
        normalizedText: null,
        executionResult: null,
        serviceState: engine.getState(),
      });
      return;
    }
    let executionResult: {
      handled: boolean;
      intent?: string;
      slide?: ProjectionSlide | null;
      isScripture?: boolean;
    } | null = null;
    if (execute && match) {
      executionResult = await executeResolvedCustomCueAction(match.entry.resolvedAction, {
        cueLabel: match.entry.cue,
        matchedPhrase: match.matchedPhrase,
        spokenText: rawPhrase,
        activeChannel: engine.getState().activeChannel,
        forceLive: true,
        skipDebounce: true,
      });
      if (executionResult.handled) {
        liveTickVersion++;
        engine.persist();
      }
    }
    res.json({
      matched: match,
      normalizedText: normRes.changed ? normRes.text : null,
      executionResult,
      serviceState: engine.getState(),
    });
  });

  // Sermon & Transcript Exports (Markdown, TXT, SRT, RTF/DOCX-friendly, HTML Print-to-PDF)
  router.get('/export/sermon/:format', (req, res) => {
    const store = engine.getStore();
    const { format } = req.params;
    const { sermon, transcripts } = store;

    if (format === 'srt') {
      const srt = transcripts
        .map((t, idx) => {
          const startSec = idx * 5;
          const endSec = startSec + 4;
          const fmt = (s: number) => {
            const h = String(Math.floor(s / 3600)).padStart(2, '0');
            const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
            const sec = String(s % 60).padStart(2, '0');
            return `${h}:${m}:${sec},000`;
          };
          return `${idx + 1}\n${fmt(startSec)} --> ${fmt(endSec)}\n[${t.channel}] ${t.text}\n`;
        })
        .join('\n');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="sermon-transcript-${sermon.date}.srt"`);
      res.send(srt);
      return;
    }

    const md = [
      `# ${sermon.title}`,
      `**Speaker:** ${sermon.speaker}  `,
      `**Date:** ${sermon.date}  `,
      `**Church:** ${store.serviceState.churchName}`,
      '',
      `## Central Theme`,
      sermon.centralTheme,
      '',
      `## Live Summary`,
      sermon.liveSummary,
      '',
      `## Sermon Outline`,
      ...(sermon.outline.length
        ? sermon.outline.map(
            (o, i) => `### ${i + 1}. ${o.title}\n${o.subpoints.map((s) => `- ${s}`).join('\n')}`
          )
        : ['_No outline points captured yet._']),
      '',
      `## Key Takeaways`,
      ...(sermon.keyTakeaways.length ? sermon.keyTakeaways.map((k) => `- ${k}`) : ['_None yet._']),
      '',
      `## Action Points`,
      ...(sermon.actionPoints.length ? sermon.actionPoints.map((a) => `- ${a}`) : ['_None yet._']),
      '',
      `## Memorable Quotations`,
      ...(sermon.quotes.length
        ? sermon.quotes.map((q) => `- [${q.contentType.toUpperCase()}] "${q.text}" (${q.speaker})`)
        : ['_None yet._']),
      '',
      `## Scripture Index`,
      ...(sermon.scriptureIndex.length
        ? sermon.scriptureIndex.map((s) => `- **${s.reference}** (${s.translation}) — ${s.context}`)
        : ['_None yet._']),
    ].join('\n');

    if (format === 'txt') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="sermon-summary-${sermon.date}.txt"`);
      res.send(md.replace(/[#*_]/g, ''));
      return;
    }

    if (format === 'doc' || format === 'rtf') {
      const rtfBody = md.replace(/\n/g, '\\par\n');
      const rtf = `{\\rtf1\\ansi\\deff0 {\\fonttbl {\\f0 Georgia;}}\\f0\\fs24 ${rtfBody}}`;
      res.setHeader('Content-Type', 'application/rtf');
      res.setHeader('Content-Disposition', `attachment; filename="sermon-summary-${sermon.date}.rtf"`);
      res.send(rtf);
      return;
    }

    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="sermon-summary-${sermon.date}.md"`);
    res.send(md);
  });

  // Download Windows Desktop App + Offline Whisper Builder Bundle (.zip)
  router.get('/desktop/download-bundle', (_req, res) => {
    const tmpZip = path.join(os.tmpdir(), `gloryflow-builder-${Date.now()}.zip`);
    const rootDir = process.cwd();
    const pyScript = [
      'import os, sys, zipfile',
      'root, out_zip = sys.argv[1], sys.argv[2]',
      'include_dirs = ["src", "server", "shared", "desktop", "public", "data"]',
      'include_files = ["index.html", "package.json", "tsconfig.json", "vite.config.ts", "server.ts", "metadata.json", ".env.example"]',
      'with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:',
      '  for f in include_files:',
      '    p = os.path.join(root, f)',
      '    if os.path.isfile(p): zf.write(p, f)',
      '  for d in include_dirs:',
      '    dp = os.path.join(root, d)',
      '    if not os.path.isdir(dp): continue',
      '    for cur, _, files in os.walk(dp):',
      '      for fn in files:',
      '        if fn.startswith(".env") or fn == "gloryflow-store.json": continue',
      '        full = os.path.join(cur, fn)',
      '        ct = zipfile.ZIP_STORED if fn.endswith((".gz", ".jpg", ".png", ".webp")) else zipfile.ZIP_DEFLATED',
      '        zf.write(full, os.path.relpath(full, root), compress_type=ct)',
    ].join('\n');

    execFile('python3', ['-c', pyScript, rootDir, tmpZip], { timeout: 20_000 }, (err) => {
      if (err) {
        res.status(500).json({ error: `Failed to package bundle: ${err.message}` });
        return;
      }
      res.download(tmpZip, 'GLORYFLOW-AI-Windows-Builder.zip', () => {
        fs.unlink(tmpZip, () => {});
      });
    });
  });

  // ============================================================================
  // Saved Transcript Archive & Dedicated Summary / Key Points / Implicit Announcement AI
  // ============================================================================
  router.get('/transcript-archive/sessions', (_req, res) => {
    res.json(transcriptArchiveStore.getSummaryPayload());
  });

  router.get('/transcript-archive/sessions/:id', (req, res) => {
    const session = transcriptArchiveStore.getSession(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Saved transcript session not found.' });
      return;
    }
    res.json({ session });
  });

  router.post('/transcript-archive/sessions/new', (req, res) => {
    const { title, speaker } = (req.body || {}) as { title?: string; speaker?: string };
    const store = engine.getStore();
    const session = transcriptArchiveStore.startNewSession(
      title || store.sermon.title,
      speaker || store.sermon.speaker
    );
    res.json({
      session,
      archive: transcriptArchiveStore.getSummaryPayload(),
    });
  });

  /**
   * Start New Live Service Session:
   * Deletes old live transcripts, clears all queued suggestions and live captions,
   * discards prior sermon summary / key points / outline / quotes / prayer points / scripture index,
   * and starts a fresh Agent Event Bus + Transcript Archive session — while preserving all church
   * settings, API keys, selected models, Bibles, hymns, songs, themes, and custom voice cues.
   */
  router.post('/session/new', (req, res) => {
    const { title, speaker } = (req.body || {}) as { title?: string; speaker?: string };
    const store = engine.getStore();
    const today = new Date().toISOString().slice(0, 10);

    // 1. Delete old live transcripts
    store.transcripts = [];

    // 2. Clear queued suggestions, active scripture anchors, and transient broadcast state
    store.serviceState.queuedSuggestions = [];
    store.serviceState.lastDisplayedScripture = null;
    store.serviceState.activeScriptureAnchor = null;
    store.serviceState.manualScriptureRef = null;
    store.serviceState.recentManualScriptures = [];
    store.serviceState.lastKeyPointBroadcastAt = null;
    store.serviceState.nextKeyPointBroadcastAt = null;
    store.serviceState.lastAnnouncementBroadcastAt = null;

    // 3. Discard old sermon summary, key points, outline, quotes, punchlines, and prayer points
    store.sermon = {
      title: (title || '').trim() || 'New Service Session',
      speaker: (speaker || '').trim(),
      date: today,
      centralTheme: '',
      mainArgument: '',
      liveSummary: 'New session started. Ready to track scriptures, teaching points, and sermon takeaways.',
      outline: [],
      quotes: [],
      keyTakeaways: [],
      actionPoints: [],
      pastorPrayerPoints: [],
      aiSuggestedPrayers: [],
      scriptureIndex: [],
    };

    // 4. Clear auto-detected session announcements while preserving operator-approved church announcements
    store.announcements = store.announcements.filter((a) => a.status !== 'detected');

    // 5. Reset live captions, interim dedupe timers, transcript supervisor stats, and agent/archive sessions
    setLiveCaption(null);
    lastInterimSig = '';
    lastInterimAt = 0;
    lastSpokenHymnalContext = { edition: null, atMs: 0 };
    transcriptManager.resetSession();
    const agentSessionId = agentEventBus.startNewSession();
    const archiveSession = transcriptArchiveStore.startNewSession(
      store.sermon.title,
      store.sermon.speaker
    );

    liveTickVersion++;
    engine.persist();
    notifyStageStateChanged();

    res.json({
      ok: true,
      sessionId: agentSessionId,
      archiveSessionId: archiveSession.id,
      serviceState: store.serviceState,
      sermon: store.sermon,
      transcripts: store.transcripts,
      announcements: store.announcements,
      archive: transcriptArchiveStore.getSummaryPayload(),
    });
  });

  router.delete('/transcript-archive/sessions/:id', (req, res) => {
    const archive = transcriptArchiveStore.deleteSession(req.params.id);
    res.json({ archive });
  });

  router.get('/transcript-archive/sessions/:id/download', (req, res) => {
    const session = transcriptArchiveStore.getSession(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Saved transcript session not found.' });
      return;
    }
    const content = transcriptArchiveStore.buildDownloadText(session);
    const safeName = session.id.replace(/[^a-zA-Z0-9_-]/g, '');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.txt"`);
    res.send(content);
  });

  router.post('/transcript-archive/settings', (req, res) => {
    const { autoAnalyzeEnabled, preferredAiMode } = (req.body || {}) as {
      autoAnalyzeEnabled?: boolean;
      preferredAiMode?: TranscriptAnalystMode;
    };
    const settings = transcriptArchiveStore.updateSettings({
      autoAnalyzeEnabled,
      preferredAiMode,
    });
    res.json({
      settings,
      archive: transcriptArchiveStore.getSummaryPayload(),
    });
  });

  router.post('/transcript-archive/analyze', async (req, res) => {
    const { sessionId, mode } = (req.body || {}) as {
      sessionId?: string;
      mode?: TranscriptAnalystMode;
    };
    const store = engine.getStore();
    const targetSession = sessionId
      ? transcriptArchiveStore.getSession(sessionId)
      : transcriptArchiveStore.ensureActiveSession({
          title: store.sermon.title,
          speaker: store.sermon.speaker,
        });

    if (!targetSession) {
      res.status(404).json({ error: 'Saved transcript session not found.' });
      return;
    }

    const effectiveMode: TranscriptAnalystMode =
      mode === 'online' || mode === 'offline' || mode === 'auto'
        ? mode
        : transcriptArchiveStore.getSettings().preferredAiMode;

    const result = await analyzeSavedTranscriptSession(targetSession, effectiveMode);
    if (!result.ok) {
      res.status(503).json({ error: result.error });
      return;
    }

    const updatedSession = transcriptArchiveStore.saveAnalysis(targetSession.id, result.analysis);
    applySavedTranscriptAnalysisToStore(result.analysis);
    notifyStageStateChanged();

    res.json({
      session: updatedSession || targetSession,
      analysis: result.analysis,
      archive: transcriptArchiveStore.getSummaryPayload(),
      sermon: store.sermon,
      announcements: store.announcements,
      serviceState: engine.getState(),
    });
  });

  // ── 3-Agent Pipeline Telemetry & Controls ─────────────────────────────────────
  router.get('/agents/status', (_req, res) => {
    const store = engine.getStore();
    res.json({
      ...agentEventBus.getStatusSnapshot(),
      scriptureLocked: Boolean(store.serviceState.scriptureLocked),
      autoScripturePaused: Boolean(store.serviceState.autoScripturePaused),
      agent3IntervalMin: store.serviceState.agent3IntervalMin ?? 5,
      announcementPolicy: store.serviceState.announcementPolicy || 'approval_required',
      autoGenerateVisualsEnabled: Boolean(store.serviceState.autoGenerateVisualsEnabled),
    });
  });

  router.post('/agents/sermon/run', async (_req, res) => {
    const store = engine.getStore();
    const session = transcriptArchiveStore.ensureActiveSession({
      title: store.sermon.title,
      speaker: store.sermon.speaker,
    });
    const mode = transcriptArchiveStore.getSettings().preferredAiMode;
    const result = await analyzeSavedTranscriptSession(session, mode);
    if (!result.ok) {
      res.status(503).json({ error: result.error });
      return;
    }
    transcriptArchiveStore.saveAnalysis(session.id, result.analysis);
    applySavedTranscriptAnalysisToStore(result.analysis, { allowAutoStage: false });
    notifyStageStateChanged();
    res.json({
      analysis: result.analysis,
      sermon: store.sermon,
      announcements: store.announcements,
      serviceState: engine.getState(),
      agents: agentEventBus.getStatusSnapshot(),
    });
  });

  // ── Pastor's Punchlines 1-Click Projection & Management ───────────────────────
  router.patch('/sermon/punchlines/:id', (req, res) => {
    const store = engine.getStore();
    const { id } = req.params;
    const { status, mode } = (req.body || {}) as {
      status?: 'approved' | 'projected' | 'dismissed';
      mode?: 'quote_card' | 'lower_third';
    };
    const list = store.sermon.punchlines || [];
    const target = list.find((p) => p.id === id);
    if (!target) {
      res.status(404).json({ error: 'Punchline not found' });
      return;
    }
    if (status) target.status = status;
    if (status === 'projected') {
      const isLowerThird = mode === 'lower_third';
      const speaker = store.sermon.speaker || 'Pastor';
      const church = store.serviceState.churchName || 'Sanctuary';
      if (isLowerThird) {
        store.serviceState.lowerThirdMode = true;
      }
      engine.applySlideToPreviewOrLive(
        {
          id: `slide-punch-${target.id}`,
          type: isLowerThird ? 'lower_third' : 'quotation',
          title: speaker,
          body: target.cleanedCaption || target.exactQuote,
          subtitle: `${speaker} · ${target.elapsedFormatted}`,
          metadataLine: `${church} · ${store.sermon.title || 'Live Sermon'}`,
          themeId: store.serviceState.universalThemeId || 'theme-broadcast-clean',
          verifiedSource: `Agent 3 Punchline (${Math.round(target.confidence * 100)}%)`,
          confidence: target.confidence,
          timestamp: new Date().toISOString(),
        },
        true
      );
      notifyStageStateChanged();
    }
    engine.persist();
    res.json({ punchline: target, punchlines: list, serviceState: store.serviceState });
  });

  // ── Centralized Multi-Provider Cloud STT & API Settings Endpoints ─────────────
  router.get('/providers/status', (_req, res) => {
    res.json({
      ...sttProviderManager.getManagedProvidersSnapshot(),
      envSummary: getEnvStatusSummary(),
    });
  });

  router.patch('/providers/config', (req, res) => {
    const body = (req.body || {}) as {
      priority?: SttProviderId[];
      disabled?: CloudProviderId[];
      models?: Partial<Record<CloudProviderId, string>>;
      activeProvider?: SttProviderId;
    };
    sttProviderManager.updateConfig(body);
    const snapshot = sttProviderManager.getManagedProvidersSnapshot();
    const store = engine.getStore();
    store.serviceState.sttProviderPriority = snapshot.priority;
    engine.persist();
    res.json(snapshot);
  });

  router.post('/providers/test', async (req, res) => {
    const { providerId } = (req.body || {}) as { providerId?: CloudProviderId };
    if (!providerId) {
      res.status(400).json({ error: 'providerId is required' });
      return;
    }
    const result = await sttProviderManager.testProviderConnection(providerId);
    res.json({
      result,
      snapshot: sttProviderManager.getManagedProvidersSnapshot(),
    });
  });

  // ── Built-in AI Visuals Generator & Persistent Gloryflow/GeneratedBackgrounds Gallery ──
  router.get('/visuals/gallery', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    res.json(listGeneratedVisuals(search));
  });

  router.get('/visuals/file/:filename', (req, res) => {
    const resolved = resolveGeneratedVisualFile(req.params.filename);
    if (!resolved) {
      res.status(404).json({ error: 'Generated visual not found' });
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved.filePath);
  });

  router.post('/visuals/generate', async (req, res) => {
    const store = engine.getStore();
    const body = (req.body || {}) as {
      prompt?: string;
      title?: string;
      style?: VisualStylePreset;
      aspectRatio?: VisualAspectRatio;
      fromSermonTheme?: boolean;
      category?: 'scripture' | 'punchline' | 'announcement' | 'general';
      preferredModelId?: string;
    };

    const style: VisualStylePreset = body.style || 'cinematic_worship';
    const aspectRatio: VisualAspectRatio = body.aspectRatio || '16:9';
    const sermonTheme = store.sermon.centralTheme || store.sermon.title || 'Grace and Faith in Worship';
    const rawPrompt = body.fromSermonTheme
      ? `Worship background inspired by sermon theme "${sermonTheme}". ${store.sermon.runningSummary || store.sermon.liveSummary || ''}`.trim()
      : (body.prompt || '').trim();

    if (!rawPrompt) {
      res.status(400).json({ error: 'Please enter a visual prompt or enable Auto-Generate from Sermon Theme.' });
      return;
    }

    const fullPrompt = buildVisualPromptForStyle({
      prompt: rawPrompt,
      style,
      aspectRatio,
      sermonTheme: body.fromSermonTheme ? sermonTheme : undefined,
    });

    agentEventBus.emit('image.generation.started', { prompt: rawPrompt.slice(0, 120), style, aspectRatio });

    try {
      // Strictly uses free-tier Gemini 4 Hydrogen Sanctuary Art / OpenAI GPT Image / HF FLUX / Lightweight SVG
      // (Never calls paid-only Gemini image models)
      const gen = await generateImageWithFailover({
        moodPrompt: fullPrompt,
        stage: store.serviceState.currentStage,
        engineMode: store.serviceState.engineMode,
        preferredModelId: body.preferredModelId || null,
        tone: 'dark',
      });

      if (!gen.ok) {
        agentEventBus.emit('image.generation.failed', { error: gen.error });
        res.status(gen.status || 502).json({ error: gen.error });
        return;
      }

      let assetContent: Buffer | string = gen.backdrop;
      let ext: '.png' | '.jpg' | '.webp' | '.svg' = '.svg';

      if (gen.backdrop.startsWith('/api/media/')) {
        const parts = gen.backdrop.split('/');
        const cat = parts[3];
        const fname = parts[4];
        const mediaResolved = isValidMediaCategory(cat) ? resolveMediaFilePath(cat, fname) : null;
        if (mediaResolved && fs.existsSync(mediaResolved.filePath)) {
          assetContent = fs.readFileSync(mediaResolved.filePath);
          const mediaExt = path.extname(fname).toLowerCase();
          ext = mediaExt === '.jpg' ? '.jpg' : mediaExt === '.webp' ? '.webp' : '.png';
        }
      } else if (gen.backdrop.startsWith('data:image/')) {
        const m = gen.backdrop.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/s);
        if (m) {
          assetContent = Buffer.from(m[2], 'base64');
          ext = m[1] === 'jpeg' || m[1] === 'jpg' ? '.jpg' : m[1] === 'webp' ? '.webp' : '.png';
        }
      } else if (gen.backdrop.trim().startsWith('<svg')) {
        assetContent = sanitizeGeneratedSvg(gen.backdrop) || gen.backdrop;
        ext = '.svg';
      }

      const savedAsset = saveGeneratedVisualAsset({
        content: assetContent,
        ext,
        title:
          (body.title || '').trim() ||
          (body.fromSermonTheme ? `Theme · ${sermonTheme.slice(0, 42)}` : rawPrompt.slice(0, 48)),
        prompt: rawPrompt,
        sermonTheme: body.fromSermonTheme ? sermonTheme : undefined,
        model: gen.providerId,
        providerUsed: gen.providerUsed,
        aspectRatio,
        style,
        category: body.category || 'general',
        sessionId: agentEventBus.getSessionId(),
      });

      agentEventBus.emit('image.generation.completed', {
        id: savedAsset.id,
        title: savedAsset.title,
        providerUsed: gen.providerUsed,
      });

      res.json({
        asset: savedAsset,
        gallery: listGeneratedVisuals(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Image generation failed';
      agentEventBus.emit('image.generation.failed', { error: msg });
      res.status(500).json({ error: msg });
    }
  });

  router.patch('/visuals/:id', (req, res) => {
    const { title } = (req.body || {}) as { title?: string };
    if (!title || !title.trim()) {
      res.status(400).json({ error: 'Title is required' });
      return;
    }
    const updated = renameGeneratedVisual(req.params.id, title);
    if (!updated) {
      res.status(404).json({ error: 'Visual not found' });
      return;
    }
    res.json({ asset: updated, gallery: listGeneratedVisuals() });
  });

  router.delete('/visuals/:id', (req, res) => {
    const ok = deleteGeneratedVisual(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Visual not found' });
      return;
    }
    res.json({ ok: true, gallery: listGeneratedVisuals() });
  });

  router.post('/visuals/:id/apply', (req, res) => {
    const store = engine.getStore();
    const asset = getGeneratedVisualById(req.params.id);
    if (!asset) {
      res.status(404).json({ error: 'Visual not found' });
      return;
    }
    const { target = 'scripture' } = (req.body || {}) as {
      target?: 'scripture' | 'punchline' | 'announcement';
    };

    const themeId = `theme-vis-${asset.id}`;
    if (!Array.isArray(store.customThemes)) store.customThemes = [];
    const existing = store.customThemes.find((t) => t.id === themeId);
    if (!existing) {
      store.customThemes.unshift({
        id: themeId,
        name: asset.title,
        stageAffinity: 'Sermon',
        mediaKind: 'image',
        category: 'Uploaded',
        tone: 'dark',
        imageUrl: asset.url,
        gradientCss: 'linear-gradient(135deg, #090C14 0%, #141926 100%)',
        scrimOpacity: 0.46,
        textColor: '#F8FAFC',
        accentColor: '#D4A853',
        fontStyle: 'sans',
        isCustom: true,
        isAutoGenerated: Boolean(asset.sermonTheme),
        mediaFilename: asset.filename,
      });
    }

    if (target === 'scripture') {
      store.serviceState.universalThemeId = themeId;
      store.serviceState.universalThemeManualOverride = true;
      store.serviceState.liveSlide = { ...store.serviceState.liveSlide, themeId };
      markGeneratedVisualUsage(asset.id, 'applied_scripture');
    } else if (target === 'punchline') {
      store.serviceState.liveSlide = { ...store.serviceState.liveSlide, themeId };
      markGeneratedVisualUsage(asset.id, 'applied_punchline');
    } else if (target === 'announcement') {
      store.serviceState.liveSlide = { ...store.serviceState.liveSlide, themeId };
      markGeneratedVisualUsage(asset.id, 'applied_announcement');
    }

    liveTickVersion++;
    engine.persist();
    notifyStageStateChanged();

    res.json({
      appliedThemeId: themeId,
      visualThemes: getAllVisualThemes(store),
      uploadedMedia: store.uploadedMedia,
      serviceState: store.serviceState,
      gallery: listGeneratedVisuals(),
    });
  });

  // -------------------------------------------------------------------------
  // Section 4.7: Hot-Standby STT Orchestrator, Health, Failover & Test Suite
  // -------------------------------------------------------------------------

  router.get('/stt/standby/status', (_req, res) => {
    res.json(hotStandbyOrchestrator.getDashboardSnapshot());
  });

  router.patch('/stt/standby/config', (req, res) => {
    const patch = (req.body || {}) as Omit<Partial<HotStandbyConfig>, 'health'> & {
      health?: Partial<HotStandbyConfig['health']>;
    };
    hotStandbyOrchestrator.updateConfig(patch);
    res.json(hotStandbyOrchestrator.getDashboardSnapshot());
  });

  router.post('/stt/standby/prewarm', async (req, res) => {
    const store = engine.getStore();
    const { activeProviderId, sessionId } = (req.body || {}) as {
      activeProviderId?: SttProviderId;
      sessionId?: string;
    };
    const vocabHints = [
      ...store.dictionary.map((d) => d.term),
      ...cueManagerStore.getSttVocabularyHints(30),
    ];
    const recentContext = store.transcripts
      .slice(-4)
      .map((t) => t.text)
      .join(' ');
    const snap = await hotStandbyOrchestrator.prewarmStandbyPool({
      sessionId: sessionId || agentEventBus.getSessionId(),
      activeProviderId,
      vocabHints: vocabHints.length > 0 ? vocabHints : undefined,
      recentContext,
    });
    res.json(snap);
  });

  router.post('/stt/standby/stop', (_req, res) => {
    hotStandbyOrchestrator.stopLiveSession();
    res.json(hotStandbyOrchestrator.getDashboardSnapshot());
  });

  router.post('/stt/standby/heartbeat', (req, res) => {
    const body = (req.body || {}) as {
      providerId?: string;
      latencyMs?: number;
      bufferDurationSec?: number;
      receivedTranscript?: boolean;
    };
    const norm = body.providerId ? sttProviderManager.normalizeProviderId(body.providerId) : null;
    const providerId =
      norm && norm !== 'gemini-visuals'
        ? (norm as SttProviderId)
        : hotStandbyOrchestrator.getActiveProviderId();
    const decision = hotStandbyOrchestrator.recordActiveHeartbeat(providerId, {
      latencyMs: body.latencyMs,
      bufferDurationSec: body.bufferDurationSec,
      receivedTranscript: body.receivedTranscript,
    });
    res.json({
      ...decision,
      snapshot: hotStandbyOrchestrator.getDashboardSnapshot(),
    });
  });

  router.post('/stt/standby/failover', async (req, res) => {
    const body = (req.body || {}) as {
      failedProviderId?: string;
      reason?: FailoverFailureReason;
      detail?: string;
      bufferedAudioSec?: number;
    };
    const norm = body.failedProviderId
      ? sttProviderManager.normalizeProviderId(body.failedProviderId)
      : null;
    const failedId =
      norm && norm !== 'gemini-visuals'
        ? (norm as SttProviderId)
        : hotStandbyOrchestrator.getActiveProviderId();
    const result = await hotStandbyOrchestrator.executeFailover({
      failedProviderId: failedId,
      reason: body.reason || 'websocket_disconnect',
      detail: body.detail,
      bufferedAudioSec: body.bufferedAudioSec,
    });
    res.json(result);
  });

  router.post('/stt/standby/failback', (req, res) => {
    const { targetProviderId, reason } = (req.body || {}) as {
      targetProviderId?: SttProviderId;
      reason?: string;
    };
    if (!targetProviderId) {
      res.status(400).json({ error: 'targetProviderId is required' });
      return;
    }
    const snap = hotStandbyOrchestrator.executeManualFailback(targetProviderId, reason);
    res.json(snap);
  });

  router.post('/stt/standby/reconcile', (req, res) => {
    const body = (req.body || {}) as {
      segmentId?: string;
      providerId?: string;
      text?: string;
      audioOffsetMs?: number;
    };
    const result = hotStandbyOrchestrator.reconcileTranscriptSegment({
      segmentId: body.segmentId,
      providerId: body.providerId || hotStandbyOrchestrator.getActiveProviderId(),
      text: body.text || '',
      audioOffsetMs: body.audioOffsetMs,
    });
    res.json(result);
  });

  router.post('/stt/standby/run-tests', async (_req, res) => {
    const report = await runFailoverTestSuite();
    res.json(report);
  });

  // -------------------------------------------------------------------------
  // Universal AI API Key Manager, Auto-Detection & Dynamic Model Integration
  // -------------------------------------------------------------------------

  universalAiVault.registerEnvSyncCallback(applyVaultKeysToRuntimeEnv);

  router.get('/universal-ai/state', (_req, res) => {
    res.json(universalAiVault.getStatePayload());
  });

  router.post('/universal-ai/detect', async (req, res) => {
    const body = (req.body || {}) as {
      apiKey?: string;
      providerHint?: UniversalProviderKind;
      customBaseUrl?: string;
      accountId?: string;
    };
    const result = await autoDetectAndValidateKey({
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : '',
      providerHint: body.providerHint,
      customBaseUrl: typeof body.customBaseUrl === 'string' ? body.customBaseUrl : undefined,
      accountId: typeof body.accountId === 'string' ? body.accountId : undefined,
    });
    res.json(result);
  });

  router.post('/universal-ai/keys', async (req, res) => {
    const body = (req.body || {}) as {
      label?: string;
      providerId?: UniversalProviderKind;
      apiKey?: string;
      baseUrl?: string;
      accountId?: string;
      assignedFunctions?: AiFunctionSlot[];
      pricingTier?: PricingTierKind;
      priority?: number;
      validateNow?: boolean;
    };
    if (!body.providerId || !body.apiKey || typeof body.apiKey !== 'string') {
      res.status(400).json({ error: 'providerId and apiKey are required.' });
      return;
    }
    try {
      const { record, validationMessage } = await universalAiVault.addKey({
        label: body.label,
        providerId: body.providerId,
        apiKey: body.apiKey,
        baseUrl: body.baseUrl,
        accountId: body.accountId,
        assignedFunctions: body.assignedFunctions,
        pricingTier: body.pricingTier,
        priority: body.priority,
        validateNow: body.validateNow,
      });
      res.json({
        record,
        validationMessage,
        state: universalAiVault.getStatePayload(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save API key.' });
    }
  });

  router.patch('/universal-ai/keys/:id', (req, res) => {
    const body = (req.body || {}) as {
      label?: string;
      apiKey?: string;
      baseUrl?: string;
      accountId?: string;
      enabled?: boolean;
      priority?: number;
      assignedFunctions?: AiFunctionSlot[];
      preferredModels?: Partial<Record<AiFunctionSlot, string>>;
      pricingTier?: PricingTierKind;
      manualModelId?: string;
    };
    try {
      const updated = universalAiVault.updateKey(req.params.id, body);
      if (!updated) {
        res.status(404).json({ error: 'API key entry not found.' });
        return;
      }
      res.json({ record: updated, state: universalAiVault.getStatePayload() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update key.' });
    }
  });

  router.delete('/universal-ai/keys/:id', (req, res) => {
    const ok = universalAiVault.deleteKey(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'API key entry not found.' });
      return;
    }
    res.json({ ok: true, state: universalAiVault.getStatePayload() });
  });

  router.post('/universal-ai/keys/:id/test', async (req, res) => {
    const result = await universalAiVault.testStoredKey(req.params.id);
    res.json({
      ...result,
      state: universalAiVault.getStatePayload(),
    });
  });

  router.post('/universal-ai/keys/:id/reveal', (req, res) => {
    const body = (req.body || {}) as { confirmReveal?: boolean };
    if (!body.confirmReveal) {
      res.status(400).json({ error: 'Explicit reveal confirmation is required.' });
      return;
    }
    const secret = universalAiVault.revealKeyPlaintext(req.params.id);
    if (!secret) {
      res.status(404).json({ error: 'API key entry not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ apiKey: secret });
  });

  router.patch('/universal-ai/assignments', (req, res) => {
    const body = (req.body || {}) as {
      autoFallbackEnabled?: boolean;
      assignments?: Partial<Record<AiFunctionSlot, FunctionAssignmentRule>>;
    };
    const result = universalAiVault.updateAssignments(body);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true, state: universalAiVault.getStatePayload() });
  });

  router.post('/universal-ai/invoke-test', async (req, res) => {
    const body = (req.body || {}) as {
      fn?: Exclude<AiFunctionSlot, 'transcription' | 'live_audio' | 'image_generation'>;
      prompt?: string;
    };
    const result = await invokeUniversalText({
      fn: body.fn || 'general_ai',
      userPrompt: (body.prompt || 'Reply with READY.').slice(0, 400),
      maxTokens: 64,
    });
    res.json({ ...result, state: universalAiVault.getStatePayload() });
  });

  // ── Built-In Offline OpenAI Whisper (Native C++ ONNX Runtime · Permanent Disk Cache) ──
  router.get('/offline-whisper/status', (req, res) => {
    const modelKey =
      typeof req.query.modelKey === 'string'
        ? req.query.modelKey
        : typeof req.query.model === 'string'
        ? req.query.model
        : undefined;
    res.json(getOfflineWhisperStatus(modelKey));
  });

  router.post('/offline-whisper/preload', (req, res) => {
    const body = (req.body || {}) as { modelKey?: string; model?: string };
    const modelKey =
      body.modelKey ||
      body.model ||
      (typeof req.query.modelKey === 'string'
        ? req.query.modelKey
        : typeof req.query.model === 'string'
        ? req.query.model
        : undefined);
    res.json(triggerOfflineWhisperPreload(modelKey));
  });

  router.post(
    '/offline-whisper/transcribe',
    express.raw({ type: 'application/octet-stream', limit: '6mb' }),
    async (req, res) => {
      try {
        const modelKey =
          typeof req.query.modelKey === 'string'
            ? req.query.modelKey
            : typeof req.query.model === 'string'
            ? req.query.model
            : undefined;
        const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (buf.byteLength < 640) {
          res.json({ text: '', latencyMs: 0, device: 'native' });
          return;
        }
        const result = await transcribeOfflineWhisperPcm16(buf, modelKey);
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Offline Whisper transcription failed';
        res.status(500).json({ error: message });
      }
    }
  );

  return router;
}
