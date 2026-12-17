import { NextResponse } from "next/server";
import { getAnalysis, addChatMessage, setAnalysis, getChatHistory } from "@/lib/store";
import { loadAnalysisDocuments } from "@/lib/analysis";
import { askAgent, planReportEdit } from "@/lib/openai";
import type { AnalysisResult } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json()) as {
    question?: string;
    apply?: boolean;
    analysis?: AnalysisResult;
  };

  try {
    if (body.apply) {
      if (!body.analysis || typeof body.analysis !== "object") {
        return NextResponse.json(
          { error: "No report changes were provided" },
          { status: 400 },
        );
      }
      await setAnalysis(body.analysis);
      const answer = "Report changes saved successfully.";
      await addChatMessage({
        role: "agent",
        content: answer,
        timestamp: new Date().toISOString(),
      });
      return NextResponse.json({ answer, saved: true });
    }

    const question = body.question?.trim();
    if (!question) {
      return NextResponse.json({ error: "Question is required" }, { status: 400 });
    }

    const documents = await loadAnalysisDocuments();
    if (documents.length === 0) {
      return NextResponse.json(
        { error: "No reviewed research yet — finish the Upload checklist first" },
        { status: 400 },
      );
    }

    await addChatMessage({
      role: "user",
      content: question,
      timestamp: new Date().toISOString(),
    });

    const currentAnalysis = await getAnalysis();
    if (currentAnalysis) {
      const plan = await planReportEdit(
        question,
        documents,
        currentAnalysis,
        await getChatHistory(),
      );
      await addChatMessage({
        role: "agent",
        content: plan.answer,
        timestamp: new Date().toISOString(),
      });
      return NextResponse.json({
        answer: plan.answer,
        changed: plan.changed,
        analysis: plan.analysis,
      });
    }

    const answer = await askAgent(question, documents, await getAnalysis());
    await addChatMessage({
      role: "agent",
      content: answer,
      timestamp: new Date().toISOString(),
    });
    return NextResponse.json({ answer });
  } catch (error) {
    console.error("Ask agent failed", error);
    return NextResponse.json(
      { error: "The agent could not answer right now. Please try again." },
      { status: 502 },
    );
  }
}
