import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_LIVE_LOGO_OVERLAY,
  isAnimatedTheme,
  isSafeMediaUrl,
  isSafeVideoUrl,
} from '../../shared/slideUtils.ts';
import type {
  LiveLogoOverlayConfig,
  ProjectionSlide,
  StageTypographySettings,
  VisualTheme,
} from '../../shared/types.ts';
import { ThemeBackdrop } from './ThemeBackdropRenderer.tsx';

export const DEFAULT_STAGE_TYPOGRAPHY: StageTypographySettings = {
  fontSizeMode: 'auto',
  fontSizeScale: 1.0,
  customFontSizePx: 84,
  fontWeight: 'bold',
  fontFamily: 'sans',
  textAlign: 'center',
  textTransform: 'none',
  textShadow: 'strong',
  lineHeight: 1.18,
  referenceScale: 1.0,
  paddingPercent: 4.5,
  showTopHeader: true,
  autoOpenOnExternalDisplay: true,
  preferredDisplayId: null,
};

interface StageCanvasProps {
  slide: ProjectionSlide;
  theme: VisualTheme;
  typography?: StageTypographySettings;
  blackout?: boolean;
  clearTextOnly?: boolean;
  lowerThirdMode?: boolean;
  isPreview?: boolean;
  isStageOutput?: boolean;
  motionSpeed?: number;
  motionPaused?: boolean;
  showLiveCaption?: boolean;
  liveCaptionText?: string | null;
  liveCaptionPosition?: 'bottom' | 'top';
  liveCaptionIsInterim?: boolean;
  liveCaptionScale?: number;
  liveLogoUrl?: string | null;
  liveLogoOverlay?: LiveLogoOverlayConfig | null;
  className?: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isHexDark(hex?: string): boolean {
  if (!hex) return false;
  const m = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return false;
  const raw = m[1];
  const r = parseInt(raw.length === 3 ? raw[0] + raw[0] : raw.slice(0, 2), 16) / 255;
  const g = parseInt(raw.length === 3 ? raw[1] + raw[1] : raw.slice(2, 4), 16) / 255;
  const b = parseInt(raw.length === 3 ? raw[2] + raw[2] : raw.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.42;
}

export function StageCanvas({
  slide,
  theme,
  typography,
  blackout = false,
  clearTextOnly = false,
  lowerThirdMode = false,
  isPreview = false,
  isStageOutput = false,
  motionSpeed = 1,
  motionPaused = false,
  showLiveCaption = false,
  liveCaptionText = null,
  liveCaptionPosition = 'bottom',
  liveCaptionIsInterim = false,
  liveCaptionScale = 1,
  liveLogoUrl = null,
  liveLogoOverlay = null,
  className = '',
}: StageCanvasProps) {
  const typo: StageTypographySettings = {
    ...DEFAULT_STAGE_TYPOGRAPHY,
    ...(typography || {}),
  };

  const containerRef = useRef<HTMLDivElement | null>(null);
  const fitAreaRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLDivElement | null>(null);

  const [box, setBox] = useState<{ w: number; h: number }>(() =>
    isStageOutput && typeof window !== 'undefined'
      ? { w: window.innerWidth || 1920, h: window.innerHeight || 1080 }
      : { w: 640, h: 360 }
  );

  // Proportional scale relative to a 1920x1080 projector so Preview & Live HDMI match WYSIWYG
  const scale = clamp(Math.min(box.w / 1920, box.h / 1080), 0.16, 2.6);

  const [fittedPx, setFittedPx] = useState<number>(() => Math.max(10, Math.round(78 * scale)));
  const [fitVersion, setFitVersion] = useState(0);
  const wasHiddenRef = useRef(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 20 || rect.height <= 20) {
        wasHiddenRef.current = true;
        return;
      }
      if (wasHiddenRef.current) {
        wasHiddenRef.current = false;
        setFitVersion((v) => v + 1);
      }
      setBox((prev) =>
        Math.abs(prev.w - rect.width) > 1 || Math.abs(prev.h - rect.height) > 1
          ? { w: rect.width, h: rect.height }
          : prev
      );
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const isBlankFallback =
    slide.type === 'blank' || (!slide.title?.trim() && !slide.body?.trim());
  const displayBody =
    slide.type === 'sermon_overview'
      ? slide.title || 'Sunday Sermon'
      : isBlankFallback
      ? slide.subtitle || 'Welcome to Service'
      : slide.type === 'quotation'
      ? `“${slide.body}”`
      : slide.body;
  const hasVisibleCaption = Boolean(showLiveCaption && liveCaptionText?.trim() && !blackout);

  // EasyWorship-style bold auto-fit: binary search the largest crisp size that fills the stage box without clipping
  useLayoutEffect(() => {
    if (blackout || clearTextOnly || lowerThirdMode || slide.customLayout) return;

    if (typo.fontSizeMode === 'custom') {
      const target = Math.max(9, Math.round(clamp(typo.customFontSizePx, 28, 220) * scale));
      setFittedPx(target);
      if (textRef.current) textRef.current.style.fontSize = `${target}px`;
      return;
    }

    const fitEl = fitAreaRef.current;
    const textEl = textRef.current;
    if (!fitEl || !textEl) return;

    const availH = fitEl.clientHeight;
    const availW = fitEl.clientWidth;
    if (availH < 24 || availW < 40) return;

    const userScale = clamp(typo.fontSizeScale || 1.0, 0.55, 2.2);
    const hasSecondary = Boolean(slide.secondaryBody);
    const maxAt1080 = hasSecondary ? 116 : 168;
    const minPx = Math.max(9, Math.floor(28 * scale));
    const maxPx = Math.max(minPx + 2, Math.floor(maxAt1080 * scale * userScale));

    let lo = minPx;
    let hi = maxPx;
    let best = minPx;

    for (let i = 0; i < 10; i++) {
      const mid = Math.floor((lo + hi) / 2);
      textEl.style.fontSize = `${mid}px`;
      const fitsHeight = fitEl.scrollHeight <= availH + 2;
      const fitsWidth = textEl.scrollWidth <= availW + 2;
      if (fitsHeight && fitsWidth) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    textEl.style.fontSize = `${best}px`;
    setFittedPx(best);
  }, [
    blackout,
    clearTextOnly,
    lowerThirdMode,
    box.w,
    box.h,
    scale,
    displayBody,
    slide.secondaryBody,
    slide.type,
    slide.title,
    typo.fontSizeMode,
    typo.fontSizeScale,
    typo.customFontSizePx,
    typo.fontFamily,
    typo.fontWeight,
    typo.lineHeight,
    typo.textTransform,
    typo.paddingPercent,
    typo.referenceScale,
    typo.showTopHeader,
    fitVersion,
    hasVisibleCaption,
    liveCaptionPosition,
  ]);

  const layout = slide.customLayout;
  const customVideoSrc =
    layout && isSafeVideoUrl(layout.backgroundVideoUrl) ? layout.backgroundVideoUrl : undefined;
  const customBgSrc =
    layout && !customVideoSrc && isSafeMediaUrl(layout.backgroundImageUrl)
      ? layout.backgroundImageUrl
      : undefined;
  const effectiveTheme = useMemo<VisualTheme>(() => {
    if (customVideoSrc) {
      return { ...theme, videoUrl: customVideoSrc, backdropType: 'video' };
    }
    return theme;
  }, [theme, customVideoSrc]);

  const isLightTheme =
    effectiveTheme.tone === 'light' || (!effectiveTheme.tone && isHexDark(effectiveTheme.textColor));
  const textColorResolved = effectiveTheme.textColor || (isLightTheme ? '#0F172A' : '#F8FAFC');
  const accentColorResolved = effectiveTheme.accentColor || (isLightTheme ? '#92400E' : '#F0C76E');

  const outerShapeClass = isStageOutput
    ? `relative w-full h-full overflow-hidden select-none ${isLightTheme ? 'bg-[#F5F2EB]' : 'bg-[#080A0F]'}`
    : `relative aspect-video w-full overflow-hidden select-none ${isLightTheme ? 'bg-[#F5F2EB]' : 'bg-[#080A0F]'}`;

  if (blackout) {
    return (
      <div
        ref={containerRef}
        className={`${outerShapeClass} !bg-black flex items-center justify-center ${className}`}
      >
        {isPreview && (
          <span className="text-xs font-mono-tabular text-neutral-500 tracking-wide">
            OUTPUT BLACKOUT ACTIVE
          </span>
        )}
      </div>
    );
  }

  const useSerif =
    typo.fontFamily === 'serif' ||
    (typo.fontFamily === 'auto' &&
      (theme.fontStyle === 'serif' || slide.type === 'scripture' || slide.type === 'quotation'));

  const weightClass =
    typo.fontWeight === 'extrabold'
      ? 'font-extrabold'
      : typo.fontWeight === 'semibold'
      ? 'font-semibold'
      : 'font-bold';

  const shadowValue =
    typo.textShadow === 'none'
      ? 'none'
      : isLightTheme
      ? typo.textShadow === 'soft'
        ? `0 ${Math.max(1, Math.round(2 * scale))}px ${Math.max(3, Math.round(10 * scale))}px rgba(255,255,255,0.65)`
        : `0 ${Math.max(1, Math.round(2 * scale))}px ${Math.max(4, Math.round(14 * scale))}px rgba(255,255,255,0.9), 0 0 ${Math.max(2, Math.round(4 * scale))}px rgba(255,255,255,0.85)`
      : typo.textShadow === 'soft'
      ? `0 ${Math.max(1, Math.round(3 * scale))}px ${Math.max(4, Math.round(14 * scale))}px rgba(0,0,0,0.65)`
      : `0 ${Math.max(1, Math.round(4 * scale))}px ${Math.max(6, Math.round(22 * scale))}px rgba(0,0,0,0.92), 0 ${Math.max(1, Math.round(2 * scale))}px ${Math.max(2, Math.round(6 * scale))}px rgba(0,0,0,0.95)`;

  const padPct = clamp(typo.paddingPercent ?? 4.5, 2, 10);
  const refScale = clamp(typo.referenceScale ?? 1.0, 0.7, 1.8);
  const topHeaderPx = Math.max(7, Math.round(26 * scale));
  const categoryPx = Math.max(8, Math.round(32 * scale * refScale));
  const refFooterPx = Math.max(9, Math.round(48 * scale * refScale));
  const secondaryPx = Math.max(8, Math.round(fittedPx * 0.62));
  const bottomCuePx = Math.max(8, Math.round(24 * scale));
  const alignClass = typo.textAlign === 'left' ? 'items-start text-left' : 'items-center text-center';
  const scrimBoost = typo.textShadow === 'strong' ? 0.2 : 0.14;
  const animatedBg =
    !slide.customSvgBackdrop &&
    !customBgSrc &&
    !(layout?.backgroundColor && !customVideoSrc) &&
    isAnimatedTheme(effectiveTheme);

  const trimmedCaption =
    showLiveCaption && liveCaptionText && !blackout
      ? liveCaptionText.replace(/\s+/g, ' ').trim()
      : '';
  const visibleCaption =
    trimmedCaption.length > 175
      ? `…${trimmedCaption.slice(-172).replace(/^\S*\s+/, '')}`
      : trimmedCaption;
  const captionScale = clamp(liveCaptionScale ?? 1, 0.6, 2.0);
  const captionOverlay = visibleCaption ? (
    <div
      className={`pointer-events-none absolute inset-x-0 z-30 flex justify-center ${
        liveCaptionPosition === 'top' ? 'top-0' : 'bottom-0'
      }`}
      style={{
        padding: `${Math.max(5, Math.round(24 * scale))}px ${Math.max(8, Math.round(56 * scale))}px`,
      }}
    >
      <div
        className={`max-w-[94%] rounded-md border backdrop-blur-md text-center shadow-lg ${
          isLightTheme
            ? 'bg-slate-950/82 border-slate-900/30 text-white'
            : 'bg-black/82 border-white/18 text-white'
        }`}
        style={{
          padding: `${Math.max(3, Math.round(12 * scale * Math.min(1.35, captionScale)))}px ${Math.max(8, Math.round(28 * scale * Math.min(1.25, captionScale)))}px`,
        }}
      >
        <p
          className={`font-semibold leading-snug line-clamp-3 ${
            liveCaptionIsInterim ? 'text-amber-100/95' : 'text-white'
          }`}
          style={{
            fontSize: `${Math.max(8, Math.round(34 * scale * captionScale))}px`,
            textShadow: '0 1px 4px rgba(0,0,0,0.9)',
          }}
        >
          {visibleCaption}
        </p>
      </div>
    </div>
  ) : null;

  const layoutFontClass = layout
    ? layout.fontFamily === 'serif'
      ? 'font-stage-serif'
      : layout.fontFamily === 'display'
      ? 'font-display'
      : layout.fontFamily === 'mono'
      ? 'font-mono-tabular'
      : ''
    : '';

  const renderCustomLayoutForeground = () => {
    if (!layout) return null;
    const isPlainPhoto = layout.template === 'photo' && layout.photoMode === 'plain';
    const isPortrait = layout.template === 'pastor_quote' && Boolean(layout.portraitUrl);
    const customWeightClass =
      layout.fontWeight === 'extrabold'
        ? 'font-extrabold'
        : layout.fontWeight === 'semibold'
        ? 'font-semibold'
        : 'font-bold';
    const customAlign =
      layout.textAlign === 'left'
        ? 'items-start text-left'
        : layout.textAlign === 'right'
        ? 'items-end text-right'
        : 'items-center text-center';
    const textColor = layout.textColor || effectiveTheme.textColor || '#F8FAFC';
    const accentColor = layout.accentColor || effectiveTheme.accentColor || '#D4A853';
    const rawTitleSize = clamp(layout.titleSizePx ?? 108, 28, 240);
    const rawBodySize = clamp(layout.bodySizePx ?? 60, 22, 180);
    const titlePx = Math.max(13, Math.round(rawTitleSize * scale));
    const bodyPx = Math.max(11, Math.round(rawBodySize * scale));
    const kickerPx = Math.max(9, Math.round(clamp(rawTitleSize * 0.36, 34, 72) * scale));
    const footerPx = Math.max(9, Math.round(clamp(rawBodySize * 0.62, 34, 68) * scale));
    const logoH =
      layout.logoSize === 'lg'
        ? Math.max(24, Math.round(132 * scale))
        : layout.logoSize === 'sm'
        ? Math.max(14, Math.round(64 * scale))
        : Math.max(18, Math.round(96 * scale));
    const churchNamePx =
      layout.logoSize === 'lg'
        ? Math.max(11, Math.round(38 * scale))
        : layout.logoSize === 'sm'
        ? Math.max(8, Math.round(24 * scale))
        : Math.max(10, Math.round(32 * scale));
    const cornerPosClass =
      layout.logoPosition === 'top-right'
        ? 'top-[4%] right-[4%] flex-row-reverse text-right'
        : layout.logoPosition === 'bottom-left'
        ? 'bottom-[4%] left-[4%]'
        : layout.logoPosition === 'bottom-right'
        ? 'bottom-[4%] right-[4%] flex-row-reverse text-right'
        : 'top-[4%] left-[4%]';
    const safeLogoUrl = isSafeMediaUrl(layout.logoUrl) ? layout.logoUrl : undefined;
    const safePortraitUrl = isSafeMediaUrl(layout.portraitUrl) ? layout.portraitUrl : undefined;
    // Avoid duplicating the exact same church logo when the persistent global live logo overlay is active on prepared slides
    const globalOverlayActiveHere =
      !blackout &&
      isSafeMediaUrl(liveLogoUrl) &&
      (liveLogoOverlay?.enabled ?? true) &&
      (liveLogoOverlay?.showOnPreparedSlides ?? true);
    const renderPerSlideLogoImg =
      layout.showLogo &&
      Boolean(safeLogoUrl) &&
      !(globalOverlayActiveHere && safeLogoUrl === liveLogoUrl);
    const showBrandBadge =
      !clearTextOnly &&
      !lowerThirdMode &&
      (renderPerSlideLogoImg ||
        (layout.showChurchName && Boolean(layout.churchNameText)));
    const scrim = clamp(layout.scrimOpacity ?? (isPlainPhoto ? 0 : 0.6), 0, 0.92);
    const customShadow = `0 ${Math.max(1, Math.round(3 * scale))}px ${Math.max(6, Math.round(18 * scale))}px rgba(0,0,0,0.88)`;
    const overlayJustify =
      layout.template === 'photo'
        ? layout.overlayPosition === 'top'
          ? 'justify-start'
          : layout.overlayPosition === 'center'
          ? 'justify-center'
          : 'justify-end'
        : 'justify-center';

    return (
      <>
        {!isPlainPhoto && scrim > 0 && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                layout.template === 'photo' && layout.overlayPosition === 'bottom'
                  ? `linear-gradient(to top, rgba(4,6,12,${Math.min(0.95, scrim + 0.28)}) 0%, rgba(4,6,12,${scrim * 0.72}) 48%, rgba(4,6,12,${scrim * 0.15}) 100%)`
                  : layout.template === 'photo' && layout.overlayPosition === 'top'
                  ? `linear-gradient(to bottom, rgba(4,6,12,${Math.min(0.95, scrim + 0.28)}) 0%, rgba(4,6,12,${scrim * 0.72}) 48%, rgba(4,6,12,${scrim * 0.15}) 100%)`
                  : `radial-gradient(circle at 50% 48%, rgba(4,6,12,${Math.min(0.94, scrim + 0.1)}) 0%, rgba(4,6,12,${scrim}) 100%)`,
            }}
          />
        )}

        {showBrandBadge && (
          <div
            className={`absolute z-20 flex items-center max-w-[60%] ${cornerPosClass}`}
            style={{ gap: `${Math.max(5, Math.round(18 * scale))}px` }}
          >
            {renderPerSlideLogoImg && safeLogoUrl && (
              <img
                src={safeLogoUrl}
                alt="Slide logo"
                style={{ height: `${logoH}px`, maxWidth: `${logoH * 2.2}px` }}
                className="object-contain shrink-0 drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)]"
              />
            )}
            {layout.showChurchName && layout.churchNameText && (
              <span
                className="font-bold tracking-wide text-white/95 truncate"
                style={{ fontSize: `${churchNamePx}px`, textShadow: customShadow }}
              >
                {layout.churchNameText}
              </span>
            )}
          </div>
        )}

        {!clearTextOnly && !isPlainPhoto && (
          <div
            className={`relative z-10 h-full w-full flex flex-col ${overlayJustify}`}
            style={{
              padding: `${Math.max(4, Math.round((showBrandBadge ? 84 : 52) * scale))}px ${Math.max(6, Math.round(70 * scale))}px`,
            }}
          >
            {isPortrait && safePortraitUrl ? (
              <div
                className={`w-full h-full flex items-center ${
                  layout.portraitSide === 'right' ? 'flex-row-reverse' : 'flex-row'
                }`}
                style={{ gap: `${Math.max(10, Math.round(72 * scale))}px` }}
              >
                <div
                  className="w-[36%] h-[78%] shrink-0 overflow-hidden border border-white/20 bg-black/40 shadow-2xl"
                  style={{ borderRadius: `${Math.max(6, Math.round(20 * scale))}px` }}
                >
                  <img
                    src={safePortraitUrl}
                    alt={layout.speakerName || 'Speaker portrait'}
                    className={`w-full h-full ${
                      layout.portraitFit === 'contain' ? 'object-contain' : 'object-cover object-top'
                    }`}
                  />
                </div>
                <div
                  className={`flex-1 min-w-0 flex flex-col justify-center ${customAlign}`}
                  style={{ gap: `${Math.max(4, Math.round(22 * scale))}px` }}
                >
                  {layout.kicker && (
                    <p
                      className="uppercase tracking-[0.16em] font-bold"
                      style={{ fontSize: `${kickerPx}px`, color: accentColor, textShadow: customShadow }}
                    >
                      {layout.kicker}
                    </p>
                  )}
                  {slide.title && (
                    <h2
                      className={`${customWeightClass} leading-[1.15] whitespace-pre-line break-words`}
                      style={{ fontSize: `${titlePx}px`, color: textColor, textShadow: customShadow }}
                    >
                      {slide.title}
                    </h2>
                  )}
                  {slide.body && (
                    <p
                      className="font-medium leading-snug whitespace-pre-line break-words opacity-92"
                      style={{ fontSize: `${bodyPx}px`, color: textColor, textShadow: customShadow }}
                    >
                      {slide.body}
                    </p>
                  )}
                  {(layout.speakerName || layout.speakerRole) && (
                    <div
                      className="border-t border-white/25"
                      style={{
                        marginTop: `${Math.max(4, Math.round(14 * scale))}px`,
                        paddingTop: `${Math.max(4, Math.round(16 * scale))}px`,
                      }}
                    >
                      {layout.speakerName && (
                        <p
                          className="font-extrabold tracking-wide"
                          style={{
                            fontSize: `${Math.max(10, Math.round(38 * scale))}px`,
                            color: accentColor,
                            textShadow: customShadow,
                          }}
                        >
                          {layout.speakerName}
                        </p>
                      )}
                      {layout.speakerRole && (
                        <p
                          className="text-white/80 font-medium"
                          style={{
                            fontSize: `${Math.max(8, Math.round(26 * scale))}px`,
                            textShadow: customShadow,
                          }}
                        >
                          {layout.speakerRole}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div
                className={`w-full flex flex-col ${customAlign}`}
                style={{ gap: `${Math.max(4, Math.round(20 * scale))}px` }}
              >
                {layout.kicker && (
                  <p
                    className="uppercase tracking-[0.18em] font-bold"
                    style={{ fontSize: `${kickerPx}px`, color: accentColor, textShadow: customShadow }}
                  >
                    {layout.kicker}
                  </p>
                )}
                {slide.title && (
                  <h2
                    className={`w-full max-w-[96%] ${customWeightClass} leading-[1.12] whitespace-pre-line break-words`}
                    style={{ fontSize: `${titlePx}px`, color: textColor, textShadow: customShadow }}
                  >
                    {slide.title}
                  </h2>
                )}
                {slide.body && (
                  <p
                    className="w-full max-w-[94%] font-semibold leading-snug whitespace-pre-line break-words opacity-95"
                    style={{ fontSize: `${bodyPx}px`, color: textColor, textShadow: customShadow }}
                  >
                    {slide.body}
                  </p>
                )}
                {(layout.speakerName || layout.footer) && (
                  <p
                    className="font-bold tracking-wide"
                    style={{
                      marginTop: `${Math.max(4, Math.round(12 * scale))}px`,
                      fontSize: `${footerPx}px`,
                      color: accentColor,
                      textShadow: customShadow,
                    }}
                  >
                    {layout.speakerName
                      ? layout.speakerRole
                        ? `— ${layout.speakerName} · ${layout.speakerRole}`
                        : `— ${layout.speakerName}`
                      : layout.footer}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </>
    );
  };

  return (
    <div
      ref={containerRef}
      className={`${outerShapeClass} ${layoutFontClass} ${className}`}
      style={{
        background:
          layout?.backgroundColor && !customVideoSrc && !customBgSrc
            ? layout.backgroundColor
            : effectiveTheme.gradientCss,
      }}
    >
      {/* Persistent unified backdrop slot: keeps video/motion loops running seamlessly without restarting across slide changes */}
      {customBgSrc ? (
        <img
          src={customBgSrc}
          alt={slide.title || 'Slide background'}
          referrerPolicy="no-referrer"
          className={`absolute inset-0 w-full h-full ${
            layout?.template === 'photo' && layout.photoFit === 'contain'
              ? 'object-contain bg-black'
              : 'object-cover'
          }`}
        />
      ) : layout?.backgroundColor && !customVideoSrc ? null : !layout && slide.customSvgBackdrop ? (
        slide.customSvgBackdrop.startsWith('data:image/') ||
        slide.customSvgBackdrop.startsWith('/api/media/') ? (
          <img
            src={slide.customSvgBackdrop}
            alt={slide.title}
            className="absolute inset-0 w-full h-full object-cover opacity-90"
          />
        ) : (
          <div
            className="absolute inset-0 w-full h-full opacity-90 [&>svg]:w-full [&>svg]:h-full [&>svg]:object-cover"
            dangerouslySetInnerHTML={{ __html: slide.customSvgBackdrop }}
          />
        )
      ) : (
        <ThemeBackdrop
          theme={effectiveTheme}
          speed={motionSpeed}
          paused={motionPaused}
          className={!layout && effectiveTheme.id === 'theme-worship' ? 'blur-[2px] scale-105' : ''}
        />
      )}

      {layout ? (
        renderCustomLayoutForeground()
      ) : (
        <>
          {/* Measured contrast scrim (lighter over motion/GIF/video so gentle animation glows through) */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: isLightTheme
                ? animatedBg
                  ? `radial-gradient(circle at 50% 48%, rgba(248,250,252,${Math.min(
                      0.62,
                      Math.max(0.24, effectiveTheme.scrimOpacity)
                    )}) 0%, rgba(248,250,252,${Math.min(0.46, Math.max(0.16, effectiveTheme.scrimOpacity * 0.72))}) 100%)`
                  : `radial-gradient(circle at 50% 48%, rgba(248,250,252,${Math.min(
                      0.92,
                      effectiveTheme.scrimOpacity + scrimBoost * 0.55
                    )}) 0%, rgba(248,250,252,${Math.min(0.9, effectiveTheme.scrimOpacity)}) 100%)`
                : animatedBg
                ? `radial-gradient(circle at 50% 48%, rgba(4,6,12,${Math.min(
                    0.5,
                    Math.max(0.2, effectiveTheme.scrimOpacity + 0.08)
                  )}) 0%, rgba(4,6,12,${Math.min(0.42, Math.max(0.14, effectiveTheme.scrimOpacity * 0.7))}) 100%)`
                : `radial-gradient(circle at 50% 48%, rgba(4,6,12,${Math.min(
                    0.94,
                    effectiveTheme.scrimOpacity + scrimBoost
                  )}) 0%, rgba(4,6,12,${Math.min(0.92, effectiveTheme.scrimOpacity + 0.06)}) 100%)`,
            }}
          />

      {!clearTextOnly && (
        <>
          {lowerThirdMode ? (
            <div
              className={`absolute inset-x-0 bottom-0 bg-gradient-to-t ${
                isLightTheme
                  ? 'from-white/95 via-white/85 to-transparent'
                  : 'from-black/95 via-black/82 to-transparent'
              }`}
              style={{
                padding: `${Math.max(8, Math.round(36 * scale))}px ${padPct}% ${Math.max(
                  8,
                  Math.round((visibleCaption && liveCaptionPosition === 'bottom' ? 112 : 36) * scale)
                )}px`,
              }}
            >
              <div
                className={`w-full mx-auto border backdrop-blur-md rounded-lg ${
                  isLightTheme
                    ? 'border-slate-900/15 bg-white/88'
                    : 'border-white/20 bg-black/80'
                }`}
                style={{
                  padding: `${Math.max(6, Math.round(24 * scale))}px ${Math.max(10, Math.round(38 * scale))}px`,
                }}
              >
                <div className="flex items-center justify-between gap-4 mb-1">
                  <span
                    className="font-bold tracking-wide truncate"
                    style={{
                      fontSize: `${Math.max(8, Math.round(30 * scale * refScale))}px`,
                      color: accentColorResolved,
                    }}
                  >
                    {slide.subtitle || slide.title}
                  </span>
                  {slide.metadataLine && (
                    <span
                      className={`truncate ${isLightTheme ? 'text-slate-700' : 'text-neutral-300'}`}
                      style={{ fontSize: `${Math.max(7, Math.round(24 * scale))}px` }}
                    >
                      {slide.metadataLine}
                    </span>
                  )}
                </div>
                <p
                  className={`leading-snug line-clamp-2 ${weightClass} ${
                    useSerif ? 'font-stage-serif' : 'font-display'
                  } ${typo.textTransform === 'uppercase' ? 'uppercase' : ''}`}
                  style={{
                    fontSize: `${Math.max(10, Math.round(52 * scale * clamp(typo.fontSizeScale, 0.7, 1.5)))}px`,
                    color: textColorResolved,
                    textShadow: shadowValue,
                  }}
                >
                  {displayBody}
                </p>
              </div>
            </div>
          ) : (
            <div
              className="relative z-10 h-full w-full flex flex-col justify-between"
              style={{ padding: `${Math.max(2, padPct * 0.8)}% ${padPct}%` }}
            >
              {/* Top subtle metadata / reference line */}
              {typo.showTopHeader ? (
                <div
                  className={`flex items-center justify-between font-semibold tracking-wide shrink-0 gap-4 ${
                    isLightTheme ? 'text-slate-900/80' : 'text-white/80'
                  }`}
                  style={{
                    fontSize: `${topHeaderPx}px`,
                    textShadow: shadowValue,
                    minHeight: `${topHeaderPx + 4}px`,
                  }}
                >
                  <span className="truncate">{slide.subtitle || slide.title}</span>
                  {slide.metadataLine && (
                    <span className="truncate opacity-80">{slide.metadataLine}</span>
                  )}
                </div>
              ) : (
                <div className="shrink-0 h-0" />
              )}

              {/* Main Focal Typography (fills full vertical & horizontal stage area) */}
              <div
                ref={fitAreaRef}
                className={`flex-1 min-h-0 w-full flex flex-col justify-center overflow-hidden ${alignClass}`}
                style={{
                  marginTop: `${Math.max(
                    4,
                    Math.round((visibleCaption && liveCaptionPosition === 'top' ? 110 : 16) * scale)
                  )}px`,
                  marginBottom: `${Math.max(
                    4,
                    Math.round((visibleCaption && liveCaptionPosition === 'bottom' ? 110 : 16) * scale)
                  )}px`,
                }}
              >
                {slide.type === 'announcement' && (() => {
                  const isRecapList =
                    slide.verifiedSource?.toLowerCase().includes('recap') ||
                    slide.title.toLowerCase().includes('summary');
                  const showEventHeadline =
                    !isRecapList &&
                    Boolean(slide.title) &&
                    slide.title.trim().toLowerCase() !== 'church announcement';
                  return (
                    <>
                      <p
                        className="font-extrabold tracking-[0.14em] uppercase shrink-0"
                        style={{
                          fontSize: `${categoryPx}px`,
                          marginBottom: `${Math.max(4, Math.round((showEventHeadline ? 10 : 20) * scale))}px`,
                          color: accentColorResolved,
                          textShadow: shadowValue,
                        }}
                      >
                        {isRecapList ? 'Announcement Summary' : 'Church Announcement'}
                      </p>
                      {showEventHeadline && (
                        <p
                          className="font-extrabold tracking-tight shrink-0"
                          style={{
                            fontSize: `${Math.max(9, Math.round(44 * scale * refScale))}px`,
                            marginBottom: `${Math.max(4, Math.round(18 * scale))}px`,
                            color: textColorResolved,
                            textShadow: shadowValue,
                          }}
                        >
                          {slide.title}
                        </p>
                      )}
                    </>
                  );
                })()}
                {slide.type === 'key_point' && (
                  <p
                    className="font-extrabold tracking-[0.14em] uppercase shrink-0"
                    style={{
                      fontSize: `${categoryPx}px`,
                      marginBottom: `${Math.max(4, Math.round(22 * scale))}px`,
                      color: accentColorResolved,
                      textShadow: shadowValue,
                    }}
                  >
                    {slide.title || 'Sermon Key Point'}
                  </p>
                )}
                {slide.type === 'sermon_recap' && (
                  <p
                    className="font-bold tracking-[0.12em] uppercase shrink-0"
                    style={{
                      fontSize: `${categoryPx}px`,
                      marginBottom: `${Math.max(4, Math.round(20 * scale))}px`,
                      color: accentColorResolved,
                      textShadow: shadowValue,
                    }}
                  >
                    {slide.title}
                  </p>
                )}
                {slide.type === 'sermon_overview' && (
                  <p
                    className="font-extrabold tracking-[0.16em] uppercase shrink-0"
                    style={{
                      fontSize: `${categoryPx}px`,
                      marginBottom: `${Math.max(4, Math.round(24 * scale))}px`,
                      color: accentColorResolved,
                      textShadow: shadowValue,
                    }}
                  >
                    {slide.metadataLine ? `${slide.metadataLine} · Sermon` : 'Sermon Overview'}
                  </p>
                )}
                {(slide.type === 'welcome' || isBlankFallback) && (
                  <p
                    className="font-extrabold tracking-tight shrink-0"
                    style={{
                      fontSize: `${Math.max(9, Math.round(52 * scale * refScale))}px`,
                      marginBottom: `${Math.max(4, Math.round(22 * scale))}px`,
                      color: accentColorResolved,
                      textShadow: shadowValue,
                    }}
                  >
                    {slide.title || 'Welcome'}
                  </p>
                )}

                <div
                  ref={textRef}
                  className={`w-full max-w-[98%] whitespace-pre-line break-words tracking-[-0.015em] ${weightClass} ${
                    useSerif ? 'font-stage-serif' : 'font-display'
                  } ${typo.textTransform === 'uppercase' ? 'uppercase tracking-[0.02em]' : ''}`}
                  style={{
                    fontSize: `${fittedPx}px`,
                    lineHeight: clamp(typo.lineHeight ?? 1.18, 1.0, 1.65),
                    color: textColorResolved,
                    textShadow: shadowValue,
                  }}
                >
                  {displayBody}
                </div>

                {slide.secondaryBody && (
                  <div
                    className={`border-t w-full max-w-[94%] font-semibold leading-snug shrink-0 ${
                      isLightTheme
                        ? 'border-slate-900/25 text-slate-900/90'
                        : 'border-white/25 text-white/92'
                    } ${typo.textAlign === 'left' ? 'text-left' : 'text-center'}`}
                    style={{
                      marginTop: `${Math.max(6, Math.round(26 * scale))}px`,
                      paddingTop: `${Math.max(4, Math.round(18 * scale))}px`,
                      fontSize: `${secondaryPx}px`,
                      textShadow: shadowValue,
                    }}
                  >
                    {slide.secondaryBody}
                  </div>
                )}

                {slide.type === 'announcement' && (slide.subtitle || slide.metadataLine) && (
                  <div
                    className={`border-t w-full max-w-[90%] shrink-0 ${
                      isLightTheme ? 'border-slate-900/20' : 'border-white/20'
                    }`}
                    style={{
                      marginTop: `${Math.max(6, Math.round(24 * scale))}px`,
                      paddingTop: `${Math.max(4, Math.round(16 * scale))}px`,
                    }}
                  >
                    {slide.subtitle && (
                      <p
                        className="font-extrabold tracking-wide"
                        style={{
                          fontSize: `${Math.max(8, Math.round(32 * scale * refScale))}px`,
                          color: accentColorResolved,
                          textShadow: shadowValue,
                        }}
                      >
                        {slide.subtitle}
                      </p>
                    )}
                    {slide.metadataLine && (
                      <p
                        className={`font-semibold tracking-wide ${
                          isLightTheme ? 'text-slate-800/80' : 'text-white/75'
                        }`}
                        style={{
                          marginTop: `${Math.max(2, Math.round(6 * scale))}px`,
                          fontSize: `${Math.max(7, Math.round(24 * scale * refScale))}px`,
                          textShadow: shadowValue,
                        }}
                      >
                        {slide.metadataLine}
                      </p>
                    )}
                  </div>
                )}

                {slide.type === 'sermon_overview' && (
                  <div
                    className={`border-t w-full max-w-[86%] shrink-0 flex flex-col ${alignClass}`}
                    style={{
                      marginTop: `${Math.max(6, Math.round(32 * scale))}px`,
                      paddingTop: `${Math.max(5, Math.round(22 * scale))}px`,
                      borderColor: isLightTheme ? 'rgba(15,23,42,0.22)' : 'rgba(255,255,255,0.22)',
                      gap: `${Math.max(4, Math.round(14 * scale))}px`,
                    }}
                  >
                    {slide.body?.trim() && (
                      <p
                        className="font-extrabold tracking-wide"
                        style={{
                          fontSize: `${Math.max(9, Math.round(42 * scale * refScale))}px`,
                          color: accentColorResolved,
                          textShadow: shadowValue,
                        }}
                      >
                        {slide.body}
                      </p>
                    )}
                    {slide.subtitle?.trim() && (
                      <p
                        className={`font-semibold tracking-wide ${
                          isLightTheme ? 'text-slate-900/90' : 'text-white/90'
                        }`}
                        style={{
                          fontSize: `${Math.max(8, Math.round(34 * scale * refScale))}px`,
                          textShadow: shadowValue,
                        }}
                      >
                        {slide.subtitle}
                      </p>
                    )}
                  </div>
                )}

                {(slide.type === 'quotation' ||
                  slide.type === 'scripture' ||
                  (slide.type === 'key_point' && slide.subtitle) ||
                  (slide.type === 'hymn' && !typo.showTopHeader)) && (
                  <p
                    className="font-extrabold tracking-wide shrink-0"
                    style={{
                      marginTop: `${Math.max(6, Math.round(28 * scale))}px`,
                      fontSize: `${
                        slide.type === 'key_point' || slide.type === 'hymn'
                          ? Math.max(8, Math.round(34 * scale * refScale))
                          : refFooterPx
                      }px`,
                      color: accentColorResolved,
                      textShadow: shadowValue,
                    }}
                  >
                    {slide.type === 'quotation'
                      ? `— ${slide.title}`
                      : slide.type === 'key_point'
                      ? `— ${slide.subtitle}`
                      : slide.type === 'hymn'
                      ? `${slide.subtitle || slide.title}${slide.metadataLine ? ` · ${slide.metadataLine}` : ''}`
                      : slide.title}
                  </p>
                )}
              </div>

              {/* Bottom cue (preview shows predictive next line; live stage stays spotless) */}
              {isPreview && (slide.nextLinePreview || slide.verifiedSource) ? (
                <div
                  className={`flex items-center justify-between shrink-0 ${
                    isLightTheme ? 'text-slate-700' : 'text-white/60'
                  }`}
                  style={{ fontSize: `${bottomCuePx}px` }}
                >
                  <span className="truncate opacity-90" style={{ color: accentColorResolved }}>
                    {slide.nextLinePreview ? `Next cue: ${slide.nextLinePreview}` : ''}
                  </span>
                  {slide.verifiedSource && (
                    <span
                      className={`truncate ml-4 ${
                        isLightTheme ? 'text-slate-600' : 'text-white/50'
                      }`}
                    >
                      {slide.verifiedSource}
                    </span>
                  )}
                </div>
              ) : (
                <div className="shrink-0 h-0" />
              )}
            </div>
          )}
        </>
      )}
        </>
      )}
      {captionOverlay}
      {(() => {
        const safeGlobalLogo = isSafeMediaUrl(liveLogoUrl) ? liveLogoUrl : null;
        const logoCfg: LiveLogoOverlayConfig = {
          ...DEFAULT_LIVE_LOGO_OVERLAY,
          ...(liveLogoOverlay || {}),
        };
        const shouldRenderGlobalLogo =
          !blackout &&
          Boolean(safeGlobalLogo) &&
          logoCfg.enabled &&
          (!layout || logoCfg.showOnPreparedSlides);
        if (!shouldRenderGlobalLogo || !safeGlobalLogo) return null;

        const logoPx = Math.max(16, Math.round(clamp(logoCfg.sizePx, 40, 280) * scale));
        const ox = clamp(logoCfg.offsetXPercent, 0, 25);
        const oy = clamp(logoCfg.offsetYPercent, 0, 25);
        const posStyle: Record<string, string | number> = {
          opacity: clamp(logoCfg.opacity, 0.15, 1),
        };
        if (logoCfg.position.startsWith('top')) {
          posStyle.top = `${oy}%`;
        } else {
          posStyle.bottom = `${oy}%`;
        }
        if (logoCfg.position.endsWith('left')) {
          posStyle.left = `${ox}%`;
        } else if (logoCfg.position.endsWith('right')) {
          posStyle.right = `${ox}%`;
        } else {
          posStyle.left = '50%';
          posStyle.transform = 'translateX(-50%)';
        }

        const filters: string[] = [];
        if (logoCfg.shadow === 'soft') {
          filters.push(
            `drop-shadow(0 ${Math.max(1, Math.round(4 * scale))}px ${Math.max(3, Math.round(10 * scale))}px rgba(0,0,0,0.68))`
          );
        } else if (logoCfg.shadow === 'strong') {
          filters.push(
            `drop-shadow(0 ${Math.max(2, Math.round(7 * scale))}px ${Math.max(5, Math.round(20 * scale))}px rgba(0,0,0,0.92))`
          );
        }
        if (logoCfg.glow !== 'none') {
          const glowCol =
            logoCfg.glow === 'gold'
              ? '#F5C76B'
              : logoCfg.glow === 'white'
              ? '#FFFFFF'
              : logoCfg.glowColor || '#D4A853';
          const gi = clamp(logoCfg.glowIntensity, 0.2, 1.5);
          const r1 = Math.max(2, Math.round(10 * gi * scale));
          const r2 = Math.max(4, Math.round(24 * gi * scale));
          filters.push(`drop-shadow(0 0 ${r1}px ${glowCol})`);
          filters.push(`drop-shadow(0 0 ${r2}px ${glowCol})`);
        }

        const speed = clamp(logoCfg.animationSpeed || 1, 0.25, 3);
        const animClass =
          logoCfg.animation === 'rotate'
            ? 'glory-logo-rotate'
            : logoCfg.animation === 'spin3d'
            ? 'glory-logo-spin3d'
            : logoCfg.animation === 'pulse'
            ? 'glory-logo-pulse'
            : '';
        const animDuration =
          logoCfg.animation === 'rotate'
            ? `${(10 / speed).toFixed(2)}s`
            : logoCfg.animation === 'spin3d'
            ? `${(7 / speed).toFixed(2)}s`
            : logoCfg.animation === 'pulse'
            ? `${(3.2 / speed).toFixed(2)}s`
            : undefined;

        const padPx = Math.max(3, Math.round(12 * scale));
        const backdropClass =
          logoCfg.backdrop === 'circle'
            ? 'rounded-full bg-black/50 backdrop-blur-md border border-white/25'
            : logoCfg.backdrop === 'glass'
            ? 'rounded-xl bg-black/45 backdrop-blur-md border border-white/20'
            : '';

        return (
          <div
            className={`absolute z-40 pointer-events-none flex items-center justify-center ${backdropClass}`}
            style={{
              ...posStyle,
              padding: logoCfg.backdrop === 'none' ? 0 : `${padPx}px`,
            }}
          >
            <img
              src={safeGlobalLogo}
              alt="Live church logo"
              className={`object-contain select-none ${animClass}`}
              style={{
                height: `${logoPx}px`,
                maxWidth: `${Math.round(logoPx * 2.4)}px`,
                filter: filters.length > 0 ? filters.join(' ') : undefined,
                animationDuration: animDuration,
              }}
            />
          </div>
        );
      })()}
    </div>
  );
}
