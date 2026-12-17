import { syncAudioDurations } from "./durations";
import { getParticipants, listFiles } from "./store";
import type { Participant, ResearchFile } from "./types";

// Stored participants only hold a duration the researcher typed in; the
// audio-derived duration is computed from the files on every read, so no
// request ever has to rewrite participants after processing or tagging.
export async function loadParticipantsAndFiles(): Promise<{ participants: Participant[]; files: ResearchFile[] }> {
  const [stored, files] = await Promise.all([getParticipants(), listFiles()]);
  return { participants: syncAudioDurations(stored, files), files };
}

export async function getParticipantsWithDurations(): Promise<Participant[]> {
  return (await loadParticipantsAndFiles()).participants;
}
