import { defaultSpeakerRoles, parseSpeakerLines } from "./speakers";
import type { Document, ResearchFile } from "./types";

// Documents uploaded before per-file records existed become untagged files,
// so the researcher must assign and review them before the next analysis.
export function legacyDocumentToFile(doc: Document): ResearchFile {
  const isTable = doc.type === "survey";
  const segments = isTable ? [] : parseSpeakerLines(doc.content);
  return {
    id: doc.id,
    filename: doc.filename,
    kind: isTable ? "table" : "transcript",
    sizeBytes: doc.content.length,
    blobPathname: null,
    participantId: null,
    status: "ready",
    error: null,
    statusChangedAt: doc.uploadedAt,
    durationSec: null,
    segments,
    tableText: isTable ? doc.content : null,
    speakerRoles: isTable ? {} : defaultSpeakerRoles(segments),
    reviewed: isTable,
    uploadedAt: doc.uploadedAt,
  };
}
