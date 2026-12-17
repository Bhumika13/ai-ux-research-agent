import { toAnalysisDocuments } from "./analysisDocuments";
import { analyzeDocuments, extractSessionScores } from "./openai";
import { loadParticipantsAndFiles } from "./participants";
import { getHypothesisTasks, setAnalysis, setScores } from "./store";
import { parseSeqScoresFromTables } from "./tables";
import type { AnalysisResult, Document, ScoresData } from "./types";

// Pulls SEQ, task success, and SUS scores out of each interview transcript,
// stores them, then runs the findings analysis with those scores as context.
// A failed extraction for one interview drops only that participant's scores.
export async function runAnalysis(
  documents: Document[],
): Promise<AnalysisResult> {
  const tasks = await getHypothesisTasks();
  const taskLabels = [...tasks]
    .sort((a, b) => a.order - b.order)
    .map((t) => t.label);

  const interviews = documents.filter((d) => d.type === "interview");
  const results = await Promise.allSettled(
    interviews.map((doc) => extractSessionScores(doc, taskLabels)),
  );

  const scores: ScoresData = {
    taskScores: parseSeqScoresFromTables(
      documents
        .filter((doc) => doc.type === "survey")
        .map((doc) => ({ filename: doc.filename, text: doc.content })),
    ),
    susScores: [],
  };
  results.forEach((result, i) => {
    if (result.status === "fulfilled") {
      scores.taskScores.push(...result.value.taskScores);
      scores.susScores.push(...result.value.susScores);
    } else {
      console.error(
        `Score extraction failed for ${interviews[i].filename}`,
        result.reason,
      );
    }
  });
  await setScores(scores);

  const analysis = await analyzeDocuments(documents, scores);
  await setAnalysis(analysis);
  return analysis;
}

export async function loadAnalysisDocuments(): Promise<Document[]> {
  const { participants, files } = await loadParticipantsAndFiles();
  return toAnalysisDocuments(participants, files);
}
