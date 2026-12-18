import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getThemeBackdropSrc,
  getThemeVideoSrc,
  isGifUrl,
  isSafeMediaUrl,
} from '../../shared/slideUtils.ts';
import type {
  ImageArtSpec,
  MotionSpec,
  ThemeEmblemType,
  VisualTheme,
} from '../../shared/types.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#ffffff').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = Number.parseInt(full.slice(0, 2), 16) || 0;
  const g = Number.parseInt(full.slice(2, 4), 16) || 0;
  const b = Number.parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, alpha)).toFixed(3)})`;
}

function clampSpeed(speed: number | undefined): number {
  if (typeof speed !== 'number' || !Number.isFinite(speed)) return 1;
  return Math.min(2.5, Math.max(0.25, speed));
}

function isLightHex(hex: string): boolean {
  const clean = (hex || '#000000').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = (Number.parseInt(full.slice(0, 2), 16) || 0) / 255;
  const g = (Number.parseInt(full.slice(2, 4), 16) || 0) / 255;
  const b = (Number.parseInt(full.slice(4, 6), 16) || 0) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.56;
}

export const ThemeEmblemSvg: React.FC<{
  emblem?: ThemeEmblemType;
  color: string;
  opacity?: number;
}> = React.memo(({ emblem, color, opacity = 0.16 }) => {
  if (!emblem || emblem === 'none' || opacity <= 0) return null;
  return (
    <svg
      viewBox="0 0 200 200"
      aria-hidden="true"
      className="pointer-events-none absolute left-1/2 top-1/2 h-[68%] w-[68%] -translate-x-1/2 -translate-y-1/2 select-none"
      style={{ opacity, color }}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {emblem === 'cross' && (
        <>
          <line x1="100" y1="22" x2="100" y2="178" strokeWidth="2.4" />
          <line x1="56" y1="68" x2="144" y2="68" strokeWidth="2.4" />
          <circle cx="100" cy="68" r="26" strokeOpacity="0.45" />
        </>
      )}
      {emblem === 'arch' && (
        <>
          <path d="M46 178 V92 C46 50 70 26 100 18 C130 26 154 50 154 92 V178" />
          <path d="M62 178 V96 C62 62 78 42 100 34 C122 42 138 62 138 96 V178" strokeOpacity="0.55" />
        </>
      )}
      {emblem === 'chalice' && (
        <>
          <path d="M66 44 H134 C134 86 120 106 100 112 C80 106 66 86 66 44 Z" />
          <line x1="100" y1="112" x2="100" y2="156" />
          <ellipse cx="100" cy="160" rx="30" ry="7" />
          <circle cx="100" cy="28" r="11" strokeOpacity="0.65" />
        </>
      )}
      {emblem === 'rays' && (
        <>
          {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => {
            const rad = (deg * Math.PI) / 180;
            return (
              <line
                key={deg}
                x1={100 + Math.cos(rad) * 26}
                y1={100 + Math.sin(rad) * 26}
                x2={100 + Math.cos(rad) * (deg % 60 === 0 ? 86 : 64)}
                y2={100 + Math.sin(rad) * (deg % 60 === 0 ? 86 : 64)}
                strokeOpacity={deg % 60 === 0 ? 0.85 : 0.45}
              />
            );
          })}
          <circle cx="100" cy="100" r="18" />
        </>
      )}
      {emblem === 'rings' && (
        <>
          <circle cx="100" cy="100" r="76" strokeOpacity="0.45" />
          <circle cx="100" cy="100" r="56" strokeOpacity="0.7" />
          <circle cx="100" cy="100" r="36" strokeOpacity="0.45" />
        </>
      )}
      {emblem === 'wheat' && (
        <>
          <path d="M100 176 Q98 110 100 28" />
          {[50, 72, 94, 116].map((y) => (
            <React.Fragment key={y}>
              <path d={`M100 ${y} Q78 ${y - 8} 72 ${y - 22} Q90 ${y - 18} 100 ${y}`} />
              <path d={`M100 ${y} Q122 ${y - 8} 128 ${y - 22} Q110 ${y - 18} 100 ${y}`} />
            </React.Fragment>
          ))}
        </>
      )}
      {emblem === 'waves' && (
        <>
          {[76, 100, 124].map((y, idx) => (
            <path
              key={y}
              d={`M20 ${y} Q60 ${y - 18} 100 ${y} T180 ${y}`}
              strokeOpacity={idx === 1 ? 0.85 : 0.5}
            />
          ))}
        </>
      )}
      {emblem === 'star' && (
        <>
          <path d="M100 16 L112 88 L184 100 L112 112 L100 184 L88 112 L16 100 L88 88 Z" />
          <circle cx="100" cy="100" r="38" strokeOpacity="0.4" />
        </>
      )}
      {emblem === 'bible' && (
        <>
          <path d="M100 62 C82 48 54 48 34 58 V146 C54 136 82 136 100 150 C118 136 146 136 166 146 V58 C146 48 118 48 100 62 Z" />
          <line x1="100" y1="62" x2="100" y2="150" />
          <line x1="100" y1="30" x2="100" y2="48" strokeOpacity="0.65" />
        </>
      )}
    </svg>
  );
});
ThemeEmblemSvg.displayName = 'ThemeEmblemSvg';

interface Particle {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  alpha: number;
  hueIdx: number;
}

function drawAmbientMotes(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  c2: string,
  c3: string,
  isLight: boolean,
  particles: Particle[],
  strength: number
) {
  ctx.save();
  ctx.globalCompositeOperation = isLight ? 'multiply' : 'screen';
  const count = Math.min(particles.length, 22);
  const dim = Math.max(w, h);
  for (let i = 0; i < count; i++) {
    const p = particles[i];
    const px = ((p.x + Math.sin(t * 0.55 + p.phase) * 0.065 + t * p.vx * 1.35) % 1.16 + 1.16) % 1.16 - 0.08;
    const py = ((p.y - t * (0.022 + Math.abs(p.vy) * 0.85)) % 1.16 + 1.16) % 1.16 - 0.08;
    const rad = Math.max(2, p.r * dim * 0.024);
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.25 + p.phase);
    const col = p.hueIdx === 0 ? c3 : c2;
    const a = Math.min(0.85, p.alpha * pulse * strength);
    const g = ctx.createRadialGradient(px * w, py * h, 0, px * w, py * h, rad);
    g.addColorStop(0, hexToRgba(col, a));
    g.addColorStop(0.5, hexToRgba(col, a * 0.35));
    g.addColorStop(1, hexToRgba(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px * w, py * h, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawMotionFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  spec: MotionSpec,
  particles: Particle[],
  isLight: boolean
) {
  const [c0, c1, c2, c3] = spec.palette;
  const hasPhoto = Boolean(spec.baseImageUrl && isSafeMediaUrl(spec.baseImageUrl));
  const glowBlend: GlobalCompositeOperation = isLight ? 'multiply' : 'screen';
  const addBlend: GlobalCompositeOperation = isLight ? 'source-over' : 'lighter';
  const dim = Math.max(w, h);

  ctx.clearRect(0, 0, w, h);

  // Soft breathing atmospheric gradient (keeps sanctuary photo vivid when layered over it)
  const gx = w * (0.45 + Math.sin(t * 0.32) * 0.28);
  const bg = ctx.createLinearGradient(0, 0, gx, h);
  bg.addColorStop(0, hasPhoto ? hexToRgba(c0, isLight ? 0.28 : 0.22) : c0);
  bg.addColorStop(0.55, hasPhoto ? hexToRgba(c1, isLight ? 0.22 : 0.16) : c1);
  bg.addColorStop(1, hasPhoto ? hexToRgba(c2, isLight ? 0.28 : 0.22) : c2);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Gentle sweeping luminous wash so every backdrop visibly breathes like Aria Screen
  ctx.save();
  ctx.globalCompositeOperation = glowBlend;
  const wx = w * (0.5 + Math.sin(t * 0.38 + spec.seed) * 0.34);
  const wy = h * (0.44 + Math.cos(t * 0.29 + spec.seed * 0.7) * 0.22);
  const wash = ctx.createRadialGradient(wx, wy, 0, wx, wy, dim * 0.62);
  wash.addColorStop(0, hexToRgba(c3, isLight ? 0.2 : 0.28));
  wash.addColorStop(0.5, hexToRgba(c2, isLight ? 0.1 : 0.14));
  wash.addColorStop(1, hexToRgba(c0, 0));
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  const effect = spec.effect;

  if (effect === 'light_rays') {
    ctx.save();
    ctx.globalCompositeOperation = addBlend;
    const rayCount = 9;
    const originX = w * (0.3 + ((spec.seed % 40) / 100) + Math.sin(t * 0.22) * 0.1);
    const originY = -h * 0.14;
    for (let i = 0; i < rayCount; i++) {
      const baseAngle = 0.65 + (i / (rayCount - 1)) * 1.55 + Math.sin(t * 0.42 + i * 1.05) * 0.14;
      const spread = 0.068 + Math.sin(t * 0.62 + i) * 0.025;
      const len = dim * 1.65;
      const grad = ctx.createLinearGradient(
        originX,
        originY,
        originX + Math.cos(baseAngle) * len,
        originY + Math.sin(baseAngle) * len
      );
      const peak = (isLight ? 0.2 : 0.26) + 0.14 * Math.sin(t * 0.85 + i * 1.6);
      grad.addColorStop(0, hexToRgba(c3, Math.min(0.65, peak * 1.65)));
      grad.addColorStop(0.55, hexToRgba(c3, peak * 0.72));
      grad.addColorStop(1, hexToRgba(c3, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(originX, originY);
      ctx.lineTo(originX + Math.cos(baseAngle - spread) * len, originY + Math.sin(baseAngle - spread) * len);
      ctx.lineTo(originX + Math.cos(baseAngle + spread) * len, originY + Math.sin(baseAngle + spread) * len);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    drawAmbientMotes(ctx, w, h, t, c2, c3, isLight, particles, 0.7);
  } else if (effect === 'golden_bokeh' || effect === 'candle_glow' || effect === 'dove_motes') {
    ctx.save();
    ctx.globalCompositeOperation = glowBlend;
    if (effect === 'candle_glow') {
      const flicker = 0.9 + Math.sin(t * 2.8) * 0.08 + Math.sin(t * 6.4) * 0.04;
      const cx = w * (0.5 + Math.sin(t * 0.7) * 0.06);
      const glow = ctx.createRadialGradient(cx, h * 0.74, 2, cx, h * 0.74, h * 0.88 * flicker);
      glow.addColorStop(0, hexToRgba(c3, isLight ? 0.36 : 0.62));
      glow.addColorStop(0.45, hexToRgba(c2, isLight ? 0.18 : 0.32));
      glow.addColorStop(1, hexToRgba(c0, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    }
    for (const p of particles) {
      const px = ((p.x + Math.sin(t * 0.65 + p.phase) * 0.075 + t * p.vx * 1.4) % 1.2 + 1.2) % 1.2 - 0.1;
      const py = ((p.y - t * (0.025 + Math.abs(p.vy) * (effect === 'dove_motes' ? 0.95 : 1.15))) % 1.2 + 1.2) % 1.2 - 0.1;
      const radius = p.r * (effect === 'golden_bokeh' ? dim * 0.075 : dim * 0.032);
      const pulse = 0.55 + 0.45 * Math.sin(t * 1.4 + p.phase);
      const col = p.hueIdx === 0 ? c3 : c2;
      const a = Math.min(0.92, p.alpha * pulse * (isLight ? 0.72 : 1.15));
      const g = ctx.createRadialGradient(px * w, py * h, 0, px * w, py * h, Math.max(3, radius));
      g.addColorStop(0, hexToRgba(col, a));
      g.addColorStop(0.48, hexToRgba(col, a * 0.48));
      g.addColorStop(1, hexToRgba(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px * w, py * h, Math.max(3, radius), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (effect === 'ember_rise') {
    ctx.save();
    ctx.globalCompositeOperation = addBlend;
    for (const p of particles) {
      const py = ((p.y - t * (0.065 + Math.abs(p.vy) * 1.85)) % 1.15 + 1.15) % 1.15 - 0.05;
      const sway = Math.sin(t * 2.1 + p.phase + py * 6) * 0.055;
      const px = ((p.x + sway) % 1.1 + 1.1) % 1.1 - 0.05;
      const fade = Math.sin(Math.min(1, Math.max(0, 1 - py)) * Math.PI);
      const rad = Math.max(1.8, p.r * h * 0.018);
      const g = ctx.createRadialGradient(px * w, py * h, 0, px * w, py * h, rad * 3.4);
      g.addColorStop(0, hexToRgba(isLight ? c3 : '#fff7ed', 0.95 * fade));
      g.addColorStop(0.35, hexToRgba(c3, 0.75 * fade));
      g.addColorStop(1, hexToRgba(c3, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px * w, py * h, rad * 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (effect === 'silk_waves') {
    ctx.save();
    ctx.globalCompositeOperation = glowBlend;
    for (let layer = 0; layer < 5; layer++) {
      const yBase = h * (0.24 + layer * 0.14);
      ctx.beginPath();
      ctx.moveTo(0, h);
      const steps = 26;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const wave =
          Math.sin(u * Math.PI * (2 + (layer % 2)) + t * (0.85 + layer * 0.18) + layer * 1.4) * h * 0.12 +
          Math.cos(u * Math.PI * 3.5 - t * 0.58 + layer) * h * 0.05;
        ctx.lineTo(u * w, yBase + wave);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, yBase - h * 0.15, 0, h);
      grad.addColorStop(0, hexToRgba(layer % 2 === 0 ? c3 : c2, (isLight ? 0.24 : 0.34) + layer * 0.04));
      grad.addColorStop(1, hexToRgba(c0, 0));
      ctx.fillStyle = grad;
      ctx.fill();
    }
    ctx.restore();
    drawAmbientMotes(ctx, w, h, t, c2, c3, isLight, particles, 0.55);
  } else if (effect === 'starfield_nebula') {
    ctx.save();
    ctx.globalCompositeOperation = glowBlend;
    for (let n = 0; n < 3; n++) {
      const nx = w * (0.24 + n * 0.26 + Math.sin(t * 0.36 + n * 2) * 0.14);
      const ny = h * (0.36 + Math.cos(t * 0.3 + n * 1.7) * 0.2);
      const nr = h * (0.58 + n * 0.1);
      const ng = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr);
      ng.addColorStop(0, hexToRgba(n === 1 ? c3 : c2, isLight ? 0.28 : 0.42));
      ng.addColorStop(1, hexToRgba(c0, 0));
      ctx.fillStyle = ng;
      ctx.fillRect(0, 0, w, h);
    }
    for (const p of particles) {
      const px = ((p.x + t * p.vx * 0.9) % 1 + 1) % 1;
      const py = ((p.y - t * p.vy * 0.55) % 1 + 1) % 1;
      const twinkle = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 3.1 + p.phase * 4), 2);
      ctx.fillStyle = hexToRgba(isLight ? c3 : p.hueIdx === 0 ? '#ffffff' : c3, Math.min(1, twinkle * p.alpha * 1.35));
      ctx.beginPath();
      ctx.arc(px * w, py * h, Math.max(1.2, p.r * (w < 400 ? 2.1 : 3.4)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (effect === 'water_ripples') {
    ctx.save();
    ctx.globalCompositeOperation = glowBlend;
    const cx = w * (0.5 + Math.sin(t * 0.28) * 0.08);
    const cy = h * 0.56;
    const rings = 7;
    for (let i = 0; i < rings; i++) {
      const progress = ((t * 0.26 + i / rings) % 1 + 1) % 1;
      const rx = progress * w * 0.7;
      const ry = progress * h * 0.48;
      const alpha = (1 - progress) * (isLight ? 0.42 : 0.58);
      ctx.strokeStyle = hexToRgba(c3, alpha);
      ctx.lineWidth = Math.max(1.4, (1 - progress) * (w < 400 ? 3.0 : 4.5));
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    drawAmbientMotes(ctx, w, h, t, c2, c3, isLight, particles, 0.5);
  } else if (effect === 'aurora_veil') {
    ctx.save();
    ctx.globalCompositeOperation = glowBlend;
    for (let i = 0; i < 6; i++) {
      const x = w * ((i + 0.5) / 6 + Math.sin(t * 0.48 + i * 1.2) * 0.18);
      const y = h * (0.34 + Math.cos(t * 0.34 + i) * 0.1);
      const grad = ctx.createRadialGradient(x, y, h * 0.04, x, y + h * 0.14, h * 0.85);
      grad.addColorStop(0, hexToRgba(i % 2 === 0 ? c3 : c2, isLight ? 0.3 : 0.48));
      grad.addColorStop(0.55, hexToRgba(c2, isLight ? 0.14 : 0.22));
      grad.addColorStop(1, hexToRgba(c0, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
    drawAmbientMotes(ctx, w, h, t, c2, c3, isLight, particles, 0.55);
  } else if (effect === 'stained_glass') {
    ctx.save();
    ctx.globalCompositeOperation = glowBlend;
    ctx.translate(w / 2, h / 2);
    ctx.rotate(t * 0.14);
    const facets = 12;
    const rad = Math.hypot(w, h) * 0.72;
    for (let i = 0; i < facets; i++) {
      const a0 = (i / facets) * Math.PI * 2;
      const a1 = ((i + 1) / facets) * Math.PI * 2;
      const pulse = 0.16 + 0.18 * Math.sin(t * 1.1 + i * 0.9);
      ctx.fillStyle = hexToRgba(i % 3 === 0 ? c3 : i % 3 === 1 ? c2 : c1, pulse);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a0) * rad, Math.sin(a0) * rad);
      ctx.lineTo(Math.cos(a1) * rad, Math.sin(a1) * rad);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    drawAmbientMotes(ctx, w, h, t, c2, c3, isLight, particles, 0.55);
  } else if (effect === 'cloud_drift') {
    ctx.save();
    ctx.globalCompositeOperation = glowBlend;
    for (let i = 0; i < 8; i++) {
      const px = (((i * 0.17 + t * 0.055 * (0.7 + (i % 3) * 0.25)) % 1.4) + 1.4) % 1.4 - 0.2;
      const py = 0.22 + (i % 4) * 0.18 + Math.sin(t * 0.42 + i) * 0.06;
      const r = h * (0.36 + (i % 3) * 0.14);
      const g = ctx.createRadialGradient(px * w, py * h, 0, px * w, py * h, r);
      g.addColorStop(0, hexToRgba(i % 2 === 0 ? c3 : c2, isLight ? 0.28 : 0.38));
      g.addColorStop(1, hexToRgba(c0, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px * w, py * h, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    drawAmbientMotes(ctx, w, h, t, c2, c3, isLight, particles, 0.45);
  } else if (effect === 'geometric_grid') {
    ctx.save();
    ctx.globalCompositeOperation = glowBlend;
    ctx.strokeStyle = hexToRgba(c3, isLight ? 0.26 : 0.3);
    ctx.lineWidth = w < 400 ? 1 : 1.4;
    const spacing = Math.max(22, Math.round(w / 12));
    const offset = (t * 28) % spacing;
    for (let x = -spacing + offset; x < w + spacing; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + h * 0.24, h);
      ctx.stroke();
    }
    for (let y = -spacing + offset; y < h + spacing; y += spacing) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    // Sweeping luminous beam across the grid
    const sweepX = ((t * 0.18) % 1.4 - 0.2) * w;
    const sweep = ctx.createLinearGradient(sweepX - w * 0.2, 0, sweepX + w * 0.2, h);
    sweep.addColorStop(0, hexToRgba(c3, 0));
    sweep.addColorStop(0.5, hexToRgba(c3, isLight ? 0.2 : 0.28));
    sweep.addColorStop(1, hexToRgba(c3, 0));
    ctx.fillStyle = sweep;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

export const MotionBackdropCanvas: React.FC<{
  spec: MotionSpec;
  speed: number;
  paused: boolean;
  isThumbnail?: boolean;
  active?: boolean;
  className?: string;
}> = React.memo(({ spec, speed, paused, isThumbnail = false, active = true, className = '' }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const timeRef = useRef<number>((spec.seed % 100) * 0.37);
  const speedRef = useRef(clampSpeed(speed));
  const pausedRef = useRef(paused);
  const visibleRef = useRef(true);

  speedRef.current = clampSpeed(speed);
  pausedRef.current = paused;

  const isLight = useMemo(() => isLightHex(spec.palette[0]), [spec.palette]);

  const particles = useMemo<Particle[]>(() => {
    const rng = mulberry32(spec.seed + 101);
    const count = Math.round((isThumbnail ? 18 : 48) * (spec.density ?? 1));
    return Array.from({ length: count }, () => ({
      x: rng(),
      y: rng(),
      r: 0.38 + rng() * 0.85,
      vx: (rng() - 0.5) * 0.036,
      vy: 0.018 + rng() * 0.048,
      phase: rng() * Math.PI * 2,
      alpha: 0.42 + rng() * 0.52,
      hueIdx: rng() > 0.35 ? 0 : 1,
    }));
  }, [spec.seed, spec.density, isThumbnail]);

  useEffect(() => {
    if (!isThumbnail) {
      visibleRef.current = true;
      return;
    }
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        visibleRef.current = entries[0]?.isIntersecting !== false;
      },
      { rootMargin: '80px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [isThumbnail]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = isThumbnail ? 192 : 960;
    const h = isThumbnail ? 108 : 540;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;

    const shouldAnimate = !isThumbnail || active;
    const factor = spec.speedFactor ?? 1;
    const flip = spec.flipX ? -1 : 1;

    const applyPhotoDrift = (t: number) => {
      const img = imgRef.current;
      if (!img) return;
      const zoom = 1.07 + Math.sin(t * 0.24) * 0.035;
      const tx = Math.sin(t * 0.19) * 1.6;
      const ty = Math.cos(t * 0.15) * 1.2;
      img.style.transform = `translate3d(${tx.toFixed(2)}%, ${ty.toFixed(2)}%, 0) scale(${(zoom * flip).toFixed(4)}, ${zoom.toFixed(4)})`;
    };

    // Paint initial frame immediately
    drawMotionFrame(ctx, w, h, timeRef.current, spec, particles, isLight);
    applyPhotoDrift(timeRef.current);
    if (!shouldAnimate) return;

    let rafId = 0;
    let lastDrawMs = performance.now();
    const minFrameMs = isThumbnail ? 58 : 22; // ~17fps on tiny thumbnails, ~45fps on full stage

    const tick = (now: number) => {
      if (pausedRef.current || !visibleRef.current) {
        lastDrawMs = now;
      } else {
        const elapsedMs = now - lastDrawMs;
        if (elapsedMs >= minFrameMs) {
          lastDrawMs = now;
          const dt = Math.min(0.14, Math.max(0, elapsedMs / 1000));
          timeRef.current += dt * speedRef.current * factor * (isThumbnail ? 1.1 : 1.0);
          drawMotionFrame(ctx, w, h, timeRef.current, spec, particles, isLight);
          if (!isThumbnail) {
            applyPhotoDrift(timeRef.current);
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [spec, particles, isThumbnail, active, isLight]);

  const hasPhoto = Boolean(spec.baseImageUrl && isSafeMediaUrl(spec.baseImageUrl));

  return (
    <div ref={wrapRef} className={`absolute inset-0 overflow-hidden ${className}`}>
      {hasPhoto && spec.baseImageUrl && (
        <img
          ref={imgRef}
          src={spec.baseImageUrl}
          alt=""
          loading={isThumbnail ? 'lazy' : 'eager'}
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover select-none will-change-transform"
          style={{
            filter: spec.baseFilter || 'brightness(0.84) contrast(1.06)',
            opacity: spec.baseOpacity ?? 0.72,
            objectPosition: spec.objectPosition || 'center',
            transform: spec.flipX ? 'scaleX(-1) scale(1.07)' : 'scale(1.07)',
          }}
        />
      )}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full object-cover pointer-events-none" />
      <ThemeEmblemSvg emblem={spec.emblem} color={spec.palette[3]} opacity={spec.emblemOpacity} />
    </div>
  );
});
MotionBackdropCanvas.displayName = 'MotionBackdropCanvas';

export const GifSpeedCanvas: React.FC<{
  src: string;
  speed: number;
  paused: boolean;
  className?: string;
}> = React.memo(({ src, speed, paused, className = '' }) => {
  const clamped = clampSpeed(speed);
  const needsCustomPlayback = paused || Math.abs(clamped - 1) > 0.02;
  const [fallbackToImg, setFallbackToImg] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const speedRef = useRef(clamped);
  const pausedRef = useRef(paused);
  speedRef.current = clamped;
  pausedRef.current = paused;

  const hasImageDecoder =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { ImageDecoder?: unknown }).ImageDecoder === 'function';

  useEffect(() => {
    setFallbackToImg(false);
  }, [src]);

  useEffect(() => {
    if (!needsCustomPlayback || !hasImageDecoder || fallbackToImg) return;
    let cancelled = false;
    let timerId = 0;
    let decoder: {
      tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null };
      decode: (opts: { frameIndex: number }) => Promise<{ image: VideoFrame }>;
      close: () => void;
    } | null = null;

    const run = async () => {
      try {
        const resp = await fetch(src);
        if (!resp.ok || cancelled) throw new Error('GIF fetch failed');
        const buf = await resp.arrayBuffer();
        if (cancelled) return;
        const DecCtor = (
          window as unknown as {
            ImageDecoder: new (init: { data: ArrayBuffer; type: string }) => typeof decoder;
          }
        ).ImageDecoder;
        decoder = new DecCtor({ data: buf, type: 'image/gif' });
        if (!decoder) throw new Error('No decoder');
        await decoder.tracks.ready;
        const frameCount = decoder.tracks.selectedTrack?.frameCount || 1;
        let frameIndex = 0;

        const paintNext = async () => {
          if (cancelled || !decoder) return;
          const canvas = canvasRef.current;
          if (!canvas) return;
          try {
            const { image } = await decoder.decode({ frameIndex });
            if (cancelled) {
              image.close();
              return;
            }
            const w = image.displayWidth || image.codedWidth || 640;
            const h = image.displayHeight || image.codedHeight || 360;
            if (canvas.width !== w) canvas.width = w;
            if (canvas.height !== h) canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (ctx) ctx.drawImage(image, 0, 0, w, h);
            const rawMs = Math.max(20, (image.duration || 100_000) / 1000);
            image.close();

            if (frameCount <= 1) return;
            const scheduleNext = () => {
              if (cancelled) return;
              if (pausedRef.current) {
                timerId = window.setTimeout(scheduleNext, 180);
                return;
              }
              frameIndex = (frameIndex + 1) % frameCount;
              void paintNext();
            };
            timerId = window.setTimeout(scheduleNext, Math.max(16, rawMs / speedRef.current));
          } catch {
            if (!cancelled) setFallbackToImg(true);
          }
        };

        await paintNext();
      } catch {
        if (!cancelled) setFallbackToImg(true);
      }
    };

    void run();
    return () => {
      cancelled = true;
      if (timerId) window.clearTimeout(timerId);
      try {
        decoder?.close();
      } catch {
        // ignore close errors
      }
    };
  }, [src, needsCustomPlayback, hasImageDecoder, fallbackToImg]);

  if (!needsCustomPlayback || !hasImageDecoder || fallbackToImg) {
    return (
      <img
        src={src}
        alt=""
        draggable={false}
        className={`absolute inset-0 h-full w-full object-cover select-none ${className}`}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className={`absolute inset-0 h-full w-full object-cover ${className}`}
    />
  );
});
GifSpeedCanvas.displayName = 'GifSpeedCanvas';

export const VideoLoopBackdrop: React.FC<{
  src: string;
  speed: number;
  paused: boolean;
  isThumbnail?: boolean;
  active?: boolean;
  className?: string;
}> = React.memo(({ src, speed, paused, isThumbnail = false, active = true, className = '' }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const clamped = clampSpeed(speed);
  const shouldPlay = !paused && (!isThumbnail || active);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    try {
      v.playbackRate = clamped;
    } catch {
      // ignore unsupported rate
    }
    if (shouldPlay) {
      void v.play().catch(() => {
        // autoplay may be deferred in headless browser
      });
    } else {
      v.pause();
    }
  }, [clamped, shouldPlay, src]);

  return (
    <video
      ref={videoRef}
      src={src}
      autoPlay={shouldPlay}
      loop
      muted
      playsInline
      preload={isThumbnail ? 'metadata' : 'auto'}
      className={`absolute inset-0 h-full w-full object-cover ${className}`}
    />
  );
});
VideoLoopBackdrop.displayName = 'VideoLoopBackdrop';

function buildPatternStyle(spec: ImageArtSpec): React.CSSProperties | null {
  const hex = spec.accentHex || '#D4A853';
  if (!spec.pattern || spec.pattern === 'none') return null;
  if (spec.pattern === 'mesh') {
    return {
      backgroundImage: `radial-gradient(${hexToRgba(hex, 0.22)} 1px, transparent 1px)`,
      backgroundSize: '28px 28px',
      opacity: 0.55,
    };
  }
  if (spec.pattern === 'linen') {
    return {
      backgroundImage: `repeating-linear-gradient(45deg, ${hexToRgba(hex, 0.08)} 0 1px, transparent 1px 12px)`,
      opacity: 0.6,
    };
  }
  if (spec.pattern === 'rays') {
    return {
      backgroundImage: `repeating-conic-gradient(from 0deg at 50% 0%, ${hexToRgba(hex, 0.12)} 0deg 8deg, transparent 8deg 24deg)`,
      opacity: 0.75,
    };
  }
  if (spec.pattern === 'horizon') {
    return {
      backgroundImage: `linear-gradient(to top, ${hexToRgba(hex, 0.22)} 0%, transparent 48%)`,
      opacity: 0.7,
    };
  }
  if (spec.pattern === 'prism') {
    return {
      backgroundImage: `linear-gradient(125deg, ${hexToRgba(hex, 0.16)} 0%, transparent 40%, ${hexToRgba(hex, 0.12)} 100%)`,
      opacity: 0.75,
    };
  }
  if (spec.pattern === 'arch') {
    return {
      backgroundImage: `radial-gradient(ellipse at 50% 10%, transparent 48%, ${hexToRgba(hex, 0.14)} 100%)`,
      opacity: 0.7,
    };
  }
  if (spec.pattern === 'vignette') {
    return {
      backgroundImage: `radial-gradient(ellipse at center, transparent 42%, ${hexToRgba('#000000', 0.34)} 100%)`,
      opacity: 0.85,
    };
  }
  return null;
}

export const StaticArtBackdrop: React.FC<{
  theme: VisualTheme;
  isThumbnail?: boolean;
  className?: string;
}> = React.memo(({ theme, isThumbnail = false, className = '' }) => {
  const spec = theme.imageSpec;
  const hasPhoto = Boolean(spec?.baseImageUrl && isSafeMediaUrl(spec.baseImageUrl));
  const patternStyle = spec ? buildPatternStyle(spec) : null;
  const scale = spec?.scale ?? 1;
  const transform = spec?.flipX ? `scaleX(-1) scale(${scale})` : scale !== 1 ? `scale(${scale})` : undefined;

  return (
    <div
      className={`absolute inset-0 overflow-hidden ${className}`}
      style={{ background: theme.gradientCss }}
    >
      {hasPhoto && spec?.baseImageUrl && (
        <img
          src={spec.baseImageUrl}
          alt=""
          loading={isThumbnail ? 'lazy' : 'eager'}
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover select-none"
          style={{
            filter: spec.filter,
            objectPosition: spec.objectPosition || 'center',
            transform,
          }}
        />
      )}
      {spec?.overlayCss && (
        <div
          className="absolute inset-0"
          style={{
            background: spec.overlayCss,
            mixBlendMode: spec.overlayBlend || 'soft-light',
            opacity: spec.overlayOpacity ?? 0.65,
          }}
        />
      )}
      {patternStyle && <div className="absolute inset-0" style={patternStyle} />}
      <ThemeEmblemSvg
        emblem={spec?.emblem}
        color={spec?.accentHex || theme.accentColor}
        opacity={spec?.emblemOpacity}
      />
    </div>
  );
});
StaticArtBackdrop.displayName = 'StaticArtBackdrop';

export const ThemeBackdrop: React.FC<{
  theme: VisualTheme | null | undefined;
  speed?: number;
  paused?: boolean;
  isThumbnail?: boolean;
  animateThumbnail?: boolean;
  className?: string;
}> = React.memo(({ theme, speed = 1, paused = false, isThumbnail = false, animateThumbnail = false, className = '' }) => {
  if (!theme) {
    return <div className={`absolute inset-0 bg-[#07090f] ${className}`} />;
  }

  const videoSrc = getThemeVideoSrc(theme);
  if (videoSrc) {
    return (
      <VideoLoopBackdrop
        src={videoSrc}
        speed={speed}
        paused={paused}
        isThumbnail={isThumbnail}
        active={animateThumbnail}
        className={className}
      />
    );
  }

  if (theme.motionSpec) {
    return (
      <MotionBackdropCanvas
        spec={theme.motionSpec}
        speed={speed}
        paused={paused}
        isThumbnail={isThumbnail}
        active={animateThumbnail}
        className={className}
      />
    );
  }

  const imgSrc = getThemeBackdropSrc(theme);
  if (imgSrc && isGifUrl(imgSrc)) {
    return (
      <GifSpeedCanvas
        src={imgSrc}
        speed={speed}
        paused={paused || (isThumbnail && !animateThumbnail)}
        className={className}
      />
    );
  }

  if (theme.imageSpec) {
    return <StaticArtBackdrop theme={theme} isThumbnail={isThumbnail} className={className} />;
  }

  if (imgSrc) {
    return (
      <img
        src={imgSrc}
        alt=""
        loading={isThumbnail ? 'lazy' : 'eager'}
        draggable={false}
        className={`absolute inset-0 h-full w-full object-cover select-none ${className}`}
      />
    );
  }

  return (
    <div
      className={`absolute inset-0 ${className}`}
      style={{ background: theme.gradientCss }}
    />
  );
});
ThemeBackdrop.displayName = 'ThemeBackdrop';
