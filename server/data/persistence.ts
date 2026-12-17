import fs from 'fs';
import path from 'path';
import type {
  AnnouncementItem,
  BibleVerseRecord,
  DictionaryEntry,
  IntelligenceCategory,
  ProjectionSlide,
  ScheduleItem,
  SermonState,
  ServiceState,
  SongRecord,
  StageTypographySettings,
  TranscriptEntry,
  VisualTheme,
  VoiceCueRule,
} from '../../shared/types.ts';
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
  autonomyDefaultVersion?: number;
  voiceCueRulesVersion?: number;
}

const DATA_DIR = process.env.GLORYFLOW_DATA_DIR
  ? path.resolve(process.env.GLORYFLOW_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'gloryflow-store.json');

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
      live_audio: 'gemini-3.5-transcribe-live',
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
        title: 'Congregational Hymn (SS&S 120 — Amazing Grace)',
        stage: 'Congregational hymns',
        durationMinutes: 6,
        assignee: 'Congregation',
        linkedSongId: 'hymn-sss-120',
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
    autonomyDefaultVersion: 2,
    voiceCueRulesVersion: 2,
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
      };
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
      return merged;
    }
  } catch (err) {
    console.warn('Could not read persisted store, initializing fresh store:', err);
  }
  const initial = createInitialStoreData();
  savePersistedStore(initial);
  return initial;
}

export function savePersistedStore(data: PersistedStoreData) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist store:', err);
  }
}
