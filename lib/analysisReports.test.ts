import { describe, expect, it } from "vitest";
import { normalizeIssueReports } from "./analysisReports";

describe("normalizeIssueReports", () => {
  it("keeps well-formed issue evidence and removes malformed items", () => {
    expect(
      normalizeIssueReports([
        {
          category: "Navigation",
          classification: "Information architecture",
          title: "Users miss the date filter.",
          participantLabels: ["Participant 1", "Participant 2", 3],
          observations: ["Two participants skipped the filter.", null],
          quotes: [
            { text: "I did not see it.", participant: "Participant 1" },
            { text: "Missing attribution" },
          ],
          recommendations: ["Make the filter easier to find.", false],
        },
        { category: "Incomplete" },
        null,
      ]),
    ).toEqual([
      {
        category: "Navigation",
        classification: "Information architecture",
        title: "Users miss the date filter.",
        participantLabels: ["Participant 1", "Participant 2"],
        observations: ["Two participants skipped the filter."],
        quotes: [{ text: "I did not see it.", participant: "Participant 1" }],
        recommendations: ["Make the filter easier to find."],
      },
    ]);
  });

  it("returns an empty list when reports are absent or not an array", () => {
    expect(normalizeIssueReports(undefined)).toEqual([]);
    expect(normalizeIssueReports({ title: "Not a list" })).toEqual([]);
  });
});
