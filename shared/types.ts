export type ServiceStage =
  | 'Pre-service preparation'
  | 'Welcome'
  | 'Opening prayer'
  | 'High-energy praise'
  | 'Slow worship'
  | 'Congregational hymns'
  | 'Choir ministration'
  | 'Scripture reading'
  | 'Testimonies'
  | 'Sermon introduction'
  | 'Main sermon'
  | 'Teaching session'
  | 'Altar call'
  | 'Intercessory prayer'
  | 'Offering'
  | 'Thanksgiving'
  | 'Communion'
  | 'Announcements'
  | 'Benediction'
  | 'Closing';

export type AudioChannelRole =
  | 'Pastor'
  | 'Worship leader'
  | 'Choir'
  | 'Announcer'
  | 'Instruments'
  | 'Congregational microphone'
  | 'Master sound mixer';

export type AIEngineMode =
  | 'cloud_priority'
  | 'maximum_accuracy'
  | 'balanced'
  | 'economy'
  | 'offline';

export type AutonomyMode = 'autonomous' | 'assisted' | 'manual';

export type IntelligenceCategory =
  | 'live_audio'
  | 'transcription'
  | 'scripture_reasoning'
  | 'worship_alignment'
  | 'sermon_intelligence'
  | 'visual_composition';

export interface ProviderModelOption {
  id: string;
  provider:
    | 'Google AI'
    | 'Hugging Face (Open Source)'
    | 'OpenAI'
    | 'Deepgram'
    | 'AssemblyAI'
    | 'Azure AI Speech'
    | 'Open-Source Local (Ollama)'
    | 'Open-Source Local (SD / SVG)'
    | 'Local Fallback';
  modelId: string;
  label: string;
  categories: IntelligenceCategory[];
  requiresOnline: boolean;
  configured: boolean;
  latencyClass: 'ultra-low' | 'low' | 'standard';
}

export interface VisualTheme {
  id: string;
  name: string;
  stageAffinity: string;
  imageUrl?: string;
  gradientCss: string;
  scrimOpacity: number;
  textColor: string;
  accentColor: string;
  fontStyle: 'sans' | 'serif';
}

export type SlideType =
  | 'blank'
  | 'welcome'
  | 'lyric'
  | 'hymn'
  | 'scripture'
  | 'quotation'
  | 'key_point'
  | 'announcement'
  | 'sermon_recap'
  | 'lower_third';

export interface ProjectionSlide {
  id: string;
  type: SlideType;
  title: string;
  body: string;
  secondaryBody?: string; // e.g. parallel translation or bilingual subtitle
  subtitle?: string; // e.g. reference, section label, speaker name
  nextLinePreview?: string; // predictive next-line cue for lyrics/stage confidence
  metadataLine?: string; // church name, sermon title, hymnal edition
  themeId: string;
  customSvgBackdrop?: string;
  isVerbatimQuote?: boolean;
  verifiedSource?: string;
  confidence?: number;
  timestamp: string;
}

export interface BibleVerseRecord {
  translation: string;
  book: string;
  chapter: number;
  verse: number;
  text: string;
}

export interface SongSection {
  id: string;
  label: string; // e.g. "Verse 1", "Chorus", "Bridge", "Refrain", "Stanza 1"
  type: 'verse' | 'chorus' | 'bridge' | 'pre_chorus' | 'refrain' | 'tag' | 'stanza';
  lines: string[];
}

export interface SongRecord {
  id: string;
  title: string;
  artistOrAuthor: string;
  category: 'contemporary' | 'hymn' | 'nigerian_praise' | 'african_worship' | 'choir' | 'chorus';
  language: string;
  hymnalEdition?: string;
  hymnNumber?: number;
  tune?: string;
  meter?: string;
  tempoBpm?: number;
  openingLine: string;
  copyright: string;
  source: string;
  defaultArrangement: string[];
  sections: SongSection[];
}

export interface TranscriptEntry {
  id: string;
  timestamp: string;
  channel: AudioChannelRole;
  language: string;
  text: string;
  isFinal: boolean;
  detectedIntent?: string;
}

export interface SermonQuoteItem {
  id: string;
  contentType: 'verbatim' | 'key_point' | 'ai_summary';
  text: string;
  speaker: string;
  sermonTitle: string;
  associatedScripture?: string;
  confidence: number;
  status: 'pending' | 'approved' | 'projected' | 'dismissed';
  timestamp: string;
}

export interface SermonOutlinePoint {
  id: string;
  title: string;
  subpoints: string[];
  scriptures: string[];
  illustrations: string[];
}

export interface SermonState {
  title: string;
  speaker: string;
  date: string;
  centralTheme: string;
  mainArgument: string;
  liveSummary: string;
  outline: SermonOutlinePoint[];
  quotes: SermonQuoteItem[];
  keyTakeaways: string[];
  actionPoints: string[];
  pastorPrayerPoints: string[];
  aiSuggestedPrayers: string[];
  scriptureIndex: Array<{ reference: string; translation: string; context: string; timestamp: string }>;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  dateText: string;
  timeText: string;
  venue: string;
  organizer: string;
  targetGroup: string;
  registrationDeadline?: string;
  summary: string;
  rawTranscript: string;
  status: 'detected' | 'approved' | 'projected' | 'archived';
  createdAt: string;
}

export interface ScheduleItem {
  id: string;
  order: number;
  title: string;
  stage: ServiceStage;
  durationMinutes: number;
  assignee: string;
  linkedSongId?: string;
  linkedScripture?: string;
  status: 'upcoming' | 'active' | 'completed';
  notes?: string;
}

export interface DictionaryEntry {
  id: string;
  term: string;
  pronunciationHint: string;
  category: 'biblical' | 'pastor' | 'church' | 'song_phrase' | 'local_language';
}

export interface LyricSyncState {
  songId: string | null;
  songTitle: string | null;
  sectionId: string | null;
  sectionLabel: string | null;
  lineIndex: number;
  nextLineText: string | null;
  confidence: number;
  repetitionCount: number;
  leadTimeMs: number;
  matchedTokens: string[];
  isSpontaneousOrMedley: boolean;
  songHistoryIds: string[];
}

export interface StageTypographySettings {
  fontSizeMode: 'auto' | 'custom';
  fontSizeScale: number;
  customFontSizePx: number;
  fontWeight: 'semibold' | 'bold' | 'extrabold';
  fontFamily: 'auto' | 'sans' | 'serif';
  textAlign: 'center' | 'left';
  textTransform: 'none' | 'uppercase';
  textShadow: 'none' | 'soft' | 'strong';
  lineHeight: number;
  referenceScale: number;
  paddingPercent: number;
  showTopHeader: boolean;
  autoOpenOnExternalDisplay: boolean;
  preferredDisplayId: string | null;
}

export type VoiceCueAction =
  | 'scripture_next_verse'
  | 'scripture_prev_verse'
  | 'scripture_next_chapter'
  | 'scripture_prev_chapter'
  | 'scripture_restore_last'
  | 'scripture_prev_passage'
  | 'hymn_next_section'
  | 'hymn_prev_section'
  | 'hymn_chorus'
  | 'hymn_bridge'
  | 'hymn_first_section'
  | 'hymn_last_section'
  | 'stage_clear_text'
  | 'stage_blackout'
  | 'stage_restore'
  | 'stage_toggle_lower_third'
  | 'stage_toggle_dual_bible'
  | 'scripture_switch_translation';

export type VoiceCueCategory = 'scripture' | 'sermon' | 'worship' | 'projection';

export interface VoiceCueRule {
  id: string;
  label: string;
  phrases: string[];
  action: VoiceCueAction;
  category: VoiceCueCategory;
  description: string;
  enabled: boolean;
  standaloneOnly?: boolean;
  builtIn?: boolean;
}

export interface ScriptureRefSnapshot {
  book: string;
  chapter: number;
  verse: number;
  translation: string;
  timestamp: string;
}

export interface DesktopDisplayInfo {
  id: string;
  label: string;
  width: number;
  height: number;
  x: number;
  y: number;
  isPrimary: boolean;
  internal?: boolean;
}

export interface DesktopDisplaySnapshot {
  displays: DesktopDisplayInfo[];
  stageOpen: boolean;
  stageDisplayId: string | null;
  autoOpenStage: boolean;
  preferredDisplayId: string | null;
}

export type LocalAiTool = 'ollama' | 'stableDiffusion';

export interface LocalAiUploadedFile {
  name: string;
  sizeBytes: number;
  updatedAt: string;
  ext: string;
}

export interface DesktopLocalAiConfig {
  ollamaPath: string | null;
  ollamaUrl: string;
  ollamaModel: string;
  sdPath: string | null;
  sdLauncherPath: string | null;
  sdUrl: string;
  comfyUiUrl: string;
  importedOllamaModels: Array<{ name: string; filePath: string; modelName?: string; importedAt: string }>;
  importedSdModels: Array<{ name: string; filePath: string; importedAt: string }>;
}

export interface ServiceState {
  churchName: string;
  serviceTitle: string;
  currentStage: ServiceStage;
  previousStage: ServiceStage;
  probableNextStage: ServiceStage;
  activeChannel: AudioChannelRole;
  worshipIntensity: number; // 0 to 100
  stageConfidence: number; // 0 to 1
  ambiguityNote: string | null;
  autonomyMode: AutonomyMode;
  engineMode: AIEngineMode;
  targetProjectionLanguage: string;
  primaryTranslation: string;
  secondaryTranslation?: string;
  dualTranslationEnabled: boolean;
  blackout: boolean;
  clearTextOnly: boolean;
  lowerThirdMode: boolean;
  minimumQuoteDurationSec: number;
  autoProjectVerbatimQuotes: boolean;
  autoStepNavInAssisted?: boolean;
  stageTypography?: StageTypographySettings;
  lastDisplayedScripture?: ScriptureRefSnapshot | null;
  lyricSync: LyricSyncState;
  liveSlide: ProjectionSlide;
  previewSlide: ProjectionSlide;
  queuedSuggestions: ProjectionSlide[];
}

export interface BibleTranslationCatalogItem {
  code: string;
  name: string;
  language: string;
  cachedVerseCount: number;
  isPublicDomainAutoFetch: boolean;
}

export interface DirectorBootstrapPayload {
  serviceState: ServiceState;
  providers: ProviderModelOption[];
  selectedProviders: Record<IntelligenceCategory, string>;
  visualThemes: VisualTheme[];
  songs: SongRecord[];
  totalSongCount: number;
  hymnalEditions: Array<{ name: string; count: number }>;
  bibleTranslations: string[];
  bibleCatalog: BibleTranslationCatalogItem[];
  bibleBooks: string[];
  sermon: SermonState;
  announcements: AnnouncementItem[];
  schedule: ScheduleItem[];
  dictionary: DictionaryEntry[];
  voiceCueRules: VoiceCueRule[];
  transcripts: TranscriptEntry[];
}
