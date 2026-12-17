"use client";

import { SusScale } from "./SusScale";
import { DownloadInsightsPdfButton } from "./DownloadInsightsPdfButton";

const SCORES = [
  ["Participant 1", "80"],
  ["Participant 2", "77.5"],
  ["Participant 3", "57.5"],
  ["Participant 4", "55"],
  ["Participant 5", "50 or 57.5"],
] as const;

export function ManualSusSummary() {
  const scores = [
    { participant: "Participant 1", score: 80 },
    { participant: "Participant 2", score: 77.5 },
    { participant: "Participant 3", score: 57.5 },
    { participant: "Participant 4", score: 55 },
  ];

  return (
    <section className="mt-6 rounded-xl border border-blue/20 bg-white p-6 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-navy-600">
        From the uploaded study workbook
      </p>
      <h2 className="mt-2 text-lg font-semibold text-navy-950">
        System Usability Scale (SUS)
      </h2>
      <p className="mt-1 text-sm text-navy-600">
        Mean of four clearly labeled SDIS scores: <strong>67.5</strong>. This is directional for
        this five-participant study, not a population estimate.
      </p>
      <div className="mt-4">
        <SusScale scores={scores} />
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full max-w-xl text-left text-sm">
          <thead>
            <tr className="border-b border-navy-950/10 text-xs uppercase tracking-wide text-navy-600">
              <th scope="col" className="py-2 pr-4">Participant sheet</th>
              <th scope="col" className="py-2 text-right">SDIS SUS</th>
            </tr>
          </thead>
          <tbody>
            {SCORES.map(([participant, score]) => (
              <tr key={participant} className="border-b border-navy-950/5">
                <th scope="row" className="py-2 pr-4 font-medium text-navy-950">{participant}</th>
                <td className="py-2 text-right font-medium text-navy-950">{score}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs leading-5 text-navy-600">
        Participant 5&apos;s worksheet labels both 50 and 57.5 as SDIS SUS. That score is ambiguous
        and excluded from the mean.
      </p>
      <div className="report-actions mt-4 flex flex-wrap gap-3">
        <DownloadInsightsPdfButton />
        <a
          href="/insights#manual-research-report"
          className="inline-flex items-center justify-center rounded-lg bg-blue px-3 py-2 text-sm font-medium text-white hover:bg-blue-dark"
        >
          View full report / save as PDF
        </a>
      </div>
    </section>
  );
}

export function ManualSusPending() {
  return (
    <section className="mt-6 rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-navy-600">
        SUS questionnaire found
      </p>
      <h2 className="mt-2 text-lg font-semibold text-navy-950">
        No SUS scores recorded in this file yet
      </h2>
      <p className="mt-1 text-sm text-navy-600">
        The uploaded template contains a SUS section, but its score is blank. Upload the completed
        results workbook to display the participant scores and study average here.
      </p>
    </section>
  );
}
