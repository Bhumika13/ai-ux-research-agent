import Link from "next/link";
import { durationFlags } from "@/lib/durations";
import { methodologyLabel } from "@/lib/study";
import { averageDuration, formatResearchPeriod, sessionSummary } from "@/lib/studyHeader";
import type { HypothesisTask, Participant, StudySetup } from "@/lib/types";

interface StudyHeaderProps {
  study: StudySetup | null;
  participants: Participant[];
  hypothesisTasks: HypothesisTask[];
  uploadedSessionCount?: number;
}

export function StudyHeader({ study, participants, hypothesisTasks, uploadedSessionCount = 0 }: StudyHeaderProps) {
  const period = study ? formatResearchPeriod(study.startDate, study.endDate) : null;
  const methodology = study ? methodologyLabel(study) : null;
  if (!period && !methodology) {
    return (
      <p className="mt-4 text-sm text-navy-600">
        No study details yet.{" "}
        <Link href="/upload#study" className="font-medium text-blue hover:underline">Add study details</Link>.
      </p>
    );
  }
  const avg = averageDuration(participants);
  const flags = durationFlags(participants);
  const items = [
    ["Research period", period ?? "—"],
    ["Methodology", methodology ?? "—"],
    ["Sessions", sessionSummary(participants, uploadedSessionCount)],
    ["Average session", avg !== null ? `${avg} min` : "—"],
  ];
  return (
    <>
      <div className="mt-4 grid grid-cols-4 gap-4 text-sm">
        {items.map(([label, value]) => (
          <div key={label}>
            <p className="text-navy-600">{label}</p>
            <p className="mt-1 font-medium text-navy-950">{value}</p>
          </div>
        ))}
      </div>
      {flags.size > 0 && (
        <ul className="mt-3 space-y-0.5 text-xs text-orange">
          {participants.filter((p) => flags.has(p.id)).map((p) => (
            <li key={p.id}>⚠ {p.label}: {p.durationMinutes} min — {flags.get(p.id)?.toLowerCase()}</li>
          ))}
        </ul>
      )}
      {hypothesisTasks.length > 0 && (
        <p className="mt-4 text-sm text-navy-600">
          Tested: {[...hypothesisTasks].sort((a, b) => a.order - b.order).map((t) => t.label).join(" → ")}
        </p>
      )}
    </>
  );
}
