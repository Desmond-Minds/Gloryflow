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
  startOsSpeech?: () => Promise<{ ok: boolean; error?: string }>;
  stopOsSpeech?: () => Promise<{ ok: boolean }>;
  onOsSpeechEvent?: (
    cb: (event: { type: 'connected' | 'interim' | 'final' | 'error'; text?: string; message?: string; recognizer?: string }) => void
  ) => () => void;
}

declare global {
  interface Window {
    gloryflowDesktop?: GloryflowDesktopBridge;
  }
}

export {};
