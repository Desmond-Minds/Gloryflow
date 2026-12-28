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

export const MAX_MEDIA_UPLOAD_BYTES = 18 * 1024 * 1024; // 18 MB for images, GIFs, animated WebP, SVG
export const MAX_VIDEO_UPLOAD_BYTES = 60 * 1024 * 1024; // 60 MB for looping motion videos (MP4/WebM/MOV/OGV)

const ALLOWED_IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
  '.avif',
  '.ico',
  '.tif',
  '.tiff',
  '.svg',
]);
const ALLOWED_VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogv', '.ogg']);
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
  '.ogg': 'video/ogg',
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
  '3gp4',
  '3gp5',
]);

const AVIF_BRANDS = new Set(['avif', 'avis', 'mif1', 'msf1']);

export function isValidMediaCategory(raw: unknown): raw is MediaCategory {
  return typeof raw === 'string' && VALID_MEDIA_CATEGORIES.has(raw as MediaCategory);
}

export function detectImageTypeFromMagic(
  buf: Buffer
): { ext: string; mimeType: string; isVideo: false; sanitizedSvg?: string } | null {
  if (!buf || buf.length < 4) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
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
    buf.length >= 6 &&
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
    buf.length >= 12 &&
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
  // BMP: 42 4D ("BM")
  if (buf[0] === 0x42 && buf[1] === 0x4d) {
    return { ext: '.bmp', mimeType: 'image/bmp', isVideo: false };
  }
  // ICO: 00 00 01 00
  if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
    return { ext: '.ico', mimeType: 'image/x-icon', isVideo: false };
  }
  // TIFF: II*\0 (49 49 2A 00) or MM\0* (4D 4D 00 2A)
  if (
    (buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
    (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a)
  ) {
    return { ext: '.tiff', mimeType: 'image/tiff', isVideo: false };
  }
  // AVIF / HEIF ISO BMFF: ....ftyp<avif|avis|mif1|msf1>
  if (buf.length >= 12 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (AVIF_BRANDS.has(brand)) {
      return { ext: '.avif', mimeType: 'image/avif', isVideo: false };
    }
  }
  // SVG: XML/UTF-8 text containing <svg ... </svg> (strictly sanitized before saving)
  if (buf.length <= 4 * 1024 * 1024) {
    const head = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8').trimStart();
    if (head.startsWith('<svg') || head.startsWith('<?xml') || head.includes('<svg')) {
      const sanitized = sanitizeGeneratedSvg(buf.toString('utf8'));
      if (sanitized) {
        return { ext: '.svg', mimeType: 'image/svg+xml', isVideo: false, sanitizedSvg: sanitized };
      }
    }
  }
  return null;
}

export function detectVideoTypeFromMagic(
  buf: Buffer
): { ext: string; mimeType: string; isVideo: true } | null {
  if (!buf || buf.length < 12) return null;
  // MP4 / MOV / M4V ISO BMFF: ....ftyp<brand>
  if (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (ALLOWED_MP4_BRANDS.has(brand)) {
      if (brand === 'qt  ') {
        return { ext: '.mov', mimeType: 'video/quicktime', isVideo: true };
      }
      return { ext: '.mp4', mimeType: 'video/mp4', isVideo: true };
    }
  }
  // WebM / Matroska EBML header: 1A 45 DF A3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { ext: '.webm', mimeType: 'video/webm', isVideo: true };
  }
  // Ogg / OGV: 4F 67 67 53 ("OggS")
  if (buf[0] === 0x4f && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) {
    return { ext: '.ogv', mimeType: 'video/ogg', isVideo: true };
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
    ((category === 'background' || category === 'flyer') && ALLOWED_VIDEO_EXTENSIONS.has(ext));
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

  const allowVideo = category === 'background' || category === 'flyer';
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
          ? 'Supported formats: PNG, JPG, JPEG, WEBP, GIF, BMP, AVIF, TIFF, ICO, SVG, MP4, WebM, MOV, M4V, OGV.'
          : 'Supported image formats: PNG, JPG, JPEG, WEBP, GIF, BMP, AVIF, TIFF, ICO, SVG.',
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
        ? 'File content is not a recognized image or motion video format (PNG, JPG, WEBP, GIF, BMP, AVIF, TIFF, ICO, SVG, MP4, WebM, MOV, OGV).'
        : 'File content is not a recognized image format (PNG, JPG, WEBP, GIF, BMP, AVIF, TIFF, ICO, SVG).',
    };
  }

  if (!detected.isVideo && buffer.length > MAX_MEDIA_UPLOAD_BYTES) {
    return {
      ok: false,
      status: 413,
      error: `Image exceeds the ${Math.round(MAX_MEDIA_UPLOAD_BYTES / 1024 / 1024)} MB size limit.`,
    };
  }

  const bytesToWrite =
    !detected.isVideo && detected.sanitizedSvg
      ? Buffer.from(detected.sanitizedSvg, 'utf8')
      : buffer;

  const catDir = getMediaCategoryDir(category);
  const safeFilename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${detected.ext}`;
  const finalPath = path.resolve(catDir, safeFilename);
  if (!finalPath.startsWith(catDir + path.sep)) {
    return { ok: false, status: 400, error: 'Invalid storage path.' };
  }
  const partPath = `${finalPath}.part`;

  fs.writeFileSync(partPath, bytesToWrite);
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
      sizeBytes: bytesToWrite.length,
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
