// Lightweight spoken-transcript normalizer so offline Whisper Tiny output
// resolves cleanly to Bible references (e.g. "first corinthians chapter thirteen verse four" -> "1 Corinthians 13:4").

const ORDINAL_BOOKS: Record<string, string> = {
  first: '1',
  '1st': '1',
  one: '1',
  second: '2',
  '2nd': '2',
  two: '2',
  third: '3',
  '3rd': '3',
  three: '3',
};

const SPOKEN_ONES: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const SPOKEN_TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const PHONETIC_BOOK_FIXES: Array<[RegExp, string]> = [
  [/\b(?:salm|salms|som|soms|psalm)\b/gi, 'Psalms'],
  [/\b(?:philipian|philipians)\b/gi, 'Philippians'],
  [/\b(?:corinthian|corinthians)\b/gi, 'Corinthians'],
  [/\b(?:thessalonian|thessalonians)\b/gi, 'Thessalonians'],
  [/\b(?:colosian|colosians)\b/gi, 'Colossians'],
  [/\b(?:ephesian|ephesians)\b/gi, 'Ephesians'],
  [/\b(?:galatian|galatians)\b/gi, 'Galatians'],
  [/\b(?:ecclesiastes|ecclesiaste)\b/gi, 'Ecclesiastes'],
  [/\b(?:deuteronomy|deuteronomie)\b/gi, 'Deuteronomy'],
  [/\b(?:habakuk|habakkuck)\b/gi, 'Habakkuk'],
  [/\b(?:revelations)\b/gi, 'Revelation'],
  [/\b(?:genisis|geneses)\b/gi, 'Genesis'],
  [/\b(?:mathew|matthews)\b/gi, 'Matthew'],
  [/\b(?:isaia|isiah)\b/gi, 'Isaiah'],
  [/\b(?:jeremia|jeremya)\b/gi, 'Jeremiah'],
];

function convertSpokenNumbers(text: string): string {
  // Handle "one hundred [and] twenty three"
  let out = text.replace(
    /\bone\s+hundred(?:\s+and)?\s+(twenty|thirty|forty|fifty)(?:[\s-]+(one|two|three|four|five|six|seven|eight|nine))?\b/gi,
    (_, ten: string, one?: string) => {
      const val = 100 + (SPOKEN_TENS[ten.toLowerCase()] ?? 0) + (one ? SPOKEN_ONES[one.toLowerCase()] ?? 0 : 0);
      return String(val);
    },
  );
  out = out.replace(
    /\bone\s+hundred(?:\s+and)?\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\b/gi,
    (_, ones: string) => String(100 + (SPOKEN_ONES[ones.toLowerCase()] ?? 0)),
  );
  out = out.replace(/\bone\s+hundred\b/gi, '100');

  // Handle tens + ones ("twenty three" -> "23")
  out = out.replace(
    /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|two|three|four|five|six|seven|eight|nine)\b/gi,
    (_, ten: string, one: string) => String((SPOKEN_TENS[ten.toLowerCase()] ?? 0) + (SPOKEN_ONES[one.toLowerCase()] ?? 0)),
  );

  // Handle single tens / ones
  out = out.replace(
    /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/gi,
    (m) => String(SPOKEN_TENS[m.toLowerCase()] ?? m),
  );
  out = out.replace(
    /\b(eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|ten|nine|eight|seven|six|five|four|three|two|one|zero)\b/gi,
    (m) => String(SPOKEN_ONES[m.toLowerCase()] ?? m),
  );

  return out;
}

export function normalizeSpokenCue(raw: string): string {
  let text = raw.trim();
  if (!text) return '';

  // Fix common Whisper Tiny phonetic spellings of Bible books
  for (const [pattern, replacement] of PHONETIC_BOOK_FIXES) {
    text = text.replace(pattern, replacement);
  }

  // Convert leading book ordinals ("first john" -> "1 john", "second corinthians" -> "2 corinthians")
  text = text.replace(
    /\b(first|1st|second|2nd|third|3rd)\s+(samuel|kings|chronicles|corinthians|thessalonians|timothy|peter|john)\b/gi,
    (_, ord: string, book: string) => `${ORDINAL_BOOKS[ord.toLowerCase()] ?? ord} ${book}`,
  );

  // Convert spoken numbers for chapter/verse phrases
  text = convertSpokenNumbers(text);

  // Turn "Book chapter 23 verse 1 through 4" / "Book 23 verse 1" into "Book 23:1-4"
  text = text
    .replace(/\bchapter\s+(\d+)\s*(?:,|and)?\s*verses?\s+(\d+)(?:\s*(?:to|through|dash|-)\s*(\d+))?\b/gi, (_, ch, v1, v2) =>
      v2 ? `${ch}:${v1}-${v2}` : `${ch}:${v1}`,
    )
    .replace(/(\d+)\s+verses?\s+(\d+)(?:\s*(?:to|through|dash|-)\s*(\d+))?\b/gi, (_, ch, v1, v2) =>
      v2 ? `${ch}:${v1}-${v2}` : `${ch}:${v1}`,
    )
    .replace(/\bchapter\s+(\d+)\b/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  return text;
}
