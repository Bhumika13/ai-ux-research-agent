import { NextResponse } from "next/server";
import { getBlockers } from "@/lib/readiness";
import { loadParticipantsAndFiles } from "@/lib/participants";
import { getStudySetup } from "@/lib/store";

export const runtime = "nodejs";

export async function GET() {
  const [study, { participants, files }] = await Promise.all([getStudySetup(), loadParticipantsAndFiles()]);
  return NextResponse.json({
    blockers: getBlockers(study, participants, files),
    participantCount: participants.filter((p) => files.some((f) => f.participantId === p.id && f.status === "ready")).length,
  });
}
