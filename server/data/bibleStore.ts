import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import type { BibleVerseRecord } from '../../shared/types.ts';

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

export const BIBLE_TRANSLATION_CATALOG: Array<{
  code: string;
  name: string;
  language: string;
  publicDomainApiSlug?: string;
}> = [
  { code: 'KJV', name: 'King James Version (Full 66-Book Offline)', language: 'English', publicDomainApiSlug: 'kjv' },
  { code: 'ASV', name: 'American Standard Version 1901 (Full 66-Book Offline)', language: 'English', publicDomainApiSlug: 'asv' },
  { code: 'BBE', name: 'Bible in Basic English (Full 66-Book Offline)', language: 'English', publicDomainApiSlug: 'bbe' },
  { code: 'BSB', name: 'Berean Standard Bible (Full 66-Book Offline)', language: 'English' },
  { code: 'YLT', name: "Young's Literal Translation (Full 66-Book Offline)", language: 'English', publicDomainApiSlug: 'ylt' },
  { code: 'DBY', name: 'Darby Translation (Full 66-Book Offline)', language: 'English', publicDomainApiSlug: 'darby' },
  { code: 'OEB', name: 'Open English Bible (Offline Pack)', language: 'English', publicDomainApiSlug: 'oeb-us' },
  { code: 'AKJV', name: 'American King James Version (Full 66-Book Offline)', language: 'English' },
  { code: 'UKJV', name: 'Updated King James Version (Full 66-Book Offline)', language: 'English' },
  { code: 'NHEB', name: 'New Heart English Bible (Full 66-Book Offline)', language: 'English' },
  { code: 'Geneva1599', name: '1599 Geneva Bible (Full 66-Book Offline)', language: 'English' },
  { code: 'Webster', name: 'Webster 1833 Bible (Full 66-Book Offline)', language: 'English' },
  { code: 'LITV', name: "Green's Literal Translation (Full 66-Book Offline)", language: 'English' },
  { code: 'MKJV', name: 'Modern King James Version (Full 66-Book Offline)', language: 'English' },
  { code: 'ACV', name: 'A Conservative Version (Full 66-Book Offline)', language: 'English' },
  { code: 'Jubilee2000', name: 'Jubilee Bible 2000 (Full 66-Book Offline)', language: 'English' },
  { code: 'CPDV', name: 'Catholic Public Domain Version (Full Offline)', language: 'English' },
  { code: 'WEB', name: 'World English Bible', language: 'English', publicDomainApiSlug: 'web' },
  { code: 'WEBBE', name: 'World English Bible (British)', language: 'English', publicDomainApiSlug: 'webbe' },
  { code: 'NIV', name: 'New International Version (Licensed Import / KJV Fallback)', language: 'English' },
  { code: 'ESV', name: 'English Standard Version (Licensed Import / KJV Fallback)', language: 'English' },
  { code: 'NKJV', name: 'New King James Version (Licensed Import / KJV Fallback)', language: 'English' },
  { code: 'NLT', name: 'New Living Translation (Licensed Import / BSB Fallback)', language: 'English' },
  { code: 'AMP', name: 'Amplified Bible (Licensed Import / KJV Fallback)', language: 'English' },
  { code: 'NASB', name: 'New American Standard Bible (Licensed Import / ASV Fallback)', language: 'English' },
  { code: 'RSV', name: 'Revised Standard Version (Licensed Import / ASV Fallback)', language: 'English' },
  { code: 'MSG', name: 'The Message (Licensed Import / BBE Fallback)', language: 'English' },
  { code: 'CSB', name: 'Christian Standard Bible (Licensed Import / BSB Fallback)', language: 'English' },
  { code: 'NET', name: 'New English Translation (Licensed Import / BSB Fallback)', language: 'English' },
  { code: 'French', name: 'Bible Darby Française (Full 66-Book Offline)', language: 'French' },
  { code: 'Spanish', name: 'Reina Valera 1909 (Full 66-Book Offline)', language: 'Spanish' },
  { code: 'German', name: 'Schlachter 1951 (Full 66-Book Offline)', language: 'German' },
  { code: 'Yoruba', name: 'Bibeli Mimọ (Yoruba)', language: 'Yoruba' },
  { code: 'Hausa', name: 'Littafi Mai Tsarki (Hausa)', language: 'Hausa' },
  { code: 'Igbo', name: 'Baịbụl Nsọ (Igbo)', language: 'Igbo' },
  { code: 'Pidgin', name: 'Nigerian Pidgin Bible', language: 'Nigerian Pidgin' },
  { code: 'Swahili', name: 'Biblia Takatifu (Swahili)', language: 'Swahili' },
];

type OfflineBibleMap = Record<string, Record<string, Record<string, string>>>;

const OFFLINE_BIBLES_DIR = path.resolve(process.cwd(), 'data', 'offline-bibles');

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

export class VerifiedBibleStore {
  private verses: BibleVerseRecord[] = [...INITIAL_VERSES];
  private offlinePackCache = new Map<string, OfflineBibleMap>();
  private offlinePackCounts: Record<string, number> = {};

  constructor() {
    try {
      const idxFile = path.join(OFFLINE_BIBLES_DIR, 'index.json');
      if (fs.existsSync(idxFile)) {
        this.offlinePackCounts = JSON.parse(fs.readFileSync(idxFile, 'utf-8')) as Record<string, number>;
      }
    } catch {
      this.offlinePackCounts = {};
    }
  }

  private getOfflinePack(code: string): OfflineBibleMap | null {
    const exactCode =
      Object.keys(this.offlinePackCounts).find((k) => k.toLowerCase() === code.toLowerCase()) ||
      code;
    if (this.offlinePackCache.has(exactCode)) {
      return this.offlinePackCache.get(exactCode) || null;
    }
    const gzPath = path.join(OFFLINE_BIBLES_DIR, `${exactCode}.json.gz`);
    if (!fs.existsSync(gzPath)) return null;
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
    const canonicalCode =
      BIBLE_TRANSLATION_CATALOG.find((c) => c.code.toLowerCase() === translationCode.toLowerCase())
        ?.code || translationCode;
    const text = pack[book]?.[String(chapter)]?.[String(verse)];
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
    const seeded = Array.from(new Set(this.verses.map((v) => v.translation)));
    const catalogCodes = BIBLE_TRANSLATION_CATALOG.map((c) => c.code);
    return Array.from(new Set([...catalogCodes, ...seeded]));
  }

  getTranslationCatalog(): Array<{
    code: string;
    name: string;
    language: string;
    cachedVerseCount: number;
    isPublicDomainAutoFetch: boolean;
  }> {
    return BIBLE_TRANSLATION_CATALOG.map((item) => {
      const bundledCount = this.offlinePackCounts[item.code] || 0;
      const inMemCount = this.verses.filter(
        (v) => v.translation.toLowerCase() === item.code.toLowerCase()
      ).length;
      return {
        code: item.code,
        name: item.name,
        language: item.language,
        cachedVerseCount: Math.max(bundledCount, inMemCount),
        isPublicDomainAutoFetch: Boolean(item.publicDomainApiSlug),
      };
    });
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
    for (const v of extra) {
      const exists = this.verses.some(
        (cur) =>
          cur.translation.toLowerCase() === v.translation.toLowerCase() &&
          cur.book.toLowerCase() === v.book.toLowerCase() &&
          cur.chapter === v.chapter &&
          cur.verse === v.verse
      );
      if (!exists) {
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
    for (const [k, v] of Object.entries(BOOK_ALIASES)) {
      if (cleaned.endsWith(' ' + k) || cleaned === k) {
        return v;
      }
    }
    return null;
  }

  private normalizeSpokenNumbers(input: string): string {
    let out = input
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

    // Handle "chapter 3, from verse 16" or "chapter 3 verse 16"
    out = out.replace(/\bchapters?\s+(\d{1,3})\s*,?\s*(?:from\s+)?verses?\s+(\d{1,3})/gi, '$1:$2');
    out = out.replace(/\bchapters?\s+(\d{1,3})/gi, '$1:1');
    out = out.replace(/\bverses?\s+(\d{1,3})/gi, ':$1');
    return out;
  }

  parseSpokenReference(query: string): { book: string; chapter: number; verse: number; translation?: string } | null {
    const normalized = this.normalizeSpokenNumbers(query);
    let translation: string | undefined;
    for (const item of BIBLE_TRANSLATION_CATALOG) {
      if (new RegExp(`\\b${item.code}\\b`, 'i').test(query)) {
        translation = item.code;
        break;
      }
    }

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
    const exact = this.verses.find(
      (v) =>
        v.book.toLowerCase() === canonicalBook.toLowerCase() &&
        v.chapter === chapter &&
        v.verse === verse &&
        v.translation.toLowerCase() === translation.toLowerCase()
    );
    if (exact) return exact;

    const bundledExact = this.lookupInOfflinePack(canonicalBook, chapter, verse, translation);
    if (bundledExact) return bundledExact;

    const catalogEntry = BIBLE_TRANSLATION_CATALOG.find(
      (c) => c.code.toLowerCase() === translation.toLowerCase()
    );
    if (catalogEntry?.publicDomainApiSlug) {
      return null;
    }

    // For licensed translations without custom import, fallback locally to BSB/KJV with transparent label
    const preferredFallbackCode =
      ['NLT', 'MSG', 'CSB', 'NET'].includes(translation.toUpperCase()) ? 'BSB' : 'KJV';
    const bundledFallback =
      this.lookupInOfflinePack(canonicalBook, chapter, verse, preferredFallbackCode) ||
      this.lookupInOfflinePack(canonicalBook, chapter, verse, 'KJV');
    if (bundledFallback) {
      return {
        ...bundledFallback,
        translation: `${bundledFallback.translation} (Fallback for ${translation})`,
      };
    }

    const fallback = this.verses.find(
      (v) =>
        v.book.toLowerCase() === canonicalBook.toLowerCase() &&
        v.chapter === chapter &&
        v.verse === verse
    );
    if (!fallback) return null;
    return {
      ...fallback,
      translation: `${fallback.translation} (Fallback for ${translation})`,
    };
  }

  /**
   * Verified Lookup checking local imported verses + 20 bundled 66-book offline Bibles first (<2ms),
   * then live public-domain Bible verification fallback (bible-api.com).
   */
  async lookupVerseVerified(
    book: string,
    chapter: number,
    verse: number,
    translation = 'KJV'
  ): Promise<BibleVerseRecord | null> {
    const canonicalBook = this.normalizeBook(book) || book;
    const exact = this.verses.find(
      (v) =>
        v.book.toLowerCase() === canonicalBook.toLowerCase() &&
        v.chapter === chapter &&
        v.verse === verse &&
        v.translation.toLowerCase() === translation.toLowerCase()
    );
    if (exact) return exact;

    const bundledExact = this.lookupInOfflinePack(canonicalBook, chapter, verse, translation);
    if (bundledExact) return bundledExact;

    const catalogEntry = BIBLE_TRANSLATION_CATALOG.find(
      (c) => c.code.toLowerCase() === translation.toLowerCase()
    );

    // If it's a licensed unimported translation, return immediate local fallback from bundled BSB/KJV (<2ms)
    if (catalogEntry && !catalogEntry.publicDomainApiSlug && !this.offlinePackCounts[catalogEntry.code]) {
      const fbCode = ['NLT', 'MSG', 'CSB', 'NET'].includes(catalogEntry.code) ? 'BSB' : 'KJV';
      const bundledFb =
        this.lookupInOfflinePack(canonicalBook, chapter, verse, fbCode) ||
        this.lookupInOfflinePack(canonicalBook, chapter, verse, 'KJV');
      if (bundledFb) {
        return {
          ...bundledFb,
          translation: `${bundledFb.translation} (Fallback for ${catalogEntry.code})`,
        };
      }
    }

    const transSlug =
      catalogEntry?.publicDomainApiSlug ||
      (translation.toUpperCase() === 'NLT' || translation.toUpperCase() === 'MSG' ? 'web' : 'kjv');
    const cacheCode = catalogEntry?.publicDomainApiSlug ? catalogEntry.code : transSlug.toUpperCase();

    try {
      const refUrl = `https://bible-api.com/${encodeURIComponent(
        `${canonicalBook} ${chapter}:${verse}`
      )}?translation=${transSlug}`;
      const resp = await fetch(refUrl, { signal: AbortSignal.timeout(3500) });
      if (resp.ok) {
        const data = (await resp.json()) as {
          verses?: Array<{ book_name: string; chapter: number; verse: number; text: string }>;
          text?: string;
        };
        const first = data.verses?.[0];
        const verseText = (first?.text || data.text || '').replace(/\s+/g, ' ').trim();
        if (verseText) {
          const cachedRec: BibleVerseRecord = {
            translation: cacheCode,
            book: first?.book_name || canonicalBook,
            chapter: first?.chapter || chapter,
            verse: first?.verse || verse,
            text: verseText,
          };
          this.loadCustomVerses([cachedRec]);
          if (catalogEntry && !catalogEntry.publicDomainApiSlug) {
            return {
              ...cachedRec,
              translation: `${cacheCode} (Fallback for ${catalogEntry.code})`,
            };
          }
          return cachedRec;
        }
      }
    } catch {
      // Network offline or timeout; fall back to bundled offline packs
    }

    const bundledKjv = this.lookupInOfflinePack(canonicalBook, chapter, verse, 'KJV');
    if (bundledKjv) {
      return {
        ...bundledKjv,
        translation:
          bundledKjv.translation.toLowerCase() === translation.toLowerCase()
            ? bundledKjv.translation
            : `${bundledKjv.translation} (Offline Fallback for ${translation})`,
      };
    }

    const fallback = this.verses.find(
      (v) =>
        v.book.toLowerCase() === canonicalBook.toLowerCase() &&
        v.chapter === chapter &&
        v.verse === verse
    );
    if (!fallback) return null;
    if (fallback.translation.toLowerCase() === translation.toLowerCase()) return fallback;
    return {
      ...fallback,
      translation: `${fallback.translation} (Offline Fallback for ${translation})`,
    };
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

  async lookupAdjacentVerseVerified(
    book: string,
    chapter: number,
    verse: number,
    delta: number,
    translation = 'KJV'
  ): Promise<BibleVerseRecord | null> {
    const nextVerseNum = Math.max(1, verse + delta);
    return this.lookupVerseVerified(book, chapter, nextVerseNum, translation);
  }

  async searchByTextOrPhraseAsync(
    query: string,
    translation = 'KJV',
    limit = 6
  ): Promise<Array<BibleVerseRecord & { score: number }>> {
    const parsed = this.parseSpokenReference(query);
    if (parsed) {
      const direct = await this.lookupVerseVerified(
        parsed.book,
        parsed.chapter,
        parsed.verse,
        parsed.translation || translation
      );
      if (direct) {
        return [{ ...direct, score: 1.0 }];
      }
    }
    return this.searchByTextOrPhrase(query, translation, limit);
  }

  searchByTextOrPhrase(query: string, translation = 'KJV', limit = 6): Array<BibleVerseRecord & { score: number }> {
    const parsed = this.parseSpokenReference(query);
    if (parsed) {
      const direct = this.lookupVerse(parsed.book, parsed.chapter, parsed.verse, parsed.translation || translation);
      if (direct) {
        return [{ ...direct, score: 1.0 }];
      }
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
      const refString = `${v.book} ${v.chapter}:${v.verse}`.toLowerCase();
      if (refString.includes(query.toLowerCase())) hits += qTokens.length;
      if (hits > 0) {
        const score = Number((hits / Math.max(qTokens.length, 3)).toFixed(2));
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

    // Also search the full 31,102-verse bundled offline pack for the requested translation (or KJV)
    const packCode = this.offlinePackCounts[translation] ? translation : 'KJV';
    const pack = this.getOfflinePack(packCode);
    if (pack) {
      for (const [bName, chapters] of Object.entries(pack)) {
        for (const [cNum, versesObj] of Object.entries(chapters)) {
          for (const [vNum, vText] of Object.entries(versesObj)) {
            addCandidate({
              translation: packCode,
              book: bName,
              chapter: Number(cNum),
              verse: Number(vNum),
              text: vText,
            });
          }
        }
      }
    }

    return scored.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  importFromContent(
    format: 'json' | 'csv' | 'usfm' | 'osis',
    translationName: string,
    rawContent: string
  ): number {
    const imported: BibleVerseRecord[] = [];
    if (format === 'json') {
      const parsed = JSON.parse(rawContent) as Array<Partial<BibleVerseRecord>>;
      for (const item of parsed) {
        if (item.book && item.chapter && item.verse && item.text) {
          imported.push({
            translation: item.translation || translationName,
            book: this.normalizeBook(item.book) || item.book,
            chapter: Number(item.chapter),
            verse: Number(item.verse),
            text: String(item.text).trim(),
          });
        }
      }
    } else if (format === 'csv') {
      const lines = rawContent.split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        const parts = line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
        if (parts.length >= 4) {
          const [book, ch, vs, ...rest] = parts;
          const chapter = Number(ch.trim());
          const verse = Number(vs.trim());
          if (!Number.isNaN(chapter) && !Number.isNaN(verse)) {
            imported.push({
              translation: translationName,
              book: this.normalizeBook(book.replace(/"/g, '')) || book.replace(/"/g, '').trim(),
              chapter,
              verse,
              text: rest.join(',').replace(/^"|"$/g, '').trim(),
            });
          }
        }
      }
    } else if (format === 'usfm') {
      let currentBook = 'Unknown';
      let currentChapter = 1;
      for (const line of rawContent.split(/\r?\n/)) {
        const idMatch = line.match(/^\\id\s+([A-Z0-9]+)/i);
        if (idMatch) {
          currentBook = this.normalizeBook(idMatch[1]) || idMatch[1];
        }
        const chMatch = line.match(/^\\c\s+(\d+)/);
        if (chMatch) {
          currentChapter = Number(chMatch[1]);
        }
        const vMatch = line.match(/^\\v\s+(\d+)\s+(.+)/);
        if (vMatch) {
          imported.push({
            translation: translationName,
            book: currentBook,
            chapter: currentChapter,
            verse: Number(vMatch[1]),
            text: vMatch[2].replace(/\\[a-z0-9*]+\s?/gi, '').trim(),
          });
        }
      }
    } else if (format === 'osis') {
      const verseRx = /<verse[^>]*osisID="([^".]+)\.(\d+)\.(\d+)"[^>]*>([\s\S]*?)<\/verse>/gi;
      let m: RegExpExecArray | null;
      while ((m = verseRx.exec(rawContent)) !== null) {
        imported.push({
          translation: translationName,
          book: this.normalizeBook(m[1]) || m[1],
          chapter: Number(m[2]),
          verse: Number(m[3]),
          text: m[4].replace(/<[^>]+>/g, '').trim(),
        });
      }
    }

    this.loadCustomVerses(imported);
    return imported.length;
  }
}

export const bibleStore = new VerifiedBibleStore();
