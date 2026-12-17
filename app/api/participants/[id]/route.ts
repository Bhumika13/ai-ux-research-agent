import { NextResponse } from "next/server";
import { syncAudioDurations } from "@/lib/durations";
import { deleteParticipant, getParticipant, listFiles, putParticipant } from "@/lib/store";
import type { Participant } from "@/lib/types";

export const runtime = "nodejs";

export async function PATCH(request: Request, ctx: RouteContext<"/api/participants/[id]">) {
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const current = await getParticipant(id);
  if (!current) return NextResponse.json({ error: "Participant not found" }, { status: 404 });

  // Only a typed-in duration is stored; an audio duration is derived on read.
  let next: Participant =
    current.durationSource === "manual" ? { ...current } : { ...current, durationMinutes: null, durationSource: null };
  if ("mode" in body) {
    if (body.mode !== null && body.mode !== "online" && body.mode !== "in-person") {
      return NextResponse.json({ error: "Mode must be online or in person" }, { status: 400 });
    }
    next.mode = body.mode as Participant["mode"];
  }
  if ("durationMinutes" in body) {
    const minutes = body.durationMinutes;
    if (minutes === null) {
      next = { ...next, durationMinutes: null, durationSource: null };
    } else if (typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0 && minutes <= 600) {
      next = { ...next, durationMinutes: Math.round(minutes), durationSource: "manual" };
    } else {
      return NextResponse.json({ error: "Duration must be between 1 and 600 minutes" }, { status: 400 });
    }
  }

  await putParticipant(next);
  // Clearing a manual duration falls back to the audio length, if any.
  const [participant] = syncAudioDurations([next], await listFiles());
  return NextResponse.json({ participant });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/participants/[id]">) {
  const { id } = await ctx.params;
  if ((await listFiles()).some((f) => f.participantId === id)) {
    return NextResponse.json({ error: "Move or remove this participant's files first" }, { status: 409 });
  }
  await deleteParticipant(id);
  return NextResponse.json({ deleted: true });
}
