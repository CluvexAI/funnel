// A made-up talking video for the Short Video Reels tests: words every half second, sentences that end with a full stop, and a topic for each stretch so the scoring has something to find.
import type { Segment, Transcript, Word } from "../shared";
import { qualityOf } from "../transcript";

export const TOPICS: string[][] = [
  ["weather", "garden", "morning", "coffee", "window", "quiet", "walk", "river"],
  ["pricing", "agency", "clients", "revenue", "retainer", "margin", "invoice", "growth"],
  ["football", "match", "season", "league", "goal", "coach", "stadium", "fans"],
  ["recipes", "kitchen", "pasta", "sauce", "garlic", "simmer", "dinner", "flavour"],
];

const L = (n: number): string => String.fromCharCode(97 + (n % 26));

export interface Talk { words: Word[]; segments: Segment[]; duration: number }

/** `seconds` of speech: a sentence of `sentenceWords` words at 2 words a second. `topicAt(t)` says which topic list a stretch uses. `openers` replaces the first words of the sentence that starts at that second. */
export function makeTalk(seconds: number, opts: { sentenceWords?: number; topicAt?: (t: number) => number; openers?: Record<number, string> } = {}): Talk {
  const n = opts.sentenceWords ?? 14;
  const words: Word[] = [], segments: Segment[] = [];
  let t = 0, s = 0;
  while (t + n * 0.5 <= seconds) {
    const topic = TOPICS[(opts.topicAt?.(t) ?? s) % TOPICS.length];
    const opener = opts.openers?.[Math.round(t)]?.split(" ") ?? [];
    const start = t;
    for (let i = 0; i < n; i++) {
      // Half the words are of the topic, half are different in every sentence (as real speech is), so two stretches are never the same topic by accident.
      let w = opener[i] ?? (i % 2 === 0 ? topic[(s * 3 + i * 5) % topic.length] : `thing${L(s % 26)}${L(Math.floor(s / 26))}${L(i)}`);
      if (i === 0 && !opener[i]) w = w[0].toUpperCase() + w.slice(1);
      if (i === n - 1) w += ".";
      words.push({ w, start: Math.round(t * 1000) / 1000, end: Math.round((t + 0.4) * 1000) / 1000, conf: 0.95 });
      t += 0.5;
    }
    segments.push({ start, end: t - 0.1, text: words.slice(-n).map((x) => x.w).join(" ") });
    s++;
  }
  return { words, segments, duration: seconds };
}

export const transcriptOf = (projectId: string, talk: Talk, estimated = false): Transcript => ({
  projectId, language: "en", duration: talk.duration, words: talk.words, segments: talk.segments, provider: estimated ? "import" : "stt", estimated, quality: qualityOf(talk.words, talk.duration, estimated), createdAt: 1,
});

let n = 0;
export const newId = (): string => `id${++n}`;
