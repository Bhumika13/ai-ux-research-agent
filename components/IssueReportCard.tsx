import type { ReportClassification } from "@/lib/types";

interface IssueReportCardProps {
  category: string;
  classification: ReportClassification;
  participantCount: string | null;
  title: string;
  observations: string[];
  quotes: { text: string; attribution: string }[];
  recommendations: string[];
}

export function IssueReportCard({
  category,
  classification,
  participantCount,
  title,
  observations,
  quotes,
  recommendations,
}: IssueReportCardProps) {
  const classificationStyle =
    classification === "Good"
      ? "bg-mint-soft text-navy-950"
      : classification === "Business logic issue"
        ? "bg-orange-soft text-navy-950"
        : "bg-blue-soft text-navy-950";

  return (
    <article className="issue-report-card rounded-xl border border-navy-950/10 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-3 py-1 text-[11px] font-semibold ${classificationStyle}`}>
            {classification}
          </span>
          <span className="text-xs font-medium text-navy-600">{category}</span>
        </div>
        <span className="text-xs font-medium text-navy-600">
          {participantCount
            ? `Observed in ${participantCount}`
            : "Participant count unavailable"}
        </span>
      </div>
      <h3 className="mt-3 text-base font-semibold leading-6 text-navy-950">{title}</h3>

      {observations.length > 0 && (
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-5 text-navy-600">
          {observations.map((observation) => (
            <li key={observation}>{observation}</li>
          ))}
        </ul>
      )}

      {quotes.length > 0 && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {quotes.map((quote) => (
            <blockquote
              key={`${quote.attribution}-${quote.text}`}
              className="rounded-lg bg-navy-950/[0.04] p-3 text-sm italic leading-5 text-navy-950"
            >
              “{quote.text}”
              <footer className="mt-1 text-xs not-italic text-navy-600">
                — {quote.attribution}
              </footer>
            </blockquote>
          ))}
        </div>
      )}

      {recommendations.length > 0 && (
        <div className="mt-3 rounded-lg bg-blue-soft p-3">
          <p className="text-xs font-semibold text-navy-950">Recommendation</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-5 text-navy-700">
            {recommendations.map((recommendation) => (
              <li key={recommendation}>{recommendation}</li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}
