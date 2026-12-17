import type { Segment } from "./types";

export interface DiarizedSegmentInput {
  speaker: string;
  start: number;
  end: number;
  text: string;
}

export interface ChunkTranscript {
  index: number;
  offsetSec: number;
  segments: DiarizedSegmentInput[];
}

export interface ReferenceClip {
  name: string;
  start: number;
  duration: number;
}

export const KNOWN_SPEAKER_PREFIX = "Speaker ";
const MAX_REFERENCE_SPEAKERS = 4;
const MIN_REFERENCE_SEC = 2;
const MAX_REFERENCE_SEC = 8;

// Chunk 1's raw labels ("A", "B") become "Speaker 1", "Speaker 2", ... These
// names are sent as known speakers with later chunks so labels stay stable.
export function firstChunkSpeakerNames(segments: DiarizedSegmentInput[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const { speaker } of segments) {
    if (!names.has(speaker)) names.set(speaker, `${KNOWN_SPEAKER_PREFIX}${names.size + 1}`);
  }
  return names;
}

export function pickReferenceClips(
  segments: DiarizedSegmentInput[],
  names: Map<string, string>,
): ReferenceClip[] {
  const clips: ReferenceClip[] = [];
  for (const [raw, name] of names) {
    if (clips.length === MAX_REFERENCE_SPEAKERS) break;
    const own = segments.filter((s) => s.speaker === raw && s.end - s.start >= MIN_REFERENCE_SEC);
    if (own.length === 0) continue;
    const longest = own.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
    clips.push({ name, start: longest.start, duration: Math.min(MAX_REFERENCE_SEC, longest.end - longest.start) });
  }
  return clips;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// Joins per-chunk transcripts into one, shifting timestamps by each chunk's
// offset. Labels the model matched to a known speaker are kept; any other
// label is suffixed with its part so different people are never merged.
export function mergeChunks(chunks: ChunkTranscript[]): Segment[] {
  const sorted = [...chunks].sort((a, b) => a.index - b.index);
  const firstNames = firstChunkSpeakerNames(sorted.find((c) => c.index === 0)?.segments ?? []);
  const merged: Segment[] = [];
  for (const chunk of sorted) {
    for (const s of chunk.segments) {
      const text = s.text.trim();
      if (!text) continue;
      const speaker =
        chunk.index === 0
          ? (firstNames.get(s.speaker) ?? s.speaker)
          : s.speaker.startsWith(KNOWN_SPEAKER_PREFIX)
            ? s.speaker
            : `${s.speaker} (part ${chunk.index + 1})`;
      merged.push({
        id: `a${merged.length + 1}`,
        speaker,
        text,
        startSec: round2(chunk.offsetSec + s.start),
        endSec: round2(chunk.offsetSec + s.end),
      });
    }
  }
  return merged;
}
