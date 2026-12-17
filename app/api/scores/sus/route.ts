import { NextResponse } from "next/server";
import { calculateSus } from "@/lib/sus";
import { getManualSusEntries, replaceManualSusEntries } from "@/lib/store";
import type { ManualSusEntry } from "@/lib/types";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ entries: await getManualSusEntries() });
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Provide participant rows with all 10 SUS answers." }, { status: 400 });
  }

  const { entries } = body as Record<string, unknown>;
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 100) {
    return NextResponse.json({ error: "Enter scores for 1 to 100 participants." }, { status: 400 });
  }

  const entriesToSave: ManualSusEntry[] = [];
  const seenParticipants = new Set<string>();
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") {
      return NextResponse.json({ error: "Each row needs a participant name and 10 answers." }, { status: 400 });
    }
    const { participant, answers } = entry as Record<string, unknown>;
    if (typeof participant !== "string" || !participant.trim() || participant.trim().length > 80) {
      return NextResponse.json({ error: "Each participant name or ID must be 1 to 80 characters." }, { status: 400 });
    }
    const normalizedParticipant = participant.trim().toLowerCase();
    if (seenParticipants.has(normalizedParticipant)) {
      return NextResponse.json({ error: "Participant names or IDs must be unique." }, { status: 400 });
    }
    seenParticipants.add(normalizedParticipant);

    const validatedAnswers = Array.isArray(answers)
      ? answers.filter(
          (answer): answer is number =>
            Number.isInteger(answer) && answer >= 1 && answer <= 5,
        )
      : [];
    const score = calculateSus(answers);
    if (score === null || validatedAnswers.length !== 10) {
      return NextResponse.json(
        { error: "Answer all 10 questions for every participant using a rating from 1 to 5." },
        { status: 400 },
      );
    }
    entriesToSave.push({
      participant: participant.trim(),
      answers: validatedAnswers,
      score,
    });
  }

  await replaceManualSusEntries(entriesToSave);
  return NextResponse.json({ scores: entriesToSave.map(({ participant, score }) => ({ participant, score })) });
}
