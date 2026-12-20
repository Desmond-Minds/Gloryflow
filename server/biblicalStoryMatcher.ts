export interface BiblicalStoryMatch {
  storyTitle: string;
  book: string;
  chapter: number;
  verse: number;
  score: number;
  reason: string;
}

interface StoryRule {
  title: string;
  book: string;
  chapter: number;
  verse: number;
  pattern: RegExp;
  score: number;
}

const BIBLICAL_STORY_RULES: StoryRule[] = [
  {
    title: 'Parable of the Prodigal Son',
    book: 'Luke',
    chapter: 15,
    verse: 11,
    pattern: /\b(?:prodigal\s+son|lost\s+son|came\s+to\s+himself\s+.*pig|fatted\s+calf)\b/i,
    score: 0.78,
  },
  {
    title: 'Parable of the Good Samaritan',
    book: 'Luke',
    chapter: 10,
    verse: 30,
    pattern: /\b(?:good\s+samaritan|road\s+to\s+jericho|priest\s+and\s+(?:the\s+)?levite\s+passed)\b/i,
    score: 0.78,
  },
  {
    title: 'David and Goliath',
    book: '1 Samuel',
    chapter: 17,
    verse: 45,
    pattern: /\b(?:david\s+and\s+goliath|five\s+smooth\s+stones|slingshot\s+.*giant|uncircumcised\s+philistine)\b/i,
    score: 0.78,
  },
  {
    title: 'Daniel in the Lions’ Den',
    book: 'Daniel',
    chapter: 6,
    verse: 16,
    pattern: /\b(?:daniel\s+in\s+the\s+lions?\s*'?s?\s*den|shut\s+the\s+mouths?\s+of\s+(?:the\s+)?lions?)\b/i,
    score: 0.78,
  },
  {
    title: 'The Fiery Furnace (Shadrach, Meshach & Abednego)',
    book: 'Daniel',
    chapter: 3,
    verse: 17,
    pattern: /\b(?:shadrach|meshach|abednego|fiery\s+furnace|fourth\s+man\s+in\s+the\s+fire)\b/i,
    score: 0.79,
  },
  {
    title: 'Valley of Dry Bones',
    book: 'Ezekiel',
    chapter: 37,
    verse: 1,
    pattern: /\b(?:valley\s+of\s+dry\s+bones|can\s+these\s+(?:dry\s+)?bones\s+live|prophesy\s+to\s+(?:the\s+)?dry\s+bones)\b/i,
    score: 0.79,
  },
  {
    title: 'Feeding of the Five Thousand',
    book: 'John',
    chapter: 6,
    verse: 9,
    pattern: /\b(?:five\s+loaves\s+and\s+two\s+fish|feeding\s+(?:of\s+)?(?:the\s+)?five\s+thousand|5,?000\s+.*loaves)\b/i,
    score: 0.78,
  },
  {
    title: 'The Whole Armor of God',
    book: 'Ephesians',
    chapter: 6,
    verse: 11,
    pattern: /\b(?:whole\s+armou?r\s+of\s+god|breastplate\s+of\s+righteousness|shield\s+of\s+faith|helmet\s+of\s+salvation)\b/i,
    score: 0.79,
  },
  {
    title: 'The Beatitudes',
    book: 'Matthew',
    chapter: 5,
    verse: 3,
    pattern: /\b(?:the\s+beatitudes|sermon\s+on\s+the\s+mount|blessed\s+are\s+the\s+poor\s+in\s+spirit)\b/i,
    score: 0.78,
  },
  {
    title: 'Fruit of the Spirit',
    book: 'Galatians',
    chapter: 5,
    verse: 22,
    pattern: /\b(?:fruit\s+of\s+the\s+spirit|love\s+joy\s+peace\s+longsuffering|love\s+joy\s+peace\s+patience)\b/i,
    score: 0.8,
  },
  {
    title: 'Woman with the Issue of Blood',
    book: 'Mark',
    chapter: 5,
    verse: 25,
    pattern: /\b(?:woman\s+with\s+(?:the\s+)?issue\s+of\s+blood|hem\s+of\s+his\s+garment|twelve\s+years\s+.*bleeding)\b/i,
    score: 0.78,
  },
  {
    title: 'Blind Bartimaeus',
    book: 'Mark',
    chapter: 10,
    verse: 46,
    pattern: /\b(?:blind\s+bartimaeus|bartimaeus|son\s+of\s+david\s+have\s+mercy\s+on\s+me)\b/i,
    score: 0.78,
  },
  {
    title: 'Zacchaeus in the Sycamore Tree',
    book: 'Luke',
    chapter: 19,
    verse: 2,
    pattern: /\b(?:zacchaeus|sycamore\s+tree)\b/i,
    score: 0.77,
  },
  {
    title: 'Raising of Lazarus',
    book: 'John',
    chapter: 11,
    verse: 43,
    pattern: /\b(?:lazarus\s+come\s+forth|four\s+days\s+in\s+the\s+tomb|raising\s+of\s+lazarus)\b/i,
    score: 0.79,
  },
  {
    title: 'Parting of the Red Sea',
    book: 'Exodus',
    chapter: 14,
    verse: 13,
    pattern: /\b(?:parting\s+of\s+the\s+red\s+sea|crossed\s+the\s+red\s+sea|stand\s+still\s+and\s+see\s+the\s+salvation)\b/i,
    score: 0.78,
  },
  {
    title: 'Walls of Jericho',
    book: 'Joshua',
    chapter: 6,
    verse: 20,
    pattern: /\b(?:walls?\s+of\s+jericho|march(?:ed)?\s+around\s+jericho|seven\s+times\s+.*jericho)\b/i,
    score: 0.78,
  },
  {
    title: 'Paul and Silas in Prison',
    book: 'Acts',
    chapter: 16,
    verse: 25,
    pattern: /\b(?:paul\s+and\s+silas|at\s+midnight\s+.*prayed\s+and\s+sang)\b/i,
    score: 0.79,
  },
  {
    title: 'Parable of the Ten Virgins',
    book: 'Matthew',
    chapter: 25,
    verse: 1,
    pattern: /\b(?:ten\s+virgins|five\s+wise\s+and\s+five\s+foolish|oil\s+in\s+(?:their|your)\s+lamps?)\b/i,
    score: 0.78,
  },
  {
    title: 'Parable of the Sower',
    book: 'Matthew',
    chapter: 13,
    verse: 3,
    pattern: /\b(?:parable\s+of\s+the\s+sower|sower\s+went\s+(?:out|forth)\s+to\s+sow)\b/i,
    score: 0.79,
  },
  {
    title: 'Parable of the Talents',
    book: 'Matthew',
    chapter: 25,
    verse: 14,
    pattern: /\b(?:parable\s+of\s+the\s+talents|buried\s+his\s+talent|five\s+talents.*two\s+talents)\b/i,
    score: 0.78,
  },
  {
    title: 'Peter Walking on Water',
    book: 'Matthew',
    chapter: 14,
    verse: 25,
    pattern: /\b(?:peter\s+walk(?:ed|ing)\s+on\s+(?:the\s+)?water|jesus\s+walk(?:ed|ing)\s+on\s+(?:the\s+)?water)\b/i,
    score: 0.77,
  },
  {
    title: 'Day of Pentecost',
    book: 'Acts',
    chapter: 2,
    verse: 1,
    pattern: /\b(?:day\s+of\s+pentecost|upper\s+room\s+.*cloven\s+tongues|rushing\s+mighty\s+wind)\b/i,
    score: 0.78,
  },
  {
    title: 'Elijah on Mount Carmel',
    book: '1 Kings',
    chapter: 18,
    verse: 21,
    pattern: /\b(?:elijah\s+.*mount\s+carmel|prophets\s+of\s+baal|god\s+who\s+answers\s+by\s+fire)\b/i,
    score: 0.78,
  },
  {
    title: 'Noah and the Ark',
    book: 'Genesis',
    chapter: 6,
    verse: 14,
    pattern: /\b(?:noah'?s?\s+ark|story\s+of\s+noah|forty\s+days\s+and\s+forty\s+nights\s+.*flood)\b/i,
    score: 0.76,
  },
  {
    title: 'The Lord Is My Shepherd',
    book: 'Psalms',
    chapter: 23,
    verse: 1,
    pattern: /\b(?:valley\s+of\s+the\s+shadow\s+of\s+death|the\s+lord\s+is\s+my\s+shepherd|cup\s+runneth\s+over)\b/i,
    score: 0.85,
  },
];

/**
 * Ultra-fast (<1ms) biblical story, parable, and theme cue detector.
 * Surfaces verified passages for spoken references to Bible stories & parables.
 */
export function matchBiblicalStoryCue(text: string): BiblicalStoryMatch | null {
  const clean = (text || '').trim();
  if (clean.length < 10) return null;
  for (const rule of BIBLICAL_STORY_RULES) {
    if (rule.pattern.test(clean)) {
      return {
        storyTitle: rule.title,
        book: rule.book,
        chapter: rule.chapter,
        verse: rule.verse,
        score: rule.score,
        reason: `Biblical Story Cue: ${rule.title}`,
      };
    }
  }
  return null;
}
