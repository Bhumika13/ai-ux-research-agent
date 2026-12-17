# Study Setup and Uploads (Rules 1–2) — Design

## Purpose

Implement Rules 1 and 2 of *AI UX Research Agent — Rules for review before changes (v1 draft)*: structured study setup, per-participant sessions, multi-file upload with participant tagging, per-file status, and transcript review before analysis. This is part 1 of 4; it lays the foundation the later parts depend on — every transcript line ends up with a speaker, a role (participant / moderator / other), and a source position (timestamp, page, or line).

| Part | Rules | Status |
|---|---|---|
| **1. Study setup and uploads** | 1, 2 | **This spec** |
| 2. Scores | 3, 4 | Later |
| 3. Findings | 5.1–5.6 | Later |
| 4. Verbatims and researcher review | 5.7, cross-cutting | Later |

**Scope:** Upload page, transcript review page, file/participant/study storage, the audio pipeline, the "ready to analyse" gate, the Insights header, and the Dashboard counts. Analysis, scores, findings, the journey diagram, the deck export, and Ask the Agent keep their current behaviour, fed through an adapter (see *Compatibility*).

## Decisions Made During Design

- **One session per participant.** Each participant (P1, P2, …) has one mode and one duration, and any number of files.
- **Study-wide files.** CSV/XLSX files may be tagged "Study-wide" instead of a participant, because SUS and survey exports usually hold one row per participant. This is the only exception to "every file is tagged to a participant".
- **Duration** is pre-filled from the audio length and editable; sessions without audio are typed in.
- **Transcript review** lets the researcher assign speaker roles and correct text. Edited segments keep their original text and are marked edited.
- **No participant guessing.** Files are never auto-assigned from their filename (except the built-in sample data).
- **Long recordings (30–60 min, 20–60 MB)** are uploaded directly to Vercel Blob and transcribed server-side in chunks, because they exceed both Vercel's 4.5 MB request-body limit and OpenAI's 25 MB transcription limit.
- **Transcription model:** `gpt-4o-transcribe-diarize` (confirmed available on the account), which returns timestamped, speaker-labelled segments.

## Current State (for context)

- `components/UploadForm.tsx` sends all files in **one** `multipart/form-data` request to `POST /api/upload`, tagged only as interview/survey. Audio is transcribed with `whisper-1` into plain text (no timestamps, no speakers). On Vercel, any request over 4.5 MB fails, so real recordings cannot be uploaded at all.
- `lib/store.ts` keeps everything in a `kv_store(key, value)` table in Turso (in-memory when Turso env vars are absent). Documents are one JSON array under `research:documents`.
- `components/StudyDetailsForm.tsx` stores four free-text fields (`researchPeriod`, `methodology`, `mode`, `duration`) under `research:study-metadata`.
- `lib/analysis.ts` (`runAnalysis`) and `lib/openai.ts` consume `Document[]`; `extractSessionScores` uses the document filename as the participant label.

## Data Model (`lib/types.ts`)

```typescript
export type Methodology =
  | "usability-test"
  | "user-interview"
  | "contextual-inquiry"
  | "diary-study"
  | "survey"
  | "other";

export interface StudySetup {
  startDate: string | null;        // ISO date, "2026-10-01"
  endDate: string | null;
  methodology: Methodology | null;
  methodologyOther: string;        // required when methodology === "other"
}

export type SessionMode = "online" | "in-person";

export interface Participant {
  id: string;                      // uuid
  label: string;                   // "P1", "P2", … assigned in creation order, never reused
  mode: SessionMode | null;
  durationMinutes: number | null;
  durationSource: "audio" | "manual" | null;
}

export type FileKind = "audio" | "transcript" | "pdf" | "table";
export type FileStatus = "uploaded" | "processing" | "ready" | "failed";
export type SpeakerRole = "participant" | "moderator" | "other";

export interface Segment {
  id: string;
  speaker: string;                 // "A", "B" (audio) or the prefix name ("Interviewer") or "Notes"
  text: string;
  originalText?: string;           // set only when the researcher edited the text
  startSec?: number;               // audio
  endSec?: number;                 // audio
  page?: number;                   // pdf
  line?: number;                   // text files
}

export interface ResearchFile {
  id: string;
  filename: string;
  kind: FileKind;
  sizeBytes: number;
  blobPathname: string | null;     // original in Vercel Blob (null for legacy files)
  participantId: string | "study" | null;   // "study" allowed only for kind === "table"
  status: FileStatus;
  error: string | null;
  statusChangedAt: string;         // ISO; used to detect stuck processing
  durationSec: number | null;      // audio only
  segments: Segment[];             // transcript / pdf / audio
  tableText: string | null;        // table only: rows as "a | b | c" lines
  speakerRoles: Record<string, SpeakerRole>;
  reviewed: boolean;               // always true for tables
  uploadedAt: string;
}
```

Extension → kind: `.mp3 .wav .m4a` → audio; `.txt .md .docx` → transcript; `.pdf` → pdf; `.csv .xlsx` → table. Anything else is rejected before upload with a message naming the file.

## Storage (`lib/store.ts`)

| Key | Value |
|---|---|
| `research:study` | `StudySetup` |
| `research:participants` | `Participant[]` |
| `research:file:<id>` | `ResearchFile` — **one row per file** so parallel uploads/processing never overwrite each other |

New functions: `getStudySetup/setStudySetup`, `getParticipants/setParticipants`, `listFiles()` (Turso: `WHERE key LIKE 'research:file:%'`; memory: a `Map`), `getFile(id)`, `putFile(file)`, `deleteFile(id)`. `clearAll()` also clears these keys and deletes every file's blob.

**Legacy data.** On first `listFiles()` call, if `research:documents` exists, each legacy `Document` becomes a `ResearchFile` (`kind: "transcript"`, `status: "ready"`, `participantId: null`, segments parsed from its text as in *Text files* below, `reviewed: false`), then the legacy key is deleted. The old `research:study-metadata` is ignored (its free text cannot map to dates); the researcher re-enters study setup.

## Upload and Processing Pipeline

### Upload (per file, in parallel, max 3 at a time)

1. The browser uploads the file straight to Vercel Blob with `upload()` from `@vercel/blob/client`, showing progress. `POST /api/files/upload-token` issues the token via `handleUpload`, allowing only the accepted content types and at most 500 MB. Blobs are stored **private** if the Blob store supports it (confirmed in the spike); otherwise public with random suffixes, and the risk is noted to the user.
2. The browser calls `POST /api/files` with `{ filename, sizeBytes, blobPathname }` → creates the record with `status: "uploaded"`, `participantId: null`.
3. The browser calls `POST /api/files/:id/process` (`maxDuration = 300`). The route sets `processing`, does the work below, and sets `ready` or `failed` with an error message.

While any file is `uploaded`/`processing`, the Upload page polls `GET /api/files` every 3 seconds. `GET /api/files` marks any file that has been `processing` for more than 10 minutes as `failed` ("Processing timed out — retry").

### Audio (`lib/audio.ts`)

1. Download the blob to `/tmp`.
2. `ffmpeg-static`: read the duration; re-encode to mono 16 kHz MP3 (~32 kbps); split into 120-second chunks. (Changed from 600 s after the spike: the diarize model runs at ~0.4x real time, so a 600 s chunk alone took ~246 s; 120 s chunks all in parallel transcribed a 30-minute recording on Vercel in 157 s.)
3. Transcribe chunk 1 with `gpt-4o-transcribe-diarize` (`response_format: "diarized_json"`, `chunking_strategy: "auto"`). From its result, cut a 3–8 second reference clip for each speaker.
4. Transcribe the remaining chunks in parallel (max 40 at a time — a 60-minute session is 30 chunks, so all run at once), passing `known_speaker_names` / `known_speaker_references` from step 3 so labels stay consistent. If the API rejects references, chunks are transcribed without them and their labels are suffixed with the chunk number ("A·2") so no two different speakers are merged silently.
5. `mergeChunks()` offsets every segment by its chunk's start time and concatenates them in order.
6. Set `durationSec`; if the file's participant has `durationSource !== "manual"`, set their `durationMinutes` (rounded) and `durationSource: "audio"`. Also done when an audio file is later assigned to a participant.

### Text files (`.txt .md .docx`)

`.docx` text is extracted with `mammoth` (already a dependency). `parseSpeakerLines()` splits text into lines; a line starting with `Name:` (up to 40 characters before the colon, e.g. `Interviewer:`, `P1:`, `Moderator:`) starts a new segment for that speaker; following lines without a prefix continue the previous segment. Each segment records its first `line` number. A file with no prefixes at all becomes `Notes` segments (one per paragraph).

### PDF

Text is extracted per page with `unpdf` (serverless-friendly). Each page is run through `parseSpeakerLines()` and segments record `page`. A PDF with no speaker prefixes is `Notes`.

### Tables (`.csv .xlsx`)

Parsed into `tableText` with the existing CSV/XLSX logic (moved from `app/api/upload/route.ts` into `lib/tables.ts`). `reviewed: true` immediately — tables have no transcript to review.

### Speaker role defaults

`Notes` → `other`. Prefix names matching `interviewer|moderator|facilitator|researcher` (case-insensitive) default to `moderator`; `participant|P\d+|user|respondent` default to `participant`. Audio speakers have no default. Defaults are suggestions the researcher sees and can change during review.

## API Routes

| Route | Purpose |
|---|---|
| `GET /api/study`, `PUT /api/study` | Study setup |
| `GET /api/participants`, `POST /api/participants`, `PATCH /api/participants/:id` | List / create (next label) / update mode and duration (a manual duration sets `durationSource: "manual"`) |
| `POST /api/files/upload-token` | Vercel Blob client-upload token |
| `GET /api/files`, `POST /api/files` | List (with stuck-processing check) / create record |
| `PATCH /api/files/:id` | `participantId`, `speakerRoles`, segment text edits (`{ segmentId, text }`, or `{ segmentId, revert: true }`), `reviewed` |
| `POST /api/files/:id/process` | Process or retry |
| `DELETE /api/files/:id` | Remove record and blob |
| `GET /api/files/:id/audio` | Streams the original audio (with HTTP Range support) for the review player, so private blobs never need a public URL |
| `GET /api/readiness` | The blocker list (see below) |

Removed: `POST /api/upload`, `GET /api/documents`, `/api/study-metadata` (replaced by the routes above).

Validation: `participantId: "study"` is rejected for non-table files; setting `reviewed: true` is rejected unless at least one speaker has role `participant` (tables excepted).

## Readiness Gate (`lib/readiness.ts`, pure)

`getBlockers(study, participants, files): Blocker[]`, each `{ message, href }`. Blocks when:

- start date, end date, or methodology is missing; end date before start date; methodology is "other" with no description;
- there are no files;
- a file has no participant ("2 files need a participant");
- a file is `uploaded`/`processing` ("1 file is still processing") or `failed` ("session2.mp3 failed — retry or remove");
- a non-table file is not reviewed ("P3: interview.mp3 transcript not reviewed");
- a participant with files has no mode (duration is optional);
- a participant has no files (prompt to remove or add files).

The Upload page's checklist and `POST /api/analyze` both use `getBlockers`; `/api/analyze` returns `400 { error, blockers }` when the list is not empty. The Analysis page shows the blockers with links instead of the Run button.

## Duration Flag (`lib/durations.ts`, pure)

`durationFlags(participants)`: with at least 3 participants that have a duration, a session is flagged when its duration is under 50% or over 150% of the average of the **other** sessions. Message: "Much shorter than average (avg 42 min)" / "Much longer than average (avg 42 min)". Shown in the participants table and the Insights header.

## Upload Page (`app/upload/page.tsx`)

Top to bottom:

1. **Study setup** (`components/StudySetupForm.tsx`, replaces `StudyDetailsForm`): start/end date inputs, methodology `<select>` with an "Other" text box, autosave on change with a "Saved" note, ✓ when complete. The hypothesis upload (`HypothesisUpload`) stays in this card.
2. **Files** (`components/FileUploader.tsx`, replaces `UploadForm`): multi-select/drop zone; one row per file with name, kind, size, progress bar, status chip, participant `<select>` (existing participants, "+ New participant", and "Study-wide" for tables), and actions *Review transcript* / *Retry* / *Remove*. Untagged rows are highlighted with "Assign a participant".
3. **Participants** (`components/ParticipantsTable.tsx`): label, mode select, duration input (with a "from audio" tag), file count, duration flag.
4. **Ready to analyse** (`components/ReadinessChecklist.tsx`): blockers with links, and the *Continue to analysis* button, disabled until clear.

Existing "Clear all" moves into the Files card and calls `/api/clear`.

**Sample data.** "Use sample research files" and "Use sample audio" upload the bundled files through the same pipeline. Each sample interview file (text or audio) is assigned automatically to a new participant (next free label), and `survey-1.csv` to Study-wide — the only case where files are assigned without the researcher choosing. Sample text files' default speaker roles are accepted and marked reviewed; sample audio is left for the researcher to review, which demonstrates that step.

## Transcript Review Page (`app/upload/review/[fileId]/page.tsx`)

- **Speakers** panel: each speaker label with its first line as a hint and a role `<select>`.
- **Transcript**: one row per segment — position (`12:45`, `p.3`, or `line 40`), speaker chip coloured by role, and the text. Clicking text opens an inline editor; saved edits show an "edited" badge with *Revert*.
- **Audio player** (audio files): clicking a timestamp seeks the player (`/api/files/:id/audio`) to that segment.
- **Mark as reviewed** (disabled until a speaker has the participant role) returns to the Upload page.

## Compatibility Adapter (`lib/analysisDocuments.ts`, pure)

`toAnalysisDocuments(participants, files): Document[]` turns ready, reviewed files into the `Document[]` that analysis, scores, the deck, and Ask the Agent already consume:

- **One interview document per participant**, `filename` = the participant label ("P1", so score tables show P1, P2), content = all their files' segments in order, each line as `[12:45] Participant: text`, `[12:50] Moderator: text`, or `Notes: text`, using roles (the speaker letter is replaced by the role name; edited text is used).
- **One survey document per table file**, content = `tableText`, `filename` = the original filename.

`runAnalysis`, `lib/deck.ts`, and `app/api/ask` call this instead of `getDocuments()`. Analysis prompts and score extraction are otherwise unchanged in this part.

## Insights and Dashboard

- **Insights header** (replaces the Overview section): research period ("1–10 Oct 2026"), methodology label, "6 sessions · 4 online, 2 in person", average session length, and any flagged sessions. The Participants tile counts participants that have at least one ready file.
- **Dashboard** stats count participants and files from the new store instead of documents.

## Error Handling

- Unsupported file type → rejected in the browser before upload, naming the file.
- Blob upload failure → row shows "Upload failed" with *Retry* (re-uploads) and *Remove*.
- Processing failure → `failed` with a specific message: "Could not read this PDF", "Transcription failed (OpenAI error 429) — retry", "Audio could not be decoded", etc. Nothing is skipped; a failed file blocks analysis until retried or removed.
- Stuck processing (> 10 min) → `failed` with "Processing timed out — retry".
- Deleting a file deletes its blob; a blob-delete failure is logged but does not block removing the record.

## Testing

Add **Vitest** (dev dependency, `npm test`). Unit tests for the pure modules:

- `parseSpeakerLines` — prefixes, continuation lines, no-prefix notes, line numbers, PDF pages.
- `mergeChunks` — timestamp offsets, ordering, label suffixing when references are unavailable.
- `durationFlags` — thresholds, fewer than 3 sessions, average of the *other* sessions.
- `getBlockers` — every blocker, and an empty list for a complete study.
- `toAnalysisDocuments` — one doc per participant, role names, edited text, table docs, exclusion of unreviewed files.
- Speaker role defaults.

The audio pipeline is verified by the spike and an end-to-end run on a Vercel preview.

## Spike (first implementation task)

On a Vercel **preview deployment**, with a real 30+ minute recording (a sample recording is acceptable instead of real participant audio):

1. Create the Blob store (with the user's approval) and confirm whether private access is available.
2. Upload the recording directly to Blob from the browser.
3. In a Vercel function: run `ffmpeg-static`, chunk the recording, transcribe the chunks with `gpt-4o-transcribe-diarize`, and confirm the total finishes within the 300-second limit.
4. Confirm `known_speaker_references` keeps labels consistent across chunks.

Report results before continuing. If ffmpeg cannot run in the function or the time limit is exceeded, stop and agree an alternative with the user before building further.

## Out of Scope (later parts)

- SEQ/SUS rules: source + timestamp next to scores, "add it now / leave blank", averages with n, problem-task flags, SUS from CSV/form only, the SUS bar chart (part 2).
- The 14 finding categories, severity summary, affected-participant counts, action points, filters (part 3).
- Verbatims, privacy masking in quotes, researcher editing of findings, the Verbatims tab (part 4).
- Multiple sessions per participant.
