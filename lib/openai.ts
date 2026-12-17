import type {
  Document,
  AnalysisResult,
  SummaryResult,
  HypothesisTask,
  CategorizedFindings,
  CategoryFindings,
  ScoresData,
  TaskScore,
  SusScore,
  ChatMessage,
} from "./types";
import { calculateSus, parseSusReply, susAnswersFromTranscript } from "./sus";
import { createAIResponseText } from "./aiProvider";
import { normalizeIssueReports } from "./analysisReports";

function formatDocuments(docs: Document[]): string {
  return docs
    .map(
      (d, i) =>
        `--- Document ${i + 1} (${d.type}: ${d.filename}) ---\n${d.content}`,
    )
    .join("\n\n");
}

function extractJson<T>(text: string): T {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) {
    throw new Error("No JSON object found in Azure OpenAI response");
  }
  return JSON.parse(match[0]) as T;
}

const EMPTY_CATEGORY_FINDINGS: CategoryFindings = { good: [], bad: [] };

const EMPTY_CATEGORIZED: CategorizedFindings = {
  workflowInteraction: { good: [], bad: [] },
  visualDesign: { good: [], bad: [] },
  mentalModel: { good: [], bad: [] },
};

function normalizeCategoryFindings(value: unknown): CategoryFindings {
  if (!value || typeof value !== "object") return { ...EMPTY_CATEGORY_FINDINGS };
  const v = value as Partial<CategoryFindings>;
  return {
    good: Array.isArray(v.good) ? v.good : [],
    bad: Array.isArray(v.bad) ? v.bad : [],
  };
}

function normalizeCategorized(value: unknown): CategorizedFindings {
  if (!value || typeof value !== "object") return EMPTY_CATEGORIZED;
  const v = value as Partial<CategorizedFindings>;
  return {
    workflowInteraction: normalizeCategoryFindings(v.workflowInteraction),
    visualDesign: normalizeCategoryFindings(v.visualDesign),
    mentalModel: normalizeCategoryFindings(v.mentalModel),
  };
}

export async function analyzeDocuments(
  docs: Document[],
  scores: ScoresData,
): Promise<AnalysisResult> {
  const taskTotals = new Map<string, { total: number; success: number }>();
  for (const s of scores.taskScores.filter((score) => score.success !== null)) {
    const entry = taskTotals.get(s.task) ?? { total: 0, success: 0 };
    entry.total += 1;
    if (s.success) entry.success += 1;
    taskTotals.set(s.task, entry);
  }
  const taskSuccessContext =
    taskTotals.size > 0
      ? `\n\nTask success data:\n${Array.from(
          taskTotals,
          ([task, { total, success }]) =>
            `- ${task}: ${success}/${total} participants succeeded`,
        ).join("\n")}`
      : "";

  const text = await createAIResponseText(
    [
      {
        role: "system",
        content:
          "You are a UX research analyst. You read raw interview transcripts and survey responses and synthesize them into structured findings. Respond with ONLY a single JSON object, no prose, no markdown code fences, matching this exact shape: " +
          '{"themes": [{"label": string, "percentage": number}], "painPoints": [string], "participantLabels": [string], "issueReports": [{"category": string, "classification": "Workflow interaction" | "Information architecture" | "Mental model" | "Business logic issue" | "Good", "title": string, "participantLabels": [string], "observations": [string], "quotes": [{"text": string, "participant": string}], "recommendations": [string]}], "findingsSummary": string, "categorized": {"workflowInteraction": {"good": [string], "bad": [string]}, "visualDesign": {"good": [string], "bad": [string]}, "mentalModel": {"good": [string], "bad": [string]}}}. ' +
          "Include 3-5 themes ordered by percentage descending (percentage = share of participants whose feedback touches that theme, an integer 1-100). Include 3-6 concise pain point statements written from the user's perspective, one to two sentences each. " +
          "Do not limit issueReports to a small number. Create 10-20 distinct issueReports when the source evidence supports that range: cover recurring usability issues, information architecture issues, mental-model issues, business-logic issues, and positive findings. Include only distinct findings supported by the evidence; do not merge separate issues just to reduce the count. " +
          "participantLabels is the unique list of participant/session labels explicitly identified in the source documents. Create one issueReports item for each distinct usability issue found across the supplied documents, using a clear user-centered title, concise supporting observations, exact participant labels from the source, short verbatim quotes copied exactly from the source (omit quotes when none are available), and specific recommendations grounded in the evidence. Classify each report as exactly one of Workflow interaction (steps, actions, feedback, or task flow), Information architecture (organization, labels, grouping, or findability), Mental model (expectations or understanding), Business logic issue (rules, statuses, timing, eligibility, or system behavior), or Good (a positive finding). Do not label a finding Good unless it is positive evidence. Do not invent participant labels, counts, quotes, or evidence. Use an empty participantLabels array when the source does not identify a participant. If the same participant label identifies different people in different documents, qualify it with the document filename so they are not merged accidentally. " +
          "findingsSummary is a 2-4 sentence narrative overview of the session results, referencing task success numbers when task success data is provided. " +
          "categorized groups findings into exactly three fixed categories - workflowInteraction (navigation, flow, interaction patterns), visualDesign (layout, visual clarity, affordances), mentalModel (whether the system matched users' expectations) - each with 1-4 short good bullet points and 1-4 short bad bullet points (empty arrays are fine if there's nothing to report).",
      },
      {
        role: "user",
        content: `Analyze the following UX research documents and identify recurring themes and pain points:\n\n${formatDocuments(docs)}${taskSuccessContext}`,
      },
    ],
    true,
  );
  const parsed = extractJson<{
    themes: { label: string; percentage: number }[];
    painPoints: string[];
    participantLabels: unknown;
    issueReports: unknown;
    findingsSummary: string;
    categorized: CategorizedFindings;
  }>(text);

  return {
    themes: Array.isArray(parsed.themes) ? parsed.themes : [],
    painPoints: Array.isArray(parsed.painPoints) ? parsed.painPoints : [],
    issueReports: normalizeIssueReports(parsed.issueReports),
    participantLabels: Array.isArray(parsed.participantLabels)
      ? parsed.participantLabels.filter(
          (label): label is string => typeof label === "string",
        )
      : [],
    findingsSummary:
      typeof parsed.findingsSummary === "string" ? parsed.findingsSummary : "",
    categorized: normalizeCategorized(parsed.categorized),
    generatedAt: new Date().toISOString(),
  };
}

// Turns [{statement, reply, answer}] items into answers in statement order
// 1-10. Returns null (no SUS score) unless every statement has one answer.
function orderSusAnswers(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const byStatement = new Map<number, unknown>();
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const { statement, reply, answer } = item as Record<string, unknown>;
    if (typeof statement !== "number" || byStatement.has(statement)) return null;
    // The quoted reply is more reliable than the model's own number.
    byStatement.set(statement, (typeof reply === "string" && parseSusReply(reply)) || answer);
  }
  const answers: number[] = [];
  for (let i = 1; i <= 10; i++) {
    const answer = byStatement.get(i);
    if (typeof answer !== "number") return null;
    answers.push(answer);
  }
  return byStatement.size === 10 ? answers : null;
}

export async function extractSessionScores(
  doc: Document,
  taskLabels: string[],
): Promise<ScoresData> {
  const taskNameRule =
    taskLabels.length > 0
      ? `Use exactly these task names, copied verbatim, matching each task discussed in the session to the closest one: ${JSON.stringify(taskLabels)}. Omit only tasks the moderator never gave; a task the participant tried and gave up on is still included. `
      : "Name each task briefly (under 10 words) as the moderator described it. ";

  const text = await createAIResponseText(
    [
      {
        role: "system",
        content:
          "You read a single usability-testing session transcript and extract the scores the participant gave. Respond with ONLY a single JSON object, no prose, no markdown code fences, matching this exact shape: " +
          '{"tasks": [{"task": string, "seq": number | null, "success": boolean}], "susAnswers": [{"statement": number, "reply": string, "answer": number}]}. ' +
          taskNameRule +
          "seq is the Single Ease Question rating (1-7) the participant gave after that task, or null if no rating was given. " +
          "success is true only if the transcript clearly shows the participant completed the task on their own; it is false if they failed, gave up, said they could not find or did not know the answer, or needed help. Hesitating or taking a while still counts as success if they got there on their own. " +
          "susAnswers lists the participant's answer to each of the 10 System Usability Scale statements: statement is the statement's number (1-10), reply is the participant's words right after the moderator reads that statement, quoted exactly, and answer is that reply as a number (1-5). The moderator's statement number is never the answer. Scale words map as: strongly disagree = 1, disagree = 2, neutral = 3, agree = 4, strongly agree = 5. Use an empty array if the SUS questionnaire is not in the transcript. Never calculate or invent scores - only report what was said.",
      },
      { role: "user", content: doc.content },
    ],
    true,
  );

  const parsed = extractJson<{ tasks?: unknown; susAnswers?: unknown }>(text);
  const participant = doc.filename.replace(/\.[^.]+$/, "");

  const taskScores: TaskScore[] = [];
  if (Array.isArray(parsed.tasks)) {
    for (const t of parsed.tasks) {
      if (!t || typeof t !== "object") continue;
      const { task, seq, success } = t as Record<string, unknown>;
      if (typeof task !== "string" || !task.trim()) continue;
      if (typeof success !== "boolean") continue;
      const validSeq =
        typeof seq === "number" && Number.isInteger(seq) && seq >= 1 && seq <= 7
          ? seq
          : null;
      taskScores.push({ participant, task: task.trim(), seq: validSeq, success });
    }
  }

  // Matching the standard SUS wording in code is more reliable than the model;
  // the model's answers are only used when the statements were paraphrased.
  const fromTranscript = susAnswersFromTranscript(doc.content);
  const sus = calculateSus(
    fromTranscript === undefined ? orderSusAnswers(parsed.susAnswers) : fromTranscript,
  );
  const susScores: SusScore[] =
    sus === null ? [] : [{ participant, score: sus }];

  return { taskScores, susScores };
}

const HYPOTHESIS_TASK_RULES =
  '{"tasks": [{"order": number, "label": string, "phase": string}]}. ' +
  "Number tasks starting at 1 in the order they appear. When a task has a name or title in the document, copy it exactly as the label, word for word; otherwise write a short label (under 10 words). " +
  "Group the tasks into 2-5 journey phases in order (e.g. Pre-submission, Submission, Post-submission). If the document names phases or stages, use those names; otherwise choose short phase names (1-3 words) yourself. Every task gets a phase, and tasks in the same phase are consecutive.";

function normalizeHypothesisTasks(value: unknown): HypothesisTask[] {
  if (!Array.isArray(value)) return [];
  const tasks: HypothesisTask[] = [];
  for (const t of value) {
    if (!t || typeof t !== "object") continue;
    const { order, label, phase } = t as Record<string, unknown>;
    if (typeof order !== "number" || typeof label !== "string" || !label.trim()) {
      continue;
    }
    tasks.push({
      order,
      label: label.trim(),
      ...(typeof phase === "string" && phase.trim() ? { phase: phase.trim() } : {}),
    });
  }
  return tasks;
}

export async function extractHypothesisTasksFromText(
  text: string,
): Promise<HypothesisTask[]> {
  const responseText = await createAIResponseText(
    [
      {
        role: "system",
        content:
          "You read a usability-testing hypothesis/task document and extract the ordered list of tasks or steps participants were asked to complete. Respond with ONLY a single JSON object, no prose, no markdown code fences, matching this exact shape: " +
          HYPOTHESIS_TASK_RULES,
      },
      { role: "user", content: text },
    ],
    true,
  );
  const parsed = extractJson<{ tasks?: unknown }>(responseText);
  return normalizeHypothesisTasks(parsed.tasks);
}

export async function extractHypothesisTasksFromImage(
  base64: string,
  mimeType: string,
): Promise<HypothesisTask[]> {
  const text = await createAIResponseText(
    [
      {
        role: "system",
        content:
          "You read an image of a usability-testing hypothesis/task document and extract the ordered list of tasks or steps participants were asked to complete. Respond with ONLY a single JSON object, no prose, no markdown code fences, matching this exact shape: " +
          HYPOTHESIS_TASK_RULES,
      },
      {
        role: "user",
        content: [
          { type: "text", text: "Extract the task list from this image." },
          {
            type: "image_url",
            image_url: { url: `data:${mimeType};base64,${base64}` },
          },
        ],
      },
    ],
    true,
  );
  const parsed = extractJson<{ tasks?: unknown }>(text);
  return normalizeHypothesisTasks(parsed.tasks);
}

export async function summarizeAnalysis(
  analysis: AnalysisResult,
): Promise<SummaryResult> {
  const text = await createAIResponseText(
    [
      {
        role: "system",
        content:
          "You are a UX research analyst writing an executive summary for a slide deck. Respond with ONLY a single JSON object, no prose, no markdown code fences, matching this exact shape: " +
          '{"summary": string, "recommendations": [string, string]}. ' +
          "The summary is 2-3 sentences describing the overall state of the user experience based on the themes and pain points given. Include 3-5 concise, actionable recommendations, each one to two sentences, that directly address the pain points.",
      },
      {
        role: "user",
        content: `Themes:\n${analysis.themes
          .map((t) => `- ${t.label} (${t.percentage}%)`)
          .join("\n")}\n\nPain points:\n${analysis.painPoints
          .map((p) => `- ${p}`)
          .join("\n")}`,
      },
    ],
    true,
  );
  return extractJson<SummaryResult>(text);
}

export async function askAgent(
  question: string,
  docs: Document[],
  analysis: AnalysisResult | null,
): Promise<string> {
  const analysisContext = analysis
    ? `\n\nPreviously identified themes: ${analysis.themes
        .map((t) => `${t.label} (${t.percentage}%)`)
        .join(", ")}.\nPreviously identified pain points:\n${analysis.painPoints
        .map((p) => `- ${p}`)
        .join("\n")}`
    : "";

  return createAIResponseText(
    [
      {
        role: "system",
        content:
          "You are a UX research agent. Answer the researcher's question using only evidence from the provided research documents and prior analysis. Be specific, cite concrete patterns from the data, and where relevant suggest UX opportunities. Keep the answer focused and well-organized with short paragraphs or bullet points. Do not use markdown headers.",
      },
      {
        role: "user",
        content: `Research documents:\n\n${formatDocuments(docs)}${analysisContext}\n\nQuestion: ${question}`,
      },
    ],
  );
}

export interface ReportEditPlan {
  answer: string;
  changed: boolean;
  analysis: AnalysisResult | null;
}

export async function planReportEdit(
  question: string,
  docs: Document[],
  analysis: AnalysisResult,
  chatHistory: ChatMessage[] = [],
): Promise<ReportEditPlan> {
  const text = await createAIResponseText(
    [
      {
        role: "system",
        content:
          "You are a UX report editor. The user may ask to edit, delete, reclassify, or update findings and report fields. " +
          "Return ONLY a JSON object with this exact shape: " +
          '{"answer": string, "changed": boolean, "analysis": {same AnalysisResult shape}}. ' +
          "AnalysisResult shape: themes [{label:string, percentage:number}], painPoints [string], participantLabels [string], " +
          "issueReports [{category:string, classification:\"Workflow interaction\"|\"Information architecture\"|\"Mental model\"|\"Business logic issue\"|\"Good\", title:string, participantLabels:[string], observations:[string], quotes:[{text:string, participant:string}], recommendations:[string]}], " +
          "findingsSummary:string, categorized:{workflowInteraction:{good:[string],bad:[string]},visualDesign:{good:[string],bad:[string]},mentalModel:{good:[string],bad:[string]}}, generatedAt:string. " +
          "Apply only the edits explicitly requested. Preserve untouched findings, theme, participant, quote, and recommendation data. " +
          "For edit, delete, reclassification, summary, recommendation, and theme requests, return the complete updated analysis object. " +
          "Keep theme percentages between 1 and 100, preserve a total percentage policy only if the user asked to modify totals, and do not invent evidence or quotes. " +
          "If the request is not an edit or is ambiguous, return changed=false and the original analysis unchanged. " +
          "Set changed=true only when an actual report field will change. The answer must clearly summarize the proposed changes and ask for confirmation.",
      },
      {
        role: "user",
        content:
          `Current analysis:\n${JSON.stringify(analysis, null, 2)}\n\n` +
          `Research evidence:\n${formatDocuments(docs)}\n\n` +
          `Recent conversation:\n${chatHistory
            .slice(-8)
            .map((message) => `${message.role}: ${message.content}`)
            .join("\n")}\n\n` +
          `User request:\n${question}`,
      },
    ],
    true,
  );

  const parsed = extractJson<{
    answer: unknown;
    changed: unknown;
    analysis: unknown;
  }>(text);

  if (typeof parsed.answer !== "string") {
    throw new Error("The report editor returned an invalid response");
  }
  if (parsed.changed !== true) {
    return { answer: parsed.answer, changed: false, analysis };
  }
  if (!parsed.analysis || typeof parsed.analysis !== "object") {
    throw new Error("The report editor did not include a valid updated analysis");
  }

  const value = parsed.analysis as Partial<AnalysisResult>;
  const themes = Array.isArray(value.themes)
    ? value.themes.flatMap((theme) => {
        if (!theme || typeof theme !== "object") return [];
        const candidate = theme as Partial<{ label: string; percentage: number }>;
        if (typeof candidate.label !== "string" || typeof candidate.percentage !== "number") return [];
        return [{
          label: candidate.label,
          percentage: Math.max(1, Math.min(100, Math.round(candidate.percentage))),
        }];
      })
    : analysis.themes;
  const updated: AnalysisResult = {
    themes,
    painPoints: Array.isArray(value.painPoints)
      ? value.painPoints.filter((point): point is string => typeof point === "string")
      : analysis.painPoints,
    issueReports: Array.isArray(value.issueReports)
      ? normalizeIssueReports(value.issueReports)
      : analysis.issueReports,
    participantLabels: Array.isArray(value.participantLabels)
      ? value.participantLabels.filter((label): label is string => typeof label === "string")
      : analysis.participantLabels,
    findingsSummary:
      typeof value.findingsSummary === "string"
        ? value.findingsSummary
        : analysis.findingsSummary,
    categorized: normalizeCategorized(value.categorized),
    generatedAt: new Date().toISOString(),
  };

  return { answer: parsed.answer, changed: true, analysis: updated };
}
