import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalysisResult, Participant, ResearchFile } from "./types";

type StoreModule = typeof import("./store");

const file = (id: string, uploadedAt: string): ResearchFile => ({
  id, filename: `${id}.txt`, kind: "transcript", sizeBytes: 1, blobPathname: `b/${id}`, participantId: null,
  status: "uploaded", error: null, statusChangedAt: uploadedAt, durationSec: null, segments: [],
  tableText: null, speakerRoles: {}, reviewed: false, uploadedAt,
});

const person = (id: string, label: string): Participant => ({
  id, label, mode: null, durationMinutes: null, durationSource: null,
});

// The same contract runs against the in-memory store and against the Turso
// code path on a local in-memory libSQL database (no network).
async function loadStore(backend: "memory" | "turso"): Promise<StoreModule> {
  vi.resetModules();
  if (backend === "turso") {
    vi.stubEnv("TURSO_DATABASE_URL", ":memory:");
    vi.stubEnv("TURSO_AUTH_TOKEN", "local-test");
  } else {
    vi.stubEnv("TURSO_DATABASE_URL", "");
    vi.stubEnv("TURSO_AUTH_TOKEN", "");
  }
  const store = await import("./store");
  vi.unstubAllEnvs();
  return store;
}

describe.each(["memory", "turso"] as const)("store (%s)", (backend) => {
  let store: StoreModule;

  beforeAll(async () => {
    store = await loadStore(backend);
  });

  beforeEach(async () => {
    await store.clearAll();
  });

  it("saves study setup", async () => {
    await store.setStudySetup({ startDate: "2026-10-01", endDate: null, methodology: "survey", methodologyOther: "" });
    expect((await store.getStudySetup())?.methodology).toBe("survey");
  });

  it("clears saved analysis so new workbook files can be analyzed", async () => {
    const analysis: AnalysisResult = {
      themes: [],
      painPoints: [],
      categorized: {
        workflowInteraction: { good: [], bad: [] },
        visualDesign: { good: [], bad: [] },
        mentalModel: { good: [], bad: [] },
      },
      findingsSummary: "Old report",
      generatedAt: "2026-10-09T10:00:00.000Z",
    };
    await store.setAnalysis(analysis);
    expect(await store.getAnalysis()).toEqual(analysis);
    await store.clearAnalysis();
    expect(await store.getAnalysis()).toBeNull();
  });

  it("stores participants individually and lists them by label number", async () => {
    await store.putParticipant(person("c", "P10"));
    await store.putParticipant(person("a", "P2"));
    await store.putParticipant(person("b", "P1"));
    expect((await store.getParticipants()).map((p) => p.label)).toEqual(["P1", "P2", "P10"]);

    await store.putParticipant({ ...person("a", "P2"), mode: "online" });
    expect((await store.getParticipant("a"))?.mode).toBe("online");
    expect(await store.getParticipants()).toHaveLength(3);

    await store.deleteParticipant("a");
    expect(await store.getParticipant("a")).toBeNull();
    expect((await store.getParticipants()).map((p) => p.id)).toEqual(["b", "c"]);
  });

  it("persists manual SUS scores and applies them over extracted scores for the same participant", async () => {
    await store.setScores({
      taskScores: [],
      susScores: [
        { participant: "Participant 1", score: 50 },
        { participant: "Participant 2", score: 75 },
      ],
    });

    await store.upsertManualSusScore({ participant: "Participant 1", score: 82.5 });

    expect((await store.getScores()).susScores).toEqual([
      { participant: "Participant 1", score: 82.5 },
      { participant: "Participant 2", score: 75 },
    ]);

    await store.setScores({ taskScores: [], susScores: [] });
    expect((await store.getScores()).susScores).toEqual([
      { participant: "Participant 1", score: 82.5 },
    ]);
  });

  it("stores manual SUS answers and clears them with the study", async () => {
    await store.upsertManualSusEntry({
      participant: "Participant 1",
      answers: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1],
      score: 100,
    });
    expect(await store.getManualSusEntries()).toEqual([
      {
        participant: "Participant 1",
        answers: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1],
        score: 100,
      },
    ]);
    await store.clearAll();
    expect(await store.getManualSusEntries()).toEqual([]);
  });

  it("keeps every participant when several are created at once", async () => {
    const labels = await Promise.all([1, 2, 3].map(() => store.allocateParticipantLabel()));
    await Promise.all(labels.map((label, i) => store.putParticipant(person(`p${i}`, label))));
    expect((await store.getParticipants()).map((p) => p.label)).toEqual(["P1", "P2", "P3"]);
  });

  it("never reuses a participant label and never lists the counter as a participant", async () => {
    expect(await store.allocateParticipantLabel()).toBe("P1");
    expect(await store.allocateParticipantLabel()).toBe("P2");
    expect(await store.getParticipants()).toEqual([]);
    await store.putParticipant(person("x", "P2"));
    await store.deleteParticipant("x");
    expect(await store.allocateParticipantLabel()).toBe("P3");
    expect(await store.getParticipants()).toEqual([]);
  });

  it("stores files individually and lists them by upload time", async () => {
    await store.putFile(file("b", "2026-10-09T11:00:00.000Z"));
    await store.putFile(file("a", "2026-10-09T10:00:00.000Z"));
    expect((await store.listFiles()).map((f) => f.id)).toEqual(["a", "b"]);
    await store.putFile({ ...file("a", "2026-10-09T10:00:00.000Z"), status: "ready" });
    expect((await store.getFile("a"))?.status).toBe("ready");
    await store.deleteFile("a");
    expect(await store.getFile("a")).toBeNull();
  });

  it("clears files and participants while preserving study setup", async () => {
    const setup = { startDate: "2026-10-01", endDate: "2026-10-10", methodology: "survey" as const, methodologyOther: "" };
    await store.setStudySetup(setup);
    await store.putParticipant(person("p1", "P1"));
    await store.putFile({ ...file("a", "2026-10-09T10:00:00.000Z"), participantId: "p1" });

    const removed = await store.clearFilesAndParticipants();

    expect(removed.map((item) => item.id)).toEqual(["a"]);
    expect(await store.listFiles()).toEqual([]);
    expect(await store.getParticipants()).toEqual([]);
    expect(await store.getStudySetup()).toEqual(setup);
  });

  it("changes only a file's participant, leaving every other field as stored", async () => {
    await store.putFile(file("a", "2026-10-09T10:00:00.000Z"));
    // Simulates processing finishing between the PATCH's read and its write.
    await store.putFile({ ...file("a", "2026-10-09T10:00:00.000Z"), status: "ready", reviewed: true });
    const updated = await store.setFileParticipant("a", "p1");
    expect(updated).toMatchObject({ id: "a", participantId: "p1", status: "ready", reviewed: true });
    expect(await store.getFile("a")).toEqual(updated);
    expect((await store.setFileParticipant("a", null))?.participantId).toBeNull();
    expect((await store.setFileParticipant("a", "study"))?.participantId).toBe("study");
    expect(await store.setFileParticipant("missing", "p1")).toBeNull();
    expect(await store.getFile("missing")).toBeNull();
  });

  it("merges only the given fields onto the stored file, and skips a deleted file", async () => {
    await store.putFile(file("a", "2026-10-09T10:00:00.000Z"));
    await store.setFileParticipant("a", "p1"); // assigned while "processing" ran
    const saved = await store.updateFileFields("a", {
      status: "ready",
      error: null,
      durationSec: 61.5,
      segments: [{ id: "a1", speaker: "Speaker 1", text: "it's \"quoted\"", startSec: 0 }],
      tableText: null,
      speakerRoles: { "Speaker 1": "participant" },
      reviewed: false,
    });
    expect(saved).toMatchObject({
      id: "a", participantId: "p1", status: "ready", durationSec: 61.5, filename: "a.txt",
      segments: [{ id: "a1", speaker: "Speaker 1", text: "it's \"quoted\"", startSec: 0 }],
      speakerRoles: { "Speaker 1": "participant" },
    });
    expect(await store.getFile("a")).toEqual(saved);

    await store.deleteFile("a");
    expect(await store.updateFileFields("a", { status: "failed" })).toBeNull();
    expect(await store.getFile("a")).toBeNull();
  });

  it("clearAll removes study, participants, counter, and files", async () => {
    await store.setStudySetup({ startDate: "2026-10-01", endDate: null, methodology: null, methodologyOther: "" });
    await store.putParticipant(person("p", await store.allocateParticipantLabel()));
    await store.putFile(file("a", "2026-10-09T10:00:00.000Z"));
    await store.clearAll();
    expect(await store.getStudySetup()).toBeNull();
    expect(await store.getParticipants()).toEqual([]);
    expect(await store.listFiles()).toEqual([]);
    expect(await store.allocateParticipantLabel()).toBe("P1");
  });
});

describe("store legacy migration (memory)", () => {
  it("migrates legacy documents into untagged files once", async () => {
    const store = await loadStore("memory");
    await store.clearAll();
    // Seed the legacy key the way old versions stored documents.
    (globalThis as unknown as { __researchStore: { documents: unknown[] } }).__researchStore.documents.push(
      { id: "d1", filename: "interview-1.txt", type: "interview", content: "P1: hi", uploadedAt: "2026-09-01T00:00:00.000Z" },
    );
    expect((await store.listFiles()).map((f) => [f.id, f.participantId])).toEqual([["d1", null]]);
    expect(await store.listFiles()).toHaveLength(1);
  });
});
