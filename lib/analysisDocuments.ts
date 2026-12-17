import { NOTES_SPEAKER } from "./speakers";
import type { Document, Participant, ResearchFile, Segment } from "./types";

const two = (n: number) => String(n).padStart(2, "0");

export function formatPosition(segment: Segment): string {
  if (segment.startSec !== undefined) {
    const total = Math.floor(segment.startSec);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0 ? `[${h}:${two(m)}:${two(s)}]` : `[${two(m)}:${two(s)}]`;
  }
  if (segment.page !== undefined) return `[p.${segment.page}]`;
  if (segment.line !== undefined) return `[line ${segment.line}]`;
  return "";
}

function speakerName(file: ResearchFile, segment: Segment): string {
  const role = file.speakerRoles[segment.speaker];
  if (role === "participant") return "Participant";
  if (role === "moderator") return "Moderator";
  return segment.speaker === NOTES_SPEAKER ? "Notes" : "Other";
}

const labelNumber = (label: string) => Number(label.replace(/\D/g, "")) || 0;

// Turns ready files into the Document[] that analysis, scores, the deck,
// and Ask the Agent consume: one interview per participant (filename = their
// label) and one survey per table file.
export function toAnalysisDocuments(participants: Participant[], files: ResearchFile[]): Document[] {
  const usable = files.filter((f) => f.status === "ready");
  const docs: Document[] = [];

  const ordered = [...participants].sort((a, b) => labelNumber(a.label) - labelNumber(b.label));
  for (const p of ordered) {
    const own = usable
      .filter((f) => f.participantId === p.id && f.kind !== "table")
      .sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
    if (own.length === 0) continue;
    const content = own
      .map((f) => {
        const lines = f.segments.map((s) => `${formatPosition(s)} ${speakerName(f, s)}: ${s.text}`.trim());
        return [`--- ${f.filename} ---`, ...lines].join("\n");
      })
      .join("\n\n");
    docs.push({ id: `participant-${p.id}`, filename: p.label, type: "interview", content, uploadedAt: own[0].uploadedAt });
  }

  for (const f of usable) {
    if (f.kind === "table" && f.tableText) {
      docs.push({ id: f.id, filename: f.filename, type: "survey", content: f.tableText, uploadedAt: f.uploadedAt });
    }
  }
  return docs;
}
