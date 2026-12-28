import type {
  LiveLogoOverlayConfig,
  PreparedSlide,
  ProjectionSlide,
  SlideTemplateType,
  VisualTheme,
} from './types.ts';
import { findCatalogThemeById } from './themeCatalog.ts';

export const DEFAULT_LIVE_LOGO_OVERLAY: LiveLogoOverlayConfig = {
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
};

export function sanitizeLiveLogoOverlay(
  raw: Partial<LiveLogoOverlayConfig> | null | undefined,
  prev?: LiveLogoOverlayConfig
): LiveLogoOverlayConfig {
  const base = prev ? { ...DEFAULT_LIVE_LOGO_OVERLAY, ...prev } : { ...DEFAULT_LIVE_LOGO_OVERLAY };
  if (!raw || typeof raw !== 'object') return base;
  const clampNum = (v: unknown, min: number, max: number, fb: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fb;
  const validPositions = new Set([
    'top-left',
    'top-center',
    'top-right',
    'bottom-left',
    'bottom-center',
    'bottom-right',
  ]);
  const validAnims = new Set(['none', 'rotate', 'spin3d', 'pulse']);
  const validShadows = new Set(['none', 'soft', 'strong']);
  const validGlows = new Set(['none', 'gold', 'white', 'custom']);
  const validBackdrops = new Set(['none', 'glass', 'circle']);

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
    position:
      typeof raw.position === 'string' && validPositions.has(raw.position)
        ? (raw.position as LiveLogoOverlayConfig['position'])
        : base.position,
    sizePx: Math.round(clampNum(raw.sizePx, 40, 280, base.sizePx)),
    opacity: clampNum(raw.opacity, 0.15, 1.0, base.opacity),
    offsetXPercent: clampNum(raw.offsetXPercent, 0, 25, base.offsetXPercent),
    offsetYPercent: clampNum(raw.offsetYPercent, 0, 25, base.offsetYPercent),
    animation:
      typeof raw.animation === 'string' && validAnims.has(raw.animation)
        ? (raw.animation as LiveLogoOverlayConfig['animation'])
        : base.animation,
    animationSpeed: clampNum(raw.animationSpeed, 0.25, 3.0, base.animationSpeed),
    shadow:
      typeof raw.shadow === 'string' && validShadows.has(raw.shadow)
        ? (raw.shadow as LiveLogoOverlayConfig['shadow'])
        : base.shadow,
    glow:
      typeof raw.glow === 'string' && validGlows.has(raw.glow)
        ? (raw.glow as LiveLogoOverlayConfig['glow'])
        : base.glow,
    glowColor: sanitizeHexColor(raw.glowColor, base.glowColor),
    glowIntensity: clampNum(raw.glowIntensity, 0.2, 1.5, base.glowIntensity),
    backdrop:
      typeof raw.backdrop === 'string' && validBackdrops.has(raw.backdrop)
        ? (raw.backdrop as LiveLogoOverlayConfig['backdrop'])
        : base.backdrop,
    showOnPreparedSlides:
      typeof raw.showOnPreparedSlides === 'boolean'
        ? raw.showOnPreparedSlides
        : base.showOnPreparedSlides,
  };
}

const SAFE_MEDIA_PATH_RE = /^\/api\/media\/(background|logo|portrait|flyer)\/[a-zA-Z0-9._-]+$/;
const SAFE_VIDEO_PATH_RE = /^\/api\/media\/(background|flyer)\/[a-zA-Z0-9._-]+\.(mp4|webm|mov|m4v|ogv|ogg)$/i;
const SAFE_ASSET_PATH_RE = /^\/(src\/)?assets\/[a-zA-Z0-9/._-]+$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif|bmp|avif|x-icon|tiff);base64,[A-Za-z0-9+/=]+$/;
const SAFE_HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export function isSafeMediaUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 20_000_000) return false;
  if (trimmed.includes('..')) return false;
  return (
    SAFE_MEDIA_PATH_RE.test(trimmed) ||
    SAFE_ASSET_PATH_RE.test(trimmed) ||
    SAFE_DATA_IMAGE_RE.test(trimmed)
  );
}

export function sanitizeHexColor(color: unknown, fallback: string): string {
  if (typeof color !== 'string') return fallback;
  const trimmed = color.trim();
  return SAFE_HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

const SAFE_SVG_DATA_URL_RE = /^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/;

export function isSafeSvgDataUrl(url: unknown): url is string {
  return typeof url === 'string' && url.length <= 2_000_000 && SAFE_SVG_DATA_URL_RE.test(url.trim());
}

export function isSafeVideoUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 500 || trimmed.includes('..')) return false;
  return SAFE_VIDEO_PATH_RE.test(trimmed);
}

export function isGifUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim().toLowerCase();
  return trimmed.endsWith('.gif') || trimmed.startsWith('data:image/gif;');
}

export function getThemeVideoSrc(theme: VisualTheme | null | undefined): string | null {
  if (!theme) return null;
  if (theme.videoUrl && isSafeVideoUrl(theme.videoUrl)) return theme.videoUrl;
  return null;
}

export function isAnimatedTheme(theme: VisualTheme | null | undefined): boolean {
  if (!theme) return false;
  if (theme.mediaKind === 'motion' || theme.mediaKind === 'gif' || theme.mediaKind === 'video') {
    return true;
  }
  if (theme.motionSpec || theme.videoUrl) return true;
  return isGifUrl(theme.imageUrl);
}

/**
 * Returns a safe <img> src for a VisualTheme (raster imageUrl, imageSpec base plate, or sanitized svgDataUrl).
 */
export function getThemeBackdropSrc(theme: VisualTheme | null | undefined): string | null {
  if (!theme) return null;
  if (theme.imageUrl && isSafeMediaUrl(theme.imageUrl)) return theme.imageUrl;
  if (theme.svgDataUrl && isSafeSvgDataUrl(theme.svgDataUrl)) return theme.svgDataUrl;
  return null;
}

export function findThemeById(
  id: string | null | undefined,
  themes: VisualTheme[]
): VisualTheme | undefined {
  if (!id) return undefined;
  return themes.find((t) => t.id === id) || findCatalogThemeById(id);
}

/**
 * Resolves the effective VisualTheme for any slide, applying the active universal sermon theme
 * to all non-prepared slides (scriptures, lyrics, hymns, quotes, key points, announcements, welcome).
 */
export function resolveSlideTheme(
  slide: Pick<ProjectionSlide, 'type' | 'themeId'> | null | undefined,
  themes: VisualTheme[],
  universalThemeId?: string | null
): VisualTheme {
  if (slide && slide.type !== 'prepared' && universalThemeId) {
    const universal = findThemeById(universalThemeId, themes);
    if (universal) return universal;
  }
  if (slide) {
    const matched = findThemeById(slide.themeId, themes);
    if (matched) return matched;
  }
  return themes[0];
}

export function createDefaultPreparedSlide(
  template: SlideTemplateType,
  order: number,
  churchName: string,
  defaultLogoUrl?: string | null
): PreparedSlide {
  const id = `ps-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const base: PreparedSlide = {
    id,
    name:
      template === 'announcement'
        ? 'New Announcement'
        : template === 'pastor_quote'
        ? 'Pastor Quote'
        : template === 'photo'
        ? 'Event Photo / Flyer'
        : template === 'custom'
        ? 'Custom Slide'
        : 'Welcome Slide',
    template,
    kicker:
      template === 'announcement'
        ? 'Church Announcement'
        : template === 'pastor_quote'
        ? 'Word For Today'
        : template === 'photo'
        ? 'Special Celebration'
        : template === 'custom'
        ? ''
        : 'Welcome',
    title:
      template === 'announcement'
        ? 'Midweek Prayer & Word Service'
        : template === 'pastor_quote'
        ? '“Faith is obedience in the presence of uncertainty.”'
        : template === 'photo'
        ? 'Congratulations on Your Wedding!'
        : template === 'custom'
        ? 'Custom Slide Title'
        : `Welcome to ${churchName || 'Our Sanctuary'}`,
    body:
      template === 'announcement'
        ? 'Join us this Wednesday at 6:00 PM in the Main Sanctuary for an evening of worship, Scripture study, and corporate prayer.'
        : template === 'pastor_quote'
        ? 'When you step out on God’s Word, heaven backs your obedience.'
        : template === 'photo'
        ? 'May the Lord bless and establish your home in joy and peace.'
        : template === 'custom'
        ? 'Type your custom message, prayer point, or service cue here.'
        : 'We are delighted to worship the Lord with you today.',
    footer:
      template === 'announcement'
        ? 'Wednesday · 6:00 PM · Main Sanctuary'
        : template === 'photo'
        ? 'Saturday · 11:00 AM · Main Auditorium'
        : churchName || '',
    speakerName: template === 'pastor_quote' ? 'Pastor David Adeyemi' : '',
    speakerRole: template === 'pastor_quote' ? 'Senior Pastor' : '',
    themeId:
      template === 'pastor_quote'
        ? 'theme-sermon'
        : template === 'announcement'
        ? 'theme-broadcast-clean'
        : 'theme-worship',
    backgroundImageUrl: undefined,
    backgroundVideoUrl: undefined,
    backgroundColor: undefined,
    scrimOpacity: template === 'photo' ? 0.38 : 0.62,
    photoMode: template === 'photo' ? 'plain' : 'overlay',
    photoFit: template === 'photo' ? 'contain' : 'cover',
    overlayPosition: 'bottom',
    portraitUrl: undefined,
    portraitSide: 'left',
    portraitFit: 'cover',
    showLogo: template !== 'photo',
    logoUrl: isSafeMediaUrl(defaultLogoUrl) ? defaultLogoUrl : undefined,
    logoPosition: 'top-left',
    logoSize: 'md',
    showChurchName: template !== 'photo',
    churchNameOverride: '',
    fontFamily: template === 'pastor_quote' ? 'serif' : 'sans',
    fontWeight: 'bold',
    titleSizePx: template === 'pastor_quote' ? 92 : template === 'welcome' ? 124 : 108,
    bodySizePx: template === 'pastor_quote' ? 56 : 62,
    textColor: '#F8FAFC',
    accentColor: '#D4A853',
    textAlign: template === 'pastor_quote' ? 'left' : 'center',
    order,
    updatedAt: now,
  };
  return base;
}

export function createBuiltInServicePresetSlides(
  churchName: string,
  defaultLogoUrl?: string | null
): PreparedSlide[] {
  const now = new Date().toISOString();
  const safeLogo = isSafeMediaUrl(defaultLogoUrl) ? defaultLogoUrl : undefined;
  const cleanChurch = (churchName || 'Grace Covenant Sanctuary').trim();

  return [
    {
      ...createDefaultPreparedSlide('custom', 0, cleanChurch, safeLogo),
      id: 'preset-prayer-session',
      presetKey: 'prayer_session',
      name: 'Prayer Session',
      template: 'custom',
      kicker: 'Corporate Intercession',
      title: 'Prayer Session',
      body: 'Let us lift our hearts and voices before the Lord in united prayer.',
      footer: cleanChurch,
      themeId: 'theme-altar',
      fontFamily: 'serif',
      titleSizePx: 120,
      bodySizePx: 58,
      scrimOpacity: 0.62,
      order: 0,
      updatedAt: now,
    },
    {
      ...createDefaultPreparedSlide('custom', 1, cleanChurch, safeLogo),
      id: 'preset-choir-selection',
      presetKey: 'choir_selection',
      name: 'Choir Selection',
      template: 'custom',
      kicker: 'Special Ministration',
      title: 'Choir Selection',
      body: 'Preparing our hearts to receive the ministry of the Sanctuary Choir.',
      footer: cleanChurch,
      themeId: 'theme-praise',
      fontFamily: 'display',
      titleSizePx: 120,
      bodySizePx: 58,
      scrimOpacity: 0.6,
      order: 1,
      updatedAt: now,
    },
    {
      ...createDefaultPreparedSlide('custom', 2, cleanChurch, safeLogo),
      id: 'preset-praise-worship',
      presetKey: 'praise_worship',
      name: 'Praise and Worship',
      template: 'custom',
      kicker: 'Worship & Adoration',
      title: 'Praise & Worship',
      body: 'Enter into His gates with thanksgiving, and into His courts with praise.',
      footer: cleanChurch,
      themeId: 'theme-worship',
      fontFamily: 'sans',
      titleSizePx: 124,
      bodySizePx: 58,
      scrimOpacity: 0.58,
      order: 2,
      updatedAt: now,
    },
    {
      ...createDefaultPreparedSlide('announcement', 3, cleanChurch, safeLogo),
      id: 'preset-announcements',
      presetKey: 'announcements',
      name: 'Announcements',
      template: 'announcement',
      kicker: 'Church Family News',
      title: 'Announcements',
      body: 'Stay connected with upcoming fellowships, midweek services, and ministry updates.',
      footer: cleanChurch,
      themeId: 'theme-broadcast-clean',
      fontFamily: 'sans',
      titleSizePx: 116,
      bodySizePx: 58,
      scrimOpacity: 0.45,
      order: 3,
      updatedAt: now,
    },
  ];
}

export function preparedSlideToProjectionSlide(
  ps: PreparedSlide,
  churchName: string,
  defaultLogoUrl?: string | null
): ProjectionSlide {
  const effectiveLogo = isSafeMediaUrl(ps.logoUrl)
    ? ps.logoUrl
    : isSafeMediaUrl(defaultLogoUrl)
    ? defaultLogoUrl
    : undefined;
  const effectiveChurch = (ps.churchNameOverride || churchName || '').trim();
  const safeBg = isSafeMediaUrl(ps.backgroundImageUrl) ? ps.backgroundImageUrl : undefined;
  const safeVideo = isSafeVideoUrl(ps.backgroundVideoUrl) ? ps.backgroundVideoUrl : undefined;
  const safePortrait = isSafeMediaUrl(ps.portraitUrl) ? ps.portraitUrl : undefined;

  return {
    id: `slide-prepared-${ps.id}-${Date.now()}`,
    preparedSlideId: ps.id,
    type: 'prepared',
    title: ps.title || ps.name,
    body: ps.body || '',
    subtitle: ps.name,
    metadataLine: effectiveChurch || undefined,
    themeId: ps.themeId || 'theme-broadcast-clean',
    verifiedSource: 'Prepared Slides',
    confidence: 1,
    timestamp: new Date().toISOString(),
    customLayout: {
      template: ps.template,
      presetKey: ps.presetKey,
      kicker: ps.kicker || undefined,
      footer: ps.footer || undefined,
      speakerName: ps.speakerName || undefined,
      speakerRole: ps.speakerRole || undefined,
      backgroundImageUrl: safeBg,
      backgroundVideoUrl: safeVideo,
      backgroundColor: ps.backgroundColor ? sanitizeHexColor(ps.backgroundColor, '#0B0D11') : undefined,
      scrimOpacity: typeof ps.scrimOpacity === 'number' ? Math.min(0.92, Math.max(0, ps.scrimOpacity)) : 0.58,
      photoMode: ps.photoMode === 'plain' ? 'plain' : 'overlay',
      photoFit: ps.photoFit === 'contain' ? 'contain' : 'cover',
      overlayPosition:
        ps.overlayPosition === 'top' || ps.overlayPosition === 'center' ? ps.overlayPosition : 'bottom',
      portraitUrl: safePortrait,
      portraitSide: ps.portraitSide === 'right' ? 'right' : 'left',
      portraitFit: ps.portraitFit === 'contain' ? 'contain' : 'cover',
      showLogo: Boolean(ps.showLogo),
      logoUrl: effectiveLogo,
      logoPosition:
        ps.logoPosition === 'top-right' ||
        ps.logoPosition === 'bottom-left' ||
        ps.logoPosition === 'bottom-right'
          ? ps.logoPosition
          : 'top-left',
      logoSize: ps.logoSize === 'sm' || ps.logoSize === 'lg' ? ps.logoSize : 'md',
      showChurchName: Boolean(ps.showChurchName),
      churchNameText: effectiveChurch || undefined,
      fontFamily:
        ps.fontFamily === 'serif' || ps.fontFamily === 'display' || ps.fontFamily === 'mono'
          ? ps.fontFamily
          : 'sans',
      fontWeight:
        ps.fontWeight === 'semibold' || ps.fontWeight === 'extrabold' ? ps.fontWeight : 'bold',
      titleSizePx: Math.min(240, Math.max(28, Number(ps.titleSizePx) || 108)),
      bodySizePx: Math.min(180, Math.max(22, Number(ps.bodySizePx) || 60)),
      textColor: sanitizeHexColor(ps.textColor, '#F8FAFC'),
      accentColor: sanitizeHexColor(ps.accentColor, '#D4A853'),
      textAlign: ps.textAlign === 'left' || ps.textAlign === 'right' ? ps.textAlign : 'center',
    },
  };
}

export interface ChronologicalHymnCue {
  cueIndex: number;
  totalCues: number;
  songId: string;
  sectionId: string;
  sectionIndex: number;
  sectionLabel: string;
  chunkIndex: number;
  chunkCount: number;
  startLineIndex: number;
  lines: string[];
  nextLinePreview: string | null;
}

/**
 * Flattens a hymn/song chronologically into readable 2-line chunks across all sections.
 * Long verses/stanzas split cleanly into sequential cues (e.g. Stanza 1 (1/3), (2/3), (3/3))
 * before advancing smoothly into the next stanza or chorus.
 */
export function buildChronologicalHymnCues(
  song: import('./types.ts').SongRecord,
  maxLinesPerCue = 2
): ChronologicalHymnCue[] {
  const safeMax = Math.max(1, Math.min(4, Math.round(maxLinesPerCue)));
  const rawCues: Array<Omit<ChronologicalHymnCue, 'cueIndex' | 'totalCues' | 'nextLinePreview'>> = [];

  for (let sectionIndex = 0; sectionIndex < song.sections.length; sectionIndex++) {
    const section = song.sections[sectionIndex];
    const cleanLines = (section.lines || []).map((l) => l.trim()).filter(Boolean);
    if (cleanLines.length === 0) continue;

    const chunks: Array<{ startLineIndex: number; lines: string[] }> = [];
    for (let i = 0; i < cleanLines.length; i += safeMax) {
      chunks.push({
        startLineIndex: i,
        lines: cleanLines.slice(i, i + safeMax),
      });
    }

    const chunkCount = chunks.length;
    for (let chunkIndex = 0; chunkIndex < chunkCount; chunkIndex++) {
      rawCues.push({
        songId: song.id,
        sectionId: section.id,
        sectionIndex,
        sectionLabel: section.label,
        chunkIndex,
        chunkCount,
        startLineIndex: chunks[chunkIndex].startLineIndex,
        lines: chunks[chunkIndex].lines,
      });
    }
  }

  const totalCues = rawCues.length;
  return rawCues.map((cue, idx) => ({
    ...cue,
    cueIndex: idx,
    totalCues,
    nextLinePreview: rawCues[idx + 1]?.lines[0] || null,
  }));
}

export function findHymnCueIndexForPosition(
  cues: ChronologicalHymnCue[],
  sectionId?: string | null,
  lineIndex = 0
): number {
  if (cues.length === 0) return 0;
  if (!sectionId) return 0;
  const matching = cues.filter((c) => c.sectionId === sectionId);
  if (matching.length === 0) return 0;
  const safeLine = Math.max(0, Number.isFinite(lineIndex) ? Math.floor(lineIndex) : 0);
  for (const c of matching) {
    const endLine = c.startLineIndex + c.lines.length - 1;
    if (safeLine >= c.startLineIndex && safeLine <= endLine) {
      return c.cueIndex;
    }
  }
  return matching[0].cueIndex;
}

export function findHymnCueIndexForSlide(
  song: import('./types.ts').SongRecord,
  slide: ProjectionSlide | null | undefined,
  lyricSync?: { songId?: string | null; sectionId?: string | null; lineIndex?: number } | null,
  maxLinesPerCue = 2
): number {
  const cues = buildChronologicalHymnCues(song, maxLinesPerCue);
  if (cues.length === 0) return 0;

  if (
    slide &&
    slide.songId === song.id &&
    typeof slide.hymnCueIndex === 'number' &&
    slide.hymnCueIndex >= 0 &&
    slide.hymnCueIndex < cues.length
  ) {
    return slide.hymnCueIndex;
  }

  if (slide && slide.songId === song.id && slide.sectionId) {
    return findHymnCueIndexForPosition(cues, slide.sectionId, slide.lineIndex ?? 0);
  }

  if (slide?.body) {
    const slideFirstLine = slide.body
      .split('\n')
      .map((l) => l.trim().toLowerCase())
      .find(Boolean);
    if (slideFirstLine) {
      const exactBody = slide.body.trim().toLowerCase();
      const bodyMatch = cues.find((c) => c.lines.join('\n').trim().toLowerCase() === exactBody);
      if (bodyMatch) return bodyMatch.cueIndex;

      // Also match when slide subtitle names the section + first line
      const subLabel = (slide.subtitle || '').split('·')[0].replace(/\s*\(\d+\/\d+\)\s*$/, '').trim().toLowerCase();
      const lineMatch = cues.find(
        (c) =>
          (!subLabel || c.sectionLabel.toLowerCase() === subLabel) &&
          c.lines.some((l) => l.trim().toLowerCase() === slideFirstLine)
      );
      if (lineMatch) return lineMatch.cueIndex;
    }
  }

  if (lyricSync && lyricSync.songId === song.id && lyricSync.sectionId) {
    return findHymnCueIndexForPosition(cues, lyricSync.sectionId, lyricSync.lineIndex ?? 0);
  }

  if (slide?.subtitle) {
    const subLabel = slide.subtitle.split('·')[0].replace(/\s*\(\d+\/\d+\)\s*$/, '').trim().toLowerCase();
    const secMatch = cues.find((c) => c.sectionLabel.toLowerCase() === subLabel);
    if (secMatch) return secMatch.cueIndex;
  }

  return 0;
}

export function buildChronologicalHymnSlide(
  song: import('./types.ts').SongRecord,
  cueIndex: number,
  maxLinesPerCue = 2
): ProjectionSlide | null {
  const cues = buildChronologicalHymnCues(song, maxLinesPerCue);
  if (cues.length === 0) return null;
  const clampedIdx = Math.max(0, Math.min(cues.length - 1, cueIndex));
  const cue = cues[clampedIdx];
  const isHymn = song.category === 'hymn';
  const editionMeta =
    isHymn && song.hymnalEdition
      ? `${song.hymnalEdition}${song.hymnNumber ? ` #${song.hymnNumber}` : ''}`
      : song.artistOrAuthor;
  const partSuffix = cue.chunkCount > 1 ? ` (${cue.chunkIndex + 1}/${cue.chunkCount})` : '';

  return {
    id: `slide-song-${song.id}-${cue.sectionId}-c${cue.chunkIndex}-${Date.now()}`,
    type: isHymn ? 'hymn' : 'lyric',
    title: song.title,
    body: cue.lines.join('\n'),
    subtitle: `${cue.sectionLabel}${partSuffix} · ${song.title}`,
    nextLinePreview: cue.nextLinePreview || undefined,
    metadataLine: editionMeta,
    verifiedSource: song.source,
    themeId: isHymn
      ? 'theme-scripture'
      : song.tempoBpm && song.tempoBpm > 95
      ? 'theme-praise'
      : 'theme-worship',
    confidence: 0.96,
    songId: song.id,
    sectionId: cue.sectionId,
    lineIndex: cue.startLineIndex,
    chunkIndex: cue.chunkIndex,
    chunkCount: cue.chunkCount,
    hymnCueIndex: cue.cueIndex,
    hymnTotalCues: cue.totalCues,
    timestamp: new Date().toISOString(),
  };
}

