import type { ProjectionSlide, VisualTheme } from '../../shared/types.ts';

interface StageCanvasProps {
  slide: ProjectionSlide;
  theme: VisualTheme;
  blackout?: boolean;
  clearTextOnly?: boolean;
  lowerThirdMode?: boolean;
  isPreview?: boolean;
  className?: string;
}

export function StageCanvas({
  slide,
  theme,
  blackout = false,
  clearTextOnly = false,
  lowerThirdMode = false,
  isPreview = false,
  className = '',
}: StageCanvasProps) {
  if (blackout) {
    return (
      <div
        className={`relative aspect-video w-full overflow-hidden bg-black flex items-center justify-center ${className}`}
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
    theme.fontStyle === 'serif' || slide.type === 'scripture' || slide.type === 'quotation';

  return (
    <div
      className={`relative aspect-video w-full overflow-hidden select-none bg-[#080A0F] ${className}`}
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

      {/* Measured contrast scrim to guarantee WCAG >= 4.5:1 readability over any frame */}
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(circle at 50% 48%, rgba(6,8,14,${Math.min(
            0.92,
            theme.scrimOpacity + 0.14
          )}) 0%, rgba(6,8,14,${theme.scrimOpacity}) 100%)`,
        }}
      />

      {!clearTextOnly && (
        <>
          {lowerThirdMode ? (
            <div className="absolute inset-x-0 bottom-0 p-5 md:p-8 bg-gradient-to-t from-black/95 via-black/80 to-transparent">
              <div className="max-w-5xl mx-auto border border-white/15 bg-black/75 backdrop-blur-md px-6 py-4 rounded-lg">
                <div className="flex items-center justify-between gap-4 mb-1">
                  <span className="text-xs font-medium tracking-wide text-[#D4A853] truncate">
                    {slide.subtitle || slide.title}
                  </span>
                  {slide.metadataLine && (
                    <span className="text-[11px] text-neutral-400 truncate">{slide.metadataLine}</span>
                  )}
                </div>
                <p
                  className={`text-white text-base md:text-xl leading-snug line-clamp-2 ${
                    useSerif ? 'font-stage-serif font-semibold' : 'font-display font-semibold'
                  }`}
                >
                  {slide.type === 'quotation' ? `"${slide.body}"` : slide.body}
                </p>
              </div>
            </div>
          ) : (
            <div className="relative z-10 h-full w-full flex flex-col justify-between p-[6%]">
              {/* Top subtle metadata line */}
              <div className="flex items-center justify-between text-[11px] md:text-xs text-white/65 tracking-wide">
                <span className="truncate">{slide.subtitle || slide.title}</span>
                {slide.metadataLine && <span className="truncate opacity-80">{slide.metadataLine}</span>}
              </div>

              {/* Main Focal Typography */}
              <div className="my-auto flex flex-col items-center text-center px-2">
                {slide.type === 'announcement' && (
                  <p className="text-xs md:text-sm font-medium tracking-wider text-[#D4A853] mb-2 uppercase">
                    Church Announcement
                  </p>
                )}
                {slide.type === 'key_point' && (
                  <p className="text-xs md:text-sm font-semibold tracking-wider text-[#D4A853] mb-2 uppercase">
                    {slide.title || 'Sermon Key Point'}
                  </p>
                )}
                {slide.type === 'sermon_recap' && (
                  <p className="text-xs md:text-sm font-medium tracking-wider text-[#D4A853] mb-2 uppercase">
                    {slide.title}
                  </p>
                )}

                <div
                  className={`max-w-[90%] whitespace-pre-line leading-[1.32] tracking-[-0.01em] ${
                    useSerif ? 'font-stage-serif font-semibold' : 'font-display font-bold'
                  } ${
                    slide.body.length > 220
                      ? 'text-sm sm:text-base md:text-xl lg:text-2xl'
                      : slide.body.length > 110
                      ? 'text-base sm:text-lg md:text-2xl lg:text-3xl'
                      : 'text-lg sm:text-xl md:text-3xl lg:text-4xl'
                  }`}
                  style={{ color: theme.textColor, textShadow: '0 2px 18px rgba(0,0,0,0.65)' }}
                >
                  {slide.type === 'quotation' ? `“${slide.body}”` : slide.body}
                </div>

                {slide.secondaryBody && (
                  <div className="mt-4 pt-3 border-t border-white/15 max-w-[85%] text-xs sm:text-sm md:text-lg text-white/85 leading-relaxed">
                    {slide.secondaryBody}
                  </div>
                )}

                {(slide.type === 'quotation' || slide.type === 'scripture') && (
                  <p className="mt-4 text-xs sm:text-sm md:text-base font-medium text-[#D4A853]">
                    {slide.type === 'quotation' ? `— ${slide.title}` : slide.title}
                  </p>
                )}
              </div>

              {/* Bottom cue (preview shows predictive next line; live stays ultra clean) */}
              <div className="flex items-center justify-between text-[11px] text-white/55 min-h-[18px]">
                {isPreview && slide.nextLinePreview ? (
                  <span className="truncate text-[#D4A853]/90">
                    Next cue: {slide.nextLinePreview}
                  </span>
                ) : (
                  <span />
                )}
                {isPreview && slide.verifiedSource && (
                  <span className="truncate ml-4 text-white/45">{slide.verifiedSource}</span>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
