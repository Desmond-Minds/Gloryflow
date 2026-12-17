import type {
  AudioChannelRole,
  ProjectionSlide,
  ScriptureRefSnapshot,
  ServiceStage,
  ServiceState,
  SongRecord,
  SongSection,
} from '../shared/types.ts';
import { bibleStore } from './data/bibleStore.ts';
import { songStore } from './data/hymnAndSongStore.ts';
import { VISUAL_THEMES, type PersistedStoreData, savePersistedStore } from './data/persistence.ts';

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
    timestamp: new Date().toISOString(),
  };
}

export class ServiceContextEngine {
  private store: PersistedStoreData;
  private pendingStageCandidate: { stage: ServiceStage; hits: number } | null = null;
  private lastSlideChangeMs = 0;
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
  }

  getStore(): PersistedStoreData {
    return this.store;
  }

  persist() {
    savePersistedStore(this.store);
  }

  getState(): ServiceState {
    return this.store.serviceState;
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
      }
    } else {
      this.pendingStageCandidate = { stage, hits: 1 };
    }
  }

  applySlideToPreviewOrLive(slide: ProjectionSlide, forceLive = false): { projectedLive: boolean } {
    const s = this.store.serviceState;
    s.previewSlide = slide;

    const now = Date.now();
    const minDurationMs = s.minimumQuoteDurationSec * 1000;
    const isProtectedStage =
      s.currentStage === 'Altar call' ||
      s.currentStage === 'Intercessory prayer' ||
      s.currentStage === 'Opening prayer';

    if (forceLive) {
      s.liveSlide = slide;
      this.recordLiveScripture(slide);
      this.lastSlideChangeMs = now;
      this.persist();
      return { projectedLive: true };
    }

    if (s.autonomyMode === 'autonomous') {
      // Respect faithful quotation & prayer timing guards
      if (slide.type === 'quotation' && !s.autoProjectVerbatimQuotes) {
        this.enqueueSuggestion(slide);
        return { projectedLive: false };
      }
      if ((slide.type === 'quotation' || slide.type === 'key_point') && isProtectedStage) {
        this.enqueueSuggestion(slide);
        return { projectedLive: false };
      }
      if (
        (slide.type === 'quotation' || slide.type === 'key_point') &&
        (s.liveSlide.type === 'quotation' || s.liveSlide.type === 'key_point') &&
        now - this.lastSlideChangeMs < minDurationMs
      ) {
        this.enqueueSuggestion(slide);
        return { projectedLive: false };
      }
      if (
        slide.type === 'key_point' &&
        s.liveSlide.type === 'scripture' &&
        now - this.lastSlideChangeMs < Math.min(8000, minDurationMs)
      ) {
        this.enqueueSuggestion(slide);
        return { projectedLive: false };
      }
      s.liveSlide = slide;
      this.recordLiveScripture(slide);
      this.lastSlideChangeMs = now;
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

  enqueueSuggestion(slide: ProjectionSlide) {
    const q = this.store.serviceState.queuedSuggestions;
    const isTextNote = slide.type === 'key_point' || slide.type === 'quotation';
    const filtered = isTextNote
      ? q.filter(
          (item) =>
            !(
              item.type === slide.type &&
              item.body.trim().toLowerCase() === slide.body.trim().toLowerCase()
            )
        )
      : q.filter((item) => item.title !== slide.title);
    this.store.serviceState.queuedSuggestions = [slide, ...filtered].slice(0, 10);
  }

  promotePreviewToLive() {
    this.store.serviceState.liveSlide = { ...this.store.serviceState.previewSlide };
    this.recordLiveScripture(this.store.serviceState.liveSlide);
    this.lastSlideChangeMs = Date.now();
    this.persist();
  }

  getThemeById(themeId: string) {
    return VISUAL_THEMES.find((t) => t.id === themeId) || VISUAL_THEMES[0];
  }
}
