import type { ResearchFile, SpeakerRole } from "./types";

export class UpdateError extends Error {}

export type FileUpdate =
  | { participantId: string | null }
  | { speakerRoles: Record<string, SpeakerRole> }
  | { segmentId: string; text: string }
  | { segmentId: string; revert: true }
  | { reviewed: boolean };

const ROLES: SpeakerRole[] = ["participant", "moderator", "other"];

export function applyFileUpdate(file: ResearchFile, update: FileUpdate, participantIds: string[]): ResearchFile {
  if ("participantId" in update) {
    const id = update.participantId;
    if (id === "study" && file.kind !== "table") throw new UpdateError("Only CSV or Excel files can be Study-wide");
    if (id !== null && id !== "study" && !participantIds.includes(id)) throw new UpdateError("Unknown participant");
    return { ...file, participantId: id };
  }

  if ("speakerRoles" in update) {
    const speakers = new Set(file.segments.map((s) => s.speaker));
    const roles: Record<string, SpeakerRole> = {};
    for (const [speaker, role] of Object.entries(update.speakerRoles)) {
      if (speakers.has(speaker) && ROLES.includes(role)) roles[speaker] = role;
    }
    // A transcript with no participant speaker can't stay reviewed.
    const hasParticipant = Object.values(roles).includes("participant");
    return { ...file, speakerRoles: roles, reviewed: file.kind === "table" || hasParticipant ? file.reviewed : false };
  }

  if ("segmentId" in update) {
    const index = file.segments.findIndex((s) => s.id === update.segmentId);
    if (index === -1) throw new UpdateError("Unknown segment");
    const segment = file.segments[index];
    let next = { ...segment };
    if ("revert" in update) {
      if (segment.originalText !== undefined) next.text = segment.originalText;
      delete next.originalText;
    } else {
      const text = update.text.trim();
      if (!text) throw new UpdateError("Text can't be empty");
      const original = segment.originalText ?? segment.text;
      next = { ...next, text };
      if (text === original) delete next.originalText;
      else next.originalText = original;
    }
    const segments = [...file.segments];
    segments[index] = next;
    return { ...file, segments };
  }

  if (update.reviewed && file.kind !== "table" && !Object.values(file.speakerRoles).includes("participant")) {
    throw new UpdateError("Mark at least one speaker as the participant");
  }
  return { ...file, reviewed: update.reviewed };
}

export const STALE_AFTER_MS = 10 * 60 * 1000;

// Files whose upload or processing never finished (closed tab, killed
// function). Returns only the files it changed, already marked failed.
export function markStale(files: ResearchFile[], now: Date): ResearchFile[] {
  return files
    .filter(
      (f) =>
        (f.status === "uploaded" || f.status === "processing") &&
        now.getTime() - new Date(f.statusChangedAt).getTime() > STALE_AFTER_MS,
    )
    .map((f) => ({
      ...f,
      status: "failed" as const,
      error: f.status === "processing" ? "Processing timed out — retry" : "Processing never started — retry",
      statusChangedAt: now.toISOString(),
    }));
}

// Validates a PATCH body against the five FileUpdate shapes before it ever
// reaches applyFileUpdate, which otherwise falls through to the reviewed
// branch for any unrecognized body. Extra unknown keys alongside an
// otherwise-valid shape are rejected too.
export function parseFileUpdate(body: unknown): FileUpdate | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const keys = Object.keys(b);

  if (keys.length === 1 && keys[0] === "participantId") {
    const value = b.participantId;
    if (value === null || typeof value === "string") return { participantId: value };
    return null;
  }

  if (keys.length === 1 && keys[0] === "speakerRoles") {
    const value = b.speakerRoles;
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.values(value).every((v) => typeof v === "string")
    ) {
      return { speakerRoles: value as Record<string, SpeakerRole> };
    }
    return null;
  }

  if (keys.length === 2 && keys.includes("segmentId") && keys.includes("text")) {
    if (typeof b.segmentId === "string" && typeof b.text === "string") {
      return { segmentId: b.segmentId, text: b.text };
    }
    return null;
  }

  if (keys.length === 2 && keys.includes("segmentId") && keys.includes("revert")) {
    if (typeof b.segmentId === "string" && b.revert === true) {
      return { segmentId: b.segmentId, revert: true };
    }
    return null;
  }

  if (keys.length === 1 && keys[0] === "reviewed") {
    if (typeof b.reviewed === "boolean") return { reviewed: b.reviewed };
    return null;
  }

  return null;
}

export function isDuplicateUpload(
  filename: string,
  sizeBytes: number,
  files: Pick<ResearchFile, "filename" | "sizeBytes">[],
): boolean {
  const name = filename.toLowerCase();
  return files.some((f) => f.filename.toLowerCase() === name && f.sizeBytes === sizeBytes);
}
