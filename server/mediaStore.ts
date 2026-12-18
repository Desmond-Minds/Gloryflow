import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { MediaCategory, UploadedMediaItem } from '../shared/types.ts';
import { DATA_DIR } from './data/persistence.ts';

export const VALID_MEDIA_CATEGORIES = new Set<MediaCategory>([
  'background',
  'logo',
  'portrait',
  'flyer',
]);

export const MAX_MEDIA_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB for raster images & GIFs
export const MAX_VIDEO_UPLOAD_BYTES = 45 * 1024 * 1024; // 45 MB for short looping MP4/WebM backgrounds

const ALLOWED_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const ALLOWED_VIDEO_EXTENSIONS = new Set(['.mp4', '.webm']);
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const ALLOWED_MP4_BRANDS = new Set([
  'isom',
  'iso2',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'M4V ',
  'M4A ',
  'avc1',
  'hvc1',
  'hev1',
  'qt  ',
  'MSNV',
  'dash',
]);

export function isValidMediaCategory(raw: unknown): raw is MediaCategory {
  return typeof raw === 'string' && VALID_MEDIA_CATEGORIES.has(raw as MediaCategory);
}

export function detectImageTypeFromMagic(
  buf: Buffer
): { ext: string; mimeType: string; isVideo: false } | null {
  if (!buf || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: '.png', mimeType: 'image/png', isVideo: false };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mimeType: 'image/jpeg', isVideo: false };
  }
  // GIF87a / GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return { ext: '.gif', mimeType: 'image/gif', isVideo: false };
  }
  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ext: '.webp', mimeType: 'image/webp', isVideo: false };
  }
  return null;
}

export function detectVideoTypeFromMagic(
  buf: Buffer
): { ext: string; mimeType: string; isVideo: true } | null {
  if (!buf || buf.length < 12) return null;
  // MP4 / ISO BMFF: ....ftyp<brand>
  if (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (ALLOWED_MP4_BRANDS.has(brand)) {
      return { ext: '.mp4', mimeType: 'video/mp4', isVideo: true };
    }
  }
  // WebM / Matroska EBML header: 1A 45 DF A3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { ext: '.webm', mimeType: 'video/webm', isVideo: true };
  }
  return null;
}

export function getMediaCategoryDir(category: MediaCategory): string {
  const dir = path.resolve(DATA_DIR, 'uploads', category);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function resolveMediaFilePath(
  category: MediaCategory,
  filename: string
): { filePath: string; mimeType: string } | null {
  if (!isValidMediaCategory(category)) return null;
  if (typeof filename !== 'string' || !filename || filename.length > 180) return null;
  if (!SAFE_FILENAME_RE.test(filename) || filename.includes('..')) return null;
  const ext = path.extname(filename).toLowerCase();
  const allowed =
    ALLOWED_IMAGE_EXTENSIONS.has(ext) ||
    (category === 'background' && ALLOWED_VIDEO_EXTENSIONS.has(ext));
  if (!allowed) return null;

  const catDir = getMediaCategoryDir(category);
  const resolved = path.resolve(catDir, filename);
  if (!resolved.startsWith(catDir + path.sep)) return null;
  return { filePath: resolved, mimeType: EXT_TO_MIME[ext] || 'application/octet-stream' };
}

export function sanitizeDisplayName(rawName: string | undefined, fallback: string): string {
  const base = path.basename((rawName || '').trim()).replace(/\.[^.]+$/, '');
  const cleaned = base.replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 64);
  return cleaned || fallback;
}

export function saveValidatedMediaBuffer(
  category: MediaCategory,
  buffer: Buffer,
  originalName?: string
): { ok: true; item: UploadedMediaItem; isVideo: boolean } | { ok: false; error: string; status: number } {
  if (!isValidMediaCategory(category)) {
    return { ok: false, status: 400, error: 'Invalid media category.' };
  }
  if (!buffer || buffer.length === 0) {
    return { ok: false, status: 400, error: 'Uploaded file is empty.' };
  }

  const allowVideo = category === 'background';
  const maxBytes = allowVideo ? MAX_VIDEO_UPLOAD_BYTES : MAX_MEDIA_UPLOAD_BYTES;
  if (buffer.length > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `File exceeds the ${Math.round(maxBytes / 1024 / 1024)} MB size limit.`,
    };
  }

  if (originalName) {
    const rawExt = path.extname(originalName).toLowerCase();
    const extOk =
      ALLOWED_IMAGE_EXTENSIONS.has(rawExt) || (allowVideo && ALLOWED_VIDEO_EXTENSIONS.has(rawExt));
    if (rawExt && !extOk) {
      return {
        ok: false,
        status: 400,
        error: allowVideo
          ? 'Only PNG, JPG, JPEG, WEBP, GIF, MP4, and WebM files are allowed for backgrounds.'
          : 'Only PNG, JPG, JPEG, WEBP, and GIF image files are allowed.',
      };
    }
  }

  const detected =
    detectImageTypeFromMagic(buffer) || (allowVideo ? detectVideoTypeFromMagic(buffer) : null);
  if (!detected) {
    return {
      ok: false,
      status: 400,
      error: allowVideo
        ? 'File content is not a valid PNG, JPG, WEBP, GIF, MP4, or WebM file.'
        : 'File content is not a valid PNG, JPG, WEBP, or GIF image.',
    };
  }

  if (!detected.isVideo && buffer.length > MAX_MEDIA_UPLOAD_BYTES) {
    return {
      ok: false,
      status: 413,
      error: `Image/GIF exceeds the ${Math.round(MAX_MEDIA_UPLOAD_BYTES / 1024 / 1024)} MB size limit.`,
    };
  }

  const catDir = getMediaCategoryDir(category);
  const safeFilename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${detected.ext}`;
  const finalPath = path.resolve(catDir, safeFilename);
  if (!finalPath.startsWith(catDir + path.sep)) {
    return { ok: false, status: 400, error: 'Invalid storage path.' };
  }
  const partPath = `${finalPath}.part`;

  fs.writeFileSync(partPath, buffer);
  fs.renameSync(partPath, finalPath);

  const labelFallback =
    category === 'logo'
      ? 'Church Logo'
      : category === 'portrait'
      ? 'Speaker Portrait'
      : category === 'flyer'
      ? 'Event Flyer'
      : detected.isVideo
      ? 'Custom Motion Video'
      : detected.ext === '.gif'
      ? 'Custom Motion GIF'
      : 'Custom Background';

  return {
    ok: true,
    isVideo: detected.isVideo,
    item: {
      id: `media-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      category,
      name: sanitizeDisplayName(originalName, labelFallback),
      filename: safeFilename,
      url: `/api/media/${category}/${safeFilename}`,
      mimeType: detected.mimeType,
      sizeBytes: buffer.length,
      createdAt: new Date().toISOString(),
    },
  };
}

export function saveValidatedImageBuffer(
  category: MediaCategory,
  buffer: Buffer,
  originalName?: string
) {
  return saveValidatedMediaBuffer(category, buffer, originalName);
}

export function deleteMediaFile(category: MediaCategory, filename: string): boolean {
  const target = resolveMediaFilePath(category, filename);
  if (!target) return false;
  try {
    if (fs.existsSync(target.filePath)) {
      fs.unlinkSync(target.filePath);
    }
    return true;
  } catch {
    return false;
  }
}

export function sanitizeGeneratedSvg(rawSvg: string): string | null {
  const match = rawSvg.match(/<svg[\s\S]*<\/svg>/i);
  if (!match) return null;
  let svg = match[0];
  // Strip any executable / embedded markup from AI-generated SVG backdrops
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(iframe|object|embed|link|meta|style)[\s\S]*?(<\/\1>|\/?>)/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '')
    .replace(/javascript:/gi, '');
  if (!svg.toLowerCase().startsWith('<svg')) return null;
  return svg;
}
