# Fastest Top-10 Word Frequency Sprint in Node

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/c/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/adewahid/top10-word-frequency-20261214/rank.svg)](https://make.fun/c/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/adewahid/top10-word-frequency-20261214/reward.svg)](https://make.fun/c/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

Entry for the make.fun competition
[Fastest Top-10 Word Frequency Sprint in Node](https://make.fun/c/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636).

Referral code: zsgcm8j7

## What it does

`main.ts` (plain JavaScript, run as `node main.ts` on Node.js 22, standard
library only) reads the single file in `/input` (`<id>.in`) and writes the
ten most frequent lowercase words to `/output/<id>.out`, one per line as
`<word> <count>`: highest count first, ties in ascending lexicographic
byte order (a prefix word comes first, so `ab` before `aba`), with the
lexicographically first words winning a tie at tenth place. Fewer than ten
distinct words means all of them are written; an empty text gives an empty
answer. Local grading can point it at other directories with
`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR`.

## Approach

The whole input is read at once as a `Buffer` and scanned byte by byte:
words are maximal runs of `a`–`z`, and every other byte is a separator, so
spaces, tabs, CRLF, lone CRs, empty lines and leading/trailing whitespace
all behave the same, and no word is ever split at a chunk boundary.

Counting avoids building a string for every occurrence. Words of one to
three letters increment a flat `Int32Array` slot indexed by the word read
as a base-26 number. Words of four to six letters use the same base-26
code (with a per-length offset) as an integer key in a `Map`. Only words
of seven or more letters are sliced out of a lazily built latin1 view of
the file and counted in a `Map` keyed by the word itself — whole-word
comparison keeps hash-collision pairs apart and makes `constructor` an
ordinary word. Counts are plain numbers, so they sail past 65,535.

Finally the three tiers are merged into a ten-entry array kept in answer
order. Once it is full, most candidates are rejected by one count
comparison against tenth place, and coded words are only decoded back to
strings when their count makes them real candidates. The ordering is
total, so the output is identical on every run.

The tier boundaries are a deliberate trade-off rather than a law of
nature. Short words make up the bulk of ordinary text, so they earn the
cheapest possible treatment: a direct array slot for one to three
letters, where counting is a single indexed increment with no hashing
and no allocation. Four to six letters still fit comfortably in a
small integer code, so they keep the allocation-free property while
only paying for a `Map` lookup on an integer key. Past six letters the
balance flips — long words are comparatively rare, an integer code
would need the same `Map` machinery anyway, and decoding it back into
letters would cost more than slicing the word out in the first place —
so those are counted as plain strings. In other words, the design
spends complexity exactly where the occurrences are, and accepts the
simple, slightly heavier path where occurrences are scarce; a text made
entirely of long words would not benefit from the tiers, but it also
would not be slowed down by them beyond one length check per word.
