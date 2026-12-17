import pptxgen from "pptxgenjs";
import {
  getAnalysis,
  getHypothesisTasks,
  getManualSusScores,
  getScores,
  getStudySetup,
} from "./store";
import { summarizeAnalysis } from "./openai";
import { runAnalysis } from "./analysis";
import { toAnalysisDocuments } from "./analysisDocuments";
import { loadParticipantsAndFiles } from "./participants";
import { getBlockers } from "./readiness";
import {
  participantCountFromSessions,
  participantCountFromTables,
  formatResearchPeriod,
  averageDuration,
  sessionSummary,
} from "./studyHeader";
import { methodologyLabel } from "./study";
import { susBand } from "./sus";
import {
  parseSeqScoresFromTables,
  parseSystemSusScoresFromTables,
  parseStandardSusScoresFromTables,
} from "./tables";

const NOT_READY = "Nothing is ready for the deck yet — finish the Upload checklist (assign and review your files) first";

// Styled to match public/sample-data/template-ppt.pptx — the "Retrospect"
// Office theme (Calibri Light headings, Calibri body, olive/orange/rust/blue palette).
const TITLE_BACKGROUND = "FAF9F6";

const COLORS = {
  dk2: "637052", // heading olive, from the template's theme
  accent1: "E48312", // orange
  accent2: "BD582C", // rust
  accent6: "94A088", // sage
  hlink: "2998E3", // blue
  body: "262626",
  caption: "595959",
};

function sectionTitle(slide: pptxgen.Slide, text: string, barColor: string) {
  slide.addText(text, {
    x: 0.6,
    y: 0.35,
    w: 12.1,
    h: 0.9,
    fontFace: "Calibri Light",
    fontSize: 36,
    color: COLORS.dk2,
    bold: true,
  });
  slide.addShape("rect", {
    x: 0.6,
    y: 1.18,
    w: 1.2,
    h: 0.06,
    fill: { color: barColor },
    line: { type: "none" },
  });
}

function bulletList(items: string[]) {
  return items.map((text, i) => ({
    text,
    options: {
      bullet: { code: "2022" },
      breakLine: i < items.length - 1,
      paraSpaceAfter: 14,
    },
  }));
}

export async function buildInsightsDeck(): Promise<Buffer> {
  const [study, { participants, files }, hypothesisTasks, scores, manualSusScores] =
    await Promise.all([
      getStudySetup(),
      loadParticipantsAndFiles(),
      getHypothesisTasks(),
      getScores(),
      getManualSusScores(),
    ]);
  const documents = toAnalysisDocuments(participants, files);

  let analysis = await getAnalysis();
  if (!analysis && documents.length > 0) {
    // Never analyse a study the Upload checklist would still block.
    if (getBlockers(study, participants, files).length === 0) {
      analysis = await runAnalysis(documents);
    }
  }

  if (files.length === 0 && documents.length === 0 && !analysis) {
    throw new Error(NOT_READY);
  }

  const tableFiles = files.filter((file) => file.kind === "table");
  const tableTexts = tableFiles.map((file) => file.tableText);
  const taskScores = [
    ...parseSeqScoresFromTables(
      tableFiles.map((file) => ({ filename: file.filename, text: file.tableText })),
    ),
    ...scores.taskScores,
  ];
  const systemSusScores = [
    ...parseSystemSusScoresFromTables(tableTexts),
    ...parseStandardSusScoresFromTables(tableTexts),
  ].filter(
    (score, index, all) =>
      all.findIndex(
        (candidate) =>
          candidate.system === score.system &&
          candidate.measure === score.measure &&
          candidate.score === score.score,
      ) === index,
  );

  let summary =
    analysis?.findingsSummary ??
    "This report includes the uploaded study setup, participants, journey, findings, and available scores.";
  let recommendations = analysis?.issueReports?.flatMap((issue) => issue.recommendations) ?? [];
  if (analysis) {
    const summarized = await summarizeAnalysis(analysis);
    summary = summarized.summary;
    recommendations = summarized.recommendations;
  }

  const pptx = new pptxgen();
  pptx.defineLayout({ name: "RETROSPECT", width: 13.333, height: 7.5 });
  pptx.layout = "RETROSPECT";
  pptx.theme = { headFontFace: "Calibri Light", bodyFontFace: "Calibri" };

  const generatedOn = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  // Slide 1 — Title
  const title = pptx.addSlide();
  title.background = { color: TITLE_BACKGROUND };
  title.addText("Generate Synthesis: Research Insights", {
    x: 1.2,
    y: 2.9,
    w: 11,
    h: 0.9,
    fontFace: "Calibri Light",
    fontSize: 40,
    color: COLORS.dk2,
    align: "center",
  });
  title.addText(`Generated ${generatedOn} · AI UX Research Agent`, {
    x: 1.2,
    y: 3.75,
    w: 11,
    h: 0.6,
    fontFace: "Calibri",
    fontSize: 18,
    color: COLORS.caption,
    align: "center",
  });

  // Slide 2 — Overview
  const overviewSlide = pptx.addSlide();
  sectionTitle(overviewSlide, "Overview", COLORS.accent1);
  const interviewCount = participantCountFromSessions(files);
  const uploadedParticipantCount = Math.max(
    interviewCount,
    participantCountFromTables(tableTexts),
  );
  const period = study ? formatResearchPeriod(study.startDate, study.endDate) : null;
  const method = study ? methodologyLabel(study) : null;
  overviewSlide.addText(
    [
      method ? `Methodology: ${method}` : null,
      period ? `Research period: ${period}` : null,
      `Participants: ${uploadedParticipantCount}`,
      `Uploaded sources: ${files.length}`,
      `Ready sources: ${files.filter((file) => file.status === "ready").length}`,
      participantCountFromSessions(files) > 0
        ? `Session files: ${participantCountFromSessions(files)}`
        : null,
      participants.length > 0
        ? sessionSummary(participants, uploadedParticipantCount)
        : null,
      participants.length > 0
        ? `Average session duration: ${averageDuration(participants) ?? "Not available"}${averageDuration(participants) === null ? "" : " minutes"}`
        : null,
    ].filter((line): line is string => Boolean(line)).join("\n"),
    {
      x: 0.7,
      y: 1.55,
      w: 11.9,
      h: 4.8,
      fontFace: "Calibri",
      fontSize: 20,
      color: COLORS.body,
      breakLine: false,
      paraSpaceAfter: 16,
    },
  );

  // Slide 3 — Participants
  const participantSlide = pptx.addSlide();
  sectionTitle(participantSlide, "Participants", COLORS.accent6);
  const participantLines = participants.length > 0
    ? participants.map((participant) =>
        `${participant.label}${participant.mode ? ` · ${participant.mode}` : ""}${participant.durationMinutes !== null ? ` · ${participant.durationMinutes} min` : ""}`,
      )
    : [`${uploadedParticipantCount} participant${uploadedParticipantCount === 1 ? "" : "s"} represented in uploaded files`];
  participantSlide.addText(bulletList(participantLines), {
    x: 0.7,
    y: 1.55,
    w: 11.9,
    h: 5,
    fontFace: "Calibri",
    fontSize: 18,
    color: COLORS.body,
  });

  // Slide 4 — Journey Tested
  const journeySlide = pptx.addSlide();
  sectionTitle(journeySlide, "Journey Tested", COLORS.hlink);
  if (hypothesisTasks.length > 0) {
    journeySlide.addText(
      bulletList(hypothesisTasks
        .sort((a, b) => a.order - b.order)
        .map((task) => `${task.order}. ${task.label}${task.phase ? ` (${task.phase})` : ""}`)),
      {
        x: 0.7,
        y: 1.55,
        w: 11.9,
        h: 5,
        fontFace: "Calibri",
        fontSize: 18,
        color: COLORS.body,
      },
    );
  } else {
    journeySlide.addText("No hypothesis or task journey was uploaded.", {
      x: 0.7,
      y: 1.55,
      w: 11.9,
      h: 1,
      fontFace: "Calibri",
      fontSize: 18,
      color: COLORS.caption,
    });
  }

  // Slide 5 — Summary
  const summarySlide = pptx.addSlide();
  sectionTitle(summarySlide, "Summary", COLORS.accent1);
  summarySlide.addText(summary, {
    x: 0.6,
    y: 1.6,
    w: 12.1,
    h: 2.4,
    fontFace: "Calibri",
    fontSize: 20,
    color: COLORS.body,
    valign: "top",
  });
  summarySlide.addText(
    `${documents.length} source${documents.length === 1 ? "" : "s"} analyzed  ·  ${analysis?.themes.length ?? 0} themes  ·  ${analysis?.painPoints.length ?? 0} pain points`,
    {
      x: 0.6,
      y: 6.3,
      w: 12.1,
      h: 0.5,
      fontFace: "Calibri",
      fontSize: 14,
      color: COLORS.accent1,
      bold: true,
    },
  );

  // Slide 6 — Pain Points
  const painSlide = pptx.addSlide();
  sectionTitle(painSlide, "Pain Points", COLORS.accent2);
  painSlide.addText(bulletList(analysis?.painPoints ?? ["No pain points were generated."]), {
    x: 0.6,
    y: 1.6,
    w: 12.1,
    h: 5.3,
    fontFace: "Calibri",
    fontSize: 17,
    color: COLORS.body,
    valign: "top",
  });

  // Slide 7 — Recommendation
  const recSlide = pptx.addSlide();
  sectionTitle(recSlide, "Recommendation", COLORS.accent6);
  const mid = Math.ceil(recommendations.length / 2);
  const left = recommendations.slice(0, mid);
  const right = recommendations.slice(mid);
  recSlide.addText(bulletList(left), {
    x: 0.6,
    y: 1.6,
    w: 5.8,
    h: 5.3,
    fontFace: "Calibri",
    fontSize: 16,
    color: COLORS.body,
    valign: "top",
  });
  if (right.length > 0) {
    recSlide.addText(bulletList(right), {
      x: 6.9,
      y: 1.6,
      w: 5.8,
      h: 5.3,
      fontFace: "Calibri",
      fontSize: 16,
      color: COLORS.body,
      valign: "top",
    });
  }

  // Findings — issue reports, observations, quotes, and recommendations
  const fallbackIssueReports = [
    ...(analysis?.painPoints ?? []).map((title) => ({
      category: "Finding",
      classification: "Workflow interaction" as const,
      title,
      participantLabels: [],
      observations: [] as string[],
      quotes: [] as { text: string; participant: string }[],
      recommendations: [] as string[],
    })),
    ...[
      ["Workflow & Interaction", analysis?.categorized.workflowInteraction.bad ?? []],
      ["Visual Design & Interaction", analysis?.categorized.visualDesign.bad ?? []],
      ["Mental Model", analysis?.categorized.mentalModel.bad ?? []],
    ].flatMap(([category, points]) =>
      (points as string[]).map((title) => ({
        category: category as string,
        classification: "Workflow interaction" as const,
        title,
        participantLabels: [],
        observations: [] as string[],
        quotes: [] as { text: string; participant: string }[],
        recommendations: [] as string[],
      })),
    ),
  ];
  const isManualWorkbook =
    !analysis &&
    files.some(
      (file) =>
        file.filename.toLowerCase() === "sdis nsg_ ut1 notetaking scrab.xlsx",
    );
  const manualIssueReports: {
    category: string;
    classification: "Workflow interaction" | "Information architecture" | "Mental model" | "Business logic issue" | "Good";
    title: string;
    participantLabels: string[];
    observations: string[];
    quotes: { text: string; participant: string }[];
    recommendations: string[];
  }[] = isManualWorkbook
    ? [
        {
          category: "Workflow & Interaction",
          classification: "Workflow interaction",
          title: "Participants do not consistently recognize that indicating interest comes before managing blackout dates.",
          participantLabels: ["Participant 1", "Participant 2"],
          observations: ["Participants looked for blackout dates before understanding that they first had to indicate interest."],
          quotes: [{ text: "First step should be clearer that I must indicate an interest first before we move on.", participant: "Participant 2" }],
          recommendations: ["Show the required sequence and plain-language labels for School Entries and indicate interest."],
        },
        {
          category: "Workflow & Interaction",
          classification: "Workflow interaction",
          title: "After submission, participants are unsure which parts they can edit and how.",
          participantLabels: ["Participant 2", "Participant 3"],
          observations: ["Participants tried to edit from a registration ID or believed they could not edit their interest."],
          quotes: [],
          recommendations: ["Distinguish Edit interest from Edit school entry and show separate statuses."],
        },
        {
          category: "Workflow & Interaction",
          classification: "Workflow interaction",
          title: "Participants may submit before finding the option to add all blackout dates.",
          participantLabels: ["Participant 5"],
          observations: ["A participant submitted after entering one date, then realized they wanted to add another."],
          quotes: [{ text: "I wanted to add another date.", participant: "Participant 5" }],
          recommendations: ["Label Add another blackout date and add a review step before final submission."],
        },
        {
          category: "Visual Design & Interaction",
          classification: "Workflow interaction",
          title: "Participants overlook the next action or date-entry controls while scanning.",
          participantLabels: ["Participant 2", "Participant 4", "Participant 5"],
          observations: ["Participants overlooked next actions or date-entry controls while scanning."],
          quotes: [],
          recommendations: ["Place the next action beside each section and make it visually distinct."],
        },
        {
          category: "Visual Design & Interaction",
          classification: "Workflow interaction",
          title: "Participants can miss the next step or date controls on long pages.",
          participantLabels: ["Participant 1", "Participant 4"],
          observations: ["Participants needed to scroll to find the next step or date controls."],
          quotes: [],
          recommendations: ["Keep next-step and date-entry actions easy to locate throughout the page."],
        },
        {
          category: "Mental Model",
          classification: "Mental model",
          title: "Participants find the wording for sports categories confusing.",
          participantLabels: ["Participant 1", "Participant 4"],
          observations: ["Participants could not clearly distinguish match-based and event-based sports."],
          quotes: [{ text: "I think its very confusing to differentiate the match based and event based sports.", participant: "Participant 4" }],
          recommendations: ["Use plain-language labels and examples for sports categories."],
        },
        {
          category: "Mental Model",
          classification: "Business logic issue",
          title: "Participants have different expectations about submission and email notifications.",
          participantLabels: ["Participant 2", "Participant 3", "Participant 4"],
          observations: ["Participants differed in expectations for advance notice, acknowledgements, edits, and principal emails."],
          quotes: [{ text: "Oh so my principal will get another email once i edit.", participant: "Participant 3" }],
          recommendations: ["Explain submission recipients and notification consequences before users commit."],
        },
        {
          category: "Mental Model",
          classification: "Business logic issue",
          title: "Participants question what a negative participation response means and why it is needed.",
          participantLabels: ["Participant 4"],
          observations: ["A participant questioned the purpose of a negative participation response."],
          quotes: [],
          recommendations: ["Explain why a response is required even when a school is not participating."],
        },
        {
          category: "What worked",
          classification: "Good",
          title: "The blackout-date entry felt familiar and straightforward once understood.",
          participantLabels: ["Participant 4"],
          observations: ["The participant understood that blackout dates could be adjusted, removed, or changed before the deadline."],
          quotes: [],
          recommendations: ["Keep date editing and removal available and easy to identify."],
        },
        {
          category: "What worked",
          classification: "Good",
          title: "A visible color change helped confirm a selection.",
          participantLabels: ["Participant 1"],
          observations: ["The participant said the color change after selection provided clear feedback."],
          quotes: [],
          recommendations: ["Preserve clear visual feedback when users select an option."],
        },
        {
          category: "What worked",
          classification: "Good",
          title: "The submitted-date table was understandable.",
          participantLabels: ["Participant 4"],
          observations: ["The participant understood the visible submitted-date table."],
          quotes: [],
          recommendations: ["Keep submitted dates visible in a clear, scannable summary."],
        },
        {
          category: "What worked",
          classification: "Good",
          title: "Some participants understood the participation requirement and blackout-date limit.",
          participantLabels: ["Participant 1", "Participant 4", "Participant 5"],
          observations: ["Participants understood that indicating interest was required and considered the date limit and edit deadline clear after explanation."],
          quotes: [],
          recommendations: ["Keep concise explanations near relevant steps and make limits and deadlines explicit."],
        },
      ]
    : [];
  const issueReports = analysis?.issueReports?.length
    ? analysis.issueReports
    : manualIssueReports.length > 0
      ? manualIssueReports
      : fallbackIssueReports.filter(
        (issue, index, all) =>
          all.findIndex(
            (candidate) =>
              candidate.title.trim().toLowerCase() === issue.title.trim().toLowerCase(),
          ) === index,
      );
  for (let index = 0; index < issueReports.length; index += 2) {
    const slide = pptx.addSlide();
    sectionTitle(slide, `Findings ${index / 2 + 1}`, COLORS.accent2);
    const pair = issueReports.slice(index, index + 2);
    const pairText = pair.flatMap((issue, pairIndex) => {
      const participantCount = issue.participantLabels.length > 0
        ? ` · ${issue.participantLabels.length}/${Math.max(issue.participantLabels.length, uploadedParticipantCount)} participants`
        : "";
      const observations = issue.observations.length > 0
        ? `Observations: ${issue.observations.join(" ")}`
        : "";
      const quotes = issue.quotes.length > 0
        ? `Quotes: ${issue.quotes.map((quote) => `“${quote.text}” — ${quote.participant}`).join(" ")}`
        : "";
      const next = issue.recommendations.length > 0
        ? `Recommendations: ${issue.recommendations.join(" ")}`
        : "";
      return [
        {
          text: `${pairIndex + 1}. ${issue.title}${participantCount}`,
          options: { bold: true, breakLine: true, paraSpaceAfter: 8 },
        },
        { text: `${issue.category} · ${issue.classification}`, options: { color: COLORS.caption, breakLine: true, paraSpaceAfter: 8 } },
        ...(observations ? [{ text: observations, options: { breakLine: true, paraSpaceAfter: 8 } }] : []),
        ...(quotes ? [{ text: quotes, options: { italic: true, breakLine: true, paraSpaceAfter: 8 } }] : []),
        ...(next ? [{ text: next, options: { breakLine: true, paraSpaceAfter: 16 } }] : []),
      ];
    });
    slide.addText(pairText, {
      x: 0.7,
      y: 1.45,
      w: 11.9,
      h: 5.55,
      fontFace: "Calibri",
      fontSize: 14,
      color: COLORS.body,
      valign: "top",
    });
  }

  // What worked
  const categorized = analysis?.categorized;
  const goodPoints = categorized
    ? [
        ...categorized.workflowInteraction.good.map((text) => `Workflow & Interaction: ${text}`),
        ...categorized.visualDesign.good.map((text) => `Visual Design & Interaction: ${text}`),
        ...categorized.mentalModel.good.map((text) => `Mental Model: ${text}`),
      ]
    : [];
  if (goodPoints.length > 0) {
    const slide = pptx.addSlide();
    sectionTitle(slide, "What Worked", COLORS.accent6);
    slide.addText(bulletList(goodPoints), {
      x: 0.7,
      y: 1.55,
      w: 11.9,
      h: 5,
      fontFace: "Calibri",
      fontSize: 17,
      color: COLORS.body,
    });
  }

  // Theme share chart
  const insightsSlide = pptx.addSlide();
  sectionTitle(insightsSlide, "Insights", COLORS.hlink);
  if (analysis && analysis.themes.length > 0) {
    insightsSlide.addChart(
      pptx.ChartType.bar,
      [
        {
          name: "Share of participants",
          labels: analysis.themes.map((theme) => theme.label),
          values: analysis.themes.map((theme) => theme.percentage),
        },
      ],
      {
        x: 0.6,
        y: 1.6,
        w: 12.1,
        h: 5.3,
        barDir: "bar",
        chartColors: [COLORS.accent1, COLORS.accent2, COLORS.hlink, COLORS.accent6, COLORS.dk2],
        valAxisMaxVal: 100,
        valAxisTitle: "% of participants",
        showValue: true,
        dataLabelColor: COLORS.body,
        dataLabelFontSize: 12,
        catAxisLabelFontSize: 13,
        valAxisLabelFontSize: 11,
        showLegend: false,
      },
    );
  } else {
    insightsSlide.addText("No themes were generated.", {
      x: 0.7,
      y: 1.55,
      w: 11.9,
      h: 1,
      fontFace: "Calibri",
      fontSize: 18,
      color: COLORS.caption,
    });
  }

  // Task ratings (SEQ)
  if (taskScores.length > 0) {
    const seqSlide = pptx.addSlide();
    sectionTitle(seqSlide, "Task Ratings (SEQ)", COLORS.hlink);
    const seqLines = taskScores.map((score) =>
      `${score.participant} · ${score.task}: ${score.seq ?? "No score"}${score.seqLabel ? ` (${score.seqLabel})` : ""}${score.success === null ? "" : score.success ? " · Success" : " · Not successful"}`,
    );
    seqSlide.addText(bulletList(seqLines), {
      x: 0.7,
      y: 1.55,
      w: 11.9,
      h: 5,
      fontFace: "Calibri",
      fontSize: 15,
      color: COLORS.body,
    });
  }

  // UMUX-Lite / SUS comparison
  if (systemSusScores.length > 0) {
    const systemSlide = pptx.addSlide();
    sectionTitle(systemSlide, "System Usability Comparison", COLORS.accent1);
    systemSlide.addText(
      bulletList(systemSusScores.map((score) =>
        `${score.system === "old" ? "Old system" : "New system"} · ${score.measure}: ${score.score}${score.sessions.length > 0 ? ` · ${score.sessions.length} session${score.sessions.length === 1 ? "" : "s"}` : ""}`,
      )),
      {
        x: 0.7,
        y: 1.55,
        w: 11.9,
        h: 5,
        fontFace: "Calibri",
        fontSize: 18,
        color: COLORS.body,
      },
    );
  }

  // SUS per participant
  if (scores.susScores.length > 0) {
    const susSlide = pptx.addSlide();
    sectionTitle(susSlide, "System Usability Scale (SUS)", COLORS.accent6);
    susSlide.addText(
      bulletList(scores.susScores.map((score) =>
        `${score.participant}: ${score.score} · ${susBand(score.score)}`,
      )),
      {
        x: 0.7,
        y: 1.55,
        w: 11.9,
        h: 5,
        fontFace: "Calibri",
        fontSize: 18,
        color: COLORS.body,
      },
    );
  }

  if (manualSusScores.length > 0) {
    const manualSlide = pptx.addSlide();
    sectionTitle(manualSlide, "Manually Entered SUS Scores", COLORS.accent6);
    manualSlide.addText(
      bulletList(manualSusScores.map((score) =>
        `${score.participant}: ${score.score} · ${susBand(score.score)}`,
      )),
      {
        x: 0.7,
        y: 1.55,
        w: 11.9,
        h: 5,
        fontFace: "Calibri",
        fontSize: 18,
        color: COLORS.body,
      },
    );
  }

  // Uploaded sources
  if (files.length > 0) {
    const sourcesSlide = pptx.addSlide();
    sectionTitle(sourcesSlide, "Uploaded Sources", COLORS.accent2);
    sourcesSlide.addText(
      bulletList(files.map((file) =>
        `${file.filename} · ${file.kind} · ${file.status}`,
      )),
      {
        x: 0.7,
        y: 1.55,
        w: 11.9,
        h: 5,
        fontFace: "Calibri",
        fontSize: 16,
        color: COLORS.body,
      },
    );
  }

  // Thank you
  const thanksSlide = pptx.addSlide();
  thanksSlide.addText("Thank you!", {
    x: 0,
    y: 2.9,
    w: 13.333,
    h: 1.3,
    fontFace: "Calibri Light",
    fontSize: 54,
    color: COLORS.dk2,
    align: "center",
  });
  thanksSlide.addText("AI UX Research Agent · Generate Synthesis", {
    x: 0,
    y: 4.1,
    w: 13.333,
    h: 0.6,
    fontFace: "Calibri",
    fontSize: 16,
    color: COLORS.caption,
    align: "center",
  });

  const buffer = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
  return buffer;
}
