import type { SlideItem } from '../types';
import { formatLyricsIntoSlides } from '../utils/lyricFormatter';

export type OfflineSongOrigin = 'public_domain' | 'cached' | 'imported';

export interface OfflineSongRecord {
  id: string;
  title: string;
  artist: string;
  origin: OfflineSongOrigin;
  lyrics: string;
  slides: SlideItem[];
  sourceUrl?: string;
  updatedAt: number;
}

interface HymnSeed {
  id: string;
  title: string;
  artist: string;
  lyrics: string;
}

const PUBLIC_DOMAIN_HYMN_SEEDS: HymnSeed[] = [
  {
    id: 'pd-amazing-grace',
    title: 'Amazing Grace',
    artist: 'John Newton (1779)',
    lyrics: `[Verse 1]
Amazing grace! How sweet the sound
That saved a wretch like me!
I once was lost, but now am found;
Was blind, but now I see.

[Verse 2]
'Twas grace that taught my heart to fear,
And grace my fears relieved;
How precious did that grace appear
The hour I first believed.

[Verse 3]
Through many dangers, toils, and snares,
I have already come;
'Tis grace hath brought me safe thus far,
And grace will lead me home.

[Verse 4]
When we've been there ten thousand years,
Bright shining as the sun,
We've no less days to sing God's praise
Than when we'd first begun.`,
  },
  {
    id: 'pd-great-is-thy-faithfulness',
    title: 'Great Is Thy Faithfulness',
    artist: 'Thomas O. Chisholm (1923)',
    lyrics: `[Verse 1]
Great is Thy faithfulness, O God my Father;
There is no shadow of turning with Thee.
Thou changest not, Thy compassions, they fail not;
As Thou hast been, Thou forever wilt be.

[Chorus]
Great is Thy faithfulness!
Great is Thy faithfulness!
Morning by morning new mercies I see.
All I have needed Thy hand hath provided;
Great is Thy faithfulness, Lord, unto me!

[Verse 2]
Summer and winter and springtime and harvest,
Sun, moon, and stars in their courses above
Join with all nature in manifold witness
To Thy great faithfulness, mercy, and love.

[Verse 3]
Pardon for sin and a peace that endureth
Thine own dear presence to cheer and to guide;
Strength for today and bright hope for tomorrow,
Blessings all mine, with ten thousand beside!`,
  },
  {
    id: 'pd-it-is-well',
    title: 'It Is Well with My Soul',
    artist: 'Horatio G. Spafford (1873)',
    lyrics: `[Verse 1]
When peace like a river attendeth my way,
When sorrows like sea billows roll,
Whatever my lot, Thou hast taught me to say,
It is well, it is well with my soul.

[Chorus]
It is well with my soul,
It is well, it is well with my soul.

[Verse 2]
Though Satan should buffet, though trials should come,
Let this blest assurance control:
That Christ has regarded my helpless estate,
And hath shed His own blood for my soul.

[Verse 3]
My sin—oh, the bliss of this glorious thought!—
My sin, not in part but the whole,
Is nailed to the cross, and I bear it no more;
Praise the Lord, praise the Lord, O my soul!

[Verse 4]
And Lord, haste the day when my faith shall be sight,
The clouds be rolled back as a scroll;
The trump shall resound, and the Lord shall descend;
Even so, it is well with my soul.`,
  },
  {
    id: 'pd-holy-holy-holy',
    title: 'Holy, Holy, Holy',
    artist: 'Reginald Heber (1826)',
    lyrics: `[Verse 1]
Holy, holy, holy! Lord God Almighty!
Early in the morning our song shall rise to Thee;
Holy, holy, holy, merciful and mighty!
God in three Persons, blessed Trinity!

[Verse 2]
Holy, holy, holy! All the saints adore Thee,
Casting down their golden crowns around the glassy sea;
Cherubim and seraphim falling down before Thee,
Which wert and art and evermore shalt be.

[Verse 3]
Holy, holy, holy! Though the darkness hide Thee,
Though the eye of sinful man Thy glory may not see;
Only Thou art holy; there is none beside Thee,
Perfect in power, in love, and purity.

[Verse 4]
Holy, holy, holy! Lord God Almighty!
All Thy works shall praise Thy name in earth and sky and sea;
Holy, holy, holy, merciful and mighty!
God in three Persons, blessed Trinity!`,
  },
  {
    id: 'pd-come-thou-fount',
    title: 'Come, Thou Fount of Every Blessing',
    artist: 'Robert Robinson (1758)',
    lyrics: `[Verse 1]
Come, Thou Fount of every blessing,
Tune my heart to sing Thy grace;
Streams of mercy, never ceasing,
Call for songs of loudest praise.

[Verse 2]
Here I raise my Ebenezer;
Hither by Thy help I'm come;
And I hope, by Thy good pleasure,
Safely to arrive at home.

[Verse 3]
O to grace how great a debtor
Daily I'm constrained to be!
Let Thy goodness, like a fetter,
Bind my wandering heart to Thee.

[Verse 4]
Prone to wander, Lord, I feel it,
Prone to leave the God I love;
Here's my heart, O take and seal it,
Seal it for Thy courts above.`,
  },
  {
    id: 'pd-be-thou-my-vision',
    title: 'Be Thou My Vision',
    artist: 'Ancient Irish Hymn (Public Domain)',
    lyrics: `[Verse 1]
Be Thou my Vision, O Lord of my heart;
Naught be all else to me, save that Thou art.
Thou my best thought, by day or by night,
Waking or sleeping, Thy presence my light.

[Verse 2]
Be Thou my Wisdom, and Thou my true Word;
I ever with Thee and Thou with me, Lord;
Thou my great Father, I Thy true son;
Thou in me dwelling, and I with Thee one.

[Verse 3]
Riches I heed not, nor man's empty praise,
Thou mine Inheritance, now and always;
Thou and Thou only, first in my heart,
High King of Heaven, my Treasure Thou art.

[Verse 4]
High King of Heaven, my victory won,
May I reach Heaven's joys, O bright Heaven's Sun!
Heart of my own heart, whatever befall,
Still be my Vision, O Ruler of all.`,
  },
  {
    id: 'pd-doxology',
    title: 'Praise God, from Whom All Blessings Flow (Doxology)',
    artist: 'Thomas Ken (1674)',
    lyrics: `[Verse 1]
Praise God, from whom all blessings flow;
Praise Him, all creatures here below;
Praise Him above, ye heavenly host;
Praise Father, Son, and Holy Ghost.
Amen.`,
  },
  {
    id: 'pd-joyful-joyful',
    title: 'Joyful, Joyful, We Adore Thee',
    artist: 'Henry van Dyke (1907)',
    lyrics: `[Verse 1]
Joyful, joyful, we adore Thee,
God of glory, Lord of love;
Hearts unfold like flowers before Thee,
Opening to the sun above.

[Verse 2]
All Thy works with joy surround Thee,
Earth and heaven reflect Thy rays,
Stars and angels sing around Thee,
Center of unbroken praise.

[Verse 3]
Thou art giving and forgiving,
Ever blessing, ever blest,
Wellspring of the joy of living,
Ocean depth of happy rest!

[Verse 4]
Mortals, join the happy chorus,
Which the morning stars began;
Father love is reigning o'er us,
Brother love binds man to man.`,
  },
  {
    id: 'pd-what-a-friend',
    title: 'What a Friend We Have in Jesus',
    artist: 'Joseph M. Scriven (1855)',
    lyrics: `[Verse 1]
What a friend we have in Jesus,
All our sins and griefs to bear!
What a privilege to carry
Everything to God in prayer!

[Verse 2]
Have we trials and temptations?
Is there trouble anywhere?
We should never be discouraged;
Take it to the Lord in prayer.

[Verse 3]
Are we weak and heavy laden,
Cumbered with a load of care?
Precious Savior, still our refuge—
Take it to the Lord in prayer.`,
  },
  {
    id: 'pd-all-creatures',
    title: 'All Creatures of Our God and King',
    artist: 'Francis of Assisi / William H. Draper',
    lyrics: `[Verse 1]
All creatures of our God and King,
Lift up your voice and with us sing:
Alleluia! Alleluia!
Thou burning sun with golden beam,
Thou silver moon with softer gleam,

[Chorus]
O praise Him! O praise Him!
Alleluia! Alleluia! Alleluia!

[Verse 2]
Let all things their Creator bless,
And worship Him in humbleness,
O praise Him! Alleluia!
Praise, praise the Father, praise the Son,
And praise the Spirit, Three in One!`,
  },
  {
    id: 'pd-blessed-assurance',
    title: 'Blessed Assurance',
    artist: 'Fanny J. Crosby (1873)',
    lyrics: `[Verse 1]
Blessed assurance, Jesus is mine!
O what a foretaste of glory divine!
Heir of salvation, purchase of God,
Born of His Spirit, washed in His blood.

[Chorus]
This is my story, this is my song,
Praising my Savior all the day long;
This is my story, this is my song,
Praising my Savior all the day long.

[Verse 2]
Perfect submission, all is at rest;
I in my Savior am happy and blest,
Watching and waiting, looking above,
Filled with His goodness, lost in His love.`,
  },
  {
    id: 'pd-rock-of-ages',
    title: 'Rock of Ages',
    artist: 'Augustus M. Toplady (1776)',
    lyrics: `[Verse 1]
Rock of Ages, cleft for me,
Let me hide myself in Thee;
Let the water and the blood,
From Thy wounded side which flowed,
Be of sin the double cure;
Save from wrath and make me pure.

[Verse 2]
Nothing in my hand I bring,
Simply to the cross I cling;
Naked, come to Thee for dress;
Helpless, look to Thee for grace;
Foul, I to the fountain fly;
Wash me, Savior, or I die.`,
  },
];

export const PUBLIC_DOMAIN_HYMNS: OfflineSongRecord[] = PUBLIC_DOMAIN_HYMN_SEEDS.map((seed) => ({
  id: seed.id,
  title: seed.title,
  artist: seed.artist,
  origin: 'public_domain',
  lyrics: seed.lyrics,
  slides: formatLyricsIntoSlides(seed.lyrics, seed.title, seed.artist),
  updatedAt: 0,
}));
