import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import type { SongRecord } from '../../shared/types.ts';

const INITIAL_SONGS: SongRecord[] = [
  {
    id: 'hymn-sss-1',
    title: 'Blessed Assurance (Jesus Is Mine)',
    artistOrAuthor: 'Fanny J. Crosby / Phoebe Knapp',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 1,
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
    id: 'hymn-sss-75',
    title: 'What a Friend We Have in Jesus',
    artistOrAuthor: 'Joseph M. Scriven / Charles C. Converse',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 75,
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
    id: 'hymn-sss-106',
    title: 'Holy, Holy, Holy! Lord God Almighty',
    artistOrAuthor: 'Reginald Heber / John B. Dykes',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 106,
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
    id: 'hymn-sss-120',
    title: 'Amazing Grace (How Sweet the Sound)',
    artistOrAuthor: 'John Newton',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 120,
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
    id: 'hymn-sss-147',
    title: 'Rock of Ages, Cleft for Me',
    artistOrAuthor: 'Augustus M. Toplady',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 147,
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
    id: 'hymn-sss-215',
    title: 'It Is Well with My Soul',
    artistOrAuthor: 'Horatio G. Spafford / Philip P. Bliss',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 215,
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
    id: 'hymn-sss-256',
    title: 'Great Is Thy Faithfulness',
    artistOrAuthor: 'Thomas O. Chisholm',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 256,
    tune: 'Faithfulness',
    meter: '11.10.11.10 with Refrain',
    tempoBpm: 74,
    openingLine: 'Great is Thy faithfulness, O God my Father',
    copyright: 'Public Domain / Offline Hymnal',
    source: 'Offline SS&S Archive',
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
    id: 'hymn-sss-320',
    title: 'Be Thou My Vision',
    artistOrAuthor: 'Irish Hymn / Mary E. Byrne',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 320,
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
    id: 'hymn-sss-410',
    title: 'To God Be the Glory',
    artistOrAuthor: 'Fanny J. Crosby / William H. Doane',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 410,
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
    id: 'hymn-sss-512',
    title: 'Trust and Obey',
    artistOrAuthor: 'John H. Sammis / Daniel B. Towner',
    category: 'hymn',
    language: 'English',
    hymnalEdition: 'Sacred Songs & Solos (SS&S)',
    hymnNumber: 512,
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

export class HymnAndSongStore {
  private songs: SongRecord[] = [...INITIAL_SONGS];
  private songById = new Map<string, SongRecord>();
  private tokenIndex = new Map<string, number[]>();
  private editionCounts: Array<{ name: string; count: number }> = [];
  private corpusLoaded = false;

  constructor() {
    // Index curated initial hymns immediately (<2ms) so server binds HTTP instantly;
    // load the full 9,572-hymn compressed archive lazily right after first paint or on first query.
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
      const existingTitleLines = new Set(
        this.songs.map(
          (s) => `${s.title.toLowerCase().replace(/[^a-z0-9]/g, '')}|${s.openingLine.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 32)}`
        )
      );

      for (const h of parsed) {
        if (!h || !h.id || !h.title || !Array.isArray(h.sections) || h.sections.length === 0) continue;
        if (existingIds.has(h.id)) continue;

        const key = `${h.title.toLowerCase().replace(/[^a-z0-9]/g, '')}|${(h.openingLine || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 32)}`;
        // Preserve SS&S curated hymns when identical opening line exists, unless edition differs
        if (existingTitleLines.has(key) && h.hymnalEdition === 'Sacred Songs & Solos (SS&S)' && h.hymnNumber) {
          // Keep curated if same hymnNumber; otherwise allow numbered SS&S entry
          const sameCuratedNum = INITIAL_SONGS.some(
            (cur) => cur.hymnalEdition === 'Sacred Songs & Solos (SS&S)' && cur.hymnNumber === h.hymnNumber
          );
          if (sameCuratedNum) continue;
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

    this.editionCounts = Array.from(editionMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => {
        // Put Sacred Songs & Solos (SS&S) and Gospel Hymns & SS&S Classics first
        const priority = (n: string) => {
          if (n.includes('Sacred Songs & Solos')) return 0;
          if (n.includes('Gospel Hymns & SS&S')) return 1;
          if (n.includes('Contemporary')) return 2;
          if (n.includes('Baptist')) return 3;
          return 10;
        };
        const pa = priority(a.name);
        const pb = priority(b.name);
        if (pa !== pb) return pa - pb;
        return b.count - a.count;
      });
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
      let totalMatched = 0;
      for (const s of this.songs) {
        if (!matchesMeta(s)) continue;
        totalMatched++;
        if (matched.length < limit) matched.push(s);
      }
      return { songs: matched, totalMatched };
    }

    const numQueryMatch = trimmed.match(/^#?(\d{1,4})$/);
    const numTarget = numQueryMatch ? Number(numQueryMatch[1]) : null;
    const queryTokens = tokenize(trimmed).filter((t) => t.length >= 2);

    // Gather fast candidates from inverted index when query has >= 3 char tokens
    const candidateScores = new Map<number, number>();
    const longTokens = queryTokens.filter((t) => t.length >= 3 && !STOPWORDS.has(t));

    if (numTarget !== null) {
      const numBucket = this.tokenIndex.get(String(numTarget)) || [];
      for (const idx of numBucket) {
        candidateScores.set(idx, (candidateScores.get(idx) || 0) + 10);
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

    // If short prefix query (e.g. "ss", "hy") or few token hits, scan sequentially for substring matches
    const scored: Array<{ song: SongRecord; score: number }> = [];
    const useCandidatesOnly = candidateScores.size > 0 && longTokens.length > 0 && trimmed.length >= 3;

    const evaluateIndex = (idx: number, baseScore: number) => {
      const s = this.songs[idx];
      if (!matchesMeta(s)) return;

      const titleL = s.title.toLowerCase();
      const authorL = s.artistOrAuthor.toLowerCase();
      const openL = s.openingLine.toLowerCase();
      const edL = (s.hymnalEdition || '').toLowerCase();

      let score = baseScore;
      if (numTarget !== null && s.hymnNumber === numTarget) score += 20;
      if (titleL === trimmed) score += 25;
      else if (titleL.startsWith(trimmed)) score += 16;
      else if (titleL.includes(trimmed)) score += 11;

      if (openL.includes(trimmed)) score += 8;
      if (authorL.includes(trimmed)) score += 6;
      if (edL.includes(trimmed)) score += 4;

      if (score === baseScore && queryTokens.length > 0) {
        const hay = `${titleL} ${openL} ${authorL} ${s.sections[0]?.lines.join(' ').toLowerCase() || ''}`;
        let tokenHits = 0;
        for (const t of queryTokens) {
          if (hay.includes(t)) tokenHits++;
        }
        if (tokenHits === 0) return;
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
      // Also run substring scan on curated INITIAL_SONGS (top 25) + edition prefix matches if < 15 hits
      if (scored.length < 15) {
        for (let idx = 0; idx < this.songs.length; idx++) {
          if (candidateScores.has(idx)) continue;
          const s = this.songs[idx];
          if (
            s.title.toLowerCase().includes(trimmed) ||
            s.openingLine.toLowerCase().includes(trimmed) ||
            s.artistOrAuthor.toLowerCase().includes(trimmed)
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

  detectHymnalEdition(utterance: string): string | null {
    if (!utterance) return null;
    const lower = utterance
      .toLowerCase()
      .replace(/\bdouble\s+s\s+(?:and\s+)?s\b/g, 'ss&s')
      .replace(/\bs\.?\s*s\.?\s*(?:&|and)\s*s\.?\b/g, 'ss&s')
      .replace(/\bs\.?\s*(?:&|and)\s*s\.?\b/g, 'ss&s')
      .replace(/\bsss\b/g, 'ss&s')
      .replace(/\bsongs?\s+(?:and|on|&)\s+solos?'?s?\b/g, 'sacred songs and solos');
    if (/\b(?:ss&s|sacred\s+songs?(?:\s+(?:&|and)\s+solos?)?|sankey)\b/i.test(lower)) return 'sacred';
    if (/\bgospel\s+hymns?\b/i.test(lower)) return 'gospel';
    if (/\bbaptist\b/i.test(lower)) return 'baptist';
    if (/\b(?:methodist|mhb)\b/i.test(lower)) return 'methodist';
    if (/\banglican\b/i.test(lower)) return 'anglican';
    if (/\b(?:redemption|redeemed\s+hymn|rch)\b/i.test(lower)) return 'redemption';
    if (/\b(?:advent|christ\s+in\s+song|sda)\b/i.test(lower)) return 'advent';
    if (/\byoruba\b/i.test(lower)) return 'yoruba';
    if (/\bhausa\b/i.test(lower)) return 'hausa';
    if (/\b(?:french|chants?\s+joyeux)\b/i.test(lower)) return 'chants joyeux';
    if (/\b(?:spanish|himnos)\b/i.test(lower)) return 'himnos';
    if (/\bfavorite\s+hymns?\b/i.test(lower)) return 'favorite hymns';
    if (/\b(?:living\s+god)\b/i.test(lower)) return 'living god';
    if (/\bworld\s+classic\b/i.test(lower)) return 'world classic';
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

    // Normalize common voice-transcription variations of SS&S, "hymn" -> "him", and hymnal names
    const lower = rawLower
      .replace(/\bdouble\s+s\s+(?:and\s+)?s\b/g, 'ss&s')
      .replace(/\bs\.?\s*s\.?\s*(?:&|and)\s*s\.?\b/g, 'ss&s')
      .replace(/\bs\.?\s*(?:&|and)\s*s\.?\b/g, 'ss&s')
      .replace(/\bsss\b/g, 'ss&s')
      .replace(/\bsongs?\s+(?:and|on|&)\s+solos?'?s?\b/g, 'sacred songs and solos')
      .replace(/\bhymn[\s-]+books?\b/g, 'hymnbook')
      .replace(/\bhim[\s-]+books?\b/g, 'hymnbook')
      .replace(/\bhimnal\b/g, 'hymnal')
      .replace(/\bhim\s+(number|no\.?|#|titled|called|\d{1,4})\b/g, 'hymn $1')
      .replace(/\b(open|turn|sing|take)\s+(?:to\s+)?him\b/g, '$1 hymn');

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

      // Handle church shorthand: "one twenty" => 120, "one oh six" => 106, "two fifteen" => 215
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

    // 4. Tier A: Spoken Hymn Number (digits or spoken English number words)
    const numPhraseRegex =
      /(?:hymn(?:book|al)?s?|song|number|no\.?|ss&s|sacred\s+songs?(?:\s+(?:&|and)\s+solos?)?|sankey|baptist(?:\s+hymn(?:book|al)?)?|methodist(?:\s+hymn(?:book|al)?)?|mhb|anglican(?:\s+hymn(?:book|al)?)?|redemption(?:\s+hymn(?:book|al)?)?|rch|advent(?:\s+hymn(?:book|al)?)?|christ\s+in\s+song|chants?\s+joyeux|himnos|gospel\s+hymns?|favorite\s+hymns?|living\s+god|hausa(?:\s+hymn(?:book|al)?)?|yoruba(?:\s+hymn(?:book|al)?)?)\s*(?:to\s+)?(?:number|no\.?|#)?\s*(\d{1,4}|(?:(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|oh|zero|and)\b[\s-]*){1,6})/i;

    const numMatch = lower.match(numPhraseRegex);
    let hymnNum = numMatch ? parseSpokenInt(numMatch[1]) : null;
    // Allow bare spoken hymn number (e.g. "120", "one twenty", "open to 45") when already in Hymns mode
    // or right after naming a hymnal book in the previous chunk
    if (
      hymnNum === null &&
      opts?.allowBareNumber &&
      !/\b(?:stanza|verse|chapter|point)\b/i.test(lower)
    ) {
      const bareClean = lower
        .replace(/\b(?:please|kindly|open|turn|to|go|page|let'?s|take|sing|the|now|okay|ok)\b/g, ' ')
        .replace(/[^a-z0-9\s-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (bareClean && bareClean.split(/\s+/).length <= 5) {
        hymnNum = parseSpokenInt(bareClean);
      }
    }

    if (hymnNum !== null) {
      const bucket = this.tokenIndex.get(String(hymnNum)) || [];
      const editionCandidates = bucket
        .map((idx) => this.songs[idx])
        .filter((s) => s && s.hymnNumber === hymnNum);

      if (editionCandidates.length > 0) {
        let best = editionCandidates[0];
        if (editionFilter) {
          best =
            editionCandidates.find((c) => {
              const ed = (c.hymnalEdition || '').toLowerCase();
              return editionFilter === 'sacred'
                ? ed.includes('sacred') || ed.includes('ss&s')
                : ed.includes(editionFilter);
            }) || best;
        }
        const secReq = resolveRequestedSection(best);
        return {
          song: best,
          requestedSectionIndex: secReq.index,
          requestedAction: secReq.action,
          matchReason: 'number',
        };
      }
    }

    // 5. Tier B: Spoken Hymn Title &/or Hymnal Name
    const hasHymnCue =
      Boolean(editionFilter) ||
      Boolean(opts?.hymnModeActive) ||
      /\b(?:hymn|hymnal|hymnbook|sing|song|worship|praise|chorus|stanza|refrain|let'?s\s+take|open\s+(?:to|your\s+hymn))\b/i.test(
        lower
      );

    // Strip common command prefixes/suffixes so "From Baptist Hymnal let's sing How Great Thou Art stanza 2" -> "how great thou art"
    const cleanedTitleQuery = lower
      .replace(
        /\b(?:please|kindly|now|okay|ok|yes|yeah|well|church|let'?s|let\s+us|i\s+can|we\s+can|we\s+are\s+going\s+to|we\s+will|open\s+your\s+hymn(?:book|al)?s?\s+to|open\s+(?:to|your)\s+hymn(?:book|al)?|turn\s+to|project|display|show|put\s+up|play|sing|take|some|from|in\s+the|in|the\s+hymn|hymn\s+titled|hymn\s+called|song\s+titled|song\s+called|hymnbook|hymnal|hymn)\b/g,
        ' '
      )
      .replace(
        /\b(?:ss&s|sacred\s+songs?(?:\s+(?:&|and)\s+solos?)?|sankey|gospel\s+hymns?|baptist|methodist|mhb|anglican|redemption|rch|advent|christ\s+in\s+song|chants?\s+joyeux|himnos|yoruba|hausa|world\s+classic|favorite\s+hymns?|hymns\s+to\s+the\s+living\s+god)\b/g,
        ' '
      )
      .replace(
        /\b(?:stanza|verse)\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|last|final)\b/g,
        ' '
      )
      .replace(/\b(?:refrain|chorus|bridge)\b/g, ' ')
      .replace(/[^a-z0-9\s']/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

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

      const edMatches = editionFilter
        ? (() => {
            const ed = (s.hymnalEdition || '').toLowerCase();
            return editionFilter === 'sacred'
              ? ed.includes('sacred') || ed.includes('ss&s')
              : ed.includes(editionFilter);
          })()
        : false;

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
          if (
            hits >= 2 &&
            titleCoverage >= 0.72 &&
            queryCoverage >= 0.5 &&
            (hasHymnCue || wordCount <= 8)
          ) {
            score += titleCoverage * 0.7 + queryCoverage * 0.3;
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
    currentSectionId: string | null
  ): LyricMatchResult | null {
    const rawInput = tokenize(spokenText);
    const meaningfulInput = rawInput.filter((t) => t.length >= 3 && !STOPWORDS.has(t));
    const inputTokens = meaningfulInput.length >= 2 ? meaningfulInput : rawInput;
    if (inputTokens.length < 2) return null;
    const inputPhonetics = inputTokens.map(phoneticKey);

    // Narrow 9,500+ songs down to top ~50 candidates via inverted token index (<2ms)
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

    const candidates = Array.from(candidateScores.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 55)
      .map(([idx]) => this.songs[idx]);

    let bestMatch: LyricMatchResult | null = null;
    let bestScore = 0;

    for (const song of candidates) {
      const isCurrentSong = song.id === currentSongId;
      for (const section of song.sections) {
        const isCurrentSection = isCurrentSong && section.id === currentSectionId;

        for (let lineIdx = 0; lineIdx < section.lines.length; lineIdx++) {
          const windowLines = section.lines.slice(lineIdx, lineIdx + 2).join(' ');
          const rawTarget = tokenize(windowLines);
          const meaningfulTarget = rawTarget.filter((t) => t.length >= 3 && !STOPWORDS.has(t));
          const targetTokens = meaningfulTarget.length >= 2 ? meaningfulTarget : rawTarget;
          if (targetTokens.length === 0) continue;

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
              phoneticHits += 0.78;
              matchedTokens.push(tok);
            }
          }

          const rawOverlap =
            (exactHits + phoneticHits) /
            Math.max(Math.min(inputTokens.length, targetTokens.length), 2);
          const continuityBonus = isCurrentSong ? (isCurrentSection ? 0.14 : 0.08) : 0;
          const totalScore = Math.min(0.99, rawOverlap + continuityBonus);

          if (totalScore > bestScore && rawOverlap >= 0.48 && exactHits + phoneticHits >= 2) {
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

    return bestMatch;
  }
}

export const songStore = new HymnAndSongStore();
