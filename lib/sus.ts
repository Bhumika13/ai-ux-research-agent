// Standard SUS scoring: odd items contribute (answer - 1), even items
// contribute (5 - answer), and the sum is scaled by 2.5 to a 0-100 score.
// Returns null unless all 10 answers are integers from 1 to 5.
export function calculateSus(answers: unknown): number | null {
  if (!Array.isArray(answers) || answers.length !== 10) return null;
  if (!answers.every((a) => Number.isInteger(a) && a >= 1 && a <= 5)) {
    return null;
  }
  const sum = (answers as number[]).reduce(
    (total, answer, i) => total + (i % 2 === 0 ? answer - 1 : 5 - answer),
    0,
  );
  return sum * 2.5;
}

// Simplified SUS adjective scale. `max` is the inclusive upper bound, so a
// score belongs to the first band whose max it does not exceed.
export const SUS_BANDS = [
  { label: "Poor", max: 50 },
  { label: "OK", max: 67 },
  { label: "Good", max: 80 },
  { label: "Excellent", max: 100 },
] as const;

export type SusBandLabel = (typeof SUS_BANDS)[number]["label"];

export function susBand(score: number): SusBandLabel {
  return (SUS_BANDS.find((b) => score <= b.max) ?? SUS_BANDS[SUS_BANDS.length - 1]).label;
}

// A distinctive phrase from each standard SUS statement, in order.
const SUS_STATEMENT_PHRASES = [
  "use this system frequently",
  "unnecessarily complex",
  "easy to use",
  "technical person",
  "well integrated",
  "too much inconsistency",
  "learn to use this system very quickly",
  "cumbersome",
  "very confident",
  "learn a lot of things",
];

const SUS_SCALE_WORDS: [RegExp, number][] = [
  [/strongly disagree/, 1],
  [/strongly agree/, 5],
  [/disagree/, 2],
  [/neutral|neither/, 3],
  [/agree/, 4],
];

// Reads a reply like "Two, disagree." or "4." as a 1-5 answer. A scale word
// wins over digits, since a transcript can run the next statement's number
// into the reply ("2. Disagree. 2. I found...").
export function parseSusReply(reply: string): number | null {
  const text = reply.toLowerCase();
  for (const [pattern, value] of SUS_SCALE_WORDS) {
    if (pattern.test(text)) return value;
  }
  const spelled = ["one", "two", "three", "four", "five"];
  const token = text.match(/\b([1-5]|one|two|three|four|five)\b/);
  if (!token) return null;
  return /\d/.test(token[1]) ? Number(token[1]) : spelled.indexOf(token[1]) + 1;
}

// Finds the 10 standard SUS statements in a transcript, in order, and reads
// the participant's reply after each one. Returns undefined when the standard
// statements aren't all there (e.g. paraphrased), so callers may fall back to
// the model; returns null when they are there but a reply is missing or
// unreadable, so that participant gets no score rather than a guessed one.
export function susAnswersFromTranscript(transcript: string): number[] | null | undefined {
  const text = transcript.toLowerCase().replace(/\s+/g, " ");
  const spans: { start: number; end: number }[] = [];
  let from = 0;
  for (const phrase of SUS_STATEMENT_PHRASES) {
    const start = text.indexOf(phrase, from);
    if (start === -1) return undefined;
    // The statement runs to the end of its sentence.
    const stop = text.slice(start).search(/[.?!]/);
    const end = stop === -1 ? text.length : start + stop + 1;
    spans.push({ start, end });
    from = end;
  }
  const answers: number[] = [];
  for (let i = 0; i < spans.length; i++) {
    const replyEnd = i + 1 < spans.length ? spans[i + 1].start : text.length;
    let reply = text.slice(spans[i].end, replyEnd);
    // Only the participant's first sentence counts, so a closing remark like
    // "That's everything" after the last answer is ignored.
    if (i === spans.length - 1) reply = reply.split(/(?<=[.?!])\s/)[0];
    const answer = parseSusReply(reply);
    if (answer === null) return null;
    answers.push(answer);
  }
  return answers;
}
