import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import Link from "next/link";
import { downloadBlob } from "@/lib/blobs";
import {
  getAnalysis,
  getManualSusEntries,
  getManualSusScores,
  getStudySetup,
  getHypothesisTasks,
  getScores,
} from "@/lib/store";
import { loadParticipantsAndFiles } from "@/lib/participants";
import type { AnalysisResult, CategorizedFindings } from "@/lib/types";
import { JourneyDiagram } from "@/components/JourneyDiagram";
import { SeqMatrix } from "@/components/SeqMatrix";
import { SusScale } from "@/components/SusScale";
import { SystemScoreScale } from "@/components/SystemScoreScale";
import { IssueReportCard } from "@/components/IssueReportCard";
import { DownloadInsightsPdfButton } from "@/components/DownloadInsightsPdfButton";
import { ParticipantSessionHighlights } from "@/components/ParticipantSessionHighlights";
import { StudyHeader } from "@/components/StudyHeader";
import { ManualResearchReport } from "@/components/ManualResearchReport";
import { ManualSusEntry } from "@/components/ManualSusEntry";
import { susBand } from "@/lib/sus";
import { participantCountFromSessions, participantCountFromTables } from "@/lib/studyHeader";
import {
  parseSeqScoresFromTables,
  parseSystemSusScoresFromTables,
  parseXlsxToText,
} from "@/lib/tables";
import type { ResearchFile } from "@/lib/types";

export const dynamic = "force-dynamic";

const EMPTY_CATEGORIZED: CategorizedFindings = {
  workflowInteraction: { good: [], bad: [] },
  visualDesign: { good: [], bad: [] },
  mentalModel: { good: [], bad: [] },
};

const SAMPLE_ANALYSIS: AnalysisResult = {
  themes: [
    { label: "Navigation Issues", percentage: 62 },
    { label: "Onboarding Complexity", percentage: 48 },
    { label: "Lack of Status Visibility", percentage: 41 },
  ],
  painPoints: [
    "Users don't know what happens after submitting an application.",
    "Users are unsure whether their documents were successfully uploaded.",
  ],
  findingsSummary:
    "Across sample sessions, participants generally completed the onboarding flow but stumbled on document upload confirmation and understanding next steps after submission.",
  categorized: {
    workflowInteraction: {
      good: ["Primary navigation was easy to find."],
      bad: ["Users lost their place after being interrupted mid-flow."],
    },
    visualDesign: {
      good: ["Form fields were visually distinct and easy to scan."],
      bad: ["No visible loading state during file upload."],
    },
    mentalModel: {
      good: ["Users correctly understood the account-opening goal."],
      bad: ['"Reference number" field wording confused most participants.'],
    },
  },
  generatedAt: new Date().toISOString(),
};

async function scoreTableText(file: ResearchFile): Promise<string | null> {
  const cachedText = file.tableText;
  if (
    !cachedText?.includes("[object Object]") ||
    !file.filename.toLowerCase().endsWith(".xlsx") ||
    !file.blobPathname
  ) {
    return cachedText;
  }

  const local = await downloadBlob(file.blobPathname);
  try {
    const data = await readFile(local);
    return parseXlsxToText(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer,
    );
  } finally {
    await rm(path.dirname(local), { recursive: true, force: true });
  }
}

export default async function InsightsPage() {
  const [realAnalysis, study, hypothesisTasks, scores, manualSusEntries, manualSusScores, { participants, files }] = await Promise.all([
    getAnalysis(),
    getStudySetup(),
    getHypothesisTasks(),
    getScores(),
    getManualSusEntries(),
    getManualSusScores(),
    loadParticipantsAndFiles(),
  ]);

  const hasManualWorkbookReport = files.some(
    (file) => file.filename.toLowerCase() === "sdis nsg_ ut1 notetaking scrab.xlsx",
  );
  const showAiSections = !hasManualWorkbookReport || Boolean(realAnalysis);
  const analysis = realAnalysis ?? SAMPLE_ANALYSIS;
  const categorized = analysis.categorized ?? EMPTY_CATEGORIZED;
  const categoryFindings = [
    ["Workflow & Interaction", categorized.workflowInteraction],
    ["Visual Design & Interaction", categorized.visualDesign],
    ["Mental Model", categorized.mentalModel],
  ] as const;
  const fallbackIssueReports = [
    ...analysis.painPoints.map((title) => ({
      category: "Finding",
      classification: "Workflow interaction" as const,
      title,
      participantLabels: [],
      observations: [],
      quotes: [],
      recommendations: [],
    })),
    ...categoryFindings.flatMap(([category, findings]) =>
      (findings?.bad ?? []).map((title) => ({
        category,
        classification: "Workflow interaction" as const,
        title,
        participantLabels: [],
        observations: [],
        quotes: [],
        recommendations: [],
      })),
    ),
  ].filter(
    (issue, index, findings) =>
      findings.findIndex(
        (candidate) =>
          candidate.title.trim().toLowerCase() === issue.title.trim().toLowerCase(),
      ) === index,
  );
  const issueReports =
    analysis.issueReports?.length ? analysis.issueReports : fallbackIssueReports;
  const findingsSummary = analysis.findingsSummary ?? "";
  const interviewCount = participantCountFromSessions(files);
  const tableFiles = files.filter((file) => file.kind === "table");
  const scoreTableTexts = await Promise.all(tableFiles.map(scoreTableText));
  const hasPublicSiteSessionWorkbook = scoreTableTexts.some(
    (text, index) =>
      text !== null &&
      /Public Facing Website/i.test(text) &&
      /--- Sheet:\s*Session\s+1\s*---/i.test(text) &&
      /copy of sdis nsg pfs[_ ] ut notetaking\.xlsx/i.test(tableFiles[index]?.filename ?? ""),
  );
  const hasUnreportedTableFile = tableFiles.some(
    (file) =>
      file.filename.toLowerCase() !== "sdis nsg_ ut1 notetaking scrab.xlsx" &&
      !(
        hasPublicSiteSessionWorkbook &&
        /copy of sdis nsg pfs[_ ] ut notetaking\.xlsx/i.test(file.filename)
      ),
  );
  const isSample = !realAnalysis && files.length === 0;
  const taskScores = [
    ...parseSeqScoresFromTables(
      tableFiles.map((file, index) => ({ filename: file.filename, text: scoreTableTexts[index] })),
    ),
    ...scores.taskScores,
  ];
  const systemSusScores = parseSystemSusScoresFromTables(
    scoreTableTexts,
  );
  const uploadedParticipantCount = Math.max(
    interviewCount,
    participantCountFromTables(files.filter((file) => file.kind === "table").map((file) => file.tableText)),
  );
  const sessionParticipantIds = new Set(
    files
      .filter(
        (file) =>
          file.status === "ready" &&
          file.kind !== "table" &&
          file.participantId !== null &&
          file.participantId !== "study",
      )
      .map((file) => file.participantId),
  );
  const sessionParticipantLabels = participants
    .filter((participant) => sessionParticipantIds.has(participant.id))
    .map((participant) => participant.label);
  const manualSusParticipantOptions = Array.from(
    { length: uploadedParticipantCount },
    (_, index) => sessionParticipantLabels[index] ?? `Participant ${index + 1}`,
  );
  const overallSus =
    scores.susScores.length > 0
      ? Math.round(
          scores.susScores.reduce((sum, s) => sum + s.score, 0) /
            scores.susScores.length,
        )
      : null;
  return (
    <main id="insights-report" className="print-report mx-auto max-w-5xl px-8 py-10">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-semibold text-navy-950">Insights</h1>
        {isSample && (
          <span className="rounded-full bg-orange-soft px-3 py-1 text-xs font-medium text-orange">
            Sample data
          </span>
        )}
      </div>
      <div className="report-actions mt-4 flex flex-wrap items-center gap-3">
        <DownloadInsightsPdfButton />
        <span className="text-xs text-navy-600">Downloads directly to your device.</span>
      </div>
      {isSample && (
        <p className="mt-1 text-sm text-navy-600">
          These are example insights.{" "}
          <Link href="/upload" className="font-medium text-blue hover:underline">
            Upload your research
          </Link>{" "}
          to generate real ones.
        </p>
      )}
      {!realAnalysis && hasManualWorkbookReport && (
        <p className="mt-1 text-sm text-navy-600">
          The workbook report below is a manual synthesis. Configure Azure OpenAI in the server
          environment to generate AI findings and ask follow-up questions.
        </p>
      )}

      <div className="mt-6 space-y-5">
        {!realAnalysis &&
          !hasManualWorkbookReport &&
          files.some((file) => file.status === "ready" && file.kind !== "table") && (
            <section className="rounded-xl border border-blue/20 bg-white p-6 shadow-sm">
              <h2 className="text-sm font-bold text-navy-950">AI insights haven&apos;t been generated yet</h2>
              <p className="mt-2 text-sm text-navy-600">
                Your uploaded session files are ready. Run analysis to generate themes and issue reports.
                Azure OpenAI must be configured for this step.
              </p>
              <Link
                href="/analysis"
                className="mt-4 inline-flex items-center justify-center rounded-lg bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark"
              >
                Run analysis
              </Link>
            </section>
          )}
        {hasManualWorkbookReport && !realAnalysis && <ManualResearchReport />}
        {hasUnreportedTableFile &&
          !realAnalysis && (
            <section className="rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
                Issue reports
              </h2>
              <p className="mt-3 text-sm text-navy-600">
                Workbook issue reports use the same participant-evidence template. Run analysis to
                generate findings for the uploaded workbook.
              </p>
              <Link
                href="/analysis"
                className="mt-3 inline-flex font-medium text-blue hover:underline"
              >
                Run analysis
              </Link>
            </section>
          )}
        <section className="rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
            Overview
          </h2>
          <StudyHeader
            study={study}
            participants={participants}
            hypothesisTasks={hypothesisTasks}
            uploadedSessionCount={uploadedParticipantCount}
          />
        </section>

        <section className="rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
            Participants
          </h2>
          <p className="mt-3 text-2xl font-semibold text-navy-950">{uploadedParticipantCount}</p>
          <p className="text-sm text-navy-600">
            participant{uploadedParticipantCount === 1 ? "" : "s"} represented in uploaded files
          </p>
        </section>

        {hasPublicSiteSessionWorkbook && !realAnalysis && <ParticipantSessionHighlights />}

        {showAiSections && (
          <>
        <section className="rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
            Journey Tested
          </h2>
          {hypothesisTasks.length > 0 || taskScores.length > 0 ? (
            <div className="mt-4">
              <JourneyDiagram tasks={hypothesisTasks} taskScores={taskScores} />
            </div>
          ) : (
            <p className="mt-4 text-sm text-navy-600">
              No hypothesis/task doc yet.{" "}
              <Link href="/upload" className="font-medium text-blue hover:underline">
                Upload one
              </Link>{" "}
              to see the journey diagram.
            </p>
          )}
        </section>

        {(realAnalysis || isSample) && <section className="rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
            Findings
          </h2>
          <p className="mt-4 text-sm text-navy-950">{findingsSummary}</p>
          <div className="mt-5 space-y-4">
            {issueReports.map((issue, index) => {
              const participantLabels = Array.from(new Set(issue.participantLabels));
              const totalParticipants = Math.max(
                uploadedParticipantCount,
                analysis.participantLabels?.length ?? 0,
              );
              const participantCount =
                participantLabels.length > 0
                  ? `${participantLabels.length}/${Math.max(
                      participantLabels.length,
                      totalParticipants,
                    )} participants`
                  : null;
              return (
                <IssueReportCard
                  key={`${issue.category}-${issue.title}-${index}`}
                  category={issue.category}
                  classification={issue.classification}
                  participantCount={participantCount}
                  title={issue.title}
                  observations={issue.observations}
                  quotes={issue.quotes.map((quote) => ({
                    text: quote.text,
                    attribution: quote.participant,
                  }))}
                  recommendations={issue.recommendations}
                />
              );
            })}
          </div>
          {categoryFindings.some(([, findings]) => (findings?.good ?? []).length > 0) && (
            <section className="mt-6">
              <h3 className="text-sm font-bold text-navy-950">What worked</h3>
              <div className="mt-3 grid gap-4 md:grid-cols-3">
                {categoryFindings.map(([label, findings]) => (
                  <div key={label}>
                    <p className="text-xs font-semibold text-navy-600">{label}</p>
                    <ul className="mt-2 space-y-1.5">
                      {(findings?.good ?? []).map((point, i) => (
                        <li key={`${label}-${i}`} className="text-xs text-navy-600">
                          <span className="mr-1 text-mint">&#10003;</span>
                          {point}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}
        </section>}

        <section className="rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
            Scores
          </h2>
          {taskScores.length > 0 || overallSus !== null || systemSusScores.length > 0 ? (
            <div className="mt-4 space-y-8">
              {taskScores.length > 0 && (
                <div>
                  <p className="text-sm font-bold text-navy-950">
                    Task ratings (SEQ) by participant
                  </p>
                  <div className="mt-2">
                    <SeqMatrix tasks={hypothesisTasks} taskScores={taskScores} />
                  </div>
                </div>
              )}
              {systemSusScores.length > 0 && (
                <div>
                  <p className="text-sm font-bold text-navy-950">
                    UMUX-Lite comparison by system
                  </p>
                  <SystemScoreScale scores={systemSusScores} />
                </div>
              )}
              {overallSus !== null && (
                <div>
                  <p className="text-sm font-bold text-navy-950">System Usability Scale (SUS)</p>
                  <div className="mt-2">
                    <SusScale scores={scores.susScores} />
                  </div>
                  <p className="mt-6 text-xs font-semibold uppercase tracking-wide text-navy-600">
                    SUS per participant
                  </p>
                  <table className="mt-2 w-full max-w-md text-sm">
                    <tbody>
                      {scores.susScores.map((row) => (
                        <tr key={row.participant} className="border-b border-navy-950/5">
                          <td className="py-1.5 text-navy-950">{row.participant}</td>
                          <td className="py-1.5 text-right font-medium text-navy-950">
                            {row.score}
                          </td>
                          <td className="py-1.5 pl-3 text-right text-xs text-navy-600">
                            {susBand(row.score)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-4 text-sm text-navy-600">
              No SEQ or SUS scores were found in the interview recordings.
              Scores are read from each session when you run analysis.
            </p>
          )}
          {!hasManualWorkbookReport && (
            <ManualSusEntry
              participantOptions={manualSusParticipantOptions}
              savedEntries={manualSusEntries}
              savedScores={manualSusScores}
            />
          )}
        </section>
          </>
        )}
      </div>

      <div className="report-actions mt-6 flex items-center gap-3">
        {(!hasManualWorkbookReport || realAnalysis) && <Link
          href="/ask"
          className="inline-flex items-center justify-center rounded-lg bg-orange px-4 py-2 text-sm font-medium text-white hover:bg-orange-soft hover:text-orange"
        >
          Ask the Agent
        </Link>}
        {(realAnalysis || hasManualWorkbookReport || files.length > 0) && (
          <a
            href="/api/export-deck"
            download="insights-deck.pptx"
            className="inline-flex items-center justify-center rounded-lg bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark"
          >
            Download PPT
          </a>
        )}
      </div>
    </main>
  );
}
