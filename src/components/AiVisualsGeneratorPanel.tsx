import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Edit3,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  GeneratedVisualAsset,
  ServiceState,
  VisualAspectRatio,
  VisualStylePreset,
  VisualTheme,
} from '../../shared/types.ts';

interface AiVisualsGeneratorPanelProps {
  sermonTheme?: string;
  autoGenerateEnabled?: boolean;
  onToggleAutoGenerate?: (enabled: boolean) => void;
  onApplied?: (payload: { visualThemes?: VisualTheme[]; serviceState?: ServiceState }) => void;
}

const STYLE_OPTIONS: Array<{ value: VisualStylePreset; label: string }> = [
  { value: 'cinematic_worship', label: 'Cinematic Worship' },
  { value: 'minimal_dark', label: 'Minimal Dark' },
  { value: 'soft_glow', label: 'Soft Sanctuary Glow' },
  { value: 'abstract_sacred', label: 'Abstract Sacred' },
  { value: 'stained_glass', label: 'Stained Glass' },
  { value: 'sunrise_hope', label: 'Sunrise Hope' },
];

const ASPECT_OPTIONS: VisualAspectRatio[] = ['16:9', '4:3', '1:1', '9:16'];

export function AiVisualsGeneratorPanel({
  sermonTheme,
  autoGenerateEnabled = false,
  onToggleAutoGenerate,
  onApplied,
}: AiVisualsGeneratorPanelProps) {
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState<VisualStylePreset>('cinematic_worship');
  const [aspectRatio, setAspectRatio] = useState<VisualAspectRatio>('16:9');
  const [generating, setGenerating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [gallery, setGallery] = useState<GeneratedVisualAsset[]>([]);
  const [storageDir, setStorageDir] = useState('Gloryflow/GeneratedBackgrounds');
  const [search, setSearch] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [applyingId, setApplyingId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const loadGallery = useCallback(async (query = '') => {
    try {
      const qs = query.trim() ? `?search=${encodeURIComponent(query.trim())}` : '';
      const res = await fetch(`/api/visuals/gallery${qs}`);
      if (res.ok) {
        const data = (await res.json()) as {
          storageDir: string;
          items: GeneratedVisualAsset[];
        };
        setGallery(data.items || []);
        if (data.storageDir) setStorageDir(data.storageDir);
      }
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    void loadGallery(search);
  }, [loadGallery, search]);

  const handleGenerate = async (fromSermonTheme: boolean, overridePrompt?: string) => {
    if (generating) return;
    const textPrompt = (overridePrompt ?? prompt).trim();
    if (!fromSermonTheme && !textPrompt) {
      setErrorMessage('Enter a worship visual description or click Generate from Sermon Theme.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setGenerating(true);
    setErrorMessage(null);
    setStatusMessage(
      fromSermonTheme
        ? `Generating worship backdrop from "${sermonTheme || 'Current Sermon Theme'}"...`
        : 'Generating custom sanctuary background...'
    );

    try {
      const res = await fetch('/api/visuals/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          prompt: textPrompt,
          style,
          aspectRatio,
          fromSermonTheme,
          category: 'scripture',
        }),
      });
      const data = (await res.json()) as {
        asset?: GeneratedVisualAsset;
        gallery?: { items: GeneratedVisualAsset[]; storageDir: string };
        error?: string;
      };
      if (!res.ok) {
        setErrorMessage(data.error || 'Could not generate background.');
        setStatusMessage(null);
        return;
      }
      if (data.gallery?.items) {
        setGallery(data.gallery.items);
      } else {
        await loadGallery(search);
      }
      setStatusMessage(
        `Saved "${data.asset?.title || 'Backdrop'}" to Gloryflow/GeneratedBackgrounds (${data.asset?.providerUsed || 'AI'}).`
      );
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setStatusMessage('Visual generation cancelled.');
      } else {
        setErrorMessage('Network error while generating background.');
        setStatusMessage(null);
      }
    } finally {
      setGenerating(false);
      abortRef.current = null;
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    setGenerating(false);
  };

  const handleApply = async (id: string, target: 'scripture' | 'punchline' | 'announcement') => {
    setApplyingId(`${id}:${target}`);
    try {
      const res = await fetch(`/api/visuals/${encodeURIComponent(id)}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          visualThemes?: VisualTheme[];
          serviceState?: ServiceState;
          gallery?: { items: GeneratedVisualAsset[] };
        };
        if (data.gallery?.items) setGallery(data.gallery.items);
        onApplied?.({ visualThemes: data.visualThemes, serviceState: data.serviceState });
        setStatusMessage(
          target === 'scripture'
            ? 'Applied to Live Scripture Background.'
            : target === 'punchline'
            ? 'Applied to Live Punchline Card.'
            : 'Applied to Live Announcement Slide.'
        );
      }
    } finally {
      setApplyingId(null);
    }
  };

  const handleRename = async (id: string) => {
    const clean = renameText.trim();
    if (!clean) return;
    const res = await fetch(`/api/visuals/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: clean }),
    });
    if (res.ok) {
      const data = (await res.json()) as { gallery?: { items: GeneratedVisualAsset[] } };
      if (data.gallery?.items) setGallery(data.gallery.items);
      setRenamingId(null);
      setRenameText('');
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/visuals/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      const data = (await res.json()) as { gallery?: { items: GeneratedVisualAsset[] } };
      if (data.gallery?.items) setGallery(data.gallery.items);
    }
  };

  return (
    <div className="space-y-4">
      {/* Generator Controls */}
      <div className="rounded-lg bg-[#121620] border border-white/10 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#D4A853]" />
              AI Visuals &amp; Background Generator
            </h3>
            <p className="text-[11px] text-neutral-400">
              Non-blocking backdrop generator. Every generated background is permanently saved to{' '}
              <span className="font-mono text-neutral-300">{storageDir}</span>.
            </p>
          </div>
          {onToggleAutoGenerate && (
            <label className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoGenerateEnabled}
                onChange={(e) => onToggleAutoGenerate(e.target.checked)}
                className="accent-[#D4A853]"
              />
              <span>Auto-Generate from Sermon Theme</span>
            </label>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !generating) void handleGenerate(false);
            }}
            placeholder="Describe worship backdrop (e.g. warm golden sunrise over tranquil clouds, dark readable center)..."
            className="md:col-span-6 bg-[#0B0E14] border border-white/10 rounded px-3 py-2 text-xs text-white placeholder:text-neutral-500"
          />
          <select
            value={style}
            onChange={(e) => setStyle(e.target.value as VisualStylePreset)}
            className="md:col-span-3 bg-[#0B0E14] border border-white/10 rounded px-2.5 py-2 text-xs text-neutral-200"
          >
            {STYLE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <select
            value={aspectRatio}
            onChange={(e) => setAspectRatio(e.target.value as VisualAspectRatio)}
            className="md:col-span-1 bg-[#0B0E14] border border-white/10 rounded px-2 py-2 text-xs text-neutral-200 font-mono"
          >
            {ASPECT_OPTIONS.map((ar) => (
              <option key={ar} value={ar}>
                {ar}
              </option>
            ))}
          </select>
          <div className="md:col-span-2 flex gap-1.5">
            {generating ? (
              <button
                type="button"
                onClick={handleCancel}
                className="w-full px-3 py-2 rounded text-xs font-semibold bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-500/35 inline-flex items-center justify-center gap-1.5"
              >
                <X className="w-3.5 h-3.5" />
                Cancel
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleGenerate(false)}
                className="w-full px-3 py-2 rounded text-xs font-semibold bg-[#D4A853] hover:bg-[#E0B764] text-[#0B0D11] inline-flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Generate
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate(true)}
            className="px-3 py-1.5 rounded text-xs font-medium bg-white/8 hover:bg-white/15 text-[#F2D28B] border border-[#D4A853]/30 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {generating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Generate from Current Sermon Theme
            {sermonTheme ? ` (${sermonTheme.slice(0, 28)})` : ''}
          </button>

          {statusMessage && <span className="text-[11px] text-emerald-300">{statusMessage}</span>}
          {errorMessage && <span className="text-[11px] text-red-300">{errorMessage}</span>}
        </div>
      </div>

      {/* Persistent Local Gallery */}
      <div className="rounded-lg bg-[#121620] border border-white/10 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <FolderOpen className="w-4 h-4 text-[#D4A853]" />
            Persistent Generated Backgrounds Gallery ({gallery.length})
          </div>
          <div className="relative w-60">
            <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search saved backgrounds..."
              className="w-full bg-[#0B0E14] border border-white/10 rounded pl-8 pr-2.5 py-1 text-xs text-white placeholder:text-neutral-500"
            />
          </div>
        </div>

        {gallery.length === 0 ? (
          <div className="rounded-lg border border-dashed border-white/10 py-8 text-center text-xs text-neutral-500">
            <ImageIcon className="w-6 h-6 mx-auto mb-2 opacity-50" />
            No saved AI backgrounds yet. Generate one above to build your reusable sanctuary gallery.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {gallery.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-white/10 bg-[#0B0E14] overflow-hidden flex flex-col"
              >
                <div className="relative aspect-video bg-black/60 overflow-hidden">
                  <img
                    src={item.url}
                    alt={item.title}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-2 left-2 flex items-center gap-1">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/70 text-neutral-200 font-mono">
                      {item.aspectRatio}
                    </span>
                    {item.usageStatus !== 'unused' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/80 text-black font-semibold">
                        Active
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-2.5 space-y-2 flex-1 flex flex-col justify-between">
                  <div>
                    {renamingId === item.id ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleRename(item.id);
                          }}
                          className="flex-1 bg-[#141821] border border-white/20 rounded px-1.5 py-0.5 text-xs text-white"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => void handleRename(item.id)}
                          className="p-1 text-emerald-400 hover:text-emerald-300"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingId(null)}
                          className="p-1 text-neutral-400 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-1">
                        <p className="text-xs font-semibold text-white truncate" title={item.title}>
                          {item.title}
                        </p>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(item.id);
                              setRenameText(item.title);
                            }}
                            title="Rename"
                            className="p-1 text-neutral-400 hover:text-white"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleGenerate(false, item.prompt)}
                            title="Regenerate"
                            className="p-1 text-neutral-400 hover:text-[#D4A853]"
                          >
                            <RefreshCw className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(item.id)}
                            title="Delete"
                            className="p-1 text-neutral-400 hover:text-red-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}
                    <p className="text-[10px] text-neutral-500 mt-0.5 truncate" title={item.prompt}>
                      {item.providerUsed} · {item.createdAt.slice(0, 10)}
                    </p>
                  </div>

                  {/* 1-Click Apply Actions */}
                  <div className="grid grid-cols-3 gap-1 pt-1">
                    <button
                      type="button"
                      disabled={applyingId === `${item.id}:scripture`}
                      onClick={() => void handleApply(item.id, 'scripture')}
                      className="px-1.5 py-1 rounded text-[10px] font-semibold bg-[#D4A853]/20 hover:bg-[#D4A853]/30 text-[#F2D28B] border border-[#D4A853]/30 truncate"
                    >
                      Scripture
                    </button>
                    <button
                      type="button"
                      disabled={applyingId === `${item.id}:punchline`}
                      onClick={() => void handleApply(item.id, 'punchline')}
                      className="px-1.5 py-1 rounded text-[10px] font-medium bg-white/8 hover:bg-white/15 text-neutral-200 truncate"
                    >
                      Punchline
                    </button>
                    <button
                      type="button"
                      disabled={applyingId === `${item.id}:announcement`}
                      onClick={() => void handleApply(item.id, 'announcement')}
                      className="px-1.5 py-1 rounded text-[10px] font-medium bg-white/8 hover:bg-white/15 text-neutral-200 truncate"
                    >
                      Notice
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
