import type { Methodology, StudySetup } from "./types";

export const METHODOLOGY_LABELS: Record<Methodology, string> = {
  "usability-test": "Usability test",
  "user-interview": "User interview",
  "contextual-inquiry": "Contextual inquiry",
  "diary-study": "Diary study",
  survey: "Survey",
  other: "Other",
};

export const EMPTY_STUDY: StudySetup = { startDate: null, endDate: null, methodology: null, methodologyOther: "" };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeStudySetup(input: unknown): StudySetup {
  const v = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const date = (d: unknown) => (typeof d === "string" && ISO_DATE.test(d) ? d : null);
  const methodology =
    typeof v.methodology === "string" && v.methodology in METHODOLOGY_LABELS ? (v.methodology as Methodology) : null;
  return {
    startDate: date(v.startDate),
    endDate: date(v.endDate),
    methodology,
    methodologyOther: typeof v.methodologyOther === "string" ? v.methodologyOther.trim().slice(0, 100) : "",
  };
}

export function methodologyLabel(study: StudySetup): string | null {
  if (!study.methodology) return null;
  return study.methodology === "other" ? study.methodologyOther || "Other" : METHODOLOGY_LABELS[study.methodology];
}
