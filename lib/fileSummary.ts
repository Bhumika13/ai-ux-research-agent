import type { ResearchFile } from "./types";

// What the Upload page polls: everything but the (possibly large) transcript.
export type FileSummary = Omit<ResearchFile, "segments" | "tableText"> & { segmentCount: number };

export function toFileSummary(file: ResearchFile): FileSummary {
  const { segments, tableText, ...rest } = file;
  void tableText;
  return { ...rest, segmentCount: segments.length };
}
