import { beforeEach, describe, expect, it } from "vitest";
import { GET, POST } from "../app/api/scores/sus/route";
import { clearAll, getManualSusEntries, getScores } from "./store";

describe("POST /api/scores/sus", () => {
  beforeEach(async () => {
    await clearAll();
  });

  it("calculates and saves scores for all participants in one request", async () => {
    const response = await POST(
      new Request("http://localhost/api/scores/sus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entries: [
            { participant: "Participant 1", answers: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1] },
            { participant: "Participant 2", answers: [1, 5, 1, 5, 1, 5, 1, 5, 1, 5] },
          ],
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      scores: [
        { participant: "Participant 1", score: 100 },
        { participant: "Participant 2", score: 0 },
      ],
    });
    expect((await getScores()).susScores).toEqual([
      { participant: "Participant 1", score: 100 },
      { participant: "Participant 2", score: 0 },
    ]);
    expect(await getManualSusEntries()).toEqual([
      { participant: "Participant 1", answers: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1], score: 100 },
      { participant: "Participant 2", answers: [1, 5, 1, 5, 1, 5, 1, 5, 1, 5], score: 0 },
    ]);

    const saved = await GET();
    expect(await saved.json()).toEqual({ entries: await getManualSusEntries() });
  });

  it("updates saved answers and recalculates the participant score", async () => {
    const response = await POST(
      new Request("http://localhost/api/scores/sus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entries: [
            { participant: "Participant 1", answers: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1] },
            { participant: "Participant 2", answers: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1] },
          ],
        }),
      }),
    );
    expect(response.status).toBe(200);

    const updateResponse = await POST(
      new Request("http://localhost/api/scores/sus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entries: [
            { participant: "Participant 1", answers: [1, 5, 1, 5, 1, 5, 1, 5, 1, 5] },
          ],
        }),
      }),
    );

    expect(updateResponse.status).toBe(200);
    expect(await updateResponse.json()).toEqual({
      scores: [{ participant: "Participant 1", score: 0 }],
    });
    expect(await getManualSusEntries()).toEqual([
      { participant: "Participant 1", answers: [1, 5, 1, 5, 1, 5, 1, 5, 1, 5], score: 0 },
    ]);
    expect((await getScores()).susScores).toEqual([{ participant: "Participant 1", score: 0 }]);
  });

  it("rejects incomplete or invalid answers", async () => {
    const response = await POST(
      new Request("http://localhost/api/scores/sus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entries: [{ participant: "Participant 1", answers: [5, 4] }],
        }),
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "Answer all 10 questions for every participant using a rating from 1 to 5.",
    });
  });

  it("rejects duplicate participant names", async () => {
    const response = await POST(
      new Request("http://localhost/api/scores/sus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entries: [
            { participant: "Participant 1", answers: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1] },
            { participant: " participant 1 ", answers: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1] },
          ],
        }),
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "Participant names or IDs must be unique.",
    });
  });
});
