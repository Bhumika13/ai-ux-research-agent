import { NextResponse } from "next/server";
import { getParticipantsWithDurations } from "@/lib/participants";
import { allocateParticipantLabel, putParticipant } from "@/lib/store";
import type { Participant } from "@/lib/types";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ participants: await getParticipantsWithDurations() });
}

export async function POST() {
  const participant: Participant = {
    id: crypto.randomUUID(),
    label: await allocateParticipantLabel(),
    mode: null,
    durationMinutes: null,
    durationSource: null,
  };
  await putParticipant(participant);
  return NextResponse.json({ participant }, { status: 201 });
}
