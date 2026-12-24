import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import type { BibleVerseRecord } from '../../shared/types.ts';
import {
  CANONICAL_BIBLE_BOOKS,
  extractEmbeddedBibleReference,
  normalizeBibleBookName,
  normalizeSttBiblicalTerms,
  parseFlexibleBibleReference,
} from '../../shared/bibleReferenceParser.ts';
import { parseSpokenTranslationInContext } from '../voiceCueEngine.ts';
import { DATA_DIR } from './persistence.ts';

/**
 * Verified Bible Store:
 * All projected scripture MUST be retrieved verbatim from verified Bible records
 * or verified public-domain Bible repositories (bible-api.com KJV/WEB).
 * The AI never fabricates or reconstructs Bible text from memory.
 */

const CANONICAL_BOOKS = [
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

const BOOK_ALIASES: Record<string, string> = {
  gen: 'Genesis', genesis: 'Genesis',
  ex: 'Exodus', exod: 'Exodus', exodus: 'Exodus',
  lev: 'Leviticus', leviticus: 'Leviticus',
  num: 'Numbers', numbers: 'Numbers',
  deut: 'Deuteronomy', deuteronomy: 'Deuteronomy',
  josh: 'Joshua', joshua: 'Joshua',
  judg: 'Judges', judges: 'Judges',
  ruth: 'Ruth',
  '1 sam': '1 Samuel', '1 samuel': '1 Samuel', 'first samuel': '1 Samuel',
  '2 sam': '2 Samuel', '2 samuel': '2 Samuel', 'second samuel': '2 Samuel',
  '1 kgs': '1 Kings', '1 kings': '1 Kings', 'first kings': '1 Kings',
  '2 kgs': '2 Kings', '2 kings': '2 Kings', 'second kings': '2 Kings',
  '1 chr': '1 Chronicles', '1 chron': '1 Chronicles', '1 chronicles': '1 Chronicles', 'first chronicles': '1 Chronicles',
  '2 chr': '2 Chronicles', '2 chron': '2 Chronicles', '2 chronicles': '2 Chronicles', 'second chronicles': '2 Chronicles',
  ezra: 'Ezra',
  neh: 'Nehemiah', nehemiah: 'Nehemiah',
  esth: 'Esther', esther: 'Esther',
  job: 'Job',
  ps: 'Psalms', psa: 'Psalms', psalm: 'Psalms', psalms: 'Psalms',
  prov: 'Proverbs', proverbs: 'Proverbs',
  eccl: 'Ecclesiastes', ecclesiastes: 'Ecclesiastes',
  song: 'Song of Solomon', 'song of solomon': 'Song of Solomon', 'song of songs': 'Song of Solomon',
  isa: 'Isaiah', isaiah: 'Isaiah',
  jer: 'Jeremiah', jeremiah: 'Jeremiah',
  lam: 'Lamentations', lamentations: 'Lamentations',
  ezek: 'Ezekiel', ezekiel: 'Ezekiel',
  dan: 'Daniel', daniel: 'Daniel',
  hos: 'Hosea', hosea: 'Hosea',
  joel: 'Joel',
  amos: 'Amos',
  obad: 'Obadiah', obadiah: 'Obadiah',
  jonah: 'Jonah',
  mic: 'Micah', micah: 'Micah',
  nah: 'Nahum', nahum: 'Nahum',
  hab: 'Habakkuk', habakkuk: 'Habakkuk',
  zeph: 'Zephaniah', zephaniah: 'Zephaniah',
  hag: 'Haggai', haggai: 'Haggai',
  zech: 'Zechariah', zechariah: 'Zechariah',
  mal: 'Malachi', malachi: 'Malachi',
  matt: 'Matthew', matthew: 'Matthew', 'st matthew': 'Matthew',
  mk: 'Mark', mark: 'Mark', 'st mark': 'Mark',
  lk: 'Luke', luke: 'Luke', 'st luke': 'Luke',
  jn: 'John', john: 'John', 'st john': 'John', 'saint john': 'John',
  acts: 'Acts', 'acts of the apostles': 'Acts',
  rom: 'Romans', romans: 'Romans',
  '1 cor': '1 Corinthians', '1 corinthians': '1 Corinthians', 'first corinthians': '1 Corinthians', 'i corinthians': '1 Corinthians',
  '2 cor': '2 Corinthians', '2 corinthians': '2 Corinthians', 'second corinthians': '2 Corinthians', 'ii corinthians': '2 Corinthians',
  gal: 'Galatians', galatians: 'Galatians',
  eph: 'Ephesians', ephesians: 'Ephesians',
  phil: 'Philippians', philippians: 'Philippians',
  col: 'Colossians', colossians: 'Colossians',
  '1 thess': '1 Thessalonians', '1 thessalonians': '1 Thessalonians', 'first thessalonians': '1 Thessalonians',
  '2 thess': '2 Thessalonians', '2 thessalonians': '2 Thessalonians', 'second thessalonians': '2 Thessalonians',
  '1 tim': '1 Timothy', '1 timothy': '1 Timothy', 'first timothy': '1 Timothy',
  '2 tim': '2 Timothy', '2 timothy': '2 Timothy', 'second timothy': '2 Timothy',
  titus: 'Titus',
  philem: 'Philemon', philemon: 'Philemon',
  heb: 'Hebrews', hebrews: 'Hebrews',
  jas: 'James', james: 'James',
  '1 pet': '1 Peter', '1 peter': '1 Peter', 'first peter': '1 Peter',
  '2 pet': '2 Peter', '2 peter': '2 Peter', 'second peter': '2 Peter',
  '1 jn': '1 John', '1 john': '1 John', 'first john': '1 John',
  '2 jn': '2 John', '2 john': '2 John', 'second john': '2 John',
  '3 jn': '3 John', '3 john': '3 John', 'third john': '3 John',
  jude: 'Jude',
  rev: 'Revelation', revelation: 'Revelation', revelations: 'Revelation',
};

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const INITIAL_VERSES: BibleVerseRecord[] = [
  { translation: 'KJV', book: 'Genesis', chapter: 1, verse: 1, text: 'In the beginning God created the heaven and the earth.' },
  { translation: 'KJV', book: 'Genesis', chapter: 1, verse: 26, text: 'And God said, Let us make man in our image, after our likeness: and let them have dominion over the fish of the sea, and over the fowl of the air, and over the cattle, and over all the earth, and over every creeping thing that creepeth upon the earth.' },
  { translation: 'KJV', book: 'Genesis', chapter: 1, verse: 27, text: 'So God created man in his own image, in the image of God created he him; male and female created he them.' },
  { translation: 'KJV', book: 'Genesis', chapter: 12, verse: 1, text: "Now the LORD had said unto Abram, Get thee out of thy country, and from thy kindred, and from thy father's house, unto a land that I will shew thee:" },
  { translation: 'KJV', book: 'Genesis', chapter: 12, verse: 2, text: 'And I will make of thee a great nation, and I will bless thee, and make thy name great; and thou shalt be a blessing:' },
  { translation: 'WEB', book: 'Genesis', chapter: 1, verse: 1, text: 'In the beginning, God created the heavens and the earth.' },
  { translation: 'Yoruba', book: 'Genesis', chapter: 1, verse: 1, text: 'Ni atetekọṣe Ọlọrun da ọrun ati aiye.' },
  { translation: 'Hausa', book: 'Genesis', chapter: 1, verse: 1, text: 'A farko Allah ya halicci sammai da duniya.' },
  { translation: 'Igbo', book: 'Genesis', chapter: 1, verse: 1, text: 'Na mbụ Chineke kere eluigwe na ụwa.' },

  { translation: 'KJV', book: 'Exodus', chapter: 14, verse: 13, text: 'And Moses said unto the people, Fear ye not, stand still, and see the salvation of the LORD, which he will shew to you to day: for the Egyptians whom ye have seen to day, ye shall see them again no more for ever.' },
  { translation: 'KJV', book: 'Exodus', chapter: 14, verse: 14, text: 'The LORD shall fight for you, and ye shall hold your peace.' },
  { translation: 'WEB', book: 'Exodus', chapter: 14, verse: 14, text: 'Yahweh will fight for you, and you shall be still.' },
  { translation: 'KJV', book: '2 Chronicles', chapter: 7, verse: 14, text: 'If my people, which are called by my name, shall humble themselves, and pray, and seek my face, and turn from their wicked ways; then will I hear from heaven, and will forgive their sin, and will heal their land.' },

  { translation: 'KJV', book: 'Psalms', chapter: 23, verse: 1, text: 'The LORD is my shepherd; I shall not want.' },
  { translation: 'KJV', book: 'Psalms', chapter: 23, verse: 2, text: 'He maketh me to lie down in green pastures: he leadeth me beside the still waters.' },
  { translation: 'KJV', book: 'Psalms', chapter: 23, verse: 3, text: "He restoreth my soul: he leadeth me in the paths of righteousness for his name's sake." },
  { translation: 'KJV', book: 'Psalms', chapter: 23, verse: 4, text: 'Yea, though I walk through the valley of the shadow of death, I will fear no evil: for thou art with me; thy rod and thy staff they comfort me.' },
  { translation: 'KJV', book: 'Psalms', chapter: 23, verse: 5, text: 'Thou preparest a table before me in the presence of mine enemies: thou anointest my head with oil; my cup runneth over.' },
  { translation: 'KJV', book: 'Psalms', chapter: 23, verse: 6, text: 'Surely goodness and mercy shall follow me all the days of my life: and I will dwell in the house of the LORD for ever.' },
  { translation: 'WEB', book: 'Psalms', chapter: 23, verse: 1, text: 'Yahweh is my shepherd: I shall lack nothing.' },
  { translation: 'Yoruba', book: 'Psalms', chapter: 23, verse: 1, text: 'Oluwa ni oluṣọ-agutan mi; emi ki yio ṣe alaini.' },
  { translation: 'Hausa', book: 'Psalms', chapter: 23, verse: 1, text: 'Ubangiji ne makiyayina, ba zan rasa komai ba.' },
  { translation: 'Igbo', book: 'Psalms', chapter: 23, verse: 1, text: 'Jehova bụ onye ọzụzụ atụrụ m; ụkọ agaghị akọ m.' },

  { translation: 'KJV', book: 'Psalms', chapter: 27, verse: 1, text: 'The LORD is my light and my salvation; whom shall I fear? the LORD is the strength of my life; of whom shall I be afraid?' },
  { translation: 'KJV', book: 'Psalms', chapter: 91, verse: 1, text: 'He that dwelleth in the secret place of the most High shall abide under the shadow of the Almighty.' },
  { translation: 'KJV', book: 'Psalms', chapter: 91, verse: 2, text: 'I will say of the LORD, He is my refuge and my fortress: my God; in him will I trust.' },
  { translation: 'KJV', book: 'Psalms', chapter: 100, verse: 4, text: 'Enter into his gates with thanksgiving, and into his courts with praise: be thankful unto him, and bless his name.' },
  { translation: 'KJV', book: 'Psalms', chapter: 119, verse: 105, text: 'Thy word is a lamp unto my feet, and a light unto my path.' },
  { translation: 'KJV', book: 'Psalms', chapter: 121, verse: 1, text: 'I will lift up mine eyes unto the hills, from whence cometh my help.' },
  { translation: 'KJV', book: 'Psalms', chapter: 121, verse: 2, text: 'My help cometh from the LORD, which made heaven and earth.' },

  { translation: 'KJV', book: 'Proverbs', chapter: 3, verse: 5, text: 'Trust in the LORD with all thine heart; and lean not unto thine own understanding.' },
  { translation: 'KJV', book: 'Proverbs', chapter: 3, verse: 6, text: 'In all thy ways acknowledge him, and he shall direct thy paths.' },
  { translation: 'KJV', book: 'Isaiah', chapter: 40, verse: 31, text: 'But they that wait upon the LORD shall renew their strength; they shall mount up with wings as eagles; they shall run, and not be weary; and they shall walk, and not faint.' },
  { translation: 'KJV', book: 'Isaiah', chapter: 41, verse: 10, text: 'Fear thou not; for I am with thee: be not dismayed; for I am thy God: I will strengthen thee; yea, I will help thee; yea, I will uphold thee with the right hand of my righteousness.' },
  { translation: 'KJV', book: 'Isaiah', chapter: 53, verse: 5, text: 'But he was wounded for our transgressions, he was bruised for our iniquities: the chastisement of our peace was upon him; and with his stripes we are healed.' },
  { translation: 'KJV', book: 'Isaiah', chapter: 60, verse: 1, text: 'Arise, shine; for thy light is come, and the glory of the LORD is risen upon thee.' },
  { translation: 'KJV', book: 'Jeremiah', chapter: 29, verse: 11, text: 'For I know the thoughts that I think toward you, saith the LORD, thoughts of peace, and not of evil, to give you an expected end.' },

  { translation: 'KJV', book: 'Matthew', chapter: 5, verse: 14, text: 'Ye are the light of the world. A city that is set on an hill cannot be hid.' },
  { translation: 'KJV', book: 'Matthew', chapter: 6, verse: 33, text: 'But seek ye first the kingdom of God, and his righteousness; and all these things shall be added unto you.' },
  { translation: 'KJV', book: 'Matthew', chapter: 11, verse: 28, text: 'Come unto me, all ye that labour and are heavy laden, and I will give you rest.' },
  { translation: 'KJV', book: 'John', chapter: 1, verse: 1, text: 'In the beginning was the Word, and the Word was with God, and the Word was God.' },
  { translation: 'KJV', book: 'John', chapter: 3, verse: 16, text: 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.' },
  { translation: 'KJV', book: 'John', chapter: 3, verse: 17, text: 'For God sent not his Son into the world to condemn the world; but that the world through him might be saved.' },
  { translation: 'WEB', book: 'John', chapter: 3, verse: 16, text: 'For God so loved the world, that he gave his one and only Son, that whoever believes in him should not perish, but have eternal life.' },
  { translation: 'ASV', book: 'John', chapter: 3, verse: 16, text: 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth on him should not perish, but have eternal life.' },
  { translation: 'BBE', book: 'John', chapter: 3, verse: 16, text: 'For God had such love for the world that he gave his only Son, so that whoever has faith in him may not come to destruction but have eternal life.' },
  { translation: 'YLT', book: 'John', chapter: 3, verse: 16, text: 'for God did so love the world, that His Son -- the only begotten -- He gave, that every one who is believing in him may not perish, but may have life age-during.' },
  { translation: 'DBY', book: 'John', chapter: 3, verse: 16, text: 'For God so loved the world, that he gave his only-begotten Son, that whosoever believes on him may not perish, but have life eternal.' },
  { translation: 'Yoruba', book: 'John', chapter: 3, verse: 16, text: 'Nitori Ọlọrun fẹ araiye to bẹ̃ gẹ, ti o fi Ọmọ bibi rẹ̀ kanṣoṣo funni, ki ẹnikẹni ti o ba gba a gbọ́ má ba ṣegbe, ṣugbọn ki o le ni iye ti ko nipẹkun.' },
  { translation: 'Hausa', book: 'John', chapter: 3, verse: 16, text: 'Saboda Allah ya ƙaunaci duniya har ya ba da makaɗaicin Ɗansa, don duk wanda ya gaskata da shi kada ya hallaka, sai dai ya sami rai madawwami.' },
  { translation: 'Igbo', book: 'John', chapter: 3, verse: 16, text: "N'ihi na Chineke hụrụ ụwa n'anya otú a, na O nyere Ọkpara O mụrụ naanị Ya, ka onye ọ bụla nke kwere na Ya wee ghara ịla n'iyi, kama ka o nwee ndụ ebighị ebi." },
  { translation: 'Pidgin', book: 'John', chapter: 3, verse: 16, text: 'Because God love di world so tey, E give im only pikin, so dat anybody wey believe am no go perish, but go get life wey no dey end.' },
  { translation: 'French', book: 'John', chapter: 3, verse: 16, text: "Car Dieu a tant aimé le monde qu'il a donné son Fils unique, afin que quiconque croit en lui ne périsse point, mais qu'il ait la vie éternelle." },
  { translation: 'Swahili', book: 'John', chapter: 3, verse: 16, text: 'Kwa maana jinsi hii Mungu aliupenda ulimwengu, hata akamtoa Mwanawe pekee, ili kila mtu amwaminiye asipotee, bali awe na uzima wa milele.' },
  { translation: 'KJV', book: 'John', chapter: 14, verse: 6, text: 'Jesus saith unto him, I am the way, the truth, and the life: no man cometh unto the Father, but by me.' },

  { translation: 'KJV', book: 'Acts', chapter: 1, verse: 8, text: 'But ye shall receive power, after that the Holy Ghost is come upon you: and ye shall be witnesses unto me both in Jerusalem, and in all Judaea, and in Samaria, and unto the uttermost part of the earth.' },
  { translation: 'KJV', book: 'Acts', chapter: 16, verse: 25, text: 'And at midnight Paul and Silas prayed, and sang praises unto God: and the prisoners heard them.' },
  { translation: 'KJV', book: 'Romans', chapter: 8, verse: 28, text: 'And we know that all things work together for good to them that love God, to them who are the called according to his purpose.' },
  { translation: 'WEB', book: 'Romans', chapter: 8, verse: 28, text: 'We know that all things work together for good for those who love God, to those who are called according to his purpose.' },
  { translation: 'ASV', book: 'Romans', chapter: 8, verse: 28, text: 'And we know that to them that love God all things work together for good, even to them that are called according to his purpose.' },
  { translation: 'BBE', book: 'Romans', chapter: 8, verse: 28, text: 'And we are conscious that all things are working together for good to those who have love for God, and have been marked out by his purpose.' },
  { translation: 'YLT', book: 'Romans', chapter: 8, verse: 28, text: 'And we have known that to those loving God all things do work together for good, to those who are called according to purpose;' },
  { translation: 'DBY', book: 'Romans', chapter: 8, verse: 28, text: 'But we do know that all things work together for good to those who love God, to those who are called according to purpose.' },
  { translation: 'French', book: 'Romans', chapter: 8, verse: 28, text: 'Nous savons, du reste, que toutes choses concourent au bien de ceux qui aiment Dieu, de ceux qui sont appelés selon son dessein.' },
  { translation: 'KJV', book: 'Romans', chapter: 8, verse: 31, text: 'What shall we then say to these things? If God be for us, who can be against us?' },
  { translation: 'KJV', book: 'Romans', chapter: 10, verse: 17, text: 'So then faith cometh by hearing, and hearing by the word of God.' },
  { translation: 'KJV', book: 'Romans', chapter: 12, verse: 1, text: 'I beseech you therefore, brethren, by the mercies of God, that ye present your bodies a living sacrifice, holy, acceptable unto God, which is your reasonable service.' },
  { translation: 'KJV', book: '1 Corinthians', chapter: 13, verse: 4, text: 'Charity suffereth long, and is kind; charity envieth not; charity vaunteth not itself, is not puffed up,' },
  { translation: 'KJV', book: '1 Corinthians', chapter: 13, verse: 13, text: 'And now abideth faith, hope, charity, these three; but the greatest of these is charity.' },
  { translation: 'KJV', book: '2 Corinthians', chapter: 5, verse: 7, text: '(For we walk by faith, not by sight:)' },
  { translation: 'KJV', book: 'Galatians', chapter: 5, verse: 22, text: 'But the fruit of the Spirit is love, joy, peace, longsuffering, gentleness, goodness, faith,' },
  { translation: 'KJV', book: 'Ephesians', chapter: 3, verse: 20, text: 'Now unto him that is able to do exceeding abundantly above all that we ask or think, according to the power that worketh in us,' },
  { translation: 'KJV', book: 'Ephesians', chapter: 6, verse: 10, text: 'Finally, my brethren, be strong in the Lord, and in the power of his might.' },
  { translation: 'KJV', book: 'Philippians', chapter: 4, verse: 6, text: 'Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God.' },
  { translation: 'KJV', book: 'Philippians', chapter: 4, verse: 7, text: 'And the peace of God, which passeth all understanding, shall keep your hearts and minds through Christ Jesus.' },
  { translation: 'KJV', book: 'Philippians', chapter: 4, verse: 13, text: 'I can do all things through Christ which strengtheneth me.' },
  { translation: 'WEB', book: 'Philippians', chapter: 4, verse: 13, text: 'I can do all things through Christ, who strengthens me.' },
  { translation: 'ASV', book: 'Philippians', chapter: 4, verse: 13, text: 'I can do all things in him that strengtheneth me.' },
  { translation: 'BBE', book: 'Philippians', chapter: 4, verse: 13, text: 'I am able to do all things through him who gives me strength.' },
  { translation: 'KJV', book: 'Hebrews', chapter: 11, verse: 1, text: 'Now faith is the substance of things hoped for, the evidence of things not seen.' },
  { translation: 'WEB', book: 'Hebrews', chapter: 11, verse: 1, text: 'Now faith is assurance of things hoped for, proof of things not seen.' },
  { translation: 'ASV', book: 'Hebrews', chapter: 11, verse: 1, text: 'Now faith is assurance of things hoped for, a conviction of things not seen.' },
  { translation: 'KJV', book: 'Hebrews', chapter: 11, verse: 6, text: 'But without faith it is impossible to please him: for he that cometh to God must believe that he is, and that he is a rewarder of them that diligently seek him.' },
  { translation: 'KJV', book: 'Hebrews', chapter: 11, verse: 8, text: 'By faith Abraham, when he was called to go out into a place which he should after receive for an inheritance, obeyed; and he went out, not knowing whither he went.' },
  { translation: 'KJV', book: 'James', chapter: 2, verse: 17, text: 'Even so faith, if it hath not works, is dead, being alone.' },
  { translation: 'KJV', book: '1 Peter', chapter: 5, verse: 7, text: 'Casting all your care upon him; for he careth for you.' },
  { translation: 'KJV', book: '1 John', chapter: 4, verse: 8, text: 'He that loveth not knoweth not God; for God is love.' },
  { translation: 'KJV', book: 'Revelation', chapter: 21, verse: 4, text: 'And God shall wipe away all tears from their eyes; and there shall be no more death, neither sorrow, nor crying, neither shall there be any more pain: for the former things are passed away.' },
];

// Friendly display metadata used ONLY when the user uploads one of these offline Bible files
const KNOWN_UPLOAD_METADATA: Record<string, { code: string; name: string; language: string }> = {
  niv: { code: 'NIV', name: 'New International Version (Uploaded Offline)', language: 'English' },
  esv: { code: 'ESV', name: 'English Standard Version (Uploaded Offline)', language: 'English' },
  nkjv: { code: 'NKJV', name: 'New King James Version (Uploaded Offline)', language: 'English' },
  nlt: { code: 'NLT', name: 'New Living Translation (Uploaded Offline)', language: 'English' },
  amp: { code: 'AMP', name: 'Amplified Bible (Uploaded Offline)', language: 'English' },
  nasb: { code: 'NASB', name: 'New American Standard Bible (Uploaded Offline)', language: 'English' },
  rsv: { code: 'RSV', name: 'Revised Standard Version (Uploaded Offline)', language: 'English' },
  nrsv: { code: 'NRSV', name: 'New Revised Standard Version (Uploaded Offline)', language: 'English' },
  gnt: { code: 'GNT', name: 'Good News Translation (Uploaded Offline)', language: 'English' },
  gnb: { code: 'GNB', name: 'Good News Bible (Uploaded Offline)', language: 'English' },
  cev: { code: 'CEV', name: 'Contemporary English Version (Uploaded Offline)', language: 'English' },
  msg: { code: 'MSG', name: 'The Message (Uploaded Offline)', language: 'English' },
  csb: { code: 'CSB', name: 'Christian Standard Bible (Uploaded Offline)', language: 'English' },
  hcsb: { code: 'HCSB', name: 'Holman Christian Standard Bible (Uploaded Offline)', language: 'English' },
  net: { code: 'NET', name: 'New English Translation (Uploaded Offline)', language: 'English' },
  tpt: { code: 'TPT', name: 'The Passion Translation (Uploaded Offline)', language: 'English' },
  pidgin: { code: 'Pidgin', name: 'Nigerian Pidgin Bible (Uploaded Offline)', language: 'Nigerian Pidgin' },
};

export const BIBLE_TRANSLATION_CATALOG: Array<{
  code: string;
  name: string;
  language: string;
  publicDomainApiSlug?: string;
}> = [
  // Core pre-installed offline English translations
  { code: 'KJV', name: 'King James Version (Full 66-Book Offline)', language: 'English', publicDomainApiSlug: 'kjv' },
  { code: 'NIV', name: 'New International Version — UK (Full 66-Book Offline)', language: 'English' },
  { code: 'NKJV', name: 'New King James Version (Full 66-Book Offline)', language: 'English' },
  { code: 'NLT', name: 'New Living Translation (Full 66-Book Offline)', language: 'English' },
  { code: 'ESV', name: 'English Standard Version (Full 66-Book Offline)', language: 'English' },
  { code: 'AMP', name: 'Amplified Bible (Full 66-Book Offline)', language: 'English' },
  { code: 'MSG', name: 'The Message Bible 2002 (Full 66-Book Offline)', language: 'English' },
  { code: 'GNT', name: 'Good News Translation (Full 66-Book Offline)', language: 'English' },
  { code: 'NRSV', name: 'New Revised Standard Version 1989 (Full 66-Book Offline)', language: 'English' },
  { code: 'RSV', name: 'Revised Standard Version (Full 66-Book Offline)', language: 'English' },
  { code: 'BSB', name: 'Berean Standard Bible (Full 66-Book Offline)', language: 'English' },
  { code: 'WEB', name: 'World English Bible (Full 66-Book Offline)', language: 'English', publicDomainApiSlug: 'web' },
  { code: 'WEBBE', name: 'World English Bible — British (Full 66-Book Offline)', language: 'English', publicDomainApiSlug: 'webbe' },
  { code: 'WEBU', name: 'World English Bible Updated (Full 66-Book Offline)', language: 'English' },
  { code: 'MSB', name: 'Majority Standard Bible (Full 66-Book Offline)', language: 'English' },
  { code: 'FBV', name: 'Free Bible Version (Full 66-Book Offline · CC-BY-SA)', language: 'English' },
  { code: 'ASV', name: 'American Standard Version 1901 (Full 66-Book Offline)', language: 'English', publicDomainApiSlug: 'asv' },
  { code: 'BBE', name: 'Bible in Basic English (Full 66-Book Offline)', language: 'English', publicDomainApiSlug: 'bbe' },
  { code: 'MKJV', name: 'Modern King James Version (Full 66-Book Offline)', language: 'English' },
  { code: 'AKJV', name: 'American King James Version (Full 66-Book Offline)', language: 'English' },
  { code: 'UKJV', name: 'Updated King James Version (Full 66-Book Offline)', language: 'English' },
  { code: 'NHEB', name: 'New Heart English Bible (Full 66-Book Offline)', language: 'English' },
  { code: 'LSV', name: 'Literal Standard Version (Full 66-Book Offline · CC-BY-SA)', language: 'English' },
  { code: 'ULB', name: 'Unlocked Literal Bible (Full 66-Book Offline · CC-BY-SA)', language: 'English' },
  { code: 'T4T', name: 'Translation 4 Translators (Full 66-Book Offline · CC-BY-SA)', language: 'English' },
  { code: 'WMB', name: 'World Messianic Bible (Full 66-Book Offline)', language: 'English' },
  { code: 'RV', name: 'English Revised Version 1885 (Full 66-Book Offline)', language: 'English' },
  { code: 'YLT', name: "Young's Literal Translation (Full 66-Book Offline)", language: 'English', publicDomainApiSlug: 'ylt' },
  { code: 'DBY', name: 'Darby Translation (Full 66-Book Offline)', language: 'English', publicDomainApiSlug: 'darby' },
  { code: 'LITV', name: "Green's Literal Translation (Full 66-Book Offline)", language: 'English' },
  { code: 'ACV', name: 'A Conservative Version (Full 66-Book Offline)', language: 'English' },
  { code: 'Jubilee2000', name: 'Jubilee Bible 2000 (Full 66-Book Offline)', language: 'English' },
  { code: 'Webster', name: 'Webster 1833 Bible (Full 66-Book Offline)', language: 'English' },
  { code: 'Geneva1599', name: '1599 Geneva Bible (Full 66-Book Offline)', language: 'English' },
  { code: 'DRA', name: 'Douay-Rheims 1899 American (Full 66-Book Offline)', language: 'English' },
  { code: 'CPDV', name: 'Catholic Public Domain Version (Full Offline)', language: 'English' },
  { code: 'OEB', name: 'Open English Bible (Offline Pack)', language: 'English', publicDomainApiSlug: 'oeb-us' },

  // African & International pre-installed offline Bibles (Public Domain & CC-BY-SA 4.0)
  { code: 'Yoruba', name: 'Bibeli Mimọ (Full 66-Book Offline · CC-BY-SA)', language: 'Yoruba' },
  { code: 'Hausa', name: 'Littafi Mai Tsarki (Full 66-Book Offline · CC-BY-SA)', language: 'Hausa' },
  { code: 'Igbo', name: 'Baịbụl Nsọ (Full 66-Book Offline · CC-BY-SA)', language: 'Igbo' },
  { code: 'Swahili', name: 'Biblia Takatifu (Full 66-Book Offline · CC-BY-SA)', language: 'Swahili' },
  { code: 'FrenchLSG', name: 'Louis Segond 1910 (Full 66-Book Offline)', language: 'French' },
  { code: 'French', name: 'Bible Darby Française (Full 66-Book Offline)', language: 'French' },
  { code: 'Spanish', name: 'Reina Valera 1909 (Full 66-Book Offline)', language: 'Spanish' },
  { code: 'Portuguese', name: 'Almeida Livre (Full 66-Book Offline)', language: 'Portuguese' },
  { code: 'German', name: 'Schlachter 1951 (Full 66-Book Offline)', language: 'German' },
];

const BUILT_IN_OFFLINE_CODES = new Set(
  BIBLE_TRANSLATION_CATALOG.map((c) => c.code.toLowerCase())
);

type OfflineBibleMap = Record<string, Record<string, Record<string, string>>>;

const BUNDLED_OFFLINE_BIBLES_DIR = path.resolve(process.cwd(), 'data', 'offline-bibles');
const OFFLINE_BIBLES_DIR = path.resolve(DATA_DIR, 'offline-bibles');

const CORE_SUNDAY_PACK_CHAPTERS = [
  'Genesis 1',
  'Genesis 12',
  'Exodus 14',
  '2 Chronicles 7',
  'Psalms 1',
  'Psalms 23',
  'Psalms 27',
  'Psalms 91',
  'Psalms 100',
  'Psalms 121',
  'Proverbs 3',
  'Isaiah 40',
  'Isaiah 53',
  'Isaiah 60',
  'Jeremiah 29',
  'Matthew 5',
  'Matthew 6',
  'Matthew 11',
  'John 1',
  'John 3',
  'John 14',
  'Acts 1',
  'Acts 2',
  'Romans 8',
  'Romans 12',
  '1 Corinthians 13',
  '2 Corinthians 5',
  'Galatians 5',
  'Ephesians 3',
  'Philippians 4',
  'Hebrews 11',
  'James 1',
  '1 Peter 5',
  'Revelation 21',
];

const QUOTE_STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'your', 'you', 'unto', 'shall', 'shalt',
  'will', 'would', 'should', 'could', 'are', 'was', 'were', 'been', 'being', 'have', 'has', 'had',
  'not', 'but', 'they', 'them', 'their', 'theirs', 'his', 'her', 'hers', 'him', 'she', 'who',
  'whom', 'whose', 'which', 'what', 'when', 'where', 'why', 'how', 'all', 'every', 'anything',
  'something', 'because', 'even', 'though', 'although', 'about', 'into', 'upon', 'over', 'under',
  'through', 'out', 'off', 'let', 'say', 'says', 'said', 'bible', 'scripture', 'word', 'verse',
  'chapter', 'book', 'read', 'reading', 'remember', 'quote', 'quoted', 'just', 'like', 'there',
  'here', 'then', 'than', 'very', 'much', 'many', 'more', 'most', 'also', 'only', 'now', 'may',
  'can', 'cannot', 'dont', 'didnt', 'wont', 'isnt', 'arent', 'thee', 'thou', 'thy', 'thine', 'ye',
  'mine', 'own', 'one', 'two', 'our', 'ours', 'us', 'we', 'me', 'my', 'myself', 'himself',
  'herself', 'yourself', 'themselves', 'those', 'these', 'such', 'whoever', 'whosoever', 'anyone',
  'someone', 'everyone', 'people', 'person', 'does', 'did', 'doing', 'make', 'made',
]);

const QUOTE_SYNONYM_MAP: Record<string, string[]> = {
  charity: ['love', 'charity'],
  love: ['love', 'charity'],
  loved: ['love'],
  loveth: ['love'],
  loves: ['love'],
  loving: ['love'],
  worry: ['worry', 'anxious', 'careful', 'care', 'troubl'],
  worries: ['worry', 'anxious', 'careful', 'care'],
  worried: ['worry', 'anxious', 'careful', 'care', 'troubl'],
  worrying: ['worry', 'anxious', 'careful', 'care', 'troubl'],
  anxious: ['anxious', 'worry', 'careful'],
  anxiety: ['anxious', 'worry', 'careful'],
  careful: ['careful', 'anxious'],
  care: ['care'],
  cares: ['care'],
  careth: ['care'],
  plans: ['plan', 'thought'],
  plan: ['plan', 'thought'],
  thoughts: ['thought', 'plan'],
  thought: ['thought', 'plan'],
  future: ['future', 'expect', 'end'],
  expected: ['expect', 'future'],
  harm: ['harm', 'evil'],
  evil: ['evil', 'harm'],
  eternal: ['eternal', 'everlast'],
  everlasting: ['everlast', 'eternal'],
  forever: ['forever', 'eternal', 'everlast'],
  begotten: ['begotten', 'only'],
  substance: ['substance', 'assur'],
  assurance: ['assur', 'substance', 'substanc'],
  confidence: ['assur', 'substance', 'confid'],
  evidence: ['evid', 'proof', 'convict'],
  proof: ['proof', 'evid'],
  suffereth: ['suffer', 'patient'],
  patient: ['patient', 'suffer'],
  strengtheneth: ['strength', 'strengthen'],
  strengthens: ['strength', 'strengthen'],
  strengthen: ['strength'],
  strength: ['strength'],
  strong: ['strong', 'strength'],
  dark: ['dark', 'shadow'],
  darkness: ['dark', 'shadow'],
  shadow: ['shadow', 'dark'],
  afraid: ['afraid', 'fear'],
  fear: ['fear', 'afraid'],
  fears: ['fear', 'afraid'],
  dismayed: ['dismay', 'fear'],
  shepherd: ['shepherd'],
  pastures: ['pastur'],
  pasture: ['pastur'],
  weapon: ['weapon'],
  weapons: ['weapon'],
  formed: ['form'],
  prosper: ['prosper', 'succeed'],
  succeed: ['prosper', 'succeed'],
  lack: ['want', 'lack'],
  lacking: ['want', 'lack'],
  want: ['want', 'lack'],
  soar: ['mount', 'wing'],
  mount: ['mount'],
  eagles: ['eagl'],
  eagle: ['eagl'],
  everything: ['everyth'],
  nothing: ['noth'],
  passeth: ['pass', 'surpass', 'transcend'],
  surpasses: ['pass', 'surpass'],
  transcends: ['pass', 'transcend'],
  understanding: ['understand'],
  healed: ['heal'],
  healing: ['heal'],
  heal: ['heal'],
  stripes: ['stripe'],
  wounds: ['wound'],
  wounded: ['wound'],
  forgive: ['forgiv'],
  forgives: ['forgiv'],
  forgiveness: ['forgiv'],
  yahweh: ['lord', 'god'],
  jehovah: ['lord', 'god'],
  savior: ['sav', 'christ'],
  saviour: ['sav', 'christ'],
  labour: ['labor'],
  labor: ['labor'],
  burdened: ['heavy', 'laden', 'burden'],
  heavy: ['heavy', 'burden'],
  laden: ['laden', 'heavy'],
  carnal: ['carnal', 'flesh'],
  flesh: ['flesh', 'carnal'],
  paths: ['path'],
  path: ['path'],
  steps: ['step', 'path'],
  way: ['way', 'path'],
  ways: ['way', 'path'],
  perish: ['perish', 'destruct'],
  destruction: ['destruct', 'perish'],
  believeth: ['believ'],
  believes: ['believ'],
  believe: ['believ'],
  faith: ['faith'],
  trust: ['trust'],
  hope: ['hope'],
  hoped: ['hope'],
  peace: ['peac'],
  grace: ['grace'],
  mercy: ['merci'],
  goodness: ['good'],
  righteousness: ['righteous'],
  kingdom: ['kingdom'],
  spirit: ['spirit'],
  soul: ['soul'],
  heart: ['heart'],
  mind: ['mind'],
  still: ['still'],
  know: ['know'],
  wait: ['wait'],
  renew: ['renew'],
  wings: ['wing'],
  cast: ['cast'],
  casting: ['cast'],
  valley: ['valley'],
  death: ['death'],
  table: ['tabl'],
  enemies: ['enemi'],
  cup: ['cup'],
  blessing: ['bless'],
  blessed: ['bless'],
  light: ['light'],
  salvation: ['salvat'],
  refuge: ['refug'],
  fortress: ['fortress'],
  rejoice: ['rejoic'],
  prayer: ['pray', 'prayer'],
  pray: ['pray', 'prayer'],
  supplication: ['supplic', 'petit'],
  petition: ['petit', 'supplic'],
  // Accent/ASR phonetic variants & everyday spoken paraphrases
  shepard: ['shepherd'],
  sheperd: ['shepherd'],
  wepon: ['weapon'],
  wepons: ['weapon'],
  prosperity: ['prosper'],
  conquerors: ['conquer'],
  conqueror: ['conquer'],
  victorious: ['conquer', 'victori'],
  scared: ['fear', 'afraid'],
  terrified: ['fear', 'dismay'],
  courageous: ['courag', 'strong'],
  brave: ['courag', 'strong'],
  cured: ['heal'],
  pardon: ['forgiv'],
  rescue: ['deliv', 'sav'],
  rescues: ['deliv', 'sav'],
  deliver: ['deliv'],
  delivers: ['deliv'],
  unfailing: ['merci', 'love'],
  kindness: ['good', 'merci', 'kind'],
  pursue: ['follow'],
  armour: ['armor'],
  honour: ['honor'],
  favour: ['favor'],
  overflows: ['runneth', 'overflow'],
  runneth: ['runneth', 'overflow'],
  creation: ['creatur'],
  creature: ['creatur'],
  disaster: ['evil', 'calamit', 'harm'],
  welfare: ['peac', 'prosper'],
  endurance: ['patienc', 'endur'],
  perseverance: ['patienc', 'endur'],
  timidity: ['fear'],
  cowardice: ['fear'],
  conviction: ['evid'],
  abundant: ['abund'],
  abundantly: ['abund'],
  storehouse: ['storehous'],
  firstfruits: ['firstfruit'],
  almighty: ['almight'],
  mustard: ['mustard'],
  wonderfully: ['wonder'],
  fearfully: ['fear'],
  cleanse: ['cleans', 'wash'],
  sharper: ['sharp'],
  unseen: ['seen'],
  cheerful: ['cheer'],
  giver: ['giver'],
  transformed: ['transform'],
  renewing: ['renew'],
  condemnation: ['condemn'],
  separate: ['separ'],
  impossible: ['imposs'],
  possible: ['possibl'],
  wrestle: ['wrestl'],
  principalities: ['princip'],
  weeping: ['weep'],
  morning: ['morn'],
  endureth: ['endur'],
  endures: ['endur'],
  lamp: ['lamp'],
  feet: ['feet'],
  sharpens: ['sharpen'],
  sharpeneth: ['sharpen'],
  iron: ['iron'],
  thief: ['thief'],
  steal: ['steal'],
  destroy: ['destroy'],
  alpha: ['alpha'],
  omega: ['omega'],
  wages: ['wage'],
  silver: ['silver'],
  gold: ['gold'],
  lacks: ['lack', 'want'],
  generously: ['liber', 'generous'],
  liberally: ['liber', 'generous'],
  confess: ['confess'],
  knees: ['knee'],
  knee: ['knee'],
  tongues: ['tongu'],
  tongue: ['tongu'],
  confesses: ['confess'],
  hills: ['hill'],
  mountains: ['mountain'],
  mountain: ['mountain'],
  midst: ['midst'],
  gathered: ['gather'],
  resist: ['resist'],
  devil: ['devil'],
  flee: ['flee'],
  draw: ['draw'],
  humble: ['humbl'],
  wicked: ['wick'],
  land: ['land'],
  renewal: ['renew', 'renewing'],
  changed: ['chang', 'transform'],
  conformed: ['conform', 'pattern'],
  darkest: ['dark', 'shadow'],
  armor: ['armor', 'armour'],
  slain: ['slain', 'kill', 'sacrific'],
};

function phoneticFoldToken(word: string): string {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (clean.length < 5) return '';
  let s = clean
    .replace(/ph/g, 'f')
    .replace(/gh/g, '')
    .replace(/kn/g, 'n')
    .replace(/wr/g, 'r')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'k')
    .replace(/sh/g, 'x')
    .replace(/ch/g, 'x')
    .replace(/th/g, 't')
    .replace(/wh/g, 'w')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/z/g, 's')
    .replace(/v/g, 'f')
    .replace(/d/g, 't')
    .replace(/p/g, 'b')
    .replace(/g/g, 'k');
  const first = s[0] || '';
  const rest = s.slice(1).replace(/[aeiouy]/g, '');
  const collapsed = (first + rest).replace(/(.)\1+/g, '$1');
  return collapsed.slice(0, 6);
}

function stemBibleToken(word: string): string {
  let w = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!w) return '';
  if (w.length > 5 && w.endsWith('eth')) w = w.slice(0, -3);
  else if (w.length > 5 && w.endsWith('est')) w = w.slice(0, -3);
  else if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return w;
}

function expandTokenToConceptGroup(rawWord: string): string[] {
  const clean = rawWord.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!clean || clean.length < 3 || QUOTE_STOP_WORDS.has(clean)) return [];
  const mapped = QUOTE_SYNONYM_MAP[clean];
  if (mapped) return Array.from(new Set([clean, stemBibleToken(clean), ...mapped].filter(Boolean)));
  const stemmed = stemBibleToken(clean);
  if (!stemmed || stemmed.length < 3 || QUOTE_STOP_WORDS.has(stemmed)) return [];
  const mappedStem = QUOTE_SYNONYM_MAP[stemmed];
  if (mappedStem) return Array.from(new Set([clean, stemmed, ...mappedStem].filter(Boolean)));
  return [stemmed];
}

interface QuoteIndexEntry {
  book: string;
  chapter: number;
  verse: number;
  kjvLower: string;
  bsbLower: string;
  variantsLower: string[];
  tokenSet: Set<string>;
  bigrams: Set<string>;
}

export interface BibleQuoteMatch extends BibleVerseRecord {
  score: number;
  textualSimilarity: number;
  matchedKeywords: number;
  matchType: 'verbatim_quote' | 'paraphrase_quote';
  reason?: string;
}

function isFuzzyTokenMatch(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x.length < 5 || y.length < 5) return false;
  const maxDist = x.length >= 8 || y.length >= 8 ? 2 : 1;
  if (Math.abs(x.length - y.length) > maxDist) return false;
  const m = x.length;
  const n = y.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= n; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return false;
  }
  return dp[m][n] <= maxDist;
}

export interface DetectedBibleTranslation {
  translation: string;
  confidence: number;
  margin: number;
}

const DISTINCT_ENGLISH_DETECTION_PACKS = [
  'KJV',
  'BSB',
  'WEB',
  'FBV',
  'ASV',
  'BBE',
  'MKJV',
  'LSV',
  'T4T',
  'YLT',
];

const NON_ENGLISH_DETECTION_PACKS = [
  'Yoruba',
  'Hausa',
  'Igbo',
  'Swahili',
  'FrenchLSG',
  'Spanish',
  'Portuguese',
  'German',
];

const NON_ENGLISH_HINT_RE =
  /[\u00c0-\u024f\u1e00-\u1eff]|\b(?:nitori|olorun|oluwa|jesu|chineke|chukwu|onyenwe|ubangiji|mungu|bwana|seigneur|dieu|dios|senor|deus|senhor|gott|herr|einen|porque|car\s+dieu)\b/i;

function normalizeWordingWords(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[\u2018\u2019']/g, '')
    .replace(/-/g, ' ')
    .replace(/[^a-z0-9\u00c0-\u024f\u1e00-\u1eff\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? cleaned.split(' ') : [];
}

function multisetDice(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const counts = new Map<string, number>();
  for (let i = 0; i < a.length; i++) {
    counts.set(a[i], (counts.get(a[i]) || 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < b.length; i++) {
    const c = counts.get(b[i]) || 0;
    if (c > 0) {
      overlap++;
      counts.set(b[i], c - 1);
    }
  }
  return (2 * overlap) / (a.length + b.length);
}

function makeNgrams(words: string[], n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i <= words.length - n; i++) {
    out.push(words.slice(i, i + n).join(' '));
  }
  return out;
}

function computeWindowWordingScore(
  spokenWords: string[],
  verseWords: string[]
): { combined: number; wordDice: number } {
  if (spokenWords.length === 0 || verseWords.length === 0) {
    return { combined: 0, wordDice: 0 };
  }
  const scorePair = (a: string[], b: string[]) => {
    const wd = multisetDice(a, b);
    const bd = a.length >= 2 && b.length >= 2 ? multisetDice(makeNgrams(a, 2), makeNgrams(b, 2)) : wd;
    const td = a.length >= 3 && b.length >= 3 ? multisetDice(makeNgrams(a, 3), makeNgrams(b, 3)) : bd;
    return { combined: wd * 0.4 + bd * 0.35 + td * 0.25, wordDice: wd };
  };

  const shorter = spokenWords.length <= verseWords.length ? spokenWords : verseWords;
  const longer = spokenWords.length <= verseWords.length ? verseWords : spokenWords;
  const winLen = shorter.length;
  let best = scorePair(shorter, longer.slice(0, winLen));
  const maxStart = Math.max(0, longer.length - winLen);
  for (let start = 1; start <= maxStart; start++) {
    const cur = scorePair(shorter, longer.slice(start, start + winLen));
    if (cur.combined > best.combined) best = cur;
  }
  return best;
}

function computeOrderedStemRatio(queryStems: string[], verseStems: string[]): number {
  if (queryStems.length === 0 || verseStems.length === 0) return 0;
  let vIdx = 0;
  let hits = 0;
  for (let qIdx = 0; qIdx < queryStems.length && vIdx < verseStems.length; qIdx++) {
    const target = queryStems[qIdx];
    for (let k = vIdx; k < verseStems.length; k++) {
      if (verseStems[k] === target) {
        hits++;
        vIdx = k + 1;
        break;
      }
    }
  }
  return hits / queryStems.length;
}

export class VerifiedBibleStore {
  private verses: BibleVerseRecord[] = [...INITIAL_VERSES];
  private verseFastCache = new Map<string, BibleVerseRecord>();
  private offlinePackCache = new Map<string, OfflineBibleMap>();
  private offlinePackCounts: Record<string, number> = {};
  private customCatalog: Array<{
    code: string;
    name: string;
    language: string;
    isPublicDomainAutoFetch: boolean;
    isUserUploaded?: boolean;
  }> = [];
  private customPackCodes = new Set<string>();
  private quoteEntries: QuoteIndexEntry[] = [];
  private quotePostings = new Map<string, number[]>();
  private quotePhoneticPostings = new Map<string, number[]>();
  private quoteDf = new Map<string, number>();
  private quoteIndexBuilt = false;

  constructor() {
    try {
      this.seedBundledOfflineBiblesIfNeeded();
      const idxFile = path.join(OFFLINE_BIBLES_DIR, 'index.json');
      if (fs.existsSync(idxFile)) {
        this.offlinePackCounts = JSON.parse(fs.readFileSync(idxFile, 'utf-8')) as Record<string, number>;
      }
      const customCatFile = path.join(OFFLINE_BIBLES_DIR, 'custom-catalog.json');
      if (fs.existsSync(customCatFile)) {
        const parsed = JSON.parse(fs.readFileSync(customCatFile, 'utf-8')) as {
          entries?: Array<{
            code: string;
            name: string;
            language: string;
            isPublicDomainAutoFetch: boolean;
            isUserUploaded?: boolean;
          }>;
          importedCodes?: string[];
        };
        if (Array.isArray(parsed.entries)) this.customCatalog = parsed.entries;
        if (Array.isArray(parsed.importedCodes)) {
          for (const c of parsed.importedCodes) this.customPackCodes.add(c);
        }
      }
      this.reconcileDiskOfflinePacks();
    } catch {
      this.offlinePackCounts = {};
    }
  }

  /**
   * When installed as a Desktop app, DATA_DIR points to the writable userData folder
   * (%AppData%/gloryflow-ai) while packaged Preview & built-in Bibles live inside
   * resources/app/data/offline-bibles. Merge only the tiny index/custom-catalog metadata
   * synchronously (~1ms); getOfflinePack() reads .json.gz files directly from both userData
   * and the bundled folder with zero 46MB startup disk-copy lag.
   */
  private seedBundledOfflineBiblesIfNeeded() {
    const sameDir =
      process.platform === 'win32'
        ? OFFLINE_BIBLES_DIR.toLowerCase() === BUNDLED_OFFLINE_BIBLES_DIR.toLowerCase()
        : OFFLINE_BIBLES_DIR === BUNDLED_OFFLINE_BIBLES_DIR;
    if (sameDir || !fs.existsSync(BUNDLED_OFFLINE_BIBLES_DIR)) return;

    try {
      fs.mkdirSync(OFFLINE_BIBLES_DIR, { recursive: true });

      // Merge bundled index.json counts without overwriting user edits
      const bundledIdxPath = path.join(BUNDLED_OFFLINE_BIBLES_DIR, 'index.json');
      const userIdxPath = path.join(OFFLINE_BIBLES_DIR, 'index.json');
      if (fs.existsSync(bundledIdxPath)) {
        try {
          const bundledIdx = JSON.parse(fs.readFileSync(bundledIdxPath, 'utf-8')) as Record<string, number>;
          const userIdx = fs.existsSync(userIdxPath)
            ? (JSON.parse(fs.readFileSync(userIdxPath, 'utf-8')) as Record<string, number>)
            : {};
          let idxChanged = !fs.existsSync(userIdxPath);
          for (const [k, v] of Object.entries(bundledIdx)) {
            if (!(k in userIdx)) {
              userIdx[k] = v;
              idxChanged = true;
            }
          }
          if (idxChanged) {
            fs.writeFileSync(userIdxPath, JSON.stringify(userIdx, null, 2), 'utf-8');
          }
        } catch {
          // ignore malformed index
        }
      }

      // Merge bundled custom-catalog.json entries (retaining Preview-uploaded Bible names & codes)
      const bundledCatPath = path.join(BUNDLED_OFFLINE_BIBLES_DIR, 'custom-catalog.json');
      const userCatPath = path.join(OFFLINE_BIBLES_DIR, 'custom-catalog.json');
      if (fs.existsSync(bundledCatPath)) {
        try {
          type CatalogEntry = {
            code: string;
            name: string;
            language: string;
            isPublicDomainAutoFetch: boolean;
            isUserUploaded?: boolean;
          };
          const bundledCat = JSON.parse(fs.readFileSync(bundledCatPath, 'utf-8')) as {
            entries?: CatalogEntry[];
            importedCodes?: string[];
          };
          const userCat = fs.existsSync(userCatPath)
            ? (JSON.parse(fs.readFileSync(userCatPath, 'utf-8')) as {
                entries?: CatalogEntry[];
                importedCodes?: string[];
              })
            : { entries: [], importedCodes: [] };
          const entries = Array.isArray(userCat.entries) ? [...userCat.entries] : [];
          const importedCodes = new Set<string>(Array.isArray(userCat.importedCodes) ? userCat.importedCodes : []);
          let catChanged = !fs.existsSync(userCatPath);
          for (const entry of bundledCat.entries || []) {
            const exists = entries.some((e) => e.code.toLowerCase() === entry.code.toLowerCase());
            if (!exists) {
              entries.push(entry);
              catChanged = true;
            }
          }
          for (const code of bundledCat.importedCodes || []) {
            const exists = Array.from(importedCodes).some((c) => c.toLowerCase() === code.toLowerCase());
            if (!exists) {
              importedCodes.add(code);
              catChanged = true;
            }
          }
          if (catChanged) {
            fs.writeFileSync(
              userCatPath,
              JSON.stringify({ entries, importedCodes: Array.from(importedCodes) }, null, 2),
              'utf-8'
            );
          }
        } catch {
          // ignore malformed custom catalog
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  private sanitizePackFileCode(code: string): string {
    const safe = code.replace(/[^A-Za-z0-9_-]/g, '');
    if (safe) return safe;
    return `custom_${Buffer.from(code, 'utf-8').toString('hex').slice(0, 16)}`;
  }

  /**
   * Ensures every *.json.gz file in data/offline-bibles/ is registered in offlinePackCounts
   * and any non-built-in uploaded pack is tracked in customPackCodes & customCatalog even if
   * index.json or custom-catalog.json fell out of sync across restarts.
   */
  private reconcileDiskOfflinePacks() {
    const dirsToScan: string[] = [];
    if (fs.existsSync(OFFLINE_BIBLES_DIR)) dirsToScan.push(OFFLINE_BIBLES_DIR);
    const sameDir =
      process.platform === 'win32'
        ? OFFLINE_BIBLES_DIR.toLowerCase() === BUNDLED_OFFLINE_BIBLES_DIR.toLowerCase()
        : OFFLINE_BIBLES_DIR === BUNDLED_OFFLINE_BIBLES_DIR;
    if (!sameDir && fs.existsSync(BUNDLED_OFFLINE_BIBLES_DIR)) {
      dirsToScan.push(BUNDLED_OFFLINE_BIBLES_DIR);
    }
    if (dirsToScan.length === 0) return;

    let dirty = false;
    const seenFiles = new Map<string, string>();
    for (const dir of dirsToScan) {
      for (const f of fs.readdirSync(dir)) {
        if (f.endsWith('.json.gz') && !seenFiles.has(f.toLowerCase())) {
          seenFiles.set(f.toLowerCase(), path.join(dir, f));
        }
      }
    }
    const diskSafeLower = new Set<string>();

    for (const [, fullPath] of seenFiles.entries()) {
      const file = path.basename(fullPath);
      const fileCode = file.replace(/\.json\.gz$/, '');
      if (!fileCode) continue;
      const lower = fileCode.toLowerCase();
      diskSafeLower.add(lower);

      const knownMeta = KNOWN_UPLOAD_METADATA[lower];
      const baseMeta = BIBLE_TRANSLATION_CATALOG.find(
        (c) => this.sanitizePackFileCode(c.code).toLowerCase() === lower || c.code.toLowerCase() === lower
      );
      const existingCustomEntry = this.customCatalog.find(
        (c) => this.sanitizePackFileCode(c.code).toLowerCase() === lower || c.code.toLowerCase() === lower
      );
      const existingCustomCode = Array.from(this.customPackCodes).find(
        (c) => this.sanitizePackFileCode(c).toLowerCase() === lower || c.toLowerCase() === lower
      );
      const canonicalCode =
        baseMeta?.code ||
        existingCustomEntry?.code ||
        existingCustomCode ||
        knownMeta?.code ||
        fileCode;

      const existingCountKey = Object.keys(this.offlinePackCounts).find(
        (k) => this.sanitizePackFileCode(k).toLowerCase() === lower || k.toLowerCase() === lower
      );
      if (!existingCountKey || !(this.offlinePackCounts[existingCountKey] > 0)) {
        try {
          const raw = zlib
            .gunzipSync(fs.readFileSync(fullPath))
            .toString('utf-8');
          const parsed = JSON.parse(raw) as OfflineBibleMap;
          let count = 0;
          for (const chapters of Object.values(parsed)) {
            if (!chapters || typeof chapters !== 'object') continue;
            for (const versesObj of Object.values(chapters)) {
              if (!versesObj || typeof versesObj !== 'object') continue;
              count += Object.keys(versesObj).length;
            }
          }
          if (count > 0) {
            this.offlinePackCounts[canonicalCode] = count;
            dirty = true;
          }
        } catch {
          // Skip unreadable pack
        }
      }

      if (!BUILT_IN_OFFLINE_CODES.has(canonicalCode.toLowerCase()) && !BUILT_IN_OFFLINE_CODES.has(lower)) {
        const hasCustomCode = Array.from(this.customPackCodes).some(
          (c) => this.sanitizePackFileCode(c).toLowerCase() === lower || c.toLowerCase() === canonicalCode.toLowerCase()
        );
        if (!hasCustomCode) {
          this.customPackCodes.add(canonicalCode);
          dirty = true;
        }
        const hasCatalogEntry = this.customCatalog.some(
          (c) => this.sanitizePackFileCode(c.code).toLowerCase() === lower || c.code.toLowerCase() === canonicalCode.toLowerCase()
        );
        if (!hasCatalogEntry) {
          this.customCatalog.push({
            code: canonicalCode,
            name: knownMeta?.name || `${canonicalCode} (Uploaded Offline Bible)`,
            language: knownMeta?.language || 'Custom / Uploaded',
            isPublicDomainAutoFetch: false,
            isUserUploaded: true,
          });
          dirty = true;
        }
      }
    }

    // Remove stale entries whose .json.gz file no longer exists on disk
    for (const key of Object.keys(this.offlinePackCounts)) {
      const safeKey = this.sanitizePackFileCode(key).toLowerCase();
      if (!diskSafeLower.has(safeKey) && !diskSafeLower.has(key.toLowerCase())) {
        delete this.offlinePackCounts[key];
        dirty = true;
      }
    }
    for (const code of Array.from(this.customPackCodes)) {
      const lower = code.toLowerCase();
      const safeLower = this.sanitizePackFileCode(code).toLowerCase();
      if (!diskSafeLower.has(safeLower) && !diskSafeLower.has(lower) && !BUILT_IN_OFFLINE_CODES.has(lower)) {
        this.customPackCodes.delete(code);
        dirty = true;
      }
    }
    const filteredCustom = this.customCatalog.filter((c) => {
      const lower = c.code.toLowerCase();
      const safeLower = this.sanitizePackFileCode(c.code).toLowerCase();
      return diskSafeLower.has(safeLower) || diskSafeLower.has(lower) || BUILT_IN_OFFLINE_CODES.has(lower);
    });
    if (filteredCustom.length !== this.customCatalog.length) {
      this.customCatalog = filteredCustom;
      dirty = true;
    }

    if (dirty) {
      this.saveCustomCatalogMetadata();
    }
  }

  private saveCustomCatalogMetadata() {
    try {
      if (!fs.existsSync(OFFLINE_BIBLES_DIR)) {
        fs.mkdirSync(OFFLINE_BIBLES_DIR, { recursive: true });
      }
      fs.writeFileSync(
        path.join(OFFLINE_BIBLES_DIR, 'index.json'),
        JSON.stringify(this.offlinePackCounts, null, 2),
        'utf-8'
      );
      fs.writeFileSync(
        path.join(OFFLINE_BIBLES_DIR, 'custom-catalog.json'),
        JSON.stringify(
          {
            entries: this.customCatalog,
            importedCodes: Array.from(this.customPackCodes),
          },
          null,
          2
        ),
        'utf-8'
      );
    } catch {
      // Non-fatal in read-only environments
    }
  }

  private getOfflinePack(code: string): OfflineBibleMap | null {
    const reqLower = code.toLowerCase();
    const reqSafeLower = this.sanitizePackFileCode(code).toLowerCase();
    const exactCode =
      Object.keys(this.offlinePackCounts).find(
        (k) => k.toLowerCase() === reqLower || this.sanitizePackFileCode(k).toLowerCase() === reqSafeLower
      ) || code;
    if (this.offlinePackCache.has(exactCode)) {
      return this.offlinePackCache.get(exactCode) || null;
    }
    const safeCode = this.sanitizePackFileCode(exactCode);
    const candidates = [path.join(OFFLINE_BIBLES_DIR, `${exactCode}.json.gz`)];
    if (safeCode && safeCode !== exactCode) {
      candidates.push(path.join(OFFLINE_BIBLES_DIR, `${safeCode}.json.gz`));
    }
    if (BUNDLED_OFFLINE_BIBLES_DIR !== OFFLINE_BIBLES_DIR) {
      candidates.push(path.join(BUNDLED_OFFLINE_BIBLES_DIR, `${exactCode}.json.gz`));
      if (safeCode && safeCode !== exactCode) {
        candidates.push(path.join(BUNDLED_OFFLINE_BIBLES_DIR, `${safeCode}.json.gz`));
      }
    }
    const gzPath = candidates.find((p) => fs.existsSync(p));
    if (!gzPath) return null;
    try {
      const raw = zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf-8');
      const parsed = JSON.parse(raw) as OfflineBibleMap;
      this.offlinePackCache.set(exactCode, parsed);
      return parsed;
    } catch {
      return null;
    }
  }

  private lookupInOfflinePack(
    book: string,
    chapter: number,
    verse: number,
    translationCode: string
  ): BibleVerseRecord | null {
    const pack = this.getOfflinePack(translationCode);
    if (!pack) return null;
    const lowerCode = translationCode.toLowerCase();
    const canonicalCode =
      BIBLE_TRANSLATION_CATALOG.find((c) => c.code.toLowerCase() === lowerCode)?.code ||
      this.customCatalog.find((c) => c.code.toLowerCase() === lowerCode)?.code ||
      KNOWN_UPLOAD_METADATA[lowerCode]?.code ||
      translationCode;
    const bookBucket =
      pack[book] ||
      Object.entries(pack).find(([k]) => k.toLowerCase() === book.toLowerCase())?.[1];
    const text = bookBucket?.[String(chapter)]?.[String(verse)];
    if (!text) return null;
    return {
      translation: canonicalCode,
      book,
      chapter,
      verse,
      text,
    };
  }

  getTranslations(): string[] {
    return this.getTranslationCatalog().map((c) => c.code);
  }

  isTranslationInstalled(code: string): boolean {
    if (!code) return false;
    const lower = code.trim().toLowerCase();
    if (!lower) return false;
    for (const cc of this.customPackCodes) {
      if (cc.toLowerCase() === lower) return true;
    }
    const packKey = Object.keys(this.offlinePackCounts).find((k) => k.toLowerCase() === lower);
    if (packKey && (this.offlinePackCounts[packKey] || 0) > 0) return true;
    let customCount = 0;
    for (let i = INITIAL_VERSES.length; i < this.verses.length; i++) {
      if (this.verses[i].translation.toLowerCase() === lower) {
        customCount++;
        if (customCount >= 1) return true;
      }
    }
    return false;
  }

  private getInstalledUserImportedCodes(): string[] {
    const counts = new Map<string, { code: string; n: number }>();
    for (const cc of this.customPackCodes) {
      counts.set(cc.toLowerCase(), { code: cc, n: this.offlinePackCounts[cc] || 999 });
    }
    for (let i = INITIAL_VERSES.length; i < this.verses.length; i++) {
      const code = this.verses[i].translation;
      const key = code.toLowerCase();
      const prev = counts.get(key);
      if (prev) prev.n++;
      else counts.set(key, { code, n: 1 });
    }
    const out: string[] = [];
    for (const { code, n } of counts.values()) {
      if (n >= 5 || this.customPackCodes.has(code)) out.push(code);
    }
    return out;
  }

  private lookupExactInstalledVerseText(
    book: string,
    chapter: number,
    verse: number,
    code: string
  ): string | null {
    const packHit = this.lookupInOfflinePack(book, chapter, verse, code);
    if (packHit?.text) return packHit.text;
    const lowerCode = code.toLowerCase();
    const lowerBook = book.toLowerCase();
    for (let i = this.verses.length - 1; i >= INITIAL_VERSES.length; i--) {
      const v = this.verses[i];
      if (
        v.translation.toLowerCase() === lowerCode &&
        v.book.toLowerCase() === lowerBook &&
        v.chapter === chapter &&
        v.verse === verse
      ) {
        return v.text;
      }
    }
    return null;
  }

  private stripSpokenRefAndPreamble(text: string): string {
    return text
      .replace(
        /\b(?:open\s+your\s+bibles?\s+(?:with\s+me\s+)?to|turn\s+(?:your\s+bibles?\s+)?(?:with\s+me\s+)?to|let'?s?\s+(?:read\s+from|go\s+to)|our\s+text\s+is(?:\s+taken\s+from)?|the\s+bible\s+(?:says|tells\s+us|reads|declares)|scripture\s+(?:says|reads|declares)|as\s+it\s+is\s+written)\b/gi,
        ' '
      )
      .replace(
        /\b(?:(?:1|2|3|1st|2nd|3rd|first|second|third)\s+)?[a-z]+\s+(?:chapter\s+(?:(?:number|no\.?)\s+)?(?:\d{1,3}|[a-z]+)(?:\s*,?\s*(?:from\s+)?verses?\s+(?:(?:number|no\.?)\s+)?(?:\d{1,3}|[a-z]+))?|\d{1,3}\s*:\s*\d{1,3}(?:\s*-\s*\d{1,3})?)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Infers which installed Bible translation the speaker is reading or quoting from
   * based on exact wording, even when no translation name is spoken.
   * Never returns an unavailable/uninstalled translation.
   */
  detectTranslationFromWording(
    spokenText: string,
    book: string,
    chapter: number,
    verse: number,
    currentTranslation: string
  ): DetectedBibleTranslation | null {
    const cleaned = this.stripSpokenRefAndPreamble(spokenText || '');
    const spokenWords = normalizeWordingWords(cleaned);
    if (spokenWords.length < 5) return null;

    const candidates: string[] = [];
    const seen = new Set<string>();
    const addCandidate = (code: string) => {
      const key = code.trim().toLowerCase();
      if (!key || seen.has(key)) return;
      if (!this.isTranslationInstalled(code)) return;
      seen.add(key);
      candidates.push(code);
    };

    if (currentTranslation) addCandidate(currentTranslation);
    for (const imported of this.getInstalledUserImportedCodes()) addCandidate(imported);
    for (const eng of DISTINCT_ENGLISH_DETECTION_PACKS) addCandidate(eng);
    if (NON_ENGLISH_HINT_RE.test(cleaned)) {
      for (const lang of NON_ENGLISH_DETECTION_PACKS) addCandidate(lang);
    }
    if (candidates.length === 0) return null;

    // Baseline score for the currently active translation (or its active offline fallback text)
    let currentScore = 0;
    const currentLower = (currentTranslation || '').toLowerCase();
    const currentFallbackRec =
      currentTranslation && !this.isTranslationInstalled(currentTranslation)
        ? this.lookupVerse(book, chapter, verse, currentTranslation)
        : null;
    if (currentFallbackRec?.text) {
      currentScore = computeWindowWordingScore(
        spokenWords,
        normalizeWordingWords(currentFallbackRec.text)
      ).combined;
    }

    let bestCode = '';
    let bestScore = -1;
    for (const code of candidates) {
      const vText = this.lookupExactInstalledVerseText(book, chapter, verse, code);
      if (!vText) continue;
      const vWords = normalizeWordingWords(vText);
      if (vWords.length < 3) continue;
      const { combined } = computeWindowWordingScore(spokenWords, vWords);
      if (code.toLowerCase() === currentLower) {
        currentScore = combined;
      }
      if (combined > bestScore + 0.004) {
        bestScore = combined;
        bestCode = code;
      }
    }

    if (!bestCode) return null;
    if (bestCode.toLowerCase() === currentLower) return null;
    const margin = bestScore - currentScore;
    if (bestScore < 0.66 || margin < 0.1) return null;
    return {
      translation: bestCode,
      confidence: Number(Math.min(0.99, bestScore).toFixed(2)),
      margin: Number(margin.toFixed(2)),
    };
  }

  /**
   * Computes a normalized textual similarity (0..1) between spoken text and a specific Bible verse
   * across KJV, BSB, WEB, FBV, and the preferred translation.
   */
  computeVerseSimilarity(
    spokenText: string,
    book: string,
    chapter: number,
    verse: number,
    preferredTranslation = 'KJV'
  ): number {
    const cleaned = this.stripSpokenRefAndPreamble(spokenText || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const spokenWords = normalizeWordingWords(cleaned);
    if (spokenWords.length < 3) return 0;

    // Evaluate the full utterance, clauses, AND trailing/sliding windows so embedded quotes inside long preaching sentences score accurately
    const candidateSpans: string[] = [cleaned];
    if (spokenWords.length >= 10) {
      const clauses = (spokenText || '')
        .split(/[.?!;:\u2014]+/)
        .map((c) =>
          this.stripSpokenRefAndPreamble(c)
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        )
        .filter((c) => c.split(' ').length >= 4);
      for (const cl of clauses) {
        if (cl !== cleaned && !candidateSpans.includes(cl)) candidateSpans.push(cl);
      }
      if (spokenWords.length >= 12) {
        const rawWords = cleaned.split(' ').filter(Boolean);
        const tailSpan = rawWords.slice(-10).join(' ');
        if (tailSpan && !candidateSpans.includes(tailSpan)) candidateSpans.push(tailSpan);
        for (let start = Math.max(0, rawWords.length - 18); start >= 0 && candidateSpans.length < 10; start -= 5) {
          const win = rawWords.slice(start, start + 10).join(' ');
          if (win.split(' ').length >= 5 && !candidateSpans.includes(win)) {
            candidateSpans.push(win);
          }
        }
      }
    }

    const codes = Array.from(
      new Set([preferredTranslation, 'KJV', 'BSB', 'WEB', 'NLT', 'NIV', 'ESV', 'NKJV', 'AMP', 'MSG', 'FBV'])
    );
    let best = 0;

    for (const code of codes) {
      const vText =
        this.lookupExactInstalledVerseText(book, chapter, verse, code) ||
        this.lookupVerse(book, chapter, verse, code)?.text;
      if (!vText) continue;
      const vNorm = vText.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
      const vWords = normalizeWordingWords(vNorm);
      const { tokens } = this.tokenizeForIndex(vNorm);
      const vTokenSet = new Set(tokens);
      const vStems = vWords.map((w) => stemBibleToken(w)).filter((w) => w.length >= 3);

      for (const span of candidateSpans) {
        const spanWords = normalizeWordingWords(span);
        if (spanWords.length < 3) continue;
        if (span.length >= 16 && spanWords.length >= 4 && vNorm.includes(span)) {
          return 0.96;
        }
        const queryConcepts: string[][] = [];
        const seenPrimary = new Set<string>();
        for (const w of spanWords) {
          const grp = expandTokenToConceptGroup(w);
          if (grp.length > 0 && !seenPrimary.has(grp[0])) {
            seenPrimary.add(grp[0]);
            queryConcepts.push(grp);
          }
        }
        if (queryConcepts.length < 2) continue;
        const queryStems = queryConcepts.map((g) => g[0]);
        const { wordDice } = computeWindowWordingScore(spanWords, vWords);
        let matched = 0;
        for (const grp of queryConcepts) {
          if (grp.some((t) => vTokenSet.has(t))) {
            matched++;
          } else {
            const hitFuzzy = grp.some((t) => {
              if (t.length < 5) return false;
              const pk = phoneticFoldToken(t);
              for (const vt of vTokenSet) {
                if (vt.length < 5) continue;
                if ((pk.length >= 4 && phoneticFoldToken(vt) === pk) || isFuzzyTokenMatch(t, vt)) {
                  return true;
                }
              }
              return false;
            });
            if (hitFuzzy) matched += 0.85;
          }
        }
        const conceptCov = matched / queryConcepts.length;
        const orderRatio = computeOrderedStemRatio(queryStems, vStems);
        let sim = conceptCov * 0.45 + orderRatio * 0.25 + wordDice * 0.3;
        // Guard against 2-concept generic fragments ("Christ who became the", "when you hear the word")
        // inflating to 85-90% purely from 2 common words.
        if (queryConcepts.length <= 2) {
          sim *= 0.62;
        } else if (matched < 2.7) {
          sim = Math.min(sim, 0.72);
        }
        if (sim > best) best = sim;
      }
    }
    return Number(Math.min(0.99, best).toFixed(2));
  }

  getTranslationCatalog(): Array<{
    code: string;
    name: string;
    language: string;
    cachedVerseCount: number;
    isPublicDomainAutoFetch: boolean;
    isUserUploaded?: boolean;
  }> {
    const customLower = new Set(Array.from(this.customPackCodes).map((c) => c.toLowerCase()));
    const customOverrideByCode = new Map(
      this.customCatalog.map((c) => [c.code.toLowerCase(), c])
    );

    const getPackCount = (code: string): number => {
      const lower = code.toLowerCase();
      const packKey = Object.keys(this.offlinePackCounts).find((k) => k.toLowerCase() === lower);
      const bundledCount = packKey ? this.offlinePackCounts[packKey] || 0 : 0;
      const inMemCount = this.verses.filter((v) => v.translation.toLowerCase() === lower).length;
      return Math.max(bundledCount, inMemCount);
    };

    const uploadedEntries: Array<{
      code: string;
      name: string;
      language: string;
      cachedVerseCount: number;
      isPublicDomainAutoFetch: boolean;
      isUserUploaded?: boolean;
    }> = [];
    const seenLower = new Set<string>();

    // 1. User-uploaded offline Bibles first (always visible & ready)
    for (const rawCode of this.customPackCodes) {
      const lower = rawCode.toLowerCase();
      if (BUILT_IN_OFFLINE_CODES.has(lower) || seenLower.has(lower)) continue;
      const count = getPackCount(rawCode);
      if (count <= 0) continue;
      seenLower.add(lower);
      const override = customOverrideByCode.get(lower);
      const known = KNOWN_UPLOAD_METADATA[lower];
      uploadedEntries.push({
        code: override?.code || known?.code || rawCode,
        name: override?.name || known?.name || `${rawCode} (Uploaded Offline Bible)`,
        language: override?.language || known?.language || 'Custom / Uploaded',
        cachedVerseCount: count,
        isPublicDomainAutoFetch: false,
        isUserUploaded: true,
      });
    }
    for (const custom of this.customCatalog) {
      const lower = custom.code.toLowerCase();
      if (BUILT_IN_OFFLINE_CODES.has(lower) || seenLower.has(lower)) continue;
      const count = getPackCount(custom.code);
      if (count <= 0) continue;
      seenLower.add(lower);
      uploadedEntries.push({
        code: custom.code,
        name: custom.name,
        language: custom.language,
        cachedVerseCount: count,
        isPublicDomainAutoFetch: false,
        isUserUploaded: true,
      });
    }

    // 2. Built-in installed offline Bibles only (no uninstalled/fallback placeholders)
    const builtInEntries: Array<{
      code: string;
      name: string;
      language: string;
      cachedVerseCount: number;
      isPublicDomainAutoFetch: boolean;
      isUserUploaded?: boolean;
    }> = [];
    for (const item of BIBLE_TRANSLATION_CATALOG) {
      const lower = item.code.toLowerCase();
      if (seenLower.has(lower)) continue;
      const count = getPackCount(item.code);
      if (count <= 0) continue;
      seenLower.add(lower);
      const isUploaded = customLower.has(lower) && !BUILT_IN_OFFLINE_CODES.has(lower);
      const override = customOverrideByCode.get(lower);
      builtInEntries.push({
        code: item.code,
        name: override?.name || item.name,
        language: override?.language || item.language,
        cachedVerseCount: count,
        isPublicDomainAutoFetch: Boolean(item.publicDomainApiSlug),
        isUserUploaded: isUploaded || undefined,
      });
    }

    return [...uploadedEntries, ...builtInEntries];
  }

  getBooks(): string[] {
    return CANONICAL_BOOKS;
  }

  getAllVerses(): BibleVerseRecord[] {
    return this.verses;
  }

  getCustomVerses(): BibleVerseRecord[] {
    return this.verses.slice(INITIAL_VERSES.length);
  }

  loadCustomVerses(extra: BibleVerseRecord[]) {
    if (!extra || extra.length === 0) return;
    const existingKeys = new Set<string>();
    for (let i = 0; i < this.verses.length; i++) {
      const cur = this.verses[i];
      existingKeys.add(
        `${cur.translation.toLowerCase()}|${cur.book.toLowerCase()}|${cur.chapter}|${cur.verse}`
      );
    }
    for (const v of extra) {
      const key = `${v.translation.toLowerCase()}|${v.book.toLowerCase()}|${v.chapter}|${v.verse}`;
      if (!existingKeys.has(key)) {
        existingKeys.add(key);
        this.verses.push(v);
      }
    }
  }

  normalizeBook(raw: string): string | null {
    const cleaned = raw
      .trim()
      .toLowerCase()
      .replace(/\./g, '')
      .replace(/^the\s+book\s+of\s+/i, '')
      .replace(/^book\s+of\s+/i, '')
      .replace(/\b1st\b/g, '1')
      .replace(/\b2nd\b/g, '2')
      .replace(/\b3rd\b/g, '3')
      .replace(/\bfirst\b/g, '1')
      .replace(/\bsecond\b/g, '2')
      .replace(/\bthird\b/g, '3')
      .replace(/\s+/g, ' ');

    if (BOOK_ALIASES[cleaned]) return BOOK_ALIASES[cleaned];
    for (const canonical of CANONICAL_BOOKS) {
      if (canonical.toLowerCase() === cleaned) return canonical;
    }
    const flexible = normalizeBibleBookName(raw, CANONICAL_BOOKS);
    if (flexible) return flexible;
    for (const [k, v] of Object.entries(BOOK_ALIASES)) {
      if (cleaned.endsWith(' ' + k) || cleaned === k) {
        return v;
      }
    }
    return null;
  }

  private normalizeSpokenNumbers(input: string): string {
    let out = normalizeSttBiblicalTerms(input)
      .toLowerCase()
      .replace(/\b1st\b/g, '1')
      .replace(/\b2nd\b/g, '2')
      .replace(/\b3rd\b/g, '3')
      .replace(/\bfirst\b/g, '1')
      .replace(/\bsecond\b/g, '2')
      .replace(/\bthird\b/g, '3');

    // Convert compound spoken numbers like "twenty three", "ninety one", "one hundred and nineteen"
    out = out.replace(
      /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|two|three|four|five|six|seven|eight|nine)\b/g,
      (_m, tens, ones) => String((NUMBER_WORDS[tens] || 0) + (NUMBER_WORDS[ones] || 0))
    );

    for (const [word, num] of Object.entries(NUMBER_WORDS)) {
      out = out.replace(new RegExp(`\\b${word}\\b`, 'g'), String(num));
    }

    // Handle "chapter 3, from verse 16", "chapter number one verse 28", or "chapter 3 verse 16"
    out = out.replace(
      /\bchapters?\s+(?:(?:number|no\.?)\s+)?(\d{1,3})\s*,?\s*(?:from\s+)?verses?\s+(?:(?:number|no\.?)\s+)?(\d{1,3})/gi,
      '$1:$2'
    );
    out = out.replace(/\bchapters?\s+(?:(?:number|no\.?)\s+)?(\d{1,3})/gi, '$1:1');
    out = out.replace(/\bverses?\s+(?:(?:number|no\.?)\s+)?(\d{1,3})/gi, ':$1');
    return out;
  }

  parseSpokenReference(query: string): { book: string; chapter: number; verse: number; verseEnd?: number; translation?: string } | null {
    const extraCodes = Array.from(this.customPackCodes);
    const allCodes = this.getTranslations();
    let translation: string | undefined = parseSpokenTranslationInContext(query, extraCodes) || undefined;
    if (!translation) {
      const ambiguous = new Set(['NET', 'WEB', 'MSG', 'AMP']);
      for (const code of allCodes) {
        if (ambiguous.has(code.toUpperCase())) continue;
        if (new RegExp(`\\b${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(query)) {
          translation = code;
          break;
        }
      }
    }

    // Fast path 1: direct / natural / STT-garbled references (e.g. "effecient choetr 3 veses 4", "Jon 3:16", "Psal 23 verse 3")
    const directFlexible = parseFlexibleBibleReference(query, CANONICAL_BOOKS, allCodes);
    if (directFlexible && directFlexible.isValidInCanon) {
      return {
        book: directFlexible.book,
        chapter: directFlexible.chapter,
        verse: directFlexible.verseStart,
        verseEnd: directFlexible.verseEnd > directFlexible.verseStart ? directFlexible.verseEnd : undefined,
        translation: translation || directFlexible.translationHint,
      };
    }

    // Fast path 2: sentence-embedded fuzzy/phonetic STT references (e.g. "please open to effecient choetr 3 veses 4")
    const embeddedFlexible = extractEmbeddedBibleReference(query, CANONICAL_BOOKS, allCodes);
    if (embeddedFlexible && embeddedFlexible.isValidInCanon) {
      return {
        book: embeddedFlexible.book,
        chapter: embeddedFlexible.chapter,
        verse: embeddedFlexible.verseStart,
        verseEnd: embeddedFlexible.verseEnd > embeddedFlexible.verseStart ? embeddedFlexible.verseEnd : undefined,
        translation: translation || embeddedFlexible.translationHint,
      };
    }

    const normalized = this.normalizeSpokenNumbers(query);

    // Sort aliases longest-first so "1 john" matches before "john"
    const allBookKeys = Object.keys(BOOK_ALIASES).sort((a, b) => b.length - a.length);
    const escapedBooks = allBookKeys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const rx = new RegExp(
      `\\b(${escapedBooks})\\b[\\s,]*(\\d{1,3})(?:[:\\s,]+(\\d{1,3}))?`,
      'gi'
    );
    const matches = Array.from(normalized.matchAll(rx));
    const match = matches.length > 0 ? matches[matches.length - 1] : null;
    if (!match) return null;

    const book = this.normalizeBook(match[1]);
    if (!book) return null;
    const chapter = Number(match[2]);
    const verse = match[3] ? Number(match[3]) : 1;
    if (!chapter || chapter > 150 || verse > 176) return null;
    return { book, chapter, verse, translation };
  }

  lookupVerse(
    book: string,
    chapter: number,
    verse: number,
    translation = 'KJV'
  ): BibleVerseRecord | null {
    const canonicalBook = this.normalizeBook(book) || book;
    const cacheKey = `${translation.toLowerCase()}|${canonicalBook.toLowerCase()}|${chapter}|${verse}`;
    const cached = this.verseFastCache.get(cacheKey);
    if (cached) return cached;

    const fromPack = this.lookupInOfflinePack(canonicalBook, chapter, verse, translation);
    if (fromPack) {
      if (this.verseFastCache.size > 20_000) this.verseFastCache.clear();
      this.verseFastCache.set(cacheKey, fromPack);
      return fromPack;
    }

    const exact = this.verses.find(
      (v) =>
        v.book.toLowerCase() === canonicalBook.toLowerCase() &&
        v.chapter === chapter &&
        v.verse === verse &&
        v.translation.toLowerCase() === translation.toLowerCase()
    );
    if (exact) {
      if (this.verseFastCache.size > 20_000) this.verseFastCache.clear();
      this.verseFastCache.set(cacheKey, exact);
      return exact;
    }

    return null;
  }

  /**
   * Verified Lookup checking ONLY the exact selected offline Bible (pre-installed or user-uploaded).
   * Never silently substitutes a fallback translation when a verse or book is missing.
   */
  async lookupVerseVerified(
    book: string,
    chapter: number,
    verse: number,
    translation = 'KJV'
  ): Promise<BibleVerseRecord | null> {
    return this.lookupVerse(book, chapter, verse, translation);
  }

  async downloadOfflinePack(translationCode = 'KJV'): Promise<{
    translation: string;
    versesAdded: number;
    totalCached: number;
  }> {
    const catalogEntry = BIBLE_TRANSLATION_CATALOG.find(
      (c) => c.code.toLowerCase() === translationCode.toLowerCase()
    );
    const slug = catalogEntry?.publicDomainApiSlug || 'kjv';
    const targetCode = catalogEntry?.publicDomainApiSlug ? catalogEntry.code : 'KJV';
    const before = this.verses.length;

    await Promise.all(
      CORE_SUNDAY_PACK_CHAPTERS.map(async (chapRef) => {
        try {
          const url = `https://bible-api.com/${encodeURIComponent(chapRef)}?translation=${slug}`;
          const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
          if (!resp.ok) return;
          const data = (await resp.json()) as {
            verses?: Array<{ book_name: string; chapter: number; verse: number; text: string }>;
          };
          if (data.verses?.length) {
            const batch: BibleVerseRecord[] = data.verses.map((v) => ({
              translation: targetCode,
              book: this.normalizeBook(v.book_name) || v.book_name,
              chapter: v.chapter,
              verse: v.verse,
              text: v.text.replace(/\s+/g, ' ').trim(),
            }));
            this.loadCustomVerses(batch);
          }
        } catch {
          // Ignore individual chapter fetch errors
        }
      })
    );

    const totalCached = this.verses.filter(
      (v) => v.translation.toLowerCase() === targetCode.toLowerCase()
    ).length;

    return {
      translation: targetCode,
      versesAdded: Math.max(0, this.verses.length - before),
      totalCached,
    };
  }

  getLastVerseOfChapter(book: string, chapter: number, translation = 'KJV'): BibleVerseRecord | null {
    // O(1) direct lookup via cached chapter structure first
    const structure = this.getBookChapterStructure(book, translation);
    const knownMax = structure.chapters[chapter - 1];
    if (knownMax && knownMax >= 1) {
      const direct = this.lookupVerse(book, chapter, knownMax, translation);
      if (direct) return direct;
    }

    const first = this.lookupVerse(book, chapter, 1, translation);
    if (!first) return null;
    let lo = 1;
    let hi = 176;
    let best: BibleVerseRecord = first;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const hit = this.lookupVerse(book, chapter, mid, translation);
      if (hit && hit.chapter === chapter && hit.verse === mid) {
        best = hit;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return best;
  }

  /**
   * Returns all verses in a chapter for the given translation in ascending order (fast O(1) pack read).
   * Used by the client to cache the active chapter for zero-latency Prev/Next Verse navigation.
   */
  getChapterVerses(book: string, chapter: number, translation = 'KJV'): BibleVerseRecord[] {
    const canonicalBook = this.normalizeBook(book) || book;
    const pref = (translation || 'KJV').trim();
    const ch = Math.max(1, Math.round(chapter));
    const pack = this.getOfflinePack(pref);
    if (pack) {
      const bookBucket =
        pack[canonicalBook] ||
        Object.entries(pack).find(([k]) => k.toLowerCase() === canonicalBook.toLowerCase())?.[1];
      const chapBucket = bookBucket?.[String(ch)];
      if (chapBucket) {
        const nums = Object.keys(chapBucket)
          .map((k) => Number(k))
          .filter((n) => Number.isFinite(n) && n >= 1)
          .sort((a, b) => a - b);
        const out: BibleVerseRecord[] = [];
        for (const v of nums) {
          const text = chapBucket[String(v)];
          if (typeof text === 'string' && text.trim()) {
            out.push({
              translation: pref,
              book: canonicalBook,
              chapter: ch,
              verse: v,
              text: text.trim(),
            });
          }
        }
        if (out.length > 0) return out;
      }
    }

    // Fallback to in-memory verses for this exact translation
    return this.verses
      .filter(
        (v) =>
          v.book.toLowerCase() === canonicalBook.toLowerCase() &&
          v.chapter === ch &&
          v.translation.toLowerCase() === pref.toLowerCase()
      )
      .sort((a, b) => a.verse - b.verse);
  }

  private chapterStructureCache = new Map<string, number[]>();

  /**
   * Returns an array where index `i` is the exact verse count of chapter `i + 1`
   * for any of the 66 canonical books using the installed offline Bible pack (instant & cached).
   */
  getBookChapterStructure(book: string, translation = 'KJV'): { book: string; translation: string; chapters: number[] } {
    const canonicalBook = this.normalizeBook(book) || 'Genesis';
    const pref = (translation || 'KJV').trim();
    const cacheKey = `${pref.toUpperCase()}|${canonicalBook}`;
    const cached = this.chapterStructureCache.get(cacheKey);
    if (cached && cached.length > 0) {
      return { book: canonicalBook, translation: pref, chapters: cached };
    }

    const pack = this.getOfflinePack(pref);
    const chapters: number[] = [];

    if (pack) {
      const bookBucket =
        pack[canonicalBook] ||
        Object.entries(pack).find(([k]) => k.toLowerCase() === canonicalBook.toLowerCase())?.[1];
      if (bookBucket) {
        const chapNums = Object.keys(bookBucket)
          .map((k) => Number(k))
          .filter((n) => Number.isFinite(n) && n >= 1)
          .sort((a, b) => a - b);
        const maxChap = chapNums[chapNums.length - 1] || 0;
        for (let c = 1; c <= maxChap; c++) {
          const verseMap = bookBucket[String(c)];
          if (verseMap) {
            const vNums = Object.keys(verseMap)
              .map((k) => Number(k))
              .filter((n) => Number.isFinite(n) && n >= 1);
            chapters.push(vNums.length > 0 ? Math.max(...vNums) : 0);
          } else {
            chapters.push(0);
          }
        }
      }
    }

    // Fallback: inspect custom/in-memory verses for this exact translation only
    if (chapters.length === 0) {
      const maxByChap = new Map<number, number>();
      for (const v of this.getCustomVerses()) {
        if (v.translation.toLowerCase() !== pref.toLowerCase()) continue;
        if (v.book.toLowerCase() !== canonicalBook.toLowerCase()) continue;
        const cur = maxByChap.get(v.chapter) || 0;
        if (v.verse > cur) maxByChap.set(v.chapter, v.verse);
      }
      if (maxByChap.size > 0) {
        const maxChap = Math.max(...Array.from(maxByChap.keys()));
        for (let c = 1; c <= maxChap; c++) chapters.push(maxByChap.get(c) || 1);
      }
    }

    if (chapters.length > 0) {
      this.chapterStructureCache.set(cacheKey, chapters);
    }
    return { book: canonicalBook, translation: pref, chapters };
  }

  async lookupPassageRangeVerified(
    book: string,
    chapter: number,
    verseStart: number,
    verseEnd?: number,
    translation = 'KJV'
  ): Promise<{
    book: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
    translation: string;
    referenceLabel: string;
    combinedText: string;
    verses: BibleVerseRecord[];
    fallbackFrom?: string;
  } | null> {
    const canonicalBook = this.normalizeBook(book);
    if (!canonicalBook) return null;
    const ch = Math.max(1, Math.round(chapter));
    const vStart = Math.max(1, Math.round(verseStart));
    const vEnd = Math.min(vStart + 11, Math.max(vStart, Math.round(verseEnd ?? vStart)));

    const verses: BibleVerseRecord[] = [];
    for (let v = vStart; v <= vEnd; v++) {
      const rec = await this.lookupVerseVerified(canonicalBook, ch, v, translation);
      if (rec) verses.push(rec);
      else if (v > vStart) break;
    }
    if (verses.length === 0) return null;

    const actualStart = verses[0].verse;
    const actualEnd = verses[verses.length - 1].verse;
    const actualTrans = verses[0].translation || translation;
    const referenceLabel =
      actualStart === actualEnd
        ? `${canonicalBook} ${ch}:${actualStart}`
        : `${canonicalBook} ${ch}:${actualStart}–${actualEnd}`;
    const combinedText =
      verses.length === 1
        ? verses[0].text
        : verses.map((v) => `${v.verse} ${v.text}`).join(' ');
    const fallbackFrom =
      actualTrans.toLowerCase() !== translation.toLowerCase() ? translation : undefined;

    return {
      book: canonicalBook,
      chapter: ch,
      verseStart: actualStart,
      verseEnd: actualEnd,
      translation: actualTrans,
      referenceLabel,
      combinedText,
      verses,
      fallbackFrom,
    };
  }

  /**
   * Synchronous O(1) adjacent verse lookup for instant Next/Prev Verse stepping (<1ms).
   * Rolls cleanly across chapter AND book boundaries without any network or async overhead.
   */
  lookupAdjacentVerseFast(
    book: string,
    chapter: number,
    verse: number,
    delta: number,
    translation = 'KJV'
  ): BibleVerseRecord | null {
    return this.lookupAdjacentVerseWithBoundary(book, chapter, verse, delta, translation).verse;
  }

  lookupAdjacentVerseWithBoundary(
    book: string,
    chapter: number,
    verse: number,
    delta: number,
    translation = 'KJV'
  ): {
    verse: BibleVerseRecord | null;
    atBoundary: 'start' | 'end' | null;
    boundaryMessage?: string;
  } {
    const canonicalBook = this.normalizeBook(book) || book;
    const bookIdx = CANONICAL_BIBLE_BOOKS.findIndex(
      (b) => b.toLowerCase() === canonicalBook.toLowerCase()
    );

    if (delta > 0) {
      const sameChapter = this.lookupVerse(canonicalBook, chapter, verse + delta, translation);
      if (sameChapter) return { verse: sameChapter, atBoundary: null };

      // Roll over cleanly to verse 1 of the next chapter when past the end of a chapter
      const nextChapterFirst = this.lookupVerse(canonicalBook, chapter + 1, 1, translation);
      if (nextChapterFirst) return { verse: nextChapterFirst, atBoundary: null };

      // Roll over cleanly to chapter 1 verse 1 of the next canonical book
      if (bookIdx >= 0 && bookIdx < CANONICAL_BIBLE_BOOKS.length - 1) {
        const nextBook = CANONICAL_BIBLE_BOOKS[bookIdx + 1];
        const nextBookFirst = this.lookupVerse(nextBook, 1, 1, translation);
        if (nextBookFirst) return { verse: nextBookFirst, atBoundary: null };
      }

      // Already at the final verse of the book/Bible
      return {
        verse: this.lookupVerse(canonicalBook, chapter, verse, translation),
        atBoundary: 'end',
        boundaryMessage: `Reached the end of ${canonicalBook} (${canonicalBook} ${chapter}:${verse}).`,
      };
    }

    if (delta < 0) {
      if (verse + delta >= 1) {
        const sameChapPrev = this.lookupVerse(canonicalBook, chapter, verse + delta, translation);
        if (sameChapPrev) return { verse: sameChapPrev, atBoundary: null };
      }
      if (chapter > 1) {
        const prevLast = this.getLastVerseOfChapter(canonicalBook, chapter - 1, translation);
        if (prevLast) return { verse: prevLast, atBoundary: null };
      }
      // Roll over cleanly to the final verse of the previous canonical book
      if (bookIdx > 0) {
        const prevBook = CANONICAL_BIBLE_BOOKS[bookIdx - 1];
        const prevStructure = this.getBookChapterStructure(prevBook, translation);
        const lastCh = prevStructure.chapters.length;
        if (lastCh >= 1) {
          const prevBookLast = this.getLastVerseOfChapter(prevBook, lastCh, translation);
          if (prevBookLast) return { verse: prevBookLast, atBoundary: null };
        }
      }
      // Already at the beginning of Genesis / book
      return {
        verse: this.lookupVerse(canonicalBook, chapter, 1, translation),
        atBoundary: 'start',
        boundaryMessage: `Already at the start of ${canonicalBook} (${canonicalBook} ${chapter}:1).`,
      };
    }

    return {
      verse: this.lookupVerse(canonicalBook, chapter, verse, translation),
      atBoundary: null,
    };
  }

  async lookupAdjacentVerseVerified(
    book: string,
    chapter: number,
    verse: number,
    delta: number,
    translation = 'KJV'
  ): Promise<BibleVerseRecord | null> {
    return this.lookupAdjacentVerseFast(book, chapter, verse, delta, translation);
  }

  private tokenizeForIndex(text: string): { tokens: string[]; bigrams: string[] } {
    const cleaned = text
      .toLowerCase()
      .replace(/\b(?:i|we)\s+pray\s+thee\b/g, ' ')
      .replace(/\bpray\s+thee\b/g, ' ')
      .replace(/\bevery\s+thing\b/g, 'everything')
      .replace(/\bno\s+thing\b/g, 'nothing')
      .replace(/[^a-z0-9\s]/g, ' ');
    const rawWords = cleaned.split(/\s+/).filter(Boolean);
    const orderedStems: string[] = [];
    const tokens = new Set<string>();
    for (const w of rawWords) {
      const group = expandTokenToConceptGroup(w);
      if (group.length > 0) {
        orderedStems.push(group[0]);
        for (const t of group) tokens.add(t);
      }
    }
    const bigrams: string[] = [];
    for (let i = 0; i < orderedStems.length - 1; i++) {
      bigrams.push(`${orderedStems[i]}|${orderedStems[i + 1]}`);
    }
    return { tokens: Array.from(tokens), bigrams };
  }

  /**
   * Pre-warms the compact canonical quote/paraphrase inverted index in the background
   * so live speech detection runs in <15ms from the very first utterance.
   */
  warmQuoteIndex() {
    this.ensureQuoteIndex();
  }

  private ensureQuoteIndex() {
    if (this.quoteIndexBuilt) return;
    this.quoteIndexBuilt = true;
    this.quoteEntries = [];
    this.quotePostings.clear();
    this.quotePhoneticPostings.clear();
    this.quoteDf.clear();

    // Index a balanced multi-translation core spanning traditional, formal, and modern phrasing
    // (KJV, BSB, WEB, NLT, NIV, ESV, NKJV when installed) so verbatim quotes and paraphrases
    // match rapidly across translations without DF bloat from ultra-expanded paraphrases (AMP/MSG),
    // which are verified directly during final candidate scoring.
    const kjvPack = this.getOfflinePack('KJV');
    const bsbPack = this.getOfflinePack('BSB');
    const webPack = this.getOfflinePack('WEB');
    const extraIndexedCodes = ['NLT', 'NIV', 'ESV', 'NKJV'] as const;
    const entryMap = new Map<string, QuoteIndexEntry>();

    const ingestVerse = (book: string, chapter: number, verse: number, text: string, slot: 'kjv' | 'bsb' | 'other') => {
      const key = `${book}|${chapter}|${verse}`;
      let entry = entryMap.get(key);
      if (!entry) {
        entry = {
          book,
          chapter,
          verse,
          kjvLower: '',
          bsbLower: '',
          variantsLower: [],
          tokenSet: new Set<string>(),
          bigrams: new Set<string>(),
        };
        entryMap.set(key, entry);
      }
      const normText = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!normText) return;
      if (slot === 'bsb') entry.bsbLower = normText;
      else if (slot === 'kjv' && !entry.kjvLower) entry.kjvLower = normText;
      if (!entry.variantsLower.includes(normText)) {
        entry.variantsLower.push(normText);
      }

      const { tokens, bigrams } = this.tokenizeForIndex(text);
      for (const t of tokens) entry.tokenSet.add(t);
      for (const b of bigrams) entry.bigrams.add(b);
    };

    const ingestPack = (pack: OfflineBibleMap | null, slot: 'kjv' | 'bsb' | 'other') => {
      if (!pack) return;
      for (const [bName, chapters] of Object.entries(pack)) {
        for (const [cNum, versesObj] of Object.entries(chapters)) {
          for (const [vNum, vText] of Object.entries(versesObj)) {
            ingestVerse(bName, Number(cNum), Number(vNum), vText, slot);
          }
        }
      }
    };

    ingestPack(kjvPack, 'kjv');
    ingestPack(bsbPack, 'bsb');
    ingestPack(webPack, 'other');
    for (const code of extraIndexedCodes) {
      const extraPack = this.getOfflinePack(code);
      if (extraPack) {
        ingestPack(extraPack, 'other');
      }
    }

    const indexedSeedSet = new Set(['KJV', 'BSB', 'WEB', 'NLT', 'NIV', 'ESV', 'NKJV']);
    // Include lightweight custom/seeded verses across indexed translations
    for (const v of this.verses) {
      if (indexedSeedSet.has(v.translation.toUpperCase())) {
        ingestVerse(
          v.book,
          v.chapter,
          v.verse,
          v.text,
          v.translation === 'BSB' ? 'bsb' : v.translation === 'KJV' ? 'kjv' : 'other'
        );
      }
    }

    this.quoteEntries = Array.from(entryMap.values());
    const df = new Map<string, number>();
    for (let idx = 0; idx < this.quoteEntries.length; idx++) {
      for (const tok of this.quoteEntries[idx].tokenSet) {
        df.set(tok, (df.get(tok) || 0) + 1);
      }
    }
    this.quoteDf = df;

    for (let idx = 0; idx < this.quoteEntries.length; idx++) {
      const seenPhonetic = new Set<string>();
      for (const tok of this.quoteEntries[idx].tokenSet) {
        if ((df.get(tok) || 0) > 2800) continue;
        let list = this.quotePostings.get(tok);
        if (!list) {
          list = [];
          this.quotePostings.set(tok, list);
        }
        list.push(idx);

        if (tok.length >= 5) {
          const pk = phoneticFoldToken(tok);
          if (pk.length >= 4 && !seenPhonetic.has(pk)) {
            seenPhonetic.add(pk);
            let plist = this.quotePhoneticPostings.get(pk);
            if (!plist) {
              plist = [];
              this.quotePhoneticPostings.set(pk, plist);
            }
            if (plist.length < 1800) {
              plist.push(idx);
            }
          }
        }
      }
    }
  }

  /**
   * Matches spoken or typed Bible quotations — both verbatim and paraphrased/non-verbatim,
   * including quotes embedded inside longer preaching sentences — even when no reference was spoken.
   */
  findPossibleVersesFromQuote(
    query: string,
    preferredTranslation = 'KJV',
    limit = 4,
    options?: { strictLiveMode?: boolean }
  ): BibleQuoteMatch[] {
    const strictLive = options?.strictLiveMode ?? true;
    const rawQuery = (query || '').trim();
    if (!rawQuery) return [];

    // Do not confuse explicit hymnal instructions with Bible quotes
    if (
      strictLive &&
      /\b(?:hymns?|hymnals?|hymn\s*books?|s\.?\s*s\.?\s*(?:&|and)\s*s\.?|ss&s|double\s+s\s+(?:and\s+)?s|sacred\s+songs?|stanza\s+\d|refrain)\b/i.test(
        rawQuery
      )
    ) {
      return [];
    }

    // Fast canonical lookup for stopword-heavy & universally recognized verbatim/near-verbatim Bible phrases.
    // Verse text is still loaded strictly from the verified offline Bible pack (never fabricated).
    const canonicalPhraseRules: Array<{
      pattern: RegExp;
      book: string;
      chapter: number;
      verse: number;
      score: number;
      kw: number;
      verbatim: boolean;
    }> = [
      { pattern: /\bif\s+god\s+(?:be|is)\s+for\s+us\b/i, book: 'Romans', chapter: 8, verse: 31, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bbe\s+anxious\s+for\s+nothing\b/i, book: 'Philippians', chapter: 4, verse: 6, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\b(?:do\s+not|don'?t)\s+be\s+anxious\s+(?:for|about)\s+(?:anything|nothing)\b/i, book: 'Philippians', chapter: 4, verse: 6, score: 0.87, kw: 4, verbatim: false },
      { pattern: /\bnot\s+by\s+might\s*,?\s*nor\s+by\s+power\b/i, book: 'Zechariah', chapter: 4, verse: 6, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bthe\s+lord\s+is\s+my\s+shep(?:her|ar|er)d\b|\bjehovah\s+is\s+my\s+shep(?:her|ar|er)d\b/i, book: 'Psalms', chapter: 23, verse: 1, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\b(?:walk|walking)\s+through\s+the\s+(?:valley\s+of\s+the\s+shadow|darkest\s+valley|very\s+dark\s+valley)\b/i, book: 'Psalms', chapter: 23, verse: 4, score: 0.94, kw: 4, verbatim: true },
      { pattern: /\bsurely\s+goodness\s+and\s+(?:mercy|love)\s+(?:shall|will)\s+follow\b/i, book: 'Psalms', chapter: 23, verse: 6, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bfor\s+god\s+so\s+loved\s+the\s+world\b/i, book: 'John', chapter: 3, verse: 16, score: 0.99, kw: 5, verbatim: true },
      { pattern: /\bgod\s+loved\s+the\s+world\s+so\s+much\b/i, book: 'John', chapter: 3, verse: 16, score: 0.88, kw: 5, verbatim: false },
      { pattern: /\bi\s+can\s+do\s+(?:all\s+things|everything)\s+through\s+christ\b/i, book: 'Philippians', chapter: 4, verse: 13, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bno\s+wea?pons?\s+formed\s+against\s+(?:thee|you|me|us)\b/i, book: 'Isaiah', chapter: 54, verse: 17, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bby\s+his\s+(?:stripes|wounds)\s+(?:we|you)\s+(?:are|were)\s+healed\b/i, book: 'Isaiah', chapter: 53, verse: 5, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bgreater\s+is\s+he\s+(?:that|who)\s+is\s+in\s+(?:you|me|us)\b/i, book: '1 John', chapter: 4, verse: 4, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bmy\s+grace\s+is\s+sufficient\s+for\s+(?:thee|you|me|us)\b/i, book: '2 Corinthians', chapter: 12, verse: 9, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bbe\s+still\s+and\s+know\s+that\s+i\s+am\s+god\b/i, book: 'Psalms', chapter: 46, verse: 10, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bthe\s+lord\s+(?:shall|will)\s+fight\s+for\s+(?:you|us|me)\b/i, book: 'Exodus', chapter: 14, verse: 14, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bwe\s+walk\s+by\s+faith\s*,?\s*(?:and\s+)?not\s+by\s+sight\b/i, book: '2 Corinthians', chapter: 5, verse: 7, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bif\s+(?:any\s+man|anyone)\s+(?:be|is)\s+in\s+christ\s*,?\s*(?:he\s+is\s+)?a\s+new\s+(?:creature|creation)\b/i, book: '2 Corinthians', chapter: 5, verse: 17, score: 0.98, kw: 5, verbatim: true },
      { pattern: /\bi\s+will\s+never\s+leave\s+(?:thee|you)\s*,?\s*nor\s+forsake\b/i, book: 'Hebrews', chapter: 13, verse: 5, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bwith\s+god\s+all\s+things\s+are\s+possible\b/i, book: 'Matthew', chapter: 19, verse: 26, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bnothing\s+(?:is|shall\s+be)\s+impossible\s+with\s+god\b/i, book: 'Luke', chapter: 1, verse: 37, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bfor\s+where\s+(?:two|2)\s+or\s+(?:three|3)\s+are\s+gathered\b/i, book: 'Matthew', chapter: 18, verse: 20, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bgreat\s+is\s+(?:thy|your)\s+faithfulness\b/i, book: 'Lamentations', chapter: 3, verse: 23, score: 0.97, kw: 3, verbatim: true },
      { pattern: /\bholy\s+holy\s+holy\s*,?\s*lord\s+god\s+almighty\b/i, book: 'Revelation', chapter: 4, verse: 8, score: 0.97, kw: 4, verbatim: true },
      { pattern: /\blamb\s+(?:of\s+god\s+)?(?:that\s+was\s+|who\s+was\s+)?slain\s+from\s+the\s+foundation\b/i, book: 'Revelation', chapter: 13, verse: 8, score: 0.95, kw: 4, verbatim: true },
      { pattern: /\blamb\s+of\s+god\s+(?:which|who|that)\s+tak(?:eth|es)\s+away\s+the\s+sin\b/i, book: 'John', chapter: 1, verse: 29, score: 0.98, kw: 5, verbatim: true },
      { pattern: /\b(?:behold\s+the\s+fire\s+and\s+the\s+wood|see\s+the\s+wood\s*,?\s*(?:i\s+see\s+)?the\s+fire|see\s+the\s+fire\s*,?\s*(?:i\s+see\s+)?the\s+wood).{0,30}\bwhere\s+is\s+the\s+lamb\b/i, book: 'Genesis', chapter: 22, verse: 7, score: 0.89, kw: 4, verbatim: false },
      { pattern: /\bin\s+him\s+we\s+live\s+and\s+move\s+and\s+have\s+our\s+being\b/i, book: 'Acts', chapter: 17, verse: 28, score: 0.99, kw: 5, verbatim: true },
      { pattern: /\bask\s+and\s+it\s+(?:shall|will)\s+be\s+given\b/i, book: 'Matthew', chapter: 7, verse: 7, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bseek\s+(?:ye\s+)?first\s+the\s+kingdom\s+of\s+god\b/i, book: 'Matthew', chapter: 6, verse: 33, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bcome\s+(?:unto|to)\s+me\s*,?\s*all\s+(?:ye|you)\s+(?:that|who)\s+(?:labour|labor|are\s+weary)\b/i, book: 'Matthew', chapter: 11, verse: 28, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bthis\s+is\s+the\s+day\s+(?:which\s+|that\s+)?(?:the\s+)?lord\s+(?:hath|has)\s+made\b/i, book: 'Psalms', chapter: 118, verse: 24, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bthe\s+joy\s+of\s+the\s+lord\s+is\s+(?:your|my|our)\s+strength\b/i, book: 'Nehemiah', chapter: 8, verse: 10, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bfor\s+where\s+your\s+treasure\s+is\b/i, book: 'Matthew', chapter: 6, verse: 21, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\b(?:whatsoever|whatever)\s+a\s+man\s+(?:soweth|sows)\b/i, book: 'Galatians', chapter: 6, verse: 7, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bdelight\s+(?:thyself|yourself)\s+(?:also\s+)?in\s+the\s+lord\b/i, book: 'Psalms', chapter: 37, verse: 4, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bthe\s+truth\s+(?:shall|will)\s+(?:make|set)\s+you\s+free\b/i, book: 'John', chapter: 8, verse: 32, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bfaith\s+without\s+works\s+is\s+dead\b/i, book: 'James', chapter: 2, verse: 26, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\ball\s+things\s+work\s+together\s+for\s+good\b/i, book: 'Romans', chapter: 8, verse: 28, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bthere\s+is\s+therefore\s+now\s+no\s+condemnation\b/i, book: 'Romans', chapter: 8, verse: 1, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\b(?:be\s+)?transformed\s+by\s+the\s+renewing\s+of\s+your\s+mind\b/i, book: 'Romans', chapter: 12, verse: 2, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\b(?:the\s+)?wages\s+of\s+sin\s+is\s+death\b/i, book: 'Romans', chapter: 6, verse: 23, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\ball\s+have\s+sinned\s+and\s+(?:come|fall)\s+short\b/i, book: 'Romans', chapter: 3, verse: 23, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bi\s+am\s+the\s+way\s*,?\s*the\s+truth\s*,?\s*and\s+the\s+life\b/i, book: 'John', chapter: 14, verse: 6, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\blet\s+not\s+your\s+heart\s+be\s+troubled\b/i, book: 'John', chapter: 14, verse: 1, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bi\s+am\s+the\s+resurrection\s+and\s+the\s+life\b/i, book: 'John', chapter: 11, verse: 25, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bin\s+the\s+beginning\s+was\s+the\s+word\b/i, book: 'John', chapter: 1, verse: 1, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bin\s+the\s+beginning\s+god\s+created\b/i, book: 'Genesis', chapter: 1, verse: 1, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\brejoice\s+in\s+the\s+lord\s+always\b/i, book: 'Philippians', chapter: 4, verse: 4, score: 0.97, kw: 3, verbatim: true },
      { pattern: /\bpray\s+without\s+ceasing\b/i, book: '1 Thessalonians', chapter: 5, verse: 17, score: 0.97, kw: 3, verbatim: true },
      { pattern: /\bin\s+everything\s+give\s+thanks\b/i, book: '1 Thessalonians', chapter: 5, verse: 18, score: 0.97, kw: 3, verbatim: true },
      { pattern: /\blet\s+there\s+be\s+light\b/i, book: 'Genesis', chapter: 1, verse: 3, score: 0.96, kw: 3, verbatim: true },
      { pattern: /\bi\s+am\s+that\s+i\s+am\b/i, book: 'Exodus', chapter: 3, verse: 14, score: 0.96, kw: 3, verbatim: true },
      { pattern: /\bgod\s+is\s+our\s+refuge\s+and\s+strength\b/i, book: 'Psalms', chapter: 46, verse: 1, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bthe\s+lord\s+is\s+my\s+light\s+and\s+my\s+salvation\b/i, book: 'Psalms', chapter: 27, verse: 1, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bcreate\s+in\s+me\s+a\s+clean\s+heart\b/i, book: 'Psalms', chapter: 51, verse: 10, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\b(?:thy|your)\s+word\s+is\s+a\s+lamp\s+(?:unto|to)\s+my\s+feet\b/i, book: 'Psalms', chapter: 119, verse: 105, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bweeping\s+may\s+(?:endure|stay|last)\s+for\s+a\s+night\b/i, book: 'Psalms', chapter: 30, verse: 5, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\btrust\s+in\s+the\s+lord\s+with\s+all\s+(?:thine|your)\s+heart\b/i, book: 'Proverbs', chapter: 3, verse: 5, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bfor\s+i\s+know\s+the\s+(?:thoughts|plans)\s+(?:that\s+)?i\s+(?:think|have)\s+(?:toward|for)\s+you\b/i, book: 'Jeremiah', chapter: 29, verse: 11, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\b(?:they|those)\s+(?:that|who)\s+wait\s+(?:upon|on)\s+the\s+lord\s+shall\s+renew\b/i, book: 'Isaiah', chapter: 40, verse: 31, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bif\s+my\s+people\s*,?\s*(?:which|who)\s+are\s+called\s+by\s+my\s+name\b/i, book: '2 Chronicles', chapter: 7, verse: 14, score: 0.99, kw: 5, verbatim: true },
      { pattern: /\bfor\s+by\s+grace\s+(?:are\s+ye|you\s+have\s+been)\s+saved\s+through\s+faith\b/i, book: 'Ephesians', chapter: 2, verse: 8, score: 0.99, kw: 5, verbatim: true },
      { pattern: /\bgod\s+(?:hath|has)\s+not\s+given\s+us\s+(?:the|a)\s+spirit\s+of\s+fear\b/i, book: '2 Timothy', chapter: 1, verse: 7, score: 0.99, kw: 5, verbatim: true },
      { pattern: /\bnow\s+faith\s+is\s+(?:the\s+)?(?:substance|confidence|assurance)\s+of\s+things\s+hoped\s+for\b/i, book: 'Hebrews', chapter: 11, verse: 1, score: 0.99, kw: 5, verbatim: true },
      { pattern: /\bfor\s+the\s+word\s+of\s+god\s+is\s+(?:quick|living|alive)\s+and\s+(?:powerful|active)\b/i, book: 'Hebrews', chapter: 4, verse: 12, score: 0.98, kw: 5, verbatim: true },
      { pattern: /\bmore\s+than\s+conquerors\s+through\s+him\b/i, book: 'Romans', chapter: 8, verse: 37, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bfear\s+(?:thou\s+)?not\s*,?\s*for\s+i\s+am\s+with\s+(?:thee|you)\b|\bbe\s+not\s+dismayed\s*,?\s*for\s+i\s+am\s+(?:thy|your)\s+god\b/i, book: 'Isaiah', chapter: 41, verse: 10, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bbe\s+strong\s+and\s+(?:of\s+(?:a\s+)?good\s+courage|courageous)\b/i, book: 'Joshua', chapter: 1, verse: 9, score: 0.97, kw: 4, verbatim: true },
      { pattern: /\b(?:love\s+is\s+patient\s*,?\s*love\s+is\s+kind|charity\s+suffereth\s+long)\b/i, book: '1 Corinthians', chapter: 13, verse: 4, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bthe\s+thief\s+(?:cometh|comes)\s+(?:not\s*,?\s*but|only)\s+(?:for\s+)?to\s+steal\b/i, book: 'John', chapter: 10, verse: 10, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bhe\s+(?:that|who)\s+(?:dwelleth|dwells)\s+in\s+the\s+secret\s+place\b/i, book: 'Psalms', chapter: 91, verse: 1, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bi\s+will\s+lift\s+up\s+(?:mine|my)\s+eyes\s+(?:unto|to)\s+the\s+hills\b/i, book: 'Psalms', chapter: 121, verse: 1, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bthe\s+name\s+of\s+the\s+lord\s+is\s+a\s+strong\s+tower\b/i, book: 'Proverbs', chapter: 18, verse: 10, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\bcasting\s+all\s+your\s+(?:care|anxieties|anxiety)\s+(?:upon|on)\s+him\b/i, book: '1 Peter', chapter: 5, verse: 7, score: 0.98, kw: 4, verbatim: true },
      { pattern: /\bcall\s+(?:unto|to)\s+me\s+and\s+i\s+will\s+answer\s+(?:thee|you)\b/i, book: 'Jeremiah', chapter: 33, verse: 3, score: 0.99, kw: 4, verbatim: true },
      { pattern: /\ball\s+(?:the\s+)?promises\s+of\s+god\s+in\s+him\s+(?:are|our)\s+(?:yea|yes|year)\b/i, book: '2 Corinthians', chapter: 1, verse: 20, score: 0.96, kw: 5, verbatim: true },
      { pattern: /\b(?:sundry|sunday)\s+times\s+and\s+in\s+divers(?:e)?\s+manners\b/i, book: 'Hebrews', chapter: 1, verse: 1, score: 0.96, kw: 5, verbatim: true },
      { pattern: /\bfor\s+by\s+it\s+the\s+(?:elders|others)\s+(?:obtained|of\s+team)\s+(?:a\s+)?good\s+report\b/i, book: 'Hebrews', chapter: 11, verse: 2, score: 0.94, kw: 4, verbatim: true },
    ];

    const canonicalHits: BibleQuoteMatch[] = [];
    for (const rule of canonicalPhraseRules) {
      if (rule.pattern.test(rawQuery)) {
        const rec =
          this.lookupVerse(rule.book, rule.chapter, rule.verse, preferredTranslation) ||
          this.lookupVerse(rule.book, rule.chapter, rule.verse, 'KJV') ||
          this.lookupVerse(rule.book, rule.chapter, rule.verse, 'BSB');
        if (rec) {
          canonicalHits.push({
            ...rec,
            score: rule.score,
            textualSimilarity: rule.score,
            matchedKeywords: rule.kw,
            matchType: rule.verbatim ? 'verbatim_quote' : 'paraphrase_quote',
            reason: rule.verbatim ? 'Exact canonical Bible phrase' : 'Recognized canonical paraphrase',
          });
        }
      }
    }

    const isFamousShortPhrase =
      canonicalHits.length > 0 ||
      /\b(?:jesus\s+wept|be\s+still\s+and\s+know|my\s+shep(?:her|ar|er)d|no\s+wea?pons?\s+formed|so\s+loved\s+the\s+world|love\s+is\s+patient|charity\s+suffereth|all\s+things\s+work\s+together|greater\s+is\s+he|faith\s+without\s+works|pray\s+without\s+ceasing|iron\s+sharpen(?:s|eth)?\s+iron|do\s+all\s+things\s+through\s+christ|green\s+pastures|still\s+waters|valley\s+of\s+the\s+shadow|fear\s+no\s+evil|cup\s+(?:runneth\s+over|overflows)|goodness\s+and\s+mercy|mustard\s+seed|armor\s+of\s+god|armour\s+of\s+god|secret\s+place|shadow\s+of\s+the\s+almighty|fearfully\s+and\s+wonderfully|new\s+creat(?:ion|ure)|living\s+sacrifice|renewing\s+of\s+your\s+mind|no\s+condemnation|more\s+than\s+conquerors|lamp\s+unto\s+my\s+feet|lamp\s+to\s+my\s+feet|weeping\s+may\s+endure|joy\s+(?:cometh|comes)\s+in\s+the\s+morning|joy\s+of\s+the\s+lord|clean\s+heart|broken\s+heart|still\s+small\s+voice|strong\s+and\s+courageous|battle\s+is\s+the\s+lord|battle\s+belongs\s+to|silver\s+and\s+gold|every\s+knee\s+shall\s+bow|cheerful\s+giver|windows\s+of\s+heaven|two\s+or\s+three\s+are\s+gathered|draw\s+near\s+to\s+god|resist\s+the\s+devil|bread\s+of\s+life|light\s+of\s+the\s+world|salt\s+of\s+the\s+earth|way\s+the\s+truth|truth\s+shall\s+set\s+you\s+free|truth\s+will\s+set\s+you\s+free|by\s+his\s+stripes|wages\s+of\s+sin|alpha\s+and\s+(?:the\s+)?omega|spirit\s+of\s+fear|sound\s+mind|two[-\s]edged\s+sword|wings\s+(?:like|as)\s+eagles|abundant\s+life|steal\s+kill\s+and\s+destroy|narrow\s+(?:gate|way)|born\s+again|lift\s+(?:up\s+)?my\s+eyes|thousand\s+shall\s+fall|nothing\s+(?:is|shall\s+be)\s+impossible|peace\s+(?:that|which)\s+(?:passeth|passes|surpasses|transcends)|seek\s+(?:ye\s+)?first\s+the\s+kingdom|(?:be\s+)?anxious\s+(?:for|about)\s+(?:nothing|anything)|if\s+god\s+(?:be|is)\s+for\s+us|great\s+is\s+(?:thy|your)\s+faithfulness|holy\s+holy\s+holy|do\s+not\s+worry\s+about|cast\s+(?:all\s+)?your\s+(?:care|cares|anxiet)|slain\s+from\s+the\s+foundation|where\s+is\s+the\s+lamb)\b/i.test(
        rawQuery
      );

    // Avoid surfacing Bible suggestions on casual everyday greetings or church logistics chatter
    if (
      strictLive &&
      !isFamousShortPhrase &&
      (/^(?:good\s+(?:morning|afternoon|evening)|hello|hi\s+everyone|welcome\s+(?:everyone|to|back)|thank\s+you(?:\s+very\s+much|\s+jesus|\s+lord)?|how\s+are\s+you|please\s+(?:be\s+seated|sit\s+down|stand\s+up)|clap\s+your\s+hands|hallelujah|praise\s+the\s+lord|god\s+bless\s+you|amen|check\s+one\s+two|testing\s+testing)[\s.!?,]*$/i.test(
        rawQuery
      ) ||
        /\b(?:parking\s+lot|sound\s+check|microphones?|restrooms?|washrooms?|air\s+condition(?:ing|er)?|turn\s+off\s+your\s+phones?|phones?\s+on\s+silent|happy\s+birthday|camera\s+\d|livestream|live\s+stream|zoom\s+link|wi-?fi\s+password|projection\s+team|media\s+team|can\s+you\s+hear\s+me|ushers?\s+please)\b/i.test(
          rawQuery
        ))
    ) {
      return [];
    }

    const cleanSegmentText = (seg: string): string =>
      seg
        .toLowerCase()
        .replace(
          /\b(?:the\s+bible\s+(?:says|tells\s+us|reminds\s+us|declares|promises|teaches)|scripture\s+(?:says|tells\s+us|reminds\s+us|declares)|(?:the\s+)?word\s+(?:of\s+god\s+)?(?:says|tells\s+us|reminds\s+us|declares)|as\s+it\s+is\s+written|jesus\s+said|god\s+said|paul\s+said|david\s+said|solomon\s+said|the\s+psalmist\s+(?:said|says)|the\s+apostle\s+(?:said|says)|remember\s+(?:that|the\s+verse|what)|you\s+know\s+that\s+verse|and\s+the\s+bible|church|brethren|beloved)\b/gi,
          ' '
        )
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const fullCleaned = cleanSegmentText(rawQuery);
    if (!fullCleaned && canonicalHits.length === 0) return [];

    // Build candidate segments: full utterance + trailing windows FIRST + clauses + sliding sub-windows.
    // Prioritizing trailing windows guarantees newly spoken quotes at the end of long sentences are NEVER dropped!
    const segmentSet = new Set<string>();
    if (fullCleaned) segmentSet.add(fullCleaned);

    const rawWordCount = fullCleaned ? fullCleaned.split(' ').length : 0;
    if (rawWordCount >= 8) {
      const allWords = fullCleaned.split(' ');
      if (rawWordCount >= 11) {
        // Always prioritize the trailing 9 and 14 words (newest spoken quote/paraphrase)
        segmentSet.add(allWords.slice(-9).join(' '));
        if (rawWordCount >= 15) {
          segmentSet.add(allWords.slice(-14).join(' '));
        }
      }
      const clauseParts = rawQuery
        .split(/[.?!;:\u2014"]+/g)
        .map((c) => cleanSegmentText(c))
        .filter((c) => c.split(' ').length >= 4);
      // Scan clauses from newest to oldest
      for (let i = clauseParts.length - 1; i >= 0; i--) {
        segmentSet.add(clauseParts[i]);
      }
      // Pair adjacent short clauses (e.g. "I see the wood, I see the fire. Where is the lamb?")
      for (let i = clauseParts.length - 2; i >= 0; i--) {
        const joined = `${clauseParts[i]} ${clauseParts[i + 1]}`.trim();
        const wc = joined.split(' ').length;
        if (wc >= 5 && wc <= 16) segmentSet.add(joined);
      }
      // Scan sliding 9-word windows from the newest end backward across ANY long utterance (>=12 words)
      if (rawWordCount >= 12) {
        for (let start = Math.max(0, allWords.length - 9); start >= 0; start -= 4) {
          segmentSet.add(allWords.slice(start, start + 9).join(' '));
          if (segmentSet.size >= 14) break;
        }
      }
    }

    const segments = Array.from(segmentSet).slice(0, 14);

    this.ensureQuoteIndex();
    const totalDocs = Math.max(1, this.quoteEntries.length);

    const canonicalPrioritySet = new Set([
      'Matthew|17|20', 'Matthew|6|33', 'Matthew|7|7', 'Matthew|18|20', 'Matthew|19|26',
      'Matthew|11|28', 'Matthew|28|19', 'Matthew|5|14', 'Matthew|6|21',
      'John|3|16', 'John|1|1', 'John|1|29', 'John|8|32', 'John|10|10', 'John|11|25', 'John|14|1', 'John|14|6', 'John|15|5',
      'Psalms|23|1', 'Psalms|23|2', 'Psalms|23|4', 'Psalms|23|6', 'Psalms|27|1', 'Psalms|30|5',
      'Psalms|37|4', 'Psalms|46|1', 'Psalms|46|10', 'Psalms|51|10', 'Psalms|91|1', 'Psalms|118|24', 'Psalms|119|105', 'Psalms|121|1',
      'Proverbs|3|5', 'Proverbs|18|10', 'Proverbs|22|6',
      'Isaiah|40|31', 'Isaiah|41|10', 'Isaiah|53|5', 'Isaiah|54|17',
      'Jeremiah|29|11', 'Jeremiah|33|3', 'Lamentations|3|23', 'Genesis|1|1', 'Genesis|22|7', 'Joshua|1|9', 'Nehemiah|8|10',
      '2 Chronicles|7|14',
      'Romans|3|23', 'Romans|6|23', 'Romans|8|1', 'Romans|8|28', 'Romans|8|31', 'Romans|8|37', 'Romans|12|2',
      '1 Corinthians|13|4', '2 Corinthians|5|7', '2 Corinthians|5|17', '2 Corinthians|12|9',
      'Ephesians|2|8', 'Ephesians|6|12', 'Philippians|4|4', 'Philippians|4|6', 'Philippians|4|7', 'Philippians|4|13',
      '2 Timothy|1|7', 'Hebrews|4|12', 'Hebrews|11|1', 'Hebrews|13|5', 'James|1|5', 'James|2|26', '1 John|4|4',
      'Revelation|4|8', 'Revelation|13|8',
    ]);

    const bestByDocIdx = new Map<
      number,
      { entry: QuoteIndexEntry; score: number; rawScore: number; matchedKeywords: number; verbatim: boolean }
    >();

    const evaluateSegment = (segCleaned: string, isSubSegment: boolean) => {
      const normalizedQuoteText = segCleaned
        .replace(/\bevery\s+thing\b/g, 'everything')
        .replace(/\bno\s+thing\b/g, 'nothing')
        .replace(/\b(?:do\s+not|dont|never|not)\s+(\w+\s+){0,2}anything\b/g, (full) => `${full} nothing`);

      const rawWords = normalizedQuoteText.split(' ').filter(Boolean);
      const conceptGroups: string[][] = [];
      const seenPrimary = new Set<string>();
      for (const w of rawWords) {
        const grp = expandTokenToConceptGroup(w);
        if (grp.length > 0 && !seenPrimary.has(grp[0])) {
          seenPrimary.add(grp[0]);
          conceptGroups.push(grp);
        }
      }

      if (!strictLive && conceptGroups.length === 0) return;
      if (strictLive && conceptGroups.length < 2 && !isFamousShortPhrase) return;
      if (isSubSegment && conceptGroups.length < 3) return;

      const candidateConceptHits = new Map<number, number>();
      let indexedConceptCount = 0;
      for (const grp of conceptGroups) {
        const hitDocsForGroup = new Set<number>();
        let groupIndexed = false;
        for (const tok of grp) {
          const postings = this.quotePostings.get(tok);
          if (!postings) continue;
          groupIndexed = true;
          for (let i = 0; i < postings.length; i++) {
            hitDocsForGroup.add(postings[i]);
          }
        }
        if (!groupIndexed) {
          for (const tok of grp) {
            if (tok.length < 5) continue;
            const pk = phoneticFoldToken(tok);
            const pPostings = pk.length >= 4 ? this.quotePhoneticPostings.get(pk) : undefined;
            if (!pPostings) continue;
            groupIndexed = true;
            for (let i = 0; i < pPostings.length; i++) {
              hitDocsForGroup.add(pPostings[i]);
            }
          }
        }
        if (groupIndexed) indexedConceptCount++;
        for (const docIdx of hitDocsForGroup) {
          candidateConceptHits.set(docIdx, (candidateConceptHits.get(docIdx) || 0) + 1);
        }
      }

      let totalQueryIdf = 0;
      const groupIdfs = conceptGroups.map((grp) => {
        let bestDf = totalDocs;
        for (const tok of grp) {
          const d = this.quoteDf.get(tok);
          if (d && d < bestDf) bestDf = d;
        }
        const idf = Math.log(totalDocs / (1 + bestDf));
        totalQueryIdf += idf;
        return idf;
      });

      const allowTwoConceptLive =
        isFamousShortPhrase || (indexedConceptCount >= 2 && totalQueryIdf >= 11.0);
      if (strictLive && conceptGroups.length === 2 && !allowTwoConceptLive) return;

      const minCandidateHits =
        indexedConceptCount >= 5
          ? 3
          : indexedConceptCount >= 2
          ? 2
          : 1;

      const queryBigrams: string[] = [];
      for (let i = 0; i < conceptGroups.length - 1; i++) {
        for (const a of conceptGroups[i].slice(0, 2)) {
          for (const b of conceptGroups[i + 1].slice(0, 2)) {
            queryBigrams.push(`${a}|${b}`);
          }
        }
      }

      const cleanedWords = segCleaned.split(' ').filter(Boolean);
      const embeddedWindows: string[] = [];
      if (cleanedWords.length >= 6) {
        const winSize = cleanedWords.length >= 10 ? 7 : 5;
        const minChars = winSize === 7 ? 30 : 22;
        for (let i = 0; i <= cleanedWords.length - winSize; i++) {
          const w = cleanedWords.slice(i, i + winSize).join(' ');
          if (w.length >= minChars) embeddedWindows.push(w);
        }
      }

      for (const [docIdx, postingHits] of candidateConceptHits.entries()) {
        if (postingHits < minCandidateHits) continue;
        const entry = this.quoteEntries[docIdx];

        let matchedCount = 0;
        let matchedIdf = 0;
        for (let g = 0; g < conceptGroups.length; g++) {
          const grp = conceptGroups[g];
          if (grp.some((tok) => entry.tokenSet.has(tok))) {
            matchedCount++;
            matchedIdf += groupIdfs[g];
          } else if (postingHits >= 2) {
            const hitPhonetic = grp.some((tok) => {
              if (tok.length < 5) return false;
              const pk = phoneticFoldToken(tok);
              for (const et of entry.tokenSet) {
                if (et.length < 5) continue;
                if (pk.length >= 4 && phoneticFoldToken(et) === pk) return true;
                if (isFuzzyTokenMatch(tok, et)) return true;
              }
              return false;
            });
            if (hitPhonetic) {
              matchedCount++;
              matchedIdf += groupIdfs[g] * 0.85;
            }
          }
        }

        if (strictLive) {
          const minReq =
            isFamousShortPhrase || (conceptGroups.length === 2 && allowTwoConceptLive)
              ? 2
              : conceptGroups.length >= 6
              ? 4
              : 3;
          if (matchedCount < minReq) continue;
        }

        let bigramHits = 0;
        for (const bg of queryBigrams) {
          if (entry.bigrams.has(bg)) bigramHits++;
        }

        const variants =
          entry.variantsLower.length > 0
            ? entry.variantsLower
            : [entry.kjvLower, entry.bsbLower].filter(Boolean);
        const fullExact =
          ((segCleaned.length >= 16 && cleanedWords.length >= 4) ||
            (isFamousShortPhrase && segCleaned.length >= 10)) &&
          variants.some((v) => v.includes(segCleaned));
        const embeddedExact =
          embeddedWindows.length > 0 &&
          embeddedWindows.some((win) => variants.some((v) => v.includes(win)));
        const exactSubstring = fullExact || embeddedExact;

        const conceptCoverage = matchedCount / Math.max(1, conceptGroups.length);
        const idfCoverage = totalQueryIdf > 0 ? matchedIdf / totalQueryIdf : conceptCoverage;
        const bigramRatio =
          conceptGroups.length > 1
            ? Math.min(1, bigramHits / Math.max(1, conceptGroups.length - 1))
            : 0;

        // Reject everyday non-biblical preaching sentences that merely share 3 generic words
        if (strictLive && !isFamousShortPhrase && !exactSubstring) {
          if (matchedIdf < 9.2) continue;
          if (conceptGroups.length >= 5 && conceptCoverage < 0.52) continue;
          if (bigramHits === 0 && matchedCount < 4 && matchedIdf < 12.0) continue;
        }

        const queryStems = conceptGroups.map((g) => g[0]);
        let bestExactDice = 0;
        let bestOrderRatio = 0;
        for (let vi = 0; vi < variants.length; vi++) {
          const vWords = variants[vi].split(' ').filter(Boolean);
          const { wordDice } = computeWindowWordingScore(cleanedWords, vWords);
          if (wordDice > bestExactDice) bestExactDice = wordDice;
          if (bestOrderRatio < 1) {
            const vStems = vWords.map((w) => stemBibleToken(w)).filter((w) => w.length >= 3);
            const ord = computeOrderedStemRatio(queryStems, vStems);
            if (ord > bestOrderRatio) bestOrderRatio = ord;
          }
        }

        // Precision guard: require either bigram proximity, strong ordered sequence, or exact wording overlap
        if (
          strictLive &&
          !isFamousShortPhrase &&
          !exactSubstring &&
          bigramHits === 0 &&
          bestOrderRatio < 0.62 &&
          bestExactDice < 0.35
        ) {
          continue;
        }

        const verseCoverageBonus = Math.min(
          0.1,
          (matchedCount / Math.max(6, entry.tokenSet.size)) * 0.22
        );

        let score =
          conceptCoverage * 0.36 +
          idfCoverage * 0.24 +
          bigramRatio * 0.16 +
          bestOrderRatio * 0.14 +
          bestExactDice * 0.1 +
          verseCoverageBonus * 0.4;

        if (exactSubstring && (matchedCount >= 3 || isFamousShortPhrase)) {
          score = Math.max(score, 0.92);
        }

        if (strictLive && conceptGroups.length <= 4 && bigramHits === 0 && !exactSubstring) {
          if (idfCoverage < 0.75) score *= 0.8;
        }

        const isCanonical = canonicalPrioritySet.has(`${entry.book}|${entry.chapter}|${entry.verse}`);
        const isVerbatim =
          fullExact ||
          (embeddedExact && (cleanedWords.length <= 9 || bestExactDice >= 0.72)) ||
          (cleanedWords.length >= 5 &&
            conceptCoverage >= 0.8 &&
            bigramRatio >= 0.55 &&
            bestExactDice >= 0.65) ||
          (cleanedWords.length >= 6 &&
            matchedCount >= 4 &&
            conceptCoverage >= 0.75 &&
            bestOrderRatio >= 0.8 &&
            bestExactDice >= 0.58);
        const rawScore = score + (exactSubstring ? 0.15 : 0) + (isCanonical ? 0.025 : 0);
        const clamped = Math.min(0.99, Number(score.toFixed(2)));
        const minThreshold = strictLive ? (isSubSegment ? 0.64 : 0.56) : 0.36;
        if (clamped >= minThreshold) {
          const prev = bestByDocIdx.get(docIdx);
          if (!prev || rawScore > prev.rawScore) {
            bestByDocIdx.set(docIdx, {
              entry,
              score: clamped,
              rawScore,
              matchedKeywords: matchedCount,
              verbatim: isVerbatim,
            });
          }
        }
      }
    };

    // Always evaluate the full utterance; only scan sub-clauses/windows when no high-confidence canonical hit was already found
    const maxSegmentsToScan = canonicalHits.length > 0 && canonicalHits[0].score >= 0.88 ? 1 : segments.length;
    for (let sIdx = 0; sIdx < maxSegmentsToScan; sIdx++) {
      evaluateSegment(segments[sIdx], sIdx > 0);
    }

    const scored = Array.from(bestByDocIdx.values());
    scored.sort(
      (a, b) =>
        (b.verbatim ? 1 : 0) - (a.verbatim ? 1 : 0) ||
        b.rawScore - a.rawScore ||
        b.matchedKeywords - a.matchedKeywords
    );

    const results: BibleQuoteMatch[] = [];
    const seenRefs = new Set<string>();
    for (const hit of canonicalHits) {
      const refKey = `${hit.book}|${hit.chapter}|${hit.verse}`;
      if (seenRefs.has(refKey)) continue;
      seenRefs.add(refKey);
      results.push(hit);
      if (results.length >= limit) break;
    }

    const prefUpper = (preferredTranslation || 'KJV').toUpperCase();
    const installedTranslations = this.getTranslations();
    const extraVerificationTranslations = installedTranslations.filter(
      (code) =>
        code.toUpperCase() === prefUpper ||
        ['AMP', 'MSG', 'NASB', 'RSV', 'CSB', 'NLT', 'NIV', 'ESV', 'NKJV'].includes(code.toUpperCase())
    );

    for (const item of scored) {
      if (results.length >= limit) break;
      const refKey = `${item.entry.book}|${item.entry.chapter}|${item.entry.verse}`;
      if (seenRefs.has(refKey)) continue;
      const rec =
        this.lookupVerse(item.entry.book, item.entry.chapter, item.entry.verse, preferredTranslation) ||
        this.lookupVerse(item.entry.book, item.entry.chapter, item.entry.verse, 'KJV') ||
        this.lookupVerse(item.entry.book, item.entry.chapter, item.entry.verse, 'BSB');
      if (rec) {
        let finalScore = item.score;
        let finalVerbatim = item.verbatim;
        // Verify candidate wording across the active translation and all installed modern/amplified
        // translations (NIV, NLT, NKJV, ESV, AMP, MSG, NASB, RSV, etc.) ONLY when >= 3 keywords matched
        // (or a recognized famous phrase) so short 2-word generic fragments never inflate to 85-90%!
        if (item.matchedKeywords >= 3 || isFamousShortPhrase) {
          for (const transCode of extraVerificationTranslations) {
            const altSim = this.computeVerseSimilarity(
              rawQuery,
              rec.book,
              rec.chapter,
              rec.verse,
              transCode
            );
            if (altSim > finalScore) {
              finalScore = altSim;
              if (altSim >= 0.78 && item.matchedKeywords >= 3) finalVerbatim = true;
            }
          }
        }
        seenRefs.add(refKey);
        results.push({
          ...rec,
          score: finalScore,
          textualSimilarity: finalScore,
          matchedKeywords: item.matchedKeywords,
          matchType: finalVerbatim ? 'verbatim_quote' : 'paraphrase_quote',
          reason: finalVerbatim
            ? `Verbatim match (${Math.round(finalScore * 100)}%, ${item.matchedKeywords} keywords)`
            : `Fuzzy/phonetic paraphrase (${Math.round(finalScore * 100)}%, ${item.matchedKeywords} keywords)`,
        });
      }
    }

    return results;
  }

  /**
   * Always-on Scriptural Radar (sub-12ms): finds the closest thematic / partial-keyword Bible
   * suggestions for any ongoing preaching or speech utterance — including scores below 40%
   * (e.g., 14%–66%) — strictly capped below 0.69 so radar hits NEVER trigger the 70–100% auto-live gate.
   */
  findScripturalRadarSuggestions(
    rawQuery: string,
    preferredTranslation = 'KJV',
    limit = 3,
    excludeRefs?: Set<string>
  ): BibleQuoteMatch[] {
    const cleaned = (rawQuery || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s']/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const rawWords = cleaned.split(' ').filter((w) => w.length >= 3);
    if (rawWords.length < 2) return [];

    this.ensureQuoteIndex();
    if (this.quoteEntries.length === 0) return [];

    const totalDocs = Math.max(1, this.quoteEntries.length);
    const seenStems = new Set<string>();
    const queryTerms: Array<{ stems: string[]; idf: number }> = [];

    for (const w of rawWords) {
      if (QUOTE_STOP_WORDS.has(w)) continue;
      const base = stemBibleToken(w);
      if (base.length < 3 || seenStems.has(base)) continue;
      seenStems.add(base);
      const syns = QUOTE_SYNONYM_MAP[w] || [];
      const group = Array.from(new Set([base, ...syns])).filter((t) => t.length >= 3);
      let bestDf = totalDocs;
      for (const tok of group) {
        const p = this.quotePostings.get(tok);
        if (p && p.length < bestDf) bestDf = p.length;
      }
      if (bestDf >= totalDocs) continue;
      const idf = Math.log((totalDocs + 1) / (bestDf + 1)) + 1;
      queryTerms.push({ stems: group, idf });
    }

    if (queryTerms.length === 0) return [];
    // Prioritize highest-IDF (most distinctive) spoken terms so scanning stays under 10ms
    queryTerms.sort((a, b) => b.idf - a.idf);
    const activeTerms = queryTerms.slice(0, 8);
    const totalIdf = activeTerms.reduce((acc, t) => acc + t.idf, 0);

    const docScoreMap = new Map<number, { hits: number; idfSum: number }>();
    for (const term of activeTerms) {
      const seenDoc = new Set<number>();
      for (const tok of term.stems) {
        const postings = this.quotePostings.get(tok);
        if (!postings || postings.length > 6500) continue;
        for (let i = 0; i < postings.length; i++) {
          const docIdx = postings[i];
          if (seenDoc.has(docIdx)) continue;
          seenDoc.add(docIdx);
          const cur = docScoreMap.get(docIdx);
          if (cur) {
            cur.hits += 1;
            cur.idfSum += term.idf;
          } else {
            docScoreMap.set(docIdx, { hits: 1, idfSum: term.idf });
          }
        }
      }
    }

    if (docScoreMap.size === 0) return [];
    const minHits = activeTerms.length >= 3 ? 2 : 1;
    const candidates: Array<{ docIdx: number; score: number; hits: number; rank: number }> = [];

    for (const [docIdx, stat] of docScoreMap.entries()) {
      if (stat.hits < minHits) continue;
      const entry = this.quoteEntries[docIdx];
      const refKey = `${entry.book}|${entry.chapter}|${entry.verse}`;
      if (excludeRefs?.has(refKey)) continue;

      const coverage = stat.hits / Math.max(1, activeTerms.length);
      const idfRatio = totalIdf > 0 ? stat.idfSum / totalIdf : coverage;
      const verseFocus = Math.min(1, stat.hits / Math.max(5, entry.tokenSet.size));
      // Honest percentage calibrated below 0.68 so radar matches never auto-project live
      const rawScore = Math.min(0.66, Math.max(0.14, coverage * 0.42 + idfRatio * 0.34 + verseFocus * 0.18));
      const score = Number(rawScore.toFixed(2));
      const rank = rawScore + (stat.hits >= 3 ? 0.08 : 0);
      candidates.push({ docIdx, score, hits: stat.hits, rank });
    }

    if (candidates.length === 0) return [];
    candidates.sort((a, b) => b.rank - a.rank || b.hits - a.hits);

    const out: BibleQuoteMatch[] = [];
    const seen = new Set<string>(excludeRefs ? Array.from(excludeRefs) : []);
    for (const cand of candidates) {
      if (out.length >= limit) break;
      const entry = this.quoteEntries[cand.docIdx];
      const refKey = `${entry.book}|${entry.chapter}|${entry.verse}`;
      if (seen.has(refKey)) continue;
      const rec =
        this.lookupVerse(entry.book, entry.chapter, entry.verse, preferredTranslation) ||
        this.lookupVerse(entry.book, entry.chapter, entry.verse, 'KJV') ||
        this.lookupVerse(entry.book, entry.chapter, entry.verse, 'BSB');
      if (!rec) continue;
      seen.add(refKey);
      out.push({
        ...rec,
        score: cand.score,
        textualSimilarity: cand.score,
        matchedKeywords: cand.hits,
        matchType: 'paraphrase_quote',
        reason: `Scriptural radar (${Math.round(cand.score * 100)}%, ${cand.hits} keywords)`,
      });
    }
    return out;
  }

  async searchByTextOrPhraseAsync(
    query: string,
    translation = 'KJV',
    limit = 6
  ): Promise<Array<BibleVerseRecord & { score: number }>> {
    const trimmed = query.trim();

    // Explicit verse range e.g. "John 3:16-18" or "Psalms 23:1–6"
    const rangeMatch = trimmed.match(/^(.+?)\s+(\d{1,3})\s*:\s*(\d{1,3})\s*[-–—]\s*(\d{1,3})$/);
    if (rangeMatch) {
      const bookName = this.normalizeBook(rangeMatch[1].trim());
      const chap = Number(rangeMatch[2]);
      const vStart = Number(rangeMatch[3]);
      const vEnd = Number(rangeMatch[4]);
      if (bookName && chap >= 1 && vStart >= 1 && vEnd >= vStart) {
        const rangeOut: Array<BibleVerseRecord & { score: number }> = [];
        for (let v = vStart; v <= Math.min(vEnd, vStart + 50); v++) {
          const rec = await this.lookupVerseVerified(bookName, chap, v, translation);
          if (rec) rangeOut.push({ ...rec, score: 1.0 });
        }
        if (rangeOut.length > 0) return rangeOut;
      }
    }

    // Whole-chapter query e.g. "John 3" or "Psalms 23" (no verse number)
    const chapterOnlyMatch = trimmed.match(/^([1-3]?\s*[a-z][a-z\s.'-]+?)\s+(\d{1,3})$/i);
    if (chapterOnlyMatch) {
      const bookName = this.normalizeBook(chapterOnlyMatch[1].trim());
      const chap = Number(chapterOnlyMatch[2]);
      if (bookName && chap >= 1) {
        const structure = this.getBookChapterStructure(bookName, translation);
        const maxV = structure.chapters[chap - 1] || 0;
        if (maxV === 0) return [];
        const chapterVerses: Array<BibleVerseRecord & { score: number }> = [];
        for (let v = 1; v <= Math.min(maxV, 180); v++) {
          const rec = await this.lookupVerseVerified(bookName, chap, v, translation);
          if (rec) chapterVerses.push({ ...rec, score: 1.0 });
        }
        return chapterVerses;
      }
    }

    const parsed = this.parseSpokenReference(trimmed);
    if (parsed) {
      const direct = await this.lookupVerseVerified(
        parsed.book,
        parsed.chapter,
        parsed.verse,
        parsed.translation || translation
      );
      return direct ? [{ ...direct, score: 1.0 }] : [];
    }
    const bookOnly = this.normalizeBook(trimmed);
    if (bookOnly) {
      const opening: Array<BibleVerseRecord & { score: number }> = [];
      for (let v = 1; v <= Math.min(limit, 12); v++) {
        const rec = await this.lookupVerseVerified(bookOnly, 1, v, translation);
        if (rec) opening.push({ ...rec, score: 1.0 });
        else if (opening.length > 0) break;
      }
      return opening;
    }
    return this.searchByTextOrPhrase(query, translation, limit);
  }

  searchByTextOrPhrase(query: string, translation = 'KJV', limit = 6): Array<BibleVerseRecord & { score: number }> {
    const trimmed = query.trim();

    const rangeMatch = trimmed.match(/^(.+?)\s+(\d{1,3})\s*:\s*(\d{1,3})\s*[-–—]\s*(\d{1,3})$/);
    if (rangeMatch) {
      const bookName = this.normalizeBook(rangeMatch[1].trim());
      const chap = Number(rangeMatch[2]);
      const vStart = Number(rangeMatch[3]);
      const vEnd = Number(rangeMatch[4]);
      if (bookName && chap >= 1 && vStart >= 1 && vEnd >= vStart) {
        const rangeOut: Array<BibleVerseRecord & { score: number }> = [];
        for (let v = vStart; v <= Math.min(vEnd, vStart + 50); v++) {
          const rec = this.lookupVerse(bookName, chap, v, translation);
          if (rec) rangeOut.push({ ...rec, score: 1.0 });
        }
        return rangeOut;
      }
    }

    const chapterOnlyMatch = trimmed.match(/^([1-3]?\s*[a-z][a-z\s.'-]+?)\s+(\d{1,3})$/i);
    if (chapterOnlyMatch) {
      const bookName = this.normalizeBook(chapterOnlyMatch[1].trim());
      const chap = Number(chapterOnlyMatch[2]);
      if (bookName && chap >= 1) {
        const structure = this.getBookChapterStructure(bookName, translation);
        const maxV = structure.chapters[chap - 1] || 0;
        if (maxV === 0) return [];
        const chapterVerses: Array<BibleVerseRecord & { score: number }> = [];
        for (let v = 1; v <= Math.min(maxV, 180); v++) {
          const rec = this.lookupVerse(bookName, chap, v, translation);
          if (rec) chapterVerses.push({ ...rec, score: 1.0 });
        }
        return chapterVerses;
      }
    }

    const parsed = this.parseSpokenReference(trimmed);
    if (parsed) {
      const direct = this.lookupVerse(parsed.book, parsed.chapter, parsed.verse, parsed.translation || translation);
      return direct ? [{ ...direct, score: 1.0 }] : [];
    }
    const bookOnly = this.normalizeBook(trimmed);
    if (bookOnly) {
      const opening: Array<BibleVerseRecord & { score: number }> = [];
      for (let v = 1; v <= Math.min(limit, 12); v++) {
        const rec = this.lookupVerse(bookOnly, 1, v, translation);
        if (rec) opening.push({ ...rec, score: 1.0 });
        else if (opening.length > 0) break;
      }
      return opening;
    }

    const quoteMatches = this.findPossibleVersesFromQuote(query, translation, limit, {
      strictLiveMode: false,
    });
    if (quoteMatches.length > 0) {
      return quoteMatches;
    }

    const qTokens = query
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2);
    if (qTokens.length === 0) return [];

    const scored: Array<BibleVerseRecord & { score: number }> = [];
    const seenKeys = new Set<string>();
    const addCandidate = (v: BibleVerseRecord) => {
      const key = `${v.book}-${v.chapter}-${v.verse}`;
      if (seenKeys.has(key)) return;
      const lower = v.text.toLowerCase();
      let hits = 0;
      for (const tok of qTokens) {
        if (lower.includes(tok)) hits++;
      }
      if (hits > 0) {
        const score = Number((hits / Math.max(qTokens.length, 2)).toFixed(2));
        if (score >= 0.34) {
          seenKeys.add(key);
          scored.push({ ...v, score: Math.min(1, score) });
        }
      }
    };

    for (const v of this.verses) {
      if (translation && v.translation.toLowerCase() !== translation.toLowerCase()) continue;
      addCandidate(v);
    }

    // Also scan full offline/uploaded packs directly (for >2000-verse packs kept out of this.verses)
    if (translation && scored.length < limit) {
      const pack = this.getOfflinePack(translation);
      if (pack) {
        const canonicalTrans =
          BIBLE_TRANSLATION_CATALOG.find((c) => c.code.toLowerCase() === translation.toLowerCase())
            ?.code || translation;
        for (const [bName, chapters] of Object.entries(pack)) {
          for (const [cStr, versesObj] of Object.entries(chapters)) {
            for (const [vStr, text] of Object.entries(versesObj)) {
              const lower = text.toLowerCase();
              let hits = 0;
              for (const tok of qTokens) {
                if (lower.includes(tok)) hits++;
              }
              if (hits === 0) continue;
              const score = Number((hits / Math.max(qTokens.length, 2)).toFixed(2));
              if (score < 0.34) continue;
              const key = `${bName}-${cStr}-${vStr}`;
              if (seenKeys.has(key)) continue;
              seenKeys.add(key);
              scored.push({
                translation: canonicalTrans,
                book: bName,
                chapter: Number(cStr),
                verse: Number(vStr),
                text,
                score: Math.min(1, score),
              });
            }
          }
        }
      }
    }

    return scored.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  private decodeXmlEntities(raw: string): string {
    return raw
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
      .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\s+/g, ' ')
      .trim();
  }

  private resolveImportBook(raw: string): string | null {
    const IMPORT_BOOK_CODES: Record<string, string> = {
      ge: 'Genesis', gn: 'Genesis', gen: 'Genesis',
      ex: 'Exodus', exo: 'Exodus', exod: 'Exodus',
      le: 'Leviticus', lv: 'Leviticus', lev: 'Leviticus',
      nu: 'Numbers', nm: 'Numbers', nb: 'Numbers', num: 'Numbers',
      dt: 'Deuteronomy', deu: 'Deuteronomy', deut: 'Deuteronomy',
      jos: 'Joshua', jsh: 'Joshua', josh: 'Joshua',
      jdg: 'Judges', jg: 'Judges', jgs: 'Judges', judg: 'Judges',
      ru: 'Ruth', rth: 'Ruth', rut: 'Ruth',
      '1sa': '1 Samuel', '1sm': '1 Samuel', '1sam': '1 Samuel',
      '2sa': '2 Samuel', '2sm': '2 Samuel', '2sam': '2 Samuel',
      '1ki': '1 Kings', '1kg': '1 Kings', '1kgs': '1 Kings', '1kin': '1 Kings',
      '2ki': '2 Kings', '2kg': '2 Kings', '2kgs': '2 Kings', '2kin': '2 Kings',
      '1ch': '1 Chronicles', '1chr': '1 Chronicles', '1chron': '1 Chronicles',
      '2ch': '2 Chronicles', '2chr': '2 Chronicles', '2chron': '2 Chronicles',
      ezr: 'Ezra', ez: 'Ezra',
      ne: 'Nehemiah', neh: 'Nehemiah',
      es: 'Esther', est: 'Esther', esth: 'Esther',
      jb: 'Job', job: 'Job',
      ps: 'Psalms', psa: 'Psalms', psm: 'Psalms', pss: 'Psalms', psalm: 'Psalms', psalms: 'Psalms',
      pr: 'Proverbs', pro: 'Proverbs', prv: 'Proverbs', prov: 'Proverbs',
      ec: 'Ecclesiastes', ecc: 'Ecclesiastes', eccl: 'Ecclesiastes', qoh: 'Ecclesiastes', qoheleth: 'Ecclesiastes',
      so: 'Song of Solomon', sos: 'Song of Solomon', sol: 'Song of Solomon', sng: 'Song of Solomon',
      song: 'Song of Solomon', cant: 'Song of Solomon', canticles: 'Song of Solomon', 'song of songs': 'Song of Solomon',
      is: 'Isaiah', isa: 'Isaiah',
      je: 'Jeremiah', jr: 'Jeremiah', jer: 'Jeremiah',
      la: 'Lamentations', lam: 'Lamentations',
      ezk: 'Ezekiel', eze: 'Ezekiel', ezek: 'Ezekiel',
      da: 'Daniel', dn: 'Daniel', dan: 'Daniel',
      ho: 'Hosea', hos: 'Hosea',
      jl: 'Joel', joe: 'Joel', jol: 'Joel',
      am: 'Amos', amo: 'Amos',
      ob: 'Obadiah', oba: 'Obadiah', obad: 'Obadiah',
      jon: 'Jonah', jnh: 'Jonah',
      mi: 'Micah', mic: 'Micah',
      na: 'Nahum', nam: 'Nahum', nah: 'Nahum',
      hb: 'Habakkuk', hab: 'Habakkuk',
      zp: 'Zephaniah', zep: 'Zephaniah', zeph: 'Zephaniah',
      hg: 'Haggai', hag: 'Haggai',
      zc: 'Zechariah', zec: 'Zechariah', zech: 'Zechariah',
      ml: 'Malachi', mal: 'Malachi',
      mt: 'Matthew', mat: 'Matthew', matt: 'Matthew',
      mk: 'Mark', mr: 'Mark', mar: 'Mark', mrk: 'Mark',
      lk: 'Luke', lu: 'Luke', luk: 'Luke',
      jn: 'John', joh: 'John', jhn: 'John',
      ac: 'Acts', act: 'Acts', acts: 'Acts',
      ro: 'Romans', rm: 'Romans', rom: 'Romans',
      '1co': '1 Corinthians', '1cor': '1 Corinthians',
      '2co': '2 Corinthians', '2cor': '2 Corinthians',
      ga: 'Galatians', gal: 'Galatians',
      ep: 'Ephesians', eph: 'Ephesians',
      php: 'Philippians', phl: 'Philippians', phil: 'Philippians',
      col: 'Colossians',
      '1th': '1 Thessalonians', '1thess': '1 Thessalonians', '1thes': '1 Thessalonians',
      '2th': '2 Thessalonians', '2thess': '2 Thessalonians', '2thes': '2 Thessalonians',
      '1ti': '1 Timothy', '1tm': '1 Timothy', '1tim': '1 Timothy',
      '2ti': '2 Timothy', '2tm': '2 Timothy', '2tim': '2 Timothy',
      ti: 'Titus', tit: 'Titus',
      phm: 'Philemon', phlm: 'Philemon', philem: 'Philemon',
      he: 'Hebrews', heb: 'Hebrews',
      jm: 'James', jas: 'James', jam: 'James',
      '1pe': '1 Peter', '1pt': '1 Peter', '1pet': '1 Peter',
      '2pe': '2 Peter', '2pt': '2 Peter', '2pet': '2 Peter',
      '1jo': '1 John', '1jn': '1 John', '1jhn': '1 John',
      '2jo': '2 John', '2jn': '2 John', '2jhn': '2 John',
      '3jo': '3 John', '3jn': '3 John', '3jhn': '3 John',
      jd: 'Jude', jud: 'Jude', jde: 'Jude',
      re: 'Revelation', rv: 'Revelation', rev: 'Revelation', apoc: 'Revelation', apocalypse: 'Revelation',
    };

    const stripped = raw
      .replace(/^[\s#*=_\-\[\(\{<>•·]+/, '')
      .replace(/[\s#*=_\-\]\)\}<>:.,;!?]+$/, '')
      .replace(/^(?:book\s+)?0?\d{1,2}[a-z]?\s*[\.\-:)\]]\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!stripped) return null;

    if (/^\d{1,2}$/.test(stripped)) {
      const n = Number(stripped);
      if (n >= 1 && n <= CANONICAL_BOOKS.length) return CANONICAL_BOOKS[n - 1];
    }

    const low = stripped
      .toLowerCase()
      .replace(/\./g, '')
      .replace(/^iii\s+/, '3 ')
      .replace(/^ii\s+/, '2 ')
      .replace(/^i\s+/, '1 ')
      .replace(/\b1st\b/g, '1')
      .replace(/\b2nd\b/g, '2')
      .replace(/\b3rd\b/g, '3')
      .replace(/\bfirst\b/g, '1')
      .replace(/\bsecond\b/g, '2')
      .replace(/\bthird\b/g, '3')
      .replace(/\s+/g, ' ')
      .trim();

    const compact = low.replace(/\s+/g, '');
    if (IMPORT_BOOK_CODES[low]) return IMPORT_BOOK_CODES[low];
    if (IMPORT_BOOK_CODES[compact]) return IMPORT_BOOK_CODES[compact];

    // Insert space between leading digit and letters (e.g. "1corinthians" -> "1 corinthians")
    const spacedNum = low.replace(/^([1-3])([a-z])/, '$1 $2');
    const directNorm = this.normalizeBook(spacedNum);
    if (directNorm) {
      // Guard: "The Lamentations of Jeremiah" must resolve to Lamentations, not Jeremiah
      if (/\blamentations\b/.test(low)) return 'Lamentations';
      if (/\b(?:song\s+of\s+solomon|song\s+of\s+songs|canticle)\b/.test(low)) return 'Song of Solomon';
      if (/\brevelation\b/.test(low)) return 'Revelation';
      return directNorm;
    }

    // Classic KJV / Gutenberg long book headings
    if (/\blamentations\b/.test(low)) return 'Lamentations';
    if (/\b(?:song\s+of\s+solomon|song\s+of\s+songs|canticle)\b/.test(low)) return 'Song of Solomon';
    if (/\becclesiastes\b/.test(low)) return 'Ecclesiastes';
    if (/\brevelation\b/.test(low)) return 'Revelation';
    if (/\bacts\s+of\s+the\s+apostles\b/.test(low)) return 'Acts';
    const numberedTitleMatch = low.match(
      /\b([1-3])\s+(?:book|epistle|letter)\b.*?\b(samuel|kings|chronicles|corinthians|thessalonians|timothy|peter|john)\b/
    );
    if (numberedTitleMatch) {
      return this.normalizeBook(`${numberedTitleMatch[1]} ${numberedTitleMatch[2]}`);
    }
    const calledMatch = low.match(/\b(?:called|according\s+to(?:\s+(?:st|saint))?|epistle\s+(?:of\s+paul.*?)?to(?:\s+the)?|epistle\s+of)\s+([a-z\s]+)$/);
    if (calledMatch) {
      const target = calledMatch[1].trim();
      return IMPORT_BOOK_CODES[target] || this.normalizeBook(target);
    }

    return null;
  }

  private resolveBookByNumberOrName(name?: string | null, num?: number | null): string | null {
    if (name && name.trim()) {
      const resolved = this.resolveImportBook(name.trim());
      if (resolved) return resolved;
    }
    if (typeof num === 'number' && Number.isFinite(num) && num >= 1 && num <= CANONICAL_BOOKS.length) {
      return CANONICAL_BOOKS[num - 1];
    }
    return name && name.trim() ? name.trim() : null;
  }

  detectImportFormat(
    rawContent: string,
    fileName?: string
  ): 'json' | 'xml' | 'usfm' | 'csv' | 'tsv' | 'txt' {
    const ext = (fileName || '').split('.').pop()?.toLowerCase() || '';
    const sample = rawContent.replace(/^\uFEFF/, '').trim().slice(0, 2000);
    if (ext === 'json' || sample.startsWith('{') || sample.startsWith('[')) return 'json';
    if (
      ext === 'xml' ||
      ext === 'osis' ||
      ext === 'usx' ||
      ext === 'zefania' ||
      sample.startsWith('<?xml') ||
      /<(?:osis|XMLBIBLE|bible|BIBLEBOOK|BOOK|book|usx)\b/i.test(sample)
    ) {
      return 'xml';
    }
    if (ext === 'usfm' || ext === 'sfm' || /^\\(?:id|c|v)\s+/m.test(sample)) return 'usfm';
    if (ext === 'tsv' || (sample.includes('\t') && /^[^\t]+\t\d+\t\d+\t/m.test(sample))) return 'tsv';
    if (ext === 'csv' || /^[^,\n]+,\s*\d+\s*,\s*\d+\s*,/m.test(sample)) return 'csv';
    return 'txt';
  }

  private parseJsonBible(rawContent: string, translationName: string): BibleVerseRecord[] {
    const imported: BibleVerseRecord[] = [];
    const clean = rawContent.replace(/^\uFEFF/, '').trim();
    const parsed = JSON.parse(clean) as unknown;

    const pushVerse = (
      bookRaw: unknown,
      chRaw: unknown,
      vRaw: unknown,
      textRaw: unknown,
      transRaw?: unknown
    ) => {
      const chapter = Number(chRaw);
      const verse = Number(vRaw);
      const text =
        typeof textRaw === 'string'
          ? textRaw
              .replace(/<[^>]+>/g, '')
              .replace(/^[⁰¹²³⁴⁵⁶⁷⁸⁹]+\s*/, '')
              .replace(/\s+/g, ' ')
              .trim()
          : '';
      const bookName =
        typeof bookRaw === 'number'
          ? this.resolveBookByNumberOrName(null, bookRaw)
          : typeof bookRaw === 'string'
          ? this.resolveBookByNumberOrName(bookRaw, null)
          : null;
      if (!bookName || !Number.isFinite(chapter) || !Number.isFinite(verse) || chapter < 1 || verse < 1 || !text) {
        return;
      }
      imported.push({
        translation: typeof transRaw === 'string' && transRaw.trim() ? transRaw.trim() : translationName,
        book: bookName,
        chapter,
        verse,
        text,
      });
    };

    const parseChapterEntry = (bName: string, chNum: number, chVal: unknown) => {
      if (Array.isArray(chVal)) {
        for (let vi = 0; vi < chVal.length; vi++) {
          const vItem = chVal[vi];
          if (typeof vItem === 'string') {
            pushVerse(bName, chNum, vi + 1, vItem);
          } else if (vItem && typeof vItem === 'object') {
            const vo = vItem as Record<string, unknown>;
            pushVerse(bName, chNum, vo.verse ?? vo.v ?? vo.num ?? vi + 1, vo.text ?? vo.t ?? vo.verse_text);
          }
        }
      } else if (chVal && typeof chVal === 'object') {
        const co = chVal as Record<string, unknown>;
        if (Array.isArray(co.verses)) {
          const explicitCh = Number(co.chapter ?? co.c ?? co.num ?? chNum);
          parseChapterEntry(bName, Number.isFinite(explicitCh) && explicitCh >= 1 ? explicitCh : chNum, co.verses);
        } else if (co.verses && typeof co.verses === 'object') {
          const explicitCh = Number(co.chapter ?? co.c ?? co.num ?? chNum);
          const targetCh = Number.isFinite(explicitCh) && explicitCh >= 1 ? explicitCh : chNum;
          for (const [vKey, vVal] of Object.entries(co.verses as Record<string, unknown>)) {
            pushVerse(bName, targetCh, vKey, vVal);
          }
        } else {
          // Chapter map: { "1": "verse text", "2": "..." } OR single nested key { "1": { "1": "..." } }
          for (const [vKey, vVal] of Object.entries(co)) {
            if (typeof vVal === 'string') {
              pushVerse(bName, chNum, vKey, vVal);
            } else if (vVal && typeof vVal === 'object' && !Array.isArray(vVal)) {
              const nestedCh = Number(vKey);
              if (Number.isFinite(nestedCh) && nestedCh >= 1) {
                for (const [nvKey, nvVal] of Object.entries(vVal as Record<string, unknown>)) {
                  pushVerse(bName, nestedCh, nvKey, nvVal);
                }
              }
            } else if (Array.isArray(vVal)) {
              const nestedCh = Number(vKey);
              if (Number.isFinite(nestedCh) && nestedCh >= 1) {
                parseChapterEntry(bName, nestedCh, vVal);
              }
            }
          }
        }
      }
    };

    const parseBookMap = (obj: Record<string, unknown>): number => {
      const before = imported.length;
      for (const [bookKey, bookVal] of Object.entries(obj)) {
        if (!bookVal || typeof bookVal !== 'object') continue;
        const resolvedBook = this.resolveImportBook(bookKey);
        if (!resolvedBook) continue;
        if (Array.isArray(bookVal)) {
          // Format: { "Genesis": [["v1", "v2"], ["ch2v1", ...]] } or [{ chapter, verses }]
          for (let ci = 0; ci < bookVal.length; ci++) {
            const chEntry = bookVal[ci];
            if (chEntry && typeof chEntry === 'object' && !Array.isArray(chEntry)) {
              const co = chEntry as Record<string, unknown>;
              const chNum = Number(co.chapter ?? co.c ?? co.num ?? ci + 1);
              parseChapterEntry(resolvedBook, Number.isFinite(chNum) && chNum >= 1 ? chNum : ci + 1, co);
            } else {
              parseChapterEntry(resolvedBook, ci + 1, chEntry);
            }
          }
        } else {
          for (const [chKey, chVal] of Object.entries(bookVal as Record<string, unknown>)) {
            const chNum = Number(chKey);
            if (!Number.isFinite(chNum) || chNum < 1) continue;
            parseChapterEntry(resolvedBook, chNum, chVal);
          }
        }
      }
      return imported.length - before;
    };

    const parseArray = (arr: unknown[]) => {
      for (let idx = 0; idx < arr.length; idx++) {
        const item = arr[idx];
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;

        // Nested book schema (e.g. [{ name, abbrev, chapters: [[...]] }] or { chapters: { "1": { "1": "..." } } })
        if (Array.isArray(obj.chapters)) {
          const bName =
            (typeof obj.name === 'string' && obj.name) ||
            (typeof obj.book === 'string' && obj.book) ||
            (typeof obj.book_name === 'string' && obj.book_name) ||
            (typeof obj.abbrev === 'string' && obj.abbrev) ||
            CANONICAL_BOOKS[idx] ||
            null;
          if (!bName) continue;
          const chapters = obj.chapters as unknown[];
          for (let ci = 0; ci < chapters.length; ci++) {
            const chEntry = chapters[ci];
            if (chEntry && typeof chEntry === 'object' && !Array.isArray(chEntry)) {
              const co = chEntry as Record<string, unknown>;
              const chNum = Number(co.chapter ?? co.c ?? co.num ?? ci + 1);
              parseChapterEntry(bName, Number.isFinite(chNum) && chNum >= 1 ? chNum : ci + 1, co);
            } else {
              parseChapterEntry(bName, ci + 1, chEntry);
            }
          }
          continue;
        }
        if (obj.chapters && typeof obj.chapters === 'object') {
          const bName =
            (typeof obj.name === 'string' && obj.name) ||
            (typeof obj.book === 'string' && obj.book) ||
            (typeof obj.book_name === 'string' && obj.book_name) ||
            (typeof obj.abbrev === 'string' && obj.abbrev) ||
            CANONICAL_BOOKS[idx] ||
            null;
          if (!bName) continue;
          for (const [chKey, chVal] of Object.entries(obj.chapters as Record<string, unknown>)) {
            const chNum = Number(chKey);
            if (!Number.isFinite(chNum) || chNum < 1) continue;
            parseChapterEntry(bName, chNum, chVal);
          }
          continue;
        }

        // SQL-export row schema: { field: [id, bookNum, chapter, verse, text] }
        if (Array.isArray(obj.field) && obj.field.length >= 5) {
          pushVerse(obj.field[1], obj.field[2], obj.field[3], obj.field[4]);
          continue;
        }

        // Flat verse object schema
        pushVerse(
          obj.book ?? obj.book_name ?? obj.bookName ?? obj.b ?? obj.bname ?? obj.abbrev ?? obj.book_id,
          obj.chapter ?? obj.chapter_number ?? obj.c ?? obj.ch,
          obj.verse ?? obj.verse_number ?? obj.v ?? obj.vs,
          obj.text ?? obj.t ?? obj.verse_text ?? obj.content,
          obj.translation
        );
      }
    };

    const parseNode = (node: unknown, depth: number) => {
      if (depth > 3 || !node) return;
      if (Array.isArray(node)) {
        parseArray(node);
        return;
      }
      if (typeof node !== 'object') return;
      const root = node as Record<string, unknown>;

      // SQL-export JSON: { resultset: { row: [{ field: [id, bookNum, ch, v, text] }] } }
      if (root.resultset && typeof root.resultset === 'object') {
        const rs = root.resultset as Record<string, unknown>;
        if (Array.isArray(rs.row)) {
          parseArray(rs.row);
          if (imported.length > 0) return;
        }
      }

      // Direct array wrappers
      for (const arrKey of ['verses', 'books', 'rows', 'records', 'items']) {
        if (Array.isArray(root[arrKey])) {
          parseArray(root[arrKey] as unknown[]);
          if (imported.length > 0) return;
        }
      }

      // Direct book map at this level
      if (parseBookMap(root) > 0) return;

      // Known container wrappers: { data: ... }, { bible: ... }, { "Old Testament": ..., "New Testament": ... }
      const multiPartKeys = new Set([
        'old_testament',
        'new_testament',
        'old testament',
        'new testament',
        'ot',
        'nt',
      ]);
      for (const [rawKey, val] of Object.entries(root)) {
        if (!val || typeof val !== 'object') continue;
        const lowerKey = rawKey.toLowerCase().trim();
        if (multiPartKeys.has(lowerKey)) {
          parseNode(val, depth + 1);
        }
      }
      if (imported.length > 0) return;

      for (const wrapKey of ['books', 'data', 'bible', 'translation', 'content', 'scripture']) {
        if (root[wrapKey] && typeof root[wrapKey] === 'object') {
          parseNode(root[wrapKey], depth + 1);
          if (imported.length > 0) return;
        }
      }
      if (imported.length > 0) return;

      // Single-key or small container wrapper: { "NIV": { "Genesis": { "1": { "1": "..." } } } }
      const objKeys = Object.keys(root).filter(
        (k) => root[k] && typeof root[k] === 'object'
      );
      if (objKeys.length >= 1 && objKeys.length <= 3) {
        for (const k of objKeys) {
          const val = root[k];
          if (val && typeof val === 'object') {
            parseNode(val, depth + 1);
          }
        }
      }
    };

    parseNode(parsed, 0);
    return imported;
  }

  private parseXmlBible(rawContent: string, translationName: string): BibleVerseRecord[] {
    const imported: BibleVerseRecord[] = [];
    const pushXml = (bookRaw: string | null, ch: number, v: number, rawText: string) => {
      const text = this.decodeXmlEntities(rawText);
      if (!bookRaw || !Number.isFinite(ch) || !Number.isFinite(v) || ch < 1 || v < 1 || !text) return;
      imported.push({ translation: translationName, book: bookRaw, chapter: ch, verse: v, text });
    };

    // 1. OSIS standard <verse osisID="Gen.1.1">...</verse>
    const osisRx = /<verse\b[^>]*osisID=["']([^"'.]+)\.(\d+)\.(\d+)["'][^>]*>([\s\S]*?)<\/verse>/gi;
    let m: RegExpExecArray | null;
    while ((m = osisRx.exec(rawContent)) !== null) {
      pushXml(this.resolveImportBook(m[1]) || m[1], Number(m[2]), Number(m[3]), m[4]);
    }
    if (imported.length > 0) return imported;

    // 2. OSIS milestone <verse osisID="Gen.1.1" sID="..."/>text<verse eID="..."/>
    const osisMilestoneRx =
      /<verse\b[^>]*osisID=["']([^"'.]+)\.(\d+)\.(\d+)["'][^>]*\/>([\s\S]*?)<verse\b[^>]*eID=["'][^"']+["'][^>]*\/>/gi;
    while ((m = osisMilestoneRx.exec(rawContent)) !== null) {
      pushXml(this.resolveImportBook(m[1]) || m[1], Number(m[2]), Number(m[3]), m[4]);
    }
    if (imported.length > 0) return imported;

    // 3. Zefania / Generic / OpenSong / EasyWorship / ProPresenter XML:
    //    <BIBLEBOOK|BOOK|book|b ...><CHAPTER|CH|chapter|c ...><VERS|VS|verse|v ...>text</...></...></...>
    //    Also supports self-closing verse tags with text="..." attribute: <v n="1" text="..."/>
    const bookBlockRx = /<(BIBLEBOOK|BOOK|book|b)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
    while ((m = bookBlockRx.exec(rawContent)) !== null) {
      const attrs = m[2];
      const nameMatch = attrs.match(/(?:bname|bsname|name|n|id|title|code)=["']([^"']+)["']/i);
      const numMatch = attrs.match(/(?:bnumber|number|num|b)=["'](\d+)["']/i);
      const book = this.resolveBookByNumberOrName(
        nameMatch?.[1] || null,
        numMatch ? Number(numMatch[1]) : null
      );
      if (!book) continue;
      const chRx = /<(CHAPTER|CH|chapter|c)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
      let cm: RegExpExecArray | null;
      while ((cm = chRx.exec(m[3])) !== null) {
        const chAttr = cm[2].match(/(?:cnumber|number|num|n|c|id)=["'](\d+)["']/i);
        if (!chAttr) continue;
        const ch = Number(chAttr[1]);
        const vRx = /<(VERS|VS|verse|v)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
        let vm: RegExpExecArray | null;
        while ((vm = vRx.exec(cm[3])) !== null) {
          const vAttrs = vm[2];
          const vNumAttr = vAttrs.match(/(?:vnumber|number|num|n|v|id)=["'](\d+)["']/i);
          if (!vNumAttr) continue;
          const vText =
            typeof vm[3] === 'string' && vm[3].trim()
              ? vm[3]
              : vAttrs.match(/(?:text|t)=["']([^"']+)["']/i)?.[1] || '';
          pushXml(book, ch, Number(vNumAttr[1]), vText);
        }
      }
    }
    if (imported.length > 0) return imported;

    // 4. Flat standalone XML verses: <verse|v book="Genesis" chapter="1" verse="1" text="..."/> or <verse ...>...</verse>
    const flatRx = /<(verse|v|VERS)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
    while ((m = flatRx.exec(rawContent)) !== null) {
      const attrs = m[2];
      const bAttr = attrs.match(/(?:book|bname|b)=["']([^"']+)["']/i);
      const cAttr = attrs.match(/(?:chapter|c|ch)=["'](\d+)["']/i);
      const vAttr = attrs.match(/(?:verse|vnumber|num|n|v)=["'](\d+)["']/i);
      if (!bAttr || !cAttr || !vAttr) continue;
      const vText =
        typeof m[3] === 'string' && m[3].trim()
          ? m[3]
          : attrs.match(/(?:text|t)=["']([^"']+)["']/i)?.[1] || '';
      const book = this.resolveBookByNumberOrName(bAttr[1], null);
      pushXml(book, Number(cAttr[1]), Number(vAttr[1]), vText);
    }
    if (imported.length > 0) return imported;

    // 5. USX XML: <book code="GEN"/> ... <chapter number="1"/> ... <verse number="1"/>text<verse .../>
    const bookCodeMatch = rawContent.match(/<book\b[^>]*code=["']([A-Z0-9]+)["']/i);
    if (bookCodeMatch && /<verse\b[^>]*number=["']\d+["']/i.test(rawContent)) {
      let currentBook = this.resolveImportBook(bookCodeMatch[1]) || bookCodeMatch[1];
      let currentChapter = 1;
      const tokenRx = /<(book|chapter|verse)\b([^>]*)\/?>/gi;
      let lastEnd = 0;
      let pendingVerse = 0;
      let tm: RegExpExecArray | null;
      while ((tm = tokenRx.exec(rawContent)) !== null) {
        if (pendingVerse > 0) {
          pushXml(currentBook, currentChapter, pendingVerse, rawContent.slice(lastEnd, tm.index));
          pendingVerse = 0;
        }
        const tag = tm[1].toLowerCase();
        const attr = tm[2];
        if (tag === 'book') {
          const cm = attr.match(/code=["']([A-Z0-9]+)["']/i);
          if (cm) currentBook = this.resolveImportBook(cm[1]) || cm[1];
        } else if (tag === 'chapter') {
          const cm = attr.match(/number=["'](\d+)["']/i);
          if (cm) currentChapter = Number(cm[1]);
        } else if (tag === 'verse') {
          if (/eid=/i.test(attr)) {
            pendingVerse = 0;
          } else {
            const vm = attr.match(/number=["'](\d+)["']/i);
            if (vm) {
              pendingVerse = Number(vm[1]);
              lastEnd = tokenRx.lastIndex;
            }
          }
        }
      }
    }

    return imported;
  }

  private parsePlainTextBible(rawContent: string, translationName: string): BibleVerseRecord[] {
    const imported: BibleVerseRecord[] = [];
    const SUPERSCRIPT_MAP: Record<string, string> = {
      '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
      '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
    };
    const normalizeSuperscripts = (line: string): string =>
      line.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (seq) => {
        const digits = seq
          .split('')
          .map((ch) => SUPERSCRIPT_MAP[ch] ?? '')
          .join('');
        return ` [${digits}] `;
      });

    const lines = rawContent.replace(/^\uFEFF/, '').split(/\r?\n/);

    // Pass 1: Delimited plain text inside .txt (pipe "|", tab "\t", or semicolon ";")
    // e.g. "Genesis|1|1|In the beginning...", "1|1|1|In the beginning...", "KJV|Gen|1|1|..."
    let delimitedHits = 0;
    const delimitedOut: BibleVerseRecord[] = [];
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const sep = line.includes('|') ? '|' : line.includes('\t') ? '\t' : line.includes(';') ? ';' : null;
      if (!sep) continue;
      const parts = line.split(sep).map((p) => p.replace(/^"|"$/g, '').trim());
      if (parts.length >= 4) {
        // Support both [book, ch, v, text...] and [translation/id, book, ch, v, text...]
        let bookCandidate = parts[0];
        let ch = Number(parts[1]);
        let vs = Number(parts[2]);
        let textParts = parts.slice(3);
        if ((!Number.isFinite(ch) || !Number.isFinite(vs)) && parts.length >= 5) {
          bookCandidate = parts[1];
          ch = Number(parts[2]);
          vs = Number(parts[3]);
          textParts = parts.slice(4);
        }
        const book = this.resolveImportBook(bookCandidate);
        const text = textParts.join(sep === '\t' ? ' ' : sep).trim();
        if (book && Number.isFinite(ch) && Number.isFinite(vs) && ch >= 1 && vs >= 1 && text) {
          delimitedHits++;
          delimitedOut.push({ translation: translationName, book, chapter: ch, verse: vs, text });
        }
      }
    }
    const nonEmptyCount = lines.reduce((n, l) => (l.trim() ? n + 1 : n), 0);
    if (delimitedHits >= 3 || (delimitedHits >= 1 && nonEmptyCount <= 10)) {
      return delimitedOut;
    }

    // Pass 2: Flexible state-machine plain-text Bible parser
    // Handles:
    //  - "Genesis 1:1 In the beginning..." / "1Cor 13:4 ..." / "[Gen 1:1] ..." / "Gen 1.1 ..." / "01O Genesis 1:1 ..."
    //  - "Genesis 1:1" on one line, verse text on the next line(s)
    //  - Heading-based Bibles: Book heading + Chapter heading ("Chapter 1" / "Genesis 1" / "PSALM 23") + numbered verses ("1 ...", "1. ...", "[1] ...", "(1) ...", "¹...", inline "1 ... 2 ... 3 ...")
    //  - Project Gutenberg / KJV / NIV / NKJV style: Book heading + "1:1 In the beginning..." with multi-line wrapped continuations & multiple inline "1:1 ... 1:2 ..."
    let currentBook: string | null = null;
    let currentChapter = 0;
    let lastVerseNum = 0;
    const parseState: { activeVerse: BibleVerseRecord | null } = { activeVerse: null };
    let pendingRefOnly: { book: string; chapter: number; verse: number } | null = null;

    const commitVerse = (book: string, chapter: number, verse: number, text: string) => {
      const cleanText = text.replace(/\s+/g, ' ').trim();
      if (!book || chapter < 1 || verse < 1 || verse > 200 || !cleanText) return;
      const rec: BibleVerseRecord = {
        translation: translationName,
        book,
        chapter,
        verse,
        text: cleanText,
      };
      imported.push(rec);
      parseState.activeVerse = rec;
      currentBook = book;
      currentChapter = chapter;
      lastVerseNum = verse;
      pendingRefOnly = null;
    };

    // Safely split inline sequential verse markers inside a single paragraph
    // e.g. "1 In the beginning... 2 Now the earth... 3 And God said..."
    // or "[1] In the beginning... [2] Now the earth..."
    const emitInlineNumberedVerses = (book: string, chapter: number, startVerse: number, body: string) => {
      let curV = startVerse;
      let rest = body.trim();
      while (rest) {
        const next1 = curV + 1;
        const next2 = curV + 2;
        // Match either bracketed/superscript marker [N] / (N) or whitespace-bounded sequential verse number followed by text
        const rx = new RegExp(
          `(?:\\s+(?:\\[|\\()(${next1}|${next2})(?:\\]|\\))\\s+|(?:^|[.!?;:"'”’\\)])\\s+(${next1}|${next2})(?:\\.|\\))?\\s+(?=[A-Za-z“"‘'(]))`
        );
        const match = rx.exec(rest);
        if (!match || match.index === 0) {
          commitVerse(book, chapter, curV, rest);
          break;
        }
        const matchedNum = Number(match[1] || match[2]);
        const cutEnd = match[2] ? match.index + (match[0].match(/^[.!?;:"'”’\)]/) ? 1 : 0) : match.index;
        const segment = rest.slice(0, cutEnd).trim();
        if (segment) {
          commitVerse(book, chapter, curV, segment);
        }
        curV = matchedNum;
        rest = rest.slice(match.index + match[0].length).trim();
      }
    };

    // Full reference on a line: optional prefix ("01O "), optional brackets, book, chapter[:.]verse(-end)?, text
    const fullRefWithTextRx =
      /^(?:[0-9]{2}[A-Z]?\s+)?[\[\(\{]?\s*((?:[1-3]\s*|I{1,3}\s+)?[A-Za-z][A-Za-z0-9\s.'-]{0,30}?)\s+(\d{1,3})[:.](\d{1,3})(?:-\d{1,3})?\s*[\]\)\}]?[\s\t\-–—:|]+(.+)$/;
    const fullRefOnlyRx =
      /^(?:[0-9]{2}[A-Z]?\s+)?[\[\(\{]?\s*((?:[1-3]\s*|I{1,3}\s+)?[A-Za-z][A-Za-z0-9\s.'-]{0,30}?)\s+(\d{1,3})[:.](\d{1,3})(?:-\d{1,3})?\s*[\]\)\}]?[:.\s]*$/;
    const bookAndChapterHeadingRx =
      /^[\s#*=_\-\[\(]*((?:(?:[1-3]\s*|I{1,3}\s+)?[A-Za-z][A-Za-z\s.'-]{1,36}?))\s+(?:(?:chapter|ch\.?|psalm|ps\.?)\s+)?(\d{1,3})[\s#*=_\-\]\):.]*$/i;
    const chapterOnlyHeadingRx =
      /^[\s#*=_\-\[\(]*(?:chapter|ch\.?|psalm|ps\.?)\s+(\d{1,3})[\s#*=_\-\]\):.]*$/i;
    const chVerseInlineRx = /(?:^|\s)[\[\(]?(\d{1,3}):(\d{1,3})(?:-\d{1,3})?[\]\)]?[\s\t\-–—:]+/g;
    const verseNumStartRx = /^(?:[\[\(\{](\d{1,3})[\]\)\}]|(?:v\.?\s*)?(\d{1,3})(?:[\.\):]|\s+))\s*(.+)$/i;

    for (const rawLine of lines) {
      const normalized = normalizeSuperscripts(rawLine).trim();
      if (!normalized) {
        if (!pendingRefOnly) parseState.activeVerse = null;
        continue;
      }

      // 1. Full reference + verse text on one line (e.g. "Genesis 1:1 In the beginning...", "1Cor 13:4 Love is patient...")
      const fullMatch = normalized.match(fullRefWithTextRx);
      if (fullMatch) {
        const book = this.resolveImportBook(fullMatch[1]);
        const ch = Number(fullMatch[2]);
        const vs = Number(fullMatch[3]);
        if (book && ch >= 1 && ch <= 150 && vs >= 1 && vs <= 200) {
          commitVerse(book, ch, vs, fullMatch[4]);
          continue;
        }
      }

      // 2. Full reference alone on a line (verse text follows on the next line)
      const refOnlyMatch = normalized.match(fullRefOnlyRx);
      if (refOnlyMatch) {
        const book = this.resolveImportBook(refOnlyMatch[1]);
        const ch = Number(refOnlyMatch[2]);
        const vs = Number(refOnlyMatch[3]);
        if (book && ch >= 1 && ch <= 150 && vs >= 1 && vs <= 200) {
          pendingRefOnly = { book, chapter: ch, verse: vs };
          parseState.activeVerse = null;
          currentBook = book;
          currentChapter = ch;
          continue;
        }
      }

      // If previous line was a standalone reference ("Genesis 1:1"), consume this line as its text
      if (pendingRefOnly) {
        commitVerse(pendingRefOnly.book, pendingRefOnly.chapter, pendingRefOnly.verse, normalized);
        continue;
      }

      // 3. Chapter-only heading ("Chapter 1", "CHAPTER 23", "Ch. 3")
      const chOnlyMatch = normalized.match(chapterOnlyHeadingRx);
      if (chOnlyMatch && currentBook) {
        const ch = Number(chOnlyMatch[1]);
        if (ch >= 1 && ch <= 150) {
          currentChapter = ch;
          lastVerseNum = 0;
          parseState.activeVerse = null;
          continue;
        }
      }

      // 4. Book + Chapter heading ("Genesis 1", "Genesis Chapter 1", "PSALM 23", "1 Corinthians 13")
      if (normalized.length <= 64) {
        const bcMatch = normalized.match(bookAndChapterHeadingRx);
        if (bcMatch) {
          const book = this.resolveImportBook(bcMatch[1]);
          const ch = Number(bcMatch[2]);
          if (book && ch >= 1 && ch <= 150) {
            currentBook = book;
            currentChapter = ch;
            lastVerseNum = 0;
            parseState.activeVerse = null;
            continue;
          }
        }
      }

      // 5. Book-only heading ("Genesis", "THE BOOK OF GENESIS", "The First Book of Moses: Called Genesis")
      if (normalized.length <= 80 && !/\d+:\d+/.test(normalized)) {
        const bookOnly = this.resolveImportBook(normalized);
        if (bookOnly) {
          currentBook = bookOnly;
          currentChapter = 0;
          lastVerseNum = 0;
          parseState.activeVerse = null;
          continue;
        }
      }

      // 6. Within an active book, handle "1:1 In the beginning... 1:2 Now the earth..." (Gutenberg / Study Bible style)
      if (currentBook && /^[\[\(]?\d{1,3}:\d{1,3}/.test(normalized)) {
        chVerseInlineRx.lastIndex = 0;
        const markers: Array<{ ch: number; vs: number; matchStart: number; textStart: number }> = [];
        let mm: RegExpExecArray | null;
        while ((mm = chVerseInlineRx.exec(normalized)) !== null) {
          const ch = Number(mm[1]);
          const vs = Number(mm[2]);
          if (ch >= 1 && ch <= 150 && vs >= 1 && vs <= 200) {
            markers.push({ ch, vs, matchStart: mm.index, textStart: chVerseInlineRx.lastIndex });
          }
        }
        if (markers.length > 0) {
          for (let i = 0; i < markers.length; i++) {
            const cur = markers[i];
            const nextStart = i + 1 < markers.length ? markers[i + 1].matchStart : normalized.length;
            const seg = normalized.slice(cur.textStart, nextStart).trim();
            if (seg) {
              commitVerse(currentBook, cur.ch, cur.vs, seg);
            }
          }
          continue;
        }
      }

      // 7. Standalone chapter number right under a Book heading (e.g. "Genesis\n1\n1 In the beginning...")
      if (currentBook && /^\d{1,3}$/.test(normalized)) {
        const num = Number(normalized);
        if (num >= 1 && num <= 150 && (currentChapter === 0 || num === currentChapter + 1)) {
          currentChapter = num;
          lastVerseNum = 0;
          parseState.activeVerse = null;
          continue;
        }
      }

      // 8. Numbered verse line inside an active book/chapter ("1 In the beginning...", "1. ...", "[1] ...", "(1) ...")
      if (currentBook) {
        const vStart = normalized.match(verseNumStartRx);
        if (vStart) {
          const vNum = Number(vStart[1] || vStart[2]);
          const vBody = (vStart[3] || '').trim();
          const targetChapter = currentChapter >= 1 ? currentChapter : 1;
          if (vNum >= 1 && vNum <= 200 && vBody && /[A-Za-z]/.test(vBody)) {
            // If verse resets to 1 after we already saw verses in this chapter and no chapter heading intervened,
            // advance chapter only if it's a fresh chapter start (e.g. unlabelled chapter breaks)
            const effectiveCh =
              vNum === 1 && lastVerseNum >= 3 && currentChapter >= 1 ? currentChapter + 1 : targetChapter;
            emitInlineNumberedVerses(currentBook, effectiveCh, vNum, vBody);
            continue;
          }
        }
      }

      // 9. Multi-line wrapped continuation of the currently open verse
      const openVerse = parseState.activeVerse;
      if (openVerse && normalized.length > 0) {
        // Avoid appending obvious section banners like "THE OLD TESTAMENT"
        const isAllCapsHeading =
          normalized.length <= 50 &&
          normalized === normalized.toUpperCase() &&
          /[A-Z]{4,}/.test(normalized) &&
          !/[.?!,;:]$/.test(normalized);
        if (!isAllCapsHeading) {
          // Check if wrapped continuation line contains mid-line ch:vs markers (e.g. "...the deep. 1:3 And God said...")
          if (currentBook && /\b\d{1,3}:\d{1,3}\b/.test(normalized)) {
            chVerseInlineRx.lastIndex = 0;
            const midMarkers: Array<{ ch: number; vs: number; matchStart: number; textStart: number }> = [];
            let mm: RegExpExecArray | null;
            while ((mm = chVerseInlineRx.exec(normalized)) !== null) {
              const ch = Number(mm[1]);
              const vs = Number(mm[2]);
              if (
                ch >= 1 &&
                ch <= 150 &&
                vs >= 1 &&
                vs <= 200 &&
                (currentChapter === 0 || ch === currentChapter || ch === currentChapter + 1)
              ) {
                midMarkers.push({ ch, vs, matchStart: mm.index, textStart: chVerseInlineRx.lastIndex });
              }
            }
            if (midMarkers.length > 0) {
              const prefix = normalized.slice(0, midMarkers[0].matchStart).trim();
              if (prefix) {
                openVerse.text = `${openVerse.text} ${prefix}`.replace(/\s+/g, ' ').trim();
              }
              for (let i = 0; i < midMarkers.length; i++) {
                const cur = midMarkers[i];
                const nextStart = i + 1 < midMarkers.length ? midMarkers[i + 1].matchStart : normalized.length;
                const seg = normalized.slice(cur.textStart, nextStart).trim();
                if (seg) commitVerse(currentBook, cur.ch, cur.vs, seg);
              }
              continue;
            }
          }

          // Check if wrapped continuation line itself contains inline sequential verses (e.g. "...earth. 2 Now...")
          const next1 = lastVerseNum + 1;
          const next2 = lastVerseNum + 2;
          const inlineNextRx = new RegExp(
            `(?:\\s+(?:\\[|\\()(${next1}|${next2})(?:\\]|\\))\\s+|[.!?;:"'”’\\)]\\s+(${next1}|${next2})(?:\\.|\\))?\\s+(?=[A-Za-z“"‘'(]))`
          );
          const inlineHit = inlineNextRx.exec(normalized);
          if (inlineHit && currentBook && currentChapter >= 1) {
            const matchedNum = Number(inlineHit[1] || inlineHit[2]);
            const cutEnd = inlineHit[2]
              ? inlineHit.index + (inlineHit[0].match(/^[.!?;:"'”’\)]/) ? 1 : 0)
              : inlineHit.index;
            const tailOfPrev = normalized.slice(0, cutEnd).trim();
            if (tailOfPrev) {
              openVerse.text = `${openVerse.text} ${tailOfPrev}`.replace(/\s+/g, ' ').trim();
            }
            const remainder = normalized.slice(inlineHit.index + inlineHit[0].length).trim();
            emitInlineNumberedVerses(currentBook, currentChapter, matchedNum, remainder);
          } else {
            openVerse.text = `${openVerse.text} ${normalized}`.replace(/\s+/g, ' ').trim();
          }
        }
      }
    }

    return imported;
  }

  private buildImportDiagnosticHint(effectiveFormat: string, rawContent: string): string {
    const sample = rawContent.replace(/^\uFEFF/, '').trim();
    if (effectiveFormat === 'json') {
      try {
        const parsed = JSON.parse(sample) as unknown;
        if (Array.isArray(parsed)) {
          const first = parsed[0];
          const keys =
            first && typeof first === 'object' ? Object.keys(first as Record<string, unknown>).slice(0, 6).join(', ') : typeof first;
          return ` Detected JSON array (length ${parsed.length}, first item keys: ${keys || 'none'}).`;
        }
        if (parsed && typeof parsed === 'object') {
          const keys = Object.keys(parsed as Record<string, unknown>).slice(0, 8).join(', ');
          return ` Detected top-level JSON keys: ${keys || 'none'}.`;
        }
      } catch (e) {
        return ` Invalid JSON syntax: ${e instanceof Error ? e.message : 'parse error'}.`;
      }
    }
    if (['xml', 'osis', 'zefania', 'usx'].includes(effectiveFormat)) {
      const tags = Array.from(sample.slice(0, 1500).matchAll(/<([A-Za-z_][A-Za-z0-9:_-]*)\b/g))
        .map((match) => match[1])
        .filter((t, i, arr) => arr.indexOf(t) === i)
        .slice(0, 8);
      if (tags.length > 0) {
        return ` Detected XML tags: ${tags.map((t) => `<${t}>`).join(', ')}.`;
      }
    }
    const previewLines = sample
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 3)
      .map((l) => (l.length > 60 ? `${l.slice(0, 60)}…` : l));
    if (previewLines.length > 0) {
      return ` First lines seen: "${previewLines.join(' | ')}".`;
    }
    return '';
  }

  importFromContent(
    format: 'auto' | 'json' | 'xml' | 'csv' | 'tsv' | 'usfm' | 'osis' | 'zefania' | 'usx' | 'txt',
    translationName: string,
    rawContent: string,
    fileName?: string,
    options?: { replace?: boolean }
  ): number {
    const cleanTrans = translationName.trim();
    if (!cleanTrans) throw new Error('Translation name/code is required.');
    // Reject obvious binary payloads (SQLite, ZIP, PDF, EXE) with a clear explanation
    if (rawContent.includes('\u0000')) {
      throw new Error(
        'This file appears to be binary (e.g. SQLite, ZIP, or PDF). Please upload a text-based Bible format: JSON, XML (OSIS, Zefania, USX, OpenSong), USFM, CSV, TSV, or TXT.'
      );
    }

    const effectiveFormat =
      format === 'auto' ? this.detectImportFormat(rawContent, fileName) : format;
    let imported: BibleVerseRecord[] = [];

    if (effectiveFormat === 'json') {
      imported = this.parseJsonBible(rawContent, cleanTrans);
    } else if (
      effectiveFormat === 'xml' ||
      effectiveFormat === 'osis' ||
      effectiveFormat === 'zefania' ||
      effectiveFormat === 'usx'
    ) {
      imported = this.parseXmlBible(rawContent, cleanTrans);
    } else if (effectiveFormat === 'csv' || effectiveFormat === 'tsv') {
      const delimiter = effectiveFormat === 'tsv' ? '\t' : ',';
      const lines = rawContent.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        const parts =
          delimiter === '\t'
            ? line.split('\t')
            : line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
        if (parts.length >= 4) {
          const [book, ch, vs, ...rest] = parts;
          const chapter = Number(ch.replace(/"/g, '').trim());
          const verse = Number(vs.replace(/"/g, '').trim());
          if (Number.isFinite(chapter) && Number.isFinite(verse) && chapter >= 1 && verse >= 1) {
            const cleanBook = book.replace(/^"|"$/g, '').trim();
            const text = rest.join(delimiter).replace(/^"|"$/g, '').replace(/""/g, '"').trim();
            if (text) {
              imported.push({
                translation: cleanTrans,
                book: this.resolveImportBook(cleanBook) || cleanBook,
                chapter,
                verse,
                text,
              });
            }
          }
        }
      }
    } else if (effectiveFormat === 'usfm') {
      let currentBook = 'Unknown';
      let currentChapter = 1;
      for (const line of rawContent.replace(/^\uFEFF/, '').split(/\r?\n/)) {
        const idMatch = line.match(/^\\id\s+([A-Z0-9]+)/i);
        if (idMatch) {
          currentBook = this.resolveImportBook(idMatch[1]) || idMatch[1];
        }
        const chMatch = line.match(/^\\c\s+(\d+)/);
        if (chMatch) {
          currentChapter = Number(chMatch[1]);
        }
        const vMatch = line.match(/^\\v\s+(\d+)\s+(.+)/);
        if (vMatch) {
          imported.push({
            translation: cleanTrans,
            book: currentBook,
            chapter: currentChapter,
            verse: Number(vMatch[1]),
            text: vMatch[2].replace(/\\[a-z0-9*]+\s?/gi, '').trim(),
          });
        }
      }
    } else if (effectiveFormat === 'txt') {
      imported = this.parsePlainTextBible(rawContent, cleanTrans);
    }

    if (imported.length === 0) {
      const hint = this.buildImportDiagnosticHint(effectiveFormat, rawContent);
      throw new Error(
        `No verses could be parsed from this ${effectiveFormat.toUpperCase()} file.${hint} Check that it follows a standard Bible JSON, XML (OSIS, Zefania, USX, OpenSong), USFM, CSV, TSV, or TXT layout.`
      );
    }

    // Canonicalize code to match existing catalog or well-known casing if present (e.g. "nkjv" -> "NKJV")
    const knownMeta = KNOWN_UPLOAD_METADATA[cleanTrans.toLowerCase()];
    const canonicalCode =
      BIBLE_TRANSLATION_CATALOG.find((c) => c.code.toLowerCase() === cleanTrans.toLowerCase())?.code ||
      knownMeta?.code ||
      cleanTrans;

    // Persist uploaded Bible directly as a compressed offline pack (data/offline-bibles/<code>.json.gz)
    // so it behaves identically to pre-installed offline Bibles without bloating state.json
    const shouldReplace = Boolean(options?.replace);
    const isBuiltInPreinstalled = BUILT_IN_OFFLINE_CODES.has(canonicalCode.toLowerCase());
    if (shouldReplace && isBuiltInPreinstalled) {
      throw new Error(
        `"${canonicalCode}" is a built-in pre-installed Bible and cannot be overwritten. Use a different translation code.`
      );
    }

    const existingPack = shouldReplace ? null : this.getOfflinePack(canonicalCode);
    const mergedPack: OfflineBibleMap = existingPack ? { ...existingPack } : {};
    if (shouldReplace) {
      this.verses = [
        ...this.verses.slice(0, INITIAL_VERSES.length),
        ...this.verses
          .slice(INITIAL_VERSES.length)
          .filter((v) => v.translation.toLowerCase() !== canonicalCode.toLowerCase()),
      ];
    }
    let totalCount = 0;
    for (const v of imported) {
      v.translation = canonicalCode;
      if (!mergedPack[v.book]) mergedPack[v.book] = {};
      const chKey = String(v.chapter);
      if (!mergedPack[v.book][chKey]) mergedPack[v.book][chKey] = {};
      mergedPack[v.book][chKey][String(v.verse)] = v.text;
    }
    for (const chapters of Object.values(mergedPack)) {
      for (const versesObj of Object.values(chapters)) {
        totalCount += Object.keys(versesObj).length;
      }
    }

    const safeFileCode = this.sanitizePackFileCode(canonicalCode);
    try {
      if (safeFileCode) {
        if (!fs.existsSync(OFFLINE_BIBLES_DIR)) {
          fs.mkdirSync(OFFLINE_BIBLES_DIR, { recursive: true });
        }
        const gzTarget = path.join(OFFLINE_BIBLES_DIR, `${safeFileCode}.json.gz`);
        const gzData = zlib.gzipSync(Buffer.from(JSON.stringify(mergedPack), 'utf-8'));
        fs.writeFileSync(gzTarget, gzData);
      }
    } catch {
      // Fall back to in-memory only if filesystem is read-only
    }

    this.offlinePackCache.set(canonicalCode, mergedPack);
    this.offlinePackCounts[canonicalCode] = totalCount;
    if (!isBuiltInPreinstalled) {
      this.customPackCodes.add(canonicalCode);
      const existingMeta = this.customCatalog.find(
        (c) => c.code.toLowerCase() === canonicalCode.toLowerCase()
      );
      if (!existingMeta) {
        this.customCatalog.push({
          code: canonicalCode,
          name: knownMeta?.name || `${canonicalCode} (Uploaded Offline Bible)`,
          language: knownMeta?.language || 'Custom / Uploaded',
          isPublicDomainAutoFetch: false,
          isUserUploaded: true,
        });
      }
    }
    this.saveCustomCatalogMetadata();

    // Also load smaller imports into memory; full packs are already in offlinePackCache (<1ms lookup)
    if (imported.length <= 2000) {
      this.loadCustomVerses(imported);
    }

    this.rebuildIndicesForCodes([canonicalCode]);
    return imported.length;
  }

  isUserUploadedTranslation(code: string): boolean {
    if (!code) return false;
    const lower = code.trim().toLowerCase();
    for (const c of this.customPackCodes) {
      if (c.toLowerCase() === lower) return true;
    }
    return false;
  }

  private rebuildIndicesForCodes(codes: string[]) {
    this.verseFastCache.clear();
    for (const code of codes) {
      const cachePrefix = `${code.toUpperCase()}|`;
      for (const key of Array.from(this.chapterStructureCache.keys())) {
        if (key.startsWith(cachePrefix)) this.chapterStructureCache.delete(key);
      }
    }
    this.quoteIndexBuilt = false;
    this.quoteEntries = [];
    this.quotePostings.clear();
    this.quotePhoneticPostings.clear();
    this.quoteDf.clear();
    this.ensureQuoteIndex();
  }

  updateUploadedTranslation(
    oldCodeRaw: string,
    updates: { newCode?: string; name?: string; language?: string }
  ): { code: string; name: string; language: string; cachedVerseCount: number } {
    const oldLower = oldCodeRaw.trim().toLowerCase();
    const exactOldCode = Array.from(this.customPackCodes).find(
      (c) => c.toLowerCase() === oldLower
    );
    if (!exactOldCode) {
      throw new Error(
        `Only user-uploaded offline Bibles can be modified ("${oldCodeRaw}" is not an uploaded Bible).`
      );
    }

    const requestedCode = (updates.newCode ?? exactOldCode).trim();
    if (!requestedCode || requestedCode.length > 24 || !/^[A-Za-z0-9][A-Za-z0-9 _-]{0,23}$/.test(requestedCode)) {
      throw new Error('Translation code must be 1–24 letters, numbers, spaces, hyphens, or underscores.');
    }

    const targetKnown = KNOWN_UPLOAD_METADATA[requestedCode.toLowerCase()];
    const targetCode =
      BIBLE_TRANSLATION_CATALOG.find((c) => c.code.toLowerCase() === requestedCode.toLowerCase())?.code ||
      targetKnown?.code ||
      requestedCode;
    const isRenaming = targetCode.toLowerCase() !== exactOldCode.toLowerCase();

    if (isRenaming) {
      const targetAlreadyInstalled = this.isTranslationInstalled(targetCode);
      if (targetAlreadyInstalled) {
        throw new Error(
          `Cannot rename to "${targetCode}" because an offline Bible with that code is already installed.`
        );
      }

      const existingPack = this.getOfflinePack(exactOldCode);
      const count = this.offlinePackCounts[exactOldCode] || 0;
      const oldSafe = this.sanitizePackFileCode(exactOldCode);
      const newSafe = this.sanitizePackFileCode(targetCode);
      try {
        if (oldSafe && newSafe) {
          const oldPath = path.join(OFFLINE_BIBLES_DIR, `${oldSafe}.json.gz`);
          const newPath = path.join(OFFLINE_BIBLES_DIR, `${newSafe}.json.gz`);
          if (fs.existsSync(oldPath)) {
            fs.renameSync(oldPath, newPath);
          } else if (existingPack) {
            fs.writeFileSync(
              newPath,
              zlib.gzipSync(Buffer.from(JSON.stringify(existingPack), 'utf-8'))
            );
          }
        }
      } catch {
        // Non-fatal in read-only environments
      }

      this.offlinePackCache.delete(exactOldCode);
      if (existingPack) this.offlinePackCache.set(targetCode, existingPack);
      delete this.offlinePackCounts[exactOldCode];
      if (count > 0) this.offlinePackCounts[targetCode] = count;
      this.customPackCodes.delete(exactOldCode);
      this.customPackCodes.add(targetCode);

      for (let i = INITIAL_VERSES.length; i < this.verses.length; i++) {
        if (this.verses[i].translation.toLowerCase() === oldLower) {
          this.verses[i].translation = targetCode;
        }
      }
    }

    const baseInfo = BIBLE_TRANSLATION_CATALOG.find(
      (c) => c.code.toLowerCase() === targetCode.toLowerCase()
    );
    const existingMetaIdx = this.customCatalog.findIndex(
      (c) =>
        c.code.toLowerCase() === oldLower ||
        c.code.toLowerCase() === targetCode.toLowerCase()
    );
    const prevMeta = existingMetaIdx >= 0 ? this.customCatalog[existingMetaIdx] : null;
    const defaultName =
      targetKnown?.name || baseInfo?.name || `${targetCode} (Uploaded Offline Bible)`;
    const nextName =
      typeof updates.name === 'string' && updates.name.trim()
        ? updates.name.trim().slice(0, 120)
        : prevMeta && !isRenaming
        ? prevMeta.name
        : defaultName;
    const nextLang =
      typeof updates.language === 'string' && updates.language.trim()
        ? updates.language.trim().slice(0, 48)
        : prevMeta?.language || targetKnown?.language || baseInfo?.language || 'Custom / Uploaded';

    const nextEntry = {
      code: targetCode,
      name: nextName,
      language: nextLang,
      isPublicDomainAutoFetch: false,
      isUserUploaded: true,
    };

    // Remove stale entries matching oldCode or targetCode before inserting updated entry
    this.customCatalog = this.customCatalog.filter(
      (c) => c.code.toLowerCase() !== oldLower && c.code.toLowerCase() !== targetCode.toLowerCase()
    );
    this.customCatalog.push(nextEntry);

    this.saveCustomCatalogMetadata();
    this.rebuildIndicesForCodes(isRenaming ? [exactOldCode, targetCode] : [targetCode]);

    return {
      code: targetCode,
      name: nextName,
      language: nextLang,
      cachedVerseCount: this.offlinePackCounts[targetCode] || 0,
    };
  }

  deleteUploadedTranslation(codeRaw: string): { deletedCode: string; removedVerses: number } {
    const lower = codeRaw.trim().toLowerCase();
    const exactCode = Array.from(this.customPackCodes).find((c) => c.toLowerCase() === lower);
    if (!exactCode) {
      throw new Error(
        `Only user-uploaded offline Bibles can be deleted ("${codeRaw}" is a built-in Bible or does not exist).`
      );
    }

    const removedVerses = this.offlinePackCounts[exactCode] || 0;
    const safeCode = this.sanitizePackFileCode(exactCode);
    try {
      if (safeCode) {
        const gzPath = path.join(OFFLINE_BIBLES_DIR, `${safeCode}.json.gz`);
        if (fs.existsSync(gzPath)) {
          fs.unlinkSync(gzPath);
        }
      }
    } catch {
      // Ignore filesystem delete errors
    }

    this.offlinePackCache.delete(exactCode);
    delete this.offlinePackCounts[exactCode];
    this.customPackCodes.delete(exactCode);
    this.customCatalog = this.customCatalog.filter((c) => c.code.toLowerCase() !== lower);
    this.verses = [
      ...this.verses.slice(0, INITIAL_VERSES.length),
      ...this.verses
        .slice(INITIAL_VERSES.length)
        .filter((v) => v.translation.toLowerCase() !== lower),
    ];

    this.saveCustomCatalogMetadata();
    this.rebuildIndicesForCodes([exactCode]);

    return { deletedCode: exactCode, removedVerses };
  }
}

export const bibleStore = new VerifiedBibleStore();
