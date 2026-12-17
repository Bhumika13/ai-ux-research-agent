import type { Participant, ResearchFile, StudySetup } from "./types";

export interface Blocker {
  message: string;
  href: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function participantLabelFor(participantId: string | null, participants: Participant[]): string {
  if (participantId === "study") return "Study-wide";
  return participants.find((p) => p.id === participantId)?.label ?? "Untagged";
}

// Everything that must be fixed before analysis can run, in the order the
// researcher would fix it. Shared by the Upload checklist and /api/analyze.
export function getBlockers(
  study: StudySetup | null,
  participants: Participant[],
  files: ResearchFile[],
): Blocker[] {
  const blockers: Blocker[] = [];
  const setup = (message: string) => blockers.push({ message, href: "/upload#study" });

  if (!study?.startDate) setup("Add the research start date");
  if (!study?.endDate) setup("Add the research end date");
  if (study?.startDate && study.endDate && study.endDate < study.startDate) {
    setup("The research end date is before the start date");
  }
  if (!study?.methodology) setup("Choose a methodology");
  else if (study.methodology === "other" && !study.methodologyOther.trim()) {
    setup("Describe the methodology (you chose Other)");
  }

  if (files.length === 0) {
    blockers.push({ message: "Upload at least one research file", href: "/upload#files" });
    return blockers;
  }

  // A tag pointing at a participant that no longer exists counts as untagged.
  const ids = new Set(participants.map((p) => p.id));
  const isTagged = (f: ResearchFile) => f.participantId === "study" || (f.participantId !== null && ids.has(f.participantId));
  const untagged = files.filter((f) => !isTagged(f)).length;
  if (untagged) blockers.push({ message: `${plural(untagged, "file needs", "files need")} a participant`, href: "/upload#files" });

  const unfinished = files.filter((f) => f.status === "uploaded" || f.status === "processing").length;
  if (unfinished) blockers.push({ message: `${plural(unfinished, "file is", "files are")} still processing`, href: "/upload#files" });

  for (const f of files) {
    if (f.status === "failed") blockers.push({ message: `${f.filename} failed — retry or remove it`, href: "/upload#files" });
  }
  for (const p of participants) {
    const hasFiles = files.some((f) => f.participantId === p.id);
    if (!hasFiles) {
      blockers.push({ message: `${p.label} has no files — add files or remove ${p.label}`, href: "/upload#participants" });
      continue;
    }
    if (!p.mode) blockers.push({ message: `${p.label}: choose online or in person`, href: "/upload#participants" });
  }

  return blockers;
}
