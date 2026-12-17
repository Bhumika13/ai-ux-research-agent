"use client";

import { ManualSusSummary } from "./ManualSusSummary";
import { IssueReportCard } from "./IssueReportCard";
import { DownloadInsightsPdfButton } from "./DownloadInsightsPdfButton";

const REPORT_FINDINGS = [
  {
    category: "Workflow & Interaction",
    classification: "Workflow interaction" as const,
    participantCount: "2/5 sessions",
    title:
      "Participants do not consistently recognize that indicating interest comes before managing blackout dates.",
    observations: [
      "Participants 1 and 2 looked for an action or blackout dates before understanding that they first had to indicate interest.",
    ],
    quotes: [
      {
        text: "First step should be clearer that I must indicate an interest first before we move on.",
        attribution: "Participant 2",
      },
    ],
    recommendations: [
      "Show the required sequence: indicate participation, manage blackout dates, then complete school entries for each relevant division.",
      "Use plain-language labels and examples for School Entries and indicate interest.",
      "Explain how junior/senior or division labels map to primary/secondary schools.",
    ],
  },
  {
    category: "Workflow & Interaction",
    classification: "Workflow interaction" as const,
    participantCount: "2/5 sessions",
    title: "After submission, participants are unsure which parts they can edit and how.",
    observations: [
      "Participants 2 and 3 were unsure how to edit after submission: one tried a non-clickable registration ID, and the other said they could not edit their interest.",
    ],
    quotes: [],
    recommendations: [
      "Make Edit interest and Edit school entry distinct, with clear statuses and an explanation of what each change affects.",
      "Show separate status for interest, blackout dates, and each division entry.",
    ],
  },
  {
    category: "Workflow & Interaction",
    classification: "Workflow interaction" as const,
    participantCount: "1/5 sessions",
    title: "Participants may submit before finding the option to add all blackout dates.",
    observations: [
      "Participant 5 submitted after entering one date, then realized they wanted to add another.",
    ],
    quotes: [{ text: "I wanted to add another date.", attribution: "Participant 5" }],
    recommendations: [
      "Label the control Add another blackout date and show how many dates are allowed and entered.",
      "Clarify the blackout-date limit, exception process, and supported date-range entry.",
      "Add a review step and distinguish Next from Submit before final submission.",
    ],
  },
  {
    category: "Visual Design & Interaction",
    classification: "Workflow interaction" as const,
    participantCount: "3/5 sessions",
    title: "Participants overlook the next action or date-entry controls while scanning.",
    observations: [
      "Participants 2, 4, and 5 overlooked the next action or date-entry controls while scanning.",
    ],
    quotes: [],
    recommendations: [
      "Put the relevant next action beside each section and keep it visually distinct from informational content.",
      "Test the full workflow on mobile and make validation errors visible near the relevant controls.",
    ],
  },
  {
    category: "Visual Design & Interaction",
    classification: "Workflow interaction" as const,
    participantCount: "2/5 sessions",
    title: "Participants can miss the next step or date controls on long pages.",
    observations: [
      "Participants 1 and 4 needed to scroll to find the next step or date controls.",
    ],
    quotes: [],
    recommendations: [
      "Keep the next step and date-entry actions easy to locate throughout the page.",
      "Test the full workflow on mobile, especially action visibility on long pages.",
    ],
  },
  {
    category: "Mental Model",
    classification: "Mental model" as const,
    participantCount: "2/5 sessions",
    title: "Participants find the wording for sports categories confusing.",
    observations: [
      "Participants 1 and 4 described confusing wording or difficulty distinguishing match-based from event-based sports.",
    ],
    quotes: [
      {
        text: "I think its very confusing to differentiate the match based and event based sports.",
        attribution: "Participant 4",
      },
      {
        text: "Sometimes it's a bit. It's like a trick.",
        attribution: "Participant 1",
      },
    ],
    recommendations: [
      "Use plain-language labels and examples for match-based and event-based sports.",
    ],
  },
  {
    category: "Mental Model",
    classification: "Business logic issue" as const,
    participantCount: "3/5 sessions",
    title: "Participants have different expectations about submission and email notifications.",
    observations: [
      "Participant 2 wanted advance notice, Participant 3 noticed the principal would receive an email after an edit, and Participant 4 considered acknowledgements standard.",
    ],
    quotes: [
      {
        text: "Oh so my principal will get another email once i edit.",
        attribution: "Participant 3",
      },
    ],
    recommendations: [
      "Explain draft behavior, submission, recipients, and principal email notifications before final submission.",
      "Show the recipient and notification consequence before users commit.",
      "Validate the desired approval and notification workflow with stakeholders before changing who receives emails.",
    ],
  },
  {
    category: "Mental Model",
    classification: "Business logic issue" as const,
    participantCount: "1/5 sessions",
    title: "Participants question what a negative participation response means and why it is needed.",
    observations: [
      "Participant 4 questioned what a negative participation response meant and why it was needed.",
    ],
    quotes: [],
    recommendations: [
      "Explain why a response is required even when a school is not participating.",
    ],
  },
  {
    category: "What worked",
    classification: "Good" as const,
    participantCount: "1/5 sessions",
    title: "The blackout-date entry felt familiar and straightforward once understood.",
    observations: [
      "Participant 4 understood that blackout dates could be adjusted or removed.",
      "Participant 4 understood that dates could still be edited before the deadline.",
    ],
    quotes: [],
    recommendations: [
      "Keep date editing and removal available before the deadline, and make those actions easy to identify.",
    ],
  },
  {
    category: "What worked",
    classification: "Good" as const,
    participantCount: "1/5 sessions",
    title: "A visible color change helped confirm a selection.",
    observations: ["Participant 1 said the color change after selection helped provide feedback."],
    quotes: [],
    recommendations: ["Preserve clear visual feedback when users select an option."],
  },
  {
    category: "What worked",
    classification: "Good" as const,
    participantCount: "1/5 sessions",
    title: "The submitted-date table was understandable.",
    observations: ["Participant 4 understood the visible submitted-date table."],
    quotes: [],
    recommendations: ["Keep submitted dates visible in a clear, scannable summary."],
  },
  {
    category: "What worked",
    classification: "Good" as const,
    participantCount: "2/5 sessions",
    title: "Some participants understood the participation requirement and blackout-date limit.",
    observations: [
      "After reading the explanatory content, Participant 1 understood that indicating interest was compulsory.",
      "Participant 5 considered the three-date limit acceptable; Participant 4 understood that dates could be changed before the deadline.",
    ],
    quotes: [],
    recommendations: [
      "Keep concise explanations near the relevant steps and make the date limit and edit deadline explicit.",
    ],
  },
];

export function ManualResearchReport() {
  return (
    <article id="manual-research-report" className="mt-6 rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-navy-600">
            Manual synthesis · no AI key required
          </p>
          <h2 className="mt-2 text-xl font-semibold text-navy-950">
            SDIS School Entries and Blackout Dates
          </h2>
          <p className="mt-1 text-sm text-navy-600">
            Based on five participant worksheets in the uploaded study workbook · 15–22 May 2026
          </p>
        </div>
        <div className="report-actions flex flex-wrap gap-2">
          <DownloadInsightsPdfButton
            targetId="manual-research-report"
            filename="sdis-usability-research-report.pdf"
          />
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center justify-center rounded-lg bg-blue px-3 py-2 text-sm font-medium text-white hover:bg-blue-dark"
          >
            Print / Save as PDF
          </button>
        </div>
      </div>

      <p className="mt-5 text-sm leading-6 text-navy-950">
        Participants did not share a consistent mental model of how to move from indicating interest
        to managing blackout dates and submitting school entries. Unfamiliar terms, competing
        actions, and unclear edit and submission states made the workflow hard to learn. Once
        participants understood the blackout-date form, some found the entry itself straightforward,
        but the surrounding workflow and consequences of submission remained unclear.
      </p>

      <section className="mt-6">
        <h3 className="text-sm font-bold text-navy-950">Issue and strength reports</h3>
        <div className="mt-3 space-y-4">
          {REPORT_FINDINGS.map((finding) => (
            <IssueReportCard key={finding.title} {...finding} />
          ))}
        </div>
      </section>

      <ManualSusSummary />

      <p className="mt-6 border-t border-navy-950/10 pt-4 text-xs leading-5 text-navy-600">
        This is a manual synthesis of the uploaded workbook, not an AI-generated analysis. Findings
        are qualitative observations from five moderated sessions; theme counts are not prevalence
        estimates.
      </p>
    </article>
  );
}
