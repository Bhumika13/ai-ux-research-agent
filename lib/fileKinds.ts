import type { FileKind } from "./types";

const KIND_BY_EXTENSION: Record<string, FileKind> = {
  ".mp3": "audio",
  ".wav": "audio",
  ".m4a": "audio",
  ".txt": "transcript",
  ".md": "transcript",
  ".docx": "transcript",
  ".pdf": "pdf",
  ".csv": "table",
  ".xlsx": "table",
};

export const ACCEPTED_EXTENSIONS = Object.keys(KIND_BY_EXTENSION);

export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

// Browsers report these types inconsistently (e.g. .md may be "" or
// text/markdown), so the token allows broad families and the extension check
// in fileKindFor is the real gate.
export const ALLOWED_CONTENT_TYPES = [
  "audio/*",
  "text/*",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "application/octet-stream",
];

export function fileKindFor(filename: string): FileKind | null {
  const match = filename.toLowerCase().match(/\.[a-z0-9]+$/);
  return match ? (KIND_BY_EXTENSION[match[0]] ?? null) : null;
}

const AUDIO_CONTENT_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
};

// The audio proxy serves this type, never the one stored with the blob, so an
// upload can't make the app's own origin serve HTML or script.
export function audioContentTypeFor(filename: string): string | null {
  const match = filename.toLowerCase().match(/\.[a-z0-9]+$/);
  return match ? (AUDIO_CONTENT_TYPES[match[0]] ?? null) : null;
}
