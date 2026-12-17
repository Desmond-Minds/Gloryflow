import { Monitor, MonitorOff, RotateCcw, Type } from 'lucide-react';
import type { DesktopDisplaySnapshot, StageTypographySettings } from '../../shared/types.ts';
import { DEFAULT_STAGE_TYPOGRAPHY } from './StageCanvas.tsx';

interface StageDisplaySettingsCardProps {
  typography?: StageTypographySettings;
  isDesktopApp: boolean;
  displaySnapshot: DesktopDisplaySnapshot | null;
  onUpdateTypography: (patch: Partial<StageTypographySettings>) => Promise<void>;
  onOpenStageWindow: (displayId?: string | null) => void;
  onCloseStageWindow: () => void;
  onRefreshDisplays: () => void;
}

export function StageDisplaySettingsCard({
  typography,
  isDesktopApp,
  displaySnapshot,
  onUpdateTypography,
  onOpenStageWindow,
  onCloseStageWindow,
  onRefreshDisplays,
}: StageDisplaySettingsCardProps) {
  const typo: StageTypographySettings = {
    ...DEFAULT_STAGE_TYPOGRAPHY,
    ...(typography || {}),
  };

  const externalDisplays = (displaySnapshot?.displays || []).filter((d) => !d.isPrimary);

  return (
    <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-5">
      {/* Part 1: EasyWorship-Style HDMI / External Display Auto-Detect */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
              <Monitor className="w-4 h-4 text-[#D4A853]" />
              Stage Output Screen &amp; HDMI Auto-Detect
            </h3>
            <p className="text-xs text-neutral-400 mt-0.5">
              Automatically opens only the clean fullscreen Stage Output on an external projector or HDMI screen the moment you plug it in, while keeping the director console on your laptop.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {isDesktopApp && (
              <button
                type="button"
                onClick={onRefreshDisplays}
                className="px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/15 text-[11px] text-neutral-200"
              >
                Scan Screens
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenStageWindow(typo.preferredDisplayId)}
              className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[11px] font-semibold inline-flex items-center gap-1"
            >
              <Monitor className="w-3.5 h-3.5" />
              {displaySnapshot?.stageOpen ? 'Re-Send to Projector' : 'Open Stage Output'}
            </button>
            {displaySnapshot?.stageOpen && (
              <button
                type="button"
                onClick={onCloseStageWindow}
                className="px-2.5 py-1.5 rounded bg-white/10 hover:bg-red-500/20 text-[11px] text-neutral-200 inline-flex items-center gap-1"
              >
                <MonitorOff className="w-3.5 h-3.5" />
                Close
              </button>
            )}
          </div>
        </div>

        <div className="bg-[#0B0D11] border border-white/10 rounded-md p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-neutral-200 cursor-pointer">
              <input
                type="checkbox"
                checked={typo.autoOpenOnExternalDisplay}
                onChange={(e) =>
                  void onUpdateTypography({ autoOpenOnExternalDisplay: e.target.checked })
                }
                className="accent-[#D4A853]"
              />
              Auto-open fullscreen Stage Output when HDMI / external screen is plugged in
            </label>
            <span className="text-[11px] font-medium text-neutral-400">
              {isDesktopApp
                ? externalDisplays.length > 0
                  ? displaySnapshot?.stageOpen
                    ? `Live on ${externalDisplays.length} external screen`
                    : `${externalDisplays.length} external screen detected`
                  : '1 screen detected (waiting for HDMI)'
                : 'Full HDMI auto-plug activates in the Windows .exe app'}
            </span>
          </div>

          {isDesktopApp && displaySnapshot && displaySnapshot.displays.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/8">
              <span className="text-[11px] text-neutral-400">Target Output Display:</span>
              <select
                value={typo.preferredDisplayId || ''}
                onChange={(e) =>
                  void onUpdateTypography({ preferredDisplayId: e.target.value || null })
                }
                className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1 text-[11px] text-white"
              >
                <option value="">Auto (External / HDMI Screen)</option>
                {displaySnapshot.displays.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label} — {d.width}×{d.height} {d.isPrimary ? '(Primary)' : ''}
                  </option>
                ))}
              </select>
              <span className="text-[10px] text-neutral-500">
                Set Windows Display Mode to &ldquo;Extend&rdquo; (Win + P) so only the stage output appears on HDMI.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Part 2: Editable Stage Output Typography (Full-Screen Bold) */}
      <div className="space-y-3 pt-4 border-t border-white/10">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-white inline-flex items-center gap-2">
            <Type className="w-4 h-4 text-[#D4A853]" />
            Stage Output Text Size &amp; Boldness
          </h4>
          <button
            type="button"
            onClick={() =>
              void onUpdateTypography({
                fontSizeMode: DEFAULT_STAGE_TYPOGRAPHY.fontSizeMode,
                fontSizeScale: DEFAULT_STAGE_TYPOGRAPHY.fontSizeScale,
                customFontSizePx: DEFAULT_STAGE_TYPOGRAPHY.customFontSizePx,
                fontWeight: DEFAULT_STAGE_TYPOGRAPHY.fontWeight,
                fontFamily: DEFAULT_STAGE_TYPOGRAPHY.fontFamily,
                textAlign: DEFAULT_STAGE_TYPOGRAPHY.textAlign,
                textTransform: DEFAULT_STAGE_TYPOGRAPHY.textTransform,
                textShadow: DEFAULT_STAGE_TYPOGRAPHY.textShadow,
                lineHeight: DEFAULT_STAGE_TYPOGRAPHY.lineHeight,
                referenceScale: DEFAULT_STAGE_TYPOGRAPHY.referenceScale,
                paddingPercent: DEFAULT_STAGE_TYPOGRAPHY.paddingPercent,
                showTopHeader: DEFAULT_STAGE_TYPOGRAPHY.showTopHeader,
              })
            }
            className="text-[11px] text-neutral-400 hover:text-white inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" /> Reset Text
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400">Sizing Mode</span>
            <select
              value={typo.fontSizeMode}
              onChange={(e) =>
                void onUpdateTypography({ fontSizeMode: e.target.value as 'auto' | 'custom' })
              }
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
            >
              <option value="auto">Auto-Fit Full Screen (Recommended)</option>
              <option value="custom">Custom Fixed Size (1080p scale)</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400">Font Style</span>
            <select
              value={typo.fontFamily}
              onChange={(e) =>
                void onUpdateTypography({
                  fontFamily: e.target.value as StageTypographySettings['fontFamily'],
                })
              }
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
            >
              <option value="sans">Bold Sans (EasyWorship Clarity)</option>
              <option value="serif">Classic Serif (Cormorant)</option>
              <option value="auto">Match Slide Theme</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400">Boldness</span>
            <select
              value={typo.fontWeight}
              onChange={(e) =>
                void onUpdateTypography({
                  fontWeight: e.target.value as StageTypographySettings['fontWeight'],
                })
              }
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
            >
              <option value="extrabold">Extra Bold (Maximum Punch)</option>
              <option value="bold">Bold (Recommended)</option>
              <option value="semibold">Semi-Bold</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400 flex justify-between">
              <span>{typo.fontSizeMode === 'auto' ? 'Auto-Fit Max Scale' : 'Fixed Size (at 1080p)'}</span>
              <span className="font-mono-tabular text-[#D4A853]">
                {typo.fontSizeMode === 'auto'
                  ? `${Math.round(typo.fontSizeScale * 100)}%`
                  : `${Math.round(typo.customFontSizePx)}px`}
              </span>
            </span>
            {typo.fontSizeMode === 'auto' ? (
              <input
                type="range"
                min={60}
                max={160}
                step={5}
                value={Math.round(typo.fontSizeScale * 100)}
                onChange={(e) =>
                  void onUpdateTypography({ fontSizeScale: Number(e.target.value) / 100 })
                }
                className="w-full accent-[#D4A853]"
              />
            ) : (
              <input
                type="range"
                min={36}
                max={160}
                step={2}
                value={Math.round(typo.customFontSizePx)}
                onChange={(e) =>
                  void onUpdateTypography({ customFontSizePx: Number(e.target.value) })
                }
                className="w-full accent-[#D4A853]"
              />
            )}
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400 flex justify-between">
              <span>Line Spacing</span>
              <span className="font-mono-tabular text-neutral-300">{typo.lineHeight.toFixed(2)}</span>
            </span>
            <input
              type="range"
              min={102}
              max={155}
              step={2}
              value={Math.round(typo.lineHeight * 100)}
              onChange={(e) =>
                void onUpdateTypography({ lineHeight: Number(e.target.value) / 100 })
              }
              className="w-full accent-[#D4A853]"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400 flex justify-between">
              <span>Reference / Label Size</span>
              <span className="font-mono-tabular text-neutral-300">
                {Math.round(typo.referenceScale * 100)}%
              </span>
            </span>
            <input
              type="range"
              min={70}
              max={160}
              step={5}
              value={Math.round(typo.referenceScale * 100)}
              onChange={(e) =>
                void onUpdateTypography({ referenceScale: Number(e.target.value) / 100 })
              }
              className="w-full accent-[#D4A853]"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400">Text Case</span>
            <select
              value={typo.textTransform}
              onChange={(e) =>
                void onUpdateTypography({ textTransform: e.target.value as 'none' | 'uppercase' })
              }
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
            >
              <option value="none">Normal Case</option>
              <option value="uppercase">ALL CAPS</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400">Alignment</span>
            <select
              value={typo.textAlign}
              onChange={(e) =>
                void onUpdateTypography({ textAlign: e.target.value as 'center' | 'left' })
              }
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
            >
              <option value="center">Centered</option>
              <option value="left">Left Aligned</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400">Shadow / Contrast</span>
            <select
              value={typo.textShadow}
              onChange={(e) =>
                void onUpdateTypography({
                  textShadow: e.target.value as StageTypographySettings['textShadow'],
                })
              }
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
            >
              <option value="strong">Strong Broadcast Shadow</option>
              <option value="soft">Soft Shadow</option>
              <option value="none">None</option>
            </select>
          </label>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
          <input
            type="checkbox"
            checked={typo.showTopHeader}
            onChange={(e) => void onUpdateTypography({ showTopHeader: e.target.checked })}
            className="accent-[#D4A853]"
          />
          Show top reference / metadata bar on stage output
        </label>
      </div>
    </section>
  );
}
