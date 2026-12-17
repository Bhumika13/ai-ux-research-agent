import { describe, expect, it } from "vitest";
import {
  parseCsvToText,
  parseSeqScoresFromTables,
  parseStandardSusScoresFromTables,
  parseSystemSusScoresFromTables,
} from "./tables";

describe("parseCsvToText", () => {
  it("turns rows into pipe-separated lines and drops blank lines", () => {
    expect(parseCsvToText("q,a\r\n\r\nEasy?,Yes\n")).toBe("q | a\nEasy? | Yes");
  });

  it("preserves commas, escaped quotes, and embedded newlines inside CSV cells", () => {
    expect(parseCsvToText('\uFEFFSession,Task,SEQ Score\r\n1,"Task A, finding results","5-6"\r\n2,"Task ""B""",7'))
      .toBe('Session | Task | SEQ Score\n1 | Task A, finding results | 5-6\n2 | Task "B" | 7');
  });
});

describe("parseSeqScoresFromTables", () => {
  it("extracts per-session ratings for the task preceding each SEQ question", () => {
    const text = [
      "--- Sheet: Session 1 ---",
      " | Task 1: Landing page",
      " | Task 2A: Finding Results",
      " | SEQ: Finding past result",
      "Overall, how difficult or easy was this task?",
      "(From 1 to 7, with 1 being very difficult, and 7 being very easy) | 7 very easy",
      " | Task 2B: Finding Upcoming Match",
      " | SEQ: Finding Upcoming Match",
      "(From 1 to 7, with 1 being very difficult, and 7 being very easy) | Quite easy; would put 7",
      " | Task 3: Finding Sport Microsite",
      " | SEQ: Finding Updates for your Sport",
      "(From 1 to 7, with 1 being very difficult, and 7 being very easy) | - 7",
      "- easy to navigate",
      " | Closing + SUS",
      "--- Sheet: Session 2 ---",
      " | Task 1: Landing page",
      " | Task 2A: Finding Results",
      " | SEQ: Finding past result",
      "(From 1 to 7, with 1 being very difficult, and 7 being very easy) | I guess a 6.",
      "First of all, still need to filter.",
      " | Task 2B: Finding Upcoming Match",
      " | SEQ: Finding Upcoming Match",
      "(From 1 to 7, with 1 being very difficult, and 7 being very easy) | 5-6. Reason given",
      " | Task 3: Finding Sport Microsite",
      " | SEQ: Finding Updates for your Sport",
      "(From 1 to 7, with 1 being very difficult, and 7 being very easy) | The task was easier.",
      "- 6. Not difficult",
      " | Closing + SUS",
    ].join("\n");

    expect(parseSeqScoresFromTables([text])).toEqual([
      { participant: "Session 1", task: "Task 1: Landing page", seq: null, success: null },
      { participant: "Session 1", task: "Task 2A: Finding Results", seq: 7, success: null },
      { participant: "Session 1", task: "Task 2B: Finding Upcoming Match", seq: 7, success: null },
      { participant: "Session 1", task: "Task 3: Finding Sport Microsite", seq: 7, success: null },
      { participant: "Session 2", task: "Task 1: Landing page", seq: null, success: null },
      { participant: "Session 2", task: "Task 2A: Finding Results", seq: 6, success: null },
      { participant: "Session 2", task: "Task 2B: Finding Upcoming Match", seq: 5.5, seqLabel: "5-6", success: null },
      { participant: "Session 2", task: "Task 3: Finding Sport Microsite", seq: 6, success: null },
    ]);
  });

  it("reads structured task and SEQ rows from CSV-style exports", () => {
    const text = parseCsvToText([
      "Session,Task,SEQ Score,Success",
      'P1,"Task A, finding results",5-6,Yes',
      'P2,"Task A, finding results",7,No',
      'P3,"Task B, no rating yet",,',
    ].join("\n"));
    expect(parseSeqScoresFromTables([text])).toEqual([
      { participant: "P1", task: "Task A, finding results", seq: 5.5, seqLabel: "5-6", success: true },
      { participant: "P2", task: "Task A, finding results", seq: 7, success: false },
      { participant: "P3", task: "Task B, no rating yet", seq: null, success: null },
    ]);
  });

  it("keeps session labels distinct when multiple uploaded workbooks have the same session tabs", () => {
    const first = [
      "--- Sheet: Session 1 ---",
      " | Task 1: Search",
      " | SEQ: Search",
      "(From 1 to 7, with 1 being very difficult, and 7 being very easy) | 6",
    ].join("\n");
    const second = first.replace("6", "4");
    expect(parseSeqScoresFromTables([
      { filename: "Study A.xlsx", text: first },
      { filename: "Study B.xlsx", text: second },
    ])).toEqual([
      { participant: "Study A · Session 1", task: "Task 1: Search", seq: 6, success: null },
      { participant: "Study B · Session 1", task: "Task 1: Search", seq: 4, success: null },
    ]);
  });
});

describe("parseSystemSusScoresFromTables", () => {
  it("uses workbook average scores and labels old and new systems", () => {
    const text = [
      "--- Sheet: SUS calculation ---",
      "SUS (NIS) | SUS (NIS) | SUS (NIS) | SUS (NIS) | SUS (NIS) |  | SUS (SDIS) | SUS (SDIS) | SUS (SDIS) | SUS (SDIS) | SUS (SDIS)",
      "Qn | Score | X | Y | Overall SUS Score |  | Qn | Score | X | Y | Overall SUS Score",
      "1 | 5 | 15 | 18 | 82.5 |  | 1 | 4 | 18 | 20 | 95",
      "--- Sheet: SUS Calc ---",
      "SUS | SUS | SUS | SUS",
      "Qn | Score | Standardized | Overall SUS Score",
      "1 | 6 | 5 | 75",
      "Average NIS | 64.575",
      "Average SDIS | 86.66",
    ].join("\n");

    expect(parseSystemSusScoresFromTables([text])).toEqual([
      { system: "old", measure: "UMUX-Lite", score: 64.6, sessions: [] },
      { system: "new", measure: "UMUX-Lite", score: 86.7, sessions: [] },
    ]);
    expect(parseStandardSusScoresFromTables([text])).toEqual([
      {
        system: "old",
        measure: "SUS",
        score: 82.5,
        sessions: [{ participant: "Workbook 1", score: 82.5 }],
      },
      {
        system: "new",
        measure: "SUS",
        score: 95,
        sessions: [{ participant: "Workbook 1", score: 95 }],
      },
    ]);
  });

  it("averages standard SUS calculator scores across workbooks without using UMUX-Lite sheets", () => {
    const workbook = (oldScore: number, newScore: number) => [
      "--- Sheet: SUS calculation ---",
      "SUS (NIS) | SUS (NIS) | SUS (NIS) | SUS (NIS) | SUS (NIS) |  | SUS (SDIS) | SUS (SDIS) | SUS (SDIS) | SUS (SDIS) | SUS (SDIS)",
      "Qn | Score | X | Y | Overall SUS Score |  | Qn | Score | X | Y | Overall SUS Score",
      `1 | 5 | 15 | 18 | ${oldScore} |  | 1 | 4 | 18 | 20 | ${newScore}`,
      "--- Sheet: SUS Calc ---",
      "Average NIS | 99",
      "Average SDIS | 99",
    ].join("\n");

    expect(parseStandardSusScoresFromTables([workbook(82.5, 95), workbook(50, 60)])).toEqual([
      {
        system: "old",
        measure: "SUS",
        score: 66.3,
        sessions: [
          { participant: "Workbook 1", score: 82.5 },
          { participant: "Workbook 2", score: 50 },
        ],
      },
      {
        system: "new",
        measure: "SUS",
        score: 77.5,
        sessions: [
          { participant: "Workbook 1", score: 95 },
          { participant: "Workbook 2", score: 60 },
        ],
      },
    ]);
  });

  it("falls back to the tagged overall scores when there are no average rows", () => {
    const text = [
      "--- Sheet: SUS calculation ---",
      "SUS (Form Sg) | SUS (Form Sg) | SUS (Form Sg) | SUS (Form Sg) | SUS (Form Sg) |  | SUS (SDIS) | SUS (SDIS) | SUS (SDIS) | SUS (SDIS) | SUS (SDIS)",
      "Qn | Score | X | Y | Overall SUS Score |  | Qn | Score | X | Y | Overall SUS Score",
      "1 | 6 | 1 | 19 | 50 |  | 1 | 4 | 13 | 11 | 60",
    ].join("\n");

    expect(parseSystemSusScoresFromTables([text])).toEqual([
      { system: "old", measure: "SUS", score: 50, sessions: [] },
      { system: "new", measure: "SUS", score: 60, sessions: [] },
    ]);
  });

  it("calculates averages from every labeled session score and excludes NA", () => {
    const text = [
      "--- Sheet: Session 1 ---",
      " | UMUX Lite (NIS) | 58.3",
      " | UMUX Lite (SDIS) | 100",
      "--- Sheet: Session 2 ---",
      " | UMUX Lite (NIS) | 50",
      " | UMUX Lite (SDIS) | 83.3",
      "--- Sheet: Session 3 ---",
      " | UMUX Lite (NIS) | NA",
      " | UMUX Lite (SDIS) | 66.7",
      "--- Sheet: Session 4 ---",
      " | UMUX Lite (NIS) | 75",
      " | UMUX Lite (SDIS) | 83.3",
      "--- Sheet: Session 5 ---",
      " | UMUX Lite (NIS) | 75",
      " | UMUX Lite (SDIS) | 100",
      "--- Sheet: SUS Calc ---",
      "Average NIS | 99",
      "Average SDIS | 99",
    ].join("\n");

    expect(parseSystemSusScoresFromTables([text])).toEqual([
      {
        system: "old",
        measure: "UMUX-Lite",
        score: 64.6,
        sessions: [
          { participant: "Session 1", score: 58.3 },
          { participant: "Session 2", score: 50 },
          { participant: "Session 4", score: 75 },
          { participant: "Session 5", score: 75 },
        ],
      },
      {
        system: "new",
        measure: "UMUX-Lite",
        score: 86.7,
        sessions: [
          { participant: "Session 1", score: 100 },
          { participant: "Session 2", score: 83.3 },
          { participant: "Session 3", score: 66.7 },
          { participant: "Session 4", score: 83.3 },
          { participant: "Session 5", score: 100 },
        ],
      },
    ]);
  });

  it("reads per-session old and new UMUX-Lite scores from CSV columns", () => {
    const text = parseCsvToText([
      "Session,UMUX Lite NIS,UMUX Lite SDIS",
      "Session 1,58.3,100",
      "Session 2,50,83.3",
      "Session 3,NA,66.7",
    ].join("\n"));

    expect(parseSystemSusScoresFromTables([text])).toEqual([
      {
        system: "old",
        measure: "UMUX-Lite",
        score: 54.2,
        sessions: [
          { participant: "Session 1", score: 58.3 },
          { participant: "Session 2", score: 50 },
        ],
      },
      {
        system: "new",
        measure: "UMUX-Lite",
        score: 83.3,
        sessions: [
          { participant: "Session 1", score: 100 },
          { participant: "Session 2", score: 83.3 },
          { participant: "Session 3", score: 66.7 },
        ],
      },
    ]);
  });

  it("averages old and new SUS columns from a CSV export", () => {
    const text = parseCsvToText([
      "Participant,NIS SUS,SDIS SUS",
      "Session 1,82.5,95",
      "Session 2,75,85",
    ].join("\n"));
    expect(parseSystemSusScoresFromTables([text])).toEqual([
      {
        system: "old",
        measure: "SUS",
        score: 78.8,
        sessions: [
          { participant: "Session 1", score: 82.5 },
          { participant: "Session 2", score: 75 },
        ],
      },
      {
        system: "new",
        measure: "SUS",
        score: 90,
        sessions: [
          { participant: "Session 1", score: 95 },
          { participant: "Session 2", score: 85 },
        ],
      },
    ]);
  });
});
