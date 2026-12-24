import type { DesktopDisplaySnapshot, DesktopLocalAiConfig, LocalAiTool } from '../shared/types.ts';

export interface LocalAiActionResult {
  ok: boolean;
  message?: string;
  error?: string;
  config?: DesktopLocalAiConfig;
  path?: string;
  paths?: string[];
  modelName?: string;
}

export interface DesktopAudioSource {
  id: string;
  name: string;
  type: 'screen' | 'window';
  thumbnail: string;
  appIcon?: string;
}

export interface DesktopUpdateState {
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'up_to_date'
    | 'downloading'
    | 'verifying'
    | 'installing'
    | 'offline'
    | 'error';
  currentVersion: string;
  currentBuildNumber: number;
  latestVersion: string | null;
  latestBuildNumber: number | null;
  releaseTag: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  releaseUrl: string | null;
  repo: string;
  hasGithubToken: boolean;
  progressPercent: number;
  downloadedMB: number;
  totalMB: number;
  currentFile: string | null;
  message: string;
  error: string | null;
  lastCheckedAt: string | null;
}

export interface GloryflowDesktopBridge {
  isDesktop: boolean;
  openEnvFile: () => Promise<{ ok: boolean; path?: string; error?: string }>;
  openEnvFolder: () => Promise<{ ok: boolean; path?: string }>;
  getDisplays?: () => Promise<DesktopDisplaySnapshot>;
  openStageWindow?: (
    displayId?: string | null,
    allowPrimaryFallback?: boolean
  ) => Promise<{ ok: boolean; reason?: string; snapshot?: DesktopDisplaySnapshot }>;
  closeStageWindow?: () => Promise<{ ok: boolean; snapshot?: DesktopDisplaySnapshot }>;
  setDisplayConfig?: (patch: {
    autoOpenStage?: boolean;
    preferredDisplayId?: string | null;
  }) => Promise<{ ok: boolean; snapshot?: DesktopDisplaySnapshot }>;
  onDisplaysChanged?: (cb: (snapshot: DesktopDisplaySnapshot) => void) => () => void;
  getPathForFile?: (file: File) => string;
  getLocalAiConfig?: () => Promise<DesktopLocalAiConfig>;
  selectLocalAiPath?: (
    tool: LocalAiTool,
    mode?: 'file' | 'folder'
  ) => Promise<{ ok: boolean; canceled?: boolean; paths?: string[]; error?: string }>;
  importLocalAiPath?: (tool: LocalAiTool, filePath: string) => Promise<LocalAiActionResult>;
  launchLocalAi?: (tool: LocalAiTool) => Promise<LocalAiActionResult>;
  openLocalAiFolder?: (tool: LocalAiTool) => Promise<LocalAiActionResult>;
  saveLocalAiConfig?: (
    patch: Partial<Pick<DesktopLocalAiConfig, 'ollamaUrl' | 'ollamaModel' | 'sdUrl' | 'comfyUiUrl'>>
  ) => Promise<LocalAiActionResult>;
  removeLocalAiModel?: (tool: LocalAiTool, filePath: string) => Promise<LocalAiActionResult>;
  selectOfflineModelPath?: (
    mode?: 'file' | 'folder'
  ) => Promise<{ ok: boolean; canceled?: boolean; paths?: string[]; error?: string }>;
  importOfflineModelPath?: (
    modelId: string,
    filePaths: string[]
  ) => Promise<{ ok: boolean; message?: string; error?: string; targetDir?: string; copiedCount?: number }>;
  openOfflineModelsFolder?: (
    modelId?: string
  ) => Promise<{ ok: boolean; path?: string; error?: string }>;
  restartWhisperSidecar?: (preferredModelId?: string) => Promise<{ ok: boolean; message?: string; error?: string }>;
  startOsSpeech?: () => Promise<{ ok: boolean; error?: string }>;
  stopOsSpeech?: () => Promise<{ ok: boolean }>;
  onOsSpeechEvent?: (
    cb: (event: { type: 'connected' | 'interim' | 'final' | 'error'; text?: string; message?: string; recognizer?: string }) => void
  ) => () => void;
  getDesktopAudioSources?: () => Promise<{
    ok: boolean;
    platform?: string;
    sources?: DesktopAudioSource[];
    error?: string;
  }>;
  selectDesktopAudioSource?: (payload: {
    sourceId: string;
    sourceName: string;
    sourceType: 'screen' | 'window';
  }) => Promise<{ ok: boolean; error?: string }>;
  getUpdateState?: () => Promise<DesktopUpdateState>;
  checkForUpdates?: (opts?: { silent?: boolean }) => Promise<DesktopUpdateState>;
  installUpdate?: () => Promise<DesktopUpdateState>;
  saveUpdaterConfig?: (patch: {
    repoOverride?: string;
    githubToken?: string;
  }) => Promise<{ ok: boolean; error?: string; state?: DesktopUpdateState }>;
  onUpdateState?: (cb: (state: DesktopUpdateState) => void) => () => void;
}

declare global {
  interface Window {
    gloryflowDesktop?: GloryflowDesktopBridge;
  }
}

export {};
