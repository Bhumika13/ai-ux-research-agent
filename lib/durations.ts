import type { Participant, ResearchFile } from "./types";

const MIN_SESSIONS = 3;

// participantId -> warning, for sessions far shorter or longer than the
// average of the other sessions.
export function durationFlags(participants: Participant[]): Map<string, string> {
  const flags = new Map<string, string>();
  const timed = participants.filter((p) => p.durationMinutes !== null && p.durationMinutes > 0);
  if (timed.length < MIN_SESSIONS) return flags;
  for (const p of timed) {
    const others = timed.filter((o) => o.id !== p.id);
    const avg = others.reduce((sum, o) => sum + (o.durationMinutes as number), 0) / others.length;
    const minutes = p.durationMinutes as number;
    if (minutes < avg * 0.5) flags.set(p.id, `Much shorter than average (avg ${Math.round(avg)} min)`);
    else if (minutes > avg * 1.5) flags.set(p.id, `Much longer than average (avg ${Math.round(avg)} min)`);
  }
  return flags;
}

export function audioDurationMinutes(participantId: string, files: ResearchFile[]): number | null {
  const seconds = files
    .filter((f) => f.participantId === participantId && f.kind === "audio" && f.durationSec !== null)
    .reduce((sum, f) => sum + (f.durationSec as number), 0);
  return seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : null;
}

// Re-derives durations from audio for every participant whose duration was
// not typed in by the researcher.
export function syncAudioDurations(participants: Participant[], files: ResearchFile[]): Participant[] {
  return participants.map((p) => {
    if (p.durationSource === "manual") return p;
    const minutes = audioDurationMinutes(p.id, files);
    if (minutes !== null) return { ...p, durationMinutes: minutes, durationSource: "audio" };
    return p.durationSource === "audio" ? { ...p, durationMinutes: null, durationSource: null } : p;
  });
}
