import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  Layers,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Type,
  Upload,
  User,
} from 'lucide-react';
import {
  createBuiltInServicePresetSlides,
  createDefaultPreparedSlide,
  findThemeById,
  isAnimatedTheme,
  preparedSlideToProjectionSlide,
} from '../../shared/slideUtils.ts';
import type {
  LiveLogoOverlayConfig,
  LogoCornerPosition,
  MediaCategory,
  PreparedSlide,
  PreparedSlidePresetKey,
  ProjectionSlide,
  ServiceState,
  SlideFontFamily,
  SlideTemplateType,
  UploadedMediaItem,
  VisualTheme,
} from '../../shared/types.ts';
import { LiveLogoStudioPanel } from './LiveLogoStudioPanel.tsx';
import { StageCanvas } from './StageCanvas.tsx';
import { ThemeBackdrop } from './ThemeBackdropRenderer.tsx';
import { ThemeLibraryBrowser } from './ThemeLibraryBrowser.tsx';
import {
  CollapsibleSubCard,
  WorkspaceTileBoard,
  type WorkspaceTileConfig,
} from './WorkspaceTileBoard.tsx';

interface SlidesStudioViewProps {
  slides: PreparedSlide[];
  initialSlideId?: string | null;
  themes: VisualTheme[];
  churchName: string;
  churchLogoUrl?: string | null;
  liveLogoOverlay?: LiveLogoOverlayConfig | null;
  uploadedMedia: UploadedMediaItem[];
  onSlidesChange: (slides: PreparedSlide[]) => void;
  onMediaUpdated: (payload: {
    visualThemes?: VisualTheme[];
    uploadedMedia?: UploadedMediaItem[];
    serviceState?: ServiceState;
  }) => void;
  onUpdateLiveLogoOverlay?: (patch: Partial<LiveLogoOverlayConfig>) => Promise<void>;
  onSelectGlobalLogo?: (url: string | null) => Promise<void>;
  onProjectSlide: (slide: ProjectionSlide, target?: 'live' | 'preview') => Promise<void>;
}

type InspectorTab = 'content' | 'media' | 'style';

const TEMPLATE_LABELS: Record<SlideTemplateType, string> = {
  announcement: 'Announcement',
  pastor_quote: 'Pastor Quote',
  photo: 'Photo / Flyer',
  welcome: 'Welcome',
  custom: 'Custom Slide',
};

const RASTER_ACCEPT = 'image/*';

export function SlidesStudioView({
  slides,
  initialSlideId = null,
  themes,
  churchName,
  churchLogoUrl,
  liveLogoOverlay = null,
  uploadedMedia,
  onSlidesChange,
  onMediaUpdated,
  onUpdateLiveLogoOverlay,
  onSelectGlobalLogo,
  onProjectSlide,
}: SlidesStudioViewProps) {
  const initialSlide =
    (initialSlideId ? slides.find((s) => s.id === initialSlideId) : null) || slides[0] || null;
  const [selectedId, setSelectedId] = useState<string | null>(initialSlide?.id || null);
  const [draft, setDraft] = useState<PreparedSlide>(() =>
    initialSlide
      ? { ...initialSlide }
      : createDefaultPreparedSlide('announcement', 0, churchName, churchLogoUrl)
  );
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<MediaCategory | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('content');

  const portraitInputRef = useRef<HTMLInputElement | null>(null);
  const flyerInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const slideLogoInputRef = useRef<HTMLInputElement | null>(null);

  // Switch to the specific slide clicked via "Edit" in DirectorWorkspace
  useEffect(() => {
    if (!initialSlideId) return;
    const match = slides.find((s) => s.id === initialSlideId);
    if (match && match.id !== selectedId) {
      setSelectedId(match.id);
      setDraft({ ...match });
      setIsDirty(false);
      setStatusMsg(null);
      setErrorMsg(null);
    }
  }, [initialSlideId, slides]);

  // Keep draft synced if selected slide is updated externally (and not dirty)
  useEffect(() => {
    if (!selectedId && slides.length > 0 && !isDirty) {
      setSelectedId(slides[0].id);
      setDraft({ ...slides[0] });
    }
  }, [slides, selectedId, isDirty]);

  const savedSelected = useMemo(
    () => slides.find((s) => s.id === selectedId) || null,
    [slides, selectedId]
  );

  const previewProjection = useMemo(
    () => preparedSlideToProjectionSlide(draft, churchName, churchLogoUrl),
    [draft, churchName, churchLogoUrl]
  );

  const activeTheme = useMemo(
    () => findThemeById(draft.themeId, themes) || themes[0],
    [themes, draft.themeId]
  );

  const portraits = useMemo(
    () => uploadedMedia.filter((m) => m.category === 'portrait'),
    [uploadedMedia]
  );
  const flyers = useMemo(
    () => uploadedMedia.filter((m) => m.category === 'flyer'),
    [uploadedMedia]
  );
  const logos = useMemo(
    () => uploadedMedia.filter((m) => m.category === 'logo'),
    [uploadedMedia]
  );
  const servicePresets = useMemo(
    () => createBuiltInServicePresetSlides(churchName, churchLogoUrl),
    [churchName, churchLogoUrl]
  );

  function updateDraft(patch: Partial<PreparedSlide>) {
    setDraft((prev) => ({ ...prev, ...patch }));
    setIsDirty(true);
    setStatusMsg(null);
  }

  function selectSlide(slide: PreparedSlide) {
    setSelectedId(slide.id);
    setDraft({ ...slide });
    setIsDirty(false);
    setStatusMsg(null);
    setErrorMsg(null);
  }

  async function handleCreateTemplate(template: SlideTemplateType) {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const resp = await fetch('/api/slides', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ template }),
      });
      const json = (await resp.json()) as {
        slide?: PreparedSlide;
        preparedSlides?: PreparedSlide[];
        error?: string;
      };
      if (!resp.ok || !json.slide || !json.preparedSlides) {
        setErrorMsg(json.error || 'Could not create slide.');
        return;
      }
      onSlidesChange(json.preparedSlides);
      selectSlide(json.slide);
      setStatusMsg(`Created ${TEMPLATE_LABELS[template]} slide.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create slide.');
    }
  }

  async function handleSelectOrCreatePreset(presetKey: PreparedSlidePresetKey) {
    const existing = slides.find((s) => s.presetKey === presetKey);
    if (existing) {
      selectSlide(existing);
      setStatusMsg(`Opened preset "${existing.name}".`);
      return;
    }
    const blueprint = servicePresets.find((p) => p.presetKey === presetKey);
    if (!blueprint) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { id: _id, updatedAt: _u, order: _o, ...rest } = blueprint;
      const resp = await fetch('/api/slides', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rest),
      });
      const json = (await resp.json()) as {
        slide?: PreparedSlide;
        preparedSlides?: PreparedSlide[];
        error?: string;
      };
      if (!resp.ok || !json.slide || !json.preparedSlides) {
        setErrorMsg(json.error || 'Could not create preset slide.');
        return;
      }
      onSlidesChange(json.preparedSlides);
      selectSlide(json.slide);
      setStatusMsg(`Added "${json.slide.name}" preset.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add preset slide.');
    }
  }

  async function handleSaveSlide(): Promise<PreparedSlide | null> {
    setIsSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const exists = Boolean(selectedId && slides.some((s) => s.id === selectedId));
      const url = exists ? `/api/slides/${encodeURIComponent(selectedId!)}` : '/api/slides';
      const method = exists ? 'PATCH' : 'POST';
      const resp = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const json = (await resp.json()) as {
        slide?: PreparedSlide;
        preparedSlides?: PreparedSlide[];
        error?: string;
      };
      if (!resp.ok || !json.slide || !json.preparedSlides) {
        setErrorMsg(json.error || 'Could not save slide.');
        return null;
      }
      onSlidesChange(json.preparedSlides);
      setSelectedId(json.slide.id);
      setDraft({ ...json.slide });
      setIsDirty(false);
      setStatusMsg('Saved.');
      return json.slide;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save slide.');
      return null;
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDuplicateSlide(slide: PreparedSlide) {
    setErrorMsg(null);
    try {
      const { id: _id, updatedAt: _u, order: _o, ...rest } = slide;
      const resp = await fetch('/api/slides', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...rest, name: `${slide.name} (Copy)` }),
      });
      const json = (await resp.json()) as {
        slide?: PreparedSlide;
        preparedSlides?: PreparedSlide[];
        error?: string;
      };
      if (!resp.ok || !json.slide || !json.preparedSlides) {
        setErrorMsg(json.error || 'Could not duplicate slide.');
        return;
      }
      onSlidesChange(json.preparedSlides);
      selectSlide(json.slide);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Duplicate failed.');
    }
  }

  async function handleDeleteSlide(id: string) {
    setErrorMsg(null);
    try {
      const resp = await fetch(`/api/slides/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const json = (await resp.json()) as { preparedSlides?: PreparedSlide[]; error?: string };
      if (!resp.ok || !json.preparedSlides) {
        setErrorMsg(json.error || 'Could not delete slide.');
        return;
      }
      onSlidesChange(json.preparedSlides);
      if (selectedId === id) {
        if (json.preparedSlides.length > 0) {
          selectSlide(json.preparedSlides[0]);
        } else {
          setSelectedId(null);
          setDraft(createDefaultPreparedSlide('announcement', 0, churchName, churchLogoUrl));
          setIsDirty(false);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function handleMoveSlide(index: number, delta: -1 | 1) {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= slides.length) return;
    const ids = slides.map((s) => s.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(targetIdx, 0, moved);
    try {
      const resp = await fetch('/api/slides/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderedIds: ids }),
      });
      const json = (await resp.json()) as { preparedSlides?: PreparedSlide[]; error?: string };
      if (resp.ok && json.preparedSlides) {
        onSlidesChange(json.preparedSlides);
      }
    } catch {
      // ignore transient reorder error
    }
  }

  async function handleProject(target: 'live' | 'preview') {
    let sourceSlide = draft;
    if (isDirty || !savedSelected) {
      const saved = await handleSaveSlide();
      if (saved) sourceSlide = saved;
    }
    const proj = preparedSlideToProjectionSlide(sourceSlide, churchName, churchLogoUrl);
    await onProjectSlide(proj, target);
    if (target === 'preview') {
      setStatusMsg('Sent to Preview monitor.');
    }
  }

  async function uploadImage(
    file: File,
    category: MediaCategory,
    extraQuery = ''
  ): Promise<{ item: UploadedMediaItem; theme?: VisualTheme | null } | null> {
    setUploadingSlot(category);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const params = new URLSearchParams({ category, filename: file.name });
      if (extraQuery) {
        for (const pair of extraQuery.split('&')) {
          const [k, v] = pair.split('=');
          if (k) params.set(k, v ?? '1');
        }
      }
      const resp = await fetch(`/api/media/upload?${params.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      const json = (await resp.json()) as {
        item?: UploadedMediaItem;
        theme?: VisualTheme | null;
        visualThemes?: VisualTheme[];
        uploadedMedia?: UploadedMediaItem[];
        serviceState?: ServiceState;
        error?: string;
      };
      if (!resp.ok || !json.item) {
        setErrorMsg(
          json.error ||
            'Upload failed. Supported: any standard image (PNG, JPG, WebP, GIF, BMP, AVIF, SVG) or motion video (MP4, WebM, MOV, OGV).'
        );
        return null;
      }
      onMediaUpdated({
        visualThemes: json.visualThemes,
        uploadedMedia: json.uploadedMedia,
        serviceState: json.serviceState,
      });
      return { item: json.item, theme: json.theme };
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed.');
      return null;
    } finally {
      setUploadingSlot(null);
    }
  }

  const studioTiles: WorkspaceTileConfig[] = [
    {
      id: 'prepared-deck',
      title: 'Prepared Slides',
      icon: <Layers className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: `${slides.length} slides`,
      className: 'xl:col-span-3',
      bodyClassName: 'p-4 space-y-3',
      content: (
        <>

        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ['custom', 'Custom Slide'],
              ['announcement', 'Announcement'],
              ['pastor_quote', 'Pastor Quote'],
              ['photo', 'Photo / Flyer'],
              ['welcome', 'Welcome'],
            ] as const
          ).map(([tpl, label]) => (
            <button
              key={tpl}
              type="button"
              onClick={() => void handleCreateTemplate(tpl)}
              className={`px-2.5 py-1.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-[11px] font-medium text-neutral-200 inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                tpl === 'custom' ? 'col-span-2 border-[#D4A853]/35 text-[#F4D58D]' : ''
              }`}
            >
              <Plus className="w-3 h-3 text-[#D4A853]" />
              {label}
            </button>
          ))}
        </div>

        {/* Built-in Service Presets (1-click select or restore) */}
        <div className="pt-2 border-t border-white/8 space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
            Service Presets
          </p>
          <div className="grid grid-cols-2 gap-1">
            {(
              [
                ['prayer_session', 'Prayer Session'],
                ['choir_selection', 'Choir Selection'],
                ['praise_worship', 'Praise & Worship'],
                ['announcements', 'Announcements'],
              ] as const
            ).map(([presetKey, label]) => {
              const existing = slides.find((s) => s.presetKey === presetKey);
              const active = existing && existing.id === selectedId;
              return (
                <button
                  key={presetKey}
                  type="button"
                  onClick={() => void handleSelectOrCreatePreset(presetKey)}
                  className={`px-2 py-1 rounded text-[10px] font-medium border truncate text-left transition-colors ${
                    active
                      ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#F6D379]'
                      : 'bg-[#0B0D11] hover:bg-white/10 border-white/10 text-neutral-300'
                  }`}
                  title={existing ? `Open ${label}` : `Restore ${label} preset`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="divide-y divide-white/8 max-h-[500px] overflow-y-auto pr-1 border-t border-white/8 pt-1">
          {slides.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">
              Prepare announcements, pastor quote cards, wedding flyers, or custom slides here. Pick a template above to create your first slide.
            </p>
          ) : (
            slides.map((sl, idx) => {
              const isSelected = sl.id === selectedId;
              const th = findThemeById(sl.themeId, themes);
              const thumb = sl.backgroundImageUrl || sl.portraitUrl;
              const hasVideoBg = Boolean(sl.backgroundVideoUrl || isAnimatedTheme(th));
              return (
                <div
                  key={sl.id}
                  onClick={() => selectSlide(sl)}
                  className={`py-2.5 px-2 rounded cursor-pointer transition-colors flex items-center gap-2.5 ${
                    isSelected ? 'bg-[#D4A853]/15 border border-[#D4A853]/40' : 'hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <div
                    className="w-12 h-8 relative rounded overflow-hidden border border-white/15 shrink-0 bg-[#080A0F]"
                    style={{ background: sl.backgroundColor || th?.gradientCss }}
                  >
                    {thumb ? (
                      <img src={thumb} alt={sl.name} className="w-full h-full object-cover" />
                    ) : !sl.backgroundColor && th ? (
                      <ThemeBackdrop theme={th} isThumbnail />
                    ) : null}
                    {hasVideoBg && (
                      <span className="absolute bottom-0.5 right-0.5 bg-black/75 rounded px-0.5 text-[8px] text-[#D4A853]">
                        <Film className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-semibold truncate ${isSelected ? 'text-[#D4A853]' : 'text-white'}`}>
                      {idx + 1}. {sl.name}
                    </p>
                    <p className="text-[10px] text-neutral-400 truncate">
                      {TEMPLATE_LABELS[sl.template]}
                    </p>
                  </div>
                  <div
                    className="flex items-center gap-0.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => void handleMoveSlide(idx, -1)}
                      title="Move up"
                      className="p-1 text-neutral-400 hover:text-white disabled:opacity-30"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === slides.length - 1}
                      onClick={() => void handleMoveSlide(idx, 1)}
                      title="Move down"
                      className="p-1 text-neutral-400 hover:text-white disabled:opacity-30"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDuplicateSlide(sl)}
                      title="Duplicate slide"
                      className="p-1 text-neutral-400 hover:text-white"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSlide(sl.id)}
                      title="Delete slide"
                      className="p-1 text-neutral-400 hover:text-red-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
        </>
      ),
    },
    {
      id: 'slide-canvas',
      title: 'Slide Preview & Output',
      icon: <Eye className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: draft.name || 'Untitled Slide',
      className: 'xl:col-span-5',
      bodyClassName: 'p-4 space-y-3',
      headerActions: (
        <span className={`text-[11px] font-medium ${isDirty || !savedSelected ? 'text-amber-300' : 'text-emerald-400'}`}>
          {!savedSelected ? 'New draft' : isDirty ? 'Unsaved changes' : 'Saved'}
        </span>
      ),
      content: (
        <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex-1 min-w-[180px]">
            <label className="sr-only" htmlFor="slide-name-input">
              Slide Name
            </label>
            <input
              id="slide-name-input"
              type="text"
              value={draft.name}
              onChange={(e) => updateDraft({ name: e.target.value })}
              placeholder="Slide name in deck…"
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-sm font-semibold text-white focus:outline-none focus:border-[#D4A853]"
            />
          </div>
          <span className={`text-[11px] font-medium ${isDirty || !savedSelected ? 'text-amber-300' : 'text-emerald-400'}`}>
            {!savedSelected ? 'New draft' : isDirty ? 'Unsaved changes' : 'Saved'}
          </span>
        </div>

        <div className="rounded-md overflow-hidden border border-[#D4A853]/40 bg-black">
          {activeTheme && (
            <StageCanvas
              slide={previewProjection}
              theme={activeTheme}
              liveLogoUrl={churchLogoUrl}
              liveLogoOverlay={liveLogoOverlay}
              isPreview
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleSaveSlide()}
            className="px-3.5 py-2 rounded-md bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            {isSaving ? 'Saving…' : 'Save Slide'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleProject('preview')}
              className="px-3.5 py-2 rounded-md bg-[#0B0D11] hover:bg-white/10 border border-white/15 text-xs font-semibold text-neutral-200 inline-flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" />
              Preview
            </button>
            <button
              type="button"
              onClick={() => void handleProject('live')}
              className="px-4 py-2 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-bold inline-flex items-center gap-1.5"
            >
              <ArrowRight className="w-4 h-4" />
              Go Live
            </button>
          </div>
        </div>

        {statusMsg && <p className="text-xs text-emerald-400">{statusMsg}</p>}
        {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}
        </>
      ),
    },
    {
      id: 'slide-inspector',
      title: 'Slide Customizer & Style',
      icon: <Type className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: inspectorTab === 'content' ? 'Content' : inspectorTab === 'media' ? 'Media & Logo' : 'Style & BG',
      className: 'xl:col-span-4',
      bodyClassName: 'p-0',
      content: (
        <div>
        <div className="grid grid-cols-3 border-b border-white/10 bg-[#0E1117]">
          {(
            [
              ['content', 'Content', Type],
              ['media', 'Media & Logo', ImageIcon],
              ['style', 'Style & BG', Layers],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setInspectorTab(id)}
              className={`py-2.5 px-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
                inspectorTab === id
                  ? 'text-white border-[#D4A853] bg-[#12151D]'
                  : 'text-neutral-400 border-transparent hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 text-[#D4A853]" />
              {label}
            </button>
          ))}
        </div>

        <div className="p-4 space-y-3.5 max-h-[620px] overflow-y-auto text-xs">
          {inspectorTab === 'content' && (
            <>
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Slide Template</label>
                <select
                  value={draft.template}
                  onChange={(e) => {
                    const tpl = e.target.value as SlideTemplateType;
                    updateDraft({
                      template: tpl,
                      textAlign: tpl === 'pastor_quote' ? 'left' : 'center',
                      photoMode: tpl === 'photo' ? 'plain' : 'overlay',
                      photoFit: tpl === 'photo' ? 'contain' : 'cover',
                    });
                  }}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-white"
                >
                  <option value="custom">Custom Slide (Flexible)</option>
                  <option value="announcement">Announcement</option>
                  <option value="pastor_quote">Pastor Quote / Portrait</option>
                  <option value="photo">Photo / Event Flyer</option>
                  <option value="welcome">Welcome</option>
                </select>
              </div>

              {draft.template === 'photo' && (
                <div className="bg-[#0B0D11] border border-white/10 rounded p-3 space-y-2.5">
                  <label className="block text-[11px] font-semibold text-[#D4A853]">
                    Photo Display Mode
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateDraft({ photoMode: 'plain' })}
                      className={`py-1.5 rounded text-[11px] font-semibold border ${
                        draft.photoMode === 'plain'
                          ? 'bg-[#D4A853] text-[#0B0D11] border-[#D4A853]'
                          : 'bg-[#12151D] text-neutral-300 border-white/10'
                      }`}
                    >
                      Plain Photo Only
                    </button>
                    <button
                      type="button"
                      onClick={() => updateDraft({ photoMode: 'overlay' })}
                      className={`py-1.5 rounded text-[11px] font-semibold border ${
                        draft.photoMode === 'overlay'
                          ? 'bg-[#D4A853] text-[#0B0D11] border-[#D4A853]'
                          : 'bg-[#12151D] text-neutral-300 border-white/10'
                      }`}
                    >
                      Photo + Text Overlay
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-neutral-400 mb-1">Photo Fit</label>
                      <select
                        value={draft.photoFit}
                        onChange={(e) =>
                          updateDraft({ photoFit: e.target.value as 'cover' | 'contain' })
                        }
                        className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1 text-white text-[11px]"
                      >
                        <option value="contain">Fit Whole Picture</option>
                        <option value="cover">Fill Screen (Crop)</option>
                      </select>
                    </div>
                    {draft.photoMode === 'overlay' && (
                      <div>
                        <label className="block text-[10px] text-neutral-400 mb-1">
                          Text Position
                        </label>
                        <select
                          value={draft.overlayPosition}
                          onChange={(e) =>
                            updateDraft({
                              overlayPosition: e.target.value as 'top' | 'center' | 'bottom',
                            })
                          }
                          className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1 text-white text-[11px]"
                        >
                          <option value="top">Top</option>
                          <option value="center">Center</option>
                          <option value="bottom">Bottom</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {draft.photoMode === 'overlay' && (
                    <div>
                      <div className="flex justify-between text-[10px] text-neutral-400 mb-1">
                        <span>Overlay Darkness</span>
                        <span>{Math.round(draft.scrimOpacity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={0.92}
                        step={0.04}
                        value={draft.scrimOpacity}
                        onChange={(e) => updateDraft({ scrimOpacity: Number(e.target.value) })}
                        className="w-full accent-[#D4A853]"
                      />
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  Kicker / Top Label
                </label>
                <input
                  type="text"
                  value={draft.kicker}
                  onChange={(e) => updateDraft({ kicker: e.target.value })}
                  placeholder="e.g. Church Announcement"
                  className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  {draft.template === 'pastor_quote' ? 'Quote / Headline' : 'Headline / Title'}
                </label>
                <textarea
                  rows={2}
                  value={draft.title}
                  onChange={(e) => updateDraft({ title: e.target.value })}
                  placeholder="Main slide headline or quote…"
                  className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-white resize-y"
                />
              </div>

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Body Text</label>
                <textarea
                  rows={4}
                  value={draft.body}
                  onChange={(e) => updateDraft({ body: e.target.value })}
                  placeholder="Supporting details, date, time, or sub-quote…"
                  className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-white resize-y"
                />
              </div>

              {draft.template === 'pastor_quote' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Speaker Name</label>
                    <input
                      type="text"
                      value={draft.speakerName}
                      onChange={(e) => updateDraft({ speakerName: e.target.value })}
                      placeholder="Pastor Name"
                      className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Speaker Role</label>
                    <input
                      type="text"
                      value={draft.speakerRole}
                      onChange={(e) => updateDraft({ speakerRole: e.target.value })}
                      placeholder="Senior Pastor"
                      className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-white"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">
                    Footer (Date / Time / Venue)
                  </label>
                  <input
                    type="text"
                    value={draft.footer}
                    onChange={(e) => updateDraft({ footer: e.target.value })}
                    placeholder="Sunday · 9:00 AM · Main Sanctuary"
                    className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-white"
                  />
                </div>
              )}
            </>
          )}

          {inspectorTab === 'media' && (
            <>
              {draft.template === 'pastor_quote' && (
                <CollapsibleSubCard
                  panelId="slides-studio-portrait"
                  title="Pastor / Speaker Portrait"
                  icon={<User className="w-3.5 h-3.5 shrink-0" />}
                  headerActions={
                    draft.portraitUrl ? (
                      <button
                        type="button"
                        onClick={() => updateDraft({ portraitUrl: undefined })}
                        className="text-[10px] text-red-300 hover:underline"
                      >
                        Remove
                      </button>
                    ) : undefined
                  }
                >
                  <input
                    ref={portraitInputRef}
                    type="file"
                    accept={RASTER_ACCEPT}
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      const res = await uploadImage(f, 'portrait');
                      if (res) updateDraft({ portraitUrl: res.item.url });
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingSlot === 'portrait'}
                    onClick={() => portraitInputRef.current?.click()}
                    className="w-full py-2 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingSlot === 'portrait' ? 'Uploading…' : 'Upload Pastor Picture from PC'}
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-neutral-400 mb-1">Side</label>
                      <select
                        value={draft.portraitSide}
                        onChange={(e) =>
                          updateDraft({ portraitSide: e.target.value as 'left' | 'right' })
                        }
                        className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1 text-white text-[11px]"
                      >
                        <option value="left">Left Side</option>
                        <option value="right">Right Side</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-neutral-400 mb-1">Crop / Fit</label>
                      <select
                        value={draft.portraitFit}
                        onChange={(e) =>
                          updateDraft({ portraitFit: e.target.value as 'cover' | 'contain' })
                        }
                        className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1 text-white text-[11px]"
                      >
                        <option value="cover">Fill Frame (Cover)</option>
                        <option value="contain">Fit Whole Image</option>
                      </select>
                    </div>
                  </div>
                  {portraits.length > 0 && (
                    <div className="grid grid-cols-4 gap-1.5 pt-1">
                      {portraits.slice(0, 8).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => updateDraft({ portraitUrl: p.url })}
                          className={`aspect-square rounded overflow-hidden border ${
                            draft.portraitUrl === p.url ? 'border-[#D4A853]' : 'border-white/10'
                          }`}
                        >
                          <img src={p.url} alt={p.name} className="w-full h-full object-cover object-top" />
                        </button>
                      ))}
                    </div>
                  )}
                </CollapsibleSubCard>
              )}

              {draft.template === 'photo' && (
                <CollapsibleSubCard
                  panelId="slides-studio-flyer"
                  title="Event Photo / Flyer"
                  icon={<ImageIcon className="w-3.5 h-3.5 shrink-0" />}
                  headerActions={
                    draft.backgroundImageUrl ? (
                      <button
                        type="button"
                        onClick={() => updateDraft({ backgroundImageUrl: undefined })}
                        className="text-[10px] text-red-300 hover:underline"
                      >
                        Clear
                      </button>
                    ) : undefined
                  }
                >
                  <input
                    ref={flyerInputRef}
                    type="file"
                    accept={RASTER_ACCEPT}
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      const res = await uploadImage(f, 'flyer');
                      if (res) updateDraft({ backgroundImageUrl: res.item.url });
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingSlot === 'flyer'}
                    onClick={() => flyerInputRef.current?.click()}
                    className="w-full py-2 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingSlot === 'flyer' ? 'Uploading…' : 'Upload Photo / Flyer from PC'}
                  </button>
                  {flyers.length > 0 && (
                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      {flyers.slice(0, 9).map((fl) => (
                        <button
                          key={fl.id}
                          type="button"
                          onClick={() => updateDraft({ backgroundImageUrl: fl.url })}
                          className={`aspect-video rounded overflow-hidden border ${
                            draft.backgroundImageUrl === fl.url ? 'border-[#D4A853]' : 'border-white/10'
                          }`}
                        >
                          <img src={fl.url} alt={fl.name} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </CollapsibleSubCard>
              )}

              {/* Slide-Specific Logo & Church Name */}
              <CollapsibleSubCard
                panelId="slides-studio-slide-logo"
                title="Slide Logo & Church Name"
                headerActions={
                  (draft.logoUrl || churchLogoUrl) ? (
                    <button
                      type="button"
                      onClick={() => updateDraft({ logoUrl: undefined, showLogo: false })}
                      className="text-[10px] text-red-300 hover:underline"
                    >
                      Hide on Slide
                    </button>
                  ) : undefined
                }
              >

                <label className="flex items-center justify-between cursor-pointer text-neutral-200">
                  <span>Show Logo on This Slide</span>
                  <input
                    type="checkbox"
                    checked={draft.showLogo}
                    onChange={(e) => updateDraft({ showLogo: e.target.checked })}
                    className="accent-[#D4A853]"
                  />
                </label>

                <input
                  ref={slideLogoInputRef}
                  type="file"
                  accept={RASTER_ACCEPT}
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    const res = await uploadImage(f, 'logo');
                    if (res) {
                      updateDraft({ logoUrl: res.item.url, showLogo: true });
                      setStatusMsg('Uploaded logo onto this slide.');
                    }
                  }}
                />
                <input
                  ref={logoInputRef}
                  type="file"
                  accept={RASTER_ACCEPT}
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    const res = await uploadImage(f, 'logo', 'setAsLogo=1');
                    if (res) {
                      updateDraft({ logoUrl: res.item.url, showLogo: true });
                      setStatusMsg('Uploaded & enabled on all live outputs.');
                    }
                  }}
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={uploadingSlot === 'logo'}
                    onClick={() => slideLogoInputRef.current?.click()}
                    className="py-1.5 px-2 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-[11px] font-medium text-white inline-flex items-center justify-center gap-1"
                  >
                    <Upload className="w-3 h-3" />
                    {uploadingSlot === 'logo' ? 'Uploading…' : 'Upload on Slide'}
                  </button>
                  <button
                    type="button"
                    disabled={uploadingSlot === 'logo'}
                    onClick={() => logoInputRef.current?.click()}
                    className="py-1.5 px-2 rounded bg-[#D4A853]/20 hover:bg-[#D4A853]/30 border border-[#D4A853]/40 text-[11px] font-semibold text-[#F3D28B] inline-flex items-center justify-center gap-1"
                  >
                    <Upload className="w-3 h-3" />
                    Set Global Logo
                  </button>
                </div>

                {logos.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {logos.slice(0, 8).map((lg) => (
                      <button
                        key={lg.id}
                        type="button"
                        onClick={() => updateDraft({ logoUrl: lg.url, showLogo: true })}
                        className={`w-10 h-10 p-1 rounded bg-[#12151D] border ${
                          (draft.logoUrl || churchLogoUrl) === lg.url
                            ? 'border-[#D4A853]'
                            : 'border-white/10'
                        }`}
                        title={lg.name}
                      >
                        <img src={lg.url} alt={lg.name} className="w-full h-full object-contain" />
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-neutral-400 mb-1">Slide Logo Corner</label>
                    <select
                      value={draft.logoPosition}
                      onChange={(e) =>
                        updateDraft({ logoPosition: e.target.value as LogoCornerPosition })
                      }
                      className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1 text-white text-[11px]"
                    >
                      <option value="top-left">Top Left</option>
                      <option value="top-right">Top Right</option>
                      <option value="bottom-left">Bottom Left</option>
                      <option value="bottom-right">Bottom Right</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-neutral-400 mb-1">Slide Logo Size</label>
                    <select
                      value={draft.logoSize}
                      onChange={(e) =>
                        updateDraft({ logoSize: e.target.value as 'sm' | 'md' | 'lg' })
                      }
                      className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1 text-white text-[11px]"
                    >
                      <option value="sm">Small</option>
                      <option value="md">Medium</option>
                      <option value="lg">Large</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-center justify-between cursor-pointer text-neutral-200 pt-1 border-t border-white/8">
                  <span>Show Church Name</span>
                  <input
                    type="checkbox"
                    checked={draft.showChurchName}
                    onChange={(e) => updateDraft({ showChurchName: e.target.checked })}
                    className="accent-[#D4A853]"
                  />
                </label>

                <input
                  type="text"
                  value={draft.churchNameOverride}
                  onChange={(e) => updateDraft({ churchNameOverride: e.target.value })}
                  placeholder={churchName || 'Church name…'}
                  className="w-full bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-white text-[11px]"
                />
              </CollapsibleSubCard>
            </>
          )}

          {inspectorTab === 'style' && (
            <>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-semibold text-[#D4A853]">
                    Full Background Theme Library
                  </label>
                  {(draft.backgroundImageUrl || draft.backgroundVideoUrl || draft.backgroundColor) && (
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft({
                          backgroundImageUrl: undefined,
                          backgroundVideoUrl: undefined,
                          backgroundColor: undefined,
                        })
                      }
                      className="text-[10px] text-amber-300 hover:underline"
                    >
                      Clear Custom Override
                    </button>
                  )}
                </div>

                <ThemeLibraryBrowser
                  themes={themes}
                  selectedPreviewThemeId={
                    !draft.backgroundColor && !draft.backgroundImageUrl && !draft.backgroundVideoUrl
                      ? draft.themeId
                      : null
                  }
                  slidePickerMode
                  uploading={uploadingSlot === 'background'}
                  uploadError={errorMsg}
                  onSelectSlideTheme={(theme) => {
                    updateDraft({
                      themeId: theme.id,
                      backgroundImageUrl: undefined,
                      backgroundVideoUrl: undefined,
                      backgroundColor: undefined,
                    });
                    setStatusMsg(`Applied background "${theme.name}".`);
                  }}
                  onUploadFile={async (file) => {
                    const res = await uploadImage(file, 'background', 'addAsTheme=1');
                    if (res) {
                      if (res.theme) {
                        updateDraft({
                          themeId: res.theme.id,
                          backgroundImageUrl: undefined,
                          backgroundVideoUrl: undefined,
                          backgroundColor: undefined,
                        });
                      } else {
                        const isVideo =
                          res.item.mimeType?.toLowerCase().startsWith('video/') ||
                          file.type.toLowerCase().startsWith('video/');
                        updateDraft({
                          backgroundVideoUrl: isVideo ? res.item.url : undefined,
                          backgroundImageUrl: isVideo ? undefined : res.item.url,
                          backgroundColor: undefined,
                        });
                      }
                      setStatusMsg(
                        `Uploaded "${res.item.name}" — applied to this slide & added to Uploaded / AI.`
                      );
                    }
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2 items-end">
                <div>
                  <label className="block text-[10px] text-neutral-400 mb-1">Solid Color BG</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={draft.backgroundColor || '#0B0D11'}
                      onChange={(e) =>
                        updateDraft({
                          backgroundColor: e.target.value,
                          backgroundImageUrl: undefined,
                          backgroundVideoUrl: undefined,
                        })
                      }
                      className="w-8 h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                    />
                    {draft.backgroundColor && (
                      <button
                        type="button"
                        onClick={() => updateDraft({ backgroundColor: undefined })}
                        className="text-[10px] text-neutral-400 hover:text-white"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-[10px] text-neutral-400 mb-1">
                    <span>Scrim Darkness</span>
                    <span>{Math.round(draft.scrimOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.92}
                    step={0.04}
                    value={draft.scrimOpacity}
                    onChange={(e) => updateDraft({ scrimOpacity: Number(e.target.value) })}
                    className="w-full accent-[#D4A853]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/8">
                <div>
                  <label className="block text-[10px] text-neutral-400 mb-1">Font Family</label>
                  <select
                    value={draft.fontFamily}
                    onChange={(e) =>
                      updateDraft({ fontFamily: e.target.value as SlideFontFamily })
                    }
                    className="w-full bg-[#0B0D11] border border-white/10 rounded px-2 py-1 text-white text-[11px]"
                  >
                    <option value="sans">Modern Sans</option>
                    <option value="serif">Classic Serif</option>
                    <option value="display">Bold Display</option>
                    <option value="mono">Clean Mono</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-400 mb-1">Font Weight</label>
                  <select
                    value={draft.fontWeight}
                    onChange={(e) =>
                      updateDraft({
                        fontWeight: e.target.value as 'semibold' | 'bold' | 'extrabold',
                      })
                    }
                    className="w-full bg-[#0B0D11] border border-white/10 rounded px-2 py-1 text-white text-[11px]"
                  >
                    <option value="semibold">Semi-Bold</option>
                    <option value="bold">Bold</option>
                    <option value="extrabold">Extra-Bold</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-semibold text-neutral-300">Quick Text Size</span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { label: 'Normal', title: 88, body: 48 },
                        { label: 'Large', title: 116, body: 64 },
                        { label: 'X-Large', title: 148, body: 84 },
                        { label: 'Giant', title: 192, body: 110 },
                      ] as const
                    ).map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          updateDraft({ titleSizePx: preset.title, bodySizePx: preset.body })
                        }
                        className={`px-1.5 py-0.5 rounded text-[9px] font-semibold border transition-colors ${
                          Math.abs(draft.titleSizePx - preset.title) <= 6
                            ? 'bg-[#D4A853]/25 border-[#D4A853] text-[#F3D28B]'
                            : 'bg-[#0B0D11] border-white/10 text-neutral-400 hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-[10px] text-neutral-400 mb-1">
                    <span>Title Size</span>
                    <span className="font-mono text-white">{draft.titleSizePx}px</span>
                  </div>
                  <input
                    type="range"
                    min={28}
                    max={240}
                    step={2}
                    value={draft.titleSizePx}
                    onChange={(e) => updateDraft({ titleSizePx: Number(e.target.value) })}
                    className="w-full accent-[#D4A853]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] text-neutral-400 mb-1">
                    <span>Body Size</span>
                    <span className="font-mono text-white">{draft.bodySizePx}px</span>
                  </div>
                  <input
                    type="range"
                    min={22}
                    max={180}
                    step={2}
                    value={draft.bodySizePx}
                    onChange={(e) => updateDraft({ bodySizePx: Number(e.target.value) })}
                    className="w-full accent-[#D4A853]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] text-neutral-400 mb-1">Text Color</label>
                  <input
                    type="color"
                    value={draft.textColor}
                    onChange={(e) => updateDraft({ textColor: e.target.value })}
                    className="w-full h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-400 mb-1">Accent Color</label>
                  <input
                    type="color"
                    value={draft.accentColor}
                    onChange={(e) => updateDraft({ accentColor: e.target.value })}
                    className="w-full h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-400 mb-1">Align</label>
                  <select
                    value={draft.textAlign}
                    onChange={(e) =>
                      updateDraft({ textAlign: e.target.value as 'left' | 'center' | 'right' })
                    }
                    className="w-full bg-[#0B0D11] border border-white/10 rounded px-2 py-1 text-white text-[11px]"
                  >
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                </div>
              </div>
            </>
          )}
        </div>
        </div>
      ),
    },
    ...(onUpdateLiveLogoOverlay && onSelectGlobalLogo
      ? [
          {
            id: 'persistent-live-logo',
            title: 'Persistent Live Output Logo',
            icon: <Sparkles className="w-4 h-4 text-[#D4A853]" />,
            className: 'xl:col-span-3',
            accentBorderClass: 'border-[#D4A853]/30',
            defaultCollapsed: true,
            headerActions: (
              <div className="flex items-center gap-1.5">
                {churchLogoUrl && (
                  <img
                    src={churchLogoUrl}
                    alt="Active church logo"
                    className="w-5 h-5 object-contain rounded-sm bg-black/50 p-0.5 border border-white/10 shrink-0"
                  />
                )}
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateLiveLogoOverlay({
                      enabled: !(liveLogoOverlay?.enabled ?? true),
                    })
                  }
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold inline-flex items-center gap-1 border whitespace-nowrap transition-colors ${
                    (liveLogoOverlay?.enabled ?? true)
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/5 border-white/15 text-neutral-400 hover:text-white'
                  }`}
                >
                  {(liveLogoOverlay?.enabled ?? true) ? (
                    <Eye className="w-3 h-3" />
                  ) : (
                    <EyeOff className="w-3 h-3" />
                  )}
                  {(liveLogoOverlay?.enabled ?? true) ? 'On Screen' : 'Disabled'}
                </button>
              </div>
            ),
            content: (
              <LiveLogoStudioPanel
                hideHeader
                compact
                churchLogoUrl={churchLogoUrl}
                liveLogoOverlay={liveLogoOverlay}
                uploadedMedia={uploadedMedia}
                onUploadLogo={async (file) => {
                  const res = await uploadImage(file, 'logo', 'setAsLogo=1');
                  if (res) setStatusMsg('Live Output logo updated & active on all screens.');
                }}
                onSelectLogoUrl={onSelectGlobalLogo}
                onUpdateOverlay={onUpdateLiveLogoOverlay}
              />
            ),
          } satisfies WorkspaceTileConfig,
        ]
      : []),
  ];

  return (
    <WorkspaceTileBoard
      boardId="slides-studio"
      tiles={studioTiles}
      gridClassName="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
      boardLabel="Slides Studio"
    />
  );
}
