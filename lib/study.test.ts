import { describe, expect, it } from "vitest";
import { methodologyLabel, normalizeStudySetup } from "./study";

describe("normalizeStudySetup", () => {
  it("keeps valid values and trims the other-methodology text", () => {
    expect(normalizeStudySetup({ startDate: "2026-10-01", endDate: "2026-10-10", methodology: "other", methodologyOther: "  Card sort  " }))
      .toEqual({ startDate: "2026-10-01", endDate: "2026-10-10", methodology: "other", methodologyOther: "Card sort" });
  });

  it("drops malformed dates and unknown methodologies", () => {
    expect(normalizeStudySetup({ startDate: "10/01/2026", endDate: 5, methodology: "focus-group" }))
      .toEqual({ startDate: null, endDate: null, methodology: null, methodologyOther: "" });
    expect(normalizeStudySetup(null)).toEqual({ startDate: null, endDate: null, methodology: null, methodologyOther: "" });
  });
});

describe("methodologyLabel", () => {
  it("returns the label, or the custom text for other", () => {
    expect(methodologyLabel({ startDate: null, endDate: null, methodology: "usability-test", methodologyOther: "" })).toBe("Usability test");
    expect(methodologyLabel({ startDate: null, endDate: null, methodology: "other", methodologyOther: "Card sort" })).toBe("Card sort");
    expect(methodologyLabel({ startDate: null, endDate: null, methodology: null, methodologyOther: "" })).toBeNull();
  });
});
