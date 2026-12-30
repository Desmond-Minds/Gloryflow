import type {
  AudioChannelRole,
  ProjectionSlide,
  ScriptureRefSnapshot,
  ServiceStage,
  ServiceState,
  SongRecord,
  SongSection,
  UnfreezeBehavior,
} from '../shared/types.ts';
import { findCatalogThemeById } from '../shared/themeCatalog.ts';
import {
  buildChronologicalHymnCues,
  buildChronologicalHymnSlide,
  findHymnCueIndexForPosition,
} from '../shared/slideUtils.ts';
import { bibleStore } from './data/bibleStore.ts';
import { songStore } from './data/hymnAndSongStore.ts';
import {
  getAllVisualThemes,
  type PersistedStoreData,
  savePersistedStore,
  themeExists,
  VISUAL_THEMES,
} from './data/persistence.ts';

const STAGE_THEME_MAP: Partial<Record<ServiceStage, string>> = {
  'Pre-service preparation': 'theme-worship',
  Welcome: 'theme-worship',
  'Opening prayer': 'theme-altar',
  'High-energy praise': 'theme-praise',
  'Slow worship': 'theme-worship',
  'Congregational hymns': 'theme-scripture',
  'Choir ministration': 'theme-praise',
  'Scripture reading': 'theme-scripture',
  Testimonies: 'theme-sermon',
  'Sermon introduction': 'theme-sermon',
  'Main sermon': 'theme-sermon',
  'Teaching session': 'theme-sermon',
  'Altar call': 'theme-altar',
  'Intercessory prayer': 'theme-altar',
  Offering: 'theme-praise',
  Thanksgiving: 'theme-praise',
  Communion: 'theme-altar',
  Announcements: 'theme-broadcast-clean',
  Benediction: 'theme-altar',
  Closing: 'theme-worship',
};

const NEXT_STAGE_MAP: Partial<Record<ServiceStage, ServiceStage>> = {
  'Pre-service preparation': 'Welcome',
  Welcome: 'Opening prayer',
  'Opening prayer': 'High-energy praise',
  'High-energy praise': 'Slow worship',
  'Slow worship': 'Congregational hymns',
  'Congregational hymns': 'Scripture reading',
  'Scripture reading': 'Main sermon',
  'Sermon introduction': 'Main sermon',
  'Main sermon': 'Altar call',
  'Altar call': 'Announcements',
  Announcements: 'Benediction',
  Benediction: 'Closing',
};

export const SERMON_ACTIVE_STAGES = new Set<ServiceStage>([
  'Main sermon',
  'Sermon introduction',
  'Teaching session',
  'Scripture reading',
]);

export function computeSermonModeActive(s: ServiceState): boolean {
  if (s.sermonModeManual === 'off') return false;
  if (s.singingDetected) return false;
  const mode = s.activeListeningMode || 'auto';
  if (mode === 'prayer' || mode === 'song' || mode === 'hymn' || mode === 'announcements') {
    return false;
  }
  if (s.sermonModeManual === 'on') return true;
  if (mode === 'sermon') return true;
  return SERMON_ACTIVE_STAGES.has(s.currentStage);
}

export function getKeyPointIntervalMs(s: ServiceState): number {
  const intervalMin = Math.min(30, Math.max(1, Number(s.keyPointBroadcastIntervalMin) || 5));
  return intervalMin * 60_000;
}

export function isKeyPointIntervalElapsed(s: ServiceState, nowMs = Date.now()): boolean {
  const lastRaw = s.lastKeyPointBroadcastAt;
  if (!lastRaw) return true;
  const lastMs = Date.parse(lastRaw);
  if (!Number.isFinite(lastMs) || lastMs <= 0) return true;
  return nowMs - lastMs >= getKeyPointIntervalMs(s);
}

export function buildChurchWelcomeSlide(
  s: ServiceState,
  preparedSlides?: import('../shared/types.ts').PreparedSlide[]
): ProjectionSlide {
  const customWelcome = (preparedSlides || []).find((ps) => ps.template === 'welcome');
  if (customWelcome) {
    return {
      id: `slide-welcome-${Date.now()}`,
      type: 'welcome',
      title: customWelcome.title || s.churchName || 'Welcome to Church',
      body: customWelcome.body || s.serviceTitle || 'Sunday Celebration Service',
      subtitle: customWelcome.footer || customWelcome.kicker || `${s.churchName} · Sanctuary Display`,
      metadataLine: s.churchName,
      themeId: customWelcome.themeId || s.universalThemeId || 'theme-worship',
      preparedSlideId: customWelcome.id,
      verifiedSource: 'Church Welcome Slide',
      confidence: 1.0,
      timestamp: new Date().toISOString(),
    };
  }
  return {
    id: `slide-welcome-${Date.now()}`,
    type: 'welcome',
    title: s.churchName || 'Grace Covenant Sanctuary',
    body: s.serviceTitle || 'Welcome to Worship',
    subtitle: `${s.churchName || 'Church'} · Sanctuary Display`,
    metadataLine: 'We are glad you are here',
    themeId: s.universalThemeId || 'theme-worship',
    verifiedSource: 'Church Welcome Slide',
    confidence: 1.0,
    timestamp: new Date().toISOString(),
  };
}

function isBlankOrEmptySlide(slide: ProjectionSlide | null | undefined): boolean {
  if (!slide) return true;
  if (slide.type === 'blank') return true;
  const hasText = Boolean(slide.title?.trim() || slide.body?.trim());
  const hasVisualMedia = Boolean(
    slide.customLayout?.backgroundImageUrl ||
      slide.customLayout?.backgroundVideoUrl ||
      slide.customLayout?.portraitUrl
  );
  return !hasText && !hasVisualMedia;
}

export function themeIdForStage(stage: ServiceStage): string {
  return STAGE_THEME_MAP[stage] || 'theme-sermon';
}

export async function buildScriptureSlideAsync(
  book: string,
  chapter: number,
  verse: number,
  primaryTranslation: string,
  dualTranslation?: string
): Promise<ProjectionSlide | null> {
  const primary = await bibleStore.lookupVerseVerified(book, chapter, verse, primaryTranslation);
  if (!primary) return null;

  let secondaryBody: string | undefined;
  let subtitle = `${primary.book} ${primary.chapter}:${primary.verse} · ${primary.translation}`;
  if (
    dualTranslation &&
    dualTranslation.toLowerCase() !== primary.translation.toLowerCase() &&
    !primary.translation.toLowerCase().startsWith(`${dualTranslation.toLowerCase()} (`)
  ) {
    const secondary = await bibleStore.lookupVerseVerified(book, chapter, verse, dualTranslation);
    if (secondary) {
      secondaryBody = secondary.text;
      subtitle = `${primary.book} ${primary.chapter}:${primary.verse} · ${primary.translation} / ${secondary.translation}`;
    }
  }

  return {
    id: `slide-scripture-${primary.book.toLowerCase().replace(/\s+/g, '')}-${primary.chapter}-${primary.verse}-${Date.now()}`,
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
}

export function buildScriptureSlide(
  book: string,
  chapter: number,
  verse: number,
  primaryTranslation: string,
  dualTranslation?: string
): ProjectionSlide | null {
  const primary = bibleStore.lookupVerse(book, chapter, verse, primaryTranslation);
  if (!primary) return null;

  let secondaryBody: string | undefined;
  let subtitle = `${primary.book} ${primary.chapter}:${primary.verse} · ${primary.translation}`;
  if (
    dualTranslation &&
    dualTranslation.toLowerCase() !== primary.translation.toLowerCase() &&
    !primary.translation.toLowerCase().startsWith(`${dualTranslation.toLowerCase()} (`)
  ) {
    const secondary = bibleStore.lookupVerse(book, chapter, verse, dualTranslation);
    if (secondary) {
      secondaryBody = secondary.text;
      subtitle = `${primary.book} ${primary.chapter}:${primary.verse} · ${primary.translation} / ${secondary.translation}`;
    }
  }

  return {
    id: `slide-scripture-${primary.book.toLowerCase().replace(/\s+/g, '')}-${primary.chapter}-${primary.verse}-${Date.now()}`,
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
}

export function buildSongSectionSlide(
  song: SongRecord,
  section: SongSection,
  lineIndex = 0,
  nextLineText?: string | null
): ProjectionSlide {
  const cues = buildChronologicalHymnCues(song, 2);
  if (cues.length > 0) {
    const cueIdx = findHymnCueIndexForPosition(cues, section.id, lineIndex);
    const built = buildChronologicalHymnSlide(song, cueIdx, 2);
    if (built) {
      if (nextLineText && !built.nextLinePreview) {
        built.nextLinePreview = nextLineText;
      }
      return built;
    }
  }

  const isHymn = song.category === 'hymn';
  const editionMeta = isHymn && song.hymnalEdition
    ? `${song.hymnalEdition}${song.hymnNumber ? ` #${song.hymnNumber}` : ''}`
    : song.artistOrAuthor;

  return {
    id: `slide-song-${song.id}-${section.id}-${Date.now()}`,
    type: isHymn ? 'hymn' : 'lyric',
    title: song.title,
    body: section.lines.join('\n'),
    subtitle: `${section.label} · ${song.title}`,
    nextLinePreview: nextLineText || undefined,
    metadataLine: editionMeta,
    verifiedSource: song.source,
    themeId: isHymn ? 'theme-scripture' : song.tempoBpm && song.tempoBpm > 95 ? 'theme-praise' : 'theme-worship',
    confidence: 0.96,
    songId: song.id,
    sectionId: section.id,
    lineIndex: Math.max(0, lineIndex),
    timestamp: new Date().toISOString(),
  };
}

export class ServiceContextEngine {
  private store: PersistedStoreData;
  private pendingStageCandidate: { stage: ServiceStage; hits: number } | null = null;
  private lastSlideChangeMs = 0;
  private lastManualStepMs = 0;
  private lastManualLiveAtMs = 0;
  private currentLiveIsManual = false;
  private scriptureHistory: ScriptureRefSnapshot[] = [];

  constructor(store: PersistedStoreData) {
    this.store = store;
    // Hydrate bibleStore & songStore with any persisted custom items
    if (store.customSongs?.length) {
      songStore.loadCustomSongs(store.customSongs);
    }
    if (store.customVerses?.length) {
      bibleStore.loadCustomVerses(store.customVerses);
    }
    this.store.serviceState.sermonModeActive = computeSermonModeActive(this.store.serviceState);
    if (isBlankOrEmptySlide(this.store.serviceState.liveSlide)) {
      this.store.serviceState.liveSlide = buildChurchWelcomeSlide(
        this.store.serviceState,
        this.store.preparedSlides
      );
    }
  }

  getStore(): PersistedStoreData {
    return this.store;
  }

  persist() {
    savePersistedStore(this.store);
  }

  getState(): ServiceState {
    const s = this.store.serviceState;
    s.sermonModeActive = computeSermonModeActive(s);
    if (isBlankOrEmptySlide(s.liveSlide)) {
      s.liveSlide = buildChurchWelcomeSlide(s, this.store.preparedSlides);
    }
    return s;
  }

  getLastSlideChangeMs(): number {
    return this.lastSlideChangeMs;
  }

  getLastManualLiveAtMs(): number {
    return this.lastManualLiveAtMs;
  }

  isManualLiveActive(): boolean {
    return this.currentLiveIsManual;
  }

  markManualScriptureStep() {
    this.lastManualStepMs = Date.now();
    this.lastManualLiveAtMs = Date.now();
    this.currentLiveIsManual = true;
  }

  isInManualStepGuard(windowMs = 2800): boolean {
    return Date.now() - this.lastManualStepMs < windowMs;
  }

  getScriptureHistory(): ScriptureRefSnapshot[] {
    return this.scriptureHistory;
  }

  getPreviousDistinctPassage(current?: { book: string; chapter: number } | null): ScriptureRefSnapshot | null {
    for (let i = this.scriptureHistory.length - 1; i >= 0; i--) {
      const item = this.scriptureHistory[i];
      if (!current) return item;
      if (item.book.toLowerCase() !== current.book.toLowerCase() || item.chapter !== current.chapter) {
        return item;
      }
    }
    return null;
  }

  recordLiveSong(slide: ProjectionSlide) {
    if (slide.type !== 'hymn' && slide.type !== 'lyric') return;
    if (!slide.songId) return;
    const ls = this.store.serviceState.lyricSync;
    ls.songId = slide.songId;
    ls.songTitle = slide.title;
    if (slide.sectionId) ls.sectionId = slide.sectionId;
    if (slide.subtitle) {
      ls.sectionLabel = slide.subtitle.split('·')[0].trim();
    }
    if (typeof slide.lineIndex === 'number' && Number.isFinite(slide.lineIndex)) {
      ls.lineIndex = Math.max(0, slide.lineIndex);
    }
    ls.nextLineText = slide.nextLinePreview || null;
    if (!ls.songHistoryIds.includes(slide.songId)) {
      ls.songHistoryIds.push(slide.songId);
    }
  }

  recordLiveScripture(slide: ProjectionSlide) {
    if (slide.type !== 'scripture') return;
    const parsed = bibleStore.parseSpokenReference(slide.title);
    if (!parsed) return;
    const fbMatch = slide.subtitle?.match(/\((?:Offline\s+)?Fallback\s+for\s+([A-Za-z0-9]+)\)/i);
    const subMatch = slide.subtitle?.match(/·\s*([A-Za-z0-9]+)/);
    const translation =
      fbMatch?.[1] ||
      subMatch?.[1] ||
      parsed.translation ||
      this.store.serviceState.primaryTranslation ||
      'KJV';
    const snap: ScriptureRefSnapshot = {
      book: parsed.book,
      chapter: parsed.chapter,
      verse: parsed.verse,
      translation,
      timestamp: new Date().toISOString(),
    };
    this.store.serviceState.lastDisplayedScripture = snap;
    // Only explicit references, direct verbatim quotations, or manual picks establish the navigation anchor.
    // Paraphrased matches detected or projected in between must never hijack verse stepping.
    if (slide.scriptureMatchKind !== 'paraphrase') {
      this.store.serviceState.activeScriptureAnchor = snap;
      const last = this.scriptureHistory[this.scriptureHistory.length - 1];
      if (
        !last ||
        last.book !== snap.book ||
        last.chapter !== snap.chapter ||
        last.verse !== snap.verse
      ) {
        this.scriptureHistory.push(snap);
        if (this.scriptureHistory.length > 20) {
          this.scriptureHistory = this.scriptureHistory.slice(-20);
        }
      }
    }
  }

  /**
   * Stability-guarded stage transition: requires strong confidence or 2 consecutive signals
   * so the stage doesn't oscillate wildly on noisy audio.
   */
  proposeStageTransition(stage: ServiceStage, confidence: number, channel: AudioChannelRole, note?: string | null) {
    const s = this.store.serviceState;
    s.activeChannel = channel;
    if (note !== undefined) s.ambiguityNote = note;

    if (stage === s.currentStage) {
      this.pendingStageCandidate = null;
      s.stageConfidence = Math.max(s.stageConfidence, confidence);
      return;
    }

    if (confidence >= 0.85) {
      s.previousStage = s.currentStage;
      s.currentStage = stage;
      s.probableNextStage = NEXT_STAGE_MAP[stage] || 'Closing';
      s.stageConfidence = confidence;
      this.pendingStageCandidate = null;
      s.sermonModeActive = computeSermonModeActive(s);
      return;
    }

    const candidate = this.pendingStageCandidate;
    if (candidate && candidate.stage === stage) {
      candidate.hits += 1;
      if (candidate.hits >= 2) {
        s.previousStage = s.currentStage;
        s.currentStage = stage;
        s.probableNextStage = NEXT_STAGE_MAP[stage] || 'Closing';
        s.stageConfidence = confidence;
        this.pendingStageCandidate = null;
        s.sermonModeActive = computeSermonModeActive(s);
      }
    } else {
      this.pendingStageCandidate = { stage, hits: 1 };
    }
  }

  resolveEffectiveThemeId(slide: Pick<ProjectionSlide, 'type' | 'themeId' | 'customLayout'>): string {
    if (slide.type === 'prepared' || slide.customLayout) return slide.themeId;
    const uid = this.store.serviceState.universalThemeId;
    if (uid && themeExists(this.store, uid)) {
      return uid;
    }
    return slide.themeId;
  }

  private withUniversalTheme(slide: ProjectionSlide): ProjectionSlide {
    const effective = this.resolveEffectiveThemeId(slide);
    if (effective === slide.themeId) return slide;
    return { ...slide, themeId: effective };
  }

  setUniversalTheme(themeId: string | null, manualOverride: boolean) {
    const s = this.store.serviceState;
    if (themeId) {
      if (!themeExists(this.store, themeId)) return;
      s.universalThemeId = themeId;
      s.universalThemeManualOverride = Boolean(manualOverride);
      if (!s.displayFrozen && s.liveSlide.type !== 'prepared') {
        s.liveSlide = { ...s.liveSlide, themeId, customSvgBackdrop: undefined };
      }
      if (s.previewSlide.type !== 'prepared') {
        s.previewSlide = { ...s.previewSlide, themeId, customSvgBackdrop: undefined };
      }
      s.queuedSuggestions = s.queuedSuggestions.map((item) =>
        item.type === 'prepared' ? item : { ...item, themeId }
      );
    } else {
      s.universalThemeId = null;
      s.universalThemeManualOverride = false;
      const defaultFor = (sl: ProjectionSlide): string => {
        if (sl.type === 'scripture') return 'theme-scripture';
        if (sl.type === 'key_point' || sl.type === 'quotation' || sl.type === 'sermon_recap') {
          return 'theme-sermon';
        }
        if (sl.type === 'announcement') return 'theme-broadcast-clean';
        return themeIdForStage(s.currentStage);
      };
      if (!s.displayFrozen && s.liveSlide.type !== 'prepared') {
        s.liveSlide = { ...s.liveSlide, themeId: defaultFor(s.liveSlide), customSvgBackdrop: undefined };
      }
      if (s.previewSlide.type !== 'prepared') {
        s.previewSlide = {
          ...s.previewSlide,
          themeId: defaultFor(s.previewSlide),
          customSvgBackdrop: undefined,
        };
      }
    }
    this.persist();
  }

  freezeDisplay(): ServiceState {
    const s = this.store.serviceState;
    if (!s.displayFrozen) {
      s.displayFrozen = true;
      s.frozenSlide = { ...s.liveSlide };
      s.frozenAt = new Date().toISOString();
      s.latestBackgroundSlide = null;
      if (!s.unfreezeBehavior) {
        s.unfreezeBehavior = 'keep_and_resume';
      }
      this.persist();
    }
    return s;
  }

  unfreezeDisplay(behavior?: UnfreezeBehavior): ServiceState {
    const s = this.store.serviceState;
    const effectiveBehavior: UnfreezeBehavior =
      behavior === 'push_prepared' || behavior === 'restore_latest' || behavior === 'keep_and_resume'
        ? behavior
        : s.unfreezeBehavior || 'keep_and_resume';

    s.unfreezeBehavior = effectiveBehavior;

    if (s.displayFrozen) {
      const frozenSnapshot = s.frozenSlide ? { ...s.frozenSlide } : { ...s.liveSlide };
      const latestBg = s.latestBackgroundSlide ? { ...s.latestBackgroundSlide } : null;
      s.displayFrozen = false;
      s.frozenSlide = null;
      s.frozenAt = null;
      s.latestBackgroundSlide = null;

      if (effectiveBehavior === 'push_prepared' && s.previewSlide) {
        s.liveSlide = this.withUniversalTheme({ ...s.previewSlide });
        this.recordLiveScripture(s.liveSlide);
        this.lastSlideChangeMs = Date.now();
      } else if (effectiveBehavior === 'restore_latest' && latestBg) {
        s.liveSlide = this.withUniversalTheme(latestBg);
        this.recordLiveScripture(s.liveSlide);
        this.lastSlideChangeMs = Date.now();
      } else {
        // Default: keep the currently displayed slide and resume Auto-Live / manual control going forward
        s.liveSlide = frozenSnapshot;
      }
      this.persist();
    }
    return s;
  }

  recordManualScripture(ref: {
    book: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
    translation: string;
  }) {
    const s = this.store.serviceState;
    const vStart = Math.max(1, Math.round(ref.verseStart));
    const vEnd = Math.max(vStart, Math.round(ref.verseEnd || vStart));
    const snap = {
      book: ref.book,
      chapter: Math.max(1, Math.round(ref.chapter)),
      verseStart: vStart,
      verseEnd: vEnd,
      translation: (ref.translation || s.primaryTranslation || 'KJV').trim(),
      timestamp: new Date().toISOString(),
    };
    s.manualScriptureRef = snap;
    const existing = Array.isArray(s.recentManualScriptures) ? s.recentManualScriptures : [];
    const deduped = existing.filter(
      (r) =>
        !(
          r.book.toLowerCase() === snap.book.toLowerCase() &&
          r.chapter === snap.chapter &&
          r.verseStart === snap.verseStart &&
          r.verseEnd === snap.verseEnd
        )
    );
    s.recentManualScriptures = [snap, ...deduped].slice(0, 12);
  }

  applySlideToPreviewOrLive(
    rawSlide: ProjectionSlide,
    forceLive = false,
    opts?: { isManual?: boolean; keepInSuggestions?: boolean }
  ): { projectedLive: boolean } {
    const s = this.store.serviceState;
    const resolvedRaw = isBlankOrEmptySlide(rawSlide)
      ? buildChurchWelcomeSlide(s, this.store.preparedSlides)
      : rawSlide;
    const slide = this.withUniversalTheme(resolvedRaw);
    const now = Date.now();
    const isManual = opts?.isManual ?? forceLive;
    const isKeyPointOrQuote =
      slide.type === 'key_point' || slide.type === 'quotation' || slide.type === 'sermon_recap';
    const isProtectedStage =
      s.currentStage === 'Altar call' ||
      s.currentStage === 'Intercessory prayer' ||
      s.currentStage === 'Opening prayer' ||
      s.activeListeningMode === 'prayer';
    const inSermonMode = computeSermonModeActive(s);

    // STRICT SERMON-MODE & INTERVAL GUARD for automatic key points, preacher quotes, and punchlines:
    // Suppress completely outside Sermon Mode, and block new auto-generation/projection until full X-minute cooldown elapses.
    if (!forceLive && isKeyPointOrQuote) {
      if (!inSermonMode || isProtectedStage || s.singingDetected) {
        return { projectedLive: false };
      }
      if (!isKeyPointIntervalElapsed(s, now)) {
        return { projectedLive: false };
      }
    }

    s.previewSlide = slide;

    // HARD FREEZE GUARD: When Live Display is frozen, neither Auto-Live nor manual live triggers
    // may overwrite the visible frozen stage output. Incoming content updates Preview/background
    // and Suggestions smoothly so the operator can prepare upcoming slides without interrupting the congregation.
    if (s.displayFrozen) {
      if (!s.frozenSlide) {
        s.frozenSlide = { ...s.liveSlide };
      }
      s.liveSlide = { ...s.frozenSlide };
      s.latestBackgroundSlide = slide;
      if (!forceLive || opts?.keepInSuggestions) {
        this.enqueueSuggestion(slide);
      } else if (slide.id) {
        s.queuedSuggestions = s.queuedSuggestions.filter(
          (item) => item.id !== slide.id && !(item.type === slide.type && item.title === slide.title)
        );
      }
      this.persist();
      return { projectedLive: false };
    }

    const minDurationMs = s.minimumQuoteDurationSec * 1000;

    if (forceLive) {
      s.liveSlide = slide;
      // Clear accepted suggestion unless explicitly preserved (e.g. live announcements kept in suggestions for manual re-display)
      if (opts?.keepInSuggestions) {
        this.enqueueSuggestion(slide);
      } else if (slide.id) {
        s.queuedSuggestions = s.queuedSuggestions.filter(
          (item) => item.id !== slide.id && !(item.type === slide.type && item.title === slide.title)
        );
      }
      if (slide.type === 'key_point' || slide.type === 'quotation') {
        const ivMs = getKeyPointIntervalMs(s);
        s.lastKeyPointBroadcastAt = new Date(now).toISOString();
        s.nextKeyPointBroadcastAt = new Date(now + ivMs).toISOString();
      }
      this.recordLiveScripture(slide);
      this.recordLiveSong(slide);
      this.lastSlideChangeMs = now;
      if (isManual) {
        this.lastManualLiveAtMs = now;
        this.currentLiveIsManual = true;
      } else {
        this.currentLiveIsManual = false;
      }
      this.persist();
      return { projectedLive: true };
    }

    if (s.autonomyMode === 'autonomous') {
      // 1. Key points, preacher quotes, punchlines, and sermon summaries ONLY project during Sermon Mode
      //    and strictly obey the full X-minute interval cooldown setting.
      if (isKeyPointOrQuote) {
        if (
          !inSermonMode ||
          isProtectedStage ||
          s.singingDetected ||
          s.autoKeyPointBroadcastEnabled === false ||
          s.keyPointBroadcastTarget === 'suggestion' ||
          !isKeyPointIntervalElapsed(s, now)
        ) {
          return { projectedLive: false };
        }
        if (slide.type === 'quotation' && !s.autoProjectVerbatimQuotes) {
          this.enqueueSuggestion(slide);
          this.persist();
          return { projectedLive: false };
        }
        if (
          s.liveSlide.type === 'scripture' &&
          now - this.lastSlideChangeMs < Math.min(8000, minDurationMs)
        ) {
          this.enqueueSuggestion(slide);
          this.persist();
          return { projectedLive: false };
        }
      }

      // 2. Announcements are GLOBAL (mode-independent) and trigger in any mode!

      // 3. Hard Active Hymn Lock: never allow an automatic trigger to overwrite a locked hymn with another song/slide.
      if (
        s.activeHymnLocked &&
        s.lockedHymnId &&
        (slide.type === 'hymn' || slide.type === 'lyric') &&
        slide.songId &&
        slide.songId !== s.lockedHymnId
      ) {
        return { projectedLive: false };
      }

      // Structural guard: paraphrases auto-project ONLY in Sermon Mode when similarity >= configured threshold
      if (slide.type === 'scripture' && slide.scriptureMatchKind === 'paraphrase') {
        const sim = slide.similarityScore ?? slide.confidence ?? 0;
        const threshold =
          typeof s.paraphraseAutoThreshold === 'number' && Number.isFinite(s.paraphraseAutoThreshold)
            ? Math.max(0.65, Math.min(0.95, s.paraphraseAutoThreshold))
            : 0.8;
        const allowParaphraseLive = inSermonMode && !isProtectedStage && sim >= threshold;
        if (!allowParaphraseLive) {
          this.enqueueSuggestion(slide);
          this.persist();
          return { projectedLive: false };
        }
      }

      s.liveSlide = slide;
      // Record key-point cooldown timestamp whenever a key point/quote/summary projects automatically
      if (isKeyPointOrQuote) {
        const ivMs = getKeyPointIntervalMs(s);
        s.lastKeyPointBroadcastAt = new Date(now).toISOString();
        s.nextKeyPointBroadcastAt = new Date(now + ivMs).toISOString();
      }
      // Keep announcements in queuedSuggestions so the operator can always re-display them manually
      if (slide.type === 'announcement' || opts?.keepInSuggestions) {
        this.enqueueSuggestion(slide);
      } else if (slide.type === 'scripture' && slide.title) {
        const liveTitleLower = slide.title.trim().toLowerCase();
        s.queuedSuggestions = s.queuedSuggestions.filter(
          (item) => !(item.type === 'scripture' && item.title.trim().toLowerCase() === liveTitleLower)
        );
      }
      this.recordLiveScripture(slide);
      this.recordLiveSong(slide);
      this.lastSlideChangeMs = now;
      this.currentLiveIsManual = false;
      this.persist();
      return { projectedLive: true };
    }

    if (s.autonomyMode === 'assisted') {
      // In Assisted mode, NOTHING goes straight to Live from speech/AI.
      // Every match appears in Preview + Suggestions for 1-click Go Live approval.
      this.enqueueSuggestion(slide);
      this.persist();
      return { projectedLive: false };
    }

    this.enqueueSuggestion(slide);
    this.persist();
    return { projectedLive: false };
  }

  enqueueSuggestion(rawSlide: ProjectionSlide) {
    const slide = this.withUniversalTheme(rawSlide);
    const q = this.store.serviceState.queuedSuggestions;
    const isTextNote =
      slide.type === 'key_point' || slide.type === 'quotation';
    const filtered =
      slide.type === 'sermon_recap'
        ? q.filter((item) => item.type !== 'sermon_recap')
        : isTextNote
          ? q.filter(
              (item) =>
                !(
                  item.type === slide.type &&
                  item.body.trim().toLowerCase() === slide.body.trim().toLowerCase()
                )
            )
          : q.filter(
              (item) =>
                !(
                  item.type === slide.type &&
                  item.title.trim().toLowerCase() === slide.title.trim().toLowerCase()
                )
            );

    const combined = [slide, ...filtered];
    const scriptureBucket = combined.filter((item) => item.type === 'scripture').slice(0, 6);
    const otherBucket = combined.filter((item) => item.type !== 'scripture').slice(0, 8);
    // Keep newest items ordered cleanly while preserving both buckets intact
    const keepSet = new Set([...scriptureBucket.map((i) => i.id), ...otherBucket.map((i) => i.id)]);
    this.store.serviceState.queuedSuggestions = combined.filter((i) => keepSet.has(i.id)).slice(0, 14);
  }

  promotePreviewToLive() {
    const s = this.store.serviceState;
    const rawCandidate = isBlankOrEmptySlide(s.previewSlide)
      ? buildChurchWelcomeSlide(s, this.store.preparedSlides)
      : s.previewSlide;
    const candidate = this.withUniversalTheme({
      ...rawCandidate,
    });
    if (s.displayFrozen) {
      s.latestBackgroundSlide = candidate;
      if (s.frozenSlide) s.liveSlide = { ...s.frozenSlide };
      this.persist();
      return;
    }
    const now = Date.now();
    s.liveSlide = candidate;
    if (candidate.type === 'key_point' || candidate.type === 'quotation') {
      const ivMs = getKeyPointIntervalMs(s);
      s.lastKeyPointBroadcastAt = new Date(now).toISOString();
      s.nextKeyPointBroadcastAt = new Date(now + ivMs).toISOString();
    }
    this.recordLiveScripture(s.liveSlide);
    this.recordLiveSong(s.liveSlide);
    this.lastSlideChangeMs = now;
    this.lastManualLiveAtMs = now;
    this.currentLiveIsManual = true;
    this.persist();
  }

  getThemeById(themeId: string) {
    return (
      getAllVisualThemes(this.store).find((t) => t.id === themeId) ||
      findCatalogThemeById(themeId) ||
      VISUAL_THEMES[0]
    );
  }
}
