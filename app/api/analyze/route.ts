import { NextResponse } from "next/server";
import { runAnalysis } from "@/lib/analysis";
import { analysisErrorMessage } from "@/lib/analysisError";
import { toAnalysisDocuments } from "@/lib/analysisDocuments";
import { getBlockers } from "@/lib/readiness";
import { loadParticipantsAndFiles } from "@/lib/participants";
import { getStudySetup } from "@/lib/store";

export const runtime = "nodejs";

export async function POST() {
  const [study, { participants, files }] = await Promise.all([getStudySetup(), loadParticipantsAndFiles()]);
  const blockers = getBlockers(study, participants, files);
  if (blockers.length > 0) {
    return NextResponse.json({ error: "This study isn't ready for analysis yet", blockers }, { status: 400 });
  }
  try {
    const result = await runAnalysis(toAnalysisDocuments(participants, files));
    return NextResponse.json({ analysis: result });
  } catch (error) {
    console.error("Analysis failed", error);
    return NextResponse.json({ error: analysisErrorMessage(error) }, { status: 502 });
  }
}
