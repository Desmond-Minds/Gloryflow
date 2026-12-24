import type { ProjectionSlide } from './types.ts';

/**
 * Shared Flexible Bible Reference Parser & Live Scripture Reference Extractor.
 * Supports natural input formats, extensive book aliases/abbreviations,
 * typos/fuzzy matching, canonical chapter/verse validation, and disambiguation.
 */

export const CANONICAL_BIBLE_BOOKS: string[] = [
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy',
  'Joshua', 'Judges', 'Ruth', '1 Samuel', '2 Samuel',
  '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra',
  'Nehemiah', 'Esther', 'Job', 'Psalms', 'Proverbs',
  'Ecclesiastes', 'Song of Solomon', 'Isaiah', 'Jeremiah', 'Lamentations',
  'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos',
  'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk',
  'Zephaniah', 'Haggai', 'Zechariah', 'Malachi',
  'Matthew', 'Mark', 'Luke', 'John', 'Acts',
  'Romans', '1 Corinthians', '2 Corinthians', 'Galatians', 'Ephesians',
  'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians', '1 Timothy',
  '2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James',
  '1 Peter', '2 Peter', '1 John', '2 John', '3 John',
  'Jude', 'Revelation',
];

/**
 * Exact canonical verse counts per chapter for all 66 books (index 0 = Chapter 1).
 * Used to validate references and disambiguate short/ambiguous book abbreviations
 * (e.g., "Jon 3:16" -> John 3:16 because Jonah ch. 3 only has 10 verses).
 */
export const CANONICAL_BOOK_CHAPTER_VERSES: Record<string, number[]> = {
  Genesis: [31, 25, 24, 26, 32, 22, 24, 22, 29, 32, 32, 20, 18, 24, 21, 16, 27, 33, 38, 18, 34, 24, 20, 67, 34, 35, 46, 22, 35, 43, 55, 32, 20, 31, 29, 43, 36, 30, 23, 23, 57, 38, 34, 34, 28, 34, 31, 22, 33, 26],
  Exodus: [22, 25, 22, 31, 23, 30, 25, 32, 35, 29, 10, 51, 22, 31, 27, 36, 16, 27, 25, 26, 36, 31, 33, 18, 40, 37, 21, 43, 46, 38, 18, 35, 23, 35, 35, 38, 29, 31, 43, 38],
  Leviticus: [17, 16, 17, 35, 19, 30, 38, 36, 24, 20, 47, 8, 59, 57, 33, 34, 16, 30, 37, 27, 24, 33, 44, 23, 55, 46, 34],
  Numbers: [54, 34, 51, 49, 31, 27, 89, 26, 23, 36, 35, 16, 33, 45, 41, 50, 13, 32, 22, 29, 35, 41, 30, 25, 18, 65, 23, 31, 40, 16, 54, 42, 56, 29, 34, 13],
  Deuteronomy: [46, 37, 29, 49, 33, 25, 26, 20, 29, 22, 32, 32, 18, 29, 23, 22, 20, 22, 21, 20, 23, 30, 25, 22, 19, 19, 26, 68, 29, 20, 30, 52, 29, 12],
  Joshua: [18, 24, 17, 24, 15, 27, 26, 35, 27, 43, 23, 24, 33, 15, 63, 10, 18, 28, 51, 9, 45, 34, 16, 33],
  Judges: [36, 23, 31, 24, 31, 40, 25, 35, 57, 18, 40, 15, 25, 20, 20, 31, 13, 31, 30, 48, 25],
  Ruth: [22, 23, 18, 22],
  '1 Samuel': [28, 36, 21, 22, 12, 21, 17, 22, 27, 27, 15, 25, 23, 52, 35, 23, 58, 30, 24, 42, 15, 23, 29, 22, 44, 25, 12, 25, 11, 31, 13],
  '2 Samuel': [27, 32, 39, 12, 25, 23, 29, 18, 13, 19, 27, 31, 39, 33, 37, 23, 29, 33, 43, 26, 22, 51, 39, 25],
  '1 Kings': [53, 46, 28, 34, 18, 38, 51, 66, 28, 29, 43, 33, 34, 31, 34, 34, 24, 46, 21, 43, 29, 53],
  '2 Kings': [18, 25, 27, 44, 27, 33, 20, 29, 37, 36, 21, 21, 25, 29, 38, 20, 41, 37, 37, 21, 26, 20, 37, 20, 30],
  '1 Chronicles': [54, 55, 24, 43, 26, 81, 40, 40, 44, 14, 47, 40, 14, 17, 29, 43, 27, 17, 19, 8, 30, 19, 32, 31, 31, 32, 34, 21, 30],
  '2 Chronicles': [17, 18, 17, 22, 14, 42, 22, 18, 31, 19, 23, 16, 22, 15, 19, 14, 19, 34, 11, 37, 20, 12, 21, 27, 28, 23, 9, 27, 36, 27, 21, 33, 25, 33, 27, 23],
  Ezra: [11, 70, 13, 24, 17, 22, 28, 36, 15, 44],
  Nehemiah: [11, 20, 32, 23, 19, 19, 73, 18, 38, 39, 36, 47, 31],
  Esther: [22, 23, 15, 17, 14, 14, 10, 17, 32, 3],
  Job: [22, 13, 26, 21, 27, 30, 21, 22, 35, 22, 20, 25, 28, 22, 35, 22, 16, 21, 29, 29, 34, 30, 17, 25, 6, 14, 23, 28, 25, 31, 40, 22, 33, 37, 16, 33, 24, 41, 30, 24, 34, 17],
  Psalms: [6, 12, 8, 8, 12, 10, 17, 9, 20, 18, 7, 8, 6, 7, 5, 11, 15, 50, 14, 9, 13, 31, 6, 10, 22, 12, 14, 9, 11, 12, 24, 11, 22, 22, 28, 12, 40, 22, 13, 17, 13, 11, 5, 26, 17, 11, 9, 14, 20, 23, 19, 9, 6, 7, 23, 13, 11, 11, 17, 12, 8, 12, 11, 10, 13, 20, 7, 35, 36, 5, 24, 20, 28, 23, 10, 12, 20, 72, 13, 19, 16, 8, 18, 12, 13, 17, 7, 18, 52, 17, 16, 15, 5, 23, 11, 13, 12, 9, 9, 5, 8, 28, 22, 35, 45, 48, 43, 13, 31, 7, 10, 10, 9, 8, 18, 19, 2, 29, 176, 7, 8, 9, 4, 8, 5, 6, 5, 6, 8, 8, 3, 18, 3, 3, 21, 26, 9, 8, 24, 13, 10, 7, 12, 15, 21, 10, 20, 14, 9, 6],
  Proverbs: [33, 22, 35, 27, 23, 35, 27, 36, 18, 32, 31, 28, 25, 35, 33, 33, 28, 24, 29, 30, 31, 29, 35, 34, 28, 28, 27, 28, 27, 33, 31],
  Ecclesiastes: [18, 26, 22, 16, 20, 12, 29, 17, 18, 20, 10, 14],
  'Song of Solomon': [17, 17, 11, 16, 16, 13, 13, 14],
  Isaiah: [31, 22, 26, 6, 30, 13, 25, 22, 21, 34, 16, 6, 22, 32, 9, 14, 14, 7, 25, 6, 17, 25, 18, 23, 12, 21, 13, 29, 24, 33, 9, 20, 24, 17, 10, 22, 38, 22, 8, 31, 29, 25, 28, 28, 25, 13, 15, 22, 26, 11, 23, 15, 12, 17, 13, 12, 21, 14, 21, 22, 11, 12, 19, 12, 25, 24],
  Jeremiah: [19, 37, 25, 31, 31, 30, 34, 22, 26, 25, 23, 17, 27, 22, 21, 21, 27, 23, 15, 18, 14, 30, 40, 10, 38, 24, 22, 17, 32, 24, 40, 44, 26, 22, 19, 32, 21, 28, 18, 16, 18, 22, 13, 30, 5, 28, 7, 47, 39, 46, 64, 34],
  Lamentations: [22, 22, 66, 22, 22],
  Ezekiel: [28, 10, 27, 17, 17, 14, 27, 18, 11, 22, 25, 28, 23, 23, 8, 63, 24, 32, 14, 49, 32, 31, 49, 27, 17, 21, 36, 26, 21, 26, 18, 32, 33, 31, 15, 38, 28, 23, 29, 49, 26, 20, 27, 31, 25, 24, 23, 35],
  Daniel: [21, 49, 30, 37, 31, 28, 28, 27, 27, 21, 45, 13],
  Hosea: [11, 23, 5, 19, 15, 11, 16, 14, 17, 15, 12, 14, 16, 9],
  Joel: [20, 32, 21],
  Amos: [15, 16, 15, 13, 27, 14, 17, 14, 15],
  Obadiah: [21],
  Jonah: [17, 10, 10, 11],
  Micah: [16, 13, 12, 13, 15, 16, 20],
  Nahum: [15, 13, 19],
  Habakkuk: [17, 20, 19],
  Zephaniah: [18, 15, 20],
  Haggai: [15, 23],
  Zechariah: [21, 13, 10, 14, 11, 15, 14, 23, 17, 12, 17, 14, 9, 21],
  Malachi: [14, 17, 18, 6],
  Matthew: [25, 23, 17, 25, 48, 34, 29, 34, 38, 42, 30, 50, 58, 36, 39, 28, 27, 35, 30, 34, 46, 46, 39, 51, 46, 75, 66, 20],
  Mark: [45, 28, 35, 41, 43, 56, 37, 38, 50, 52, 33, 44, 37, 72, 47, 20],
  Luke: [80, 52, 38, 44, 39, 49, 50, 56, 62, 42, 54, 59, 35, 35, 32, 31, 37, 43, 48, 47, 38, 71, 56, 53],
  John: [51, 25, 36, 54, 47, 71, 53, 59, 41, 42, 57, 50, 38, 31, 27, 33, 26, 40, 42, 31, 25],
  Acts: [26, 47, 26, 37, 42, 15, 60, 40, 43, 48, 30, 25, 52, 28, 41, 40, 34, 28, 41, 38, 40, 30, 35, 27, 27, 32, 44, 31],
  Romans: [32, 29, 31, 25, 21, 23, 25, 39, 33, 21, 36, 21, 14, 23, 33, 27],
  '1 Corinthians': [31, 16, 23, 21, 13, 20, 40, 13, 27, 33, 34, 31, 13, 40, 58, 24],
  '2 Corinthians': [24, 17, 18, 18, 21, 18, 16, 24, 15, 18, 33, 21, 14],
  Galatians: [24, 21, 29, 31, 26, 18],
  Ephesians: [23, 22, 21, 32, 33, 24],
  Philippians: [30, 30, 21, 23],
  Colossians: [29, 23, 25, 18],
  '1 Thessalonians': [10, 20, 13, 18, 28],
  '2 Thessalonians': [12, 17, 18],
  '1 Timothy': [20, 15, 16, 16, 25, 21],
  '2 Timothy': [18, 26, 17, 22],
  Titus: [16, 15, 15],
  Philemon: [25],
  Hebrews: [14, 18, 19, 16, 14, 20, 28, 13, 28, 39, 40, 29, 25],
  James: [27, 26, 18, 17, 20],
  '1 Peter': [25, 25, 22, 19, 14],
  '2 Peter': [21, 22, 18],
  '1 John': [10, 29, 24, 21, 21],
  '2 John': [13],
  '3 John': [14],
  Jude: [25],
  Revelation: [20, 29, 22, 11, 14, 17, 17, 13, 21, 11, 19, 17, 18, 20, 8, 21, 18, 24, 21, 15, 27, 21],
};

export const SINGLE_CHAPTER_BOOKS = new Set<string>([
  'Obadiah',
  'Philemon',
  '2 John',
  '3 John',
  'Jude',
]);

/**
 * Extensive book alias dictionary mapping compact alphanumeric keys (lowercase, no spaces/punctuation)
 * to one or more canonical Bible books (ordered by primary preference).
 */
const BOOK_ALIAS_CANDIDATES: Record<string, string[]> = {
  // Genesis
  gen: ['Genesis'], ge: ['Genesis'], gn: ['Genesis'], genesis: ['Genesis'], genes: ['Genesis'], genisis: ['Genesis'], jenesis: ['Genesis'], genesys: ['Genesis'],
  // Exodus
  ex: ['Exodus'], exo: ['Exodus'], exod: ['Exodus'], exodus: ['Exodus'], exodos: ['Exodus'], exodous: ['Exodus'],
  // Leviticus
  lev: ['Leviticus'], le: ['Leviticus'], lv: ['Leviticus'], levit: ['Leviticus'], leviticus: ['Leviticus'], leveticus: ['Leviticus'], liviticus: ['Leviticus'], levitcus: ['Leviticus'],
  // Numbers
  num: ['Numbers'], nu: ['Numbers'], nm: ['Numbers'], nb: ['Numbers'], numb: ['Numbers'], number: ['Numbers'], numbers: ['Numbers'],
  // Deuteronomy
  deut: ['Deuteronomy'], deu: ['Deuteronomy'], dt: ['Deuteronomy'], de: ['Deuteronomy'], deuteronomy: ['Deuteronomy'], deutronomy: ['Deuteronomy'], duteronomy: ['Deuteronomy'], deuternomy: ['Deuteronomy'], dutronomy: ['Deuteronomy'],
  // Joshua
  josh: ['Joshua'], jos: ['Joshua'], jsh: ['Joshua'], joshua: ['Joshua'], joshwa: ['Joshua'],
  // Judges
  judg: ['Judges'], jdg: ['Judges'], jg: ['Judges'], jdgs: ['Judges'], judge: ['Judges'], judges: ['Judges'],
  // Ruth
  ru: ['Ruth'], rth: ['Ruth'], rut: ['Ruth'], ruth: ['Ruth'],
  // 1 Samuel
  '1sam': ['1 Samuel'], '1sa': ['1 Samuel'], '1sm': ['1 Samuel'], '1samuel': ['1 Samuel'], '1samwel': ['1 Samuel'],
  // 2 Samuel
  '2sam': ['2 Samuel'], '2sa': ['2 Samuel'], '2sm': ['2 Samuel'], '2samuel': ['2 Samuel'], '2samwel': ['2 Samuel'],
  // 1 Kings
  '1kgs': ['1 Kings'], '1ki': ['1 Kings'], '1kg': ['1 Kings'], '1k': ['1 Kings'], '1kin': ['1 Kings'], '1king': ['1 Kings'], '1kings': ['1 Kings'],
  // 2 Kings
  '2kgs': ['2 Kings'], '2ki': ['2 Kings'], '2kg': ['2 Kings'], '2k': ['2 Kings'], '2kin': ['2 Kings'], '2king': ['2 Kings'], '2kings': ['2 Kings'],
  // 1 Chronicles
  '1chr': ['1 Chronicles'], '1ch': ['1 Chronicles'], '1chron': ['1 Chronicles'], '1chronicle': ['1 Chronicles'], '1chronicles': ['1 Chronicles'], '1cronicles': ['1 Chronicles'], '1chronical': ['1 Chronicles'],
  // 2 Chronicles
  '2chr': ['2 Chronicles'], '2ch': ['2 Chronicles'], '2chron': ['2 Chronicles'], '2chronicle': ['2 Chronicles'], '2chronicles': ['2 Chronicles'], '2cronicles': ['2 Chronicles'], '2chronical': ['2 Chronicles'],
  // Ezra
  ezr: ['Ezra'], ezra: ['Ezra'], esra: ['Ezra'],
  // Nehemiah
  neh: ['Nehemiah'], ne: ['Nehemiah'], nehemiah: ['Nehemiah'], nehemaya: ['Nehemiah'], nehemayah: ['Nehemiah'], nehemia: ['Nehemiah'], nihemiah: ['Nehemiah'],
  // Esther
  est: ['Esther'], esth: ['Esther'], es: ['Esther'], esther: ['Esther'], estar: ['Esther'],
  // Job
  jb: ['Job'], job: ['Job'],
  // Psalms
  ps: ['Psalms'], psa: ['Psalms'], psal: ['Psalms'], psm: ['Psalms'], pslm: ['Psalms'], pslms: ['Psalms'], pss: ['Psalms'], psalm: ['Psalms'], psalms: ['Psalms'],
  salm: ['Psalms'], salms: ['Psalms'], sam: ['Psalms'], sams: ['Psalms'], palm: ['Psalms'], palms: ['Psalms'], psam: ['Psalms'], psams: ['Psalms'], psamls: ['Psalms'], psaml: ['Psalms'], sarm: ['Psalms'], sarms: ['Psalms'],
  // Proverbs
  prov: ['Proverbs'], pro: ['Proverbs'], pr: ['Proverbs'], prv: ['Proverbs'], proverb: ['Proverbs'], proverbs: ['Proverbs'], provarbs: ['Proverbs'], provers: ['Proverbs'],
  // Ecclesiastes
  eccl: ['Ecclesiastes'], ecc: ['Ecclesiastes'], ec: ['Ecclesiastes'], eccles: ['Ecclesiastes'], ecclesiastes: ['Ecclesiastes'], qoh: ['Ecclesiastes'],
  ecclesiastics: ['Ecclesiastes'], eclesiastes: ['Ecclesiastes'], ecclesiates: ['Ecclesiastes'], eclesiastics: ['Ecclesiastes'],
  // Song of Solomon
  song: ['Song of Solomon'], songs: ['Song of Solomon'], sos: ['Song of Solomon'], sng: ['Song of Solomon'], so: ['Song of Solomon'], cant: ['Song of Solomon'], canticles: ['Song of Solomon'], songofsolomon: ['Song of Solomon'], songofsongs: ['Song of Solomon'], solomon: ['Song of Solomon'],
  // Isaiah
  isa: ['Isaiah'], is: ['Isaiah'], isaiah: ['Isaiah'], isaya: ['Isaiah'], isayah: ['Isaiah'], isaia: ['Isaiah'], isiah: ['Isaiah'], izaya: ['Isaiah'], izayah: ['Isaiah'],
  // Jeremiah
  jer: ['Jeremiah'], je: ['Jeremiah'], jr: ['Jeremiah'], jeremiah: ['Jeremiah'], jeremaya: ['Jeremiah'], jeremayah: ['Jeremiah'], jeremia: ['Jeremiah'], jerimiah: ['Jeremiah'],
  // Lamentations
  lam: ['Lamentations'], la: ['Lamentations'], lament: ['Lamentations'], lamentation: ['Lamentations'], lamentations: ['Lamentations'], lamentashions: ['Lamentations'],
  // Ezekiel
  ezek: ['Ezekiel'], eze: ['Ezekiel'], ezk: ['Ezekiel'], ezekiel: ['Ezekiel'], ezekial: ['Ezekiel'], ezekel: ['Ezekiel'], ezikiel: ['Ezekiel'],
  // Daniel
  dan: ['Daniel'], da: ['Daniel'], dn: ['Daniel'], daniel: ['Daniel'], danyel: ['Daniel'],
  // Hosea
  hos: ['Hosea'], ho: ['Hosea'], hosea: ['Hosea'], hoseah: ['Hosea'], hozea: ['Hosea'],
  // Joel
  jl: ['Joel'], joe: ['Joel'], joel: ['Joel'],
  // Amos
  am: ['Amos'], amo: ['Amos'], amos: ['Amos'],
  // Obadiah
  ob: ['Obadiah'], oba: ['Obadiah'], obad: ['Obadiah'], obadiah: ['Obadiah'], obadaya: ['Obadiah'], obadia: ['Obadiah'],
  // Jonah / John ambiguous shorthand
  jnh: ['Jonah'], jonah: ['Jonah'], jona: ['Jonah'],
  jon: ['Jonah', 'John'],
  // Micah
  mic: ['Micah'], mi: ['Micah'], mc: ['Micah'], micah: ['Micah'], mika: ['Micah'], mikah: ['Micah'],
  // Nahum
  nah: ['Nahum'], na: ['Nahum'], nahum: ['Nahum'],
  // Habakkuk
  hab: ['Habakkuk'], hb: ['Habakkuk'], habakkuk: ['Habakkuk'], habakuk: ['Habakkuk'], habbakuk: ['Habakkuk'], habacuc: ['Habakkuk'], haveacook: ['Habakkuk'], habakook: ['Habakkuk'],
  // Zephaniah
  zeph: ['Zephaniah'], zep: ['Zephaniah'], zp: ['Zephaniah'], zephaniah: ['Zephaniah'], zephanaya: ['Zephaniah'], zefaniah: ['Zephaniah'], zephenia: ['Zephaniah'],
  // Haggai
  hag: ['Haggai'], hg: ['Haggai'], haggai: ['Haggai'], hagai: ['Haggai'], haggay: ['Haggai'],
  // Zechariah
  zech: ['Zechariah'], zec: ['Zechariah'], zc: ['Zechariah'], zechariah: ['Zechariah'], zecharaya: ['Zechariah'], zekariah: ['Zechariah'], zachariah: ['Zechariah'], zacharia: ['Zechariah'],
  // Malachi
  mal: ['Malachi'], ml: ['Malachi'], malachi: ['Malachi'], malakai: ['Malachi'], malaky: ['Malachi'], malaki: ['Malachi'], malachai: ['Malachi'],
  // Matthew
  matt: ['Matthew'], mat: ['Matthew'], mt: ['Matthew'], matthew: ['Matthew'], mathew: ['Matthew'], mathiew: ['Matthew'], mattew: ['Matthew'], stmatthew: ['Matthew'],
  // Mark
  mk: ['Mark'], mrk: ['Mark'], mr: ['Mark'], mar: ['Mark'], mark: ['Mark'], stmark: ['Mark'],
  // Luke
  lk: ['Luke'], luk: ['Luke'], lu: ['Luke'], luke: ['Luke'], stluke: ['Luke'], look: ['Luke'],
  // John
  jn: ['John'], jhn: ['John'], joh: ['John'], john: ['John'], jhon: ['John'], stjohn: ['John'], saintjohn: ['John'],
  jo: ['John', 'Joshua', 'Joel', 'Job', 'Jonah'],
  // Acts
  ac: ['Acts'], act: ['Acts'], acts: ['Acts'], actsoftheapostles: ['Acts'], axe: ['Acts'], ax: ['Acts'],
  // Romans
  rom: ['Romans'], ro: ['Romans'], rm: ['Romans'], roman: ['Romans'], romans: ['Romans'], romance: ['Romans'], romens: ['Romans'],
  // 1 Corinthians
  '1cor': ['1 Corinthians'], '1co': ['1 Corinthians'], '1corin': ['1 Corinthians'], '1corinthian': ['1 Corinthians'], '1corinthians': ['1 Corinthians'],
  '1corintians': ['1 Corinthians'], '1corintian': ['1 Corinthians'], '1currintians': ['1 Corinthians'], '1corenthians': ['1 Corinthians'], '1corinthias': ['1 Corinthians'],
  // 2 Corinthians
  '2cor': ['2 Corinthians'], '2co': ['2 Corinthians'], '2corin': ['2 Corinthians'], '2corinthian': ['2 Corinthians'], '2corinthians': ['2 Corinthians'],
  '2corintians': ['2 Corinthians'], '2corintian': ['2 Corinthians'], '2currintians': ['2 Corinthians'], '2corenthians': ['2 Corinthians'], '2corinthias': ['2 Corinthians'],
  // Galatians
  gal: ['Galatians'], ga: ['Galatians'], galatian: ['Galatians'], galatians: ['Galatians'], galations: ['Galatians'], galashians: ['Galatians'], galashans: ['Galatians'], galasians: ['Galatians'], galation: ['Galatians'],
  // Ephesians (including heavy ASR homophones like "effecient" / "efficient" / "efishians")
  eph: ['Ephesians'], ep: ['Ephesians'], ephes: ['Ephesians'], ephesian: ['Ephesians'], ephesians: ['Ephesians'],
  effecient: ['Ephesians'], effecients: ['Ephesians'], efficient: ['Ephesians'], efficients: ['Ephesians'],
  efishians: ['Ephesians'], efesians: ['Ephesians'], efeshans: ['Ephesians'], efesian: ['Ephesians'],
  epheshians: ['Ephesians'], ephisians: ['Ephesians'], ephesans: ['Ephesians'], affecient: ['Ephesians'], ofesians: ['Ephesians'],
  // Philippians / Philemon
  phil: ['Philippians', 'Philemon'], php: ['Philippians'], pp: ['Philippians'], phl: ['Philippians', 'Philemon'], phlp: ['Philippians'], philippian: ['Philippians'], philippians: ['Philippians'],
  philipians: ['Philippians'], phillipians: ['Philippians'], fillipians: ['Philippians'], filipians: ['Philippians'], filippians: ['Philippians'], philipian: ['Philippians'],
  // Colossians
  col: ['Colossians'], co: ['Colossians'], colossian: ['Colossians'], colossians: ['Colossians'],
  collasions: ['Colossians'], collisions: ['Colossians'], collision: ['Colossians'], colosians: ['Colossians'], coloshans: ['Colossians'], colassians: ['Colossians'],
  // 1 Thessalonians
  '1thess': ['1 Thessalonians'], '1th': ['1 Thessalonians'], '1thes': ['1 Thessalonians'], '1thessalonian': ['1 Thessalonians'], '1thessalonians': ['1 Thessalonians'],
  '1thesalonians': ['1 Thessalonians'], '1tesalonians': ['1 Thessalonians'], '1tessalonians': ['1 Thessalonians'], '1thessalonias': ['1 Thessalonians'],
  // 2 Thessalonians
  '2thess': ['2 Thessalonians'], '2th': ['2 Thessalonians'], '2thes': ['2 Thessalonians'], '2thessalonian': ['2 Thessalonians'], '2thessalonians': ['2 Thessalonians'],
  '2thesalonians': ['2 Thessalonians'], '2tesalonians': ['2 Thessalonians'], '2tessalonians': ['2 Thessalonians'], '2thessalonias': ['2 Thessalonians'],
  // 1 Timothy
  '1tim': ['1 Timothy'], '1ti': ['1 Timothy'], '1tm': ['1 Timothy'], '1timothy': ['1 Timothy'], '1timoty': ['1 Timothy'], '1timoti': ['1 Timothy'],
  // 2 Timothy
  '2tim': ['2 Timothy'], '2ti': ['2 Timothy'], '2tm': ['2 Timothy'], '2timothy': ['2 Timothy'], '2timoty': ['2 Timothy'], '2timoti': ['2 Timothy'],
  // Titus
  tit: ['Titus'], ti: ['Titus'], titus: ['Titus'], titous: ['Titus'], titas: ['Titus'], tightus: ['Titus'],
  // Philemon
  phlm: ['Philemon'], phm: ['Philemon'], philem: ['Philemon'], pm: ['Philemon'], philemon: ['Philemon'], filemon: ['Philemon'], phylemon: ['Philemon'], filimon: ['Philemon'], philimon: ['Philemon'],
  // Hebrews
  heb: ['Hebrews'], he: ['Hebrews'], hebrew: ['Hebrews'], hebrews: ['Hebrews'], hebruise: ['Hebrews'], hebreus: ['Hebrews'], hebroos: ['Hebrews'], ebrews: ['Hebrews'],
  // James
  jas: ['James'], jam: ['James'], jm: ['James'], jms: ['James'], james: ['James'], jame: ['James'],
  // 1 Peter
  '1pet': ['1 Peter'], '1pe': ['1 Peter'], '1pt': ['1 Peter'], '1p': ['1 Peter'], '1peter': ['1 Peter'], '1pita': ['1 Peter'],
  // 2 Peter
  '2pet': ['2 Peter'], '2pe': ['2 Peter'], '2pt': ['2 Peter'], '2p': ['2 Peter'], '2peter': ['2 Peter'], '2pita': ['2 Peter'],
  // 1 John
  '1jn': ['1 John'], '1jo': ['1 John'], '1jhn': ['1 John'], '1joh': ['1 John'], '1john': ['1 John'], '1jhon': ['1 John'],
  // 2 John
  '2jn': ['2 John'], '2jo': ['2 John'], '2jhn': ['2 John'], '2joh': ['2 John'], '2john': ['2 John'], '2jhon': ['2 John'],
  // 3 John
  '3jn': ['3 John'], '3jo': ['3 John'], '3jhn': ['3 John'], '3joh': ['3 John'], '3john': ['3 John'], '3jhon': ['3 John'],
  // Jude / Judges
  jud: ['Jude', 'Judges'], jde: ['Jude'], jude: ['Jude'], judah: ['Jude'],
  // Revelation
  rev: ['Revelation'], re: ['Revelation'], rv: ['Revelation'], revel: ['Revelation'], revelation: ['Revelation'], revelations: ['Revelation'], revalation: ['Revelation'], revelashion: ['Revelation'], revilation: ['Revelation'], apoc: ['Revelation'],
};

/**
 * Common everyday English words that happen to be ASR homophones for Bible books.
 * In embedded sentence extraction (without explicit "chapter/verse/colon" or scripture cue),
 * we require stronger context before treating these as Bible book names.
 */
const AMBIGUOUS_ENGLISH_HOMOPHONES = new Set<string>([
  'efficient', 'efficients', 'romance', 'axe', 'ax', 'act', 'palm', 'palms', 'sam', 'sams',
  'collision', 'collisions', 'look', 'is', 'in', 'am', 'he', 'so', 're', 'co', 'do', 'to', 'no', 'go',
  'number', 'numbers', 'judge', 'judges', 'mark', 'job', 'song', 'songs', 'pro', 'jam', 'tit',
]);

/**
 * Phonetic key for matching unseen STT/accent misspellings of Bible book names
 * (e.g., "effecient" -> "efsn", "ephesians" -> "efsn"; "fillipians" -> "flpn", "philippians" -> "flpn").
 */
function phoneticBookFold(word: string): string {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return '';
  const folded = clean
    .replace(/ph/g, 'f')
    .replace(/ght/g, 't')
    .replace(/(?:tion|sion|cian|sian|tian|shian|shun|cient|sient|tient)/g, 'sn')
    .replace(/(?:ch|sh)/g, 's')
    .replace(/[ckq]/g, 'k')
    .replace(/z/g, 's')
    .replace(/v/g, 'f')
    .replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1')
    .replace(/(?!^)[aeiou]/g, '')
    .replace(/(.)\1+/g, '$1')
    .replace(/s$/, '');
  return folded;
}

/**
 * Normalizes heavily garbled ASR/STT tokens for "chapter", "verse", and ordinal book prefixes
 * (e.g. "effecient choetr 3 veses 4" -> "effecient chapter 3 verse 4") without altering regular prose.
 */
export function normalizeSttBiblicalTerms(input: string): string {
  if (!input || typeof input !== 'string') return '';
  const numLookahead =
    '(?=\\s*(?:\\d|\\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\\b))';

  let out = input
    // Garbled STT "chapter" variants before a chapter number ("choetr 3", "chptr 3", "chater 3", "chapta 3", "shapter 3", "chepter 3")
    .replace(
      new RegExp(
        `\\b(?:choet(?:er|re|r)?|chptr|chater|chapta|chaptr|chapt|chepter|shapter|chaper|chapte|chap\\.?|ch\\.?|chapters?)\\s*(?:(?:number|no\\.?)\\s*)?${numLookahead}`,
        'gi'
      ),
      'chapter '
    )
    // Garbled STT "verse" variants before a verse number ("veses 4", "vese 4", "vesses 4", "vases 4", "vass 4", "vrs 4", "verces 4", "vurs 4")
    .replace(
      new RegExp(
        `\\b(?:veses?|vesses?|vases?|vass(?:es)?|vrs|verces?|vurs(?:es)?|vers(?:es)?\\.?|vs\\.?|v\\.?)\\s*(?:(?:number|no\\.?)\\s*)?${numLookahead}`,
        'gi'
      ),
      'verse '
    )
    // Accent ordinal mishearings directly before numbered Bible book stems
    .replace(
      /\b(?:fast|fist|firs)\s+(?=(?:sam|king|chron|cron|corin|corint|currin|coren|thess|thesa|tesa|tim|pet|pita|john|jhon))/gi,
      '1 '
    )
    .replace(
      /\b(?:secon|sacon)\s+(?=(?:sam|king|chron|cron|corin|corint|currin|coren|thess|thesa|tesa|tim|pet|pita|john|jhon))/gi,
      '2 '
    );

  return out;
}

const SPOKEN_NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

export interface ParsedBibleCandidate {
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  score: number;
  isValidInCanon: boolean;
  matchReason: 'exact' | 'alias' | 'prefix' | 'fuzzy';
}

export interface FlexibleBibleParseResult {
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  chapterOnly: boolean;
  translationHint?: string;
  normalizedLabel: string;
  confidence: number;
  matchReason: 'exact' | 'alias' | 'prefix' | 'fuzzy';
  isValidInCanon: boolean;
  validationWarning?: string;
  /** Additional plausible matches when the user typed an ambiguous abbreviation/typo. */
  alternatives: ParsedBibleCandidate[];
}

function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = v;
    }
  }
  return dp[m][n];
}

function consonantSkeleton(s: string): string {
  const clean = s.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!clean) return '';
  return clean[0] + clean.slice(1).replace(/[aeiouy]/g, '');
}

function extractBookNumberPrefix(compact: string): { num: string; rest: string } {
  const m = compact.match(/^([1-3])(.+)$/);
  if (m) return { num: m[1], rest: m[2] };
  return { num: '', rest: compact };
}

export function isValidCanonicalReference(
  book: string,
  chapter: number,
  verseStart: number,
  verseEnd = verseStart
): { valid: boolean; maxChapter: number; maxVerse: number } {
  const chapters = CANONICAL_BOOK_CHAPTER_VERSES[book];
  if (!chapters || chapters.length === 0) {
    return { valid: true, maxChapter: 150, maxVerse: 176 };
  }
  const maxChapter = chapters.length;
  if (chapter < 1 || chapter > maxChapter) {
    return { valid: false, maxChapter, maxVerse: chapters[0] || 1 };
  }
  const maxVerse = chapters[chapter - 1] || 1;
  const valid = verseStart >= 1 && verseStart <= maxVerse && verseEnd >= verseStart && verseEnd <= maxVerse;
  return { valid, maxChapter, maxVerse };
}

function resolveBookInList(canonicalBook: string, bibleBooks?: string[]): string {
  if (!bibleBooks || bibleBooks.length === 0) return canonicalBook;
  const lower = canonicalBook.toLowerCase();
  const exact = bibleBooks.find((b) => b.toLowerCase() === lower);
  if (exact) return exact;
  if (lower === 'psalms') {
    const psalm = bibleBooks.find((b) => b.toLowerCase() === 'psalm');
    if (psalm) return psalm;
  }
  return canonicalBook;
}

/**
 * Score candidate canonical Bible books for a raw book token, combining alias
 * matching, prefix matching, Damerau-Levenshtein typo tolerance, and consonant skeleton.
 */
export function matchBibleBookCandidates(
  rawBook: string
): Array<{ book: string; baseScore: number; matchReason: 'exact' | 'alias' | 'prefix' | 'fuzzy' }> {
  const cleaned = rawBook
    .trim()
    .toLowerCase()
    .replace(/[.']/g, '')
    .replace(/^(?:the\s+)?book\s+of\s+/i, '')
    .replace(/^(?:the\s+)?gospel\s+(?:according\s+to|of)\s+/i, '')
    .replace(/^(?:st|saint)\s+/i, '')
    .replace(/^(?:first|1st|i)\s+/i, '1 ')
    .replace(/^(?:second|2nd|ii)\s+/i, '2 ')
    .replace(/^(?:third|3rd|iii)\s+/i, '3 ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];
  const compact = cleaned.replace(/[^a-z0-9]/g, '');
  if (!compact) return [];

  const candidateMap = new Map<
    string,
    { book: string; baseScore: number; matchReason: 'exact' | 'alias' | 'prefix' | 'fuzzy' }
  >();

  const upsert = (
    book: string,
    baseScore: number,
    matchReason: 'exact' | 'alias' | 'prefix' | 'fuzzy'
  ) => {
    const prev = candidateMap.get(book);
    if (!prev || baseScore > prev.baseScore) {
      candidateMap.set(book, { book, baseScore, matchReason });
    }
  };

  // 1. Exact canonical match
  for (const canonical of CANONICAL_BIBLE_BOOKS) {
    const canCompact = canonical.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (canCompact === compact) {
      upsert(canonical, 1.0, 'exact');
    }
  }

  // 2. Direct alias table lookup (supports multi-candidate ambiguous keys like "jon", "phil", "jud")
  const aliasHits = BOOK_ALIAS_CANDIDATES[compact];
  if (aliasHits) {
    aliasHits.forEach((book, idx) => {
      const score = idx === 0 ? 0.96 : Math.max(0.84, 0.94 - idx * 0.03);
      upsert(book, score, idx === 0 && aliasHits.length === 1 ? 'alias' : 'alias');
    });
  }

  // 3. Prefix / fuzzy / consonant-skeleton / phonetic-folding search across canonical 66 books
  const inputParts = extractBookNumberPrefix(compact);
  const inputSkel = consonantSkeleton(inputParts.rest);
  const inputPhon = phoneticBookFold(inputParts.rest);

  for (const canonical of CANONICAL_BIBLE_BOOKS) {
    const canCompact = canonical.toLowerCase().replace(/[^a-z0-9]/g, '');
    const canParts = extractBookNumberPrefix(canCompact);

    // Strictly respect leading book numbers (1/2/3): "1 Cor" must never fuzzy-match "2 Cor" or unnumbered books
    if (inputParts.num !== canParts.num) continue;

    const a = inputParts.rest;
    const b = canParts.rest;
    if (!a || a.length < 2) continue;

    // Prefix match (e.g., "psal" -> "psalms", "revel" -> "revelation", "corin" -> "corinthians")
    if (b.startsWith(a)) {
      const ratio = a.length / b.length;
      upsert(canonical, 0.8 + ratio * 0.14, 'prefix');
      continue;
    }

    // Handle trailing plural/singular mismatch (e.g. "psalm" vs "psalms", "revelations" vs "revelation")
    if (a.startsWith(b) && a.length - b.length <= 2) {
      upsert(canonical, 0.92, 'alias');
      continue;
    }

    // Phonetic folding match (catches heavy ASR/STT misspellings like "effecient" -> "Ephesians", "fillipians" -> "Philippians")
    const canPhon = phoneticBookFold(b);
    if (inputPhon.length >= 3 && canPhon.length >= 3) {
      if (inputPhon === canPhon) {
        upsert(canonical, 0.87, 'fuzzy');
      } else if (inputPhon.length >= 4 && canPhon.length >= 4) {
        const phonDist = damerauLevenshtein(inputPhon, canPhon);
        if (phonDist === 1 && inputPhon[0] === canPhon[0]) {
          upsert(canonical, 0.78, 'fuzzy');
        }
      }
    }

    // Consonant skeleton match (e.g., "pslm" -> "pslms", "jhn" -> "jhn", "mthw" -> "mtw")
    const canSkel = consonantSkeleton(b);
    if (a.length >= 3 && inputSkel.length >= 2 && canSkel.startsWith(inputSkel)) {
      upsert(canonical, 0.78, 'fuzzy');
    }

    // Typo tolerance via Damerau-Levenshtein
    const dist = damerauLevenshtein(a, b);
    const maxAllowed = a.length >= 7 || b.length >= 7 ? 2 : a.length >= 4 ? 2 : 1;
    if (dist <= maxAllowed && a[0] === b[0]) {
      const sim = 1 - dist / Math.max(a.length, b.length);
      if (sim >= 0.55) {
        upsert(canonical, 0.65 + sim * 0.25, 'fuzzy');
      }
    } else if (dist === 1 && a.length >= 4) {
      const sim = 1 - dist / Math.max(a.length, b.length);
      upsert(canonical, 0.62 + sim * 0.22, 'fuzzy');
    }

    // Prefix typo tolerance (e.g. "psla" vs "psal", "matw" vs "matt")
    if (a.length >= 3 && b.length >= a.length) {
      const prefixSlice = b.slice(0, a.length);
      const pDist = damerauLevenshtein(a, prefixSlice);
      if (pDist === 1 && a[0] === b[0]) {
        upsert(canonical, 0.72, 'fuzzy');
      }
    }
  }

  return Array.from(candidateMap.values()).sort((x, y) => y.baseScore - x.baseScore);
}

/**
 * Convenience canonical book normalizer (returns best canonical book name or null).
 */
export function normalizeBibleBookName(raw: string, bibleBooks?: string[]): string | null {
  const candidates = matchBibleBookCandidates(raw);
  if (candidates.length === 0) return null;
  if (candidates[0].baseScore < 0.68) return null;
  return resolveBookInList(candidates[0].book, bibleBooks);
}

function replaceSpokenNumberWords(text: string): string {
  let out = text;
  // Compound numbers like "twenty three", "one hundred nineteen", "one hundred and nineteen"
  out = out.replace(
    /\bone\s+hundred(?:\s+and)?\s+(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|two|three|four|five|six|seven|eight|nine)\b/gi,
    (_m, tens, ones) =>
      String(100 + (SPOKEN_NUMBER_WORDS[tens.toLowerCase()] || 0) + (SPOKEN_NUMBER_WORDS[ones.toLowerCase()] || 0))
  );
  out = out.replace(
    /\bone\s+hundred(?:\s+and)?\s+(ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|one|two|three|four|five|six|seven|eight|nine)\b/gi,
    (_m, rest) => String(100 + (SPOKEN_NUMBER_WORDS[rest.toLowerCase()] || 0))
  );
  out = out.replace(
    /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|two|three|four|five|six|seven|eight|nine)\b/gi,
    (_m, tens, ones) =>
      String((SPOKEN_NUMBER_WORDS[tens.toLowerCase()] || 0) + (SPOKEN_NUMBER_WORDS[ones.toLowerCase()] || 0))
  );
  for (const [word, num] of Object.entries(SPOKEN_NUMBER_WORDS)) {
    out = out.replace(new RegExp(`\\b${word}\\b`, 'gi'), String(num));
  }
  return out;
}

/**
 * Parses flexible, human-typed or spoken Bible references with intelligent book normalization,
 * chapter/verse validation, and disambiguation candidates.
 *
 * Examples handled seamlessly:
 *  - "John 3:16", "john 3 16", "John 3, 16", "John chapter 3 verse 16", "John ch. 3 v. 16"
 *  - "Jn 3:16", "Jhn 3:16", "Jon 3:16" (-> John 3:16 via canon validation!)
 *  - "Psalm 23:3", "Psalms 23:3", "Psalms 23 3", "Ps 23:3", "Psa 23:3", "Psal 23 verse 3"
 *  - "1 Cor 13:4-7", "1Cor 13 4 to 7", "First Corinthians chapter 13 verses 4-7"
 *  - "Jude 24" (-> Jude 1:24), "Psalm 23" (-> Psalms 23:1, chapterOnly: true)
 *  - Typos like "Jhon 3 16", "Psamls 23 3", "Mathew 6 33", "Corintians"
 */
export function parseFlexibleBibleReference(
  rawInput: string,
  bibleBooks?: string[],
  knownTranslations?: string[]
): FlexibleBibleParseResult | null {
  if (!rawInput || typeof rawInput !== 'string') return null;

  let text = rawInput
    .trim()
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\s+/g, ' ');
  if (!text) return null;

  // Optional trailing translation hint: e.g. "John 3:16 KJV" or "John 3:16 (WEB)"
  let translationHint: string | undefined;
  const knownTransSet = new Map<string, string>();
  if (knownTranslations?.length) {
    for (const t of knownTranslations) knownTransSet.set(t.toLowerCase(), t);
  }
  const trailingTransMatch = text.match(/^(.*?)(?:\s*\(([A-Za-z0-9]{2,12})\)|\s+([A-Z]{2,8}))$/);
  if (trailingTransMatch) {
    const candidateTrans = (trailingTransMatch[2] || trailingTransMatch[3] || '').trim();
    const matchedKnown = knownTransSet.get(candidateTrans.toLowerCase());
    if (matchedKnown) {
      translationHint = matchedKnown;
      text = trailingTransMatch[1].trim();
    } else if (
      trailingTransMatch[2] &&
      /^(?:kjv|nkjv|niv|esv|nlt|web|bsb|asv|amp|nasb|csb|msg|rsv|nrsv|ylt|bbe|dby)$/i.test(candidateTrans)
    ) {
      translationHint = candidateTrans.toUpperCase();
      text = trailingTransMatch[1].trim();
    }
  }

  // Normalize garbled STT chapter/verse/ordinal tokens BEFORE converting spoken number words
  text = normalizeSttBiblicalTerms(text);

  // Normalize leading ordinal/Roman book numbers BEFORE converting spoken number words
  text = text
    .replace(/^(?:the\s+)?book\s+of\s+/i, '')
    .replace(/^(?:the\s+)?gospel\s+(?:according\s+to|of)\s+/i, '')
    .replace(/^(?:st\.?|saint)\s+/i, '')
    .replace(/^(?:1st|first|fast|fist|i)\s+(?=[a-z])/i, '1 ')
    .replace(/^(?:2nd|second|ii)\s+(?=[a-z])/i, '2 ')
    .replace(/^(?:3rd|third|iii)\s+(?=[a-z])/i, '3 ');

  // Convert spoken number words ("chapter three verse sixteen" -> "chapter 3 verse 16")
  text = replaceSpokenNumberWords(text);

  // Normalize natural language chapter/verse/range keywords
  const normalized = text
    .replace(/\b(?:chapters?|chap\.?|ch\.?)\s*(?:(?:number|no\.?)\s*)?(?=\d)/gi, ' ')
    .replace(/\b(?:verses?|vers\.?|vs\.?|v\.?)\s*(?:(?:number|no\.?)\s*)?(?=\d)/gi, ':')
    .replace(/\s*\b(?:to|thru|through|until)\b\s*(?=\d)/gi, '-')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2') // Allow "Jn3:16" or "Ps23:3"
    .replace(/\s+/g, ' ')
    .trim();

  // Match: <book> <num1> [ (: | , | . | ; | space) <num2> [ - <num3> ] ]
  const refMatch = normalized.match(
    /^([1-3]?\s*[a-zA-Z][a-zA-Z.\s'-]{0,36}?)\s+(\d{1,3})(?:\s*(?:[:.,;]+|\s+)\s*(\d{1,3})(?:\s*-\s*(\d{1,3}))?)?\s*$/
  );
  if (!refMatch) return null;

  const rawBook = refMatch[1].trim().replace(/[,.;:]+$/, '');
  const n1 = Number(refMatch[2]);
  const n2 = refMatch[3] ? Number(refMatch[3]) : null;
  const n3 = refMatch[4] ? Number(refMatch[4]) : null;

  if (!Number.isFinite(n1) || n1 < 1 || n1 > 176) return null;

  const rawCandidates = matchBibleBookCandidates(rawBook);
  if (rawCandidates.length === 0) return null;

  // Score candidates combining string match quality + canonical chapter/verse validity
  const scored: ParsedBibleCandidate[] = rawCandidates
    .filter((c) => c.baseScore >= 0.64)
    .map((c) => {
      const isSingleChap = SINGLE_CHAPTER_BOOKS.has(c.book);
      let chapter = n1;
      let verseStart = n2 ?? 1;
      let verseEnd = n3 ?? verseStart;

      // Single-chapter books like "Jude 24" or "Philemon 6" interpret n1 as verse when n2 is omitted
      if (isSingleChap && n2 === null && n1 > 1) {
        chapter = 1;
        verseStart = n1;
        verseEnd = n1;
      }

      if (verseEnd < verseStart) verseEnd = verseStart;

      const validity = isValidCanonicalReference(c.book, chapter, verseStart, verseEnd);
      // Canonically valid references receive a decisive boost over out-of-range references
      // e.g., "Jon 3:16" -> John 3:16 (valid) beats Jonah 3:16 (Jonah 3 only has 10 verses)
      const adjustedScore = validity.valid ? c.baseScore + 0.18 : c.baseScore - 0.25;

      return {
        book: resolveBookInList(c.book, bibleBooks),
        chapter,
        verseStart,
        verseEnd,
        score: Math.min(1, Math.max(0, adjustedScore)),
        isValidInCanon: validity.valid,
        matchReason: c.matchReason,
      };
    })
    .sort((a, b) => {
      if (a.isValidInCanon !== b.isValidInCanon) return a.isValidInCanon ? -1 : 1;
      return b.score - a.score;
    });

  if (scored.length === 0) return null;

  const top = scored[0];
  const chapterOnly =
    n2 === null && !SINGLE_CHAPTER_BOOKS.has(top.book);

  // Build disambiguation alternatives only when another valid book is plausibly close
  // (e.g., "Jon 3:5" matches both Jonah 3:5 and John 3:5, or "Phil 1:6" matches Philippians & Philemon)
  const alternatives: ParsedBibleCandidate[] = [];
  if (top.matchReason !== 'exact') {
    for (let i = 1; i < scored.length && alternatives.length < 3; i++) {
      const alt = scored[i];
      if (!alt.isValidInCanon) continue;
      if (top.score - alt.score <= 0.16) {
        alternatives.push(alt);
      }
    }
  }

  let validationWarning: string | undefined;
  if (!top.isValidInCanon) {
    const canonicalKey =
      CANONICAL_BIBLE_BOOKS.find((b) => b.toLowerCase() === top.book.toLowerCase()) || top.book;
    const vInfo = isValidCanonicalReference(canonicalKey, top.chapter, top.verseStart, top.verseEnd);
    if (top.chapter > vInfo.maxChapter) {
      validationWarning = `${top.book} has ${vInfo.maxChapter} chapter${vInfo.maxChapter === 1 ? '' : 's'}.`;
    } else {
      validationWarning = `${top.book} ${top.chapter} has ${vInfo.maxVerse} verse${vInfo.maxVerse === 1 ? '' : 's'}.`;
    }
  }

  const normalizedLabel =
    top.verseEnd > top.verseStart
      ? `${top.book} ${top.chapter}:${top.verseStart}–${top.verseEnd}`
      : `${top.book} ${top.chapter}:${top.verseStart}`;

  return {
    book: top.book,
    chapter: top.chapter,
    verseStart: top.verseStart,
    verseEnd: top.verseEnd,
    chapterOnly,
    translationHint,
    normalizedLabel,
    confidence: Math.round(top.score * 100) / 100,
    matchReason: top.matchReason,
    isValidInCanon: top.isValidInCanon,
    validationWarning,
    alternatives,
  };
}

const SCRIPTURE_CONTEXT_HINT_RE =
  /\b(?:bible|scripture|book\s+of|open(?:\s+your\s+bibles?)?|turn(?:\s+with\s+me)?|read(?:ing)?|passage|verse|chapter|gospel|epistle|letter\s+to|testament|word\s+of\s+god|look\s+at)\b/i;

const EMBEDDED_NON_BOOK_WORDS = new Set<string>([
  'the', 'and', 'for', 'from', 'with', 'into', 'over', 'after', 'under', 'about', 'that', 'this',
  'have', 'has', 'had', 'was', 'were', 'are', 'been', 'will', 'would', 'could', 'should', 'your',
  'our', 'their', 'here', 'there', 'where', 'when', 'what', 'which', 'page', 'pages', 'slide',
  'slides', 'hymn', 'hymns', 'song', 'songs', 'stanza', 'point', 'points', 'step', 'steps',
  'part', 'parts', 'minutes', 'hours', 'seconds', 'days', 'years', 'weeks', 'months', 'percent',
  'chapter', 'chapters', 'verse', 'verses', 'number', 'numbers', 'line', 'lines', 'item', 'items',
]);

/**
 * Extracts a Bible reference embedded anywhere inside a full spoken sentence — including heavily
 * garbled ASR/STT transcriptions such as:
 *   "please open your bibles to effecient choetr 3 veses 4" -> Ephesians 3:4
 *   "let us read romance chapter 8 verse 28" -> Romans 8:28
 *   "in fast corintians 13 verse 4 to 7" -> 1 Corinthians 13:4-7
 * Scans right-to-left so the speaker's latest reference wins, while guarding against everyday
 * English homophones when no chapter/verse/scripture cue is present.
 */
export function extractEmbeddedBibleReference(
  sentence: string,
  bibleBooks?: string[],
  knownTranslations?: string[]
): FlexibleBibleParseResult | null {
  if (!sentence || typeof sentence !== 'string') return null;

  let working = sentence
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  if (!working) return null;

  working = normalizeSttBiblicalTerms(working);
  working = replaceSpokenNumberWords(working);

  const hasScriptureCue = SCRIPTURE_CONTEXT_HINT_RE.test(working);

  const tryCandidate = (
    rawBookToken: string,
    numPart: string,
    hasExplicitMarker: boolean
  ): FlexibleBibleParseResult | null => {
    const trimmedBook = rawBookToken.trim().replace(/^[,.;:!?'"()-]+|[,.;:!?'"()-]+$/g, '');
    if (!trimmedBook) return null;
    const lowerBook = trimmedBook.toLowerCase();
    if (EMBEDDED_NON_BOOK_WORDS.has(lowerBook)) return null;
    if (!hasExplicitMarker && !hasScriptureCue && AMBIGUOUS_ENGLISH_HOMOPHONES.has(lowerBook)) {
      return null;
    }
    // Single 2-letter tokens in prose are too noisy unless explicit chapter/verse marker is present
    if (!hasExplicitMarker && lowerBook.replace(/[^a-z]/g, '').length < 3) {
      return null;
    }

    const parsed = parseFlexibleBibleReference(
      `${trimmedBook} ${numPart}`,
      bibleBooks,
      knownTranslations
    );
    if (!parsed || !parsed.isValidInCanon) return null;
    // Require strong confidence in embedded prose to avoid false positives
    const minConf = hasExplicitMarker ? 0.72 : hasScriptureCue ? 0.8 : 0.86;
    if (parsed.confidence < minConf) return null;
    return parsed;
  };

  // Pass 1 (highest priority): explicit "chapter/verse" or "N:M" marker inside the sentence
  const explicitRx =
    /\b((?:(?:1st|2nd|3rd|first|second|third|fast|fist|[1-3])\s+)?[a-zA-Z]{2,22}(?:\s+of\s+[a-zA-Z]{2,14})?)\s*,?\s*(?:chapter\s+(\d{1,3})\s*,?\s*(?:from\s+)?(?:verse\s+(\d{1,3}))?|(\d{1,3})\s*(?::\s*|\s*,?\s*(?:from\s+)?verse\s+)(\d{1,3}))(?:\s*(?:-|to|through|thru)\s*(\d{1,3}))?\b/gi;
  const explicitMatches = Array.from(working.matchAll(explicitRx));
  for (let i = explicitMatches.length - 1; i >= 0; i--) {
    const m = explicitMatches[i];
    const bookTok = m[1];
    const ch = m[2] || m[4];
    const vs = m[3] || m[5];
    const vsEnd = m[6];
    if (!bookTok || !ch) continue;
    const numPart = vs ? (vsEnd ? `${ch}:${vs}-${vsEnd}` : `${ch}:${vs}`) : `${ch}`;
    const hit = tryCandidate(bookTok, numPart, true);
    if (hit) return hit;
  }

  // Pass 2: book token + two space-separated numbers (e.g., "open to effecient 3 4")
  const spacedRx =
    /\b((?:(?:1st|2nd|3rd|first|second|third|fast|fist|[1-3])\s+)?[a-zA-Z]{3,22})\s+(\d{1,3})\s+(\d{1,3})(?:\s*(?:-|to|through|thru)\s*(\d{1,3}))?\b/gi;
  const spacedMatches = Array.from(working.matchAll(spacedRx));
  for (let i = spacedMatches.length - 1; i >= 0; i--) {
    const m = spacedMatches[i];
    const bookTok = m[1];
    const ch = m[2];
    const vs = m[3];
    const vsEnd = m[4];
    if (!bookTok || !ch || !vs) continue;
    const numPart = vsEnd ? `${ch}:${vs}-${vsEnd}` : `${ch}:${vs}`;
    const hit = tryCandidate(bookTok, numPart, false);
    if (hit) return hit;
  }

  return null;
}

/**
 * Extracts a structured scripture reference + translation from a live/preview ProjectionSlide
 * so the Bible Picker and Verse Stepper always stay synchronized with Live Output.
 */
export function extractLiveScriptureRef(
  slide: ProjectionSlide | null | undefined,
  fallbackTranslation = 'KJV',
  bibleBooks?: string[],
  knownTranslations?: string[]
): {
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  translation: string;
} | null {
  if (!slide || slide.type !== 'scripture') return null;

  // Prefer slide.title (e.g. "John 3:16" or "Psalms 23:1–3"), fall back to subtitle prefix
  const parsed =
    parseFlexibleBibleReference(slide.title || '', bibleBooks, knownTranslations) ||
    parseFlexibleBibleReference((slide.subtitle || '').split('·')[0] || '', bibleBooks, knownTranslations);

  if (!parsed) return null;

  // Extract active translation from subtitle ("John 3:16 · WEB", "John 3:16 · KJV / WEB")
  // or verifiedSource ("Verified Bible Store (WEB)", "Manual Bible Selection (NIV)")
  let translation = fallbackTranslation || 'KJV';
  const subtitle = slide.subtitle || '';
  const subParts = subtitle.split('·');
  if (subParts.length >= 2) {
    const rightSide = subParts[1].trim();
    // Primary translation is before any "/" dual-translation separator or "(" fallback note
    const primaryToken = rightSide.split(/[/(]/)[0].trim();
    if (primaryToken) {
      translation = primaryToken;
    }
  } else if (slide.verifiedSource) {
    const srcMatch = slide.verifiedSource.match(/\(([A-Za-z0-9_-]{2,20})\)/);
    if (srcMatch?.[1]) {
      translation = srcMatch[1];
    }
  } else if (parsed.translationHint) {
    translation = parsed.translationHint;
  }

  // Match exact casing in knownTranslations if available
  if (knownTranslations?.length) {
    const exactTrans = knownTranslations.find(
      (t) => t.toLowerCase() === translation.toLowerCase()
    );
    if (exactTrans) translation = exactTrans;
  }

  return {
    book: parsed.book,
    chapter: parsed.chapter,
    verseStart: parsed.verseStart,
    verseEnd: parsed.verseEnd,
    translation,
  };
}
