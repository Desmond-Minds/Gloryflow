import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import type {
  AIEngineMode,
  AnnouncementItem,
  AudioChannelRole,
  AutonomyMode,
  IntelligenceCategory,
  ProjectionSlide,
  ScheduleItem,
  ServiceStage,
  SongRecord,
  StageTypographySettings,
  TranscriptEntry,
  VoiceCueAction,
  VoiceCueCategory,
  VoiceCueRule,
} from '../shared/types.ts';
import {
  ai,
  audioAi,
  createProviderRegistry,
  extractGeminiErrorMessage,
  isGeminiConfigured,
  isHuggingFaceConfigured,
  reloadAiEnv,
  resolveModelForTask,
} from './aiClient.ts';
import {
  ALLOWED_LOCAL_AI_EXTENSIONS,
  buildOfflineExtractiveSummary,
  detectLiveSermonKeyPoint,
  generateOfflineSanctuarySvg,
  getLocalOpenSourceStatus,
  isValidLocalAiTool,
  isValidOllamaModelName,
  LOCAL_AI_MAX_UPLOAD_BYTES,
  resolveLocalAiFilePath,
  saveLocalAiUrlConfig,
  tryHuggingFaceImage,
  tryHuggingFaceSummary,
  tryLocalOllamaSummary,
  tryLocalStableDiffusion,
  validateLocalLoopbackUrl,
} from './openSourceAi.ts';
import {
  buildScriptureSlide,
  buildScriptureSlideAsync,
  buildSongSectionSlide,
  ServiceContextEngine,
  themeIdForStage,
} from './contextEngine.ts';
import { bibleStore } from './data/bibleStore.ts';
import { songStore } from './data/hymnAndSongStore.ts';
import { DEFAULT_STAGE_TYPOGRAPHY, VISUAL_THEMES } from './data/persistence.ts';
import {
  cloneDefaultVoiceCueRules,
  matchVoiceCueRule,
  parseSpokenTranslationSwitch,
  parseSpokenVerseJump,
  VALID_VOICE_CUE_ACTIONS,
} from './voiceCueEngine.ts';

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
  } | null;
  suggestedScriptures?: Array<{
    book: string;
    chapter: number;
    verse: number;
    translation?: string;
    confidence?: number;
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
    quoteType?: 'verbatim' | 'key_point' | 'ai_summary';
    quoteConfidence?: number;
    sermonThemeUpdate?: string;
  } | null;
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
  liveSummaryUpdate?: string | null;
}

function hasExplicitHymnalKeyword(text: string): boolean {
  if (!text) return false;
  const normalized = text
    .toLowerCase()
    .replace(/\bdouble\s+s\s+(?:and\s+)?s\b/g, 'ss&s')
    .replace(/\bs\.?\s*s\.?\s*(?:&|and)\s*s\.?\b/g, 'ss&s')
    .replace(/\bsss\b/g, 'ss&s');
  return /\b(?:hymns?|hymnals?|hymn\s*books?|sacred\s+songs?(?:\s*(?:&|and)\s*solos?)?|s\.?\s*s\.?\s*&\s*s|ss&s|sankey|ancient\s+and\s+modern|redemption\s+hymnal|baptist\s+hymnal|methodist\s+hymnal|advent\s+hymnal|anglican\s+hymnal|gospel\s+hymns)\b/i.test(
    normalized
  );
}

function shouldAutoProjectBibleQuote(
  matches: Array<{ score: number; matchedKeywords: number; matchType: string }>
): boolean {
  const top = matches[0];
  if (!top) return false;
  if (top.matchType === 'verbatim_quote') {
    if (top.score >= 0.85 && top.matchedKeywords >= 3) return true;
    if (top.score >= 0.95 && top.matchedKeywords >= 2) return true;
  }
  if (top.score >= 0.82 && top.matchedKeywords >= 4) {
    const second = matches[1];
    if (!second || top.score - second.score >= 0.08 || top.score >= 0.92) return true;
  }
  return false;
}

export function createDirectorRouter(engine: ServiceContextEngine) {
  const router = express.Router();
  let lastHeuristicKeyPointAt = 0;
  let lastVoiceNav: { key: string; atMs: number } = { key: '', atMs: 0 };

  function getPrimaryTranslation(): string {
    return engine.getState().primaryTranslation || 'KJV';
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
      const fb = s.liveSlide.subtitle?.match(/\((?:Offline\s+)?Fallback\s+for\s+([A-Za-z0-9]+)\)/i);
      if (fb?.[1]) return fb[1];
      const m = s.liveSlide.subtitle?.match(/·\s*([A-Za-z0-9]+)/);
      if (m?.[1]) return m[1];
    }
    return s.lastDisplayedScripture?.translation || s.primaryTranslation || 'KJV';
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

  async function tryExecuteVoiceCue(
    text: string,
    options: { isInterim: boolean; directParsedRef: boolean; explicitHymnal: boolean }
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

    // A. Explicit spoken verse jump within the active chapter (e.g. "back to verse 5", "verse twelve")
    if (!options.directParsedRef && !options.explicitHymnal && context === 'scripture') {
      const jumpVerse = parseSpokenVerseJump(text);
      if (jumpVerse !== null) {
        const cur = bibleStore.parseSpokenReference(s.liveSlide.title);
        if (cur) {
          if (isNavDebounced(`jump:${cur.book}:${cur.chapter}:${jumpVerse}`)) {
            return { handled: true, isScripture: true };
          }
          const rec = await bibleStore.lookupVerseVerified(cur.book, cur.chapter, jumpVerse, activeTrans);
          if (rec) {
            const slide = await buildScriptureSlideAsync(
              rec.book,
              rec.chapter,
              rec.verse,
              activeTrans,
              dualTrans
            );
            if (slide) {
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
      hasLastScripture: Boolean(s.lastDisplayedScripture),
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

    // Scripture navigation actions
    if (action.startsWith('scripture_') && !options.directParsedRef && !options.explicitHymnal) {
      if (isNavDebounced(`sc:${action}`)) return { handled: true, isScripture: true };
      const cur =
        context === 'scripture' ? bibleStore.parseSpokenReference(s.liveSlide.title) : null;
      let targetRec = null;
      let targetTrans = activeTrans;

      if (action === 'scripture_next_verse' && cur) {
        targetRec = await bibleStore.lookupAdjacentVerseVerified(
          cur.book,
          cur.chapter,
          cur.verse,
          1,
          activeTrans
        );
      } else if (action === 'scripture_prev_verse') {
        if (cur) {
          targetRec = await bibleStore.lookupAdjacentVerseVerified(
            cur.book,
            cur.chapter,
            cur.verse,
            -1,
            activeTrans
          );
        } else if (s.lastDisplayedScripture) {
          const snap = s.lastDisplayedScripture;
          targetTrans = snap.translation || activeTrans;
          targetRec = await bibleStore.lookupVerseVerified(snap.book, snap.chapter, snap.verse, targetTrans);
        }
      } else if (action === 'scripture_next_chapter' && cur) {
        targetRec = await bibleStore.lookupVerseVerified(cur.book, cur.chapter + 1, 1, activeTrans);
      } else if (action === 'scripture_prev_chapter' && cur && cur.chapter > 1) {
        targetRec = await bibleStore.lookupVerseVerified(cur.book, cur.chapter - 1, 1, activeTrans);
      } else if (action === 'scripture_restore_last' && s.lastDisplayedScripture) {
        const snap = s.lastDisplayedScripture;
        targetTrans = snap.translation || activeTrans;
        targetRec = await bibleStore.lookupVerseVerified(snap.book, snap.chapter, snap.verse, targetTrans);
      } else if (action === 'scripture_prev_passage') {
        const prev = engine.getPreviousDistinctPassage(cur);
        if (prev) {
          targetTrans = prev.translation || activeTrans;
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

  // Bootstrap full studio state
  router.get('/state', (_req, res) => {
    const store = engine.getStore();
    res.json({
      serviceState: store.serviceState,
      providers: createProviderRegistry(),
      selectedProviders: store.selectedProviders,
      visualThemes: VISUAL_THEMES,
      songs: songStore.getFeaturedSongs(150),
      totalSongCount: songStore.getTotalCount(),
      hymnalEditions: songStore.getEditions(),
      bibleTranslations: bibleStore.getTranslations(),
      bibleCatalog: bibleStore.getTranslationCatalog(),
      bibleBooks: bibleStore.getBooks(),
      sermon: store.sermon,
      announcements: store.announcements,
      schedule: store.schedule,
      dictionary: store.dictionary,
      voiceCueRules: store.voiceCueRules || cloneDefaultVoiceCueRules(),
      transcripts: store.transcripts.slice(-80),
    });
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
      serviceTitle,
      selectedProviders,
      sermonTitle,
      sermonSpeaker,
      ollamaModel,
      autoStepNavInAssisted,
      stageTypography,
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
      leadTimeMs?: number;
      churchName?: string;
      serviceTitle?: string;
      selectedProviders?: Partial<Record<IntelligenceCategory, string>>;
      sermonTitle?: string;
      sermonSpeaker?: string;
      ollamaModel?: string;
    };

    const s = store.serviceState;
    if (autonomyMode) s.autonomyMode = autonomyMode;
    if (engineMode) s.engineMode = engineMode;
    if (activeChannel) s.activeChannel = activeChannel;
    if (currentStage) engine.proposeStageTransition(currentStage, 0.99, s.activeChannel, null);
    if (targetProjectionLanguage) s.targetProjectionLanguage = targetProjectionLanguage;
    if (primaryTranslation) {
      const canon = canonicalizeTranslation(primaryTranslation);
      if (canon) s.primaryTranslation = canon;
    }
    if (secondaryTranslation) {
      const canon = canonicalizeTranslation(secondaryTranslation);
      if (canon) s.secondaryTranslation = canon;
    }
    if (typeof dualTranslationEnabled === 'boolean') s.dualTranslationEnabled = dualTranslationEnabled;
    if (typeof blackout === 'boolean') s.blackout = blackout;
    if (typeof clearTextOnly === 'boolean') s.clearTextOnly = clearTextOnly;
    if (typeof lowerThirdMode === 'boolean') s.lowerThirdMode = lowerThirdMode;
    if (typeof minimumQuoteDurationSec === 'number') s.minimumQuoteDurationSec = minimumQuoteDurationSec;
    if (typeof autoProjectVerbatimQuotes === 'boolean') s.autoProjectVerbatimQuotes = autoProjectVerbatimQuotes;
    if (typeof autoStepNavInAssisted === 'boolean') s.autoStepNavInAssisted = autoStepNavInAssisted;
    if (stageTypography && typeof stageTypography === 'object') {
      const prev = { ...DEFAULT_STAGE_TYPOGRAPHY, ...(s.stageTypography || {}) };
      const clampNum = (v: unknown, min: number, max: number, fb: number) =>
        typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fb;
      s.stageTypography = {
        ...prev,
        fontSizeMode: stageTypography.fontSizeMode === 'custom' ? 'custom' : stageTypography.fontSizeMode === 'auto' ? 'auto' : prev.fontSizeMode,
        fontSizeScale: clampNum(stageTypography.fontSizeScale, 0.55, 1.85, prev.fontSizeScale),
        customFontSizePx: clampNum(stageTypography.customFontSizePx, 28, 180, prev.customFontSizePx),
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
    if (serviceTitle) s.serviceTitle = serviceTitle;
    if (selectedProviders) {
      store.selectedProviders = { ...store.selectedProviders, ...selectedProviders };
    }
    if (sermonTitle) store.sermon.title = sermonTitle;
    if (sermonSpeaker) store.sermon.speaker = sermonSpeaker;
    if (typeof ollamaModel === 'string' && ollamaModel.trim()) {
      process.env.OLLAMA_MODEL = ollamaModel.trim();
    }

    engine.persist();
    res.json({ serviceState: s, selectedProviders: store.selectedProviders, sermon: store.sermon });
  });

  // Hot-reload allowlisted variables from local .env without restarting
  router.post('/settings/reload-env', (_req, res) => {
    const result = reloadAiEnv();
    res.json(result);
  });

  // Live probe of local offline open-source AI runtimes (Ollama, SD Forge, ComfyUI, Whisper)
  router.get('/ai/local-status', async (_req, res) => {
    try {
      const status = await getLocalOpenSourceStatus();
      res.json(status);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to inspect local open-source AI status',
      });
    }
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
    res.json({
      serviceState: engine.getState(),
      translation: result.translation,
      fallbackUsed: result.fallbackUsed,
    });
  });

  // Save validated loopback URLs & preferred Ollama model for local open-source AI
  router.post('/ai/local-config', async (req, res) => {
    const { ollamaUrl, ollamaModel, sdUrl, comfyUiUrl } = req.body as {
      ollamaUrl?: string;
      ollamaModel?: string;
      sdUrl?: string;
      comfyUiUrl?: string;
    };
    const saved = saveLocalAiUrlConfig({ ollamaUrl, ollamaModel, sdUrl, comfyUiUrl });
    if (!saved.ok) {
      res.status(400).json({ error: saved.error || 'Invalid local AI configuration.' });
      return;
    }
    const status = await getLocalOpenSourceStatus();
    res.json({ ok: true, config: saved.config, status });
  });

  // Stream-upload downloaded Ollama or Stable Diffusion installer/model file (browser/web fallback up to 512 MB)
  router.post('/ai/local-upload', (req, res) => {
    const rawTool = typeof req.query.tool === 'string' ? req.query.tool : '';
    const rawFilename = typeof req.query.filename === 'string' ? req.query.filename : '';
    if (!isValidLocalAiTool(rawTool)) {
      res.status(400).json({ error: 'Invalid tool. Expected ollama or stableDiffusion.' });
      return;
    }
    const target = resolveLocalAiFilePath(rawTool, rawFilename);
    if (!target) {
      const allowed = ALLOWED_LOCAL_AI_EXTENSIONS[rawTool].join(', ');
      res.status(400).json({
        error: `Invalid filename or unsupported file type. Allowed extensions: ${allowed}`,
      });
      return;
    }

    const contentLengthHeader = req.headers['content-length'];
    const declaredLength = contentLengthHeader ? Number(contentLengthHeader) : NaN;
    if (Number.isFinite(declaredLength) && declaredLength > LOCAL_AI_MAX_UPLOAD_BYTES) {
      res.status(413).json({
        error:
          'File exceeds the 512 MB browser upload limit. In the installed Windows desktop app, browse directly to link or copy multi-GB files with no upload limit.',
      });
      return;
    }

    try {
      fs.mkdirSync(target.toolDir, { recursive: true });
      if (typeof fs.statfsSync === 'function' && Number.isFinite(declaredLength) && declaredLength > 0) {
        const stats = fs.statfsSync(target.toolDir);
        const freeBytes = Number(stats.bavail) * Number(stats.bsize);
        if (freeBytes < declaredLength + 32 * 1024 * 1024) {
          res.status(507).json({ error: 'Not enough free disk space to save this file.' });
          return;
        }
      }
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to prepare local storage folder.',
      });
      return;
    }

    const partPath = `${target.resolved}.${Date.now()}.part`;
    const ws = fs.createWriteStream(partPath);
    let received = 0;
    let settled = false;

    const cleanupPart = () => {
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {
        // Ignore cleanup failure
      }
    };

    const fail = (statusCode: number, message: string) => {
      if (settled) return;
      settled = true;
      ws.destroy();
      cleanupPart();
      if (!res.headersSent) {
        res.status(statusCode).json({ error: message });
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      received += chunk.length;
      if (received > LOCAL_AI_MAX_UPLOAD_BYTES) {
        req.pause();
        fail(
          413,
          'File exceeds the 512 MB browser upload limit. In the installed Windows desktop app, browse directly to link or copy multi-GB files.'
        );
        return;
      }
      if (!ws.write(chunk)) {
        req.pause();
      }
    });

    ws.on('drain', () => {
      if (!settled) req.resume();
    });

    req.on('aborted', () => fail(499, 'Upload was cancelled.'));
    req.on('error', () => fail(400, 'Upload stream failed.'));
    ws.on('error', () => fail(500, 'Failed to write uploaded file to disk.'));

    req.on('end', () => {
      if (settled) return;
      if (received === 0) {
        fail(400, 'Uploaded file was empty.');
        return;
      }
      ws.end();
    });

    ws.on('finish', async () => {
      if (settled) return;
      settled = true;
      try {
        fs.renameSync(partPath, target.resolved);
        const st = fs.statSync(target.resolved);
        const status = await getLocalOpenSourceStatus();
        res.json({
          ok: true,
          file: {
            name: target.filename,
            sizeBytes: st.size,
            updatedAt: st.mtime.toISOString(),
            ext: path.extname(target.filename).toLowerCase(),
          },
          status,
        });
      } catch (err) {
        cleanupPart();
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to finalize uploaded file.',
        });
      }
    });
  });

  // Delete an uploaded local AI file inside its confined tool folder
  router.delete('/ai/local-models/:tool/:filename', async (req, res) => {
    const { tool, filename } = req.params;
    if (!isValidLocalAiTool(tool)) {
      res.status(400).json({ error: 'Invalid tool.' });
      return;
    }
    const target = resolveLocalAiFilePath(tool, filename);
    if (!target) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    if (!fs.existsSync(target.resolved)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    try {
      fs.unlinkSync(target.resolved);
      const status = await getLocalOpenSourceStatus();
      res.json({ ok: true, status });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to remove file.',
      });
    }
  });

  // Pull a model directly through the running local Ollama daemon
  router.post('/ai/ollama/pull', async (req, res) => {
    const { model } = req.body as { model?: string };
    if (!isValidOllamaModelName(model)) {
      res.status(400).json({ error: 'Invalid Ollama model name (example: qwen2.5:7b).' });
      return;
    }
    const cleanModel = model.trim();
    const ollamaUrl = validateLocalLoopbackUrl(process.env.OLLAMA_URL || 'http://127.0.0.1:11434');
    if (!ollamaUrl) {
      res.status(400).json({ error: 'Ollama URL must be a valid local address.' });
      return;
    }
    try {
      const resp = await fetch(`${ollamaUrl}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify({ name: cleanModel, stream: false }),
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        res.status(502).json({
          error: text ? `Ollama returned an error: ${text.slice(0, 180)}` : 'Ollama could not pull that model.',
        });
        return;
      }
      saveLocalAiUrlConfig({ ollamaModel: cleanModel });
      const status = await getLocalOpenSourceStatus();
      res.json({ ok: true, model: cleanModel, status });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'TimeoutError';
      res.status(isTimeout ? 202 : 503).json({
        ok: isTimeout,
        message: isTimeout
          ? `Ollama is still downloading ${cleanModel} in the background. Click Refresh in a minute to see it listed.`
          : undefined,
        error: isTimeout
          ? undefined
          : 'Could not reach local Ollama. Start Ollama first, then try pulling again.',
      });
    }
  });

  // In-place transcript text refinement from background accent-sensitive Whisper pass
  router.patch('/transcripts/:id', (req, res) => {
    const { id } = req.params;
    const { text } = req.body as { text?: string };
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
    entry.text = clean;
    engine.persist();
    res.json({ entry });
  });

  // Projection controls (Send preview to live, push slide to preview/live, dismiss queue)
  router.post('/projection/live', (req, res) => {
    const { slide, target } = req.body as { slide?: ProjectionSlide; target?: 'live' | 'preview' };
    const s = engine.getState();
    if (!slide) {
      engine.promotePreviewToLive();
    } else if (target === 'preview') {
      s.previewSlide = slide;
      engine.persist();
    } else {
      engine.applySlideToPreviewOrLive(slide, true);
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

  // Real-time audio clip transcription using Gemini 3.5 Transcribe
  router.post('/ai/transcribe-audio', async (req, res) => {
    const { audioBase64, mimeType, channel, languageHint } = req.body as {
      audioBase64: string;
      mimeType: string;
      channel?: AudioChannelRole;
      languageHint?: string;
    };
    if (!audioBase64) {
      res.status(400).json({ error: 'Missing audioBase64 payload' });
      return;
    }

    const store = engine.getStore();
    if (store.serviceState.engineMode === 'offline') {
      res.status(400).json({ error: 'Audio cloud transcription is disabled in Offline mode. Switch to Cloud Priority or Balanced mode.' });
      return;
    }

    try {
      const dictHints = store.dictionary.map((d) => `${d.term} (${d.pronunciationHint})`).join('; ');
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: mimeType || 'audio/webm',
          },
          {
            type: 'text',
            text: `Transcribe this live church audio accurately. Active audio channel: ${channel || 'Master sound mixer'}. Language context: ${languageHint || 'English / Nigerian English / Pidgin / Yoruba / Igbo / Hausa code-switching'}. Vocabulary hints: ${dictHints}. Output only the accurate spoken or sung transcript.`,
          },
        ],
        store: false,
      });

      const transcript = (interaction.output_text || '').trim();
      res.json({ transcript });
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  async function runInstantAnalysis(
    text: string,
    channel?: AudioChannelRole,
    language?: string
  ) {
    const store = engine.getStore();
    const activeChannel = channel || store.serviceState.activeChannel;
    const timestamp = new Date().toISOString();

    const entry: TranscriptEntry = {
      id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp,
      channel: activeChannel,
      language: language || 'English',
      text: text.trim(),
      isFinal: true,
    };

    store.transcripts.push(entry);
    if (store.transcripts.length > 250) {
      store.transcripts = store.transcripts.slice(-250);
    }

    const lowerText = text.toLowerCase();
    const explicitHymnal = hasExplicitHymnalKeyword(text);
    const directParsedRef = bibleStore.parseSpokenReference(text);

    // 0. Customizable Voice Cue Words & Direct Verse Navigation ("next", "next verse", "go back", "back to verse", etc.)
    const cueResult = await tryExecuteVoiceCue(text, {
      isInterim: false,
      directParsedRef: Boolean(directParsedRef),
      explicitHymnal,
    });
    if (cueResult.handled) {
      if (cueResult.intent) entry.detectedIntent = cueResult.intent;
      engine.persist();
      return {
        entry,
        activeChannel,
        timestamp,
        verifiedScriptureSlide: cueResult.isScripture ? cueResult.slide || null : null,
        suggestedVerseCount: 0,
        activeSongAction: null,
        serviceState: store.serviceState,
        sermon: store.sermon,
        announcements: store.announcements,
      };
    }

    // Fast deterministic stage hints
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
    // Strictly gate hymnal lookup behind explicit hymnal keywords (hymn, hymnal, Sacred Songs and Solos, S.S & S, etc.)
    const rawDirectHymn = explicitHymnal ? songStore.findHymnBySpokenInstruction(text) : null;
    const directSpokenHymn =
      rawDirectHymn && (explicitHymnal || rawDirectHymn.song.category !== 'hymn')
        ? rawDirectHymn
        : null;

    const isRelativeHymnNav =
      !directSpokenHymn &&
      !directParsedRef &&
      (store.serviceState.liveSlide.type === 'hymn' || store.serviceState.liveSlide.type === 'lyric') &&
      Boolean(store.serviceState.lyricSync.songId) &&
      /\b(?:next\s+(?:stanza|verse|slide)|previous\s+(?:stanza|verse|slide)|go\s+(?:back\s+)?to\s+(?:the\s+)?(?:chorus|refrain|bridge|stanza|verse)|(?:first|second|third|fourth|fifth|last|final)\s+(?:stanza|verse)|(?:stanza|verse)\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)|^(?:the\s+)?(?:refrain|chorus|bridge)$)\b/i.test(
        lowerTrimmed
      );

    const isRelativeScriptureNav = false;

    let directQuoteMatches =
      !directParsedRef && !isRelativeHymnNav && !isRelativeScriptureNav && !explicitHymnal
        ? bibleStore.findPossibleVersesFromQuote(text, 'KJV', 3, { strictLiveMode: true })
        : [];
    // Catch verbatim Bible quotations split across two consecutive speech chunks
    if (
      directQuoteMatches.length === 0 &&
      !directParsedRef &&
      !isRelativeHymnNav &&
      !isRelativeScriptureNav &&
      !explicitHymnal &&
      !hasExplicitHymnalKeyword(lastTwoWindowText) &&
      lastTwoWindowText.length > text.trim().length + 4
    ) {
      const splitMatches = bibleStore.findPossibleVersesFromQuote(lastTwoWindowText, 'KJV', 3, {
        strictLiveMode: true,
      });
      if (splitMatches.length > 0 && splitMatches[0].score >= 0.85) {
        const topRef = `${splitMatches[0].book} ${splitMatches[0].chapter}:${splitMatches[0].verse}`;
        if (!prevChannelEntry?.detectedIntent?.includes(topRef)) {
          directQuoteMatches = splitMatches;
        }
      }
    }

    // Only allow split-chunk hymnal cues (e.g. "Open SS&S" followed by "number 120")
    const allowRollingHymn =
      !directSpokenHymn &&
      !directParsedRef &&
      !isRelativeHymnNav &&
      !isRelativeScriptureNav &&
      directQuoteMatches.length === 0 &&
      hasExplicitHymnalKeyword(lastTwoWindowText) &&
      /\b(?:\d{1,4}|number|one|two|three|four|five|six|seven|eight|nine|ten|hundred|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|stanza)\b/i.test(
        text
      ) &&
      !/\bpoint\s+(?:number\s+)?/i.test(text);
    const rollingSpokenHymn = allowRollingHymn
      ? songStore.findHymnBySpokenInstruction(lastTwoWindowText)
      : null;

    // 1. Immediate Deterministic Hymnal Cue (ONLY when explicit hymnal keyword spoken) & Worship Lyric Sync
    const spokenHymn =
      directSpokenHymn ||
      (rollingSpokenHymn &&
      (rollingSpokenHymn.matchReason === 'number' ||
        rollingSpokenHymn.matchReason === 'hymnal_title')
        ? rollingSpokenHymn
        : null);

    // Focus listening on sermons, Bible references & quotations; only sync non-hymn worship lyrics
    // when explicitly on a worship channel during an active worship stage (or a lyric slide is already live).
    const isExplicitWorshipSinging =
      (['Worship leader', 'Choir'].includes(activeChannel) &&
        ['High-energy praise', 'Slow worship', 'Choir ministration'].includes(
          store.serviceState.currentStage
        )) ||
      store.serviceState.liveSlide.type === 'lyric';

    const shouldSkipLyricAlign =
      isRelativeHymnNav ||
      isRelativeScriptureNav ||
      Boolean(directParsedRef) ||
      Boolean(spokenHymn) ||
      (!explicitHymnal && !isExplicitWorshipSinging) ||
      (directQuoteMatches.length > 0 && directQuoteMatches[0].score >= 0.58);

    const rawLyricSync = shouldSkipLyricAlign
      ? null
      : songStore.alignLiveLyrics(
          text,
          store.serviceState.lyricSync.songId,
          store.serviceState.lyricSync.sectionId
        );
    // Never quote, display, or suggest hymnal lyrics unless an explicit hymnal keyword was spoken
    const lyricSyncResult =
      rawLyricSync && (explicitHymnal || rawLyricSync.song.category !== 'hymn')
        ? rawLyricSync
        : null;

    const minLyricConfidence = isExplicitWorshipSinging ? 0.62 : 0.78;
    const validLyricSync =
      lyricSyncResult && lyricSyncResult.confidence >= minLyricConfidence ? lyricSyncResult : null;

    const preferSpokenHymn =
      Boolean(spokenHymn) &&
      (spokenHymn!.matchReason === 'number' ||
        spokenHymn!.matchReason === 'hymnal_title' ||
        spokenHymn!.matchReason === 'title_cue' ||
        spokenHymn!.requestedSectionIndex !== undefined ||
        !validLyricSync ||
        validLyricSync.confidence < 0.78);

    let activeSongAction: Record<string, unknown> | null = null;
    if (spokenHymn && preferSpokenHymn) {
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

      const shouldProject = store.serviceState.autonomyMode === 'autonomous';
      engine.applySlideToPreviewOrLive(slide, shouldProject);
      if (shouldProject && nextSection) {
        store.serviceState.previewSlide = buildSongSectionSlide(
          spokenHymn.song,
          nextSection,
          0,
          nextSection.lines[1] || spokenHymn.song.sections[targetIdx + 2]?.lines[0] || null
        );
      }
      entry.detectedIntent = `Hymnal Cue: ${spokenHymn.song.title} (${targetSection.label})`;
      activeSongAction = {
        songTitle: spokenHymn.song.title,
        section: targetSection.label,
        confidence: 0.96,
      };
    } else if (lyricSyncResult && lyricSyncResult.confidence >= minLyricConfidence) {
      const ls = store.serviceState.lyricSync;
      const isRepeatSection =
        ls.songId === lyricSyncResult.song.id &&
        ls.sectionId === lyricSyncResult.section.id;
      const isMedleySwitch = Boolean(ls.songId && ls.songId !== lyricSyncResult.song.id);

      ls.songId = lyricSyncResult.song.id;
      ls.songTitle = lyricSyncResult.song.title;
      ls.sectionId = lyricSyncResult.section.id;
      ls.sectionLabel = lyricSyncResult.section.label;
      ls.lineIndex = lyricSyncResult.lineIndex;
      ls.nextLineText = lyricSyncResult.nextLineText;
      ls.confidence = lyricSyncResult.confidence;
      ls.repetitionCount = isRepeatSection ? ls.repetitionCount + 1 : 1;
      ls.matchedTokens = lyricSyncResult.matchedTokens;
      ls.isSpontaneousOrMedley = isMedleySwitch;
      if (!ls.songHistoryIds.includes(lyricSyncResult.song.id)) {
        ls.songHistoryIds.push(lyricSyncResult.song.id);
      }

      const slide = buildSongSectionSlide(
        lyricSyncResult.song,
        lyricSyncResult.section,
        lyricSyncResult.lineIndex,
        lyricSyncResult.nextLineText
      );
      slide.confidence = lyricSyncResult.confidence;
      engine.applySlideToPreviewOrLive(slide, false);
      entry.detectedIntent = `Lyric Sync: ${lyricSyncResult.song.title} (${lyricSyncResult.section.label})`;
      activeSongAction = {
        songTitle: lyricSyncResult.song.title,
        section: lyricSyncResult.section.label,
        confidence: lyricSyncResult.confidence,
        medleyDetected: isMedleySwitch,
      };
    }

    // 2. Immediate Verified Bible Reference Check (latest text + rolling window only when current chunk continues a ref)
    const looksLikeRefContinuation =
      !explicitHymnal &&
      !isRelativeScriptureNav &&
      !isRelativeHymnNav &&
      /\b(?:verse|chapter|vs\.?|v\.?\s*\d|\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(
        text
      ) &&
      !/\b(?:point\s+(?:number\s+)?|write\s+this\s+down|quote\s+this|key\s+point|take\s+note|remember\s+this)\b/i.test(
        text
      );
    const rollingParsedRef =
      !directParsedRef && looksLikeRefContinuation
        ? bibleStore.parseSpokenReference(rollingWindowText)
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
      const primaryTrans = parsedRef.translation || getPrimaryTranslation();
      const dualTrans = getDualTranslation();
      verifiedScriptureSlide = await buildScriptureSlideAsync(
        parsedRef.book,
        parsedRef.chapter,
        parsedRef.verse,
        primaryTrans,
        dualTrans
      );
      if (verifiedScriptureSlide) {
        const shouldAutoProject = store.serviceState.autonomyMode === 'autonomous';
        engine.applySlideToPreviewOrLive(verifiedScriptureSlide, shouldAutoProject);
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
      /\b(?:next\s+(?:stanza|verse|slide)|previous\s+(?:stanza|verse|slide)|go\s+(?:back\s+)?to\s+(?:chorus|refrain|bridge|stanza|verse)|(?:first|second|third|fourth|fifth|last|final)\s+(?:stanza|verse)|(?:stanza|verse)\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)|refrain|chorus|bridge)\b/i.test(text)
    ) {
      const activeSong = songStore.getSongById(store.serviceState.lyricSync.songId);
      if (activeSong && activeSong.sections.length > 0) {
        const curIdx = Math.max(
          0,
          activeSong.sections.findIndex((sec) => sec.id === store.serviceState.lyricSync.sectionId)
        );
        let targetIdx = curIdx;

        if (/\b(?:refrain|chorus)\b/i.test(lowerText)) {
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

        const targetSec = activeSong.sections[targetIdx];
        const nextSec = activeSong.sections[targetIdx + 1] || null;
        const slide = buildSongSectionSlide(
          activeSong,
          targetSec,
          0,
          targetSec.lines[1] || nextSec?.lines[0] || null
        );
        slide.confidence = 0.96;
        store.serviceState.lyricSync.sectionId = targetSec.id;
        store.serviceState.lyricSync.sectionLabel = targetSec.label;
        store.serviceState.lyricSync.lineIndex = 0;
        store.serviceState.lyricSync.nextLineText = nextSec?.lines[0] || null;

        const shouldProject = store.serviceState.autonomyMode === 'autonomous';
        engine.applySlideToPreviewOrLive(slide, shouldProject);
        if (shouldProject && nextSec) {
          store.serviceState.previewSlide = buildSongSectionSlide(activeSong, nextSec, 0, nextSec.lines[1] || null);
        }
        entry.detectedIntent = `Hymnal Nav: ${activeSong.title} (${targetSec.label})`;
        activeSongAction = { songTitle: activeSong.title, section: targetSec.label, confidence: 0.96 };
      }
    }

    // 3. Offline Non-Verbatim & Verbatim Bible Quotation Detector (when no explicit reference was spoken)
    let suggestedVerseCount = 0;
    if (
      !parsedRef &&
      !verifiedScriptureSlide &&
      !isRelativeScriptureNav &&
      !isRelativeHymnNav &&
      (!activeSongAction || Number(activeSongAction.confidence || 0) < 0.85)
    ) {
      const displayTrans = getPrimaryTranslation();
      const dualTrans = getDualTranslation();
      const quoteMatches = directQuoteMatches;

      if (quoteMatches.length > 0) {
        suggestedVerseCount = quoteMatches.length;
        const builtSlides: ProjectionSlide[] = [];
        for (const qm of quoteMatches) {
          const targetTrans = displayTrans || qm.translation;
          const slide = await buildScriptureSlideAsync(
            qm.book,
            qm.chapter,
            qm.verse,
            targetTrans,
            dualTrans
          );
          if (slide) {
            slide.confidence = qm.score;
            slide.subtitle = `${slide.subtitle || `${qm.book} ${qm.chapter}:${qm.verse} · ${targetTrans}`} · ${Math.round(
              qm.score * 100
            )}% Suggested`;
            slide.verifiedSource =
              qm.matchType === 'verbatim_quote'
                ? `Bible Quote Match (${targetTrans})`
                : `Suggested Paraphrase Match (${targetTrans})`;
            builtSlides.push(slide);
          }
        }

        // Enqueue suggested verses (highest score at the front, replacing stale suggestions for same ref)
        for (let i = builtSlides.length - 1; i >= 0; i--) {
          const sugSlide = builtSlides[i];
          store.serviceState.queuedSuggestions = store.serviceState.queuedSuggestions.filter(
            (existing) => existing.title !== sugSlide.title
          );
          engine.enqueueSuggestion(sugSlide);
        }

        const topSlide = builtSlides[0];
        const topMatch = quoteMatches[0];
        if (topSlide) {
          if (!activeSongAction) {
            store.serviceState.previewSlide = topSlide;
          }
          // Auto-project highest-probability verbatim/near-verbatim quotes in Automatic mode;
          // in Assisted mode, surface top ranked matches in Suggestions + Preview for 1-click Live.
          if (
            store.serviceState.autonomyMode === 'autonomous' &&
            shouldAutoProjectBibleQuote(quoteMatches)
          ) {
            engine.applySlideToPreviewOrLive(topSlide, true);
          }
        }
        entry.detectedIntent = `Possible Verse: ${quoteMatches
          .map((m) => `${m.book} ${m.chapter}:${m.verse}`)
          .join(' · ')}`;
      }
    }

    // 4. Live Sermon Key Point & Verbatim Quote Detector (works 100% offline during preaching)
    const isWorshipOnlyChannel = ['Worship leader', 'Choir', 'Instruments'].includes(activeChannel);
    const hasStrongBibleQuote = directQuoteMatches.length > 0 && directQuoteMatches[0].score >= 0.72;
    if (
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
      const nowMs = Date.now();
      const allowHeuristic = nowMs - lastHeuristicKeyPointAt >= 12_000;
      const detected = detectLiveSermonKeyPoint(text, existingPoints, allowHeuristic);
      if (detected) {
        if (detected.confidence < 0.88) {
          lastHeuristicKeyPointAt = nowMs;
        }
        const isVerbatim = detected.contentType === 'verbatim';
        const quoteId = `q-${nowMs}`;
        const pointSlide: ProjectionSlide = {
          id: `slide-kp-${quoteId}`,
          type: isVerbatim ? 'quotation' : 'key_point',
          title: isVerbatim ? store.sermon.speaker : detected.label,
          body: detected.text,
          subtitle: store.sermon.title,
          metadataLine: `${store.serviceState.churchName} · ${store.sermon.date}`,
          themeId: 'theme-sermon',
          isVerbatimQuote: isVerbatim,
          verifiedSource: isVerbatim
            ? 'Verbatim Spoken Quote'
            : `${detected.label} · ${Math.round(detected.confidence * 100)}%`,
          confidence: detected.confidence,
          timestamp,
        };
        const { projectedLive } = engine.applySlideToPreviewOrLive(pointSlide, false);
        store.sermon.quotes.unshift({
          id: quoteId,
          contentType: detected.contentType,
          text: detected.text,
          speaker: store.sermon.speaker,
          sermonTitle: store.sermon.title,
          confidence: detected.confidence,
          status: projectedLive ? 'projected' : 'pending',
          timestamp,
        });
        if (!isVerbatim && !store.sermon.keyTakeaways.includes(detected.text)) {
          store.sermon.keyTakeaways.unshift(detected.text);
          if (store.sermon.keyTakeaways.length > 20) {
            store.sermon.keyTakeaways = store.sermon.keyTakeaways.slice(0, 20);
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

    engine.persist();
    return {
      entry,
      activeChannel,
      timestamp,
      verifiedScriptureSlide,
      suggestedVerseCount,
      activeSongAction,
      serviceState: store.serviceState,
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
    const { text, channel } = req.body as {
      text: string;
      channel?: AudioChannelRole;
    };
    const clean = (text || '').trim();
    if (!clean || clean.length < 4) {
      res.json({ matched: false, latencyMs: Date.now() - started });
      return;
    }

    const store = engine.getStore();
    const activeChannel = channel || store.serviceState.activeChannel;
    const timestamp = new Date().toISOString();
    const dualTrans = getDualTranslation();

    let changed = false;
    let matchedTitle = '';

    // 1. Explicit spoken Bible reference in partial speech (e.g. "John 3:16" / "Romans chapter 8 verse 28")
    const parsedRef = bibleStore.parseSpokenReference(clean);
    if (parsedRef) {
      const sig = `ref:${parsedRef.book}:${parsedRef.chapter}:${parsedRef.verse}:${parsedRef.translation || ''}`;
      if (sig === lastInterimSig && Date.now() - lastInterimAt < 2500) {
        res.json({ matched: false, deduplicated: true, latencyMs: Date.now() - started });
        return;
      }
      const primaryTrans = parsedRef.translation || getPrimaryTranslation();
      const slide = await buildScriptureSlideAsync(
        parsedRef.book,
        parsedRef.chapter,
        parsedRef.verse,
        primaryTrans,
        dualTrans
      );
      if (slide) {
        lastInterimSig = sig;
        lastInterimAt = Date.now();
        matchedTitle = slide.title;
        const shouldAutoProject = store.serviceState.autonomyMode === 'autonomous';
        engine.applySlideToPreviewOrLive(slide, shouldAutoProject);
        if (shouldAutoProject) {
          engine.enqueueSuggestion(slide);
        }
        changed = true;
      }
    } else {
      // 1b. Explicit multi-word voice cue nav in interim (skips bare 1-word "next"/"back"; debounced with final)
      const explicitHymnal = hasExplicitHymnalKeyword(clean);
      const interimCue = await tryExecuteVoiceCue(clean, {
        isInterim: true,
        directParsedRef: false,
        explicitHymnal,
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

      // 2. Spoken hymnal cue — strictly ONLY when explicit hymnal keywords are spoken
      const rawSpokenHymn = explicitHymnal ? songStore.findHymnBySpokenInstruction(clean) : null;
      const spokenHymn =
        rawSpokenHymn && (explicitHymnal || rawSpokenHymn.song.category !== 'hymn')
          ? rawSpokenHymn
          : null;

      const isExplicitWorshipSinging =
        (['Worship leader', 'Choir'].includes(activeChannel) &&
          ['High-energy praise', 'Slow worship', 'Choir ministration'].includes(
            store.serviceState.currentStage
          )) ||
        store.serviceState.liveSlide.type === 'lyric';

      if (
        spokenHymn &&
        (spokenHymn.matchReason === 'number' ||
          spokenHymn.matchReason === 'hymnal_title' ||
          spokenHymn.matchReason === 'title_cue')
      ) {
        const targetIdx = Math.min(
          spokenHymn.song.sections.length - 1,
          Math.max(0, spokenHymn.requestedSectionIndex ?? 0)
        );
        const sec = spokenHymn.song.sections[targetIdx];
        const sig = `hymn:${spokenHymn.song.id}:${sec.id}`;
        if (sig !== lastInterimSig || Date.now() - lastInterimAt >= 2500) {
          lastInterimSig = sig;
          lastInterimAt = Date.now();
          matchedTitle = spokenHymn.song.title;
          const nextLine = sec.lines[1] || spokenHymn.song.sections[targetIdx + 1]?.lines[0] || null;
          const slide = buildSongSectionSlide(spokenHymn.song, sec, 0, nextLine);
          slide.confidence = 0.95;
          engine.applySlideToPreviewOrLive(slide, store.serviceState.autonomyMode === 'autonomous');
          changed = true;
        }
      } else if (!explicitHymnal) {
        // 3. Fast Bible quotation / paraphrase candidate detection (no reference required)
        const quoteMatches = bibleStore.findPossibleVersesFromQuote(clean, 'KJV', 3, {
          strictLiveMode: true,
        });
        if (quoteMatches.length > 0) {
          const top = quoteMatches[0];
          const sig = `quote:${top.book}:${top.chapter}:${top.verse}`;
          if (sig !== lastInterimSig || Date.now() - lastInterimAt >= 2200) {
            lastInterimSig = sig;
            lastInterimAt = Date.now();
            matchedTitle = `${top.book} ${top.chapter}:${top.verse}`;
            const builtSlides: ProjectionSlide[] = [];
            const displayTrans = getPrimaryTranslation();
            for (const qm of quoteMatches) {
              const targetTrans = displayTrans || qm.translation;
              const s = await buildScriptureSlideAsync(
                qm.book,
                qm.chapter,
                qm.verse,
                targetTrans,
                dualTrans
              );
              if (s) {
                s.confidence = qm.score;
                s.subtitle = `${s.subtitle || `${qm.book} ${qm.chapter}:${qm.verse} · ${targetTrans}`} · ${Math.round(
                  qm.score * 100
                )}% ${qm.matchType === 'verbatim_quote' ? 'Match' : 'Suggested'}`;
                s.verifiedSource =
                  qm.matchType === 'verbatim_quote'
                    ? `Bible Quote Match (${targetTrans})`
                    : `Suggested Paraphrase (${targetTrans})`;
                s.timestamp = timestamp;
                builtSlides.push(s);
              }
            }
            for (let i = builtSlides.length - 1; i >= 0; i--) {
              const sugSlide = builtSlides[i];
              engine.enqueueSuggestion(sugSlide);
            }
            if (builtSlides[0]) {
              store.serviceState.previewSlide = builtSlides[0];
              if (
                store.serviceState.autonomyMode === 'autonomous' &&
                shouldAutoProjectBibleQuote(quoteMatches)
              ) {
                engine.applySlideToPreviewOrLive(builtSlides[0], true);
              }
            }
            changed = true;
          }
        } else if (isExplicitWorshipSinging) {
          const lyricMatch = songStore.alignLiveLyrics(
            clean,
            store.serviceState.lyricSync.songId,
            store.serviceState.lyricSync.sectionId
          );
          if (lyricMatch && lyricMatch.song.category !== 'hymn' && lyricMatch.confidence >= 0.64) {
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
              engine.applySlideToPreviewOrLive(slide, false);
              changed = true;
            }
          }
        }
      }
    }

    if (changed) {
      engine.persist();
    }
    res.json({
      matched: changed,
      matchedTitle,
      latencyMs: Date.now() - started,
      serviceState: changed ? store.serviceState : undefined,
    });
  });

  /**
   * Ultra-Fast Instant Projection Route (<15ms for offline/cached items).
   * Never blocks on cloud LLM calls so verses, lyrics, hymns, and commands fire immediately.
   */
  router.post('/analyze/instant', async (req, res) => {
    const { text, channel, language } = req.body as {
      text: string;
      channel?: AudioChannelRole;
      language?: string;
    };
    if (!text || !text.trim()) {
      res.status(400).json({ error: 'Transcript text is required' });
      return;
    }

    const result = await runInstantAnalysis(text, channel, language);
    res.json({
      entry: result.entry,
      serviceState: result.serviceState,
      sermon: result.sermon,
      announcements: result.announcements,
      activeSongAction: result.activeSongAction,
      instantMatched: Boolean(result.verifiedScriptureSlide || result.activeSongAction),
      suggestedVerseCount: result.suggestedVerseCount,
      aiSummaryApplied: false,
    });
  });

  /**
   * Asynchronous Deep Intelligence Route (Gemini 4 Hydrogen):
   * Runs non-blockingly in the background for sermon outline, quotes, stage detection, and announcements.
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
    if (store.serviceState.engineMode === 'offline' || !isGeminiConfigured()) {
      const localRecap =
        (await tryLocalOllamaSummary(store.sermon, store.transcripts)) ||
        (store.serviceState.engineMode !== 'offline' && isHuggingFaceConfigured()
          ? await tryHuggingFaceSummary(store.sermon, store.transcripts)
          : null) ||
        buildOfflineExtractiveSummary(store.sermon, store.transcripts);

      if (localRecap.centralMessage) {
        store.sermon.liveSummary = localRecap.centralMessage;
      }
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
      engine.persist();
      res.json({
        serviceState: store.serviceState,
        sermon: store.sermon,
        announcements: store.announcements,
        aiSummaryApplied: true,
        providerUsed: localRecap.providerUsed,
      });
      return;
    }

    const activeChannel = channel || store.serviceState.activeChannel;
    const timestamp = new Date().toISOString();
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

    try {
      const interaction = await ai.interactions.create(
        {
          model: model === 'local-phonetic-dtw' ? 'gemini-4-hydrogen' : model,
          system_instruction: `You are GLORYFLOW AI, an expert sermon-focused church media director.
Analyze the latest church service transcript chunk in context.
PRIMARY FOCUS: Sermons, Bible references, verbatim or near-verbatim Bible quotations (with or without references), and concise live sermon key points / takeaways.
CRITICAL POLICIES:
1. NEVER invent or fabricate Bible verse text or song lyrics. Only output book/chapter/verse references or song identifiers.
2. STRICT HYMNAL GUARD: NEVER suggest, quote, or return songOrHymnCue for ANY hymn or hymnal wording UNLESS the speaker explicitly says a hymnal keyword such as "hymn", "hymnal", "hymnbook", "Sacred Songs and Solos", or "S.S & S" ("SS&S"). Even if a spoken phrase also appears in a hymn (e.g. "The Lord is my shepherd", "Holy holy holy", "Great is thy faithfulness", "Amazing grace"), focus strictly on Bible passages and sermon key points — omit songOrHymnCue.
3. HIGHEST-PROBABILITY BIBLE QUOTES (VERBATIM & NEAR-VERBATIM): Whenever the speaker quotes, nearly quotes, paraphrases, or alludes to ANY Bible verse WITHOUT stating the book/chapter/verse, return up to 3 candidate references in suggestedScriptures sorted strictly from highest to lowest probability (with calibrated confidence 0.0–1.0), and put the #1 highest-probability canonical verse in scriptureReference with isImplicitQuote=true.
4. LIVE SERMON KEY POINTS & FAITHFUL QUOTATION POLICY: Whenever the preacher shares a clear teaching point, numbered point, memorable takeaway, or core truth during the message, extract a crisp, slide-ready sentence into sermonPoint.takeaway / sermonPoint.outlineTitle and/or sermonPoint.verbatimQuote. Only set quoteType='verbatim' if verbatimQuote matches the speaker's actual words; otherwise set quoteType='key_point' (concise teaching point) or 'ai_summary'.
5. Recognize West African / Nigerian / International church expressions, accents, code-switching, and local names. Vocabulary hints: ${dictionaryList}.`,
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
                      summary: { type: 'string' },
                    },
                    required: ['title', 'summary'],
                  },
                },
                liveSummaryUpdate: { type: 'string' },
              },
            },
          },
        },
        { timeout: 12_000 }
      );

      const analysis = JSON.parse(interaction.output_text || '{}') as StructuredTranscriptAnalysis;
      const entry = entryId ? store.transcripts.find((t) => t.id === entryId) : undefined;

      if (analysis.detectedStage && typeof analysis.stageConfidence === 'number') {
        engine.proposeStageTransition(
          analysis.detectedStage,
          analysis.stageConfidence,
          activeChannel,
          analysis.ambiguityNote || null
        );
      }

      if (analysis.scriptureReference && !alreadyMatchedScripture) {
        const ref = analysis.scriptureReference;
        const targetTrans = ref.translation || getPrimaryTranslation();
        const slide = await buildScriptureSlideAsync(
          ref.book,
          ref.chapter,
          ref.verse,
          targetTrans,
          getDualTranslation()
        );
        if (slide) {
          slide.confidence = ref.isImplicitQuote ? 0.78 : 0.96;
          if (ref.isImplicitQuote) {
            slide.subtitle = `${slide.subtitle || `${slide.title} · ${targetTrans}`} · Suggested Quote Match`;
            slide.verifiedSource = `AI Suggested Bible Quote (${targetTrans})`;
          }
          engine.applySlideToPreviewOrLive(
            slide,
            !ref.isImplicitQuote && store.serviceState.autonomyMode === 'autonomous'
          );
          store.sermon.scriptureIndex.unshift({
            reference: slide.title,
            translation: targetTrans,
            context: text.slice(0, 90),
            timestamp,
          });
          if (entry && !entry.detectedIntent) entry.detectedIntent = `Scripture: ${slide.title}`;
        }
      }

      if (analysis.suggestedScriptures?.length && !alreadyMatchedScripture) {
        const rankedSuggestions = [...analysis.suggestedScriptures]
          .sort((a, b) => (b.confidence ?? 0.7) - (a.confidence ?? 0.7))
          .slice(0, 3);
        for (const sug of [...rankedSuggestions].reverse()) {
          const targetTrans = sug.translation || getPrimaryTranslation();
          const sugSlide = await buildScriptureSlideAsync(
            sug.book,
            sug.chapter,
            sug.verse,
            targetTrans,
            getDualTranslation()
          );
          if (sugSlide) {
            const conf = sug.confidence ?? 0.76;
            sugSlide.confidence = conf;
            sugSlide.subtitle = `${sugSlide.subtitle || `${sugSlide.title} · ${targetTrans}`} · ${Math.round(
              conf * 100
            )}% Suggested`;
            sugSlide.verifiedSource = sug.reason
              ? `AI Possible Verse: ${sug.reason}`
              : `AI Suggested Bible Quote (${targetTrans})`;
            engine.enqueueSuggestion(sugSlide);
            if (!analysis.scriptureReference) {
              store.serviceState.previewSlide = sugSlide;
            }
          }
        }
        if (entry && !entry.detectedIntent) {
          entry.detectedIntent = `Possible Verse: ${rankedSuggestions
            .map((s) => `${s.book} ${s.chapter}:${s.verse}`)
            .join(' · ')}`;
        }
      }

      if (
        analysis.songOrHymnCue &&
        hasExplicitHymnalKeyword(text) &&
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
          songStore.findHymnBySpokenInstruction(cueStr) ||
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
          const slide = buildSongSectionSlide(matchedHymn.song, sec, 0, sec.lines[1] || null);
          slide.confidence = 0.9;
          store.serviceState.lyricSync.songId = matchedHymn.song.id;
          store.serviceState.lyricSync.songTitle = matchedHymn.song.title;
          store.serviceState.lyricSync.sectionId = sec.id;
          store.serviceState.lyricSync.sectionLabel = sec.label;
          engine.applySlideToPreviewOrLive(slide, store.serviceState.autonomyMode === 'autonomous');
          if (entry) entry.detectedIntent = `Hymnal Cue: ${matchedHymn.song.title} (${sec.label})`;
        }
      }

      if (analysis.sermonPoint) {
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
        const pointBody = (sp.verbatimQuote || sp.takeaway || sp.outlineTitle || '').trim();
        const isDuplicatePoint =
          pointBody.length > 0 &&
          store.sermon.quotes.some(
            (q) => q.text.trim().toLowerCase() === pointBody.toLowerCase()
          );
        if (pointBody.length >= 16 && !isDuplicatePoint && !hasExplicitHymnalKeyword(text)) {
          const qType = sp.verbatimQuote ? sp.quoteType || 'key_point' : 'key_point';
          const quoteId = `q-${Date.now()}`;
          const quoteSlide: ProjectionSlide = {
            id: `slide-quote-${quoteId}`,
            type: qType === 'verbatim' ? 'quotation' : 'key_point',
            title: qType === 'verbatim' ? store.sermon.speaker : sp.outlineTitle || 'Key Point',
            body: pointBody,
            subtitle: store.sermon.title,
            metadataLine: `${store.serviceState.churchName} · ${store.sermon.date}`,
            themeId: 'theme-sermon',
            isVerbatimQuote: qType === 'verbatim',
            verifiedSource: qType === 'verbatim' ? 'Verbatim Spoken Transcript' : 'Sermon Key Point',
            confidence: sp.quoteConfidence ?? 0.86,
            timestamp,
          };
          const { projectedLive } = engine.applySlideToPreviewOrLive(quoteSlide, false);
          store.sermon.quotes.unshift({
            id: quoteId,
            contentType: qType,
            text: pointBody,
            speaker: store.sermon.speaker,
            sermonTitle: store.sermon.title,
            associatedScripture: analysis.scriptureReference
              ? `${analysis.scriptureReference.book} ${analysis.scriptureReference.chapter}:${analysis.scriptureReference.verse}`
              : undefined,
            confidence: sp.quoteConfidence ?? 0.86,
            status: projectedLive ? 'projected' : 'pending',
            timestamp,
          });
          if (entry && !entry.detectedIntent) {
            entry.detectedIntent = `Sermon ${qType}: ${pointBody.slice(0, 48)}…`;
          }
        }
      }

      if (analysis.liveSummaryUpdate) {
        store.sermon.liveSummary = analysis.liveSummaryUpdate;
      }

      if (analysis.announcements && analysis.announcements.length > 0) {
        for (const ann of analysis.announcements) {
          const duplicate = store.announcements.some(
            (existing) => existing.title.toLowerCase() === ann.title.toLowerCase()
          );
          if (!duplicate) {
            const newAnn: AnnouncementItem = {
              id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              title: ann.title,
              dateText: ann.dateText || 'Upcoming',
              timeText: ann.timeText || 'TBA',
              venue: ann.venue || 'Main Sanctuary',
              organizer: ann.organizer || 'Church Office',
              targetGroup: ann.targetGroup || 'Entire Congregation',
              registrationDeadline: ann.registrationDeadline,
              summary: ann.summary,
              rawTranscript: text,
              status: 'detected',
              createdAt: timestamp,
            };
            store.announcements.unshift(newAnn);
            engine.enqueueSuggestion({
              id: `slide-ann-${newAnn.id}`,
              type: 'announcement',
              title: newAnn.title,
              body: newAnn.summary,
              subtitle: `${newAnn.dateText} · ${newAnn.timeText} · ${newAnn.venue}`,
              metadataLine: `Target: ${newAnn.targetGroup}`,
              themeId: 'theme-broadcast-clean',
              verifiedSource: 'AI Announcement Extraction',
              confidence: 0.9,
              timestamp,
            });
          }
        }
        if (entry && !entry.detectedIntent) {
          entry.detectedIntent = `Extracted ${analysis.announcements.length} Announcement(s)`;
        }
      }

      engine.persist();
      res.json({
        entry,
        serviceState: store.serviceState,
        sermon: store.sermon,
        announcements: store.announcements,
        aiSummaryApplied: true,
      });
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      engine.persist();
      res.status(mapped.status).json({
        error: mapped.message,
        serviceState: store.serviceState,
      });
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
4. Recognize West African / Nigerian / International church expressions, code-switching, and local names. Vocabulary hints: ${dictionaryList}.`,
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
              liveSummaryUpdate: { type: 'string' },
            },
          },
        },
      }, { timeout: 12_000 });

      const analysis = JSON.parse(interaction.output_text || '{}') as StructuredTranscriptAnalysis;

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
          const curRef = bibleStore.parseSpokenReference(store.serviceState.liveSlide.title);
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
              if (slide) engine.applySlideToPreviewOrLive(slide, store.serviceState.autonomyMode === 'autonomous');
            }
          }
        }
      } else if (analysis.scriptureReference && !verifiedScriptureSlide) {
        // Verify AI-detected implicit or explicit scripture STRICTLY against verified BibleStore / bible-api
        const ref = analysis.scriptureReference;
        const targetTrans = ref.translation || getPrimaryTranslation();
        const slide = await buildScriptureSlideAsync(
          ref.book,
          ref.chapter,
          ref.verse,
          targetTrans,
          getDualTranslation()
        );
        if (slide) {
          slide.confidence = ref.isImplicitQuote ? 0.78 : 0.96;
          engine.applySlideToPreviewOrLive(
            slide,
            !ref.isImplicitQuote && store.serviceState.autonomyMode === 'autonomous'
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

      // Apply Sermon Intelligence (Outline, Punchline Policy, Takeaways, Prayers)
      if (analysis.sermonPoint) {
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
        if (sp.verbatimQuote) {
          const qType = sp.quoteType || 'key_point';
          const quoteId = `q-${Date.now()}`;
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

          const { projectedLive } = engine.applySlideToPreviewOrLive(quoteSlide, false);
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
            timestamp,
          });
          entry.detectedIntent = entry.detectedIntent || `Sermon ${qType}: ${sp.verbatimQuote.slice(0, 48)}…`;
        }
      }

      if (analysis.liveSummaryUpdate) {
        store.sermon.liveSummary = analysis.liveSummaryUpdate;
      }

      // Apply Automatic Announcements Extraction
      if (analysis.announcements && analysis.announcements.length > 0) {
        for (const ann of analysis.announcements) {
          const duplicate = store.announcements.some(
            (existing) => existing.title.toLowerCase() === ann.title.toLowerCase()
          );
          if (!duplicate) {
            const newAnn: AnnouncementItem = {
              id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              title: ann.title,
              dateText: ann.dateText || 'Upcoming',
              timeText: ann.timeText || 'TBA',
              venue: ann.venue || 'Main Sanctuary',
              organizer: ann.organizer || 'Church Office',
              targetGroup: ann.targetGroup || 'Entire Congregation',
              registrationDeadline: ann.registrationDeadline,
              summary: ann.summary,
              rawTranscript: text,
              status: 'detected',
              createdAt: timestamp,
            };
            store.announcements.unshift(newAnn);
            engine.enqueueSuggestion({
              id: `slide-ann-${newAnn.id}`,
              type: 'announcement',
              title: newAnn.title,
              body: newAnn.summary,
              subtitle: `${newAnn.dateText} · ${newAnn.timeText} · ${newAnn.venue}`,
              metadataLine: `Target: ${newAnn.targetGroup}`,
              themeId: 'theme-broadcast-clean',
              verifiedSource: 'AI Announcement Extraction',
              confidence: 0.9,
              timestamp,
            });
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

    const parsed = bibleStore.parseSpokenReference(command);
    if (parsed) {
      const targetTrans = parsed.translation || getPrimaryTranslation();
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

    const cmdTransSwitch = parseSpokenTranslationSwitch(command);
    if (cmdTransSwitch) {
      const switched = await switchBibleTranslation(cmdTransSwitch.translation, {
        forceLive: true,
        updatePrimary: true,
      });
      if (switched) {
        engine.persist();
        res.json({
          message: switched.fallbackUsed
            ? `Primary translation set to ${switched.translation} (using local fallback until ${switched.translation} is imported).`
            : `Switched primary Bible translation to ${switched.translation}.`,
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
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction: `You interpret natural-language church media director commands.
Available visual theme IDs: ${VISUAL_THEMES.map((t) => `${t.id} (${t.name})`).join(', ')}.
Available featured songs: ${songStore.getFeaturedSongs(40).map((sg) => `${sg.id}: ${sg.title}`).join('; ')}.`,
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
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction: 'Translate the church presentation slide text accurately and reverently into the requested language. Return only the translated text.',
        input: `Target Language: ${targetLanguage}\n\nText:\n${text}`,
        generation_config: { thinking_level: 'low' },
        store: false,
      });
      res.json({ translatedText: (interaction.output_text || '').trim() });
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Generate Final Sermon Recap + Editable Social Captions (Gemini, HuggingFace, Local Ollama, or Built-in Offline Summarizer)
  router.post('/ai/sermon-recap', async (_req, res) => {
    const store = engine.getStore();
    const isOffline = store.serviceState.engineMode === 'offline';
    const selected = store.selectedProviders.sermon_intelligence;
    const sermonTranscripts = store.transcripts
      .filter((t) => t.channel === 'Pastor' || t.channel === 'Master sound mixer')
      .slice(-30)
      .map((t) => t.text)
      .join('\n');

    const applyRecap = (recap: {
      centralMessage: string;
      closingMessage: string;
      majorPoints: string[];
      socialCaption: string;
      providerUsed?: string;
    }) => {
      store.sermon.liveSummary = recap.centralMessage;
      if (recap.majorPoints?.length) {
        store.sermon.keyTakeaways = recap.majorPoints;
      }
      engine.persist();
      res.json({ recap, sermon: store.sermon, providerUsed: recap.providerUsed });
    };

    if (!isOffline && isGeminiConfigured() && selected !== 'ollama-local-llm' && selected !== 'huggingface-open-source') {
      try {
        const interaction = await ai.interactions.create({
          model: 'gemini-4-hydrogen',
          system_instruction: 'Create a polished final sermon recap and editable social media caption from the sermon data. Never publish externally.',
          input: `Title: ${store.sermon.title}\nSpeaker: ${store.sermon.speaker}\nTheme: ${store.sermon.centralTheme}\nTakeaways: ${store.sermon.keyTakeaways.join('; ')}\nQuotes: ${store.sermon.quotes.map((q) => q.text).join(' | ')}\nRecent Transcripts:\n${sermonTranscripts}`,
          generation_config: { thinking_level: 'medium' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                centralMessage: { type: 'string' },
                closingMessage: { type: 'string' },
                majorPoints: { type: 'array', items: { type: 'string' } },
                socialCaption: { type: 'string' },
              },
              required: ['centralMessage', 'closingMessage', 'majorPoints', 'socialCaption'],
            },
          },
        });
        const recap = JSON.parse(interaction.output_text || '{}') as {
          centralMessage: string;
          closingMessage: string;
          majorPoints: string[];
          socialCaption: string;
        };
        applyRecap({ ...recap, providerUsed: 'Gemini 4 Hydrogen' });
        return;
      } catch {
        // Fall through cleanly to local Ollama / HuggingFace / Built-in Offline Summarizer
      }
    }

    if (!isOffline && isHuggingFaceConfigured() && selected === 'huggingface-open-source') {
      const hfRecap = await tryHuggingFaceSummary(store.sermon, store.transcripts);
      if (hfRecap) {
        applyRecap(hfRecap);
        return;
      }
    }

    const ollamaRecap = await tryLocalOllamaSummary(store.sermon, store.transcripts);
    if (ollamaRecap) {
      applyRecap(ollamaRecap);
      return;
    }

    if (!isOffline && isHuggingFaceConfigured()) {
      const hfRecap = await tryHuggingFaceSummary(store.sermon, store.transcripts);
      if (hfRecap) {
        applyRecap(hfRecap);
        return;
      }
    }

    const offlineRecap = buildOfflineExtractiveSummary(store.sermon, store.transcripts);
    applyRecap(offlineRecap);
  });

  // Intelligent Visual Background Composer (Gemini, HuggingFace FLUX.1, Local Stable Diffusion, or Built-in Offline Sanctuary SVG)
  router.post('/ai/generate-visual', async (req, res) => {
    const { moodPrompt, stage } = req.body as { moodPrompt: string; stage?: ServiceStage };
    if (!moodPrompt) {
      res.status(400).json({ error: 'moodPrompt is required' });
      return;
    }

    const store = engine.getStore();
    const s = store.serviceState;
    const isOffline = s.engineMode === 'offline';
    const selected = store.selectedProviders.visual_composition;

    const applyBackdrop = (backdrop: string, providerUsed: string) => {
      s.previewSlide = { ...s.previewSlide, customSvgBackdrop: backdrop };
      engine.persist();
      res.json({ svg: backdrop, providerUsed, serviceState: s });
    };

    if (!isOffline && selected === 'huggingface-open-source' && isHuggingFaceConfigured()) {
      const hfImg = await tryHuggingFaceImage(moodPrompt, stage);
      if (hfImg) {
        applyBackdrop(hfImg, 'Hugging Face Open-Source FLUX.1');
        return;
      }
    }

    if (!isOffline && isGeminiConfigured() && selected !== 'local-sd-visual' && selected !== 'huggingface-open-source') {
      try {
        const interaction = await ai.interactions.create({
          model: 'gemini-4-hydrogen',
          system_instruction: `Design an atmospheric 16:9 sanctuary presentation backdrop SVG (viewBox="0 0 1600 900").
Rules:
- Deep low-key dark background (#080b12 to #1a2234) so white congregation lyrics in the center remain 100% legible.
- Use subtle SVG radial gradients, soft light shafts, gentle organic waves or geometric sanctuary arches.
- Zero text inside the SVG, zero harsh neon, zero cartoon objects.
- Return ONLY raw valid <svg ...>...</svg> markup.`,
          input: `Stage: ${stage || 'Slow worship'}\nVisual Mood Prompt: ${moodPrompt}`,
          generation_config: { thinking_level: 'low' },
          store: false,
        });

        const raw = interaction.output_text || '';
        const svgMatch = raw.match(/<svg[\s\S]*<\/svg>/i);
        if (svgMatch) {
          applyBackdrop(svgMatch[0], 'Gemini 4 Hydrogen');
          return;
        }
      } catch {
        // Fall through cleanly to Local Stable Diffusion / Hugging Face / Offline Sanctuary Art
      }
    }

    const localSdImg = await tryLocalStableDiffusion(moodPrompt, stage);
    if (localSdImg) {
      applyBackdrop(localSdImg, 'Local Open-Source Stable Diffusion');
      return;
    }

    if (!isOffline && isHuggingFaceConfigured()) {
      const hfImg = await tryHuggingFaceImage(moodPrompt, stage);
      if (hfImg) {
        applyBackdrop(hfImg, 'Hugging Face Open-Source FLUX.1');
        return;
      }
    }

    const offlineSvg = generateOfflineSanctuarySvg(moodPrompt, stage);
    applyBackdrop(offlineSvg, 'Built-in Offline Sanctuary Art Engine');
  });

  // Verified Bible Search, Offline Pack Cache & Import
  router.post('/bible/search', async (req, res) => {
    const { query, translation } = req.body as { query: string; translation?: string };
    const results = await bibleStore.searchByTextOrPhraseAsync(query || '', translation || 'KJV', 12);
    res.json({ results });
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

  router.post('/bible/import', (req, res) => {
    const { format, translationName, content } = req.body as {
      format: 'json' | 'csv' | 'usfm' | 'osis';
      translationName: string;
      content: string;
    };
    if (!format || !translationName || !content) {
      res.status(400).json({ error: 'format, translationName, and content are required' });
      return;
    }
    try {
      const count = bibleStore.importFromContent(format, translationName, content);
      const store = engine.getStore();
      store.customVerses = bibleStore.getCustomVerses();
      engine.persist();
      res.json({
        importedCount: count,
        translations: bibleStore.getTranslations(),
        bibleCatalog: bibleStore.getTranslationCatalog(),
        books: bibleStore.getBooks(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to parse Bible file' });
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
    const { status } = req.body as { status: AnnouncementItem['status'] };
    const target = store.announcements.find((a) => a.id === id);
    if (!target) {
      res.status(404).json({ error: 'Announcement not found' });
      return;
    }
    target.status = status;
    if (status === 'projected') {
      engine.applySlideToPreviewOrLive(
        {
          id: `slide-ann-${target.id}`,
          type: 'announcement',
          title: target.title,
          body: target.summary,
          subtitle: `${target.dateText} · ${target.timeText} · ${target.venue}`,
          metadataLine: `${target.organizer} · ${target.targetGroup}`,
          themeId: 'theme-broadcast-clean',
          verifiedSource: 'Verified Church Announcement',
          timestamp: new Date().toISOString(),
        },
        true
      );
    }
    engine.persist();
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
      engine.applySlideToPreviewOrLive(
        {
          id: `slide-q-${q.id}`,
          type: q.contentType === 'verbatim' ? 'quotation' : 'key_point',
          title: q.contentType === 'verbatim' ? q.speaker : 'Sermon Key Point',
          body: q.text,
          subtitle: q.sermonTitle,
          metadataLine: `${store.serviceState.churchName} · ${store.sermon.date}`,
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
    res.json({ quote: q, sermon: store.sermon, serviceState: store.serviceState });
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

  return router;
}
