import { useRef, useState } from 'react';
import {
  ChevronDown,
  Eye,
  EyeOff,
  Loader2,
  RotateCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { DEFAULT_LIVE_LOGO_OVERLAY } from '../../shared/slideUtils.ts';
import type {
  LiveLogoAnimation,
  LiveLogoBackdrop,
  LiveLogoGlow,
  LiveLogoOverlayConfig,
  LiveLogoPosition,
  LiveLogoShadow,
  UploadedMediaItem,
} from '../../shared/types.ts';
import { usePanelCollapse } from './WorkspaceTileBoard.tsx';

interface LiveLogoStudioPanelProps {
  churchLogoUrl?: string | null;
  liveLogoOverlay?: LiveLogoOverlayConfig | null;
  uploadedMedia: UploadedMediaItem[];
  onUploadLogo: (file: File) => Promise<void>;
  onSelectLogoUrl: (url: string | null) => Promise<void>;
  onUpdateOverlay: (patch: Partial<LiveLogoOverlayConfig>) => Promise<void>;
  compact?: boolean;
  panelId?: string;
  defaultCollapsed?: boolean;
  /** Hide the internal header/chevron when rendered inside its own WorkspaceTileBoard tile. */
  hideHeader?: boolean;
}

const POSITION_OPTIONS: Array<{ id: LiveLogoPosition; label: string }> = [
  { id: 'top-left', label: 'Top Left' },
  { id: 'top-center', label: 'Top Center' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'bottom-center', label: 'Bottom Center' },
  { id: 'bottom-right', label: 'Bottom Right' },
];

const ANIMATION_OPTIONS: Array<{ id: LiveLogoAnimation; label: string }> = [
  { id: 'none', label: 'Still' },
  { id: 'rotate', label: 'Rotate' },
  { id: 'spin3d', label: '3D Spin' },
  { id: 'pulse', label: 'Pulse' },
];

const SHADOW_OPTIONS: Array<{ id: LiveLogoShadow; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'soft', label: 'Soft' },
  { id: 'strong', label: 'Strong' },
];

const GLOW_OPTIONS: Array<{ id: LiveLogoGlow; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'gold', label: 'Gold' },
  { id: 'white', label: 'White' },
  { id: 'custom', label: 'Custom' },
];

const BACKDROP_OPTIONS: Array<{ id: LiveLogoBackdrop; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'glass', label: 'Glass' },
  { id: 'circle', label: 'Circle' },
];

export function LiveLogoStudioPanel({
  churchLogoUrl,
  liveLogoOverlay,
  uploadedMedia,
  onUploadLogo,
  onSelectLogoUrl,
  onUpdateOverlay,
  compact = false,
  panelId = 'persistent-live-output-logo',
  defaultCollapsed = false,
  hideHeader = false,
}: LiveLogoStudioPanelProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [internalCollapsed, toggleCollapsed] = usePanelCollapse(panelId, defaultCollapsed);
  const collapsed = hideHeader ? false : internalCollapsed;

  const cfg: LiveLogoOverlayConfig = {
    ...DEFAULT_LIVE_LOGO_OVERLAY,
    ...(liveLogoOverlay || {}),
  };

  const logoLibrary = uploadedMedia.filter((m) => m.category === 'logo');

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      await onUploadLogo(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Logo upload failed');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className={`${collapsed ? '' : 'space-y-3'} ${compact ? 'text-[11px]' : 'text-xs'}`}>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleFileChange(e.target.files?.[0])}
      />

      {/* Header, Master On/Off Switch & Collapsible Chevron (hidden when hosted in its own tile) */}
      {!hideHeader && (
        <div
          className={`flex items-center justify-between gap-2 ${
            collapsed ? '' : 'pb-2 border-b border-white/10'
          }`}
        >
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            className="min-w-0 flex-1 text-left group focus:outline-none"
            title={collapsed ? 'Expand Persistent Live Output Logo controls' : 'Collapse Persistent Live Output Logo controls'}
          >
            <div className="flex items-center gap-1.5 font-semibold text-white group-hover:text-[#F3D28B] transition-colors">
              <Sparkles className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
              <span className="truncate">Persistent Live Output Logo</span>
              {collapsed && churchLogoUrl && (
                <img
                  src={churchLogoUrl}
                  alt="Active church logo"
                  className="w-4 h-4 object-contain rounded-sm bg-black/50 p-0.5 border border-white/10 shrink-0"
                />
              )}
            </div>
            {!collapsed && (
              <p className="text-[10px] text-neutral-400 mt-0.5">
                Stays on top of every live slide until disabled. PNG or any image format.
              </p>
            )}
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void onUpdateOverlay({ enabled: !cfg.enabled })}
              className={`shrink-0 px-2.5 py-1 rounded-md font-semibold flex items-center gap-1.5 border transition-colors ${
                cfg.enabled
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  : 'bg-white/5 border-white/15 text-neutral-400 hover:text-white'
              }`}
            >
              {cfg.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              {cfg.enabled ? 'On Screen' : 'Disabled'}
            </button>
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Expand Persistent Live Output Logo' : 'Collapse Persistent Live Output Logo'}
              title={collapsed ? 'Expand section' : 'Collapse section'}
              className="p-1 rounded bg-white/5 hover:bg-white/12 border border-white/10 text-neutral-300 hover:text-white transition-colors"
            >
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  collapsed ? '-rotate-90' : 'rotate-0'
                }`}
              />
            </button>
          </div>
        </div>
      )}

      {!collapsed && (
        <div className="space-y-3">
          {hideHeader && (
            <p className="text-[10px] text-neutral-400">
              Stays on top of every live slide until disabled. PNG or any image format.
            </p>
          )}
          {error && (
            <div className="px-2.5 py-1.5 rounded bg-red-500/15 border border-red-500/30 text-red-200 text-[11px]">
              {error}
            </div>
          )}

      {/* Upload & Current Logo Bar */}
      <div className="flex items-center gap-2">
        <div className="w-12 h-12 rounded-md border border-white/15 bg-black/50 flex items-center justify-center overflow-hidden shrink-0">
          {churchLogoUrl ? (
            <img
              src={churchLogoUrl}
              alt="Active church logo"
              className="w-10 h-10 object-contain"
            />
          ) : (
            <span className="text-[9px] text-neutral-500 text-center px-1">No Logo</span>
          )}
        </div>
        <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="px-2.5 py-1.5 rounded bg-[#D4A853]/20 hover:bg-[#D4A853]/30 border border-[#D4A853]/50 text-[#F3D28B] font-semibold flex items-center gap-1.5 disabled:opacity-50"
          >
            {uploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            {churchLogoUrl ? 'Replace Logo' : 'Upload Logo'}
          </button>
          {churchLogoUrl && (
            <button
              type="button"
              onClick={() => void onSelectLogoUrl(null)}
              className="px-2 py-1.5 rounded bg-white/5 hover:bg-red-500/20 border border-white/10 text-neutral-300 hover:text-red-200 flex items-center gap-1"
              title="Remove active live logo"
            >
              <Trash2 className="w-3 h-3" />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Previously Uploaded Logos */}
      {logoLibrary.length > 0 && (
        <div>
          <span className="block text-[10px] uppercase tracking-wider text-neutral-400 font-semibold mb-1">
            Saved Logos
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            {logoLibrary.slice(0, 8).map((lg) => (
              <button
                key={lg.id}
                type="button"
                onClick={() => void onSelectLogoUrl(lg.url)}
                className={`w-10 h-10 p-1 rounded border flex items-center justify-center transition-colors ${
                  churchLogoUrl === lg.url
                    ? 'border-[#D4A853] bg-[#D4A853]/15'
                    : 'border-white/10 bg-black/40 hover:border-white/30'
                }`}
                title={lg.name}
              >
                <img src={lg.url} alt={lg.name} className="max-w-full max-h-full object-contain" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Position 6-Grid */}
      <div>
        <span className="block text-[10px] uppercase tracking-wider text-neutral-400 font-semibold mb-1">
          Position
        </span>
        <div className="grid grid-cols-3 gap-1">
          {POSITION_OPTIONS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => void onUpdateOverlay({ position: p.id })}
              className={`px-1.5 py-1 rounded text-[10px] font-semibold border transition-colors ${
                cfg.position === p.id
                  ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#F3D28B]'
                  : 'bg-[#0B0D11] border-white/10 text-neutral-400 hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Size, Opacity & Fine Offset Sliders */}
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <div className="flex justify-between text-[10px] text-neutral-400 mb-0.5">
            <span>Size</span>
            <span className="font-mono text-white">{cfg.sizePx}px</span>
          </div>
          <input
            type="range"
            min={40}
            max={280}
            step={4}
            value={cfg.sizePx}
            onChange={(e) => void onUpdateOverlay({ sizePx: Number(e.target.value) })}
            className="w-full accent-[#D4A853]"
          />
        </div>
        <div>
          <div className="flex justify-between text-[10px] text-neutral-400 mb-0.5">
            <span>Opacity</span>
            <span className="font-mono text-white">{Math.round(cfg.opacity * 100)}%</span>
          </div>
          <input
            type="range"
            min={15}
            max={100}
            step={5}
            value={Math.round(cfg.opacity * 100)}
            onChange={(e) => void onUpdateOverlay({ opacity: Number(e.target.value) / 100 })}
            className="w-full accent-[#D4A853]"
          />
        </div>
        <div>
          <div className="flex justify-between text-[10px] text-neutral-400 mb-0.5">
            <span>Edge Margin X</span>
            <span className="font-mono text-white">{cfg.offsetXPercent.toFixed(1)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={25}
            step={0.5}
            value={cfg.offsetXPercent}
            onChange={(e) => void onUpdateOverlay({ offsetXPercent: Number(e.target.value) })}
            className="w-full accent-[#D4A853]"
          />
        </div>
        <div>
          <div className="flex justify-between text-[10px] text-neutral-400 mb-0.5">
            <span>Edge Margin Y</span>
            <span className="font-mono text-white">{cfg.offsetYPercent.toFixed(1)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={25}
            step={0.5}
            value={cfg.offsetYPercent}
            onChange={(e) => void onUpdateOverlay({ offsetYPercent: Number(e.target.value) })}
            className="w-full accent-[#D4A853]"
          />
        </div>
      </div>

      {/* Animation Mode & Speed */}
      <div className="space-y-1.5">
        <span className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">
          <RotateCw className="w-3 h-3 text-[#D4A853]" />
          Motion / Animation
        </span>
        <div className="grid grid-cols-4 gap-1">
          {ANIMATION_OPTIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => void onUpdateOverlay({ animation: a.id })}
              className={`px-1.5 py-1 rounded text-[10px] font-semibold border transition-colors ${
                cfg.animation === a.id
                  ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#F3D28B]'
                  : 'bg-[#0B0D11] border-white/10 text-neutral-400 hover:text-white'
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>
        {cfg.animation !== 'none' && (
          <div>
            <div className="flex justify-between text-[10px] text-neutral-400 mb-0.5">
              <span>Animation Speed</span>
              <span className="font-mono text-white">{cfg.animationSpeed.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min={0.25}
              max={3}
              step={0.05}
              value={cfg.animationSpeed}
              onChange={(e) => void onUpdateOverlay({ animationSpeed: Number(e.target.value) })}
              className="w-full accent-[#D4A853]"
            />
          </div>
        )}
      </div>

      {/* Effects: Shadow, Glow & Backdrop */}
      <div className="grid grid-cols-1 2xl:grid-cols-2 gap-2.5">
        <div>
          <span className="block text-[10px] uppercase tracking-wider text-neutral-400 font-semibold mb-1">
            Shadow
          </span>
          <div className="grid grid-cols-3 gap-1">
            {SHADOW_OPTIONS.map((sh) => (
              <button
                key={sh.id}
                type="button"
                onClick={() => void onUpdateOverlay({ shadow: sh.id })}
                className={`px-1 py-1 rounded text-[10px] font-semibold border ${
                  cfg.shadow === sh.id
                    ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#F3D28B]'
                    : 'bg-[#0B0D11] border-white/10 text-neutral-400 hover:text-white'
                }`}
              >
                {sh.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="block text-[10px] uppercase tracking-wider text-neutral-400 font-semibold mb-1">
            Backdrop Badge
          </span>
          <div className="grid grid-cols-3 gap-1">
            {BACKDROP_OPTIONS.map((bk) => (
              <button
                key={bk.id}
                type="button"
                onClick={() => void onUpdateOverlay({ backdrop: bk.id })}
                className={`px-1 py-1 rounded text-[10px] font-semibold border ${
                  cfg.backdrop === bk.id
                    ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#F3D28B]'
                    : 'bg-[#0B0D11] border-white/10 text-neutral-400 hover:text-white'
                }`}
              >
                {bk.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="block text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">
          Glow Effect
        </span>
        <div className="grid grid-cols-4 gap-1">
          {GLOW_OPTIONS.map((gl) => (
            <button
              key={gl.id}
              type="button"
              onClick={() => void onUpdateOverlay({ glow: gl.id })}
              className={`px-1.5 py-1 rounded text-[10px] font-semibold border ${
                cfg.glow === gl.id
                  ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#F3D28B]'
                  : 'bg-[#0B0D11] border-white/10 text-neutral-400 hover:text-white'
              }`}
            >
              {gl.label}
            </button>
          ))}
        </div>
        {cfg.glow !== 'none' && (
          <div className="flex items-center gap-2.5 pt-0.5">
            {cfg.glow === 'custom' && (
              <label className="flex items-center gap-1.5 text-[10px] text-neutral-300 shrink-0">
                <span>Color</span>
                <input
                  type="color"
                  value={cfg.glowColor || '#D4A853'}
                  onChange={(e) => void onUpdateOverlay({ glowColor: e.target.value })}
                  className="w-6 h-6 rounded border border-white/20 bg-transparent cursor-pointer"
                />
              </label>
            )}
            <div className="flex-1 min-w-0">
              <div className="flex justify-between text-[10px] text-neutral-400 mb-0.5">
                <span>Glow Intensity</span>
                <span className="font-mono text-white">{Math.round(cfg.glowIntensity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1.5}
                step={0.05}
                value={cfg.glowIntensity}
                onChange={(e) => void onUpdateOverlay({ glowIntensity: Number(e.target.value) })}
                className="w-full accent-[#D4A853]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Show on Prepared Slides Toggle */}
      <label className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10 cursor-pointer">
        <span className="text-[11px] text-neutral-300">Keep on top of Prepared Slides too</span>
        <input
          type="checkbox"
          checked={cfg.showOnPreparedSlides}
          onChange={(e) => void onUpdateOverlay({ showOnPreparedSlides: e.target.checked })}
          className="accent-[#D4A853] w-3.5 h-3.5"
        />
      </label>
        </div>
      )}
    </div>
  );
}
