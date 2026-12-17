import type { Participant, ResearchFile } from "./types";

// Dates are stored as "YYYY-MM-DD" (UTC midnight when parsed), so they are
// formatted in UTC; local formatting shows the previous day west of UTC.
function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}

export function formatResearchPeriod(start: string | null, end: string | null): string | null {
  if (start && end) return `${formatDate(start)} – ${formatDate(end)}`;
  if (start) return `From ${formatDate(start)}`;
  if (end) return `Until ${formatDate(end)}`;
  return null;
}

export function participantSheetCount(tableTexts: (string | null)[]): number {
  const sheetNumbers = new Set<number>();
  const pattern = /^--- Sheet:\s*(?:Partic(?:ipant|pant)|Session)\s+(\d+)\s*---$/gim;

  for (const text of tableTexts) {
    if (!text) continue;
    for (const match of text.matchAll(pattern)) sheetNumbers.add(Number(match[1]));
  }

  return sheetNumbers.size;
}

export function participantCountFromTables(tableTexts: (string | null)[]): number {
  const participants = new Set<string>();
  const headers = new Set([
    "participant",
    "participant id",
    "participant name",
    "participant number",
    "participant no.",
    "participant #",
    "respondent",
    "respondent id",
    "respondent name",
    "session",
    "session id",
    "user id",
  ]);
  const ignoredValues = new Set(["", "n/a", "na", "none", "unknown", "participant", "respondent"]);
  const addParticipant = (value: string) => {
    const normalized = value.trim().toLowerCase();
    const numbered = normalized.match(/^(?:partic(?:ipant|pant)|session)\s*#?\s*(\d+)$|^p(\d+)$/);
    const number = numbered?.[1] ?? numbered?.[2];
    participants.add(number ? `p${Number(number)}` : normalized);
  };

  for (const text of tableTexts) {
    if (!text) continue;
    for (const number of participantSheetNumbers(text)) {
      addParticipant(`p${number}`);
    }
    if (/^--- Sheet:/im.test(text)) continue;
    const rows = text.split(/\r?\n/).map((line) => line.split("|").map((cell) => cell.trim()));
    for (let i = 0; i < rows.length; i++) {
      const participantColumns = rows[i]
        .map((cell, index) => headers.has(cell.toLowerCase()) ? index : -1)
        .filter((index) => index >= 0);
      if (participantColumns.length === 0) continue;

      for (const row of rows.slice(i + 1)) {
        for (const column of participantColumns) {
          const value = row[column]?.trim();
          if (value && !ignoredValues.has(value.toLowerCase())) addParticipant(value);
        }
      }
    }
  }

  return participants.size;
}

function participantSheetNumbers(text: string): Set<number> {
  const numbers = new Set<number>();
  const pattern = /^--- Sheet:\s*(?:Partic(?:ipant|pant)|Session)\s+(\d+)\s*---$/gim;
  for (const match of text.matchAll(pattern)) numbers.add(Number(match[1]));
  return numbers;
}

export function participantCountFromSessions(files: ResearchFile[]): number {
  const assignedParticipants = new Set<string>();
  let unassignedSessions = 0;
  for (const file of files) {
    if (file.status !== "ready" || file.kind === "table" || file.participantId === "study") continue;
    if (file.participantId) assignedParticipants.add(file.participantId);
    else unassignedSessions += 1;
  }
  return assignedParticipants.size + unassignedSessions;
}

export function sessionSummary(participants: Participant[], uploadedSessionCount = 0): string {
  const online = participants.filter((p) => p.mode === "online").length;
  const inPerson = participants.filter((p) => p.mode === "in-person").length;
  const modes = [online && `${online} online`, inPerson && `${inPerson} in person`].filter(Boolean).join(", ");
  const total = Math.max(participants.length, uploadedSessionCount);
  const count = `${total} session${total === 1 ? "" : "s"}`;
  if (uploadedSessionCount > participants.length) return `${count} in uploaded files`;
  return modes ? `${count} · ${modes}` : count;
}

export function averageDuration(participants: Participant[]): number | null {
  const known = participants.map((p) => p.durationMinutes).filter((d): d is number => d !== null);
  return known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : null;
}
