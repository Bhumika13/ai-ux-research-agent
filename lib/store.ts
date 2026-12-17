import { createClient } from "@libsql/client";
import { legacyDocumentToFile } from "./legacy";
import type {
  Document,
  AnalysisResult,
  ChatMessage,
  HypothesisTask,
  ManualSusEntry,
  SusScore,
  ScoresData,
  Participant,
  ResearchFile,
  StudySetup,
} from "./types";

interface Store {
  documents: Document[];
  analysis: AnalysisResult | null;
  chatHistory: ChatMessage[];
  hypothesisTasks: HypothesisTask[];
  scores: ScoresData;
  manualSusScores: Record<string, SusScore>;
  manualSusEntries: Record<string, ManualSusEntry>;
  study: StudySetup | null;
  participantsById: Record<string, Participant>;
  participantCounter: number;
  files: Record<string, ResearchFile>;
}

const DOCUMENTS_KEY = "research:documents";
const ANALYSIS_KEY = "research:analysis";
const CHAT_KEY = "research:chat";
const STUDY_METADATA_KEY = "research:study-metadata";
const HYPOTHESIS_TASKS_KEY = "research:hypothesis-tasks";
const SCORES_KEY = "research:scores";
const MANUAL_SUS_SCORE_PREFIX = "research:manual-sus-score:";
const MANUAL_SUS_ENTRY_PREFIX = "research:manual-sus-entry:";
const STUDY_KEY = "research:study";
// Written by an earlier build of this feature as one shared list; only
// deleted now (each participant has its own key).
const LEGACY_PARTICIPANTS_KEY = "research:participants";
// The trailing colon keeps "research:participant-counter" out of LIKE matches.
export const PARTICIPANT_KEY_PREFIX = "research:participant:";
const PARTICIPANT_COUNTER_KEY = "research:participant-counter";
const FILE_KEY_PREFIX = "research:file:";

const turso =
  process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN
    ? createClient({
        url: process.env.TURSO_DATABASE_URL,
        authToken: process.env.TURSO_AUTH_TOKEN,
      })
    : null;

let schemaReady: Promise<void> | null = null;

function ensureSchema(): Promise<void> {
  if (!turso) return Promise.resolve();
  if (!schemaReady) {
    schemaReady = turso
      .execute(
        "CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
      )
      .then(() => undefined);
  }
  return schemaReady;
}

async function getValue<T>(key: string): Promise<T | null> {
  await ensureSchema();
  const result = await turso!.execute({
    sql: "SELECT value FROM kv_store WHERE key = ?",
    args: [key],
  });
  const row = result.rows[0];
  if (!row) return null;
  return JSON.parse(row.value as string) as T;
}

async function setValue(key: string, value: unknown): Promise<void> {
  await ensureSchema();
  await turso!.execute({
    sql: "INSERT INTO kv_store (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    args: [key, JSON.stringify(value)],
  });
}

async function deleteValue(key: string): Promise<void> {
  await ensureSchema();
  await turso!.execute({ sql: "DELETE FROM kv_store WHERE key = ?", args: [key] });
}

const globalForStore = globalThis as unknown as { __researchStore?: Store };

const memoryStore: Store =
  globalForStore.__researchStore ??
  (globalForStore.__researchStore = {
    documents: [],
    analysis: null,
    chatHistory: [],
    hypothesisTasks: [],
    scores: { taskScores: [], susScores: [] },
    manualSusScores: {},
    manualSusEntries: {},
    study: null,
    participantsById: {},
    participantCounter: 0,
    files: {},
  });

memoryStore.manualSusScores ??= {};
memoryStore.manualSusEntries ??= {};

async function getLegacyDocuments(): Promise<Document[]> {
  if (turso) {
    return (await getValue<Document[]>(DOCUMENTS_KEY)) ?? [];
  }
  return memoryStore.documents;
}

export async function getStudySetup(): Promise<StudySetup | null> {
  if (turso) return await getValue<StudySetup>(STUDY_KEY);
  return memoryStore.study;
}

export async function setStudySetup(study: StudySetup): Promise<void> {
  if (turso) return setValue(STUDY_KEY, study);
  memoryStore.study = study;
}

async function listValues<T>(prefix: string): Promise<T[]> {
  await ensureSchema();
  const result = await turso!.execute({
    sql: "SELECT value FROM kv_store WHERE key LIKE ?",
    args: [`${prefix}%`],
  });
  return result.rows.map((row) => JSON.parse(row.value as string) as T);
}

const labelNumber = (label: string) => Number(label.replace(/\D/g, "")) || 0;

// Each participant lives under its own key so concurrent requests that add
// or change different participants never overwrite each other.
export async function getParticipants(): Promise<Participant[]> {
  const list = turso
    ? await listValues<Participant>(PARTICIPANT_KEY_PREFIX)
    : Object.values(memoryStore.participantsById);
  return list.sort((a, b) => labelNumber(a.label) - labelNumber(b.label));
}

export async function getParticipant(id: string): Promise<Participant | null> {
  if (turso) return await getValue<Participant>(`${PARTICIPANT_KEY_PREFIX}${id}`);
  return memoryStore.participantsById[id] ?? null;
}

export async function putParticipant(participant: Participant): Promise<void> {
  if (turso) return setValue(`${PARTICIPANT_KEY_PREFIX}${participant.id}`, participant);
  memoryStore.participantsById[participant.id] = participant;
}

export async function deleteParticipant(id: string): Promise<void> {
  if (turso) return deleteValue(`${PARTICIPANT_KEY_PREFIX}${id}`);
  delete memoryStore.participantsById[id];
}

// Labels come from a counter, never from the current list, so a deleted
// participant's label is never handed to someone else.
export async function allocateParticipantLabel(): Promise<string> {
  if (turso) {
    await ensureSchema();
    const result = await turso.execute({
      sql: "INSERT INTO kv_store (key, value) VALUES (?, '1') ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1 RETURNING value",
      args: [PARTICIPANT_COUNTER_KEY],
    });
    return `P${Number(result.rows[0].value)}`;
  }
  memoryStore.participantCounter += 1;
  return `P${memoryStore.participantCounter}`;
}

async function migrateLegacyDocuments(): Promise<void> {
  const legacy = await getLegacyDocuments();
  if (legacy.length === 0) return;
  for (const doc of legacy) await putFile(legacyDocumentToFile(doc));
  if (turso) await deleteValue(DOCUMENTS_KEY);
  else memoryStore.documents = [];
}

export async function listFiles(): Promise<ResearchFile[]> {
  await migrateLegacyDocuments();
  const files = turso ? await listValues<ResearchFile>(FILE_KEY_PREFIX) : Object.values(memoryStore.files);
  return files.sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
}

export async function getFile(id: string): Promise<ResearchFile | null> {
  if (turso) return await getValue<ResearchFile>(`${FILE_KEY_PREFIX}${id}`);
  return memoryStore.files[id] ?? null;
}

export async function putFile(file: ResearchFile): Promise<void> {
  if (turso) return setValue(`${FILE_KEY_PREFIX}${file.id}`, file);
  memoryStore.files[file.id] = file;
}

// Writes only the given fields onto the stored file in one atomic statement,
// so concurrent writers that touch different fields (participant assignment
// vs. processing results) never overwrite each other. Does nothing and
// returns null if the file no longer exists (e.g. deleted mid-processing).
export async function updateFileFields(id: string, fields: Partial<Omit<ResearchFile, "id">>): Promise<ResearchFile | null> {
  const entries = Object.entries(fields).filter(([, value]) => value !== undefined);
  if (turso) {
    await ensureSchema();
    const key = `${FILE_KEY_PREFIX}${id}`;
    if (entries.length === 0) return getFile(id);
    const paths = entries.map(() => "?, json(?)").join(", ");
    const result = await turso.execute({
      sql: `UPDATE kv_store SET value = json_set(value, ${paths}) WHERE key = ? RETURNING value`,
      args: [...entries.flatMap(([field, value]) => [`$.${field}`, JSON.stringify(value)]), key],
    });
    const row = result.rows[0];
    return row ? (JSON.parse(row.value as string) as ResearchFile) : null;
  }
  const file = memoryStore.files[id];
  if (!file) return null;
  memoryStore.files[id] = { ...file, ...Object.fromEntries(entries) };
  return memoryStore.files[id];
}

// Changes only participantId, atomically. Returns the stored file, or null if
// it no longer exists.
export function setFileParticipant(id: string, participantId: string | null): Promise<ResearchFile | null> {
  return updateFileFields(id, { participantId });
}

export async function deleteFile(id: string): Promise<void> {
  if (turso) return deleteValue(`${FILE_KEY_PREFIX}${id}`);
  delete memoryStore.files[id];
}

export async function clearFilesAndParticipants(): Promise<ResearchFile[]> {
  const [files, participants] = await Promise.all([listFiles(), getParticipants()]);
  await Promise.all([
    ...files.map((file) => deleteFile(file.id)),
    ...participants.map((participant) => deleteParticipant(participant.id)),
  ]);
  return files;
}

export async function setAnalysis(result: AnalysisResult): Promise<void> {
  if (turso) {
    await setValue(ANALYSIS_KEY, result);
    return;
  }
  memoryStore.analysis = result;
}

export async function clearAnalysis(): Promise<void> {
  if (turso) return deleteValue(ANALYSIS_KEY);
  memoryStore.analysis = null;
}

export async function getAnalysis(): Promise<AnalysisResult | null> {
  if (turso) {
    return await getValue<AnalysisResult>(ANALYSIS_KEY);
  }
  return memoryStore.analysis;
}

export async function clearAll(): Promise<void> {
  if (turso) {
    await Promise.all([
      deleteValue(DOCUMENTS_KEY),
      deleteValue(ANALYSIS_KEY),
      deleteValue(CHAT_KEY),
      deleteValue(STUDY_METADATA_KEY),
      deleteValue(HYPOTHESIS_TASKS_KEY),
      deleteValue(SCORES_KEY),
      deleteValue(STUDY_KEY),
      deleteValue(LEGACY_PARTICIPANTS_KEY),
      deleteValue(PARTICIPANT_COUNTER_KEY),
    ]);
    await ensureSchema();
    await turso.execute({ sql: "DELETE FROM kv_store WHERE key LIKE ?", args: [`${FILE_KEY_PREFIX}%`] });
    await turso.execute({ sql: "DELETE FROM kv_store WHERE key LIKE ?", args: [`${PARTICIPANT_KEY_PREFIX}%`] });
    await turso.execute({ sql: "DELETE FROM kv_store WHERE key LIKE ?", args: [`${MANUAL_SUS_SCORE_PREFIX}%`] });
    await turso.execute({ sql: "DELETE FROM kv_store WHERE key LIKE ?", args: [`${MANUAL_SUS_ENTRY_PREFIX}%`] });
    return;
  }
  memoryStore.documents = [];
  memoryStore.analysis = null;
  memoryStore.chatHistory = [];
  memoryStore.hypothesisTasks = [];
  memoryStore.scores = { taskScores: [], susScores: [] };
  memoryStore.manualSusScores = {};
  memoryStore.manualSusEntries = {};
  memoryStore.study = null;
  memoryStore.participantsById = {};
  memoryStore.participantCounter = 0;
  memoryStore.files = {};
}

export async function addChatMessage(msg: ChatMessage): Promise<void> {
  if (turso) {
    const existing = await getChatHistory();
    await setValue(CHAT_KEY, [...existing, msg]);
    return;
  }
  memoryStore.chatHistory.push(msg);
}

export async function getChatHistory(): Promise<ChatMessage[]> {
  if (turso) {
    return (await getValue<ChatMessage[]>(CHAT_KEY)) ?? [];
  }
  return memoryStore.chatHistory;
}

export async function setHypothesisTasks(tasks: HypothesisTask[]): Promise<void> {
  if (turso) {
    await setValue(HYPOTHESIS_TASKS_KEY, tasks);
    return;
  }
  memoryStore.hypothesisTasks = tasks;
}

export async function getHypothesisTasks(): Promise<HypothesisTask[]> {
  if (turso) {
    return (await getValue<HypothesisTask[]>(HYPOTHESIS_TASKS_KEY)) ?? [];
  }
  return memoryStore.hypothesisTasks;
}

export async function setScores(data: ScoresData): Promise<void> {
  if (turso) {
    await setValue(SCORES_KEY, data);
    return;
  }
  memoryStore.scores = data;
}

export async function getScores(): Promise<ScoresData> {
  const scores = turso
    ? (await getValue<ScoresData>(SCORES_KEY)) ?? { taskScores: [], susScores: [] }
    : memoryStore.scores;
  const manualSusScores = turso
    ? await listValues<SusScore>(MANUAL_SUS_SCORE_PREFIX)
    : Object.values(memoryStore.manualSusScores);
  const combined = new Map(
    scores.susScores.map((score) => [score.participant.trim().toLowerCase(), score]),
  );
  for (const score of manualSusScores) {
    combined.set(score.participant.trim().toLowerCase(), score);
  }
  return { ...scores, susScores: [...combined.values()] };
}

export async function upsertManualSusScore(
  score: SusScore,
): Promise<void> {
  const participant = score.participant.trim();
  const key = participant.toLowerCase();
  if (turso) {
    await setValue(`${MANUAL_SUS_SCORE_PREFIX}${encodeURIComponent(key)}`, {
      participant,
      score: score.score,
    });
    return;
  }
  memoryStore.manualSusScores[key] = { participant, score: score.score };
}

export async function getManualSusEntries(): Promise<ManualSusEntry[]> {
  return turso
    ? listValues<ManualSusEntry>(MANUAL_SUS_ENTRY_PREFIX)
    : Object.values(memoryStore.manualSusEntries);
}

export async function getManualSusScores(): Promise<SusScore[]> {
  return turso
    ? listValues<SusScore>(MANUAL_SUS_SCORE_PREFIX)
    : Object.values(memoryStore.manualSusScores);
}

export async function upsertManualSusEntry(entry: ManualSusEntry): Promise<void> {
  const participant = entry.participant.trim();
  const key = participant.toLowerCase();
  const saved = { ...entry, participant };
  await upsertManualSusScore({ participant, score: entry.score });
  if (turso) {
    await setValue(`${MANUAL_SUS_ENTRY_PREFIX}${encodeURIComponent(key)}`, saved);
    return;
  }
  memoryStore.manualSusEntries[key] = saved;
}

export async function replaceManualSusEntries(entries: ManualSusEntry[]): Promise<void> {
  if (turso) {
    await ensureSchema();
    await turso.execute({
      sql: "DELETE FROM kv_store WHERE key LIKE ? OR key LIKE ?",
      args: [`${MANUAL_SUS_SCORE_PREFIX}%`, `${MANUAL_SUS_ENTRY_PREFIX}%`],
    });
  } else {
    memoryStore.manualSusScores = {};
    memoryStore.manualSusEntries = {};
  }
  await Promise.all(entries.map(upsertManualSusEntry));
}
