# Structured Usability-Testing Report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the free-form Insights page with a 5-section structured usability-testing report (overview, participants, journey diagram, categorized findings, SEQ/SUS score tables), fed by three new upload inputs (study details form, hypothesis/task doc, scores file).

**Architecture:** Additive changes to the existing `lib/store.ts` key-value pattern (three new keys), one extended AI call in `lib/openai.ts` (`analyzeDocuments` gains `categorized`/`findingsSummary` output plus a new `scores` parameter), two new upload API routes plus one modified one, three new small upload-screen components, one new presentational `JourneyDiagram` component, and a full rewrite of `app/insights/page.tsx`'s body into 5 sections.

**Tech Stack:** Next.js 16 App Router, TypeScript, Tailwind CSS v4, `openai` SDK (`gpt-5.4-nano`), `@libsql/client` (Turso, existing), `exceljs` (existing, reused), `mammoth` (new, for `.docx` text extraction).

**Spec:** `docs/superpowers/specs/2026-09-28-structured-ut-report-design.md`

## Global Constraints

- Scope is `/insights` only — `lib/deck.ts` (PPTX export) and `askAgent()` are not restructured; where `analyzeDocuments`'s new required `scores` parameter forces a call-site update in `lib/deck.ts`, make the minimal change needed to keep it compiling and functioning as it does today, nothing more.
- Model is `gpt-5.4-nano` for every call, including the new ones, unless the vision-capability test in Task 3 fails — in that case stop and ask the user which vision-capable model to use for that one call only.
- No automated test suite (existing project convention) — every verification step is manual (dev server + `curl`/browser), not an automated test.
- Task-name matching between the hypothesis doc and the scores file is exact, case-insensitive string match only — no fuzzy matching.
- Journey diagram thresholds: task success rate ≥70% → mint ("good"); <70% → orange-soft/orange ("needs attention"); no matching scores for that task name → neutral navy-950/5 ("no data").
- SUS result-scale bands: score ≤50 → "Poor"; 51-67 → "OK"; 68-80 → "Good"; ≥81 → "Excellent".
- One CSV/Excel scores file, single flat table, columns (case-insensitive): `Participant, Task, SEQ, Success, SUS`. `SUS` only needs to appear once per participant; duplicate/blank values for the same participant are ignored after the first non-empty one.

---

### Task 1: Types and store additions

**Files:**
- Modify: `lib/types.ts`
- Modify: `lib/store.ts`

**Interfaces:**
- Produces: `StudyMetadata { researchPeriod, methodology, mode, duration }`, `HypothesisTask { order: number, label: string }`, `TaskScore { participant, task, seq: number, success: boolean }`, `SusScore { participant, score: number }`, `ScoresData { taskScores: TaskScore[], susScores: SusScore[] }`, `CategoryFindings { good: string[], bad: string[] }`, `CategorizedFindings { workflowInteraction, visualDesign, mentalModel: CategoryFindings }` (all `lib/types.ts`)
- Produces: `AnalysisResult` gains `categorized: CategorizedFindings` and `findingsSummary: string` (additive to existing `themes`/`painPoints`/`generatedAt`)
- Produces: `setStudyMetadata(data: StudyMetadata): Promise<void>`, `getStudyMetadata(): Promise<StudyMetadata | null>`, `setHypothesisTasks(tasks: HypothesisTask[]): Promise<void>`, `getHypothesisTasks(): Promise<HypothesisTask[]>` (`[]` default), `setScores(data: ScoresData): Promise<void>`, `getScores(): Promise<ScoresData>` (`{taskScores: [], susScores: []}` default) — all `lib/store.ts`

- [ ] **Step 1: Add the new types to `lib/types.ts`**

Append to the file:

```typescript
export interface StudyMetadata {
  researchPeriod: string;
  methodology: string;
  mode: string;
  duration: string;
}

export interface HypothesisTask {
  order: number;
  label: string;
}

export interface TaskScore {
  participant: string;
  task: string;
  seq: number;
  success: boolean;
}

export interface SusScore {
  participant: string;
  score: number;
}

export interface ScoresData {
  taskScores: TaskScore[];
  susScores: SusScore[];
}

export interface CategoryFindings {
  good: string[];
  bad: string[];
}

export interface CategorizedFindings {
  workflowInteraction: CategoryFindings;
  visualDesign: CategoryFindings;
  mentalModel: CategoryFindings;
}
```

Then modify the existing `AnalysisResult` interface to add the two new fields:

```typescript
export interface AnalysisResult {
  themes: Theme[];
  painPoints: string[];
  categorized: CategorizedFindings;
  findingsSummary: string;
  generatedAt: string;
}
```

- [ ] **Step 2: Add the three new store keys and functions to `lib/store.ts`**

Add near the top, alongside the existing key constants:

```typescript
const STUDY_METADATA_KEY = "research:study-metadata";
const HYPOTHESIS_TASKS_KEY = "research:hypothesis-tasks";
const SCORES_KEY = "research:scores";
```

Add the import of the new types at the top (extend the existing `import type` line):

```typescript
import type {
  Document,
  AnalysisResult,
  ChatMessage,
  StudyMetadata,
  HypothesisTask,
  ScoresData,
} from "./types";
```

Add these functions, following the exact same `if (turso) {...} return memoryStore...` pattern as the existing functions in this file:

```typescript
export async function setStudyMetadata(data: StudyMetadata): Promise<void> {
  if (turso) {
    await setValue(STUDY_METADATA_KEY, data);
    return;
  }
  memoryStore.studyMetadata = data;
}

export async function getStudyMetadata(): Promise<StudyMetadata | null> {
  if (turso) {
    return await getValue<StudyMetadata>(STUDY_METADATA_KEY);
  }
  return memoryStore.studyMetadata;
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
  if (turso) {
    return (
      (await getValue<ScoresData>(SCORES_KEY)) ?? { taskScores: [], susScores: [] }
    );
  }
  return memoryStore.scores;
}
```

Update the `Store` interface and `memoryStore` initializer to include the three new fields:

```typescript
interface Store {
  documents: Document[];
  analysis: AnalysisResult | null;
  chatHistory: ChatMessage[];
  studyMetadata: StudyMetadata | null;
  hypothesisTasks: HypothesisTask[];
  scores: ScoresData;
}
```

```typescript
const memoryStore: Store =
  globalForStore.__researchStore ??
  (globalForStore.__researchStore = {
    documents: [],
    analysis: null,
    chatHistory: [],
    studyMetadata: null,
    hypothesisTasks: [],
    scores: { taskScores: [], susScores: [] },
  });
```

Finally, update `clearAll()` to also clear the three new keys:

```typescript
export async function clearAll(): Promise<void> {
  if (turso) {
    await Promise.all([
      deleteValue(DOCUMENTS_KEY),
      deleteValue(ANALYSIS_KEY),
      deleteValue(CHAT_KEY),
      deleteValue(STUDY_METADATA_KEY),
      deleteValue(HYPOTHESIS_TASKS_KEY),
      deleteValue(SCORES_KEY),
    ]);
    return;
  }
  memoryStore.documents = [];
  memoryStore.analysis = null;
  memoryStore.chatHistory = [];
  memoryStore.studyMetadata = null;
  memoryStore.hypothesisTasks = [];
  memoryStore.scores = { taskScores: [], susScores: [] };
}
```

- [ ] **Step 3: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: no errors. (`lib/openai.ts` and `lib/deck.ts` will show errors here because `AnalysisResult` now requires `categorized`/`findingsSummary` that nothing produces yet — that's expected and fixed in Task 5. If `lib/store.ts` or `lib/types.ts` themselves show errors, fix those before continuing.)

- [ ] **Step 4: Commit**

```bash
git add lib/types.ts lib/store.ts
git commit -m "feat: add study metadata, hypothesis tasks, and scores to the store

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 2: Study details form

**Files:**
- Create: `app/api/study-metadata/route.ts`
- Create: `components/StudyDetailsForm.tsx`
- Modify: `app/upload/page.tsx`

**Interfaces:**
- Consumes: `setStudyMetadata`, `getStudyMetadata` from `lib/store.ts` (Task 1); `StudyMetadata` from `lib/types.ts` (Task 1)
- Produces: `POST /api/study-metadata` (JSON body, any subset of `StudyMetadata` fields) → `{ metadata: StudyMetadata }`; `GET /api/study-metadata` → `{ metadata: StudyMetadata | null }`; `<StudyDetailsForm />` component

- [ ] **Step 1: Write `app/api/study-metadata/route.ts`**

```typescript
import { NextResponse } from "next/server";
import { setStudyMetadata, getStudyMetadata } from "@/lib/store";
import type { StudyMetadata } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json()) as Partial<StudyMetadata>;
  const metadata: StudyMetadata = {
    researchPeriod: body.researchPeriod ?? "",
    methodology: body.methodology ?? "",
    mode: body.mode ?? "",
    duration: body.duration ?? "",
  };
  await setStudyMetadata(metadata);
  return NextResponse.json({ metadata });
}

export async function GET() {
  return NextResponse.json({ metadata: await getStudyMetadata() });
}
```

- [ ] **Step 2: Write `components/StudyDetailsForm.tsx`**

```tsx
"use client";

import { useEffect, useState } from "react";
import type { StudyMetadata } from "@/lib/types";

const EMPTY: StudyMetadata = {
  researchPeriod: "",
  methodology: "",
  mode: "",
  duration: "",
};

export function StudyDetailsForm() {
  const [fields, setFields] = useState<StudyMetadata>(EMPTY);
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");

  useEffect(() => {
    fetch("/api/study-metadata")
      .then((res) => res.json())
      .then((data) => {
        if (data.metadata) setFields(data.metadata);
      })
      .catch(() => {});
  }, []);

  async function handleSave() {
    setStatus("saving");
    try {
      await fetch("/api/study-metadata", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      setStatus("saved");
    } catch {
      setStatus("idle");
    }
  }

  function update(key: keyof StudyMetadata, value: string) {
    setStatus("idle");
    setFields((prev) => ({ ...prev, [key]: value }));
  }

  return (
    <div className="rounded-xl border border-navy-950/5 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-navy-950">Study details</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <input
          value={fields.researchPeriod}
          onChange={(e) => update("researchPeriod", e.target.value)}
          placeholder="Research period (e.g. Sep 1-12, 2026)"
          className="rounded-md border border-navy-950/10 px-3 py-2 text-sm text-navy-950"
        />
        <input
          value={fields.methodology}
          onChange={(e) => update("methodology", e.target.value)}
          placeholder="Methodology (e.g. Moderated remote UT)"
          className="rounded-md border border-navy-950/10 px-3 py-2 text-sm text-navy-950"
        />
        <input
          value={fields.mode}
          onChange={(e) => update("mode", e.target.value)}
          placeholder="Mode (e.g. Remote via video call)"
          className="rounded-md border border-navy-950/10 px-3 py-2 text-sm text-navy-950"
        />
        <input
          value={fields.duration}
          onChange={(e) => update("duration", e.target.value)}
          placeholder="Duration (e.g. 45 min per session)"
          className="rounded-md border border-navy-950/10 px-3 py-2 text-sm text-navy-950"
        />
      </div>
      <button
        type="button"
        onClick={handleSave}
        disabled={status === "saving"}
        className="mt-3 inline-flex items-center justify-center rounded-lg bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark disabled:cursor-not-allowed disabled:bg-navy-300"
      >
        {status === "saving" ? "Saving..." : status === "saved" ? "Saved" : "Save study details"}
      </button>
    </div>
  );
}
```

- [ ] **Step 3: Add `<StudyDetailsForm />` to `app/upload/page.tsx`**

Read the current file first, then add the import and render it above the existing `<UploadForm />`, keeping everything else in the file unchanged:

```tsx
import { StudyDetailsForm } from "@/components/StudyDetailsForm";
```

```tsx
<StudyDetailsForm />
<UploadForm />
```

- [ ] **Step 4: Manually verify**

Run: `npm run dev`, then:

```bash
curl -s -X POST http://localhost:3000/api/study-metadata -H "Content-Type: application/json" -d "{\"researchPeriod\":\"Sep 1-12, 2026\",\"methodology\":\"Moderated remote UT\",\"mode\":\"Remote\",\"duration\":\"45 min\"}"
curl -s http://localhost:3000/api/study-metadata
```

Expected: both return the same 4 fields. Then open `http://localhost:3000/upload` in a browser, confirm the 4 inputs are pre-filled with what you just posted, edit one, click "Save study details", confirm the button shows "Saved".

- [ ] **Step 5: Commit**

```bash
git add app/api/study-metadata/route.ts components/StudyDetailsForm.tsx app/upload/page.tsx
git commit -m "feat: add study details form to upload screen

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 3: Hypothesis/task doc upload (text, docx, and image)

**Files:**
- Modify: `package.json` (add `mammoth`)
- Modify: `lib/openai.ts`
- Create: `app/api/upload-hypothesis/route.ts`
- Create: `components/HypothesisUpload.tsx`
- Modify: `app/upload/page.tsx`

**Interfaces:**
- Consumes: `setHypothesisTasks` from `lib/store.ts` (Task 1); `HypothesisTask` from `lib/types.ts` (Task 1)
- Produces: `extractHypothesisTasksFromText(text: string): Promise<HypothesisTask[]>`, `extractHypothesisTasksFromImage(base64: string, mimeType: string): Promise<HypothesisTask[]>` (both `lib/openai.ts`)
- Produces: `POST /api/upload-hypothesis` (`multipart/form-data`, field `file`) → `{ tasks: HypothesisTask[] }` (200) or `{ error: string }` (502); `<HypothesisUpload />` component

- [ ] **Step 1: Install mammoth**

Run: `npm install mammoth`

- [ ] **Step 2: Add the two extraction functions to `lib/openai.ts`**

Add near `analyzeDocuments` (the `extractJson` helper already exists in this file — reuse it):

```typescript
export async function extractHypothesisTasksFromText(
  text: string,
): Promise<HypothesisTask[]> {
  const response = await client.chat.completions.create({
    model: MODEL,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "You read a usability-testing hypothesis/task document and extract the ordered list of tasks or steps participants were asked to complete. Respond with ONLY a single JSON object, no prose, no markdown code fences, matching this exact shape: " +
          '{"tasks": [{"order": number, "label": string}]}. ' +
          "Number tasks starting at 1 in the order they appear. Keep each label short (under 10 words).",
      },
      { role: "user", content: text },
    ],
  });
  const parsed = extractJson<{ tasks: HypothesisTask[] }>(
    response.choices[0]?.message?.content ?? "",
  );
  return parsed.tasks;
}

export async function extractHypothesisTasksFromImage(
  base64: string,
  mimeType: string,
): Promise<HypothesisTask[]> {
  const response = await client.chat.completions.create({
    model: MODEL,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "You read an image of a usability-testing hypothesis/task document and extract the ordered list of tasks or steps participants were asked to complete. Respond with ONLY a single JSON object, no prose, no markdown code fences, matching this exact shape: " +
          '{"tasks": [{"order": number, "label": string}]}. ' +
          "Number tasks starting at 1 in the order they appear. Keep each label short (under 10 words).",
      },
      {
        role: "user",
        content: [
          { type: "text", text: "Extract the task list from this image." },
          {
            type: "image_url",
            image_url: { url: `data:${mimeType};base64,${base64}` },
          },
        ],
      },
    ],
  });
  const parsed = extractJson<{ tasks: HypothesisTask[] }>(
    response.choices[0]?.message?.content ?? "",
  );
  return parsed.tasks;
}
```

Add `HypothesisTask` to the `import type` line at the top of `lib/openai.ts`.

- [ ] **Step 3: Verify the vision call works before building on it (risk check from the spec)**

This project has no existing image fixture, so generate one with Playwright (already used elsewhere in this project's manual testing) rendering plain text, then feed it through `extractHypothesisTasksFromImage` directly with a throwaway script:

```bash
npm install --no-save playwright
npx playwright install chromium
```

```javascript
// scratch-vision-test.mjs (throwaway, delete after this step)
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 500, height: 300 } });
await page.setContent(
  `<body style="font-family:sans-serif;font-size:20px;padding:20px">
     <p>Task 1: Open a new account</p>
     <p>Task 2: Upload your ID</p>
     <p>Task 3: Submit the application</p>
   </body>`,
);
await page.screenshot({ path: "scratch-task-list.png" });
await browser.close();
```

Run: `node --env-file=.env.local scratch-vision-test.mjs`, then:

```javascript
// scratch-vision-check.mjs (throwaway, delete after this step)
import { readFile } from "node:fs/promises";
import { extractHypothesisTasksFromImage } from "./lib/openai.ts";

const buffer = await readFile("scratch-task-list.png");
const tasks = await extractHypothesisTasksFromImage(buffer.toString("base64"), "image/png");
console.log(JSON.stringify(tasks, null, 2));
```

Run: `node --env-file=.env.local --experimental-strip-types scratch-vision-check.mjs`

Expected: a JSON array of 3 tasks matching "Open a new account", "Upload your ID", "Submit the application" (wording may vary slightly, order and count should match). **If this errors with a 400 about unsupported content type or similar**, stop this task and ask the user which vision-capable model to use for `extractHypothesisTasksFromImage` only (leave `MODEL` unchanged everywhere else) — do not guess a replacement model.

Delete both scratch files and `scratch-task-list.png` once this passes.

- [ ] **Step 4: Write `app/api/upload-hypothesis/route.ts`**

```typescript
import { NextResponse } from "next/server";
import mammoth from "mammoth";
import { setHypothesisTasks } from "@/lib/store";
import {
  extractHypothesisTasksFromText,
  extractHypothesisTasksFromImage,
} from "@/lib/openai";

export const runtime = "nodejs";

const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png"];

export async function POST(request: Request) {
  const formData = await request.formData();
  const file = formData.get("file") as File | null;

  if (!file) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  const filename = file.name.toLowerCase();

  try {
    let tasks;
    if (IMAGE_EXTENSIONS.some((ext) => filename.endsWith(ext))) {
      const buffer = Buffer.from(await file.arrayBuffer());
      const base64 = buffer.toString("base64");
      const mimeType = file.type || "image/jpeg";
      tasks = await extractHypothesisTasksFromImage(base64, mimeType);
    } else if (filename.endsWith(".docx")) {
      const buffer = Buffer.from(await file.arrayBuffer());
      const { value: text } = await mammoth.extractRawText({ buffer });
      tasks = await extractHypothesisTasksFromText(text);
    } else {
      const text = await file.text();
      tasks = await extractHypothesisTasksFromText(text);
    }

    await setHypothesisTasks(tasks);
    return NextResponse.json({ tasks });
  } catch (error) {
    console.error("Hypothesis task extraction failed", error);
    return NextResponse.json(
      { error: `Could not extract tasks from "${file.name}"` },
      { status: 502 },
    );
  }
}
```

- [ ] **Step 5: Write `components/HypothesisUpload.tsx`**

```tsx
"use client";

import { useState } from "react";

export function HypothesisUpload() {
  const [status, setStatus] = useState<"idle" | "uploading" | "done" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function handleFileSelected(fileList: FileList | null) {
    const file = fileList?.[0];
    if (!file) return;

    setStatus("uploading");
    setMessage(null);

    const formData = new FormData();
    formData.append("file", file);

    try {
      const response = await fetch("/api/upload-hypothesis", {
        method: "POST",
        body: formData,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Upload failed");
      setStatus("done");
      setMessage(`Extracted ${body.tasks.length} tasks.`);
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : "Upload failed");
    }
  }

  return (
    <div className="rounded-xl border border-navy-950/5 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-navy-950">Hypothesis / task doc</p>
      <p className="mt-1 text-xs text-navy-600">
        .txt, .docx, or a photo of a written task list. Optional.
      </p>
      <label
        htmlFor="hypothesis-input"
        className="mt-3 inline-flex cursor-pointer items-center justify-center rounded-lg border border-navy-950/10 px-3 py-1.5 text-xs font-medium text-navy-950 hover:border-blue"
      >
        {status === "uploading" ? "Extracting tasks..." : "Choose file"}
        <input
          id="hypothesis-input"
          type="file"
          accept=".txt,.docx,.jpg,.jpeg,.png"
          className="hidden"
          onChange={(e) => handleFileSelected(e.target.files)}
        />
      </label>
      {message && (
        <p className={`mt-2 text-xs ${status === "error" ? "text-orange" : "text-navy-600"}`}>
          {message}
        </p>
      )}
    </div>
  );
}
```

- [ ] **Step 6: Add `<HypothesisUpload />` to `app/upload/page.tsx`**

Add the import and render it below `<StudyDetailsForm />` and above `<UploadForm />`.

- [ ] **Step 7: Manually verify**

Run: `npm run dev`, then:

```bash
printf 'Task 1: Open a new account\nTask 2: Upload your ID\nTask 3: Submit the application\n' > /tmp/tasks.txt
curl -s -X POST http://localhost:3000/api/upload-hypothesis -F "file=@/tmp/tasks.txt"
curl -s -X POST http://localhost:3000/api/clear
```

Expected: `{ "tasks": [...] }` with 3 entries matching the file. Then open `/upload` in a browser and repeat via the file picker to confirm the component itself works, and shows "Extracted 3 tasks."

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json lib/openai.ts app/api/upload-hypothesis/route.ts components/HypothesisUpload.tsx app/upload/page.tsx
git commit -m "feat: add hypothesis/task doc upload with text, docx, and image support

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 4: Scores file upload (SEQ, task success, SUS)

**Files:**
- Create: `lib/scores.ts`
- Create: `app/api/upload-scores/route.ts`
- Create: `components/ScoresUpload.tsx`
- Modify: `app/upload/page.tsx`

**Interfaces:**
- Consumes: `TaskScore`, `SusScore`, `ScoresData` from `lib/types.ts` (Task 1); `setScores` from `lib/store.ts` (Task 1)
- Produces: `parseScoresCsv(text: string): ScoresData`, `parseScoresXlsx(file: File): Promise<ScoresData>` (both `lib/scores.ts`)
- Produces: `POST /api/upload-scores` (`multipart/form-data`, field `file`) → `{ scores: ScoresData }` (200) or `{ error: string }` (400); `<ScoresUpload />` component

- [ ] **Step 1: Write `lib/scores.ts`**

```typescript
import ExcelJS from "exceljs";
import type { ScoresData } from "./types";

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase();
}

function rowsToScores(rows: Record<string, string>[]): ScoresData {
  const taskScores: ScoresData["taskScores"] = [];
  const susByParticipant = new Map<string, number>();

  for (const row of rows) {
    const participant = row["participant"]?.trim();
    if (!participant) continue;

    const task = row["task"]?.trim();
    const seqRaw = row["seq"]?.trim();
    if (task && seqRaw) {
      const seq = Number(seqRaw);
      const successRaw = (row["success"] ?? "").trim().toLowerCase();
      const success =
        successRaw === "true" || successRaw === "yes" || successRaw === "1";
      if (!Number.isNaN(seq)) {
        taskScores.push({ participant, task, seq, success });
      }
    }

    const susRaw = row["sus"]?.trim();
    if (susRaw && !susByParticipant.has(participant)) {
      const sus = Number(susRaw);
      if (!Number.isNaN(sus)) susByParticipant.set(participant, sus);
    }
  }

  const susScores: ScoresData["susScores"] = Array.from(
    susByParticipant,
    ([participant, score]) => ({ participant, score }),
  );

  return { taskScores, susScores };
}

export function parseScoresCsv(text: string): ScoresData {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { taskScores: [], susScores: [] };

  const headers = lines[0].split(",").map(normalizeHeader);
  const rows = lines.slice(1).map((line) => {
    const cells = line.split(",");
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = cells[i] ?? "";
    });
    return row;
  });

  return rowsToScores(rows);
}

export async function parseScoresXlsx(file: File): Promise<ScoresData> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const sheet = workbook.worksheets[0];
  if (!sheet) return { taskScores: [], susScores: [] };

  const headers: string[] = [];
  sheet.getRow(1).eachCell((cell, colNumber) => {
    headers[colNumber] = normalizeHeader(String(cell.value ?? ""));
  });

  const rows: Record<string, string>[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const record: Record<string, string> = {};
    row.eachCell((cell, colNumber) => {
      const header = headers[colNumber];
      if (header) record[header] = String(cell.value ?? "");
    });
    rows.push(record);
  });

  return rowsToScores(rows);
}
```

- [ ] **Step 2: Write `app/api/upload-scores/route.ts`**

```typescript
import { NextResponse } from "next/server";
import { setScores } from "@/lib/store";
import { parseScoresCsv, parseScoresXlsx } from "@/lib/scores";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const formData = await request.formData();
  const file = formData.get("file") as File | null;

  if (!file) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  const filename = file.name.toLowerCase();
  const scores = filename.endsWith(".xlsx")
    ? await parseScoresXlsx(file)
    : parseScoresCsv(await file.text());

  if (scores.taskScores.length === 0 && scores.susScores.length === 0) {
    return NextResponse.json(
      {
        error:
          "No valid rows found. Expected columns: Participant, Task, SEQ, Success, SUS",
      },
      { status: 400 },
    );
  }

  await setScores(scores);
  return NextResponse.json({ scores });
}
```

- [ ] **Step 3: Write `components/ScoresUpload.tsx`**

```tsx
"use client";

import { useState } from "react";

export function ScoresUpload() {
  const [status, setStatus] = useState<"idle" | "uploading" | "done" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function handleFileSelected(fileList: FileList | null) {
    const file = fileList?.[0];
    if (!file) return;

    setStatus("uploading");
    setMessage(null);

    const formData = new FormData();
    formData.append("file", file);

    try {
      const response = await fetch("/api/upload-scores", {
        method: "POST",
        body: formData,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Upload failed");
      setStatus("done");
      setMessage(
        `Loaded ${body.scores.taskScores.length} task scores and ${body.scores.susScores.length} SUS scores.`,
      );
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : "Upload failed");
    }
  }

  return (
    <div className="rounded-xl border border-navy-950/5 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-navy-950">Scores file</p>
      <p className="mt-1 text-xs text-navy-600">
        CSV or Excel with columns: Participant, Task, SEQ, Success, SUS. Optional.
      </p>
      <label
        htmlFor="scores-input"
        className="mt-3 inline-flex cursor-pointer items-center justify-center rounded-lg border border-navy-950/10 px-3 py-1.5 text-xs font-medium text-navy-950 hover:border-blue"
      >
        {status === "uploading" ? "Uploading..." : "Choose file"}
        <input
          id="scores-input"
          type="file"
          accept=".csv,.xlsx"
          className="hidden"
          onChange={(e) => handleFileSelected(e.target.files)}
        />
      </label>
      {message && (
        <p className={`mt-2 text-xs ${status === "error" ? "text-orange" : "text-navy-600"}`}>
          {message}
        </p>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Add `<ScoresUpload />` to `app/upload/page.tsx`**

Add the import and render it below `<HypothesisUpload />` and above `<UploadForm />`.

- [ ] **Step 5: Manually verify**

Run: `npm run dev`, then:

```bash
printf 'Participant,Task,SEQ,Success,SUS\nP1,Open account,6,TRUE,72\nP1,Upload ID,3,FALSE,\nP2,Open account,5,TRUE,58\nP2,Upload ID,4,TRUE,\n' > /tmp/scores.csv
curl -s -X POST http://localhost:3000/api/upload-scores -F "file=@/tmp/scores.csv"
```

Expected: `{ "scores": { "taskScores": [4 entries], "susScores": [{"participant":"P1","score":72},{"participant":"P2","score":58}] } }`. Then repeat via the file picker on `/upload` in a browser, confirm the message reads "Loaded 4 task scores and 2 SUS scores."

- [ ] **Step 6: Commit**

```bash
git add lib/scores.ts app/api/upload-scores/route.ts components/ScoresUpload.tsx app/upload/page.tsx
git commit -m "feat: add scores file upload (SEQ, task success, SUS)

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 5: Extend the analysis pipeline

**Files:**
- Modify: `lib/openai.ts`
- Modify: `app/api/analyze/route.ts`
- Modify: `lib/deck.ts`

**Interfaces:**
- Consumes: `getScores` from `lib/store.ts` (Task 1); `CategorizedFindings`, `ScoresData` from `lib/types.ts` (Task 1)
- Produces: `analyzeDocuments(docs: Document[], scores: ScoresData): Promise<AnalysisResult>` (signature change — now takes `scores` as a required second parameter; `AnalysisResult` now includes `categorized` and `findingsSummary`)

- [ ] **Step 1: Modify `analyzeDocuments` in `lib/openai.ts`**

Replace the existing `analyzeDocuments` function body entirely with:

```typescript
export async function analyzeDocuments(
  docs: Document[],
  scores: ScoresData,
): Promise<AnalysisResult> {
  const taskTotals = new Map<string, { total: number; success: number }>();
  for (const s of scores.taskScores) {
    const entry = taskTotals.get(s.task) ?? { total: 0, success: 0 };
    entry.total += 1;
    if (s.success) entry.success += 1;
    taskTotals.set(s.task, entry);
  }
  const taskSuccessContext =
    taskTotals.size > 0
      ? `\n\nTask success data:\n${Array.from(
          taskTotals,
          ([task, { total, success }]) =>
            `- ${task}: ${success}/${total} participants succeeded`,
        ).join("\n")}`
      : "";

  const response = await client.chat.completions.create({
    model: MODEL,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "You are a UX research analyst. You read raw interview transcripts and survey responses and synthesize them into structured findings. Respond with ONLY a single JSON object, no prose, no markdown code fences, matching this exact shape: " +
          '{"themes": [{"label": string, "percentage": number}], "painPoints": [string], "findingsSummary": string, "categorized": {"workflowInteraction": {"good": [string], "bad": [string]}, "visualDesign": {"good": [string], "bad": [string]}, "mentalModel": {"good": [string], "bad": [string]}}}. ' +
          "Include 3-5 themes ordered by percentage descending (percentage = share of participants whose feedback touches that theme, an integer 1-100). Include 3-6 concise pain point statements written from the user's perspective, one to two sentences each. " +
          "findingsSummary is a 2-4 sentence narrative overview of the session results, referencing task success numbers when task success data is provided. " +
          "categorized groups findings into exactly three fixed categories - workflowInteraction (navigation, flow, interaction patterns), visualDesign (layout, visual clarity, affordances), mentalModel (whether the system matched users' expectations) - each with 1-4 short good bullet points and 1-4 short bad bullet points (empty arrays are fine if there's nothing to report).",
      },
      {
        role: "user",
        content: `Analyze the following UX research documents and identify recurring themes and pain points:\n\n${formatDocuments(docs)}${taskSuccessContext}`,
      },
    ],
  });

  const text = response.choices[0]?.message?.content ?? "";
  const parsed = extractJson<{
    themes: { label: string; percentage: number }[];
    painPoints: string[];
    findingsSummary: string;
    categorized: CategorizedFindings;
  }>(text);

  return {
    themes: parsed.themes,
    painPoints: parsed.painPoints,
    findingsSummary: parsed.findingsSummary,
    categorized: parsed.categorized,
    generatedAt: new Date().toISOString(),
  };
}
```

Add `CategorizedFindings` and `ScoresData` to the `import type` line at the top of `lib/openai.ts`.

- [ ] **Step 2: Update the call site in `app/api/analyze/route.ts`**

Read the current file, then change the import to also bring in `getScores`:

```typescript
import { getDocuments, setAnalysis, getScores } from "@/lib/store";
```

And change the `analyzeDocuments(documents)` call to:

```typescript
const scores = await getScores();
const result = await analyzeDocuments(documents, scores);
```

- [ ] **Step 3: Update the call site in `lib/deck.ts`**

Read the current file to find where it calls `analyzeDocuments(documents)` (inside `buildInsightsDeck`, as a fallback when no analysis exists yet). Add `getScores` to its import from `./store`, and change that call to:

```typescript
const scores = await getScores();
analysis = await analyzeDocuments(documents, scores);
```

This is the only change `lib/deck.ts` needs — its slide output is unaffected since it only ever reads `analysis.themes`/`analysis.painPoints`, both unchanged.

- [ ] **Step 4: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: no errors anywhere now (this was the last piece needed to satisfy `AnalysisResult`'s new required fields).

- [ ] **Step 5: Manually verify with a real call**

Run: `npm run dev`, upload a sample research file (e.g. `public/sample-data/interview-1.txt`) and the scores CSV from Task 4's verification step, then:

```bash
curl -s -X POST http://localhost:3000/api/analyze
```

Expected: `{ "analysis": { "themes": [...], "painPoints": [...], "findingsSummary": "...", "categorized": { "workflowInteraction": {...}, "visualDesign": {...}, "mentalModel": {...} }, "generatedAt": "..." } }`.

- [ ] **Step 6: Commit**

```bash
git add lib/openai.ts app/api/analyze/route.ts lib/deck.ts
git commit -m "feat: extend analysis with categorized findings and task success context

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 6: Journey diagram component

**Files:**
- Create: `components/JourneyDiagram.tsx`

**Interfaces:**
- Consumes: `HypothesisTask`, `TaskScore` from `lib/types.ts` (Task 1)
- Produces: `<JourneyDiagram tasks={HypothesisTask[]} taskScores={TaskScore[]} />`

- [ ] **Step 1: Write `components/JourneyDiagram.tsx`**

```tsx
import type { HypothesisTask, TaskScore } from "@/lib/types";

interface JourneyDiagramProps {
  tasks: HypothesisTask[];
  taskScores: TaskScore[];
}

function successRateFor(taskLabel: string, scores: TaskScore[]): number | null {
  const matches = scores.filter(
    (s) => s.task.trim().toLowerCase() === taskLabel.trim().toLowerCase(),
  );
  if (matches.length === 0) return null;
  const successes = matches.filter((s) => s.success).length;
  return successes / matches.length;
}

export function JourneyDiagram({ tasks, taskScores }: JourneyDiagramProps) {
  const sorted = [...tasks].sort((a, b) => a.order - b.order);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {sorted.map((task, index) => {
        const rate = successRateFor(task.label, taskScores);
        const colorClass =
          rate === null
            ? "bg-navy-950/5 text-navy-600"
            : rate >= 0.7
              ? "bg-mint text-navy-950"
              : "bg-orange-soft text-orange";

        return (
          <div key={task.order} className="flex items-center gap-2">
            <div className={`rounded-lg px-3 py-2 text-xs font-medium ${colorClass}`}>
              {task.label}
              {rate !== null && <span className="ml-1 opacity-70">{Math.round(rate * 100)}%</span>}
            </div>
            {index < sorted.length - 1 && <span className="text-navy-300">&rarr;</span>}
          </div>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add components/JourneyDiagram.tsx
git commit -m "feat: add journey diagram component

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 7: Restructure the Insights page into 5 sections

**Files:**
- Modify: `app/insights/page.tsx`

**Interfaces:**
- Consumes: `getAnalysis`, `getStudyMetadata`, `getHypothesisTasks`, `getScores`, `getDocuments` from `lib/store.ts` (Task 1); `JourneyDiagram` from `components/JourneyDiagram.tsx` (Task 6); `AnalysisResult`, `ScoresData` from `lib/types.ts` (Task 1)

- [ ] **Step 1: Replace `app/insights/page.tsx` entirely**

```tsx
import Link from "next/link";
import {
  getAnalysis,
  getStudyMetadata,
  getHypothesisTasks,
  getScores,
  getDocuments,
} from "@/lib/store";
import type { AnalysisResult, ScoresData } from "@/lib/types";
import { JourneyDiagram } from "@/components/JourneyDiagram";

export const dynamic = "force-dynamic";

const SAMPLE_ANALYSIS: AnalysisResult = {
  themes: [
    { label: "Navigation Issues", percentage: 62 },
    { label: "Onboarding Complexity", percentage: 48 },
    { label: "Lack of Status Visibility", percentage: 41 },
  ],
  painPoints: [
    "Users don't know what happens after submitting an application.",
    "Users are unsure whether their documents were successfully uploaded.",
  ],
  findingsSummary:
    "Across sample sessions, participants generally completed the onboarding flow but stumbled on document upload confirmation and understanding next steps after submission.",
  categorized: {
    workflowInteraction: {
      good: ["Primary navigation was easy to find."],
      bad: ["Users lost their place after being interrupted mid-flow."],
    },
    visualDesign: {
      good: ["Form fields were visually distinct and easy to scan."],
      bad: ["No visible loading state during file upload."],
    },
    mentalModel: {
      good: ["Users correctly understood the account-opening goal."],
      bad: ['"Reference number" field wording confused most participants.'],
    },
  },
  generatedAt: new Date().toISOString(),
};

function susBand(score: number): string {
  if (score <= 50) return "Poor";
  if (score <= 67) return "OK";
  if (score <= 80) return "Good";
  return "Excellent";
}

function averageSeqByTask(scores: ScoresData): { task: string; avgSeq: number }[] {
  const byTask = new Map<string, number[]>();
  for (const s of scores.taskScores) {
    const list = byTask.get(s.task) ?? [];
    list.push(s.seq);
    byTask.set(s.task, list);
  }
  return Array.from(byTask, ([task, seqs]) => ({
    task,
    avgSeq: Math.round((seqs.reduce((a, b) => a + b, 0) / seqs.length) * 10) / 10,
  }));
}

export default async function InsightsPage() {
  const [realAnalysis, studyMetadata, hypothesisTasks, scores, documents] =
    await Promise.all([
      getAnalysis(),
      getStudyMetadata(),
      getHypothesisTasks(),
      getScores(),
      getDocuments(),
    ]);

  const analysis = realAnalysis ?? SAMPLE_ANALYSIS;
  const isSample = !realAnalysis;
  const interviewCount = documents.filter((d) => d.type === "interview").length;
  const seqRows = averageSeqByTask(scores);
  const overallSus =
    scores.susScores.length > 0
      ? Math.round(
          scores.susScores.reduce((sum, s) => sum + s.score, 0) /
            scores.susScores.length,
        )
      : null;

  return (
    <main className="mx-auto max-w-5xl px-8 py-10">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-semibold text-navy-950">Insights</h1>
        {isSample && (
          <span className="rounded-full bg-orange-soft px-3 py-1 text-xs font-medium text-orange">
            Sample data
          </span>
        )}
      </div>
      {isSample && (
        <p className="mt-1 text-sm text-navy-600">
          These are example insights.{" "}
          <Link href="/upload" className="font-medium text-blue hover:underline">
            Upload your research
          </Link>{" "}
          to generate real ones.
        </p>
      )}

      <div className="mt-6 space-y-5">
        <section className="rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
            Overview
          </h2>
          {studyMetadata ? (
            <>
              <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-navy-600">Research period</p>
                  <p className="mt-1 font-medium text-navy-950">
                    {studyMetadata.researchPeriod}
                  </p>
                </div>
                <div>
                  <p className="text-navy-600">Methodology</p>
                  <p className="mt-1 font-medium text-navy-950">
                    {studyMetadata.methodology}
                  </p>
                </div>
                <div>
                  <p className="text-navy-600">Mode</p>
                  <p className="mt-1 font-medium text-navy-950">{studyMetadata.mode}</p>
                </div>
                <div>
                  <p className="text-navy-600">Duration</p>
                  <p className="mt-1 font-medium text-navy-950">
                    {studyMetadata.duration}
                  </p>
                </div>
              </div>
              {hypothesisTasks.length > 0 && (
                <p className="mt-4 text-sm text-navy-600">
                  Tested:{" "}
                  {hypothesisTasks
                    .slice()
                    .sort((a, b) => a.order - b.order)
                    .map((t) => t.label)
                    .join(" → ")}
                </p>
              )}
            </>
          ) : (
            <p className="mt-4 text-sm text-navy-600">
              No study details yet.{" "}
              <Link href="/upload" className="font-medium text-blue hover:underline">
                Add study details
              </Link>
              .
            </p>
          )}
        </section>

        <section className="rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
            Participants
          </h2>
          <p className="mt-3 text-2xl font-semibold text-navy-950">{interviewCount}</p>
          <p className="text-sm text-navy-600">
            participant{interviewCount === 1 ? "" : "s"} interviewed
          </p>
        </section>

        <section className="rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
            Journey Tested
          </h2>
          {hypothesisTasks.length > 0 ? (
            <div className="mt-4">
              <JourneyDiagram tasks={hypothesisTasks} taskScores={scores.taskScores} />
            </div>
          ) : (
            <p className="mt-4 text-sm text-navy-600">
              No hypothesis/task doc yet.{" "}
              <Link href="/upload" className="font-medium text-blue hover:underline">
                Upload one
              </Link>{" "}
              to see the journey diagram.
            </p>
          )}
        </section>

        <section className="rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
            Findings
          </h2>
          <p className="mt-4 text-sm text-navy-950">{analysis.findingsSummary}</p>
          <div className="mt-6 grid grid-cols-3 gap-5">
            {(
              [
                ["Workflow & Interaction", analysis.categorized.workflowInteraction],
                ["Visual Design & Interaction", analysis.categorized.visualDesign],
                ["Mental Model", analysis.categorized.mentalModel],
              ] as const
            ).map(([label, findings]) => (
              <div key={label}>
                <p className="text-sm font-medium text-navy-950">{label}</p>
                <ul className="mt-2 space-y-1.5">
                  {findings.good.map((point, i) => (
                    <li key={`good-${i}`} className="text-xs text-navy-600">
                      <span className="mr-1 text-mint">&#10003;</span>
                      {point}
                    </li>
                  ))}
                  {findings.bad.map((point, i) => (
                    <li
                      key={`bad-${i}`}
                      className="border-l-2 border-orange pl-2 text-xs text-navy-600"
                    >
                      {point}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
            Scores
          </h2>
          {seqRows.length > 0 || overallSus !== null ? (
            <div className="mt-4 grid grid-cols-2 gap-6">
              <div>
                <p className="text-sm font-medium text-navy-950">SEQ per task</p>
                <table className="mt-2 w-full text-sm">
                  <tbody>
                    {seqRows.map((row) => (
                      <tr key={row.task} className="border-b border-navy-950/5">
                        <td className="py-1.5 text-navy-950">{row.task}</td>
                        <td className="py-1.5 text-right font-medium text-navy-950">
                          {row.avgSeq}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <p className="text-sm font-medium text-navy-950">
                  SUS per participant
                  {overallSus !== null && (
                    <span className="ml-2 text-xs font-normal text-navy-600">
                      (avg {overallSus} &mdash; {susBand(overallSus)})
                    </span>
                  )}
                </p>
                <table className="mt-2 w-full text-sm">
                  <tbody>
                    {scores.susScores.map((row) => (
                      <tr key={row.participant} className="border-b border-navy-950/5">
                        <td className="py-1.5 text-navy-950">{row.participant}</td>
                        <td className="py-1.5 text-right font-medium text-navy-950">
                          {row.score}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-navy-600">
              No scores yet.{" "}
              <Link href="/upload" className="font-medium text-blue hover:underline">
                Upload a scores file
              </Link>
              .
            </p>
          )}
        </section>
      </div>

      <div className="mt-6 flex items-center gap-3">
        <Link
          href="/ask"
          className="inline-flex items-center justify-center rounded-lg bg-orange px-4 py-2 text-sm font-medium text-white hover:bg-orange-soft hover:text-orange"
        >
          Ask the Agent
        </Link>
        {!isSample && (
          <a
            href="/api/export-deck"
            download="insights-deck.pptx"
            className="inline-flex items-center justify-center rounded-lg bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark"
          >
            Download PPT
          </a>
        )}
      </div>
    </main>
  );
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Manually verify the sample-data state**

Run: `npm run dev`, restart it fresh (or hit `/api/clear`) so no real data exists yet, open `http://localhost:3000/insights`.
Expected: all 5 sections render with their empty/sample states — Overview shows "Add study details", Participants shows 0, Journey Tested shows "No hypothesis/task doc yet", Findings shows the sample findings with "Sample data" badge, Scores shows "No scores yet".

- [ ] **Step 4: Manually verify the full real-data state**

With the dev server still running:

```bash
curl -s -X POST http://localhost:3000/api/study-metadata -H "Content-Type: application/json" -d "{\"researchPeriod\":\"Sep 1-12, 2026\",\"methodology\":\"Moderated remote UT\",\"mode\":\"Remote\",\"duration\":\"45 min\"}"
printf 'Task 1: Open a new account\nTask 2: Upload your ID\n' > /tmp/tasks.txt
curl -s -X POST http://localhost:3000/api/upload-hypothesis -F "file=@/tmp/tasks.txt"
curl -s -X POST http://localhost:3000/api/upload -F "files=@public/sample-data/interview-1.txt" -F "types=interview"
printf 'Participant,Task,SEQ,Success,SUS\nP1,Open a new account,6,TRUE,72\nP1,Upload your ID,3,FALSE,\n' > /tmp/scores.csv
curl -s -X POST http://localhost:3000/api/upload-scores -F "file=@/tmp/scores.csv"
curl -s -X POST http://localhost:3000/api/analyze
```

Then open `http://localhost:3000/insights` in a browser. Expected: no "Sample data" badge; Overview shows the 4 fields plus "Tested: Open a new account → Upload your ID"; Participants shows 1; Journey Tested shows 2 colored steps (first mint/green at 100%, second orange at 0%); Findings shows a real narrative plus the 3 categorized blocks; Scores shows the SEQ table (2 rows) and SUS table (1 row, P1: 72, "avg 72 — Good"); the "Download PPT" button is visible.

- [ ] **Step 5: Commit**

```bash
git add app/insights/page.tsx
git commit -m "feat: restructure insights page into 5-section UT report

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 8: Full end-to-end verification and cleanup

**Files:** none (verification only)

**Interfaces:** none

- [ ] **Step 1: Run the full lint and build**

```bash
npx eslint .
npm run build
```

Expected: both clean, no errors. Confirm the route table still shows `/insights` as dynamic (`ƒ`) and lists the two new API routes (`/api/upload-hypothesis`, `/api/upload-scores`, `/api/study-metadata`).

- [ ] **Step 2: Clean up any leftover scratch/test files**

Run: `git status --short` and confirm nothing unexpected is left over from Task 3's vision test (the scratch files should already be deleted per that task's instructions) or from manual `curl` testing (`/tmp/*.txt`, `/tmp/*.csv` are outside the repo and don't need cleanup).

- [ ] **Step 3: Verify `clearAll()` wipes the new data too**

With real data loaded from Task 7's Step 4 still in the store:

```bash
curl -s -X POST http://localhost:3000/api/clear
curl -s http://localhost:3000/api/study-metadata
```

Expected: `{ "metadata": null }`. Then reload `/insights` in a browser and confirm it's back to the sample-data empty state from Task 7's Step 3.

- [ ] **Step 4: Commit if anything is outstanding**

```bash
git status --short
```

If clean, this task needs no commit.
