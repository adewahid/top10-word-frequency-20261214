// Fastest Top-10 Word Frequency Sprint in Node.
//
// Reads the single /input/<id>.in file, counts its lowercase words, and
// writes the ten most frequent to /output/<id>.out as "<word> <count>"
// lines: count descending, ties in ascending byte (lexicographic) order,
// so a word that is a prefix of another comes first ("ab" < "aba").
//
// How it stays fast, in one pass over the file:
//   * The whole file is read at once as a Buffer, so no word can ever be
//     cut in half at a chunk boundary, however long it is.
//   * Words are maximal runs of bytes in [a-z]; every other byte (space,
//     tab, LF, CR, in any run or mixture) is a separator. That single
//     range check handles CRLF, lone CRs, empty lines and leading or
//     trailing whitespace without classifying them.
//   * Counting is split by word length to avoid allocating a string for
//     every occurrence:
//       - 1-3 letters: a flat Int32Array indexed by the word read as a
//         base-26 number (with per-length offsets). No hashing at all.
//       - 4-6 letters: the same base-26 code (plus an offset per length,
//         so different lengths never collide) used as an integer key in
//         a Map. Integer keys hash without touching any characters.
//       - 7+ letters: the word sliced out of a latin1 view of the file
//         and counted in a Map keyed by the string itself. A Map compares
//         whole words, so hash-collision pairs stay distinct, and the
//         word "constructor" is just an ordinary key.
//     The latin1 view is only built if a 7+ letter word actually occurs.
//   * The top ten are then selected by merging the three tiers into a
//     small array kept in answer order. Once it holds ten entries, most
//     candidates are rejected by a single count comparison against the
//     current tenth place; ties at the boundary compare the words, so
//     the lexicographically first of the tied words win the last places.
//     Short and integer-coded words are only turned back into strings
//     when their count makes them genuine candidates.
//
// Counts are ordinary numbers (well past 65,535 is fine), and the result
// is deterministic: the ordering is total, so iteration order of the
// Maps cannot leak into the output.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

// The grader mounts /input and /output; local grading hands the same
// directories over through these variables instead.
const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const names = readdirSync(inDir);
let inName = names[0];
for (let k = 0; k < names.length; k++) {
  if (names[k].endsWith('.in')) { inName = names[k]; break; }
}
const outName = inName.endsWith('.in') ? inName.slice(0, -3) + '.out' : inName + '.out';

const buf = readFileSync(inDir + '/' + inName);
const n = buf.length;

// Tier 1: words of 1-3 letters. Index layout: 26 one-letter words, then
// 26^2 two-letter, then 26^3 three-letter, each in base-26 order.
const short = new Int32Array(26 + 676 + 17576);
// Tier 2: words of 4-6 letters, integer-coded in a Map. The offsets keep
// the length ranges disjoint: 4-letter codes are 0..26^4-1, 5-letter
// codes start after them, 6-letter after those. The largest code stays
// under 2^31, so keys remain small integers.
const mid = new Map();
// Tier 3: words of 7+ letters, counted by the word string itself.
// The split at seven is where the integer trick stops paying: a
// 7-letter base-26 code needs the same Map lookup as a short string
// key, but decoding it back costs more, and long words repeat rarely
// enough that slicing one string per occurrence is not the bottleneck.
// Short words are the opposite -- they dominate most texts, so they
// get the allocation-free paths above and never become strings at all
// unless they survive into the final ten.
const long = new Map();
let text = null; // latin1 view of buf, built lazily on the first long word

let i = 0;
while (i < n) {
  // Skip separators (anything that is not a lowercase letter).
  let c = buf[i];
  while (c < 97 || c > 122) {
    i++;
    if (i >= n) break;
    c = buf[i];
  }
  if (i >= n) break;
  // Scan one word: buf[start..i) once this loop stops, whether it stops
  // at a separator or at the very end of the file.
  const start = i;
  do { i++; } while (i < n && (c = buf[i]) >= 97 && c <= 122);
  const len = i - start;

  if (len === 1) {
    short[buf[start] - 97]++;
  } else if (len === 2) {
    short[26 + (buf[start] - 97) * 26 + (buf[start + 1] - 97)]++;
  } else if (len === 3) {
    short[702 + ((buf[start] - 97) * 26 + (buf[start + 1] - 97)) * 26 + (buf[start + 2] - 97)]++;
  } else if (len <= 6) {
    let code = buf[start] - 97;
    for (let k = start + 1; k < i; k++) code = code * 26 + (buf[k] - 97);
    if (len === 5) code += 456976;        // 26^4
    else if (len === 6) code += 12338352; // 26^4 + 26^5
    mid.set(code, (mid.get(code) || 0) + 1);
  } else {
    if (text === null) text = buf.toString('latin1');
    const w = text.slice(start, i);
    long.set(w, (long.get(w) || 0) + 1);
  }
}

// How many words the answer holds. Named once here so the merge code
// below reads as "the last kept place" instead of a bare 10 / 9 pair
// whose relationship the reader has to reconstruct. This is only used
// in the cold merge phase, never in the byte-scanning loop above, so
// naming it costs nothing where the CPU time actually goes.
const TOP_N = 10;

// The best ten so far, as [word, count] pairs in answer order: count
// descending, then word ascending. Plain string comparison on lowercase
// ASCII is byte order, prefix words first, exactly as required.
const best = [];

function consider(word, count) {
  // Fast reject once the table is full: a candidate that cannot beat
  // the current last place -- fewer occurrences, or the same count but
  // lexicographically later -- can never enter, so skip the insertion
  // walk entirely. The tier merges already pre-filter on count alone;
  // this also catches the tied-but-later case for tiers 1 and 2, whose
  // words were only just decoded, without changing who wins a tie.
  if (best.length === TOP_N) {
    const last = best[TOP_N - 1];
    if (count < last[1] || (count === last[1] && word > last[0])) return;
  }
  // Find where this candidate belongs, walking up from the bottom.
  // Walking from the bottom is deliberate: most survivors land near
  // the end of a ten-entry table, so the walk is usually one or two
  // steps rather than a scan from the top.
  let pos = best.length;
  while (pos > 0) {
    const above = best[pos - 1];
    if (above[1] > count || (above[1] === count && above[0] < word)) break;
    pos--;
  }
  if (pos >= TOP_N) return; // below tenth place: not in the answer
  best.splice(pos, 0, [word, count]);
  if (best.length > TOP_N) best.length = TOP_N;
}

// Merge tier 1. Short words tend to carry the highest counts, so doing
// them first raises the tenth-place bar early for the other tiers. Only
// slots that were actually seen, and whose count can still matter, get
// decoded back into a word.
for (let idx = 0; idx < short.length; idx++) {
  const count = short[idx];
  if (count === 0) continue;
  // Decoding a slot back into letters is the only real work in this
  // loop, so bail out before it whenever the count alone already
  // proves the word cannot displace the current last place. A tied
  // count still goes through, because the word itself may win.
  if (best.length === TOP_N && count < best[TOP_N - 1][1]) continue;
  let word;
  if (idx < 26) {
    word = String.fromCharCode(97 + idx);
  } else if (idx < 702) {
    const v = idx - 26;
    word = String.fromCharCode(97 + ((v / 26) | 0), 97 + (v % 26));
  } else {
    const v = idx - 702;
    word = String.fromCharCode(97 + ((v / 676) | 0), 97 + (((v / 26) | 0) % 26), 97 + (v % 26));
  }
  consider(word, count);
}

// Merge tier 2: decode an integer code back to its word only when the
// count is at least the current tenth-place count.
mid.forEach((count, code) => {
  if (best.length === TOP_N && count < best[TOP_N - 1][1]) return;
  let len, v;
  if (code < 456976) { len = 4; v = code; }
  else if (code < 12338352) { len = 5; v = code - 456976; }
  else { len = 6; v = code - 12338352; }
  const chars = new Array(len);
  for (let k = len - 1; k >= 0; k--) {
    chars[k] = 97 + (v % 26);
    v = (v / 26) | 0;
  }
  consider(String.fromCharCode(...chars), count);
});

// Merge tier 3: the words are already strings.
long.forEach((count, word) => {
  if (best.length === TOP_N) {
    const tenth = best[TOP_N - 1];
    if (count < tenth[1] || (count === tenth[1] && word > tenth[0])) return;
  }
  consider(word, count);
});

let out = '';
for (let k = 0; k < best.length; k++) {
  out += best[k][0] + ' ' + best[k][1] + '\n';
}
writeFileSync(outDir + '/' + outName, out);
