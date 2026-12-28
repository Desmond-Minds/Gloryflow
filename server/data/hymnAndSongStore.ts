import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import type { SongRecord, SongSection, UploadedHymnalInfo } from '../../shared/types.ts';
import { DATA_DIR } from './persistence.ts';

const INITIAL_SONGS: SongRecord[] = [
  {
    id: 'hymn-sss-873',
    title: 'Blessed Assurance (Jesus Is Mine)',
    artistOrAuthor: 'Fanny J. Crosby / Phoebe Knapp',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 873,
    tune: 'Assurance',
    meter: '9.10.9.9 with Refrain',
    tempoBpm: 78,
    openingLine: 'Blessed assurance, Jesus is mine',
    copyright: 'Public Domain',
    source: 'Offline Hymnal Archive',
    defaultArrangement: ['stanza-1', 'refrain', 'stanza-2', 'refrain', 'stanza-3', 'refrain'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Blessed assurance, Jesus is mine!',
          'O what a foretaste of glory divine!',
          'Heir of salvation, purchase of God,',
          'Born of His Spirit, washed in His blood.',
        ],
      },
      {
        id: 'refrain',
        label: 'Refrain',
        type: 'refrain',
        lines: [
          'This is my story, this is my song,',
          'Praising my Savior all the day long;',
          'This is my story, this is my song,',
          'Praising my Savior all the day long.',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Perfect submission, perfect delight,',
          'Visions of rapture now burst on my sight;',
          'Angels descending bring from above',
          'Echoes of mercy, whispers of love.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Perfect submission, all is at rest;',
          'I in my Savior am happy and blest,',
          'Watching and waiting, looking above,',
          'Filled with His goodness, lost in His love.',
        ],
      },
    ],
  },
  {
    id: 'hymn-sss-319',
    title: 'What a Friend We Have in Jesus',
    artistOrAuthor: 'Joseph M. Scriven / Charles C. Converse',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 319,
    tune: 'Converse',
    meter: '8.7.8.7 D',
    tempoBpm: 76,
    openingLine: 'What a friend we have in Jesus',
    copyright: 'Public Domain',
    source: 'Offline Hymnal Archive',
    defaultArrangement: ['stanza-1', 'stanza-2', 'stanza-3'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'What a friend we have in Jesus,',
          'All our sins and griefs to bear!',
          'What a privilege to carry',
          'Everything to God in prayer!',
        ],
      },
      {
        id: 'stanza-1b',
        label: 'Stanza 1 (cont.)',
        type: 'stanza',
        lines: [
          'O what peace we often forfeit,',
          'O what needless pain we bear,',
          'All because we do not carry',
          'Everything to God in prayer!',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Have we trials and temptations?',
          'Is there trouble anywhere?',
          'We should never be discouraged;',
          'Take it to the Lord in prayer.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Are we weak and heavy-laden,',
          'Cumbered with a load of care?',
          'Precious Savior, still our refuge—',
          'Take it to the Lord in prayer.',
        ],
      },
    ],
  },
  {
    id: 'hymn-sss-22',
    title: 'Holy, Holy, Holy! Lord God Almighty',
    artistOrAuthor: 'Reginald Heber / John B. Dykes',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 22,
    tune: 'Nicaea',
    meter: '11.12.12.10',
    tempoBpm: 84,
    openingLine: 'Holy, holy, holy, Lord God Almighty',
    copyright: 'Public Domain',
    source: 'Offline Hymnal Archive',
    defaultArrangement: ['stanza-1', 'stanza-2', 'stanza-3', 'stanza-4'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Holy, holy, holy! Lord God Almighty!',
          'Early in the morning our song shall rise to Thee;',
          'Holy, holy, holy! merciful and mighty!',
          'God in three Persons, blessed Trinity!',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Holy, holy, holy! all the saints adore Thee,',
          'Casting down their golden crowns around the glassy sea;',
          'Cherubim and seraphim falling down before Thee,',
          'Which wert, and art, and evermore shalt be.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Holy, holy, holy! though the darkness hide Thee,',
          'Though the eye of sinful man Thy glory may not see;',
          'Only Thou art holy; there is none beside Thee,',
          'Perfect in power, in love, and purity.',
        ],
      },
      {
        id: 'stanza-4',
        label: 'Stanza 4',
        type: 'stanza',
        lines: [
          'Holy, holy, holy! Lord God Almighty!',
          'All Thy works shall praise Thy name, in earth, and sky, and sea;',
          'Holy, holy, holy! merciful and mighty!',
          'God in three Persons, blessed Trinity!',
        ],
      },
    ],
  },
  {
    id: 'hymn-sss-894',
    title: 'Amazing Grace (How Sweet the Sound)',
    artistOrAuthor: 'John Newton',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 894,
    tune: 'New Britain',
    meter: '8.6.8.6 (CM)',
    tempoBpm: 72,
    openingLine: 'Amazing grace, how sweet the sound',
    copyright: 'Public Domain',
    source: 'Offline Hymnal Archive',
    defaultArrangement: ['stanza-1', 'stanza-2', 'stanza-3', 'stanza-4'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Amazing grace! how sweet the sound,',
          'That saved a wretch like me!',
          'I once was lost, but now am found;',
          'Was blind, but now I see.',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          "'Twas grace that taught my heart to fear,",
          'And grace my fears relieved;',
          'How precious did that grace appear',
          'The hour I first believed!',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Through many dangers, toils, and snares,',
          'I have already come;',
          "'Tis grace hath brought me safe thus far,",
          'And grace will lead me home.',
        ],
      },
      {
        id: 'stanza-4',
        label: 'Stanza 4',
        type: 'stanza',
        lines: [
          "When we've been there ten thousand years,",
          'Bright shining as the sun,',
          "We've no less days to sing God's praise",
          'Than when we first begun.',
        ],
      },
    ],
  },
  {
    id: 'hymn-sss-237',
    title: 'Rock of Ages, Cleft for Me',
    artistOrAuthor: 'Augustus M. Toplady',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 237,
    tune: 'Toplady',
    meter: '7.7.7.7.7.7',
    tempoBpm: 74,
    openingLine: 'Rock of Ages, cleft for me',
    copyright: 'Public Domain',
    source: 'Offline Hymnal Archive',
    defaultArrangement: ['stanza-1', 'stanza-2', 'stanza-3'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Rock of Ages, cleft for me,',
          'Let me hide myself in Thee;',
          'Let the water and the blood,',
          'From Thy wounded side which flowed,',
          'Be of sin the double cure;',
          'Save from wrath and make me pure.',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Not the labors of my hands',
          'Can fulfill Thy law’s demands;',
          'Could my zeal no respite know,',
          'Could my tears forever flow,',
          'All for sin could not atone;',
          'Thou must save, and Thou alone.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Nothing in my hand I bring,',
          'Simply to the cross I cling;',
          'Naked, come to Thee for dress;',
          'Helpless, look to Thee for grace;',
          'Foul, I to the fountain fly;',
          'Wash me, Savior, or I die.',
        ],
      },
    ],
  },
  {
    id: 'hymn-baptist-200',
    title: 'How Great Thou Art',
    artistOrAuthor: 'Carl Boberg / Stuart K. Hine',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Baptist Hymnal',
    hymnNumber: 200,
    tune: 'O Store Gud',
    meter: '11.10.11.10 with Refrain',
    tempoBpm: 68,
    openingLine: 'O Lord my God, when I in awesome wonder',
    copyright: 'Licensed Church Presentation Edition',
    source: 'Offline Baptist Hymnal',
    defaultArrangement: ['stanza-1', 'refrain', 'stanza-2', 'refrain', 'stanza-3', 'refrain'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'O Lord my God, when I in awesome wonder',
          'Consider all the worlds Thy hands have made,',
          'I see the stars, I hear the rolling thunder,',
          'Thy power throughout the universe displayed.',
        ],
      },
      {
        id: 'refrain',
        label: 'Refrain',
        type: 'refrain',
        lines: [
          'Then sings my soul, my Savior God, to Thee:',
          'How great Thou art, how great Thou art!',
          'Then sings my soul, my Savior God, to Thee:',
          'How great Thou art, how great Thou art!',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'And when I think that God, His Son not sparing,',
          'Sent Him to die, I scarce can take it in;',
          'That on the cross, my burden gladly bearing,',
          'He bled and died to take away my sin.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'When Christ shall come with shout of acclamation',
          'And take me home, what joy shall fill my heart!',
          'Then I shall bow in humble adoration,',
          'And there proclaim, my God, how great Thou art!',
        ],
      },
    ],
  },
  {
    id: 'hymn-sss-901',
    title: 'It Is Well with My Soul',
    artistOrAuthor: 'Horatio G. Spafford / Philip P. Bliss',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 901,
    tune: 'Ville du Havre',
    meter: '11.8.11.9 with Refrain',
    tempoBpm: 70,
    openingLine: 'When peace like a river attendeth my way',
    copyright: 'Public Domain',
    source: 'Offline Hymnal Archive',
    defaultArrangement: ['stanza-1', 'refrain', 'stanza-2', 'refrain', 'stanza-3', 'refrain'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'When peace like a river attendeth my way,',
          'When sorrows like sea billows roll;',
          'Whatever my lot, Thou hast taught me to say,',
          'It is well, it is well with my soul.',
        ],
      },
      {
        id: 'refrain',
        label: 'Refrain',
        type: 'refrain',
        lines: [
          'It is well with my soul,',
          'It is well, it is well with my soul.',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Though Satan should buffet, though trials should come,',
          'Let this blest assurance control,',
          'That Christ hath regarded my helpless estate,',
          'And hath shed His own blood for my soul.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'My sin, oh, the bliss of this glorious thought!',
          'My sin, not in part but the whole,',
          'Is nailed to the cross, and I bear it no more,',
          'Praise the Lord, praise the Lord, O my soul!',
        ],
      },
    ],
  },
  {
    id: 'hymn-classic-faithfulness',
    title: 'Great Is Thy Faithfulness',
    artistOrAuthor: 'Thomas O. Chisholm',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Classic Hymns',
    tune: 'Faithfulness',
    meter: '11.10.11.10 with Refrain',
    tempoBpm: 74,
    openingLine: 'Great is Thy faithfulness, O God my Father',
    copyright: 'Public Domain / Offline Hymnal',
    source: 'Offline Classic Hymnal',
    defaultArrangement: ['stanza-1', 'refrain', 'stanza-2', 'refrain', 'stanza-3', 'refrain'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Great is Thy faithfulness, O God my Father,',
          'There is no shadow of turning with Thee;',
          'Thou changest not, Thy compassions, they fail not;',
          'As Thou hast been, Thou forever wilt be.',
        ],
      },
      {
        id: 'refrain',
        label: 'Refrain',
        type: 'refrain',
        lines: [
          'Great is Thy faithfulness! Great is Thy faithfulness!',
          'Morning by morning new mercies I see;',
          'All I have needed Thy hand hath provided;',
          'Great is Thy faithfulness, Lord, unto me!',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Summer and winter, and springtime and harvest,',
          'Sun, moon and stars in their courses above,',
          'Join with all nature in manifold witness',
          'To Thy great faithfulness, mercy and love.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Pardon for sin and a peace that endureth,',
          'Thy own dear presence to cheer and to guide;',
          'Strength for today and bright hope for tomorrow,',
          'Blessings all mine, with ten thousand beside!',
        ],
      },
    ],
  },
  {
    id: 'hymn-methodist-88',
    title: 'Crown Him with Many Crowns',
    artistOrAuthor: 'Matthew Bridges / George J. Elvey',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Methodist Hymn Book',
    hymnNumber: 88,
    tune: 'Diademata',
    meter: 'S.M.D.',
    tempoBpm: 96,
    openingLine: 'Crown Him with many crowns',
    copyright: 'Public Domain',
    source: 'Offline Methodist Hymnal',
    defaultArrangement: ['stanza-1', 'stanza-2', 'stanza-3'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Crown Him with many crowns, the Lamb upon His throne.',
          'Hark! how the heavenly anthem drowns all music but its own.',
          'Awake, my soul, and sing of Him who died for thee,',
          'And hail Him as thy matchless King through all eternity.',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Crown Him the Lord of life, who triumphed o’er the grave,',
          'And rose victorious in the strife for those He came to save.',
          'His glories now we sing, who died, and rose on high,',
          'Who died eternal life to bring, and lives that death may die.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Crown Him the Lord of love, behold His hands and side,',
          'Those wounds, yet visible above, in beauty glorified.',
          'All hail, Redeemer, hail! For Thou hast died for me;',
          'Thy praise and glory shall not fail throughout eternity.',
        ],
      },
    ],
  },
  {
    id: 'hymn-classic-be-thou-my-vision',
    title: 'Be Thou My Vision',
    artistOrAuthor: 'Irish Hymn / Mary E. Byrne',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Classic Hymns',
    tune: 'Slane',
    meter: '10.10.10.10',
    tempoBpm: 72,
    openingLine: 'Be Thou my Vision, O Lord of my heart',
    copyright: 'Public Domain',
    source: 'Offline Hymnal Archive',
    defaultArrangement: ['stanza-1', 'stanza-2', 'stanza-3'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Be Thou my Vision, O Lord of my heart;',
          'Naught be all else to me, save that Thou art—',
          'Thou my best thought, by day or by night,',
          'Waking or sleeping, Thy presence my light.',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Be Thou my Wisdom, and Thou my true Word;',
          'I ever with Thee and Thou with me, Lord;',
          'Thou my great Father, I Thy true son;',
          'Thou in me dwelling, and I with Thee one.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'High King of Heaven, my victory won,',
          'May I reach Heaven’s joys, O bright Heaven’s Sun!',
          'Heart of my own heart, whatever befall,',
          'Still be my Vision, O Ruler of all.',
        ],
      },
    ],
  },
  {
    id: 'hymn-sss-23',
    title: 'To God Be the Glory',
    artistOrAuthor: 'Fanny J. Crosby / William H. Doane',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 23,
    tune: 'To God Be the Glory',
    meter: '11.11.11.11 with Refrain',
    tempoBpm: 102,
    openingLine: 'To God be the glory, great things He hath done',
    copyright: 'Public Domain',
    source: 'Offline Hymnal Archive',
    defaultArrangement: ['stanza-1', 'refrain', 'stanza-2', 'refrain', 'stanza-3', 'refrain'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'To God be the glory, great things He hath done!',
          'So loved He the world that He gave us His Son,',
          'Who yielded His life an atonement for sin,',
          'And opened the life-gate that all may go in.',
        ],
      },
      {
        id: 'refrain',
        label: 'Refrain',
        type: 'refrain',
        lines: [
          'Praise the Lord, praise the Lord, let the earth hear His voice!',
          'Praise the Lord, praise the Lord, let the people rejoice!',
          'O come to the Father through Jesus the Son,',
          'And give Him the glory, great things He hath done!',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'O perfect redemption, the purchase of blood,',
          'To every believer the promise of God;',
          'The vilest offender who truly believes,',
          'That moment from Jesus a pardon receives.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Great things He hath taught us, great things He hath done,',
          'And great our rejoicing through Jesus the Son;',
          'But purer, and higher, and greater will be',
          'Our wonder, our transport, when Jesus we see.',
        ],
      },
    ],
  },
  {
    id: 'hymn-sss-642',
    title: 'Trust and Obey',
    artistOrAuthor: 'John H. Sammis / Daniel B. Towner',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 642,
    tune: 'Trust and Obey',
    meter: '6.6.9 D with Refrain',
    tempoBpm: 92,
    openingLine: 'When we walk with the Lord in the light of His word',
    copyright: 'Public Domain',
    source: 'Offline Hymnal Archive',
    defaultArrangement: ['stanza-1', 'refrain', 'stanza-2', 'refrain', 'stanza-3', 'refrain'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'When we walk with the Lord in the light of His Word,',
          'What a glory He sheds on our way!',
          'While we do His good will, He abides with us still,',
          'And with all who will trust and obey.',
        ],
      },
      {
        id: 'refrain',
        label: 'Refrain',
        type: 'refrain',
        lines: [
          'Trust and obey, for there’s no other way',
          'To be happy in Jesus, but to trust and obey.',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Not a shadow can rise, not a cloud in the skies,',
          'But His smile quickly drives it away;',
          'Not a doubt or a fear, not a sigh or a tear,',
          'Can abide while we trust and obey.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Then in fellowship sweet we will sit at His feet,',
          'Or we’ll walk by His side in the way;',
          'What He says we will do, where He sends we will go;',
          'Never fear, only trust and obey.',
        ],
      },
    ],
  },
  {
    id: 'hymn-redemption-112',
    title: 'Stand Up, Stand Up for Jesus',
    artistOrAuthor: 'George Duffield / George J. Webb',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Redemption Hymnal',
    hymnNumber: 112,
    tune: 'Webb',
    meter: '7.6.7.6 D',
    tempoBpm: 104,
    openingLine: 'Stand up, stand up for Jesus, ye soldiers of the cross',
    copyright: 'Public Domain',
    source: 'Offline Redemption Hymnal',
    defaultArrangement: ['stanza-1', 'stanza-2', 'stanza-3'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Stand up, stand up for Jesus, ye soldiers of the cross;',
          'Lift high His royal banner, it must not suffer loss:',
          'From victory unto victory His army shall He lead,',
          'Till every foe is vanquished, and Christ is Lord indeed.',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Stand up, stand up for Jesus, the trumpet call obey;',
          'Forth to the mighty conflict, in this His glorious day:',
          'Ye that are men now serve Him against unnumbered foes;',
          'Let courage rise with danger, and strength to strength oppose.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Stand up, stand up for Jesus, stand in His strength alone;',
          'The arm of flesh will fail you, ye dare not trust your own:',
          'Put on the gospel armor, each piece put on with prayer;',
          'Where duty calls or danger, be never wanting there.',
        ],
      },
    ],
  },
  {
    id: 'hymn-anglican-45',
    title: 'Praise to the Lord, the Almighty',
    artistOrAuthor: 'Joachim Neander / Catherine Winkworth',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Anglican Hymnal',
    hymnNumber: 45,
    tune: 'Lobe den Herren',
    meter: '14.14.4.7.8',
    tempoBpm: 94,
    openingLine: 'Praise to the Lord, the Almighty, the King of creation',
    copyright: 'Public Domain',
    source: 'Offline Anglican Hymnal',
    defaultArrangement: ['stanza-1', 'stanza-2', 'stanza-3'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Praise to the Lord, the Almighty, the King of creation!',
          'O my soul, praise Him, for He is thy health and salvation!',
          'All ye who hear, now to His temple draw near;',
          'Join me in glad adoration!',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Praise to the Lord, who o’er all things so wondrously reigneth,',
          'Shelters thee under His wings, yea, so gently sustaineth!',
          'Hast thou not seen how thy desires e’er have been',
          'Granted in what He ordaineth?',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Praise to the Lord! O let all that is in me adore Him!',
          'All that hath life and breath, come now with praises before Him!',
          'Let the Amen sound from His people again:',
          'Gladly for aye we adore Him.',
        ],
      },
    ],
  },
  {
    id: 'hymn-baptist-304',
    title: 'Leaning on the Everlasting Arms',
    artistOrAuthor: 'Elisha A. Hoffman / Anthony J. Showalter',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Baptist Hymnal',
    hymnNumber: 304,
    tune: 'Showalter',
    meter: '10.9.10.9 with Refrain',
    tempoBpm: 98,
    openingLine: 'What a fellowship, what a joy divine',
    copyright: 'Public Domain',
    source: 'Offline Baptist Hymnal',
    defaultArrangement: ['stanza-1', 'refrain', 'stanza-2', 'refrain', 'stanza-3', 'refrain'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'What a fellowship, what a joy divine,',
          'Leaning on the everlasting arms;',
          'What a blessedness, what a peace is mine,',
          'Leaning on the everlasting arms.',
        ],
      },
      {
        id: 'refrain',
        label: 'Refrain',
        type: 'refrain',
        lines: [
          'Leaning, leaning, safe and secure from all alarms;',
          'Leaning, leaning, leaning on the everlasting arms.',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'O how sweet to walk in this pilgrim way,',
          'Leaning on the everlasting arms;',
          'O how bright the path grows from day to day,',
          'Leaning on the everlasting arms.',
        ],
      },
      {
        id: 'stanza-3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'What have I to dread, what have I to fear,',
          'Leaning on the everlasting arms?',
          'I have blessed peace with my Lord so near,',
          'Leaning on the everlasting arms.',
        ],
      },
    ],
  },
  {
    id: 'hymn-yoruba-45',
    title: 'Oluwa Fi Ibukun Fun Wa',
    artistOrAuthor: 'Yoruba Hymnal Tradition',
    category: 'hymn',
    language: 'Yoruba',
    hymnalEdition: 'Yoruba Baptist Hymnal',
    hymnNumber: 45,
    tempoBpm: 76,
    openingLine: 'Oluwa fi ibukun fun wa',
    copyright: 'Public Domain',
    source: 'Offline Yoruba Hymnal',
    defaultArrangement: ['stanza-1', 'stanza-2'],
    sections: [
      {
        id: 'stanza-1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Oluwa fi ibukun fun wa,',
          'Ki O si pa wa mo ninu ife Re;',
          'Tan imole oju Re si wa,',
          'Ki O si fun wa ni alafia Re.',
        ],
      },
      {
        id: 'stanza-2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Ogo ni fun Baba ati Omo,',
          'Ati fun Emi Mimo;',
          'Bi o ti wa li atetekose,',
          'Be ni o wa titi laelae. Amin.',
        ],
      },
    ],
  },
  {
    id: 'song-way-maker',
    title: 'Way Maker',
    artistOrAuthor: 'Sinach',
    category: 'african_worship',
    language: 'English',
    tempoBpm: 68,
    openingLine: 'You are here moving in our midst',
    copyright: 'Church CCLI Licensed Library',
    source: 'Offline Worship Library',
    defaultArrangement: ['verse-1', 'chorus', 'verse-2', 'chorus', 'bridge', 'chorus'],
    sections: [
      {
        id: 'verse-1',
        label: 'Verse 1',
        type: 'verse',
        lines: [
          'You are here, moving in our midst',
          'I worship You, I worship You',
          'You are here, working in this place',
          'I worship You, I worship You',
        ],
      },
      {
        id: 'chorus',
        label: 'Chorus',
        type: 'chorus',
        lines: [
          'Way maker, miracle worker, promise keeper',
          'Light in the darkness, my God, that is who You are',
          'Way maker, miracle worker, promise keeper',
          'Light in the darkness, my God, that is who You are',
        ],
      },
      {
        id: 'verse-2',
        label: 'Verse 2',
        type: 'verse',
        lines: [
          'You are here, touching every heart',
          'I worship You, I worship You',
          'You are here, healing every heart',
          'I worship You, I worship You',
        ],
      },
      {
        id: 'bridge',
        label: 'Bridge',
        type: 'bridge',
        lines: [
          "Even when I don't see it, You're working",
          "Even when I don't feel it, You're working",
          'You never stop, You never stop working',
          'You never stop, You never stop working',
        ],
      },
    ],
  },
  {
    id: 'song-goodness-of-god',
    title: 'Goodness of God',
    artistOrAuthor: 'Jenn Johnson / Bethel Music',
    category: 'contemporary',
    language: 'English',
    tempoBpm: 64,
    openingLine: 'I love You Lord Oh Your mercy never fails me',
    copyright: 'Church CCLI Licensed Library',
    source: 'Offline Worship Library',
    defaultArrangement: ['verse-1', 'chorus', 'verse-2', 'chorus', 'bridge', 'chorus'],
    sections: [
      {
        id: 'verse-1',
        label: 'Verse 1',
        type: 'verse',
        lines: [
          'I love You, Lord, oh Your mercy never fails me',
          'All my days I have been held in Your hands',
          'From the moment that I wake up until I lay my head',
          'I will sing of the goodness of God',
        ],
      },
      {
        id: 'chorus',
        label: 'Chorus',
        type: 'chorus',
        lines: [
          'All my life You have been faithful',
          'All my life You have been so, so good',
          'With every breath that I am able',
          'I will sing of the goodness of God',
        ],
      },
      {
        id: 'verse-2',
        label: 'Verse 2',
        type: 'verse',
        lines: [
          'I love Your voice, You have led me through the fire',
          'In darkest night You are close like no other',
          "I've known You as a Father, I've known You as a Friend",
          'I have lived in the goodness of God',
        ],
      },
      {
        id: 'bridge',
        label: 'Bridge',
        type: 'bridge',
        lines: [
          'Your goodness is running after, it is running after me',
          'Your goodness is running after, it is running after me',
          'With my life laid down I am surrendered now, I give You everything',
          'Your goodness is running after, it is running after me',
        ],
      },
    ],
  },
  {
    id: 'song-imela',
    title: 'Imela (Thank You)',
    artistOrAuthor: 'Nathaniel Bassey ft. Enitan Adaba',
    category: 'nigerian_praise',
    language: 'Igbo / English',
    tempoBpm: 70,
    openingLine: 'When I think upon Your goodness',
    copyright: 'Church Worship Library',
    source: 'Offline African Gospel Archive',
    defaultArrangement: ['verse-1', 'chorus', 'bridge', 'chorus'],
    sections: [
      {
        id: 'verse-1',
        label: 'Verse 1',
        type: 'verse',
        lines: [
          'When I think upon Your goodness',
          'And Your faithfulness each day',
          "I'm convinced it's not because I am worthy",
          'To receive the kind of love that You give',
        ],
      },
      {
        id: 'chorus',
        label: 'Chorus',
        type: 'chorus',
        lines: [
          'Imela, Imela',
          'Okaka, Onyekeruwa',
          'Imela, Imela',
          'Eze mo, Imela',
        ],
      },
      {
        id: 'bridge',
        label: 'Bridge',
        type: 'bridge',
        lines: [
          'Who am I to sing Your praises',
          'The One who hears when I call',
          'Is it true that You are thinking of me',
          'How You love me, it amazes me',
        ],
      },
    ],
  },
  {
    id: 'song-kabiyesi',
    title: 'Kabiyesi O (Yoruba Praise Chorus)',
    artistOrAuthor: 'Traditional Nigerian Worship',
    category: 'nigerian_praise',
    language: 'Yoruba / English',
    tempoBpm: 118,
    openingLine: 'Kabiyesi o, Hosanna o',
    copyright: 'Traditional Congregational Chorus',
    source: 'Offline Nigerian Praise Archive',
    defaultArrangement: ['chorus', 'verse-1', 'chorus'],
    sections: [
      {
        id: 'chorus',
        label: 'Chorus',
        type: 'chorus',
        lines: [
          'Kabiyesi o, Hosanna o',
          'Eyin ni Jesu Oba awon oba',
          'Kabiyesi o, Hosanna o',
          'Eyin ni Jesu Oba awon oba',
        ],
      },
      {
        id: 'verse-1',
        label: 'Verse 1',
        type: 'verse',
        lines: [
          'Oba to n gbani la, a juba Re',
          'Oba to n wo ni san, a yin O logo',
          'We lift Your name higher above all kings',
          'Forever You reign in majesty',
        ],
      },
    ],
  },
  {
    id: 'song-alpha-omega',
    title: 'You Are Alpha and Omega',
    artistOrAuthor: 'Israel Houghton / Traditional Worship',
    category: 'contemporary',
    language: 'English',
    tempoBpm: 66,
    openingLine: 'You are Alpha and Omega, we worship You our Lord',
    copyright: 'Church Worship Library',
    source: 'Offline Worship Library',
    defaultArrangement: ['chorus', 'bridge', 'chorus'],
    sections: [
      {
        id: 'chorus',
        label: 'Chorus',
        type: 'chorus',
        lines: [
          'You are Alpha and Omega,',
          'We worship You, our Lord,',
          'You are worthy to be praised.',
        ],
      },
      {
        id: 'bridge',
        label: 'Refrain',
        type: 'refrain',
        lines: [
          'We give You all the glory,',
          'We worship You, our Lord,',
          'You are worthy to be praised.',
        ],
      },
    ],
  },
  {
    id: 'song-nara-ekele',
    title: 'Nara (Receive Our Praise)',
    artistOrAuthor: 'Tim Godfrey / Travis Greene',
    category: 'nigerian_praise',
    language: 'Igbo / English',
    tempoBpm: 116,
    openingLine: 'What shall I render to Jehovah',
    copyright: 'Church Worship Library',
    source: 'Offline Nigerian Praise Archive',
    defaultArrangement: ['verse-1', 'chorus'],
    sections: [
      {
        id: 'verse-1',
        label: 'Verse 1',
        type: 'verse',
        lines: [
          'What shall I render to Jehovah',
          'For He has done so very much for me',
          'What shall I render to Jehovah',
          'For He has done so very much for me',
        ],
      },
      {
        id: 'chorus',
        label: 'Chorus',
        type: 'chorus',
        lines: [
          'Nara, nara ekele mo (Ekele mo)',
          'Nara ekele mo, Nara ekele mo',
        ],
      },
    ],
  },
  {
    id: 'song-10000-reasons',
    title: '10,000 Reasons (Bless the Lord)',
    artistOrAuthor: 'Matt Redman / Jonas Myrin',
    category: 'contemporary',
    language: 'English',
    tempoBpm: 73,
    openingLine: 'Bless the Lord O my soul O my soul',
    copyright: 'Church CCLI Licensed Library',
    source: 'Offline Worship Library',
    defaultArrangement: ['chorus', 'verse-1', 'chorus', 'verse-2', 'chorus'],
    sections: [
      {
        id: 'chorus',
        label: 'Chorus',
        type: 'chorus',
        lines: [
          'Bless the Lord, O my soul, O my soul,',
          'Worship His holy name.',
          'Sing like never before, O my soul,',
          'I’ll worship Your holy name.',
        ],
      },
      {
        id: 'verse-1',
        label: 'Verse 1',
        type: 'verse',
        lines: [
          'The sun comes up, it’s a new day dawning;',
          'It’s time to sing Your song again.',
          'Whatever may pass, and whatever lies before me,',
          'Let me be singing when the evening comes.',
        ],
      },
      {
        id: 'verse-2',
        label: 'Verse 2',
        type: 'verse',
        lines: [
          'You’re rich in love, and You’re slow to anger.',
          'Your name is great, and Your heart is kind.',
          'For all Your goodness, I will keep on singing;',
          'Ten thousand reasons for my heart to find.',
        ],
      },
    ],
  },
  {
    id: 'song-excess-love',
    title: 'Excess Love',
    artistOrAuthor: 'Mercy Chinwo',
    category: 'nigerian_praise',
    language: 'English',
    tempoBpm: 76,
    openingLine: 'Your love is kind, Your love is patient',
    copyright: 'Church Worship Library',
    source: 'Offline Nigerian Praise Archive',
    defaultArrangement: ['verse-1', 'chorus'],
    sections: [
      {
        id: 'verse-1',
        label: 'Verse 1',
        type: 'verse',
        lines: [
          'Your love is kind, Your love is patient,',
          'You fill my heart with so much peace and joy;',
          'You’re amazing, You make my life feel brand new.',
        ],
      },
      {
        id: 'chorus',
        label: 'Chorus',
        type: 'chorus',
        lines: [
          'Jesus, You love me too much, oh',
          'Too much, oh, too much, oh, excess love, oh!',
          'Jesus, You love me too much, oh',
          'Too much, oh, too much, oh, excess love, oh!',
        ],
      },
    ],
  },
];

/**
 * Lightweight phonetic normalization for singing/speech alignment
 */
export function phoneticKey(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'k')
    .replace(/[aeiouy]+/g, 'a')
    .replace(/(.)\1+/g, '$1');
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'you', 'that', 'with', 'are', 'his', 'her', 'was',
  'all', 'our', 'thy', 'thee', 'thou', 'not', 'but', 'from', 'have', 'this',
  'who', 'will', 'your', 'she', 'him', 'they', 'them', 'when', 'what', 'can',
  'let', 'now', 'into', 'shall', 'unt', 'unto',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

export interface LyricMatchResult {
  song: SongRecord;
  section: SongRecord['sections'][0];
  lineIndex: number;
  nextLineText: string | null;
  confidence: number;
  matchedTokens: string[];
}

const UPLOADED_HYMNALS_DIR = path.resolve(DATA_DIR, 'uploaded-hymnals');
const MAX_UPLOADED_HYMNS_PER_FILE = 5000;

interface UploadedHymnalPackFile {
  info: UploadedHymnalInfo;
  songs: SongRecord[];
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripXmlTags(xml: string): string {
  return decodeXmlEntities(
    xml
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:line|l|p|div)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  );
}

function normalizeSectionType(label: string): SongSection['type'] {
  const l = label.toLowerCase();
  if (/pre[\s-]*chorus/.test(l)) return 'pre_chorus';
  if (/chorus/.test(l)) return 'chorus';
  if (/refrain/.test(l)) return 'refrain';
  if (/bridge/.test(l)) return 'bridge';
  if (/tag|ending|coda|outro/.test(l)) return 'tag';
  if (/stanza/.test(l)) return 'stanza';
  return 'verse';
}

function parseLyricsTextToSections(rawText: string, defaultPrefix = 'Stanza'): SongSection[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) =>
      b
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
    )
    .filter((lines) => lines.length > 0);

  const sections: SongSection[] = [];
  let stanzaCounter = 0;

  for (const rawLines of blocks) {
    let label = '';
    const lines = [...rawLines];
    const first = lines[0] || '';

    const bracketMatch = first.match(/^\[([^\]]{1,40})\]$/);
    const openSongTagMatch = first.match(/^\[(V|C|B|P|T|R)(\d*)\]$/i);
    const headerMatch = first.match(
      /^(?:(verse|stanza|chorus|refrain|bridge|pre[\s-]*chorus|tag)\s*(\d{0,2})?)\s*[:.-]?\s*(.*)$/i
    );
    const numberedPrefixMatch = first.match(/^(\d{1,2})\.\s+(.+)$/);

    if (openSongTagMatch) {
      const code = openSongTagMatch[1].toUpperCase();
      const num = openSongTagMatch[2] || '';
      label =
        code === 'C'
          ? `Chorus${num ? ` ${num}` : ''}`
          : code === 'R'
          ? `Refrain${num ? ` ${num}` : ''}`
          : code === 'B'
          ? `Bridge${num ? ` ${num}` : ''}`
          : code === 'P'
          ? `Pre-Chorus${num ? ` ${num}` : ''}`
          : code === 'T'
          ? `Tag${num ? ` ${num}` : ''}`
          : `${defaultPrefix} ${num || ++stanzaCounter}`;
      lines.shift();
    } else if (bracketMatch) {
      label = bracketMatch[1].trim();
      lines.shift();
    } else if (headerMatch && (headerMatch[1] || '').length > 0 && (lines.length > 1 || headerMatch[3].trim().length > 0)) {
      const kind = headerMatch[1];
      const num = headerMatch[2] || '';
      const rest = (headerMatch[3] || '').trim();
      const capKind = kind.charAt(0).toUpperCase() + kind.slice(1).toLowerCase();
      label = num ? `${capKind} ${num}` : capKind;
      if (rest) {
        lines[0] = rest;
      } else {
        lines.shift();
      }
    } else if (numberedPrefixMatch) {
      stanzaCounter = Number(numberedPrefixMatch[1]) || stanzaCounter + 1;
      label = `${defaultPrefix} ${stanzaCounter}`;
      lines[0] = numberedPrefixMatch[2].trim();
    } else {
      stanzaCounter++;
      label = `${defaultPrefix} ${stanzaCounter}`;
    }

    const cleanLines = lines.map((l) => l.replace(/^\s+/, '').trim()).filter(Boolean).slice(0, 40);
    if (cleanLines.length === 0) continue;

    sections.push({
      id: `sec-${sections.length + 1}`,
      label: label.slice(0, 48),
      type: normalizeSectionType(label),
      lines: cleanLines,
    });
  }

  return sections;
}

const BUILTIN_SUPPLEMENTAL_HYMNS: SongRecord[] = [
  {
    id: 'hymn-wsh-1',
    title: 'Holy, Holy, Holy! Lord God Almighty',
    artistOrAuthor: 'Reginald Heber',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Worship and Service Hymnal',
    hymnNumber: 1,
    openingLine: 'Holy, holy, holy! Lord God Almighty!',
    copyright: 'Public Domain',
    source: 'Worship and Service Hymnal',
    defaultArrangement: ['v1', 'v2', 'v3', 'v4'],
    sections: [
      {
        id: 'v1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Holy, holy, holy! Lord God Almighty!',
          'Early in the morning our song shall rise to Thee;',
          'Holy, holy, holy! Merciful and mighty!',
          'God in three Persons, blessed Trinity!',
        ],
      },
      {
        id: 'v2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Holy, holy, holy! All the saints adore Thee,',
          'Casting down their golden crowns around the glassy sea;',
          'Cherubim and seraphim falling down before Thee,',
          'Which wert, and art, and evermore shalt be.',
        ],
      },
      {
        id: 'v3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Holy, holy, holy! Though the darkness hide Thee,',
          'Though the eye of sinful man Thy glory may not see;',
          'Only Thou art holy; there is none beside Thee,',
          'Perfect in power, in love, and purity.',
        ],
      },
      {
        id: 'v4',
        label: 'Stanza 4',
        type: 'stanza',
        lines: [
          'Holy, holy, holy! Lord God Almighty!',
          'All Thy works shall praise Thy name, in earth, and sky, and sea;',
          'Holy, holy, holy! Merciful and mighty!',
          'God in three Persons, blessed Trinity!',
        ],
      },
    ],
  },
  {
    id: 'hymn-wsh-12',
    title: 'All Hail the Power of Jesus Name',
    artistOrAuthor: 'Edward Perronet',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Worship and Service Hymnal',
    hymnNumber: 12,
    openingLine: 'All hail the power of Jesus’ name! Let angels prostrate fall;',
    copyright: 'Public Domain',
    source: 'Worship and Service Hymnal',
    defaultArrangement: ['v1', 'v2', 'v3', 'v4'],
    sections: [
      {
        id: 'v1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'All hail the power of Jesus’ name! Let angels prostrate fall;',
          'Bring forth the royal diadem, and crown Him Lord of all.',
          'Bring forth the royal diadem, and crown Him Lord of all.',
        ],
      },
      {
        id: 'v2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Ye chosen seed of Israel’s race, ye ransomed from the fall,',
          'Hail Him who saves you by His grace, and crown Him Lord of all.',
          'Hail Him who saves you by His grace, and crown Him Lord of all.',
        ],
      },
      {
        id: 'v3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Let every kindred, every tribe, on this terrestrial ball,',
          'To Him all majesty ascribe, and crown Him Lord of all.',
          'To Him all majesty ascribe, and crown Him Lord of all.',
        ],
      },
      {
        id: 'v4',
        label: 'Stanza 4',
        type: 'stanza',
        lines: [
          'O that with yonder sacred throng we at His feet may fall!',
          'We’ll join the everlasting song, and crown Him Lord of all.',
          'We’ll join the everlasting song, and crown Him Lord of all.',
        ],
      },
    ],
  },
  {
    id: 'hymn-wsh-45',
    title: 'Great Is Thy Faithfulness',
    artistOrAuthor: 'Thomas O. Chisholm',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Worship and Service Hymnal',
    hymnNumber: 45,
    openingLine: 'Great is Thy faithfulness, O God my Father,',
    copyright: 'Public Domain',
    source: 'Worship and Service Hymnal',
    defaultArrangement: ['v1', 'c1', 'v2', 'c1', 'v3', 'c1'],
    sections: [
      {
        id: 'v1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Great is Thy faithfulness, O God my Father,',
          'There is no shadow of turning with Thee;',
          'Thou changest not, Thy compassions, they fail not;',
          'As Thou hast been Thou forever wilt be.',
        ],
      },
      {
        id: 'c1',
        label: 'Chorus',
        type: 'chorus',
        lines: [
          'Great is Thy faithfulness! Great is Thy faithfulness!',
          'Morning by morning new mercies I see;',
          'All I have needed Thy hand hath provided,',
          'Great is Thy faithfulness, Lord, unto me!',
        ],
      },
      {
        id: 'v2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Summer and winter, and springtime and harvest,',
          'Sun, moon and stars in their courses above,',
          'Join with all nature in manifold witness',
          'To Thy great faithfulness, mercy and love.',
        ],
      },
      {
        id: 'v3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'Pardon for sin and a peace that endureth,',
          'Thine own dear presence to cheer and to guide;',
          'Strength for today and bright hope for tomorrow,',
          'Blessings all mine, with ten thousand beside!',
        ],
      },
    ],
  },
  {
    id: 'hymn-nah-1',
    title: 'A Mighty Fortress Is Our God',
    artistOrAuthor: 'Martin Luther',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'North American Hymnal',
    hymnNumber: 1,
    openingLine: 'A mighty fortress is our God, a bulwark never failing;',
    copyright: 'Public Domain',
    source: 'North American Hymnal',
    defaultArrangement: ['v1', 'v2', 'v3', 'v4'],
    sections: [
      {
        id: 'v1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'A mighty fortress is our God, a bulwark never failing;',
          'Our helper He, amid the flood of mortal ills prevailing.',
          'For still our ancient foe doth seek to work us woe;',
          'His craft and power are great, and armed with cruel hate,',
          'On earth is not his equal.',
        ],
      },
      {
        id: 'v2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Did we in our own strength confide, our striving would be losing;',
          'Were not the right Man on our side, the Man of God’s own choosing.',
          'Dost ask who that may be? Christ Jesus, it is He;',
          'Lord Sabaoth His name, from age to age the same,',
          'And He must win the battle.',
        ],
      },
      {
        id: 'v3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'And though this world, with devils filled, should threaten to undo us,',
          'We will not fear, for God hath willed His truth to triumph through us.',
          'The Prince of Darkness grim, we tremble not for him;',
          'His rage we can endure, for lo, his doom is sure,',
          'One little word shall fell him.',
        ],
      },
      {
        id: 'v4',
        label: 'Stanza 4',
        type: 'stanza',
        lines: [
          'That word above all earthly powers, no thanks to them, abideth;',
          'The Spirit and the gifts are ours through Him who with us sideth.',
          'Let goods and kindred go, this mortal life also;',
          'The body they may kill: God’s truth abideth still,',
          'His kingdom is forever.',
        ],
      },
    ],
  },
  {
    id: 'hymn-nah-8',
    title: 'Come, Thou Fount of Every Blessing',
    artistOrAuthor: 'Robert Robinson',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'North American Hymnal',
    hymnNumber: 8,
    openingLine: 'Come, Thou Fount of every blessing, tune my heart to sing Thy grace;',
    copyright: 'Public Domain',
    source: 'North American Hymnal',
    defaultArrangement: ['v1', 'v2', 'v3'],
    sections: [
      {
        id: 'v1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'Come, Thou Fount of every blessing, tune my heart to sing Thy grace;',
          'Streams of mercy, never ceasing, call for songs of loudest praise.',
          'Teach me some melodious sonnet, sung by flaming tongues above;',
          'Praise the mount! I’m fixed upon it, mount of Thy redeeming love.',
        ],
      },
      {
        id: 'v2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Here I raise my Ebenezer; hither by Thy help I’m come;',
          'And I hope, by Thy good pleasure, safely to arrive at home.',
          'Jesus sought me when a stranger, wandering from the fold of God;',
          'He, to rescue me from danger, interposed His precious blood.',
        ],
      },
      {
        id: 'v3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'O to grace how great a debtor daily I’m constrained to be!',
          'Let Thy goodness, like a fetter, bind my wandering heart to Thee.',
          'Prone to wander, Lord, I feel it, prone to leave the God I love;',
          'Here’s my heart, O take and seal it, seal it for Thy courts above.',
        ],
      },
    ],
  },
  {
    id: 'hymn-nah-24',
    title: 'It Is Well with My Soul',
    artistOrAuthor: 'Horatio G. Spafford',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'North American Hymnal',
    hymnNumber: 24,
    openingLine: 'When peace like a river attendeth my way,',
    copyright: 'Public Domain',
    source: 'North American Hymnal',
    defaultArrangement: ['v1', 'c1', 'v2', 'c1', 'v3', 'c1', 'v4', 'c1'],
    sections: [
      {
        id: 'v1',
        label: 'Stanza 1',
        type: 'stanza',
        lines: [
          'When peace like a river attendeth my way,',
          'When sorrows like sea billows roll;',
          'Whatever my lot, Thou hast taught me to say,',
          'It is well, it is well with my soul.',
        ],
      },
      {
        id: 'c1',
        label: 'Refrain',
        type: 'refrain',
        lines: [
          'It is well with my soul,',
          'It is well, it is well with my soul.',
        ],
      },
      {
        id: 'v2',
        label: 'Stanza 2',
        type: 'stanza',
        lines: [
          'Though Satan should buffet, though trials should come,',
          'Let this blest assurance control,',
          'That Christ hath regarded my helpless estate,',
          'And hath shed His own blood for my soul.',
        ],
      },
      {
        id: 'v3',
        label: 'Stanza 3',
        type: 'stanza',
        lines: [
          'My sin, O the bliss of this glorious thought,',
          'My sin, not in part, but the whole,',
          'Is nailed to the cross, and I bear it no more;',
          'Praise the Lord, praise the Lord, O my soul!',
        ],
      },
      {
        id: 'v4',
        label: 'Stanza 4',
        type: 'stanza',
        lines: [
          'And Lord, haste the day when my faith shall be sight,',
          'The clouds be rolled back as a scroll;',
          'The trump shall resound, and the Lord shall descend,',
          'Even so, it is well with my soul.',
        ],
      },
    ],
  },
];

export class HymnAndSongStore {
  private songs: SongRecord[] = [...INITIAL_SONGS, ...BUILTIN_SUPPLEMENTAL_HYMNS];
  private songById = new Map<string, SongRecord>();
  private tokenIndex = new Map<string, number[]>();
  private editionCounts: Array<{ name: string; count: number }> = [];
  private uploadedHymnals: UploadedHymnalInfo[] = [];
  private corpusLoaded = false;

  constructor() {
    // Load any user-uploaded hymnals from disk immediately, then index curated hymns (<3ms)
    this.loadUploadedHymnalsFromDisk();
    this.rebuildIndex();
    const timer = setTimeout(() => {
      this.ensureCorpusLoaded();
    }, 1200);
    if (typeof timer.unref === 'function') timer.unref();
  }

  private ensureCorpusLoaded(): void {
    if (this.corpusLoaded) return;
    this.corpusLoaded = true;
    this.loadOfflineHymnCorpus();
    this.rebuildIndex();
  }

  private resolveHymnCorpusPath(): string | null {
    const candidates = [
      path.resolve(process.cwd(), 'data', 'offline-hymns.json.gz'),
      path.resolve(process.cwd(), '..', 'data', 'offline-hymns.json.gz'),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  private loadOfflineHymnCorpus(): void {
    const corpusPath = this.resolveHymnCorpusPath();
    if (!corpusPath) return;

    try {
      const gz = fs.readFileSync(corpusPath);
      const raw = zlib.gunzipSync(gz).toString('utf8');
      const parsed = JSON.parse(raw) as SongRecord[];
      if (!Array.isArray(parsed)) return;

      const existingIds = new Set(this.songs.map((s) => s.id));
      const curatedSssNumbers = new Set<number>(
        INITIAL_SONGS.filter(
          (cur) => cur.hymnalEdition === 'Sacred Songs & Solos (SS&S)' && typeof cur.hymnNumber === 'number'
        ).map((cur) => cur.hymnNumber as number)
      );

      for (const h of parsed) {
        if (!h || !h.id || !h.title || !Array.isArray(h.sections) || h.sections.length === 0) continue;
        if (existingIds.has(h.id)) continue;

        // Avoid duplicating authentic SS&S numbers that already exist in INITIAL_SONGS with curated metadata
        if (
          h.hymnalEdition === 'Sacred Songs & Solos (SS&S)' &&
          typeof h.hymnNumber === 'number' &&
          curatedSssNumbers.has(h.hymnNumber)
        ) {
          continue;
        }

        existingIds.add(h.id);
        this.songs.push(h);
      }
    } catch {
      // Keep INITIAL_SONGS if archive is missing or unreadable
    }
  }

  private rebuildIndex(): void {
    this.songById.clear();
    this.tokenIndex.clear();
    const editionMap = new Map<string, number>();

    for (let idx = 0; idx < this.songs.length; idx++) {
      const song = this.songs[idx];
      this.songById.set(song.id, song);

      const editionName =
        song.hymnalEdition ||
        (song.category === 'hymn' ? 'Classic Hymns' : 'Contemporary & African Worship');
      editionMap.set(editionName, (editionMap.get(editionName) || 0) + 1);

      const uniqueTokens = new Set<string>();
      for (const tok of tokenize(`${song.title} ${song.artistOrAuthor} ${song.openingLine}`)) {
        if (tok.length >= 3 && !STOPWORDS.has(tok)) uniqueTokens.add(tok);
      }
      if (song.hymnNumber) {
        uniqueTokens.add(String(song.hymnNumber));
      }
      for (const sec of song.sections) {
        for (const line of sec.lines) {
          for (const tok of tokenize(line)) {
            if (tok.length >= 3 && !STOPWORDS.has(tok)) uniqueTokens.add(tok);
          }
        }
      }

      for (const tok of uniqueTokens) {
        let bucket = this.tokenIndex.get(tok);
        if (!bucket) {
          bucket = [];
          this.tokenIndex.set(tok, bucket);
        }
        bucket.push(idx);
      }
    }

    const uploadedNames = new Set(this.uploadedHymnals.map((u) => u.name.toLowerCase()));
    this.editionCounts = Array.from(editionMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => {
        // Put user-uploaded hymnals and core canonical hymnbooks at the top
        const priority = (n: string) => {
          if (uploadedNames.has(n.toLowerCase())) return -1;
          if (n.includes('Sacred Songs & Solos')) return 0;
          if (n === 'Advent Hymnals' || n === 'Advent Hymnal') return 1;
          if (n.includes('Worship and Service')) return 2;
          if (n.includes('North American Hymnal')) return 3;
          if (n.includes('Gospel Hymns & SS&S')) return 4;
          if (n.includes('Contemporary')) return 5;
          if (n.includes('Baptist')) return 6;
          return 10;
        };
        const pa = priority(a.name);
        const pb = priority(b.name);
        if (pa !== pb) return pa - pb;
        return b.count - a.count;
      });
  }

  private sanitizePackId(raw: string): string {
    return (
      raw
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64) || `hymnal-${Date.now()}`
    );
  }

  private resolveSafeUploadedPackPath(packId: string): string | null {
    const cleanId = this.sanitizePackId(packId);
    const filename = `${cleanId}.json`;
    const resolved = path.resolve(UPLOADED_HYMNALS_DIR, filename);
    if (!resolved.startsWith(UPLOADED_HYMNALS_DIR + path.sep)) return null;
    return resolved;
  }

  private loadUploadedHymnalsFromDisk(): void {
    try {
      if (!fs.existsSync(UPLOADED_HYMNALS_DIR)) return;
      const files = fs.readdirSync(UPLOADED_HYMNALS_DIR).filter((f) => f.endsWith('.json'));
      const existingIds = new Set(this.songs.map((s) => s.id));
      for (const file of files) {
        const full = path.resolve(UPLOADED_HYMNALS_DIR, file);
        if (!full.startsWith(UPLOADED_HYMNALS_DIR + path.sep)) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as UploadedHymnalPackFile;
          if (!parsed?.info?.id || !Array.isArray(parsed.songs)) continue;
          this.uploadedHymnals.push(parsed.info);
          for (const s of parsed.songs) {
            if (!s?.id || !s.title || !Array.isArray(s.sections) || s.sections.length === 0) continue;
            if (existingIds.has(s.id)) continue;
            existingIds.add(s.id);
            this.songs.unshift(s);
          }
        } catch {
          // Skip malformed pack file without breaking startup
        }
      }
    } catch {
      // Ignore if directory does not exist yet
    }
  }

  getUploadedHymnals(): UploadedHymnalInfo[] {
    this.ensureCorpusLoaded();
    return [...this.uploadedHymnals].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }

  detectHymnalImportFormat(content: string, fileName?: string): 'json' | 'xml' | 'txt' {
    const ext = (fileName || '').toLowerCase().split('.').pop() || '';
    if (ext === 'json') return 'json';
    if (ext === 'xml' || ext === 'os' || ext === 'olp' || ext === 'openlyrics') return 'xml';
    if (ext === 'txt' || ext === 'text') return 'txt';
    const trimmed = content.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
    if (trimmed.startsWith('<') && /<(?:song|hymn|hymnal|songs|lyrics|verse)\b/i.test(trimmed)) return 'xml';
    return 'txt';
  }

  private parseJsonHymnal(content: string, hymnalName: string, packId: string): SongRecord[] {
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error('Invalid JSON syntax in hymnal file.');
    }

    const rawItems: Array<Record<string, unknown>> = [];
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item === 'object') rawItems.push(item as Record<string, unknown>);
      }
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const list = obj.hymns || obj.songs || obj.items || obj.data || obj.entries;
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && typeof item === 'object') rawItems.push(item as Record<string, unknown>);
        }
      } else if (typeof obj.title === 'string' && (obj.sections || obj.verses || obj.lyrics || obj.stanzas)) {
        rawItems.push(obj);
      } else {
        // Keyed map like { "1": { title, lyrics } } or { "102": "Amazing grace..." }
        for (const [k, v] of Object.entries(obj)) {
          if (v && typeof v === 'object' && !Array.isArray(v)) {
            const rec = v as Record<string, unknown>;
            rawItems.push({ number: /^\d+$/.test(k) ? Number(k) : undefined, ...rec });
          } else if (typeof v === 'string' && v.trim().length > 10) {
            rawItems.push({
              number: /^\d+$/.test(k) ? Number(k) : undefined,
              title: /^\d+$/.test(k) ? `${hymnalName} #${k}` : k,
              lyrics: v,
            });
          }
        }
      }
    }

    const out: SongRecord[] = [];
    for (let i = 0; i < rawItems.length && out.length < MAX_UPLOADED_HYMNS_PER_FILE; i++) {
      const item = rawItems[i];
      const rawNum = item.hymnNumber ?? item.number ?? item.num ?? item.no ?? item.index;
      const hymnNumber =
        typeof rawNum === 'number' && Number.isFinite(rawNum) && rawNum > 0
          ? Math.round(rawNum)
          : typeof rawNum === 'string' && /^\d{1,5}$/.test(rawNum.trim())
          ? Number(rawNum.trim())
          : undefined;

      const rawTitle = String(item.title || item.name || item.songTitle || '').trim();
      const author = String(item.artistOrAuthor || item.author || item.artist || item.composer || hymnalName).trim();
      const language = String(item.language || 'English').trim() || 'English';

      let sections: SongSection[] = [];
      if (Array.isArray(item.sections)) {
        for (let si = 0; si < item.sections.length; si++) {
          const sec = item.sections[si] as Record<string, unknown>;
          if (!sec || typeof sec !== 'object') continue;
          const label = String(sec.label || sec.name || sec.type || `Stanza ${si + 1}`).trim();
          const lines = Array.isArray(sec.lines)
            ? sec.lines.map((l) => String(l).trim()).filter(Boolean)
            : typeof sec.text === 'string'
            ? sec.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
            : typeof sec.lyrics === 'string'
            ? sec.lyrics.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
            : [];
          if (lines.length > 0) {
            sections.push({
              id: `sec-${sections.length + 1}`,
              label: label.slice(0, 48),
              type: normalizeSectionType(label),
              lines: lines.slice(0, 40),
            });
          }
        }
      } else if (Array.isArray(item.verses) || Array.isArray(item.stanzas)) {
        const list = (item.verses || item.stanzas) as unknown[];
        for (let vi = 0; vi < list.length; vi++) {
          const v = list[vi];
          if (typeof v === 'string') {
            const lines = v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            if (lines.length > 0) {
              sections.push({ id: `sec-${sections.length + 1}`, label: `Stanza ${vi + 1}`, type: 'stanza', lines });
            }
          } else if (Array.isArray(v)) {
            const lines = v.map((l) => String(l).trim()).filter(Boolean);
            if (lines.length > 0) {
              sections.push({ id: `sec-${sections.length + 1}`, label: `Stanza ${vi + 1}`, type: 'stanza', lines });
            }
          } else if (v && typeof v === 'object') {
            const vo = v as Record<string, unknown>;
            const label = String(vo.label || vo.name || `Stanza ${vi + 1}`).trim();
            const lines = Array.isArray(vo.lines)
              ? vo.lines.map((l) => String(l).trim()).filter(Boolean)
              : String(vo.text || vo.lyrics || vo.content || '')
                  .split(/\r?\n/)
                  .map((l) => l.trim())
                  .filter(Boolean);
            if (lines.length > 0) {
              sections.push({
                id: `sec-${sections.length + 1}`,
                label: label.slice(0, 48),
                type: normalizeSectionType(label),
                lines,
              });
            }
          }
        }
        if (typeof item.chorus === 'string' && item.chorus.trim()) {
          const cLines = item.chorus.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          if (cLines.length > 0) {
            sections.splice(1, 0, { id: 'sec-chorus', label: 'Chorus', type: 'chorus', lines: cLines });
          }
        }
      } else {
        const rawLyrics = String(item.lyrics || item.text || item.body || item.content || '').trim();
        if (rawLyrics) {
          sections = parseLyricsTextToSections(rawLyrics, 'Stanza');
        }
      }

      if (sections.length === 0) continue;
      const openingLine = String(item.openingLine || sections[0].lines[0] || '').trim();
      const title = rawTitle || openingLine.slice(0, 64) || `${hymnalName} #${hymnNumber ?? out.length + 1}`;

      out.push({
        id: `upl-${packId}-${hymnNumber ?? i + 1}-${out.length + 1}`,
        title: title.slice(0, 140),
        artistOrAuthor: author.slice(0, 100),
        category: 'hymn',
        language: language.slice(0, 40),
        hymnalEdition: hymnalName,
        hymnNumber,
        openingLine: openingLine.slice(0, 180),
        copyright: String(item.copyright || 'Uploaded Hymnal').slice(0, 80),
        source: `Uploaded Hymnal (${hymnalName})`,
        defaultArrangement: sections.map((s) => s.id),
        sections,
      });
    }
    return out;
  }

  private parseXmlHymnal(content: string, hymnalName: string, packId: string): SongRecord[] {
    const out: SongRecord[] = [];
    // Extract individual <song ...>...</song> or <hymn ...>...</hymn> blocks safely without DOM/XXE
    const blockRegex = /<(song|hymn)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
    const matches: Array<{ attrs: string; inner: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = blockRegex.exec(content)) !== null && matches.length < MAX_UPLOADED_HYMNS_PER_FILE) {
      matches.push({ attrs: m[2] || '', inner: m[3] || '' });
    }
    if (matches.length === 0 && /<(?:verse|lyrics|stanza)\b/i.test(content)) {
      matches.push({ attrs: '', inner: content });
    }

    for (let i = 0; i < matches.length; i++) {
      const { attrs, inner } = matches[i];
      const attrNum = attrs.match(/\b(?:number|num|no|id)\s*=\s*["'](\d{1,5})["']/i);
      const tagNum = inner.match(/<(?:number|hymn_number|hymnNumber|no)\b[^>]*>([\s\S]*?)<\/(?:number|hymn_number|hymnNumber|no)>/i);
      const rawNumStr = attrNum?.[1] || (tagNum ? stripXmlTags(tagNum[1]).trim() : '');
      const hymnNumber = /^\d{1,5}$/.test(rawNumStr) ? Number(rawNumStr) : undefined;

      const attrTitle = attrs.match(/\btitle\s*=\s*["']([^"']+)["']/i);
      const tagTitle = inner.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
      const rawTitle = decodeXmlEntities(attrTitle?.[1] || (tagTitle ? stripXmlTags(tagTitle[1]) : '')).trim();

      const tagAuthor = inner.match(/<author\b[^>]*>([\s\S]*?)<\/author>/i);
      const author = (tagAuthor ? stripXmlTags(tagAuthor[1]).trim() : '') || hymnalName;

      const sections: SongSection[] = [];
      const verseRegex = /<(verse|stanza|chorus|refrain)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
      let vm: RegExpExecArray | null;
      let vIdx = 0;
      while ((vm = verseRegex.exec(inner)) !== null) {
        vIdx++;
        const tag = vm[1].toLowerCase();
        const vAttrs = vm[2] || '';
        const vBody = vm[3] || '';
        const nameAttr = vAttrs.match(/\b(?:name|label|id)\s*=\s*["']([^"']+)["']/i)?.[1];
        let label = nameAttr ? decodeXmlEntities(nameAttr).trim() : '';
        if (/^v(\d+)$/i.test(label)) label = `Stanza ${label.slice(1)}`;
        else if (/^c(\d*)$/i.test(label)) label = `Chorus${label.slice(1) ? ` ${label.slice(1)}` : ''}`;
        else if (/^b(\d*)$/i.test(label)) label = `Bridge${label.slice(1) ? ` ${label.slice(1)}` : ''}`;
        else if (!label) {
          label = tag === 'chorus' ? 'Chorus' : tag === 'refrain' ? 'Refrain' : `Stanza ${vIdx}`;
        }

        const lines = stripXmlTags(vBody)
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 40);
        if (lines.length > 0) {
          sections.push({
            id: `sec-${sections.length + 1}`,
            label: label.slice(0, 48),
            type: normalizeSectionType(label),
            lines,
          });
        }
      }

      if (sections.length === 0) {
        const lyricsTag = inner.match(/<lyrics\b[^>]*>([\s\S]*?)<\/lyrics>/i);
        if (lyricsTag) {
          const text = stripXmlTags(lyricsTag[1]);
          sections.push(...parseLyricsTextToSections(text, 'Stanza'));
        }
      }

      if (sections.length === 0) continue;
      const openingLine = sections[0].lines[0] || '';
      const title = rawTitle || openingLine.slice(0, 64) || `${hymnalName} #${hymnNumber ?? out.length + 1}`;
      out.push({
        id: `upl-${packId}-${hymnNumber ?? i + 1}-${out.length + 1}`,
        title: title.slice(0, 140),
        artistOrAuthor: author.slice(0, 100),
        category: 'hymn',
        language: 'English',
        hymnalEdition: hymnalName,
        hymnNumber,
        openingLine: openingLine.slice(0, 180),
        copyright: 'Uploaded Hymnal',
        source: `Uploaded Hymnal (${hymnalName})`,
        defaultArrangement: sections.map((s) => s.id),
        sections,
      });
    }
    return out;
  }

  private parseTxtHymnal(content: string, hymnalName: string, packId: string, fileName?: string): SongRecord[] {
    const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
    if (!normalized) return [];

    // Split by explicit dividers (--- / ===) or multi-hymn headers ("Hymn 12 - Title", "#45 Title", "HYMN 102: Title")
    let chunks: string[];
    if (/^\s*(?:={3,}|-{3,})\s*$/m.test(normalized)) {
      chunks = normalized.split(/^\s*(?:={3,}|-{3,})\s*$/m).map((c) => c.trim()).filter(Boolean);
    } else {
      const lines = normalized.split('\n');
      const splitIndices: number[] = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        const isHeader =
          /^(?:hymn\s*(?:no\.?|number|#)?\s*\d{1,4}\b|#{1,2}\s*\d{1,4}\s*[-:.]?\s+\S)/i.test(line) ||
          (i === 0 && /^\d{1,4}\s*[-:.]\s+\S/.test(line)) ||
          (i > 1 && lines[i - 1].trim() === '' && /^(?:hymn\s+\d{1,4}|\d{1,4}\s*[-:]\s+[A-Z])/i.test(line));
        if (isHeader) splitIndices.push(i);
      }
      if (splitIndices.length >= 2) {
        chunks = [];
        for (let k = 0; k < splitIndices.length; k++) {
          const start = splitIndices[k];
          const end = k + 1 < splitIndices.length ? splitIndices[k + 1] : lines.length;
          chunks.push(lines.slice(start, end).join('\n').trim());
        }
      } else {
        chunks = [normalized];
      }
    }

    const out: SongRecord[] = [];
    for (let i = 0; i < chunks.length && out.length < MAX_UPLOADED_HYMNS_PER_FILE; i++) {
      const chunk = chunks[i];
      const lines = chunk.split('\n');
      const firstLine = (lines[0] || '').trim();
      let hymnNumber: number | undefined;
      let rawTitle = '';
      let bodyText = chunk;

      const hdr =
        firstLine.match(/^(?:hymn\s*(?:no\.?|number|#)?\s*)(\d{1,4})\s*[-:.]?\s*(.*)$/i) ||
        firstLine.match(/^#\s*(\d{1,4})\s*[-:.]?\s*(.*)$/) ||
        firstLine.match(/^(\d{1,4})\s*[-:.]\s*(.+)$/);
      if (hdr) {
        hymnNumber = Number(hdr[1]);
        rawTitle = (hdr[2] || '').trim();
        bodyText = lines.slice(1).join('\n').trim();
        // If title was on line 2 right after "Hymn 12"
        if (!rawTitle && lines.length > 2 && lines[1].trim() && !/^(?:\[|verse|stanza|chorus|1\.)/i.test(lines[1].trim())) {
          rawTitle = lines[1].trim();
          bodyText = lines.slice(2).join('\n').trim();
        }
      } else if (lines.length >= 3 && lines[1].trim() === '' && firstLine.length <= 90 && !/^(?:\[|verse|stanza|chorus)/i.test(firstLine)) {
        rawTitle = firstLine.replace(/^title\s*:\s*/i, '').trim();
        bodyText = lines.slice(2).join('\n').trim();
      } else if (chunks.length === 1 && fileName) {
        rawTitle = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      }

      const sections = parseLyricsTextToSections(bodyText, 'Stanza');
      if (sections.length === 0) continue;
      const openingLine = sections[0].lines[0] || '';
      const title = rawTitle || openingLine.slice(0, 64) || `${hymnalName} #${hymnNumber ?? out.length + 1}`;

      out.push({
        id: `upl-${packId}-${hymnNumber ?? i + 1}-${out.length + 1}`,
        title: title.slice(0, 140),
        artistOrAuthor: hymnalName,
        category: 'hymn',
        language: 'English',
        hymnalEdition: hymnalName,
        hymnNumber,
        openingLine: openingLine.slice(0, 180),
        copyright: 'Uploaded Hymnal',
        source: `Uploaded Hymnal (${hymnalName})`,
        defaultArrangement: sections.map((s) => s.id),
        sections,
      });
    }
    return out;
  }

  importHymnalFromContent(
    format: 'auto' | 'json' | 'xml' | 'txt',
    hymnalName: string,
    content: string,
    fileName?: string
  ): { info: UploadedHymnalInfo; importedCount: number } {
    this.ensureCorpusLoaded();
    const cleanName = hymnalName.trim().slice(0, 80);
    if (!cleanName) throw new Error('Hymnal book name is required.');
    if (!content || !content.trim()) throw new Error('Hymnal file content is empty.');
    if (content.includes('\u0000')) throw new Error('Binary file detected. Please upload JSON, XML, or TXT text files.');

    const detectedFormat = format === 'auto' ? this.detectHymnalImportFormat(content, fileName) : format;
    const packId = this.sanitizePackId(`${cleanName}-${Date.now().toString(36)}`);

    let parsedSongs: SongRecord[] = [];
    if (detectedFormat === 'json') {
      parsedSongs = this.parseJsonHymnal(content, cleanName, packId);
    } else if (detectedFormat === 'xml') {
      parsedSongs = this.parseXmlHymnal(content, cleanName, packId);
    } else {
      parsedSongs = this.parseTxtHymnal(content, cleanName, packId, fileName);
    }

    if (parsedSongs.length === 0) {
      throw new Error(
        `No valid hymns or lyrics were found in this ${detectedFormat.toUpperCase()} file. Ensure each hymn includes a title and lyric lines.`
      );
    }

    const info: UploadedHymnalInfo = {
      id: packId,
      name: cleanName,
      format: detectedFormat,
      fileName: (fileName || `${cleanName}.${detectedFormat}`).slice(0, 160),
      songCount: parsedSongs.length,
      uploadedAt: new Date().toISOString(),
    };

    const targetPath = this.resolveSafeUploadedPackPath(packId);
    if (!targetPath) throw new Error('Invalid hymnal pack identifier.');
    fs.mkdirSync(UPLOADED_HYMNALS_DIR, { recursive: true });
    const packPayload: UploadedHymnalPackFile = { info, songs: parsedSongs };
    fs.writeFileSync(targetPath, JSON.stringify(packPayload), 'utf8');

    this.uploadedHymnals.unshift(info);
    this.songs = [...parsedSongs, ...this.songs];
    this.rebuildIndex();

    return { info, importedCount: parsedSongs.length };
  }

  deleteUploadedHymnal(packId: string): { deletedName: string; removedCount: number } {
    this.ensureCorpusLoaded();
    const target = this.uploadedHymnals.find((u) => u.id === packId);
    if (!target) {
      throw new Error('Uploaded hymnal not found.');
    }
    const filePath = this.resolveSafeUploadedPackPath(packId);
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    const prefix = `upl-${packId}-`;
    const before = this.songs.length;
    this.songs = this.songs.filter((s) => !s.id.startsWith(prefix));
    const removedCount = before - this.songs.length;
    this.uploadedHymnals = this.uploadedHymnals.filter((u) => u.id !== packId);
    this.rebuildIndex();
    return { deletedName: target.name, removedCount };
  }

  getTotalCount(): number {
    this.ensureCorpusLoaded();
    return this.songs.length;
  }

  getEditions(): Array<{ name: string; count: number }> {
    this.ensureCorpusLoaded();
    return this.editionCounts;
  }

  getAllSongs(): SongRecord[] {
    this.ensureCorpusLoaded();
    return this.songs;
  }

  getFeaturedSongs(limit = 160): SongRecord[] {
    this.ensureCorpusLoaded();
    if (this.songs.length <= limit) return this.songs;
    const picked: SongRecord[] = [];
    const seen = new Set<string>();

    const pushItem = (s: SongRecord) => {
      if (picked.length >= limit || seen.has(s.id)) return;
      seen.add(s.id);
      picked.push(s);
    };

    // 1. Always include initial curated contemporary, Nigerian/African worship, and core SS&S hymns
    for (const s of this.songs.slice(0, INITIAL_SONGS.length + 20)) {
      pushItem(s);
    }

    // 2. Include top Sacred Songs & Solos (SS&S) + Gospel Hymns & SS&S Classics
    for (const s of this.songs) {
      if (picked.length >= Math.min(limit, 110)) break;
      if (s.hymnalEdition?.includes('SS&S') || s.hymnalEdition?.includes('Sacred Songs')) {
        pushItem(s);
      }
    }

    // 3. Round out with Baptist, World Classics, Advent, and international hymnals
    for (const s of this.songs) {
      if (picked.length >= limit) break;
      pushItem(s);
    }

    return picked;
  }

  searchSongs(
    query: string,
    edition?: string,
    category: 'all' | 'hymn' | 'worship' = 'all',
    limit = 80
  ): { songs: SongRecord[]; totalMatched: number } {
    this.ensureCorpusLoaded();
    const trimmed = query.trim().toLowerCase();
    const cleanEdition = edition?.trim();
    const filterEdition = cleanEdition && cleanEdition !== 'all' ? cleanEdition.toLowerCase() : null;

    const matchesMeta = (s: SongRecord) => {
      if (category === 'hymn' && s.category !== 'hymn') return false;
      if (category === 'worship' && s.category === 'hymn') return false;
      if (filterEdition) {
        const sEd = (
          s.hymnalEdition ||
          (s.category === 'hymn' ? 'Classic Hymns' : 'Contemporary & African Worship')
        ).toLowerCase();
        if (sEd !== filterEdition && !sEd.includes(filterEdition)) return false;
      }
      return true;
    };

    if (!trimmed) {
      const matched: SongRecord[] = [];
      for (const s of this.songs) {
        if (!matchesMeta(s)) continue;
        matched.push(s);
      }
      if (filterEdition) {
        matched.sort(
          (a, b) =>
            (a.hymnNumber ?? 999999) - (b.hymnNumber ?? 999999) ||
            a.title.localeCompare(b.title)
        );
      }
      return { songs: matched.slice(0, limit), totalMatched: matched.length };
    }

    // Uniformly parse direct numbers ("517", "#517"), hymnal+number ("Baptist Hymnal 200", "50 Favorites 2",
    // "SS and S, 517", "Advent 66", "<Uploaded Hymnal> 12"), and title+number ("How Great Thou Art 200")
    const normalizedSearch = trimmed
      .replace(/\bdouble\s+s\s+(?:and\s+)?s\b/g, 'ss&s')
      .replace(/\bs\.?\s*s\.?\s*(?:&|and)\s*s\.?\b/g, 'ss&s')
      .replace(/\bs\.?\s*(?:&|and)\s*s\.?\b/g, 'ss&s')
      .replace(/\bsss\b/g, 'ss&s');
    const inlineEdition = !filterEdition ? this.detectHymnalEdition(normalizedSearch) : null;
    const strippedOfEdition = this.stripEditionPhraseFromQuery(normalizedSearch, inlineEdition);
    const directNumMatch = normalizedSearch.match(/^#?(\d{1,4})$/);
    const editionNumMatch =
      inlineEdition && strippedOfEdition
        ? strippedOfEdition.match(/(?:^|[\s,.:;-])(?:no\.?|number|#)?[\s,.:;-]*(\d{1,4})(?:$|[\s,.:;-])/)
        : null;
    const prefixedNumMatch = normalizedSearch.match(
      /^(?:congregational\s+)?(?:hymn(?:book|al)?|song)?[\s,.:;-]*(?:no\.?|number|#)?[\s,.:;-]*(\d{1,4})\b/
    );
    const trailingNumMatch = strippedOfEdition.match(/(?:^|\s)#?(\d{1,4})$/);
    const numTarget = directNumMatch
      ? Number(directNumMatch[1])
      : editionNumMatch
      ? Number(editionNumMatch[1])
      : prefixedNumMatch
      ? Number(prefixedNumMatch[1])
      : trailingNumMatch
      ? Number(trailingNumMatch[1])
      : null;

    // Strip edition prefix & hymn number when user combines them with title words (e.g. "Baptist Hymnal 200 How Great Thou Art")
    const remainderText = strippedOfEdition
      .replace(/\b(?:congregational|hymn(?:book|al)?|number|no\.?)\b/g, ' ')
      .replace(/#?\b\d{1,4}\b/g, ' ')
      .replace(/[^a-z0-9\s'à-ÿ]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const queryTokens = tokenize(remainderText || normalizedSearch).filter((t) => t.length >= 2);

    // Gather fast candidates from inverted index when query has >= 3 char tokens or a hymn number
    const candidateScores = new Map<number, number>();
    const longTokens = queryTokens.filter((t) => t.length >= 3 && !STOPWORDS.has(t));

    if (numTarget !== null) {
      const numBucket = this.tokenIndex.get(String(numTarget)) || [];
      for (const idx of numBucket) {
        candidateScores.set(idx, (candidateScores.get(idx) || 0) + 30);
      }
    }

    for (const tok of longTokens) {
      const bucket = this.tokenIndex.get(tok);
      if (bucket) {
        for (const idx of bucket) {
          candidateScores.set(idx, (candidateScores.get(idx) || 0) + 2);
        }
      }
    }

    // If short prefix query (e.g. "ss", "hy") or edition-only query, scan sequentially for substring matches
    const scored: Array<{ song: SongRecord; score: number }> = [];
    const useCandidatesOnly =
      candidateScores.size > 0 &&
      (numTarget !== null || (longTokens.length > 0 && trimmed.length >= 3 && (!inlineEdition || remainderText.length > 0)));

    const effectiveTextQuery = remainderText || (!inlineEdition ? trimmed : '');

    const evaluateIndex = (idx: number, baseScore: number) => {
      const s = this.songs[idx];
      if (!matchesMeta(s)) return;

      const titleL = s.title.toLowerCase();
      const authorL = s.artistOrAuthor.toLowerCase();
      const openL = s.openingLine.toLowerCase();
      const edL = (s.hymnalEdition || '').toLowerCase();
      const isCanonicalSss = edL === 'sacred songs & solos (ss&s)' || edL.startsWith('sacred songs');
      const matchesInlineEd = inlineEdition ? this.editionMatchesFilter(s.hymnalEdition, inlineEdition) : false;

      let score = baseScore;
      if (numTarget !== null && s.hymnNumber === numTarget) {
        score += 60;
        if (inlineEdition && matchesInlineEd) score += 45;
        else if (!filterEdition && !inlineEdition && isCanonicalSss) score += 15;
      } else if (inlineEdition && matchesInlineEd) {
        score += remainderText ? 16 : 24;
      }

      if (effectiveTextQuery) {
        if (titleL === effectiveTextQuery) score += 25;
        else if (titleL.startsWith(effectiveTextQuery)) score += 16;
        else if (titleL.includes(effectiveTextQuery)) score += 11;

        if (openL.includes(effectiveTextQuery)) score += 8;
        if (authorL.includes(effectiveTextQuery)) score += 6;
        if (edL.includes(effectiveTextQuery)) score += 4;
      }

      if (score === baseScore && queryTokens.length > 0) {
        const hay = `${titleL} ${openL} ${authorL} ${s.sections[0]?.lines.join(' ').toLowerCase() || ''}`;
        let tokenHits = 0;
        for (const t of queryTokens) {
          if (hay.includes(t)) tokenHits++;
        }
        if (tokenHits === 0 && !(numTarget !== null && s.hymnNumber === numTarget) && !matchesInlineEd) return;
        score += tokenHits * 2;
      }

      if (score > 0) {
        scored.push({ song: s, score });
      }
    };

    if (useCandidatesOnly) {
      for (const [idx, base] of candidateScores.entries()) {
        evaluateIndex(idx, base);
      }
      // Also run substring scan if < 15 hits
      if (scored.length < 15 && effectiveTextQuery.length >= 2) {
        for (let idx = 0; idx < this.songs.length; idx++) {
          if (candidateScores.has(idx)) continue;
          const s = this.songs[idx];
          if (
            s.title.toLowerCase().includes(effectiveTextQuery) ||
            s.openingLine.toLowerCase().includes(effectiveTextQuery) ||
            s.artistOrAuthor.toLowerCase().includes(effectiveTextQuery)
          ) {
            evaluateIndex(idx, 5);
          }
          if (scored.length >= limit * 2) break;
        }
      }
    } else {
      for (let idx = 0; idx < this.songs.length; idx++) {
        evaluateIndex(idx, 0);
      }
    }

    scored.sort((a, b) => b.score - a.score || (a.song.hymnNumber || 9999) - (b.song.hymnNumber || 9999));
    return {
      songs: scored.slice(0, limit).map((x) => x.song),
      totalMatched: scored.length,
    };
  }

  getSongById(id: string): SongRecord | undefined {
    this.ensureCorpusLoaded();
    return this.songById.get(id) || this.songs.find((s) => s.id === id);
  }

  addOrUpdateSong(song: SongRecord): SongRecord {
    this.ensureCorpusLoaded();
    const idx = this.songs.findIndex((s) => s.id === song.id);
    if (idx >= 0) {
      this.songs[idx] = song;
    } else {
      this.songs.unshift(song);
    }
    this.rebuildIndex();
    return song;
  }

  loadCustomSongs(songs: SongRecord[]) {
    let added = false;
    for (const s of songs) {
      if (!this.songById.has(s.id)) {
        this.songs.unshift(s);
        added = true;
      }
    }
    if (added) this.rebuildIndex();
  }

  private editionMatchesFilter(songEdition: string | undefined, editionFilter: string): boolean {
    const ed = (songEdition || '').toLowerCase().trim();
    const filt = editionFilter.toLowerCase().trim();
    if (!ed || !filt) return false;
    if (filt === 'sacred') {
      return ed === 'sacred songs & solos (ss&s)' || ed.startsWith('sacred songs');
    }
    if (filt === 'baptist') {
      return ed === 'baptist hymnal' || (ed.includes('baptist') && !ed.includes('yoruba'));
    }
    if (filt === 'yoruba baptist') {
      return ed.includes('yoruba');
    }
    if (filt === 'gospel') {
      return ed.includes('gospel hymns');
    }
    return ed === filt || ed.includes(filt);
  }

  private stripEditionPhraseFromQuery(normalized: string, editionFilter: string | null): string {
    let out = normalized
      .replace(
        /\b(?:ss&s|sacred\s+songs?(?:\s+(?:&|and)\s+solos?)?|sankey|worship\s+(?:and|&)\s+service(?:\s+hymn(?:al|book)?)?|wsh|north\s+american(?:\s+hymn(?:al|book)?)?|nah|gospel\s+hymns?(?:\s*(?:&|and)\s*ss&s(?:\s+classics)?)?|classic\s+gospel(?:\s+hymns?)?|yoruba\s+baptist(?:\s+hymn(?:al|book)?)?|baptist(?:\s+hymn(?:al|book)?)?|methodist(?:\s+hymn(?:al|\s*book)?)?|mhb|anglican(?:\s+hymn(?:al|book)?)?|redemption(?:\s+hymn(?:al|book)?)?|redeemed\s+hymn(?:al|book)?|rch|advent(?:\s+hymn(?:al|book)s?)?|christ\s+in\s+song|sda(?:\s+hymn(?:al|book)?)?|les\s+chants?\s+joyeux(?:\s*\(fr\))?|chants?\s+joyeux|french\s+hymn(?:al|book)?|himnos(?:\s+cl[aá]sicos)?(?:\s*\(es\))?|spanish\s+hymn(?:al|book)?|hausa(?:\s+hymn(?:al|book)?)?|yoruba(?:\s+hymn(?:al|book)?)?|favorite\s+hymns?(?:\s+of\s+praise)?|hymns?\s+to\s+the\s+living\s+god|living\s+god(?:\s+hymn(?:al|book)?)?|world\s+classic(?:\s+hymn(?:al|book)?)?|50\s+favorites?(?:\s*\(2013\))?|fifty\s+favorites?|50\s+uncommon(?:\s+songs?)?|fifty\s+uncommon(?:\s+songs?)?|classic\s+hymns?)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
    if (editionFilter) {
      const esc = editionFilter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), ' ').replace(/\s+/g, ' ').trim();
    }
    return out;
  }

  normalizeHymnUtterance(utterance: string): string {
    if (!utterance) return '';
    return utterance
      .toLowerCase()
      // Exclude Bible books "Song of Solomon" / "Song of Songs" so they never trigger hymn detection
      .replace(/\bsongs?\s+of\s+solomon\b/g, ' ')
      .replace(/\bsongs?\s+of\s+songs\b/g, ' ')
      // Normalize SS&S / Sankey voice-transcription variants
      .replace(/\bdouble\s+s\s+(?:and\s+|&\s+)?s\b/g, 'ss&s')
      .replace(/\bs\.?\s*s\.?\s*(?:&|and)\s*s\.?\b/g, 'ss&s')
      .replace(/\bs\.?\s*(?:&|and)\s*s\.?\b/g, 'ss&s')
      .replace(/\bsss\b/g, 'ss&s')
      .replace(/\b(?:sanky|sanki|sankeys?|sankey'?s)\b/g, 'sankey')
      .replace(/\bsongs?\s+(?:and|on|&)\s+solos?'?s?\b/g, 'sacred songs and solos')
      // Normalize hymn / hymnal / hymnbook STT phonetic mishearings ("him", "hem", "hym", "hemnal", "himnal")
      .replace(/\b(?:hymn|him|hem|hym)[\s-]+books?\b/g, 'hymnbook')
      .replace(/\b(?:himnal|hemnal|hymnol|imnal|hymnals?)\b/g, 'hymnal')
      .replace(
        /\b(congregational|opening|closing|processional|recessional|offertory|communion|church|sunday|morning|evening)\s+songs?\b/g,
        '$1 hymn'
      )
      .replace(
        /\b(congregational|opening|closing|processional|recessional|offertory|communion|church|our|the|this|next|first|second|last|special)\s+(?:him|hem|hym)s?\b/g,
        '$1 hymn'
      )
      .replace(
        /\b(?:him|hem|hym)\s+(number|no\.?|#|page|titled|called|entitled|named|\d{1,4}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)\b/g,
        'hymn $1'
      )
      .replace(
        /\b(open|turn|sing|take|flip|go)\s+(?:to\s+|your\s+|our\s+|the\s+|a\s+)?(?:him|hem|hym)\b/g,
        '$1 hymn'
      )
      .replace(/\s+/g, ' ')
      .trim();
  }

  detectHymnalEdition(utterance: string): string | null {
    if (!utterance) return null;
    this.ensureCorpusLoaded();
    const lower = this.normalizeHymnUtterance(utterance);

    // Check specific multi-word editions first so "Yoruba Baptist" isn't shadowed by "Baptist"
    if (/\b(?:ss&s|sacred\s+songs?(?:\s+(?:&|and)\s+solos?)?|sankey)\b/i.test(lower)) return 'sacred';
    if (/\b(?:50|fifty)\s+favorites?\b/i.test(lower)) return '50 favorites';
    if (/\b(?:50|fifty)\s+uncommon(?:\s+songs?)?\b/i.test(lower)) return '50 uncommon';
    if (/\bclassic\s+gospel(?:\s+hymns?)?\b/i.test(lower)) return 'classic gospel';
    if (/\b(?:worship\s+(?:and|&)\s+service(?:\s+hymn(?:al|book)?)?|wsh)\b/i.test(lower)) return 'worship and service';
    if (/\b(?:north\s+american(?:\s+hymn(?:al|book)?)?|nah)\b/i.test(lower)) return 'north american';
    if (/\byoruba\s+baptist\b/i.test(lower)) return 'yoruba baptist';
    if (/\bgospel\s+hymns?\b/i.test(lower)) return 'gospel';
    if (/\bfavorite\s+hymns?(?:\s+of\s+praise)?\b/i.test(lower)) return 'favorite hymns';
    if (/\b(?:hymns?\s+to\s+the\s+)?living\s+god\b/i.test(lower)) return 'living god';
    if (/\bworld\s+classic\b/i.test(lower)) return 'world classic';
    if (/\bbaptist\b/i.test(lower)) return 'baptist';
    if (/\b(?:methodist|mhb)\b/i.test(lower)) return 'methodist';
    if (/\banglican\b/i.test(lower)) return 'anglican';
    if (/\b(?:redemption|redeemed\s+hymn|rch)\b/i.test(lower)) return 'redemption';
    if (/\b(?:advent|christ\s+in\s+song|sda)\b/i.test(lower)) return 'advent';
    if (/\byoruba\b/i.test(lower)) return 'yoruba';
    if (/\bhausa\b/i.test(lower)) return 'hausa';
    if (/\b(?:french|chants?\s+joyeux)\b/i.test(lower)) return 'chants joyeux';
    if (/\b(?:spanish|himnos)\b/i.test(lower)) return 'himnos';
    if (/\bclassic\s+hymns?\b/i.test(lower)) return 'classic hymns';

    // Dynamic uniform matching against EVERY edition in the library (built-in + user-uploaded hymnals)
    for (const ed of this.editionCounts) {
      const nameL = ed.name.toLowerCase().trim();
      if (nameL.length >= 3 && lower.includes(nameL)) {
        return nameL;
      }
      const noParens = nameL.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
      if (noParens.length >= 4 && lower.includes(noParens)) {
        return nameL;
      }
      const stripped = noParens
        .replace(/\b(?:hymnal|hymnals|hymnbook|hymns?|songs?)\b/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (
        stripped.length >= 4 &&
        lower.includes(stripped) &&
        /\b(?:hymn|hymnal|hymnbook|congregational|\d{1,4})\b/i.test(lower)
      ) {
        return nameL;
      }
    }
    return null;
  }

  findHymnBySpokenInstruction(
    utterance: string,
    opts?: { allowBareNumber?: boolean; preferredEdition?: string | null; hymnModeActive?: boolean }
  ): {
    song: SongRecord;
    requestedSectionIndex?: number;
    requestedAction?: 'refrain' | 'first_last' | 'specific_stanza';
    matchReason: 'number' | 'hymnal_title' | 'title_cue' | 'title_exact';
  } | null {
    this.ensureCorpusLoaded();
    const rawLower = utterance.toLowerCase().trim();
    if (!rawLower) return null;

    // Normalize common voice-transcription variations of SS&S, "hymn" -> "him/hem/hym", and hymnal names
    const lower = this.normalizeHymnUtterance(rawLower);
    if (!lower) return null;

    // 1. Detect requested hymnal edition (fall back to recently spoken edition in multi-chunk speech)
    const explicitEditionFilter = this.detectHymnalEdition(lower);
    const editionFilter = explicitEditionFilter || opts?.preferredEdition || null;

    // 2. Parse spoken English number words or digits into integer
    const SMALL_NUMS: Record<string, number> = {
      zero: 0, oh: 0, o: 0,
      one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
      ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
      sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
      first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
    };
    const TENS_NUMS: Record<string, number> = {
      twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
    };

    const parseSpokenInt = (frag: string): number | null => {
      const d = frag.match(/\b(\d{1,4})\b/);
      if (d) return Number(d[1]);
      const words = frag
        .toLowerCase()
        .replace(/[^a-z\s-]/g, ' ')
        .replace(/-/g, ' ')
        .split(/\s+/)
        .filter((w) => w && w !== 'and');
      if (words.length === 0) return null;

      // Handle church shorthand: "one twenty" => 120, "one oh six" => 106, "two fifteen" => 215, "five seventeen" => 517
      if (words.length === 2 && SMALL_NUMS[words[0]] !== undefined && SMALL_NUMS[words[0]] >= 1 && SMALL_NUMS[words[0]] <= 9) {
        const w1 = words[1];
        if (TENS_NUMS[w1] !== undefined || (SMALL_NUMS[w1] !== undefined && SMALL_NUMS[w1] >= 10)) {
          return SMALL_NUMS[words[0]] * 100 + (TENS_NUMS[w1] ?? SMALL_NUMS[w1]);
        }
      }
      if (
        words.length === 3 &&
        SMALL_NUMS[words[0]] !== undefined &&
        SMALL_NUMS[words[0]] >= 1 &&
        SMALL_NUMS[words[0]] <= 9 &&
        (words[1] === 'oh' || words[1] === 'o' || words[1] === 'zero') &&
        SMALL_NUMS[words[2]] !== undefined &&
        SMALL_NUMS[words[2]] <= 9
      ) {
        return SMALL_NUMS[words[0]] * 100 + SMALL_NUMS[words[2]];
      }
      if (
        words.length === 3 &&
        SMALL_NUMS[words[0]] !== undefined &&
        SMALL_NUMS[words[0]] >= 1 &&
        SMALL_NUMS[words[0]] <= 9 &&
        TENS_NUMS[words[1]] !== undefined &&
        SMALL_NUMS[words[2]] !== undefined &&
        SMALL_NUMS[words[2]] <= 9
      ) {
        return SMALL_NUMS[words[0]] * 100 + TENS_NUMS[words[1]] + SMALL_NUMS[words[2]];
      }
      // Three single digits spoken sequentially: "five one seven" => 517
      if (
        words.length === 3 &&
        SMALL_NUMS[words[0]] !== undefined && SMALL_NUMS[words[0]] >= 1 && SMALL_NUMS[words[0]] <= 9 &&
        SMALL_NUMS[words[1]] !== undefined && SMALL_NUMS[words[1]] <= 9 &&
        SMALL_NUMS[words[2]] !== undefined && SMALL_NUMS[words[2]] <= 9
      ) {
        return SMALL_NUMS[words[0]] * 100 + SMALL_NUMS[words[1]] * 10 + SMALL_NUMS[words[2]];
      }

      let total = 0;
      let cur = 0;
      let matchedAny = false;
      for (const w of words) {
        if (SMALL_NUMS[w] !== undefined) {
          cur += SMALL_NUMS[w];
          matchedAny = true;
        } else if (TENS_NUMS[w] !== undefined) {
          cur += TENS_NUMS[w];
          matchedAny = true;
        } else if (w === 'hundred') {
          cur = (cur || 1) * 100;
          matchedAny = true;
        } else if (w === 'thousand') {
          total += (cur || 1) * 1000;
          cur = 0;
          matchedAny = true;
        } else {
          break;
        }
      }
      const val = total + cur;
      return matchedAny && val > 0 && val <= 9999 ? val : null;
    };

    // 3. Detect requested stanza / verse / refrain / chorus inside utterance
    const resolveRequestedSection = (
      song: SongRecord
    ): { index?: number; action?: 'refrain' | 'first_last' | 'specific_stanza' } => {
      if (/\b(?:refrain|chorus)\b/i.test(lower)) {
        const idx = song.sections.findIndex(
          (s) =>
            s.type === 'refrain' ||
            s.type === 'chorus' ||
            /refrain|chorus/i.test(s.label)
        );
        if (idx >= 0) return { index: idx, action: 'refrain' };
      }
      if (/\bbridge\b/i.test(lower)) {
        const idx = song.sections.findIndex(
          (s) => s.type === 'bridge' || /bridge/i.test(s.label)
        );
        if (idx >= 0) return { index: idx, action: 'specific_stanza' };
      }
      const stanzaOrVerseMatch = lower.match(
        /\b(?:stanza|verse)\s+(?:number\s+)?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|last|final)\b/i
      ) || lower.match(
        /\b(first|second|third|fourth|fifth|last|final)\s+(?:stanza|verse)\b/i
      );
      if (stanzaOrVerseMatch) {
        const token = stanzaOrVerseMatch[1].toLowerCase();
        const stanzas = song.sections
          .map((sec, idx) => ({ sec, idx }))
          .filter(
            ({ sec }) =>
              sec.type === 'stanza' ||
              sec.type === 'verse' ||
              /stanza|verse/i.test(sec.label)
          );
        if (token === 'last' || token === 'final') {
          const last = stanzas[stanzas.length - 1] ?? { idx: song.sections.length - 1 };
          return { index: last.idx, action: 'first_last' };
        }
        const n = parseSpokenInt(token);
        if (n && n >= 1) {
          const exactLabel = song.sections.findIndex((s) =>
            new RegExp(`\\b(?:stanza|verse)\\s+${n}\\b`, 'i').test(s.label)
          );
          if (exactLabel >= 0) return { index: exactLabel, action: 'specific_stanza' };
          if (stanzas[n - 1]) return { index: stanzas[n - 1].idx, action: 'specific_stanza' };
        }
      }
      return {};
    };

    // 4. Tier A: Spoken Hymn Number (congregational hymn, ANY hymnal + number, or hymn title + number)
    const numWordGroup =
      '(\\d{1,4}|(?:(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|oh|zero|and)\\b[\\s-]*){1,6})';

    // Remove stanza/verse/chapter number phrases from a scratch copy so they are never confused with the hymn number
    const withoutStanzaNums = lower
      .replace(
        /\b(?:stanza|verse|chapter)\s+(?:number\s+)?(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|last|final)\b/gi,
        ' '
      )
      .replace(/\b(?:first|second|third|fourth|fifth|last|final)\s+(?:stanza|verse)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const hymnAnchorRegex =
      /\b(?:congregational\s+hymn|opening\s+hymn|closing\s+hymn|processional\s+hymn|recessional\s+hymn|offertory\s+hymn|communion\s+hymn|church\s+hymn|hymn(?:book|al)?s?|song\s+(?:number|no\.?|#|page)|ss&s|sacred\s+songs?(?:\s+(?:&|and)\s+solos?)?|sankey|worship\s+(?:and|&)\s+service(?:\s+hymn(?:book|al)?)?|wsh|north\s+american(?:\s+hymn(?:book|al)?)?|nah|yoruba\s+baptist(?:\s+hymn(?:book|al)?)?|baptist(?:\s+hymn(?:book|al)?)?|methodist(?:\s+hymn(?:book|al)?)?|mhb|anglican(?:\s+hymn(?:book|al)?)?|redemption(?:\s+hymn(?:book|al)?)?|rch|advent(?:\s+hymn(?:book|al)s?)?|christ\s+in\s+song|sda(?:\s+hymn(?:book|al)?)?|chants?\s+joyeux|himnos(?:\s+cl[aá]sicos)?|gospel\s+hymns?|classic\s+gospel(?:\s+hymns?)?|favorite\s+hymns?(?:\s+of\s+praise)?|(?:hymns?\s+to\s+the\s+)?living\s+god|world\s+classic(?:\s+hymn(?:book|al)?)?|(?:50|fifty)\s+favorites?|(?:50|fifty)\s+uncommon(?:\s+songs?)?|hausa(?:\s+hymn(?:book|al)?)?|yoruba(?:\s+hymn(?:book|al)?)?)\b/i;

    const numPhraseRegex = new RegExp(
      `(?:congregational\\s+hymn|opening\\s+hymn|closing\\s+hymn|processional\\s+hymn|recessional\\s+hymn|offertory\\s+hymn|communion\\s+hymn|church\\s+hymn|hymn(?:book|al)?s?|song|number|no\\.?|page|ss&s|sacred\\s+songs?(?:\\s+(?:&|and)\\s+solos?)?|sankey|worship\\s+(?:and|&)\\s+service(?:\\s+hymn(?:book|al)?)?|wsh|north\\s+american(?:\\s+hymn(?:book|al)?)?|nah|yoruba\\s+baptist(?:\\s+hymn(?:book|al)?)?|baptist(?:\\s+hymn(?:book|al)?)?|methodist(?:\\s+hymn(?:book|al)?)?|mhb|anglican(?:\\s+hymn(?:book|al)?)?|redemption(?:\\s+hymn(?:book|al)?)?|rch|advent(?:\\s+hymn(?:book|al)s?)?|christ\\s+in\\s+song|sda(?:\\s+hymn(?:book|al)?)?|chants?\\s+joyeux|himnos(?:\\s+cl[aá]sicos)?|gospel\\s+hymns?|classic\\s+gospel(?:\\s+hymns?)?|favorite\\s+hymns?(?:\\s+of\\s+praise)?|(?:hymns?\\s+to\\s+the\\s+)?living\\s+god|world\\s+classic(?:\\s+hymn(?:book|al)?)?|(?:50|fifty)\\s+favorites?|(?:50|fifty)\\s+uncommon(?:\\s+songs?)?|hausa(?:\\s+hymn(?:book|al)?)?|yoruba(?:\\s+hymn(?:book|al)?)?)[\\s,.:;-]+(?:(?:for|today|this|morning|evening|tonight|service|will|be|is|are|was|from|in|of|the|our|your|open|turn|go|to|at|on|titled|called|please|kindly|let'?s|take|sing)[\\s,.:;-]+){0,6}(?:page|number|no\\.?|#)?[\\s,.:;-]*${numWordGroup}`,
      'i'
    );

    // Strip edition phrase first if it contains a number ("50 Favorites 2") so we don't misread "50" as the hymn number
    const editionStripped = this.stripEditionPhraseFromQuery(withoutStanzaNums, explicitEditionFilter);
    let hymnNum: number | null = null;
    if (explicitEditionFilter && /\b(?:50|fifty)\b/.test(explicitEditionFilter) && editionStripped) {
      const mAfter = editionStripped.match(
        new RegExp(`(?:^|[\\s,.:;-])(?:page|number|no\\.?|#)?[\\s,.:;-]*${numWordGroup}`, 'i')
      );
      if (mAfter) hymnNum = parseSpokenInt(mAfter[1]);
    }
    if (hymnNum === null) {
      const numMatch = withoutStanzaNums.match(numPhraseRegex);
      hymnNum = numMatch ? parseSpokenInt(numMatch[1]) : null;
    }
    // Flexible tail fallback: if ANY hymn keyword/edition anchor was spoken, grab the first number within 10 words after it
    if (hymnNum === null) {
      const anchorMatch = withoutStanzaNums.match(hymnAnchorRegex);
      if (anchorMatch && typeof anchorMatch.index === 'number') {
        const tail = withoutStanzaNums
          .slice(anchorMatch.index + anchorMatch[0].length)
          .replace(/^[\s,.:;-]+/, '');
        const tailWords = tail.split(/\s+/).slice(0, 10).join(' ');
        const tailNumMatch = tailWords.match(new RegExp(`(?:^|[\\s,.:;-])(?:page|number|no\\.?|#)?[\\s,.:;-]*${numWordGroup}`, 'i'));
        if (tailNumMatch) {
          hymnNum = parseSpokenInt(tailNumMatch[1]);
        }
      }
    }
    // Also support ANY dynamic built-in or uploaded hymnal edition name + number
    if (hymnNum === null && explicitEditionFilter) {
      const mStripped = editionStripped.match(
        new RegExp(`(?:^|[\\s,.:;-])(?:is\\s+|to\\s+|at\\s+|on\\s+)?(?:page|number|no\\.?|#)?[\\s,.:;-]*${numWordGroup}`, 'i')
      );
      if (mStripped) {
        hymnNum = parseSpokenInt(mStripped[1]);
      }
    }
    // Also support "<Hymn Title> <number>" or "<number> <Hymn Title>" (e.g. "God Will Take Care of You 517", "How Great Thou Art 200")
    let hasTrailingTitleNum = false;
    if (hymnNum === null && !/\b(?:stanza|verse|chapter|point|pm|am|o'?clock)\b/i.test(lower)) {
      const titlePlusNum = lower.match(/^([a-z][a-z\s',!-]{4,60}?)\s+(?:page|number|no\.?|#)?\s*(\d{1,4})$/i);
      const numPlusTitle = lower.match(/^#?(\d{1,4})\s+([a-z][a-z\s',!-]{4,60})$/i);
      if (titlePlusNum) {
        hymnNum = Number(titlePlusNum[2]);
        hasTrailingTitleNum = true;
      } else if (numPlusTitle) {
        hymnNum = Number(numPlusTitle[1]);
        hasTrailingTitleNum = true;
      }
    }
    // Allow bare spoken hymn number (e.g. "517", "five seventeen", "open to 45", "page 517") when already in Hymns mode
    // or right after naming a hymnal book in the previous chunk
    if (
      hymnNum === null &&
      opts?.allowBareNumber &&
      !/\b(?:stanza|verse|chapter|point)\b/i.test(lower)
    ) {
      const bareClean = lower
        .replace(/\b(?:please|kindly|open|turn|to|go|page|number|no\.?|let'?s|take|sing|the|now|okay|ok|it'?s|is)\b/g, ' ')
        .replace(/[^a-z0-9\s-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (bareClean && bareClean.split(/\s+/).length <= 5) {
        hymnNum = parseSpokenInt(bareClean);
      }
    }

    // Prepare cleaned title words (used both to disambiguate title+number across hymnals AND for Tier B title matching)
    const cleanedTitleQuery = this.stripEditionPhraseFromQuery(lower, editionFilter)
      .replace(
        /\b(?:please|kindly|now|okay|ok|yes|yeah|well|church|brethren|everyone|all|stand|rise|up|together|morning|evening|today|tonight|service|let'?s|let\s+us|shall\s+we|i\s+can|we\s+can|we\s+are\s+going\s+to|we'?re\s+going\s+to|we\s+will|will\s+be|our|your|this|for|with\s+me|with\s+us|congregational|opening|closing|processional|recessional|offertory|communion|open\s+your\s+hymn(?:book|al)?s?\s+to|open\s+(?:to|your)\s+hymn(?:book|al)?|turn\s+to|project|display|show|put\s+up|play|sing|take|some|from|in\s+the|in|is|the\s+hymn|hymn\s+titled|hymn\s+called|song\s+titled|song\s+called|titled|called|entitled|named|page|hymnbook|hymnal|hymns?|songs?|worship|praise|number|no\.?)\b/g,
        ' '
      )
      .replace(
        /\b(?:stanza|verse)\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|last|final)\b/g,
        ' '
      )
      .replace(/\b(?:refrain|chorus|bridge)\b/g, ' ')
      .replace(/#?\b\d{1,4}\b/g, ' ')
      .replace(/[^a-z0-9\s'à-ÿ]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (hymnNum !== null) {
      const bucket = this.tokenIndex.get(String(hymnNum)) || [];
      const editionCandidates = bucket
        .map((idx) => this.songs[idx])
        .filter((s) => s && s.hymnNumber === hymnNum);

      if (editionCandidates.length > 0) {
        // Check if title words were ALSO spoken alongside the number (e.g. "How Great Thou Art 200" or "SS&S 517 God Will Take Care")
        const titleHintTokens = tokenize(cleanedTitleQuery).filter((t) => t.length >= 3 && !STOPWORDS.has(t));
        const scoreTitleOverlap = (c: SongRecord): number => {
          if (titleHintTokens.length === 0) return 0;
          const hay = `${c.title.toLowerCase()} ${c.openingLine.toLowerCase()}`;
          let hits = 0;
          for (const t of titleHintTokens) {
            if (hay.includes(t)) hits++;
          }
          return hits / titleHintTokens.length;
        };

        let best: SongRecord | undefined;
        // If triggered purely by "<Title> <Number>" without an explicit hymnal keyword, REQUIRE strong title agreement
        // so unrelated sentences like "we have 200 members" never accidentally trigger a hymn!
        if (hasTrailingTitleNum) {
          const titleMatched = editionCandidates
            .map((c) => ({ c, ov: scoreTitleOverlap(c) }))
            .filter((x) => x.ov >= 0.65)
            .sort((a, b) => b.ov - a.ov);
          if (titleMatched.length > 0) {
            best = titleMatched[0].c;
          }
        } else {
          if (editionFilter) {
            const edMatches = editionCandidates.filter((c) => this.editionMatchesFilter(c.hymnalEdition, editionFilter));
            if (edMatches.length > 0) {
              best =
                titleHintTokens.length > 0
                  ? edMatches.slice().sort((a, b) => scoreTitleOverlap(b) - scoreTitleOverlap(a))[0]
                  : edMatches[0];
            }
          }
          if (!best && titleHintTokens.length >= 2) {
            const titleMatched = editionCandidates
              .map((c) => ({ c, ov: scoreTitleOverlap(c) }))
              .filter((x) => x.ov >= 0.6)
              .sort((a, b) => b.ov - a.ov);
            if (titleMatched.length > 0) best = titleMatched[0].c;
          }
          if (!best) {
            // Prefer user-uploaded hymnals first, then canonical Sacred Songs & Solos (SS&S), then first candidate
            best =
              editionCandidates.find((c) => c.id.startsWith('upl-')) ||
              editionCandidates.find((c) => this.editionMatchesFilter(c.hymnalEdition, 'sacred')) ||
              editionCandidates[0];
          }
        }

        if (best) {
          const secReq = resolveRequestedSection(best);
          return {
            song: best,
            requestedSectionIndex: secReq.index,
            requestedAction: secReq.action,
            matchReason: 'number',
          };
        }
      }
    }

    // 5. Tier B: Spoken Hymn Title &/or Hymnal Name
    const hasHymnCue =
      Boolean(editionFilter) ||
      Boolean(opts?.hymnModeActive) ||
      /\b(?:congregational\s+hymn|opening\s+hymn|closing\s+hymn|hymn|hymnal|hymnbook|sing|song|worship|praise|chorus|stanza|refrain|let'?s\s+take|open\s+(?:to|your\s+hymn))\b/i.test(
        lower
      );

    const queryTokens = tokenize(cleanedTitleQuery || lower).filter(
      (t) => t.length >= 2 && !STOPWORDS.has(t)
    );
    const wordCount = lower.split(/\s+/).filter(Boolean).length;

    // Collect candidates from curated top songs + inverted token index
    const candidateCounts = new Map<number, number>();
    for (let i = 0; i < Math.min(INITIAL_SONGS.length + 12, this.songs.length); i++) {
      candidateCounts.set(i, 1);
    }
    for (const tok of queryTokens) {
      if (tok.length < 3) continue;
      for (const idx of this.tokenIndex.get(tok) || []) {
        candidateCounts.set(idx, (candidateCounts.get(idx) || 0) + 2);
      }
    }

    const candidates = Array.from(candidateCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 80)
      .map(([idx]) => this.songs[idx]);

    let bestTitleSong: SongRecord | null = null;
    let bestTitleScore = 0;

    for (const s of candidates) {
      const rawTitle = s.title.toLowerCase();
      const shortTitle = rawTitle.split('(')[0].replace(/[^a-z0-9\s']/g, ' ').replace(/\s+/g, ' ').trim();
      const openLower = s.openingLine.toLowerCase().replace(/[^a-z0-9\s']/g, ' ').replace(/\s+/g, ' ').trim();

      const edMatches = editionFilter ? this.editionMatchesFilter(s.hymnalEdition, editionFilter) : false;

      let score = edMatches ? 0.25 : 0;

      // Exact phrase inclusion checks
      if (shortTitle.length >= 6 && lower.includes(shortTitle)) {
        score += 1.0 + Math.min(0.3, shortTitle.length / 60);
      } else if (cleanedTitleQuery && shortTitle === cleanedTitleQuery) {
        score += 1.25;
      } else if (openLower.length >= 12 && lower.includes(openLower)) {
        score += 0.95;
      } else if (cleanedTitleQuery.length >= 5) {
        const titleToks = tokenize(shortTitle).filter((t) => !STOPWORDS.has(t));
        const cleanToks = tokenize(cleanedTitleQuery).filter((t) => !STOPWORDS.has(t));
        if (titleToks.length > 0 && cleanToks.length > 0) {
          let hits = 0;
          for (const t of titleToks) {
            if (cleanToks.includes(t)) hits++;
          }
          const titleCoverage = hits / titleToks.length;
          const queryCoverage = hits / cleanToks.length;
          const minTitleCov = hasHymnCue ? 0.65 : 0.72;
          const minQueryCov = hasHymnCue ? 0.42 : 0.5;
          if (
            hits >= 2 &&
            titleCoverage >= minTitleCov &&
            queryCoverage >= minQueryCov &&
            (hasHymnCue || wordCount <= 8)
          ) {
            score += titleCoverage * 0.72 + queryCoverage * 0.28 + (hasHymnCue ? 0.12 : 0);
          }
        }
      }

      // Guard against accidental title matches on long sermon prose / Bible quotes without a hymnal cue
      if (!hasHymnCue && wordCount > 7) {
        continue;
      }

      if (score >= 0.85 && score > bestTitleScore) {
        bestTitleScore = score;
        bestTitleSong = s;
      }
    }

    if (bestTitleSong) {
      const secReq = resolveRequestedSection(bestTitleSong);
      return {
        song: bestTitleSong,
        requestedSectionIndex: secReq.index,
        requestedAction: secReq.action,
        matchReason: editionFilter ? 'hymnal_title' : hasHymnCue ? 'title_cue' : 'title_exact',
      };
    }

    return null;
  }

  alignLiveLyrics(
    spokenText: string,
    currentSongId: string | null,
    currentSectionId: string | null,
    opts?: { restrictToSongId?: string | null }
  ): LyricMatchResult | null {
    this.ensureCorpusLoaded();
    const rawInput = tokenize(spokenText);
    const meaningfulInput = rawInput.filter((t) => t.length >= 3 && !STOPWORDS.has(t));
    const inputTokens = meaningfulInput.length >= 2 ? meaningfulInput : rawInput;
    if (inputTokens.length < 3) return null;
    const inputPhonetics = inputTokens.map(phoneticKey);

    let candidates: SongRecord[];
    if (opts?.restrictToSongId) {
      const locked = this.getSongById(opts.restrictToSongId);
      candidates = locked ? [locked] : [];
    } else {
      // Narrow 10,700+ songs across ALL hymnals down to top ~140 candidates via inverted token index (<4ms)
      const candidateScores = new Map<number, number>();
      for (let i = 0; i < Math.min(INITIAL_SONGS.length, this.songs.length); i++) {
        candidateScores.set(i, 1);
      }
      if (currentSongId) {
        const curIdx = this.songs.findIndex((s) => s.id === currentSongId);
        if (curIdx >= 0) candidateScores.set(curIdx, 100);
      }

      for (const tok of inputTokens) {
        if (tok.length < 3 || STOPWORDS.has(tok)) continue;
        const bucket = this.tokenIndex.get(tok);
        if (!bucket) continue;
        for (const idx of bucket) {
          candidateScores.set(idx, (candidateScores.get(idx) || 0) + 1);
        }
      }

      candidates = Array.from(candidateScores.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 140)
        .map(([idx]) => this.songs[idx]);
    }

    let bestMatch: LyricMatchResult | null = null;
    let bestScore = 0;

    for (const song of candidates) {
      const isCurrentSong = song.id === currentSongId;
      for (const section of song.sections) {
        const isCurrentSection = isCurrentSong && section.id === currentSectionId;

        for (let lineIdx = 0; lineIdx < section.lines.length; lineIdx++) {
          const singleLine = section.lines[lineIdx] || '';
          const twoLines = section.lines.slice(lineIdx, lineIdx + 2).join(' ');
          const windows = singleLine === twoLines ? [singleLine] : [singleLine, twoLines];

          for (const windowText of windows) {
            const rawTarget = tokenize(windowText);
            const meaningfulTarget = rawTarget.filter((t) => t.length >= 3 && !STOPWORDS.has(t));
            const targetTokens = meaningfulTarget.length >= 2 ? meaningfulTarget : rawTarget;
            if (targetTokens.length < 2) continue;

            const targetPhonetics = targetTokens.map(phoneticKey);
            const matchedTokens: string[] = [];
            let exactHits = 0;
            let phoneticHits = 0;

            for (let i = 0; i < inputTokens.length; i++) {
              const tok = inputTokens[i];
              const pho = inputPhonetics[i];
              if (targetTokens.includes(tok)) {
                exactHits++;
                matchedTokens.push(tok);
              } else if (pho.length >= 2 && targetPhonetics.includes(pho)) {
                phoneticHits += 0.8;
                matchedTokens.push(tok);
              }
            }

            const totalHits = exactHits + phoneticHits;
            if (totalHits < 3) continue;

            // Balanced harmonic / directional lyric match ratio (prevents short 2-word accidental spikes)
            const inputCov = totalHits / Math.max(inputTokens.length, 3);
            const targetCov = totalHits / Math.max(targetTokens.length, 3);
            const rawOverlap = Math.min(0.99, Math.max(inputCov * 0.65 + targetCov * 0.35, Math.min(inputCov, targetCov)));
            const continuityBonus = isCurrentSong ? (isCurrentSection ? 0.12 : 0.06) : 0;
            const totalScore = Math.min(0.99, rawOverlap + continuityBonus);

            if (totalScore > bestScore && rawOverlap >= 0.55) {
              bestScore = totalScore;
              const nextLine =
                section.lines[lineIdx + 1] ??
                song.sections[song.sections.indexOf(section) + 1]?.lines[0] ??
                null;

              bestMatch = {
                song,
                section,
                lineIndex: lineIdx,
                nextLineText: nextLine,
                confidence: Number(totalScore.toFixed(2)),
                matchedTokens: Array.from(new Set(matchedTokens)),
              };
            }
          }
        }
      }
    }

    return bestMatch;
  }
}

export const songStore = new HymnAndSongStore();
