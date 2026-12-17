import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  ProjectionSlide,
  StageTypographySettings,
  VisualTheme,
} from '../../shared/types.ts';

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
  className?: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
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

  const displayBody = slide.type === 'quotation' ? `“${slide.body}”` : slide.body;

  // EasyWorship-style bold auto-fit: binary search the largest crisp size that fills the stage box without clipping
  useLayoutEffect(() => {
    if (blackout || clearTextOnly || lowerThirdMode) return;

    if (typo.fontSizeMode === 'custom') {
      const target = Math.max(9, Math.round(clamp(typo.customFontSizePx, 28, 180) * scale));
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

    const userScale = clamp(typo.fontSizeScale || 1.0, 0.55, 1.85);
    const hasSecondary = Boolean(slide.secondaryBody);
    const maxAt1080 = hasSecondary ? 104 : 148;
    const minPx = Math.max(8, Math.floor(24 * scale));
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
  ]);

  const outerShapeClass = isStageOutput
    ? 'relative w-full h-full overflow-hidden select-none bg-[#080A0F]'
    : 'relative aspect-video w-full overflow-hidden select-none bg-[#080A0F]';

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

  return (
    <div
      ref={containerRef}
      className={`${outerShapeClass} ${className}`}
      style={{ background: theme.gradientCss }}
    >
      {/* Background visual image or custom AI-generated SVG composition */}
      {slide.customSvgBackdrop ? (
        slide.customSvgBackdrop.startsWith('data:image/') ? (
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
      ) : theme.imageUrl ? (
        <img
          src={theme.imageUrl}
          alt={theme.name}
          referrerPolicy="no-referrer"
          className={`absolute inset-0 w-full h-full object-cover ${
            theme.id === 'theme-worship' ? 'blur-[2px] scale-105' : ''
          }`}
        />
      ) : null}

      {/* Measured contrast scrim to guarantee high sanctuary readability over any frame */}
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(circle at 50% 48%, rgba(4,6,12,${Math.min(
            0.94,
            theme.scrimOpacity + scrimBoost
          )}) 0%, rgba(4,6,12,${Math.min(0.92, theme.scrimOpacity + 0.06)}) 100%)`,
        }}
      />

      {!clearTextOnly && (
        <>
          {lowerThirdMode ? (
            <div
              className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/82 to-transparent"
              style={{ padding: `${Math.max(8, Math.round(36 * scale))}px ${padPct}%` }}
            >
              <div
                className="w-full mx-auto border border-white/20 bg-black/80 backdrop-blur-md rounded-lg"
                style={{
                  padding: `${Math.max(6, Math.round(24 * scale))}px ${Math.max(10, Math.round(38 * scale))}px`,
                }}
              >
                <div className="flex items-center justify-between gap-4 mb-1">
                  <span
                    className="font-bold tracking-wide text-[#F0C76E] truncate"
                    style={{ fontSize: `${Math.max(8, Math.round(30 * scale * refScale))}px` }}
                  >
                    {slide.subtitle || slide.title}
                  </span>
                  {slide.metadataLine && (
                    <span
                      className="text-neutral-300 truncate"
                      style={{ fontSize: `${Math.max(7, Math.round(24 * scale))}px` }}
                    >
                      {slide.metadataLine}
                    </span>
                  )}
                </div>
                <p
                  className={`text-white leading-snug line-clamp-2 ${weightClass} ${
                    useSerif ? 'font-stage-serif' : 'font-display'
                  } ${typo.textTransform === 'uppercase' ? 'uppercase' : ''}`}
                  style={{
                    fontSize: `${Math.max(10, Math.round(52 * scale * clamp(typo.fontSizeScale, 0.7, 1.5)))}px`,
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
                  className="flex items-center justify-between text-white/80 font-semibold tracking-wide shrink-0 gap-4"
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
                  marginTop: `${Math.max(4, Math.round(16 * scale))}px`,
                  marginBottom: `${Math.max(4, Math.round(16 * scale))}px`,
                }}
              >
                {slide.type === 'announcement' && (
                  <p
                    className="font-bold tracking-[0.14em] text-[#F0C76E] uppercase shrink-0"
                    style={{
                      fontSize: `${categoryPx}px`,
                      marginBottom: `${Math.max(4, Math.round(20 * scale))}px`,
                      textShadow: shadowValue,
                    }}
                  >
                    Church Announcement
                  </p>
                )}
                {slide.type === 'key_point' && (
                  <p
                    className="font-extrabold tracking-[0.14em] text-[#F0C76E] uppercase shrink-0"
                    style={{
                      fontSize: `${categoryPx}px`,
                      marginBottom: `${Math.max(4, Math.round(22 * scale))}px`,
                      textShadow: shadowValue,
                    }}
                  >
                    {slide.title || 'Sermon Key Point'}
                  </p>
                )}
                {slide.type === 'sermon_recap' && (
                  <p
                    className="font-bold tracking-[0.12em] text-[#F0C76E] uppercase shrink-0"
                    style={{
                      fontSize: `${categoryPx}px`,
                      marginBottom: `${Math.max(4, Math.round(20 * scale))}px`,
                      textShadow: shadowValue,
                    }}
                  >
                    {slide.title}
                  </p>
                )}
                {slide.type === 'welcome' && (
                  <p
                    className="font-extrabold tracking-tight text-[#F0C76E] shrink-0"
                    style={{
                      fontSize: `${Math.max(9, Math.round(52 * scale * refScale))}px`,
                      marginBottom: `${Math.max(4, Math.round(22 * scale))}px`,
                      textShadow: shadowValue,
                    }}
                  >
                    {slide.title}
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
                    color: theme.textColor,
                    textShadow: shadowValue,
                  }}
                >
                  {displayBody}
                </div>

                {slide.secondaryBody && (
                  <div
                    className={`border-t border-white/25 w-full max-w-[94%] text-white/92 font-semibold leading-snug shrink-0 ${
                      typo.textAlign === 'left' ? 'text-left' : 'text-center'
                    }`}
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

                {(slide.type === 'quotation' || slide.type === 'scripture') && (
                  <p
                    className="font-extrabold tracking-wide text-[#F0C76E] shrink-0"
                    style={{
                      marginTop: `${Math.max(6, Math.round(28 * scale))}px`,
                      fontSize: `${refFooterPx}px`,
                      textShadow: shadowValue,
                    }}
                  >
                    {slide.type === 'quotation' ? `— ${slide.title}` : slide.title}
                  </p>
                )}
              </div>

              {/* Bottom cue (preview shows predictive next line; live stage stays spotless) */}
              {isPreview && (slide.nextLinePreview || slide.verifiedSource) ? (
                <div
                  className="flex items-center justify-between text-white/60 shrink-0"
                  style={{ fontSize: `${bottomCuePx}px` }}
                >
                  <span className="truncate text-[#F0C76E]/90">
                    {slide.nextLinePreview ? `Next cue: ${slide.nextLinePreview}` : ''}
                  </span>
                  {slide.verifiedSource && (
                    <span className="truncate ml-4 text-white/50">{slide.verifiedSource}</span>
                  )}
                </div>
              ) : (
                <div className="shrink-0 h-0" />
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
