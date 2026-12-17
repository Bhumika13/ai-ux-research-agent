# Structured Usability-Testing Report — Design

## Purpose

Replace the current free-form Insights page (theme bars + pain-point list) with a structured 5-section usability-testing report: study overview, participant count, a tested-journey diagram, categorized findings, and standardized score tables (SEQ/SUS). This requires new inputs (study metadata, a hypothesis/task doc, a scores file) alongside the existing research-file upload.

**Scope:** the `/insights` web page only. The PPTX deck export (`lib/deck.ts`) is explicitly out of scope for this pass — `AnalysisResult`'s existing `themes`/`painPoints` fields are kept unchanged so the deck export keeps working without modification. `askAgent()` (Ask the Agent) is also unchanged in this pass.

## Current State (for context)

- `lib/types.ts`: `Document { id, filename, type: "interview"|"survey", content, uploadedAt }`, `AnalysisResult { themes: Theme[], painPoints: string[], generatedAt }`.
- `lib/store.ts`: a generic `kv_store(key, value)` table (Turso when `TURSO_DATABASE_URL`/`TURSO_AUTH_TOKEN` are set, in-memory fallback otherwise) with typed get/set functions per concept (documents, analysis, chat history), plus `clearAll()`.
- `lib/openai.ts`: `analyzeDocuments(docs)` → `AnalysisResult`; `summarizeAnalysis(analysis)` → deck summary; `transcribeAudio(file)`; `askAgent(question, docs, analysis)`. All calls use `MODEL = "gpt-5.4-nano"` via Chat Completions.
- `components/UploadForm.tsx` / `app/api/upload/route.ts`: multi-file research upload (`.txt/.csv/.xlsx` + audio via Whisper transcription), plus "load sample files" buttons.
- `app/insights/page.tsx`: renders `themes` as percentage bars and `painPoints` as a list, with a sample-data fallback when no real analysis exists yet.

## New Data Model (`lib/types.ts` additions)

```typescript
export interface StudyMetadata {
  researchPeriod: string; // free text, e.g. "Sep 1 - Sep 12, 2026"
  methodology: string;    // free text, e.g. "Moderated remote usability testing"
  mode: string;           // free text, e.g. "Remote via video call"
  duration: string;       // free text, e.g. "45 minutes per session"
}

export interface HypothesisTask {
  order: number;
  label: string;
}

export interface TaskScore {
  participant: string;
  task: string;
  seq: number;      // 1-7, Single Ease Question
  success: boolean; // task success (SAS)
}

export interface SusScore {
  participant: string;
  score: number; // 0-100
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

`AnalysisResult` gains two new required fields, additive to the existing ones:

```typescript
export interface AnalysisResult {
  themes: Theme[];             // unchanged, still used by lib/deck.ts
  painPoints: string[];        // unchanged, still used by lib/deck.ts
  categorized: CategorizedFindings;
  findingsSummary: string;     // narrative paragraph referencing task success rates
  generatedAt: string;
}
```

## Store Additions (`lib/store.ts`)

Same pattern as existing keys — one constant, one pair of get/set functions, `null`/empty default when unset:

```typescript
const STUDY_METADATA_KEY = "research:study-metadata";
const HYPOTHESIS_TASKS_KEY = "research:hypothesis-tasks";
const SCORES_KEY = "research:scores";

setStudyMetadata(data: StudyMetadata): Promise<void>
getStudyMetadata(): Promise<StudyMetadata | null>

setHypothesisTasks(tasks: HypothesisTask[]): Promise<void>
getHypothesisTasks(): Promise<HypothesisTask[]>          // [] if unset

setScores(data: ScoresData): Promise<void>
getScores(): Promise<ScoresData>                          // { taskScores: [], susScores: [] } if unset
```

`clearAll()` is extended to also delete these three keys (Turso path) / reset them (in-memory path), so the existing "Clear research data" button on the Dashboard wipes everything including the new inputs.

## Upload Screen Changes

Three new pieces, composed as separate small components alongside the existing `UploadForm` (kept as-is for research files) rather than growing one large file:

### 1. `components/StudyDetailsForm.tsx` (new)

Four plain text inputs (research period, methodology, mode, duration). On submit (or on blur, batched), `POST /api/study-metadata` with the JSON body; a small "Saved" confirmation. No AI involved — these are researcher-entered facts.

### 2. `components/HypothesisUpload.tsx` (new)

Single-file input accepting `.txt`, `.docx`, `.jpg`, `.png`. On selection, uploads immediately to `POST /api/upload-hypothesis`. Optional — the Upload screen works fine without it (Section 3 just won't render). Single-file by nature (one task doc per study), unlike the research-files input which is multi-file.

### 3. `components/ScoresUpload.tsx` (new)

Single-file input accepting `.csv`/`.xlsx`. On selection, uploads to `POST /api/upload-scores`. Optional — its absence means Section 4's task-success narrative and Section 5's tables show an empty state instead.

**Bulk upload** (multiple research files at once) is already supported today via the existing multi-file `<input>` and "load sample files" buttons — no changes needed there.

## New API Routes

### `POST /api/study-metadata`

Body: `StudyMetadata` JSON. Calls `setStudyMetadata`. Returns `{ metadata: StudyMetadata }`.

### `POST /api/upload-hypothesis`

Accepts one file via `multipart/form-data`. Branches on extension:
- `.txt`: read as plain text.
- `.docx`: extract raw text with `mammoth` (new dependency, added for this one purpose — same pattern as `exceljs` being added earlier in this project for `.xlsx`).
- `.jpg`/`.png`: base64-encode and pass to a new `lib/openai.ts` function that sends an image content block to the model for OCR + task-list extraction.

Both paths call a new `lib/openai.ts` function `extractHypothesisTasks(...)` which prompts for a JSON array of `{order, label}` steps (same `extractJson` helper pattern already in `lib/openai.ts`). Stores via `setHypothesisTasks`. Returns `{ tasks: HypothesisTask[] }`. On failure, returns a 502 with a clear error message (matching the existing `transcribeAudio` failure-handling pattern in `app/api/upload/route.ts`).

**Risk flagged during design:** whether `gpt-5.4-nano` accepts image content blocks is unverified. This will be tested directly (a real vision call with a real image) as the first step of implementing this piece; if it 400s, the fallback is to ask which vision-capable model to use for this one call only (`MODEL` stays the same everywhere else).

### `POST /api/upload-scores`

Accepts one file (`.csv`/`.xlsx`). Expected shape — a single flat table:

| Participant | Task | SEQ | Success | SUS |
|---|---|---|---|---|
| P1 | Open account | 6 | TRUE | 72 |
| P1 | Upload ID | 3 | FALSE | |
| P2 | Open account | 5 | TRUE | 58 |

- Every row with a `Task`+`SEQ` value becomes a `TaskScore`.
- `SUS` is per-participant, not per-task — only needs to appear once per participant (any row); parsing dedupes by `Participant`, taking the first non-empty `SUS` value seen.
- `.csv` parsed with a small dedicated parser (header-row column mapping, not the existing free-text `parseCsvToText`, since this needs structured fields). `.xlsx` parsed with `ExcelJS` (already a dependency), reading the first worksheet with the same column mapping.

Stores via `setScores`. Returns `{ scores: ScoresData }`. Malformed rows (missing required columns) are skipped rather than failing the whole upload; if zero valid rows result, return a 400 with an error naming the expected columns.

## Analysis Pipeline Changes (`lib/openai.ts`)

`analyzeDocuments(docs)` is extended (single call, richer JSON schema) to also request `categorized` and `findingsSummary` fields on top of the existing `themes`/`painPoints`. The task-success context (aggregated from `getScores()`) is passed into the prompt so `findingsSummary` can reference real numbers (e.g., "3 of 5 participants failed the upload-ID task"). The system prompt fixes the three category names exactly as `workflowInteraction` ("Workflow & Interaction"), `visualDesign` ("Visual Design & Interaction"), `mentalModel` ("Mental Model"), each asking for concise good/bad bullet points (1-4 each, empty array allowed).

`app/api/analyze/route.ts` is updated to fetch `getScores()` alongside `getDocuments()` and pass both into `analyzeDocuments`.

## Journey Diagram (`components/JourneyDiagram.tsx`, new)

Presentational component, no client-side state. Props: `tasks: HypothesisTask[]`, `taskScores: TaskScore[]`. Renders a horizontal flex row of step boxes (task label, ordered), separated by a small arrow glyph, each colored by that task's success rate (successes ÷ total attempts among `taskScores` rows matching the task name):

- ≥70% success → mint background (good)
- <70% success → orange-soft background with orange text (needs attention)
- no matching scores for that task name → neutral navy-950/5 background (no data)

Matching is by exact, case-insensitive task-name string match between the hypothesis doc's step labels and the scores file's `Task` column. No fuzzy matching in this pass — a mismatch just renders that step as "no data" rather than guessing.

## Insights Page Restructure (`app/insights/page.tsx`)

Five sections, each independently handling its own "no data yet" state (so partial setup — e.g., research files uploaded but no scores file yet — still renders a useful page rather than an all-or-nothing gate):

1. **Overview** — `StudyMetadata`'s four fields in a small 2×2 grid, plus a one-line description of what was tested (the ordered task labels from `getHypothesisTasks()`, joined, e.g. "Tested: Open account → Upload ID → Submit application"; omitted if no hypothesis doc was uploaded). This is independent of Section 4's `findingsSummary` — Section 1 states what was tested, Section 4 narrates what was found. Empty state (no study metadata saved): "Add study details" linking to Upload.
2. **Participants** — a single stat tile, `documents.filter(d => d.type === "interview").length` interviews. No AI call.
3. **Journey diagram** — `JourneyDiagram` component, fed by `getHypothesisTasks()` + `getScores().taskScores`. Empty state (no hypothesis doc uploaded): "Upload a hypothesis/task doc to see the journey diagram" linking to Upload.
4. **Findings** — `findingsSummary` narrative paragraph, then the three `categorized` blocks (label, good bullets, bad bullets — bad items keep the existing orange left-border treatment already used for pain points; good items get a plain check-style bullet). Empty state (no analysis yet): same sample-data fallback pattern the page already uses.
5. **Scores** — SEQ table (Task | Avg SEQ, computed client-side from `taskScores` grouped by task), SUS table (Participant | SUS score, direct from `susScores`), and an overall average SUS mapped to a simplified 4-band scale: **Poor** (<51), **OK** (51-67), **Good** (68-80), **Excellent** (81-100). Empty state (no scores file uploaded): "Upload a scores file" linking to Upload.

The existing sample-data fallback (`SAMPLE_ANALYSIS`) is extended to also provide plausible sample values for the new fields, so the page still looks complete before any real data exists.

## Error Handling

- Hypothesis doc extraction failure (bad OCR, unreadable doc) → 502 with a clear message; Section 3 keeps showing its "not uploaded yet" empty state rather than a broken diagram.
- Scores file with zero parseable rows → 400 naming the expected columns.
- Missing `TURSO_*` env vars (local dev) → all three new store keys fall back to in-memory, same as existing keys — no special-casing needed since `lib/store.ts`'s pattern already handles this generically.

## Testing

Manual, consistent with this project's existing approach (no automated test suite): run locally, fill in study details, upload a sample hypothesis doc (text and, separately, an image) and a sample scores CSV alongside research files, run analysis, and confirm all 5 sections render correctly — including each section's empty state when its input is omitted.

## Out of Scope

- `lib/deck.ts` / PPTX export — not restructured in this pass.
- `askAgent()` — not updated to reference the new categorized findings or scores in this pass.
- Fuzzy/AI-assisted matching between hypothesis-doc task names and scores-file task names.
- Multi-participant detection within a single transcript file (one file = one participant, per existing convention).
