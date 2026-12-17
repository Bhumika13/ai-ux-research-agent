import type { Segment, SpeakerRole } from "./types";

export const NOTES_SPEAKER = "Notes";

// "Name:" at the start of a line, where the name is 1-3 words starting with a
// letter. Digits-first ("12:45") and URLs ("https://") never match.
const SPEAKER_PREFIX = /^([A-Za-z][\w.'-]*(?: [\w.'-]+){0,2})\s*:(?!\/\/)\s*(.*)$/;

const MODERATOR_NAMES = /^(interviewer|moderator|facilitator|researcher)\b/i;
const PARTICIPANT_NAMES = /^(participant|respondent|user|p\d+)\b/i;

// Splits transcript or notes text into speaker segments. Lines without a
// prefix continue the current segment; text before any prefix (or in a file
// with none) becomes "Notes" paragraphs separated by blank lines.
export function parseSpeakerLines(text: string, options: { page?: number } = {}): Segment[] {
  const segments: Segment[] = [];
  let current: Segment | null = null;
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const position = options.page !== undefined ? { page: options.page } : { line: i + 1 };
    if (!line) {
      if (current?.speaker === NOTES_SPEAKER) current = null;
      continue;
    }
    const match = line.match(SPEAKER_PREFIX);
    if (match) {
      current = { id: "", speaker: match[1], text: match[2], ...position };
      segments.push(current);
    } else if (current) {
      current.text = current.text ? `${current.text} ${line}` : line;
    } else {
      current = { id: "", speaker: NOTES_SPEAKER, text: line, ...position };
      segments.push(current);
    }
  }

  return segments
    .filter((s) => s.text.trim())
    .map((s, i) => ({ ...s, id: `s${i + 1}`, text: s.text.trim() }));
}

// Suggested roles for well-known speaker names; the researcher confirms or
// changes them during transcript review.
export function defaultSpeakerRoles(segments: Segment[]): Record<string, SpeakerRole> {
  const roles: Record<string, SpeakerRole> = {};
  for (const { speaker } of segments) {
    if (speaker in roles) continue;
    if (speaker === NOTES_SPEAKER) roles[speaker] = "other";
    else if (MODERATOR_NAMES.test(speaker)) roles[speaker] = "moderator";
    else if (PARTICIPANT_NAMES.test(speaker)) roles[speaker] = "participant";
  }
  return roles;
}
