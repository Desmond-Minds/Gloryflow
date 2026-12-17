import type { DesktopDisplaySnapshot } from '../shared/types.ts';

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
}

declare global {
  interface Window {
    gloryflowDesktop?: GloryflowDesktopBridge;
  }
}

export {};
