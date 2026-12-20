import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  GeneratedVisualAsset,
  VisualAspectRatio,
  VisualStylePreset,
} from '../shared/types.ts';
import { DATA_DIR } from './data/persistence.ts';

const SAFE_VISUAL_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

export function getGeneratedVisualsDir(): string {
  const base = process.env.GLORYFLOW_DATA_DIR
    ? path.resolve(process.env.GLORYFLOW_DATA_DIR)
    : path.resolve(process.cwd());
  const dir = path.join(base, 'Gloryflow', 'GeneratedBackgrounds');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getMetadataPath(): string {
  const dir = getGeneratedVisualsDir();
  return path.join(dir, 'gallery-metadata.json');
}

function loadMetadata(): GeneratedVisualAsset[] {
  const metaPath = getMetadataPath();
  try {
    if (!fs.existsSync(metaPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is GeneratedVisualAsset =>
        Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.filename === 'string')
    );
  } catch {
    return [];
  }
}

function saveMetadata(items: GeneratedVisualAsset[]) {
  const metaPath = getMetadataPath();
  const tmpPath = `${metaPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(items.slice(0, 250), null, 2), 'utf8');
  fs.renameSync(tmpPath, metaPath);
}

export function buildVisualPromptForStyle(params: {
  prompt: string;
  style: VisualStylePreset;
  aspectRatio: VisualAspectRatio;
  sermonTheme?: string;
}): string {
  const styleGuides: Record<VisualStylePreset, string> = {
    cinematic_worship:
      'cinematic church sanctuary lighting, warm amber and deep midnight indigo volumetric rays, gentle atmospheric haze, dark calm center for ultra-clear scripture text readability',
    minimal_dark:
      'ultra-clean minimal dark obsidian gradient, subtle brushed bronze and slate light accent near edges, serene dark uncluttered center for crisp broadcast projection',
    soft_glow:
      'soft ethereal sanctuary glow, warm champagne gold and twilight violet horizon, gentle bokeh warmth, balanced dark-toned center for high-contrast white typography',
    abstract_sacred:
      'sacred abstract fluid light ribbons, deep sapphire and gold celestial texture, reverent peaceful composition, quiet center canvas',
    stained_glass:
      'modern subtle cathedral stained glass light reflection, muted jewel tones in deep navy, emerald, and warm amber, darkened center scrim for readable scripture',
    sunrise_hope:
      'dawn breaking over peaceful hills and clouds, golden sunrise glow fading into deep twilight navy upper sky, hopeful reverent worship atmosphere',
  };

  const parts = [
    params.prompt.trim(),
    params.sermonTheme ? `Sermon theme inspiration: ${params.sermonTheme.trim()}` : '',
    styleGuides[params.style] || styleGuides.cinematic_worship,
    `Aspect ratio ${params.aspectRatio}, widescreen church projection backdrop, zero text, no words, no letters, no watermarks, clean readable center`,
  ].filter(Boolean);

  return parts.join('. ');
}

export function listGeneratedVisuals(search?: string): {
  storageDir: string;
  items: GeneratedVisualAsset[];
} {
  const dir = getGeneratedVisualsDir();
  const raw = loadMetadata().filter((item) => {
    const filePath = path.resolve(dir, item.filename);
    return filePath.startsWith(dir + path.sep) && fs.existsSync(filePath);
  });

  const q = (search || '').trim().toLowerCase();
  const filtered = q
    ? raw.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.prompt.toLowerCase().includes(q) ||
          (item.sermonTheme || '').toLowerCase().includes(q) ||
          item.style.toLowerCase().includes(q)
      )
    : raw;

  return {
    storageDir: dir,
    items: filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export function saveGeneratedVisualAsset(params: {
  content: Buffer | string;
  ext: '.png' | '.jpg' | '.webp' | '.svg';
  title: string;
  prompt: string;
  sermonTheme?: string;
  model: string;
  providerUsed: string;
  aspectRatio: VisualAspectRatio;
  style: VisualStylePreset;
  category?: GeneratedVisualAsset['category'];
  sessionId?: string | null;
}): GeneratedVisualAsset {
  const dir = getGeneratedVisualsDir();
  const id = `vis-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const slug = (params.title || 'sanctuary-backdrop')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  const filename = `${Date.now()}-${slug || 'backdrop'}-${crypto.randomBytes(3).toString('hex')}${params.ext}`;
  const targetPath = path.resolve(dir, filename);
  if (!targetPath.startsWith(dir + path.sep)) {
    throw new Error('Invalid generated visual path');
  }

  const partPath = `${targetPath}.part`;
  if (typeof params.content === 'string') {
    fs.writeFileSync(partPath, params.content, 'utf8');
  } else {
    fs.writeFileSync(partPath, params.content);
  }
  fs.renameSync(partPath, targetPath);

  const asset: GeneratedVisualAsset = {
    id,
    filename,
    title: params.title.trim().slice(0, 80) || 'Sanctuary Backdrop',
    url: `/api/visuals/file/${filename}`,
    createdAt: new Date().toISOString(),
    prompt: params.prompt.trim().slice(0, 500),
    sermonTheme: params.sermonTheme?.trim().slice(0, 160),
    model: params.model,
    providerUsed: params.providerUsed,
    aspectRatio: params.aspectRatio,
    style: params.style,
    category: params.category || 'general',
    usageStatus: 'unused',
    sessionId: params.sessionId || null,
  };

  const items = loadMetadata();
  items.unshift(asset);
  saveMetadata(items);
  return asset;
}

export function resolveGeneratedVisualFile(
  filename: string
): { filePath: string; mimeType: string } | null {
  if (typeof filename !== 'string' || !filename || filename.length > 180) return null;
  if (!SAFE_VISUAL_FILENAME_RE.test(filename) || filename.includes('..')) return null;
  const ext = path.extname(filename).toLowerCase();
  const mimeType = EXT_TO_MIME[ext];
  if (!mimeType) return null;
  const dir = getGeneratedVisualsDir();
  const resolved = path.resolve(dir, filename);
  if (!resolved.startsWith(dir + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return { filePath: resolved, mimeType };
}

export function renameGeneratedVisual(id: string, title: string): GeneratedVisualAsset | null {
  const cleaned = title.trim().slice(0, 80);
  if (!cleaned) return null;
  const items = loadMetadata();
  const found = items.find((i) => i.id === id);
  if (!found) return null;
  found.title = cleaned;
  saveMetadata(items);
  return found;
}

export function markGeneratedVisualUsage(
  id: string,
  usageStatus: GeneratedVisualAsset['usageStatus']
): GeneratedVisualAsset | null {
  const items = loadMetadata();
  const found = items.find((i) => i.id === id);
  if (!found) return null;
  found.usageStatus = usageStatus;
  saveMetadata(items);
  return found;
}

export function deleteGeneratedVisual(id: string): boolean {
  const items = loadMetadata();
  const idx = items.findIndex((i) => i.id === id);
  if (idx === -1) return false;
  const [removed] = items.splice(idx, 1);
  saveMetadata(items);
  const resolved = resolveGeneratedVisualFile(removed.filename);
  if (resolved) {
    try {
      fs.unlinkSync(resolved.filePath);
    } catch {
      // ignore fs error
    }
  }
  return true;
}

export function getGeneratedVisualById(id: string): GeneratedVisualAsset | null {
  return loadMetadata().find((i) => i.id === id) || null;
}

export { DATA_DIR };
