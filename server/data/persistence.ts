import fs from 'fs';
import path from 'path';
import type {
  AnnouncementItem,
  BibleVerseRecord,
  DictionaryEntry,
  IntelligenceCategory,
  ListeningMode,
  PreparedSlide,
  ProjectionSlide,
  ScheduleItem,
  SermonState,
  ServiceState,
  SongRecord,
  StageTypographySettings,
  TranscriptEntry,
  UploadedMediaItem,
  VisualTheme,
  VoiceCueRule,
} from '../../shared/types.ts';
import { findCatalogThemeById } from '../../shared/themeCatalog.ts';
import { createBuiltInServicePresetSlides } from '../../shared/slideUtils.ts';
import { cloneDefaultVoiceCueRules } from '../voiceCueEngine.ts';

export const DEFAULT_STAGE_TYPOGRAPHY: StageTypographySettings = {
  fontSizeMode: 'auto',
  fontSizeScale: 1.0,
  customFontSizePx: 84,
  fontWeight: 'bold',
  fontFamily: 'sans',
  textAlign: 'center',
  textTransform: 'none',
  textShadow: 'strong',
  lineHeight: 1.18,
  referenceScale: 1.0,
  paddingPercent: 4.5,
  showTopHeader: true,
  autoOpenOnExternalDisplay: true,
  preferredDisplayId: null,
};

export const VISUAL_THEMES: VisualTheme[] = [
  {
    id: 'theme-worship',
    name: 'Sanctuary Light',
    stageAffinity: 'Slow worship',
    mediaKind: 'image',
    category: 'Featured',
    tone: 'dark',
    imageUrl: '/src/assets/images/stage_bg_worship_1797347453722.jpg',
    gradientCss: 'radial-gradient(ellipse at 30% 20%, #1c3154 0%, #0b101b 68%, #07090f 100%)',
    scrimOpacity: 0.74,
    textColor: '#F8FAFC',
    accentColor: '#D4A853',
    fontStyle: 'sans',
  },
  {
    id: 'theme-praise',
    name: 'Celebration Gold',
    stageAffinity: 'High-energy praise',
    mediaKind: 'image',
    category: 'Featured',
    tone: 'dark',
    imageUrl: '/src/assets/images/stage_bg_praise_1797347453986.jpg',
    gradientCss: 'radial-gradient(ellipse at 50% 15%, #422610 0%, #160c09 65%, #090708 100%)',
    scrimOpacity: 0.62,
    textColor: '#FFFBEB',
    accentColor: '#F59E0B',
    fontStyle: 'sans',
  },
  {
    id: 'theme-scripture',
    name: 'Sacred Parchment',
    stageAffinity: 'Scripture reading',
    mediaKind: 'image',
    category: 'Featured',
    tone: 'dark',
    imageUrl: '/src/assets/images/stage_bg_scripture_1797347452108.jpg',
    gradientCss: 'radial-gradient(ellipse at 50% 45%, #2a2117 0%, #14100b 70%, #0a0806 100%)',
    scrimOpacity: 0.56,
    textColor: '#FAF5EB',
    accentColor: '#D4A853',
    fontStyle: 'serif',
  },
  {
    id: 'theme-sermon',
    name: 'Editorial Slate',
    stageAffinity: 'Main sermon',
    mediaKind: 'image',
    category: 'Featured',
    tone: 'dark',
    imageUrl: '/src/assets/images/stage_bg_sermon_1797347453323.jpg',
    gradientCss: 'radial-gradient(ellipse at 25% 20%, #242b35 0%, #101319 68%, #080a0d 100%)',
    scrimOpacity: 0.68,
    textColor: '#F4F5F7',
    accentColor: '#E0B96B',
    fontStyle: 'serif',
  },
  {
    id: 'theme-altar',
    name: 'Candlelit Altar',
    stageAffinity: 'Altar call',
    mediaKind: 'image',
    category: 'Featured',
    tone: 'dark',
    imageUrl: '/src/assets/images/stage_bg_altar_1797347455156.jpg',
    gradientCss: 'radial-gradient(ellipse at 50% 70%, #2c1e12 0%, #0d101b 62%, #06070c 100%)',
    scrimOpacity: 0.68,
    textColor: '#F8F4EC',
    accentColor: '#E2A84B',
    fontStyle: 'serif',
  },
  {
    id: 'theme-broadcast-clean',
    name: 'Broadcast Obsidian',
    stageAffinity: 'Announcements',
    mediaKind: 'image',
    category: 'Featured',
    tone: 'dark',
    gradientCss: 'linear-gradient(155deg, #151923 0%, #0c0f15 55%, #07090d 100%)',
    scrimOpacity: 0.25,
    textColor: '#F8FAFC',
    accentColor: '#D4A853',
    fontStyle: 'sans',
  },
];

export interface PersistedStoreData {
  serviceState: ServiceState;
  selectedProviders: Record<IntelligenceCategory, string>;
  sermon: SermonState;
  announcements: AnnouncementItem[];
  schedule: ScheduleItem[];
  dictionary: DictionaryEntry[];
  voiceCueRules: VoiceCueRule[];
  transcripts: TranscriptEntry[];
  customSongs: SongRecord[];
  customVerses: BibleVerseRecord[];
  customThemes: VisualTheme[];
  preparedSlides: PreparedSlide[];
  uploadedMedia: UploadedMediaItem[];
  autonomyDefaultVersion?: number;
  voiceCueRulesVersion?: number;
  preparedSlidePresetsVersion?: number;
}

export const DATA_DIR = process.env.GLORYFLOW_DATA_DIR
  ? path.resolve(process.env.GLORYFLOW_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'gloryflow-store.json');

export function getAllVisualThemes(store: PersistedStoreData): VisualTheme[] {
  const custom = Array.isArray(store.customThemes) ? store.customThemes : [];
  return [...VISUAL_THEMES, ...custom];
}

export function themeExists(store: PersistedStoreData, themeId: string | null | undefined): boolean {
  if (!themeId) return false;
  if (getAllVisualThemes(store).some((t) => t.id === themeId)) return true;
  return Boolean(findCatalogThemeById(themeId));
}

function createWelcomeSlide(): ProjectionSlide {
  return {
    id: 'slide-welcome-initial',
    type: 'welcome',
    title: 'Welcome to Sunday Worship Service',
    body: 'Preparing hearts in worship, the Word, and fellowship.',
    subtitle: 'GloryFlow Sanctuary · Service Gathering',
    metadataLine: 'GLORYFLOW AI MEDIA DIRECTOR',
    themeId: 'theme-worship',
    verifiedSource: 'Service Schedule',
    confidence: 1,
    timestamp: new Date().toISOString(),
  };
}

export function createInitialStoreData(): PersistedStoreData {
  const today = new Date().toISOString().slice(0, 10);
  const welcomeSlide = createWelcomeSlide();

  return {
    serviceState: {
      churchName: 'Grace Covenant Sanctuary',
      churchLogoUrl: null,
      liveLogoOverlay: {
        enabled: true,
        position: 'top-right',
        sizePx: 112,
        opacity: 0.95,
        offsetXPercent: 3.5,
        offsetYPercent: 3.5,
        animation: 'none',
        animationSpeed: 1,
        shadow: 'strong',
        glow: 'none',
        glowColor: '#D4A853',
        glowIntensity: 0.75,
        backdrop: 'none',
        showOnPreparedSlides: true,
      },
      serviceTitle: 'Sunday Celebration Service',
      currentStage: 'Pre-service preparation',
      previousStage: 'Pre-service preparation',
      probableNextStage: 'Welcome',
      activeChannel: 'Master sound mixer',
      worshipIntensity: 24,
      stageConfidence: 0.94,
      ambiguityNote: null,
      autonomyMode: 'assisted',
      engineMode: 'cloud_priority',
      targetProjectionLanguage: 'English',
      primaryTranslation: 'KJV',
      secondaryTranslation: 'WEB',
      dualTranslationEnabled: false,
      blackout: false,
      clearTextOnly: false,
      lowerThirdMode: false,
      minimumQuoteDurationSec: 12,
      autoProjectVerbatimQuotes: false,
      autoStepNavInAssisted: false,
      stageTypography: { ...DEFAULT_STAGE_TYPOGRAPHY },
      lastDisplayedScripture: null,
      activeScriptureAnchor: null,
      autoDetectTranslation: true,
      lastAutoTranslationNote: null,
      universalThemeId: null,
      autoThemeEnabled: true,
      universalThemeManualOverride: false,
      lastAutoThemePrompt: null,
      lastAutoThemeAt: null,
      backgroundMotionSpeed: 1.0,
      backgroundMotionPaused: false,
      activeListeningMode: 'auto',
      autoModeSwitchingEnabled: true,
      sermonModeManual: 'auto',
      sermonModeActive: false,
      autoModeReason: null,
      autoModeSwitchedAt: null,
      singingDetected: false,
      autoKeyPointBroadcastEnabled: true,
      keyPointBroadcastIntervalMin: 5,
      keyPointBroadcastTarget: 'live',
      lastKeyPointBroadcastAt: null,
      nextKeyPointBroadcastAt: null,
      showLiveTranscriptionOnStage: false,
      liveTranscriptionPosition: 'bottom',
      liveTranscriptionFontScale: 1,
      manualScriptureRef: null,
      recentManualScriptures: [],
      paraphraseAutoThreshold: 0.8,
      backgroundVerificationEnabled: true,
      contextualCorrectionEnabled: true,
      primaryOfflineSttModelId: '',
      secondaryOfflineSttModelId: '',
      displayFrozen: false,
      frozenSlide: null,
      frozenAt: null,
      unfreezeBehavior: 'keep_and_resume',
      latestBackgroundSlide: null,
      autoBroadcastAnnouncements: true,
      announcementBroadcastIntervalMin: 12,
      lastAnnouncementBroadcastAt: null,
      lyricSync: {
        songId: null,
        songTitle: null,
        sectionId: null,
        sectionLabel: null,
        lineIndex: 0,
        nextLineText: null,
        confidence: 0,
        repetitionCount: 0,
        leadTimeMs: 1200,
        matchedTokens: [],
        isSpontaneousOrMedley: false,
        songHistoryIds: [],
      },
      liveSlide: welcomeSlide,
      previewSlide: {
        ...welcomeSlide,
        id: 'slide-preview-initial',
        type: 'scripture',
        title: 'Psalms 100:4',
        body: 'Enter into his gates with thanksgiving, and into his courts with praise: be thankful unto him, and bless his name.',
        subtitle: 'Psalms 100:4 · KJV',
        verifiedSource: 'Verified Bible Store (KJV)',
        themeId: 'theme-scripture',
      },
      queuedSuggestions: [],
    },
    selectedProviders: {
      live_audio: 'gemini-transcribe-live-1',
      transcription: 'gemini-3.5-transcribe',
      scripture_reasoning: 'gemini-4-hydrogen',
      worship_alignment: 'gemini-4-hydrogen',
      sermon_intelligence: 'gemini-4-hydrogen',
      visual_composition: 'gemini-4-hydrogen',
    },
    sermon: {
      title: 'Faith and Obedience in Uncharted Seasons',
      speaker: 'Pastor David Adeyemi',
      date: today,
      centralTheme: 'Trusting God step by step before seeing the full picture',
      mainArgument: 'Biblical faith is proven not by emotional certainty, but by active obedience.',
      liveSummary: 'Awaiting sermon start. Ready to track teaching points, scriptures, and verbatim quotations.',
      outline: [],
      quotes: [],
      keyTakeaways: [],
      actionPoints: [],
      pastorPrayerPoints: [],
      aiSuggestedPrayers: [],
      scriptureIndex: [],
    },
    announcements: [
      {
        id: 'ann-midweek-1',
        title: 'Midweek Word & Prayer Service',
        dateText: 'This Wednesday',
        timeText: '6:00 PM',
        venue: 'Main Sanctuary & Livestream',
        organizer: 'Church Pastoral Office',
        targetGroup: 'All Members & Guests',
        summary: 'Join us this Wednesday at 6:00 PM for an evening of Scripture study and corporate prayer.',
        rawTranscript: 'Remember that Bible study is on Wednesday at 6 PM in the main sanctuary.',
        status: 'approved',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'ann-workers-2',
        title: 'Media & Choir Briefing',
        dateText: 'Today (After Service)',
        timeText: 'Immediately following Benediction',
        venue: 'Choir Gallery',
        organizer: 'Worship & Media Directorate',
        targetGroup: 'All Workers & Choristers',
        summary: 'All sanctuary workers and choir members are invited to a brief 15-minute review right after service.',
        rawTranscript: 'All workers should wait after service for a quick briefing.',
        status: 'detected',
        createdAt: new Date().toISOString(),
      },
    ],
    schedule: [
      {
        id: 'sched-1',
        order: 1,
        title: 'Opening Prayer & Call to Worship',
        stage: 'Opening prayer',
        durationMinutes: 10,
        assignee: 'Minister Grace Okafor',
        linkedScripture: 'Psalms 100:4',
        status: 'active',
      },
      {
        id: 'sched-2',
        order: 2,
        title: 'High-Energy Praise Medley (Kabiyesi O)',
        stage: 'High-energy praise',
        durationMinutes: 15,
        assignee: 'Worship Team',
        linkedSongId: 'song-kabiyesi',
        status: 'upcoming',
      },
      {
        id: 'sched-3',
        order: 3,
        title: 'Deep Worship (Way Maker / Goodness of God)',
        stage: 'Slow worship',
        durationMinutes: 15,
        assignee: 'Worship Leader & Choir',
        linkedSongId: 'song-way-maker',
        status: 'upcoming',
      },
      {
        id: 'sched-4',
        order: 4,
        title: 'Congregational Hymn (SS&S 894 — Amazing Grace)',
        stage: 'Congregational hymns',
        durationMinutes: 6,
        assignee: 'Congregation',
        linkedSongId: 'hymn-sss-894',
        status: 'upcoming',
      },
      {
        id: 'sched-5',
        order: 5,
        title: 'Sermon: Faith & Obedience',
        stage: 'Main sermon',
        durationMinutes: 40,
        assignee: 'Pastor David Adeyemi',
        linkedScripture: 'Hebrews 11:8',
        status: 'upcoming',
      },
      {
        id: 'sched-6',
        order: 6,
        title: 'Church Announcements & Benediction',
        stage: 'Announcements',
        durationMinutes: 8,
        assignee: 'Church Secretary',
        status: 'upcoming',
      },
    ],
    dictionary: [
      { id: 'dict-1', term: 'Adeyemi', pronunciationHint: 'ah-deh-YEH-mee', category: 'pastor' },
      { id: 'dict-2', term: 'Imela', pronunciationHint: 'ee-MEH-lah (Igbo: Thank You)', category: 'song_phrase' },
      { id: 'dict-3', term: 'Kabiyesi', pronunciationHint: 'kah-bee-YEH-see (Yoruba: Unquestionable King)', category: 'local_language' },
      { id: 'dict-4', term: 'Melchizedek', pronunciationHint: 'mel-KIZ-eh-dek', category: 'biblical' },
      { id: 'dict-5', term: 'Sacred Songs and Solos (SS&S)', pronunciationHint: 'S-S-and-S hymnal', category: 'church' },
    ],
    voiceCueRules: cloneDefaultVoiceCueRules(),
    transcripts: [],
    customSongs: [],
    customVerses: [],
    customThemes: [],
    preparedSlides: createBuiltInServicePresetSlides('Grace Covenant Sanctuary', null),
    uploadedMedia: [],
    autonomyDefaultVersion: 2,
    voiceCueRulesVersion: 2,
    preparedSlidePresetsVersion: 1,
  };
}

export function loadPersistedStore(): PersistedStoreData {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as PersistedStoreData;
      const initial = createInitialStoreData();
      const merged: PersistedStoreData = {
        ...initial,
        ...parsed,
        serviceState: {
          ...initial.serviceState,
          ...(parsed.serviceState || {}),
          stageTypography: {
            ...DEFAULT_STAGE_TYPOGRAPHY,
            ...(parsed.serviceState?.stageTypography || {}),
          },
        },
        voiceCueRules:
          Array.isArray(parsed.voiceCueRules) && parsed.voiceCueRules.length > 0
            ? parsed.voiceCueRules
            : cloneDefaultVoiceCueRules(),
        customThemes: Array.isArray(parsed.customThemes) ? parsed.customThemes : [],
        preparedSlides: Array.isArray(parsed.preparedSlides) ? parsed.preparedSlides : [],
        uploadedMedia: Array.isArray(parsed.uploadedMedia) ? parsed.uploadedMedia : [],
      };
      merged.serviceState.autoThemeEnabled =
        typeof parsed.serviceState?.autoThemeEnabled === 'boolean'
          ? parsed.serviceState.autoThemeEnabled
          : true;
      merged.serviceState.universalThemeManualOverride = Boolean(
        parsed.serviceState?.universalThemeManualOverride
      );
      const rawSpeed = Number(parsed.serviceState?.backgroundMotionSpeed);
      merged.serviceState.backgroundMotionSpeed = Number.isFinite(rawSpeed)
        ? Math.min(2.5, Math.max(0.25, Math.round(rawSpeed * 20) / 20))
        : 1.0;
      merged.serviceState.backgroundMotionPaused = Boolean(parsed.serviceState?.backgroundMotionPaused);
      const validModes: ListeningMode[] = ['auto', 'sermon', 'prayer', 'song', 'hymn', 'announcements'];
      const rawMode = parsed.serviceState?.activeListeningMode;
      merged.serviceState.activeListeningMode =
        rawMode && validModes.includes(rawMode) ? rawMode : 'auto';
      merged.serviceState.autoModeSwitchingEnabled =
        typeof parsed.serviceState?.autoModeSwitchingEnabled === 'boolean'
          ? parsed.serviceState.autoModeSwitchingEnabled
          : true;
      const rawSermonOverride = parsed.serviceState?.sermonModeManual;
      merged.serviceState.sermonModeManual =
        rawSermonOverride === 'on' || rawSermonOverride === 'off' ? rawSermonOverride : 'auto';
      merged.serviceState.autoDetectTranslation =
        typeof parsed.serviceState?.autoDetectTranslation === 'boolean'
          ? parsed.serviceState.autoDetectTranslation
          : true;
      merged.serviceState.activeScriptureAnchor =
        parsed.serviceState?.activeScriptureAnchor ?? null;
      merged.serviceState.lastAutoTranslationNote =
        typeof parsed.serviceState?.lastAutoTranslationNote === 'string'
          ? parsed.serviceState.lastAutoTranslationNote
          : null;
      merged.serviceState.singingDetected = false;
      if (
        merged.serviceState.activeListeningMode === 'song' &&
        merged.serviceState.autoModeReason === 'Melodic singing detected'
      ) {
        merged.serviceState.activeListeningMode = 'auto';
        merged.serviceState.autoModeReason = 'Automatic service detection';
      }
      merged.serviceState.autoKeyPointBroadcastEnabled =
        typeof parsed.serviceState?.autoKeyPointBroadcastEnabled === 'boolean'
          ? parsed.serviceState.autoKeyPointBroadcastEnabled
          : true;
      const rawKpInt = Number(parsed.serviceState?.keyPointBroadcastIntervalMin);
      merged.serviceState.keyPointBroadcastIntervalMin = Number.isFinite(rawKpInt)
        ? Math.min(10, Math.max(1, Math.round(rawKpInt)))
        : 5;
      merged.serviceState.keyPointBroadcastTarget =
        parsed.serviceState?.keyPointBroadcastTarget === 'suggestion' ? 'suggestion' : 'live';
      merged.serviceState.showLiveTranscriptionOnStage = Boolean(
        parsed.serviceState?.showLiveTranscriptionOnStage
      );
      merged.serviceState.liveTranscriptionPosition =
        parsed.serviceState?.liveTranscriptionPosition === 'top' ? 'top' : 'bottom';
      const rawCapScale = Number(parsed.serviceState?.liveTranscriptionFontScale);
      merged.serviceState.liveTranscriptionFontScale = Number.isFinite(rawCapScale)
        ? Math.min(2, Math.max(0.6, Math.round(rawCapScale * 100) / 100))
        : 1;
      merged.serviceState.manualScriptureRef =
        parsed.serviceState?.manualScriptureRef &&
        typeof parsed.serviceState.manualScriptureRef.book === 'string' &&
        Number.isFinite(Number(parsed.serviceState.manualScriptureRef.chapter)) &&
        Number.isFinite(Number(parsed.serviceState.manualScriptureRef.verseStart))
          ? parsed.serviceState.manualScriptureRef
          : null;
      merged.serviceState.recentManualScriptures = Array.isArray(
        parsed.serviceState?.recentManualScriptures
      )
        ? parsed.serviceState.recentManualScriptures
            .filter(
              (r) =>
                r &&
                typeof r.book === 'string' &&
                Number.isFinite(Number(r.chapter)) &&
                Number.isFinite(Number(r.verseStart))
            )
            .slice(0, 12)
        : [];
      const rawThreshold = Number(parsed.serviceState?.paraphraseAutoThreshold);
      merged.serviceState.paraphraseAutoThreshold =
        Number.isFinite(rawThreshold) && rawThreshold >= 0.65 && rawThreshold <= 0.95
          ? Math.round(rawThreshold * 100) / 100
          : 0.8;
      merged.serviceState.backgroundVerificationEnabled =
        parsed.serviceState?.backgroundVerificationEnabled !== false;
      merged.serviceState.contextualCorrectionEnabled =
        parsed.serviceState?.contextualCorrectionEnabled !== false;
      merged.serviceState.primaryOfflineSttModelId =
        typeof parsed.serviceState?.primaryOfflineSttModelId === 'string' &&
        parsed.serviceState.primaryOfflineSttModelId.trim() &&
        !/^(?:faster-whisper-|whisper-cpp-|vosk-lightweight|windows-os-speech)/i.test(
          parsed.serviceState.primaryOfflineSttModelId.trim()
        )
          ? parsed.serviceState.primaryOfflineSttModelId.trim()
          : '';
      merged.serviceState.secondaryOfflineSttModelId =
        typeof parsed.serviceState?.secondaryOfflineSttModelId === 'string' &&
        parsed.serviceState.secondaryOfflineSttModelId.trim() &&
        !/^(?:faster-whisper-|whisper-cpp-|vosk-lightweight|windows-os-speech)/i.test(
          parsed.serviceState.secondaryOfflineSttModelId.trim()
        )
          ? parsed.serviceState.secondaryOfflineSttModelId.trim()
          : '';
      merged.serviceState.displayFrozen = Boolean(parsed.serviceState?.displayFrozen);
      merged.serviceState.frozenSlide = parsed.serviceState?.frozenSlide ?? null;
      merged.serviceState.frozenAt = parsed.serviceState?.frozenAt ?? null;
      merged.serviceState.unfreezeBehavior =
        parsed.serviceState?.unfreezeBehavior === 'push_prepared' ||
        parsed.serviceState?.unfreezeBehavior === 'restore_latest'
          ? parsed.serviceState.unfreezeBehavior
          : 'keep_and_resume';
      merged.serviceState.latestBackgroundSlide = parsed.serviceState?.latestBackgroundSlide ?? null;
      merged.serviceState.autoBroadcastAnnouncements =
        typeof parsed.serviceState?.autoBroadcastAnnouncements === 'boolean'
          ? parsed.serviceState.autoBroadcastAnnouncements
          : true;
      const rawAnnInt = Number(parsed.serviceState?.announcementBroadcastIntervalMin);
      merged.serviceState.announcementBroadcastIntervalMin = Number.isFinite(rawAnnInt)
        ? Math.min(30, Math.max(5, Math.round(rawAnnInt)))
        : 12;
      if (merged.serviceState.universalThemeId) {
        if (!themeExists(merged, merged.serviceState.universalThemeId)) {
          merged.serviceState.universalThemeId = null;
          merged.serviceState.universalThemeManualOverride = false;
        }
      }
      if ((parsed.voiceCueRulesVersion ?? 1) < 2) {
        const defaults = cloneDefaultVoiceCueRules();
        const existingIds = new Set(merged.voiceCueRules.map((r) => r.id));
        const toAdd = defaults.filter((d) => !existingIds.has(d.id));
        if (toAdd.length > 0) {
          merged.voiceCueRules = [...merged.voiceCueRules, ...toAdd];
        }
        merged.voiceCueRulesVersion = 2;
        savePersistedStore(merged);
      }
      if ((parsed.autonomyDefaultVersion ?? 0) < 2) {
        merged.serviceState = {
          ...merged.serviceState,
          autonomyMode: 'assisted',
        };
        merged.autonomyDefaultVersion = 2;
        savePersistedStore(merged);
      }
      if ((parsed.preparedSlidePresetsVersion ?? 0) < 1) {
        const defaults = createBuiltInServicePresetSlides(
          merged.serviceState.churchName,
          merged.serviceState.churchLogoUrl
        );
        const existingPresetKeys = new Set(
          merged.preparedSlides.map((s) => s.presetKey || s.name.trim().toLowerCase())
        );
        const missing = defaults.filter(
          (d) =>
            !existingPresetKeys.has(d.presetKey || '') &&
            !existingPresetKeys.has(d.name.trim().toLowerCase())
        );
        if (missing.length > 0) {
          merged.preparedSlides = [...merged.preparedSlides, ...missing].map((s, idx) => ({
            ...s,
            order: idx,
          }));
        }
        merged.preparedSlidePresetsVersion = 1;
        savePersistedStore(merged);
      }
      return merged;
    }
  } catch (err) {
    console.warn('Could not read persisted store, initializing fresh store:', err);
  }
  const initial = createInitialStoreData();
  savePersistedStore(initial);
  return initial;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistInFlight = false;
let persistDirty = false;
let latestPersistData: PersistedStoreData | null = null;
let exitHooksInstalled = false;

async function writeStoreAtomicAsync(snapshot: string): Promise<void> {
  await fs.promises.mkdir(DATA_DIR, { recursive: true });
  const tmpPath = `${STORE_PATH}.tmp`;
  await fs.promises.writeFile(tmpPath, snapshot, 'utf-8');
  try {
    await fs.promises.rename(tmpPath, STORE_PATH);
  } catch {
    // Windows NTFS can occasionally deny rename while antivirus inspects; fall back safely
    await fs.promises.writeFile(STORE_PATH, snapshot, 'utf-8');
    await fs.promises.unlink(tmpPath).catch(() => {});
  }
}

async function pumpPersistQueue(): Promise<void> {
  if (persistInFlight || !persistDirty || !latestPersistData) return;
  persistInFlight = true;
  while (persistDirty && latestPersistData) {
    persistDirty = false;
    const dataToWrite = latestPersistData;
    try {
      const json = JSON.stringify(dataToWrite);
      await writeStoreAtomicAsync(json);
    } catch (err) {
      console.error('Failed to persist store:', err);
    }
  }
  persistInFlight = false;
}

export function flushPersistedStoreSync(): void {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (!latestPersistData) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(latestPersistData), 'utf-8');
    try {
      fs.renameSync(tmpPath, STORE_PATH);
    } catch {
      fs.writeFileSync(STORE_PATH, JSON.stringify(latestPersistData), 'utf-8');
      try { fs.unlinkSync(tmpPath); } catch {}
    }
    persistDirty = false;
  } catch (err) {
    console.error('Failed to flush store on exit:', err);
  }
}

function ensureExitHooks() {
  if (exitHooksInstalled) return;
  exitHooksInstalled = true;
  process.once('beforeExit', () => {
    if (persistDirty) flushPersistedStoreSync();
  });
  process.once('SIGINT', () => {
    if (persistDirty) flushPersistedStoreSync();
    process.exit(0);
  });
  process.once('SIGTERM', () => {
    if (persistDirty) flushPersistedStoreSync();
    process.exit(0);
  });
}

export function savePersistedStore(data: PersistedStoreData, immediate = false) {
  ensureExitHooks();
  latestPersistData = data;
  persistDirty = true;

  if (immediate) {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    void pumpPersistQueue();
    return;
  }

  // Coalesce bursts (transcript chunks, button clicks, live-tick updates) so disk I/O never blocks Express routes
  if (!persistTimer) {
    persistTimer = setTimeout(() => {
      persistTimer = null;
      void pumpPersistQueue();
    }, 250);
  }
}
