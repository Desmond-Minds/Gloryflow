import type {
  PreparedSlide,
  ProjectionSlide,
  SlideTemplateType,
  VisualTheme,
} from './types.ts';
import { findCatalogThemeById } from './themeCatalog.ts';

const SAFE_MEDIA_PATH_RE = /^\/api\/media\/(background|logo|portrait|flyer)\/[a-zA-Z0-9._-]+$/;
const SAFE_VIDEO_PATH_RE = /^\/api\/media\/background\/[a-zA-Z0-9._-]+\.(mp4|webm)$/i;
const SAFE_ASSET_PATH_RE = /^\/(src\/)?assets\/[a-zA-Z0-9/._-]+$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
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
        : 'Welcome Slide',
    template,
    kicker:
      template === 'announcement'
        ? 'Church Announcement'
        : template === 'pastor_quote'
        ? 'Word For Today'
        : template === 'photo'
        ? 'Special Celebration'
        : 'Welcome',
    title:
      template === 'announcement'
        ? 'Midweek Prayer & Word Service'
        : template === 'pastor_quote'
        ? '“Faith is obedience in the presence of uncertainty.”'
        : template === 'photo'
        ? 'Congratulations on Your Wedding!'
        : `Welcome to ${churchName || 'Our Sanctuary'}`,
    body:
      template === 'announcement'
        ? 'Join us this Wednesday at 6:00 PM in the Main Sanctuary for an evening of worship, Scripture study, and corporate prayer.'
        : template === 'pastor_quote'
        ? 'When you step out on God’s Word, heaven backs your obedience.'
        : template === 'photo'
        ? 'May the Lord bless and establish your home in joy and peace.'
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
    titleSizePx: template === 'pastor_quote' ? 68 : template === 'welcome' ? 92 : 76,
    bodySizePx: template === 'pastor_quote' ? 38 : 42,
    textColor: '#F8FAFC',
    accentColor: '#D4A853',
    textAlign: template === 'pastor_quote' ? 'left' : 'center',
    order,
    updatedAt: now,
  };
  return base;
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
      kicker: ps.kicker || undefined,
      footer: ps.footer || undefined,
      speakerName: ps.speakerName || undefined,
      speakerRole: ps.speakerRole || undefined,
      backgroundImageUrl: safeBg,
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
      titleSizePx: Math.min(160, Math.max(24, Number(ps.titleSizePx) || 72)),
      bodySizePx: Math.min(120, Math.max(18, Number(ps.bodySizePx) || 40)),
      textColor: sanitizeHexColor(ps.textColor, '#F8FAFC'),
      accentColor: sanitizeHexColor(ps.accentColor, '#D4A853'),
      textAlign: ps.textAlign === 'left' || ps.textAlign === 'right' ? ps.textAlign : 'center',
    },
  };
}
