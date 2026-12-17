import type { AnalysisIssue, ReportClassification } from "./types";

const CLASSIFICATIONS: ReportClassification[] = [
  "Workflow interaction",
  "Information architecture",
  "Mental model",
  "Business logic issue",
  "Good",
];

export function normalizeIssueReports(value: unknown): AnalysisIssue[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const report = item as Record<string, unknown>;
    if (typeof report.title !== "string" || typeof report.category !== "string") return [];
    const classification = CLASSIFICATIONS.includes(
      report.classification as ReportClassification,
    )
      ? (report.classification as ReportClassification)
      : report.category.toLowerCase() === "good" ||
          report.category.toLowerCase() === "what worked"
        ? "Good"
        : "Workflow interaction";
    const quotes = Array.isArray(report.quotes)
      ? report.quotes.flatMap((quote) => {
          if (!quote || typeof quote !== "object") return [];
          const item = quote as Record<string, unknown>;
          return typeof item.text === "string" && typeof item.participant === "string"
            ? [{ text: item.text, participant: item.participant }]
            : [];
        })
      : [];
    const stringArray = (field: unknown) =>
      Array.isArray(field)
        ? field.filter((value): value is string => typeof value === "string")
        : [];
    return [{
      category: report.category,
      classification,
      title: report.title,
      participantLabels: stringArray(report.participantLabels),
      observations: stringArray(report.observations),
      quotes,
      recommendations: stringArray(report.recommendations),
    }];
  });
}
