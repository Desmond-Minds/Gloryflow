import type {
  ImageArtSpec,
  MotionEffectType,
  ThemeCategory,
  ThemeEmblemType,
  VisualTheme,
} from './types.ts';

export const MASTER_STAGE_IMAGES = {
  worship: '/src/assets/images/stage_bg_worship_1797347453722.jpg',
  praise: '/src/assets/images/stage_bg_praise_1797347453986.jpg',
  scripture: '/src/assets/images/stage_bg_scripture_1797347452108.jpg',
  sermon: '/src/assets/images/stage_bg_sermon_1797347453323.jpg',
  altar: '/src/assets/images/stage_bg_altar_1797347455156.jpg',
  communion: '/src/assets/images/stage_bg_communion_1797594034764.jpg',
  offering: '/src/assets/images/stage_bg_offering_1797594036166.jpg',
  prayer: '/src/assets/images/stage_bg_prayer_1797594038728.jpg',
  cross: '/src/assets/images/stage_bg_cross_1797594039454.jpg',
  waters: '/src/assets/images/stage_bg_waters_1797594038227.jpg',
  heavenly: '/src/assets/images/stage_bg_heavenly_1797594040311.jpg',
} as const;

type MasterKey = keyof typeof MASTER_STAGE_IMAGES;

export const BROWSE_THEME_CATEGORIES: Exclude<
  ThemeCategory,
  'Featured' | 'AI Generated' | 'Uploaded'
>[] = [
  'Worship & Sanctuary',
  'Praise & Celebration',
  'Prayer & Intercession',
  'Holy Communion',
  'Offering & Thanksgiving',
  'Sermon & Scripture',
  'Hymns & Cathedral',
  'Cross, Easter & Grace',
  'Christmas & Advent',
  'Nature, Sky & Waters',
  'Announcements & Clean',
  'Welcome, Youth & Events',
];

interface PaletteDef {
  name: string;
  tone: 'dark' | 'light';
  colors: [string, string, string, string];
  text: string;
  accent: string;
  scrim: number;
  filter: string;
  blend: NonNullable<ImageArtSpec['overlayBlend']>;
}

const DARK_PALETTES: PaletteDef[] = [
  { name: 'Midnight Gold', tone: 'dark', colors: ['#070b14', '#13203b', '#1f365c', '#e6b85c'], text: '#F8FAFC', accent: '#F0C76E', scrim: 0.54, filter: 'contrast(1.08) saturate(0.95) brightness(0.82)', blend: 'soft-light' },
  { name: 'Obsidian Amber', tone: 'dark', colors: ['#0a0705', '#21150c', '#3d2513', '#f59e0b'], text: '#FFFBEB', accent: '#FBBF24', scrim: 0.54, filter: 'sepia(0.28) contrast(1.1) brightness(0.78)', blend: 'multiply' },
  { name: 'Royal Sapphire', tone: 'dark', colors: ['#050a18', '#0c1d42', '#173470', '#7dd3fc'], text: '#F8FAFC', accent: '#93C5FD', scrim: 0.56, filter: 'hue-rotate(12deg) saturate(1.1) brightness(0.76)', blend: 'soft-light' },
  { name: 'Emerald Dusk', tone: 'dark', colors: ['#04120f', '#0a2922', '#13473a', '#6ee7b7'], text: '#F0FDF4', accent: '#6EE7B7', scrim: 0.54, filter: 'hue-rotate(-18deg) saturate(0.92) brightness(0.78)', blend: 'soft-light' },
  { name: 'Crimson Velvet', tone: 'dark', colors: ['#120508', '#2b0d14', '#4a1522', '#fda4af'], text: '#FFF1F2', accent: '#FCD34D', scrim: 0.58, filter: 'hue-rotate(-32deg) contrast(1.1) brightness(0.72)', blend: 'multiply' },
  { name: 'Burgundy Wine', tone: 'dark', colors: ['#14060a', '#2f0e18', '#521a2a', '#e8b464'], text: '#FAF5EB', accent: '#F0C76E', scrim: 0.56, filter: 'sepia(0.22) hue-rotate(-28deg) brightness(0.74)', blend: 'multiply' },
  { name: 'Deep Indigo', tone: 'dark', colors: ['#08071a', '#16133d', '#282266', '#c4b5fd'], text: '#F8FAFC', accent: '#DDD6FE', scrim: 0.56, filter: 'hue-rotate(28deg) saturate(1.05) brightness(0.76)', blend: 'soft-light' },
  { name: 'Bronze Espresso', tone: 'dark', colors: ['#0d0907', '#241911', '#422d1e', '#d9a05b'], text: '#FAF5EB', accent: '#E6B87A', scrim: 0.54, filter: 'sepia(0.42) contrast(1.08) brightness(0.76)', blend: 'multiply' },
  { name: 'Charcoal Slate', tone: 'dark', colors: ['#090b0f', '#171b24', '#272e3d', '#cbd5e1'], text: '#F8FAFC', accent: '#E2E8F0', scrim: 0.52, filter: 'saturate(0.35) contrast(1.12) brightness(0.78)', blend: 'multiply' },
  { name: 'Teal Abyss', tone: 'dark', colors: ['#041014', '#0b252e', '#13404f', '#5eead4'], text: '#F0FDFA', accent: '#5EEAD4', scrim: 0.55, filter: 'hue-rotate(155deg) saturate(0.72) brightness(0.72)', blend: 'multiply' },
  { name: 'Plum Majesty', tone: 'dark', colors: ['#100716', '#261036', '#3f1b59', '#f0abfc'], text: '#FAF5FF', accent: '#F3D08A', scrim: 0.56, filter: 'hue-rotate(245deg) saturate(0.75) brightness(0.74)', blend: 'multiply' },
  { name: 'Forest Cedar', tone: 'dark', colors: ['#071009', '#122416', '#1f3d26', '#bef264'], text: '#F7FEE7', accent: '#FDE68A', scrim: 0.55, filter: 'hue-rotate(68deg) saturate(0.7) brightness(0.74)', blend: 'multiply' },
  { name: 'Rosewood Dawn', tone: 'dark', colors: ['#140a0e', '#2c1620', '#4a2435', '#fbcfe8'], text: '#FFF1F2', accent: '#FDE68A', scrim: 0.56, filter: 'sepia(0.18) hue-rotate(305deg) brightness(0.78)', blend: 'soft-light' },
  { name: 'Copper Flame', tone: 'dark', colors: ['#140804', '#2e1309', '#522210', '#fdba74'], text: '#FFF7ED', accent: '#FDBA74', scrim: 0.56, filter: 'sepia(0.35) saturate(1.25) brightness(0.76)', blend: 'multiply' },
  { name: 'Cobalt Mist', tone: 'dark', colors: ['#060d19', '#0f203d', '#1c3a6b', '#60a5fa'], text: '#EFF6FF', accent: '#BAE6FD', scrim: 0.54, filter: 'hue-rotate(185deg) saturate(0.75) brightness(0.76)', blend: 'soft-light' },
  { name: 'Olive Sanctuary', tone: 'dark', colors: ['#0d0f08', '#1f2412', '#333b1e', '#e5c158'], text: '#FEFCE8', accent: '#FDE047', scrim: 0.56, filter: 'sepia(0.45) hue-rotate(24deg) brightness(0.74)', blend: 'multiply' },
  { name: 'Walnut Sepia', tone: 'dark', colors: ['#0e0a07', '#211811', '#38291d', '#f0c76e'], text: '#FAF5EB', accent: '#F0C76E', scrim: 0.52, filter: 'sepia(0.55) contrast(1.06) brightness(0.74)', blend: 'multiply' },
  { name: 'Starlight Navy', tone: 'dark', colors: ['#040711', '#0a1329', '#14244a', '#e0c078'], text: '#F8FAFC', accent: '#F0C76E', scrim: 0.54, filter: 'contrast(1.12) saturate(0.85) brightness(0.74)', blend: 'multiply' },
  { name: 'Garnet Hearth', tone: 'dark', colors: ['#160606', '#330f0f', '#571b1b', '#fbbf24'], text: '#FEF2F2', accent: '#FCD34D', scrim: 0.58, filter: 'sepia(0.25) hue-rotate(-38deg) brightness(0.72)', blend: 'multiply' },
  { name: 'Silver Graphite', tone: 'dark', colors: ['#0b0c0e', '#1a1d22', '#2c313a', '#d4a853'], text: '#F8FAFC', accent: '#F0C76E', scrim: 0.5, filter: 'grayscale(0.75) contrast(1.1) brightness(0.8)', blend: 'multiply' },
  { name: 'Aegean Twilight', tone: 'dark', colors: ['#05111a', '#0c273b', '#164363', '#a5f3fc'], text: '#ECFEFF', accent: '#A5F3FC', scrim: 0.54, filter: 'hue-rotate(170deg) saturate(0.82) brightness(0.74)', blend: 'soft-light' },
  { name: 'Mahogany Candle', tone: 'dark', colors: ['#120805', '#29130b', '#472113', '#f5c26b'], text: '#FFFBEB', accent: '#F5C26B', scrim: 0.55, filter: 'sepia(0.4) contrast(1.1) brightness(0.75)', blend: 'multiply' },
  { name: 'Amethyst Night', tone: 'dark', colors: ['#0d0717', '#1e1036', '#341c5c', '#e9d5ff'], text: '#FAF5FF', accent: '#E9D5FF', scrim: 0.56, filter: 'hue-rotate(235deg) saturate(0.8) brightness(0.75)', blend: 'soft-light' },
  { name: 'Pine Quiet', tone: 'dark', colors: ['#050e0b', '#0d221b', '#173b2f', '#a7f3d0'], text: '#ECFDF5', accent: '#FDE68A', scrim: 0.55, filter: 'hue-rotate(100deg) saturate(0.65) brightness(0.74)', blend: 'multiply' },
];

const LIGHT_PALETTES: PaletteDef[] = [
  { name: 'Ivory Morning', tone: 'light', colors: ['#fbf8f1', '#f2ead9', '#e5d7bd', '#b47b2b'], text: '#0F172A', accent: '#854D0E', scrim: 0.46, filter: 'brightness(1.12) saturate(0.75) contrast(0.92)', blend: 'screen' },
  { name: 'Linen Parchment', tone: 'light', colors: ['#f8f4ec', '#ece3d2', '#ddd0b6', '#925a1f'], text: '#1C1917', accent: '#7C2D12', scrim: 0.48, filter: 'sepia(0.24) brightness(1.15) contrast(0.9)', blend: 'screen' },
  { name: 'Powder Sky', tone: 'light', colors: ['#f2f7fc', '#e1ecf7', '#c8dcf0', '#1d4ed8'], text: '#0F172A', accent: '#1E40AF', scrim: 0.46, filter: 'brightness(1.12) saturate(0.8) contrast(0.94)', blend: 'screen' },
  { name: 'Sage Mist', tone: 'light', colors: ['#f1f7f4', '#dfece5', '#c8ddd2', '#047857'], text: '#062018', accent: '#065F46', scrim: 0.46, filter: 'hue-rotate(-15deg) brightness(1.12) saturate(0.72)', blend: 'screen' },
  { name: 'Champagne Glow', tone: 'light', colors: ['#fcf7ee', '#f5e8d0', '#ebd5ad', '#a16207'], text: '#1E1B18', accent: '#854D0E', scrim: 0.46, filter: 'sepia(0.18) brightness(1.14) saturate(0.82)', blend: 'screen' },
  { name: 'Blush Dawn', tone: 'light', colors: ['#fcf3f5', '#f5e0e6', '#e9c8d2', '#9d174d'], text: '#1F1016', accent: '#831843', scrim: 0.48, filter: 'hue-rotate(310deg) brightness(1.14) saturate(0.7)', blend: 'screen' },
  { name: 'Alabaster Pearl', tone: 'light', colors: ['#f8fafc', '#eef2f6', '#dce3ec', '#475569'], text: '#0F172A', accent: '#1E3A8A', scrim: 0.44, filter: 'saturate(0.35) brightness(1.16) contrast(0.92)', blend: 'screen' },
  { name: 'Lavender Cloud', tone: 'light', colors: ['#f6f3fc', '#eae3f7', '#d8ccf0', '#6d28d9'], text: '#1E1233', accent: '#5B21B6', scrim: 0.46, filter: 'hue-rotate(230deg) brightness(1.15) saturate(0.65)', blend: 'screen' },
];

interface CategoryBlueprint {
  category: (typeof BROWSE_THEME_CATEGORIES)[number];
  stageAffinity: string;
  motionCount: number;
  imageCount: number;
  fontStyle: 'sans' | 'serif';
  masters: MasterKey[];
  effects: MotionEffectType[];
  emblems: ThemeEmblemType[];
  lightRatio: number; // 0 to 0.45
  preferredDark: number[];
  preferredLight: number[];
  adjectives: string[];
  nouns: string[];
  motionNouns: string[];
}

const CATEGORY_BLUEPRINTS: CategoryBlueprint[] = [
  {
    category: 'Worship & Sanctuary',
    stageAffinity: 'Slow worship',
    motionCount: 35,
    imageCount: 50,
    fontStyle: 'sans',
    masters: ['worship', 'prayer', 'heavenly', 'altar', 'waters'],
    effects: ['light_rays', 'silk_waves', 'aurora_veil', 'golden_bokeh', 'dove_motes', 'starfield_nebula'],
    emblems: ['none', 'rays', 'arch', 'rings'],
    lightRatio: 0.22,
    preferredDark: [0, 2, 6, 9, 14, 17, 20, 22, 12],
    preferredLight: [0, 2, 4, 6, 7],
    adjectives: ['Sacred', 'Still', 'Radiant', 'Reverent', 'Serene', 'Luminous', 'Quiet', 'Hallowed', 'Majestic', 'Gentle', 'Golden', 'Heavenly', 'Eternal', 'Celestial', 'Graceful', 'Sovereign', 'Pure', 'Tender', 'Deep', 'Holy'],
    nouns: ['Sanctuary', 'Presence', 'Horizon', 'Atrium', 'Refuge', 'Glory', 'Veil', 'Choir', 'Stillness', 'Wonder', 'Haven', 'Atmosphere', 'Radiance', 'Courtyard', 'Solitude', 'Canopy'],
    motionNouns: ['Drift', 'Flow', 'Glow', 'Veil', 'Stream', 'Rays', 'Breeze', 'Pulse', 'Shimmer', 'Ascent', 'Mist', 'Halo'],
  },
  {
    category: 'Praise & Celebration',
    stageAffinity: 'High-energy praise',
    motionCount: 30,
    imageCount: 45,
    fontStyle: 'sans',
    masters: ['praise', 'offering', 'worship', 'heavenly'],
    effects: ['ember_rise', 'aurora_veil', 'golden_bokeh', 'light_rays', 'geometric_grid', 'silk_waves'],
    emblems: ['none', 'rays', 'rings', 'star'],
    lightRatio: 0.18,
    preferredDark: [1, 4, 10, 13, 18, 21, 0, 6, 14],
    preferredLight: [4, 5, 0, 2],
    adjectives: ['Jubilant', 'Joyful', 'Triumphant', 'Vibrant', 'Blazing', 'Festive', 'Victorious', 'Soaring', 'Crowned', 'Exalted', 'Radiant', 'Electric', 'Glorious', 'Golden', 'Uplifted', 'Bright'],
    nouns: ['Anthem', 'Jubilee', 'Crown', 'Celebration', 'Triumph', 'Chorus', 'Festival', 'Praise', 'Spark', 'Rejoicing', 'Banner', 'Crescendo', 'Dawn', 'Radiance', 'Harmony'],
    motionNouns: ['Sparks', 'Burst', 'Waves', 'Surge', 'Flare', 'Embers', 'Cascade', 'Beams', 'Rise', 'Ribbon', 'Pulse'],
  },
  {
    category: 'Prayer & Intercession',
    stageAffinity: 'Intercessory prayer',
    motionCount: 30,
    imageCount: 45,
    fontStyle: 'serif',
    masters: ['prayer', 'altar', 'waters', 'communion', 'worship'],
    effects: ['candle_glow', 'light_rays', 'starfield_nebula', 'dove_motes', 'ember_rise', 'water_ripples'],
    emblems: ['none', 'arch', 'cross', 'rings'],
    lightRatio: 0.16,
    preferredDark: [0, 2, 17, 21, 22, 6, 8, 12, 7, 1],
    preferredLight: [0, 1, 6, 7],
    adjectives: ['Quiet', 'Humble', 'Midnight', 'Watchful', 'Tender', 'Faithful', 'Devoted', 'Merciful', 'Contrite', 'Whispered', 'Peaceful', 'Sacred', 'Candlelit', 'Steadfast', 'Upper Room', 'Deep'],
    nouns: ['Altar', 'Vigil', 'Supplication', 'Incense', 'Watch', 'Mercy Seat', 'Chamber', 'Intercession', 'Prayer', 'Vesper', 'Kneeling', 'Shelter', 'Solace', 'Stillness', 'Beacon'],
    motionNouns: ['Candlelight', 'Ascent', 'Embers', 'Motes', 'Breath', 'Vigil', 'Glow', 'Drift', 'Halo', 'Stillness'],
  },
  {
    category: 'Holy Communion',
    stageAffinity: 'Communion',
    motionCount: 25,
    imageCount: 40,
    fontStyle: 'serif',
    masters: ['communion', 'altar', 'scripture', 'prayer'],
    effects: ['candle_glow', 'golden_bokeh', 'light_rays', 'stained_glass', 'dove_motes', 'silk_waves'],
    emblems: ['none', 'chalice', 'cross', 'wheat', 'arch'],
    lightRatio: 0.15,
    preferredDark: [5, 4, 18, 7, 16, 21, 1, 12, 17],
    preferredLight: [1, 4, 0, 5],
    adjectives: ['Covenant', 'Broken', 'Sacred', 'Precious', 'Remembered', 'Redeemed', 'Atoning', 'Hallowed', 'Merciful', 'Gracious', 'Unblemished', 'Upper Room', 'Bountiful', 'Poured', 'Living', 'Blessed'],
    nouns: ['Table', 'Chalice', 'Cup', 'Bread', 'Covenant', 'Supper', 'Eucharist', 'Vine', 'Remembrance', 'Fellowship', 'Grace', 'Sacrifice', 'Altar', 'Communion', 'Banquet'],
    motionNouns: ['Candlelight', 'Shimmer', 'Warmth', 'Rays', 'Bokeh', 'Glow', 'Motes', 'Drift', 'Radiance'],
  },
  {
    category: 'Offering & Thanksgiving',
    stageAffinity: 'Offering',
    motionCount: 25,
    imageCount: 40,
    fontStyle: 'sans',
    masters: ['offering', 'praise', 'heavenly', 'scripture'],
    effects: ['golden_bokeh', 'light_rays', 'ember_rise', 'cloud_drift', 'silk_waves', 'geometric_grid'],
    emblems: ['none', 'wheat', 'rays', 'rings'],
    lightRatio: 0.25,
    preferredDark: [1, 7, 13, 15, 16, 11, 21, 3, 0],
    preferredLight: [4, 0, 1, 3],
    adjectives: ['Grateful', 'Abundant', 'Golden', 'Cheerful', 'Harvest', 'Blessed', 'Generous', 'Firstfruit', 'Faithful', 'Overflowing', 'Thankful', 'Bountiful', 'Warm', 'Rich', 'Autumn', 'Fruitful'],
    nouns: ['Harvest', 'Gratitude', 'Tithe', 'Offering', 'Provision', 'Seedtime', 'Blessing', 'Stewardship', 'Thanksgiving', 'Sheaves', 'Bounty', 'Field', 'Treasury', 'Increase', 'Gift'],
    motionNouns: ['Gold', 'Dust', 'Sunbeams', 'Gleam', 'Drift', 'Sparkle', 'Breeze', 'Flow', 'Glow'],
  },
  {
    category: 'Sermon & Scripture',
    stageAffinity: 'Main sermon',
    motionCount: 25,
    imageCount: 50,
    fontStyle: 'serif',
    masters: ['sermon', 'scripture', 'prayer', 'heavenly', 'cross'],
    effects: ['light_rays', 'silk_waves', 'stained_glass', 'geometric_grid', 'cloud_drift', 'golden_bokeh'],
    emblems: ['none', 'bible', 'arch', 'rays'],
    lightRatio: 0.26,
    preferredDark: [8, 19, 16, 0, 7, 2, 3, 15, 17, 23],
    preferredLight: [1, 0, 6, 2, 3],
    adjectives: ['Living', 'Timeless', 'Ancient', 'Editorial', 'Steadfast', 'Illuminated', 'Refined', 'Scholarly', 'Inspired', 'Written', 'Clear', 'Enduring', 'Noble', 'Sovereign', 'Anchored', 'Classic'],
    nouns: ['Scripture', 'Parchment', 'Scroll', 'Word', 'Testament', 'Pulpit', 'Truth', 'Wisdom', 'Gospel', 'Stone', 'Folio', 'Doctrine', 'Chapter', 'Promise', 'Foundation', 'Lamp'],
    motionNouns: ['Dust', 'Beams', 'Lines', 'Drift', 'Wash', 'Grain', 'Shimmer', 'Veil', 'Flow'],
  },
  {
    category: 'Hymns & Cathedral',
    stageAffinity: 'Congregational hymns',
    motionCount: 20,
    imageCount: 40,
    fontStyle: 'serif',
    masters: ['prayer', 'scripture', 'communion', 'sermon', 'altar'],
    effects: ['stained_glass', 'light_rays', 'candle_glow', 'silk_waves', 'golden_bokeh'],
    emblems: ['none', 'arch', 'cross', 'bible'],
    lightRatio: 0.2,
    preferredDark: [16, 17, 0, 5, 7, 8, 19, 21, 22],
    preferredLight: [1, 0, 6, 4],
    adjectives: ['Classic', 'Gothic', 'Cathedral', 'Heritage', 'Resonant', 'Solemn', 'Grand', 'Vesper', 'Abbey', 'Chapel', 'Choral', 'Timeless', 'Vaulted', 'Revered', 'Sacred', 'Aged'],
    nouns: ['Hymnal', 'Nave', 'Vault', 'Rose Window', 'Belfry', 'Organ', 'Chancel', 'Psalter', 'Refrain', 'Cloister', 'Stanza', 'Canticle', 'Basilica', 'Spire', 'Pew'],
    motionNouns: ['Prism', 'Shafts', 'Refraction', 'Light', 'Glow', 'Drift', 'Halo', 'Shimmer'],
  },
  {
    category: 'Cross, Easter & Grace',
    stageAffinity: 'Altar call',
    motionCount: 25,
    imageCount: 40,
    fontStyle: 'serif',
    masters: ['cross', 'heavenly', 'communion', 'altar', 'prayer'],
    effects: ['light_rays', 'cloud_drift', 'dove_motes', 'ember_rise', 'aurora_veil', 'candle_glow'],
    emblems: ['cross', 'rays', 'none', 'arch', 'rings'],
    lightRatio: 0.24,
    preferredDark: [12, 4, 0, 5, 6, 13, 17, 1, 22],
    preferredLight: [0, 4, 5, 2, 6],
    adjectives: ['Risen', 'Calvary', 'Redeeming', 'Forgiven', 'Empty', 'Graceful', 'Victorious', 'Crimson', 'Sunrise', 'Newborn', 'Triumphed', 'Merciful', 'Easter', 'Lenten', 'Resurrection', 'Savior'],
    nouns: ['Cross', 'Hill', 'Dawn', 'Grace', 'Tomb', 'Redemption', 'Ridge', 'Morning', 'Salvation', 'Hope', 'Crown', 'Ransom', 'Promise', 'Light', 'Victory'],
    motionNouns: ['Sunrise', 'Rays', 'Clouds', 'Motes', 'Ascent', 'Glow', 'Break', 'Radiance', 'Veil'],
  },
  {
    category: 'Christmas & Advent',
    stageAffinity: 'Welcome',
    motionCount: 20,
    imageCount: 35,
    fontStyle: 'serif',
    masters: ['altar', 'prayer', 'heavenly', 'worship'],
    effects: ['starfield_nebula', 'golden_bokeh', 'candle_glow', 'dove_motes', 'light_rays', 'aurora_veil'],
    emblems: ['star', 'none', 'rays', 'rings'],
    lightRatio: 0.18,
    preferredDark: [17, 0, 4, 18, 23, 3, 2, 10, 1],
    preferredLight: [6, 2, 0, 4],
    adjectives: ['Bethlehem', 'Silent', 'Starlit', 'Wondrous', 'Advent', 'Noel', 'Yuletide', 'Frosty', 'Heralded', 'Emmanuel', 'Golden', 'Midnight', 'Nativity', 'Peaceful', 'Winter', 'Promised'],
    nouns: ['Star', 'Night', 'Manger', 'Carol', 'Candle', 'Eve', 'Wreath', 'Wonder', 'Herald', 'Tidings', 'Glow', 'Sky', 'Garland', 'Light', 'Promise'],
    motionNouns: ['Starlight', 'Snowfall', 'Bokeh', 'Twinkle', 'Glow', 'Shimmer', 'Drift', 'Halo'],
  },
  {
    category: 'Nature, Sky & Waters',
    stageAffinity: 'Scripture reading',
    motionCount: 25,
    imageCount: 45,
    fontStyle: 'sans',
    masters: ['waters', 'heavenly', 'cross', 'offering'],
    effects: ['water_ripples', 'cloud_drift', 'aurora_veil', 'light_rays', 'starfield_nebula', 'dove_motes'],
    emblems: ['none', 'waves', 'rays', 'wheat'],
    lightRatio: 0.34,
    preferredDark: [3, 9, 20, 23, 11, 2, 14, 17, 15],
    preferredLight: [3, 2, 0, 6, 4],
    adjectives: ['Still', 'Living', 'Emerald', 'Misty', 'Morning', 'Alpine', 'Tranquil', 'Glassy', 'Breezy', 'Coastal', 'Verdant', 'Sunlit', 'Cloud', 'Cedar', 'Silver', 'Meadow'],
    nouns: ['Waters', 'River', 'Pasture', 'Lake', 'Valley', 'Peak', 'Mist', 'Sky', 'Brook', 'Shore', 'Forest', 'Summit', 'Horizon', 'Cloudscape', 'Spring', 'Canopy'],
    motionNouns: ['Ripples', 'Current', 'Drift', 'Mist', 'Breeze', 'Reflections', 'Tide', 'Clouds', 'Flow'],
  },
  {
    category: 'Announcements & Clean',
    stageAffinity: 'Announcements',
    motionCount: 20,
    imageCount: 35,
    fontStyle: 'sans',
    masters: ['sermon', 'heavenly', 'worship'],
    effects: ['geometric_grid', 'silk_waves', 'golden_bokeh', 'light_rays', 'aurora_veil'],
    emblems: ['none', 'rings', 'rays'],
    lightRatio: 0.32,
    preferredDark: [8, 19, 0, 2, 3, 9, 6, 14, 7],
    preferredLight: [6, 2, 0, 3, 7],
    adjectives: ['Crisp', 'Clean', 'Modern', 'Minimal', 'Studio', 'Broadcast', 'Soft', 'Matte', 'Refined', 'Balanced', 'Subtle', 'Clear', 'Polished', 'Calm', 'Neutral', 'Sleek'],
    nouns: ['Canvas', 'Slate', 'Backdrop', 'Frame', 'Panel', 'Surface', 'Bulletin', 'Stage', 'Gradient', 'Field', 'Board', 'Linen', 'Glass', 'Silk', 'Paper'],
    motionNouns: ['Grid', 'Sweep', 'Lines', 'Wash', 'Wave', 'Pulse', 'Shift', 'Flow'],
  },
  {
    category: 'Welcome, Youth & Events',
    stageAffinity: 'Welcome',
    motionCount: 20,
    imageCount: 35,
    fontStyle: 'sans',
    masters: ['praise', 'worship', 'heavenly', 'waters', 'offering'],
    effects: ['aurora_veil', 'silk_waves', 'geometric_grid', 'ember_rise', 'golden_bokeh', 'dove_motes'],
    emblems: ['none', 'rings', 'rays', 'star'],
    lightRatio: 0.28,
    preferredDark: [10, 14, 9, 13, 6, 2, 22, 12, 1],
    preferredLight: [4, 2, 5, 7, 3],
    adjectives: ['Warm', 'Welcoming', 'NextGen', 'Dynamic', 'Fresh', 'United', 'Open', 'Bold', 'Fellowship', 'Bright', 'Creative', 'Rising', 'Vivid', 'Friendly', 'Inspiring', 'New'],
    nouns: ['Welcome', 'Gathering', 'Revival', 'Conference', 'Community', 'Summit', 'Wave', 'Family', 'Spark', 'Home', 'Movement', 'Vision', 'Future', 'Encounter', 'Bridge'],
    motionNouns: ['Pulse', 'Aurora', 'Waves', 'Sparks', 'Prism', 'Glide', 'Ribbon', 'Glow'],
  },
];

const CROP_POSITIONS = [
  '50% 50%',
  '50% 30%',
  '50% 70%',
  '30% 40%',
  '70% 40%',
  '35% 60%',
  '65% 60%',
  '25% 25%',
  '75% 25%',
  '45% 20%',
  '55% 80%',
  '20% 50%',
  '80% 50%',
];

const ART_PATTERNS: NonNullable<ImageArtSpec['pattern']>[] = [
  'mesh',
  'rays',
  'arch',
  'horizon',
  'prism',
  'vignette',
  'linen',
];

function makeUniqueName(
  used: Set<string>,
  adjs: string[],
  nouns: string[],
  paletteName: string,
  index: number
): string {
  const a = adjs[index % adjs.length];
  const n = nouns[Math.floor(index / adjs.length) % nouns.length];
  let candidate = `${a} ${n}`;
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  const pWord = paletteName.split(' ')[0];
  candidate = `${pWord} ${a} ${n}`;
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  const pWord2 = paletteName.split(' ')[1] || 'Light';
  candidate = `${a} ${n} in ${pWord2}`;
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  // Cycle through palette combinations deterministically
  for (let k = 0; k < adjs.length * nouns.length; k++) {
    const a2 = adjs[(index + k * 3 + 1) % adjs.length];
    const n2 = nouns[(index + k * 5 + 2) % nouns.length];
    const alt = `${a2} ${pWord2} ${n2}`;
    if (!used.has(alt)) {
      used.add(alt);
      return alt;
    }
  }
  candidate = `${a} ${n} ${paletteName}`;
  used.add(candidate);
  return candidate;
}

function buildGradientCss(p: PaletteDef, angle: number, variant: number): string {
  const [c0, c1, c2, c3] = p.colors;
  if (variant % 3 === 0) {
    const x = 25 + ((variant * 19) % 50);
    const y = 18 + ((variant * 23) % 60);
    return `radial-gradient(ellipse at ${x}% ${y}%, ${c2} 0%, ${c1} 48%, ${c0} 100%)`;
  }
  if (variant % 3 === 1) {
    return `linear-gradient(${angle}deg, ${c0} 0%, ${c1} 44%, ${c2} 84%, ${c3}33 100%)`;
  }
  return `radial-gradient(circle at 80% 15%, ${c3}2e 0%, transparent 45%), radial-gradient(circle at 20% 85%, ${c2}88 0%, transparent 55%), linear-gradient(${angle}deg, ${c0} 0%, ${c1} 100%)`;
}

function buildOverlayCss(p: PaletteDef, angle: number, variant: number): string {
  const [c0, c1, c2, c3] = p.colors;
  if (p.tone === 'light') {
    return `linear-gradient(${angle}deg, ${c0}cc 0%, ${c1}88 50%, ${c2}b8 100%)`;
  }
  if (variant % 2 === 0) {
    return `linear-gradient(${angle}deg, ${c0}d9 0%, ${c1}7a 46%, ${c3}38 100%)`;
  }
  return `radial-gradient(ellipse at ${30 + ((variant * 17) % 40)}% ${25 + ((variant * 13) % 50)}%, ${c3}44 0%, ${c1}66 48%, ${c0}e0 100%)`;
}

function generateCatalog(): { motion: VisualTheme[]; image: VisualTheme[] } {
  const motion: VisualTheme[] = [];
  const image: VisualTheme[] = [];
  const usedMotionNames = new Set<string>();
  const usedImageNames = new Set<string>();

  let mCounter = 1;
  let iCounter = 1;

  for (let bIdx = 0; bIdx < CATEGORY_BLUEPRINTS.length; bIdx++) {
    const bp = CATEGORY_BLUEPRINTS[bIdx];
    const lightMotionCount = Math.round(bp.motionCount * bp.lightRatio);
    const lightImageCount = Math.round(bp.imageCount * bp.lightRatio);

    // 1. Build Motion / Animated Loop Themes
    for (let i = 0; i < bp.motionCount; i++) {
      const isLight = i >= bp.motionCount - lightMotionCount;
      const pal = isLight
        ? LIGHT_PALETTES[bp.preferredLight[i % bp.preferredLight.length]]
        : DARK_PALETTES[bp.preferredDark[i % bp.preferredDark.length]];
      const effect = bp.effects[(i + bIdx) % bp.effects.length];
      // ~62% blend a master studio photograph softly underneath the animated motion layer
      const usePhoto = i % 5 !== 2 && i % 5 !== 4;
      const masterKey = bp.masters[(i + Math.floor(i / bp.effects.length)) % bp.masters.length];
      const angle = (115 + i * 29 + bIdx * 17) % 360;
      const emblem = i % 4 === 0 ? bp.emblems[i % bp.emblems.length] : 'none';
      const id = `motion-${String(mCounter).padStart(3, '0')}`;
      const name = makeUniqueName(usedMotionNames, bp.adjectives, bp.motionNouns, pal.name, i * 3 + bIdx);

      motion.push({
        id,
        name,
        stageAffinity: bp.stageAffinity,
        mediaKind: 'motion',
        category: bp.category,
        tone: pal.tone,
        gradientCss: buildGradientCss(pal, angle, i + bIdx),
        scrimOpacity: isLight ? Math.max(0.24, pal.scrim - 0.16) : Math.max(0.2, pal.scrim - 0.28),
        textColor: pal.text,
        accentColor: pal.accent,
        fontStyle: i % 5 === 0 ? (bp.fontStyle === 'serif' ? 'sans' : 'serif') : bp.fontStyle,
        isCatalog: true,
        motionSpec: {
          effect,
          seed: mCounter * 97 + bIdx * 31,
          palette: pal.colors,
          baseImageUrl: usePhoto ? MASTER_STAGE_IMAGES[masterKey] : undefined,
          baseFilter: usePhoto ? pal.filter : undefined,
          baseOpacity: usePhoto ? (isLight ? 0.56 : 0.68 + (i % 3) * 0.08) : 0,
          objectPosition: CROP_POSITIONS[(i + bIdx * 2) % CROP_POSITIONS.length],
          flipX: i % 2 === 1 && masterKey !== 'cross',
          density: Number((0.95 + ((i * 17) % 60) / 100).toFixed(2)),
          angle,
          speedFactor: Number((0.92 + ((i * 13) % 45) / 100).toFixed(2)),
          emblem,
          emblemOpacity: emblem === 'none' ? 0 : isLight ? 0.14 : 0.16,
        },
      });
      mCounter++;
    }

    // 2. Build Curated High-Quality Image Themes
    for (let i = 0; i < bp.imageCount; i++) {
      const isLight = i >= bp.imageCount - lightImageCount;
      const pal = isLight
        ? LIGHT_PALETTES[bp.preferredLight[i % bp.preferredLight.length]]
        : DARK_PALETTES[bp.preferredDark[i % bp.preferredDark.length]];
      // ~64% are richly color-graded / focal-cropped photographic compositions from the 11 master plates
      // ~36% are original editorial geometric/painterly/emblem graphic sanctuary stills
      const usePhoto = i % 11 !== 3 && i % 11 !== 6 && i % 11 !== 9 && i % 11 !== 10;
      const masterKey = bp.masters[i % bp.masters.length];
      const angle = (120 + i * 23 + bIdx * 19) % 360;
      const cropIdx = (Math.floor(i / bp.masters.length) + bIdx) % CROP_POSITIONS.length;
      const scale = usePhoto
        ? cropIdx === 0
          ? 1.0
          : Number((1.06 + (cropIdx % 4) * 0.06).toFixed(2))
        : 1.0;
      const pattern = usePhoto
        ? i % 3 === 0
          ? 'vignette'
          : i % 5 === 0
          ? 'rays'
          : 'none'
        : ART_PATTERNS[(i + bIdx) % ART_PATTERNS.length];
      const emblem =
        !usePhoto && i % 2 === 0
          ? bp.emblems[(i + 1) % bp.emblems.length]
          : usePhoto && i % 9 === 0 && bp.emblems.includes('arch')
          ? 'arch'
          : 'none';
      const id = `img-${String(iCounter).padStart(3, '0')}`;
      const name = makeUniqueName(usedImageNames, bp.adjectives, bp.nouns, pal.name, i * 2 + bIdx);

      // Vary subtle filter tint per photo repeat so every card feels distinctly graded
      const extraSat = 0.86 + ((i % 4) * 0.1);
      const extraBright = isLight ? 1.0 + (i % 3) * 0.04 : 0.92 + (i % 4) * 0.05;
      const gradedFilter = usePhoto
        ? `${pal.filter} saturate(${extraSat.toFixed(2)}) brightness(${extraBright.toFixed(2)})`
        : undefined;

      image.push({
        id,
        name,
        stageAffinity: bp.stageAffinity,
        mediaKind: 'image',
        category: bp.category,
        tone: pal.tone,
        gradientCss: buildGradientCss(pal, angle, i * 2 + bIdx),
        scrimOpacity: isLight ? pal.scrim : pal.scrim - 0.04,
        textColor: pal.text,
        accentColor: pal.accent,
        fontStyle: i % 4 === 0 ? (bp.fontStyle === 'serif' ? 'sans' : 'serif') : bp.fontStyle,
        isCatalog: true,
        imageSpec: {
          baseImageUrl: usePhoto ? MASTER_STAGE_IMAGES[masterKey] : undefined,
          filter: gradedFilter,
          objectPosition: CROP_POSITIONS[cropIdx],
          scale,
          flipX: usePhoto && Math.floor(i / bp.masters.length) % 2 === 1 && masterKey !== 'cross',
          overlayCss: buildOverlayCss(pal, angle, i + bIdx),
          overlayBlend: pal.blend,
          overlayOpacity: usePhoto ? (isLight ? 0.52 : 0.58 + (i % 3) * 0.08) : 0.85,
          pattern,
          accentHex: pal.colors[3],
          emblem,
          emblemOpacity: emblem === 'none' ? 0 : isLight ? 0.14 : 0.18,
        },
      });
      iCounter++;
    }
  }

  return { motion, image };
}

const built = generateCatalog();

export const CATALOG_MOTION_THEMES: VisualTheme[] = built.motion;
export const CATALOG_IMAGE_THEMES: VisualTheme[] = built.image;
export const CATALOG_THEMES: VisualTheme[] = [...built.motion, ...built.image];

export const CATALOG_COUNTS = {
  motion: CATALOG_MOTION_THEMES.length, // 300
  image: CATALOG_IMAGE_THEMES.length, // 500
  total: CATALOG_THEMES.length, // 800
} as const;

const CATALOG_MAP = new Map<string, VisualTheme>(CATALOG_THEMES.map((t) => [t.id, t]));

export function findCatalogThemeById(id: string | null | undefined): VisualTheme | undefined {
  if (!id) return undefined;
  return CATALOG_MAP.get(id);
}
