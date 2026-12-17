# Study Setup and Uploads Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single-request upload with structured study setup, participant-tagged files uploaded directly to Vercel Blob, server-side processing (speaker-labelled audio transcription in chunks, text/DOCX/PDF/CSV extraction), transcript review, and a "ready to analyse" gate — Rules 1–2 of the research-agent rules.

**Architecture:** Files go browser → Vercel Blob (private) → a per-file record in the existing Turso key-value store → a per-file processing route that writes timestamped, speaker-labelled segments back to the record. Pure modules (speaker parsing, chunk merging, duration flags, readiness rules, file updates, the analysis adapter) hold the logic and are unit-tested with Vitest; routes and components stay thin. Existing analysis, scores, deck, and Ask the Agent keep working through an adapter that turns reviewed files into the `Document[]` they already consume.

**Tech Stack:** Next.js 16.3.4 (App Router, route handlers), React 19, TypeScript, Tailwind v4, Turso (`@libsql/client`), `@vercel/blob` 2.8.x, `ffmpeg-static` 5.x, `unpdf` 1.8.x, `mammoth`, `exceljs`, OpenAI SDK 6.49 (`gpt-4o-transcribe-diarize`), Vitest 5.x.

**Spec:** `docs/superpowers/specs/2026-10-09-study-setup-and-uploads-design.md`

## Global Constraints

- Next.js 16 conventions (see `AGENTS.md`): route-handler context is `ctx: RouteContext<'/api/files/[id]'>` with `const { id } = await ctx.params`; page `params` is a `Promise`. Read `node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md` before writing routes.
- Accepted extensions: `.mp3 .wav .m4a` (audio), `.txt .md .docx` (transcript), `.pdf` (pdf), `.csv .xlsx` (table). Anything else is rejected before upload.
- Max upload size: 500 MB. Audio chunk length: 120 seconds. Chunk transcription concurrency: 40. (Changed after the Task 1 spike, approved by the user: 600 s chunks timed out on Vercel.) Browser upload concurrency: 3.
- Processing route `maxDuration = 300`. A file `uploaded` or `processing` for more than 10 minutes is marked `failed`.
- Duration flag: only with ≥ 3 timed sessions; under 50% or over 150% of the average of the **other** sessions.
- Participant labels are `P1`, `P2`, … in creation order and are never reused, even after a participant is deleted.
- `participantId: "study"` (Study-wide) is allowed only for table files (`.csv`/`.xlsx`).
- Files are never assigned to a participant automatically, except the built-in sample data.
- Transcription model: `gpt-4o-transcribe-diarize`, `response_format: "diarized_json"`, `chunking_strategy: "auto"`. Analysis keeps `MODEL = "gpt-5.4-nano"`.
- UI uses the existing tokens in `app/globals.css` (`navy-*`, `blue`, `orange`, `mint`), matching existing cards (`rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm`).
- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Work on branch `feature/study-setup-uploads` (create it from `master` before Task 1).

## Review Focus

1. **A file whose upload or processing never finished** (browser closed after the blob upload, function killed) must not block analysis forever — a record left `uploaded` or `processing` for more than 10 minutes becomes `failed` with a retry message. Pinned in Task 4 (`markStale` tests).
2. **The same file uploaded twice** would be analysed twice — the uploader must warn and skip a file whose name and size match an existing file. Pinned in Task 4 (`isDuplicateUpload` tests).
3. **A recording with no speech** (silent, wrong file) would produce an empty transcript that can never be marked reviewed — it must fail with "No speech was found in this recording". Pinned in Task 6 (`assertHasSegments` tests).
4. **Study dates shown a day early** in time zones west of UTC (`new Date("2026-10-01")` is UTC midnight) — the Insights header must format dates in UTC. Pinned in Task 10 (`formatResearchPeriod` tests).
5. **A deleted participant's label being reused** (delete P3, add one → "P3" again) would mix two people in later reports — labels come from a stored counter. Pinned in Task 5 (store counter tests).

---

### Task 1: Spike — Blob uploads, ffmpeg, and speaker-labelled transcription on Vercel

Throwaway code to prove the audio path works on Vercel before building on it. **Requires the user:** approval to create the Blob store, and a go-ahead after the report.

**Files:**
- Create (throwaway, deleted in Task 11): `app/spike/page.tsx`, `app/api/spike/upload-token/route.ts`, `app/api/spike/transcribe/route.ts`, `scripts/make-long-sample.mjs`
- Modify: `package.json` (dependencies), `next.config.ts`

- [ ] **Step 1: Create the branch and install dependencies**

```bash
git checkout -b feature/study-setup-uploads
npm install
npm install @vercel/blob@^2.8.1 ffmpeg-static@^5.3.0 unpdf@^1.8.1
```
Expected: `node_modules/mammoth` now exists (it was missing from this checkout), and the three packages are added to `dependencies`.

- [ ] **Step 2: Create the private Blob store (ask the user first)**

Ask: "OK to create a private Vercel Blob store named `research-files` connected to production, preview, and development?" Only after a yes:

```bash
npx vercel blob create-store research-files --access private --yes
npx vercel env pull .env.development.local --environment=development --yes
```
Expected: the store is created and `BLOB_READ_WRITE_TOKEN` appears in `npx vercel env ls` for all three environments; `.env.development.local` (git-ignored by `.env*`) holds the token for `next dev`. Do **not** pull into `.env.local` — that would overwrite the local `OPENAI_API_KEY`. If `--access private` is rejected, re-run with `--access public` and record that private storage is unavailable.

- [ ] **Step 3: Bundle the ffmpeg binary with the processing routes**

Replace `next.config.ts` (it currently has no options) with:

```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // ffmpeg-static ships a native binary that the bundler must not inline.
  serverExternalPackages: ["ffmpeg-static"],
  outputFileTracingIncludes: {
    "/api/spike/transcribe": ["./node_modules/ffmpeg-static/ffmpeg"],
    "/api/files/[id]/process": ["./node_modules/ffmpeg-static/ffmpeg"],
  },
};

export default nextConfig;
```

- [ ] **Step 4: Write the spike routes and page**

`app/api/spike/upload-token/route.ts`:

```ts
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const body = (await request.json()) as HandleUploadBody;
  const json = await handleUpload({
    body,
    request,
    onBeforeGenerateToken: async () => ({
      allowedContentTypes: ["audio/*"],
      maximumSizeInBytes: 500 * 1024 * 1024,
      addRandomSuffix: true,
    }),
  });
  return NextResponse.json(json);
}
```

`app/api/spike/transcribe/route.ts`:

```ts
import { execFile } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { promisify } from "node:util";
import { get } from "@vercel/blob";
import ffmpegPath from "ffmpeg-static";
import OpenAI from "openai";

export const runtime = "nodejs";
export const maxDuration = 300;

const run = promisify(execFile);
const client = new OpenAI();

type Seg = { speaker: string; start: number; end: number; text: string };

async function transcribe(file: string, known?: { names: string[]; references: string[] }) {
  const result = await client.audio.transcriptions.create({
    file: createReadStream(file),
    model: "gpt-4o-transcribe-diarize",
    response_format: "diarized_json",
    chunking_strategy: "auto",
    ...(known ? { known_speaker_names: known.names, known_speaker_references: known.references } : {}),
  });
  return ((result as unknown as { segments?: Seg[] }).segments ?? []) as Seg[];
}

export async function POST(request: Request) {
  const t0 = Date.now();
  const { pathname, access } = (await request.json()) as { pathname: string; access: "private" | "public" };
  const blob = await get(pathname, { access });
  if (!blob || blob.statusCode !== 200) return Response.json({ error: "blob not found" }, { status: 404 });

  const dir = await mkdtemp(path.join(tmpdir(), "spike-"));
  const input = path.join(dir, "input");
  await pipeline(Readable.fromWeb(blob.stream as WebReadableStream), createWriteStream(input));
  const tDownload = Date.now();

  await run(ffmpegPath!, ["-hide_banner", "-y", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k",
    "-f", "segment", "-segment_time", "600", "-reset_timestamps", "1", path.join(dir, "chunk%03d.mp3")]);
  const chunks = (await readdir(dir)).filter((n) => n.startsWith("chunk")).sort().map((n) => path.join(dir, n));
  const tSplit = Date.now();

  const first = await transcribe(chunks[0]);
  const speakers = [...new Set(first.map((s) => s.speaker))].slice(0, 4);
  const references: string[] = [];
  const names: string[] = [];
  for (const [i, sp] of speakers.entries()) {
    const longest = first.filter((s) => s.speaker === sp).sort((a, b) => b.end - b.start - (a.end - a.start))[0];
    if (!longest || longest.end - longest.start < 2) continue;
    const out = path.join(dir, `ref${i}.mp3`);
    await run(ffmpegPath!, ["-hide_banner", "-y", "-ss", String(longest.start), "-t", String(Math.min(8, longest.end - longest.start)), "-i", chunks[0], "-ac", "1", "-b:a", "32k", out]);
    references.push(`data:audio/mpeg;base64,${(await readFile(out)).toString("base64")}`);
    names.push(`Speaker ${i + 1}`);
  }
  let referencesAccepted = true;
  const rest = await Promise.all(
    chunks.slice(1).map(async (c) => {
      try {
        return await transcribe(c, names.length ? { names, references } : undefined);
      } catch (error) {
        referencesAccepted = false;
        console.error("references rejected", error);
        return transcribe(c);
      }
    }),
  );
  const tDone = Date.now();

  return Response.json({
    chunkCount: chunks.length,
    referencesAccepted,
    firstChunkSpeakers: speakers,
    laterChunkSpeakers: rest.map((segs) => [...new Set(segs.map((s) => s.speaker))]),
    sample: [...first.slice(0, 3), ...rest.flatMap((s) => s.slice(0, 2))],
    seconds: {
      download: (tDownload - t0) / 1000,
      split: (tSplit - tDownload) / 1000,
      transcribe: (tDone - tSplit) / 1000,
      total: (tDone - t0) / 1000,
    },
  });
}
```

`app/spike/page.tsx`:

```tsx
"use client";

import { upload } from "@vercel/blob/client";
import { useState } from "react";

export default function SpikePage() {
  const [log, setLog] = useState<string[]>([]);
  const add = (line: string) => setLog((prev) => [...prev, line]);

  async function handle(file: File, access: "private" | "public") {
    add(`Uploading ${file.name} (${(file.size / 1e6).toFixed(1)} MB) as ${access}…`);
    const blob = await upload(file.name, file, {
      access,
      handleUploadUrl: "/api/spike/upload-token",
      multipart: file.size > 50 * 1024 * 1024,
      onUploadProgress: ({ percentage }) => add(`  ${percentage.toFixed(0)}%`),
    });
    add(`Uploaded: ${blob.pathname}. Transcribing…`);
    const res = await fetch("/api/spike/transcribe", {
      method: "POST",
      body: JSON.stringify({ pathname: blob.pathname, access }),
    });
    add(`${res.status} ${JSON.stringify(await res.json(), null, 2)}`);
  }

  return (
    <main className="p-10">
      <input type="file" accept="audio/*" onChange={(e) => e.target.files?.[0] && handle(e.target.files[0], "private")} />
      <pre className="mt-6 whitespace-pre-wrap text-xs">{log.join("\n")}</pre>
    </main>
  );
}
```

`scripts/make-long-sample.mjs` (builds a ~33-minute two-speaker test recording from the sample clips, so no real participant audio is needed):

```js
// Usage: node scripts/make-long-sample.mjs  → public/sample-data/long-session-test.mp3 (not committed)
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import ffmpegPath from "ffmpeg-static";

const clips = ["interview-audio-1.mp3", "interview-audio-2.mp3", "interview-audio-3.mp3"];
const list = Array.from({ length: 4 }, () => clips)
  .flat()
  .map((c) => `file '${c}'`)
  .join("\n");
writeFileSync("public/sample-data/concat.txt", list);
execFileSync(ffmpegPath, ["-y", "-f", "concat", "-safe", "0", "-i", "public/sample-data/concat.txt", "-c", "copy", "public/sample-data/long-session-test.mp3"], { stdio: "inherit" });
console.log("Wrote public/sample-data/long-session-test.mp3");
```

- [ ] **Step 5: Build the test recording and deploy a preview**

```bash
node scripts/make-long-sample.mjs
ffprobe_out=$(node -e "const p=require('ffmpeg-static');require('child_process').execFile(p,['-i','public/sample-data/long-session-test.mp3'],(e,o,s)=>console.log(s.match(/Duration: [^,]+/)[0]))"); echo "$ffprobe_out"
npx vercel deploy --yes
```
Expected: duration ≥ 00:30:00; deploy `readyState: READY`. Delete `public/sample-data/long-session-test.mp3` and `concat.txt` before any commit (they are test artifacts).

- [ ] **Step 6: Run the spike on the preview**

Open `<preview-url>/spike` (signed in to Vercel), choose `long-session-test.mp3`. Record from the JSON: `seconds.total` (must be < 280), `chunkCount` (expect 4), `referencesAccepted`, and whether `laterChunkSpeakers` contain `Speaker 1`/`Speaker 2`. Also confirm the upload succeeded with `access: "private"`.

Also check Range support for the review player: in the spike route, temporarily call `get(pathname, { access, headers: { Range: "bytes=0-99" } })` and log `blob.statusCode` and `blob.headers.get("content-range")`.

- [ ] **Step 7: Report to the user and stop**

Report each result in plain terms. Decision rules:
- `seconds.total` ≥ 280 or ffmpeg failed → stop; agree an alternative with the user before Task 2.
- `referencesAccepted` false → continue; `mergeChunks` already labels later chunks per part.
- Private access unavailable → set `BLOB_ACCESS = "public"` in Task 6 and tell the user recordings are stored at unguessable public URLs.
- Range not honoured (no `content-range`) → in Task 7 the audio route streams the whole file without `Accept-Ranges` (seeking still works once loaded; note it to the user).

Commit only the config and dependencies (spike code is committed so Task 11 can delete it cleanly):

```bash
git add package.json package-lock.json next.config.ts app/spike app/api/spike scripts/make-long-sample.mjs
git commit -m "chore: spike Blob uploads and diarized chunk transcription on Vercel

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Vitest, new types, file kinds, and speaker parsing

**Files:**
- Create: `vitest.config.ts`, `lib/fileKinds.ts`, `lib/fileKinds.test.ts`, `lib/speakers.ts`, `lib/speakers.test.ts`
- Modify: `package.json` (script + devDependency), `tsconfig.json` (exclude), `eslint.config.mjs` (ignore), `lib/types.ts` (append types)

**Interfaces:**
- Produces (`lib/types.ts`): `Methodology`, `StudySetup`, `SessionMode`, `Participant`, `FileKind`, `FileStatus`, `SpeakerRole`, `Segment`, `ResearchFile` — exactly as in the spec's *Data Model*.
- Produces (`lib/fileKinds.ts`): `ACCEPTED_EXTENSIONS: string[]`, `MAX_UPLOAD_BYTES: number`, `ALLOWED_CONTENT_TYPES: string[]`, `fileKindFor(filename: string): FileKind | null`.
- Produces (`lib/speakers.ts`): `NOTES_SPEAKER = "Notes"`, `parseSpeakerLines(text: string, options?: { page?: number }): Segment[]`, `defaultSpeakerRoles(segments: Segment[]): Record<string, SpeakerRole>`.

- [ ] **Step 1: Install Vitest and configure it**

```bash
npm install -D vitest@^5.0.3
```

`vitest.config.ts`:

```ts
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts"],
    // lib/openai.ts creates its client on import; tests never call OpenAI.
    env: { OPENAI_API_KEY: "test-key-not-used" },
  },
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
});
```

In `package.json` `scripts`, add `"test": "vitest run"`.
In `tsconfig.json`, change `"exclude": ["node_modules"]` to `"exclude": ["node_modules", ".claude"]`.
In `eslint.config.mjs`, add `".claude/**",` to the `globalIgnores([...])` list.

- [ ] **Step 2: Append the new types to `lib/types.ts`**

```ts
export type Methodology =
  | "usability-test"
  | "user-interview"
  | "contextual-inquiry"
  | "diary-study"
  | "survey"
  | "other";

export interface StudySetup {
  startDate: string | null;
  endDate: string | null;
  methodology: Methodology | null;
  methodologyOther: string;
}

export type SessionMode = "online" | "in-person";

export interface Participant {
  id: string;
  label: string;
  mode: SessionMode | null;
  durationMinutes: number | null;
  durationSource: "audio" | "manual" | null;
}

export type FileKind = "audio" | "transcript" | "pdf" | "table";
export type FileStatus = "uploaded" | "processing" | "ready" | "failed";
export type SpeakerRole = "participant" | "moderator" | "other";

export interface Segment {
  id: string;
  speaker: string;
  text: string;
  originalText?: string;
  startSec?: number;
  endSec?: number;
  page?: number;
  line?: number;
}

export interface ResearchFile {
  id: string;
  filename: string;
  kind: FileKind;
  sizeBytes: number;
  blobPathname: string | null;
  participantId: string | null;
  status: FileStatus;
  error: string | null;
  statusChangedAt: string;
  durationSec: number | null;
  segments: Segment[];
  tableText: string | null;
  speakerRoles: Record<string, SpeakerRole>;
  reviewed: boolean;
  uploadedAt: string;
}
```

(`participantId` holds a participant id, the literal `"study"`, or `null`.)

- [ ] **Step 3: Write the failing tests**

`lib/fileKinds.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { fileKindFor } from "./fileKinds";

describe("fileKindFor", () => {
  it("maps accepted extensions to kinds, ignoring case", () => {
    expect(fileKindFor("Session 1.MP3")).toBe("audio");
    expect(fileKindFor("call.m4a")).toBe("audio");
    expect(fileKindFor("p1.wav")).toBe("audio");
    expect(fileKindFor("notes.md")).toBe("transcript");
    expect(fileKindFor("transcript.docx")).toBe("transcript");
    expect(fileKindFor("t.txt")).toBe("transcript");
    expect(fileKindFor("notes_p5.pdf")).toBe("pdf");
    expect(fileKindFor("sus.csv")).toBe("table");
    expect(fileKindFor("export.xlsx")).toBe("table");
  });

  it("rejects anything else", () => {
    expect(fileKindFor("setup.exe")).toBeNull();
    expect(fileKindFor("no-extension")).toBeNull();
    expect(fileKindFor("archive.mp3.zip")).toBeNull();
  });
});
```

`lib/speakers.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { defaultSpeakerRoles, parseSpeakerLines } from "./speakers";

const rows = (text: string, page?: number) =>
  parseSpeakerLines(text, page === undefined ? {} : { page }).map((s) => [s.speaker, s.text, s.line ?? s.page]);

describe("parseSpeakerLines", () => {
  it("splits prefixed lines into speaker segments and joins continuation lines", () => {
    expect(rows("Interviewer: How was it?\nParticipant: Fine.\n  It was ok.\nInterviewer: Thanks")).toEqual([
      ["Interviewer", "How was it?", 1],
      ["Participant", "Fine. It was ok.", 2],
      ["Interviewer", "Thanks", 4],
    ]);
  });

  it("treats text without any prefix as Notes paragraphs", () => {
    expect(rows("First note line\ncontinues here\n\nSecond paragraph")).toEqual([
      ["Notes", "First note line continues here", 1],
      ["Notes", "Second paragraph", 4],
    ]);
  });

  it("keeps text before the first prefix as Notes", () => {
    expect(rows("Session 1 notes\nP1: hello")).toEqual([
      ["Notes", "Session 1 notes", 1],
      ["P1", "hello", 2],
    ]);
  });

  it("does not treat timestamps, URLs, or long phrases as speakers", () => {
    expect(rows("12:45 started\nhttps://example.com/x\nThis is what I really think: no\nModerator: ok")).toEqual([
      ["Notes", "12:45 started https://example.com/x This is what I really think: no", 1],
      ["Moderator", "ok", 4],
    ]);
  });

  it("records the page instead of the line when a page is given", () => {
    const [segment] = parseSpeakerLines("P2: hi", { page: 3 });
    expect(segment).toEqual({ id: "s1", speaker: "P2", text: "hi", page: 3 });
  });

  it("drops empty segments, numbers ids in order, and handles CRLF", () => {
    const segments = parseSpeakerLines("Participant:\r\n\r\nModerator: one\r\nP1: two");
    expect(segments.map((s) => [s.id, s.speaker, s.text])).toEqual([
      ["s1", "Moderator", "one"],
      ["s2", "P1", "two"],
    ]);
  });
});

describe("defaultSpeakerRoles", () => {
  it("suggests roles from common speaker names and leaves others unset", () => {
    const segments = parseSpeakerLines(
      "Interviewer: a\nParticipant: b\nP3: c\nModerator 2: d\nAlex: e\nfree text",
    );
    expect(defaultSpeakerRoles(segments)).toEqual({
      Interviewer: "moderator",
      Participant: "participant",
      P3: "participant",
      "Moderator 2": "moderator",
    });
    expect(defaultSpeakerRoles(parseSpeakerLines("just notes"))).toEqual({ Notes: "other" });
  });
});
```

- [ ] **Step 4: Run the tests to verify they fail**

Run: `npm test`
Expected: FAIL — cannot resolve `./fileKinds` and `./speakers`.

- [ ] **Step 5: Implement**

`lib/fileKinds.ts`:

```ts
import type { FileKind } from "./types";

const KIND_BY_EXTENSION: Record<string, FileKind> = {
  ".mp3": "audio",
  ".wav": "audio",
  ".m4a": "audio",
  ".txt": "transcript",
  ".md": "transcript",
  ".docx": "transcript",
  ".pdf": "pdf",
  ".csv": "table",
  ".xlsx": "table",
};

export const ACCEPTED_EXTENSIONS = Object.keys(KIND_BY_EXTENSION);

export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

// Browsers report these types inconsistently (e.g. .md may be "" or
// text/markdown), so the token allows broad families and the extension check
// in fileKindFor is the real gate.
export const ALLOWED_CONTENT_TYPES = [
  "audio/*",
  "text/*",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "application/octet-stream",
];

export function fileKindFor(filename: string): FileKind | null {
  const match = filename.toLowerCase().match(/\.[a-z0-9]+$/);
  return match ? (KIND_BY_EXTENSION[match[0]] ?? null) : null;
}
```

`lib/speakers.ts`:

```ts
import type { Segment, SpeakerRole } from "./types";

export const NOTES_SPEAKER = "Notes";

// "Name:" at the start of a line, where the name is 1-3 words starting with a
// letter. Digits-first ("12:45") and URLs ("https://") never match.
const SPEAKER_PREFIX = /^([A-Za-z][\w.'-]*(?: [\w.'-]+){0,2})\s*:(?!\/\/)\s*(.*)$/;

const MODERATOR_NAMES = /^(interviewer|moderator|facilitator|researcher)\b/i;
const PARTICIPANT_NAMES = /^(participant|respondent|user|p\d+)\b/i;

// Splits transcript or notes text into speaker segments. Lines without a
// prefix continue the current segment; text before any prefix (or in a file
// with none) becomes "Notes" paragraphs separated by blank lines.
export function parseSpeakerLines(text: string, options: { page?: number } = {}): Segment[] {
  const segments: Segment[] = [];
  let current: Segment | null = null;
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const position = options.page !== undefined ? { page: options.page } : { line: i + 1 };
    if (!line) {
      if (current?.speaker === NOTES_SPEAKER) current = null;
      continue;
    }
    const match = line.match(SPEAKER_PREFIX);
    if (match) {
      current = { id: "", speaker: match[1], text: match[2], ...position };
      segments.push(current);
    } else if (current) {
      current.text = current.text ? `${current.text} ${line}` : line;
    } else {
      current = { id: "", speaker: NOTES_SPEAKER, text: line, ...position };
      segments.push(current);
    }
  }

  return segments
    .filter((s) => s.text.trim())
    .map((s, i) => ({ ...s, id: `s${i + 1}`, text: s.text.trim() }));
}

// Suggested roles for well-known speaker names; the researcher confirms or
// changes them during transcript review.
export function defaultSpeakerRoles(segments: Segment[]): Record<string, SpeakerRole> {
  const roles: Record<string, SpeakerRole> = {};
  for (const { speaker } of segments) {
    if (speaker in roles) continue;
    if (speaker === NOTES_SPEAKER) roles[speaker] = "other";
    else if (MODERATOR_NAMES.test(speaker)) roles[speaker] = "moderator";
    else if (PARTICIPANT_NAMES.test(speaker)) roles[speaker] = "participant";
  }
  return roles;
}
```

Note: the "long phrases" test relies on the 3-word limit — "This is what I really think" has 6 words, so it is not a speaker.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npm test`
Expected: PASS (all tests in both files).

- [ ] **Step 7: Commit**

```bash
git add vitest.config.ts package.json package-lock.json tsconfig.json eslint.config.mjs lib/types.ts lib/fileKinds.ts lib/fileKinds.test.ts lib/speakers.ts lib/speakers.test.ts
git commit -m "feat: add research file types, file kinds, and speaker parsing

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Chunk merging, reference clips, durations, and the shared concurrency helper

**Files:**
- Create: `lib/chunks.ts`, `lib/chunks.test.ts`, `lib/durations.ts`, `lib/durations.test.ts`, `lib/limit.ts`, `lib/limit.test.ts`

**Interfaces:**
- Consumes: `Segment`, `Participant`, `ResearchFile` (Task 2).
- Produces (`lib/chunks.ts`): `interface DiarizedSegmentInput { speaker: string; start: number; end: number; text: string }`, `interface ChunkTranscript { index: number; offsetSec: number; segments: DiarizedSegmentInput[] }`, `interface ReferenceClip { name: string; start: number; duration: number }`, `KNOWN_SPEAKER_PREFIX = "Speaker "`, `firstChunkSpeakerNames(segments: DiarizedSegmentInput[]): Map<string, string>`, `pickReferenceClips(segments: DiarizedSegmentInput[], names: Map<string, string>): ReferenceClip[]`, `mergeChunks(chunks: ChunkTranscript[]): Segment[]`.
- Produces (`lib/durations.ts`): `durationFlags(participants: Participant[]): Map<string, string>` (participantId → message), `audioDurationMinutes(participantId: string, files: ResearchFile[]): number | null`, `syncAudioDurations(participants: Participant[], files: ResearchFile[]): Participant[]`.
- Produces (`lib/limit.ts`): `mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]>`.

- [ ] **Step 1: Write the failing tests**

`lib/chunks.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { firstChunkSpeakerNames, mergeChunks, pickReferenceClips } from "./chunks";

const seg = (speaker: string, start: number, end: number, text = "hi") => ({ speaker, start, end, text });

describe("firstChunkSpeakerNames", () => {
  it("names speakers in order of first appearance", () => {
    const names = firstChunkSpeakerNames([seg("B", 0, 1), seg("A", 1, 2), seg("B", 2, 3)]);
    expect([...names]).toEqual([["B", "Speaker 1"], ["A", "Speaker 2"]]);
  });
});

describe("pickReferenceClips", () => {
  it("uses each speaker's longest segment of at least 2s, capped at 8s, max 4 speakers", () => {
    const segments = [seg("A", 0, 1.5), seg("A", 10, 13), seg("B", 20, 40), seg("C", 50, 51)];
    const names = firstChunkSpeakerNames(segments);
    expect(pickReferenceClips(segments, names)).toEqual([
      { name: "Speaker 1", start: 10, duration: 3 },
      { name: "Speaker 2", start: 20, duration: 8 },
    ]);
  });
});

describe("mergeChunks", () => {
  it("offsets timestamps, renames chunk-1 speakers, keeps matched names, and suffixes unknown labels", () => {
    const merged = mergeChunks([
      { index: 1, offsetSec: 600, segments: [seg("Speaker 1", 1, 2, "later"), seg("C", 3, 4, "new voice")] },
      { index: 0, offsetSec: 0, segments: [seg("A", 0.5, 1.25, "first"), seg("B", 2, 3, " ")] },
    ]);
    expect(merged).toEqual([
      { id: "a1", speaker: "Speaker 1", text: "first", startSec: 0.5, endSec: 1.25 },
      { id: "a2", speaker: "Speaker 1", text: "later", startSec: 601, endSec: 602 },
      { id: "a3", speaker: "C (part 2)", text: "new voice", startSec: 603, endSec: 604 },
    ]);
  });
});
```

`lib/durations.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { audioDurationMinutes, durationFlags, syncAudioDurations } from "./durations";
import type { Participant, ResearchFile } from "./types";

const p = (id: string, durationMinutes: number | null, durationSource: Participant["durationSource"] = "manual"): Participant => ({
  id, label: id.toUpperCase(), mode: "online", durationMinutes, durationSource,
});

const audio = (participantId: string | null, durationSec: number | null): ResearchFile => ({
  id: crypto.randomUUID(), filename: "a.mp3", kind: "audio", sizeBytes: 1, blobPathname: "x",
  participantId, status: "ready", error: null, statusChangedAt: "", durationSec,
  segments: [], tableText: null, speakerRoles: {}, reviewed: false, uploadedAt: "",
});

describe("durationFlags", () => {
  it("needs at least 3 timed sessions", () => {
    expect(durationFlags([p("p1", 10), p("p2", 60)]).size).toBe(0);
  });

  it("flags sessions under 50% or over 150% of the average of the other sessions", () => {
    const flags = durationFlags([p("p1", 40), p("p2", 44), p("p3", 12), p("p4", 100), p("p5", null)]);
    expect(flags.get("p3")).toBe("Much shorter than average (avg 61 min)");
    expect(flags.get("p4")).toBe("Much longer than average (avg 32 min)");
    expect(flags.has("p1")).toBe(false);
    expect(flags.has("p5")).toBe(false);
  });
});

describe("audio durations", () => {
  it("sums a participant's audio, rounded to minutes, at least 1", () => {
    const files = [audio("p1", 1500), audio("p1", 330), audio("p2", 20), audio("p1", null)];
    expect(audioDurationMinutes("p1", files)).toBe(31);
    expect(audioDurationMinutes("p2", files)).toBe(1);
    expect(audioDurationMinutes("p3", files)).toBeNull();
  });

  it("updates audio-sourced and empty durations but never manual ones", () => {
    const files = [audio("p1", 1800), audio("p2", 600)];
    const synced = syncAudioDurations([p("p1", null, null), p("p2", 45, "manual"), p("p3", 20, "audio")], files);
    expect(synced.map((x) => [x.durationMinutes, x.durationSource])).toEqual([
      [30, "audio"],
      [45, "manual"],
      [null, null],
    ]);
  });
});
```

`lib/limit.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { mapLimit } from "./limit";

describe("mapLimit", () => {
  it("keeps result order and never runs more than the limit at once", async () => {
    let running = 0;
    let peak = 0;
    const results = await mapLimit([30, 10, 20, 5, 15], 2, async (ms, i) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, ms));
      running--;
      return i * 10;
    });
    expect(results).toEqual([0, 10, 20, 30, 40]);
    expect(peak).toBe(2);
  });

  it("rejects when any item rejects", async () => {
    await expect(mapLimit([1, 2], 2, async (n) => { if (n === 2) throw new Error("boom"); return n; })).rejects.toThrow("boom");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test`
Expected: FAIL — cannot resolve `./chunks`, `./durations`, `./limit`.

- [ ] **Step 3: Implement**

`lib/chunks.ts`:

```ts
import type { Segment } from "./types";

export interface DiarizedSegmentInput {
  speaker: string;
  start: number;
  end: number;
  text: string;
}

export interface ChunkTranscript {
  index: number;
  offsetSec: number;
  segments: DiarizedSegmentInput[];
}

export interface ReferenceClip {
  name: string;
  start: number;
  duration: number;
}

export const KNOWN_SPEAKER_PREFIX = "Speaker ";
const MAX_REFERENCE_SPEAKERS = 4;
const MIN_REFERENCE_SEC = 2;
const MAX_REFERENCE_SEC = 8;

// Chunk 1's raw labels ("A", "B") become "Speaker 1", "Speaker 2", ... These
// names are sent as known speakers with later chunks so labels stay stable.
export function firstChunkSpeakerNames(segments: DiarizedSegmentInput[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const { speaker } of segments) {
    if (!names.has(speaker)) names.set(speaker, `${KNOWN_SPEAKER_PREFIX}${names.size + 1}`);
  }
  return names;
}

export function pickReferenceClips(
  segments: DiarizedSegmentInput[],
  names: Map<string, string>,
): ReferenceClip[] {
  const clips: ReferenceClip[] = [];
  for (const [raw, name] of names) {
    if (clips.length === MAX_REFERENCE_SPEAKERS) break;
    const own = segments.filter((s) => s.speaker === raw && s.end - s.start >= MIN_REFERENCE_SEC);
    if (own.length === 0) continue;
    const longest = own.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
    clips.push({ name, start: longest.start, duration: Math.min(MAX_REFERENCE_SEC, longest.end - longest.start) });
  }
  return clips;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// Joins per-chunk transcripts into one, shifting timestamps by each chunk's
// offset. Labels the model matched to a known speaker are kept; any other
// label is suffixed with its part so different people are never merged.
export function mergeChunks(chunks: ChunkTranscript[]): Segment[] {
  const sorted = [...chunks].sort((a, b) => a.index - b.index);
  const firstNames = firstChunkSpeakerNames(sorted.find((c) => c.index === 0)?.segments ?? []);
  const merged: Segment[] = [];
  for (const chunk of sorted) {
    for (const s of chunk.segments) {
      const text = s.text.trim();
      if (!text) continue;
      const speaker =
        chunk.index === 0
          ? (firstNames.get(s.speaker) ?? s.speaker)
          : s.speaker.startsWith(KNOWN_SPEAKER_PREFIX)
            ? s.speaker
            : `${s.speaker} (part ${chunk.index + 1})`;
      merged.push({
        id: `a${merged.length + 1}`,
        speaker,
        text,
        startSec: round2(chunk.offsetSec + s.start),
        endSec: round2(chunk.offsetSec + s.end),
      });
    }
  }
  return merged;
}
```

`lib/durations.ts`:

```ts
import type { Participant, ResearchFile } from "./types";

const MIN_SESSIONS = 3;

// participantId -> warning, for sessions far shorter or longer than the
// average of the other sessions.
export function durationFlags(participants: Participant[]): Map<string, string> {
  const flags = new Map<string, string>();
  const timed = participants.filter((p) => p.durationMinutes !== null && p.durationMinutes > 0);
  if (timed.length < MIN_SESSIONS) return flags;
  for (const p of timed) {
    const others = timed.filter((o) => o.id !== p.id);
    const avg = others.reduce((sum, o) => sum + (o.durationMinutes as number), 0) / others.length;
    const minutes = p.durationMinutes as number;
    if (minutes < avg * 0.5) flags.set(p.id, `Much shorter than average (avg ${Math.round(avg)} min)`);
    else if (minutes > avg * 1.5) flags.set(p.id, `Much longer than average (avg ${Math.round(avg)} min)`);
  }
  return flags;
}

export function audioDurationMinutes(participantId: string, files: ResearchFile[]): number | null {
  const seconds = files
    .filter((f) => f.participantId === participantId && f.kind === "audio" && f.durationSec !== null)
    .reduce((sum, f) => sum + (f.durationSec as number), 0);
  return seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : null;
}

// Re-derives durations from audio for every participant whose duration was
// not typed in by the researcher.
export function syncAudioDurations(participants: Participant[], files: ResearchFile[]): Participant[] {
  return participants.map((p) => {
    if (p.durationSource === "manual") return p;
    const minutes = audioDurationMinutes(p.id, files);
    if (minutes !== null) return { ...p, durationMinutes: minutes, durationSource: "audio" };
    return p.durationSource === "audio" ? { ...p, durationMinutes: null, durationSource: null } : p;
  });
}
```

`lib/limit.ts`:

```ts
// Runs fn over items with at most `limit` in flight, preserving order.
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
```

Check of the duration-flag test numbers: P3 = 12, others 40, 44, 100 → avg 61.3 → 12 < 30.7 → flagged "avg 61". P4 = 100, others 40, 44, 12 → avg 32 → 100 > 48 → flagged "avg 32". P1 = 40, others 44, 12, 100 → avg 52 → 40 is within 26–78 → not flagged.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/chunks.ts lib/chunks.test.ts lib/durations.ts lib/durations.test.ts lib/limit.ts lib/limit.test.ts
git commit -m "feat: add chunk merging, speaker references, duration flags, and mapLimit

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Readiness rules, study validation, file updates, and the analysis adapter

**Files:**
- Create: `lib/readiness.ts`, `lib/readiness.test.ts`, `lib/study.ts`, `lib/study.test.ts`, `lib/fileUpdates.ts`, `lib/fileUpdates.test.ts`, `lib/analysisDocuments.ts`, `lib/analysisDocuments.test.ts`

**Interfaces:**
- Consumes: Task 2 types; `NOTES_SPEAKER` (Task 2).
- Produces (`lib/study.ts`): `EMPTY_STUDY: StudySetup`, `METHODOLOGY_LABELS: Record<Methodology, string>`, `normalizeStudySetup(input: unknown): StudySetup`, `methodologyLabel(study: StudySetup): string | null`.
- Produces (`lib/readiness.ts`): `interface Blocker { message: string; href: string }`, `getBlockers(study: StudySetup | null, participants: Participant[], files: ResearchFile[]): Blocker[]`, `participantLabelFor(participantId: string | null, participants: Participant[]): string`.
- Produces (`lib/fileUpdates.ts`): `class UpdateError extends Error`, `type FileUpdate`, `applyFileUpdate(file: ResearchFile, update: FileUpdate, participantIds: string[]): ResearchFile`, `markStale(files: ResearchFile[], now: Date): ResearchFile[]` (returns only the files it changed), `isDuplicateUpload(filename: string, sizeBytes: number, files: Pick<ResearchFile, "filename" | "sizeBytes">[]): boolean`, `STALE_AFTER_MS = 600000`.
- Produces (`lib/analysisDocuments.ts`): `formatPosition(segment: Segment): string`, `toAnalysisDocuments(participants: Participant[], files: ResearchFile[]): Document[]`.

- [ ] **Step 1: Write the failing tests**

Shared test factory — put this at the top of each test file that needs it (tests run per file; no shared helper module):

```ts
import type { Participant, ResearchFile } from "./types";

const participant = (id: string, label: string, extra: Partial<Participant> = {}): Participant => ({
  id, label, mode: "online", durationMinutes: 30, durationSource: "manual", ...extra,
});

const file = (extra: Partial<ResearchFile> = {}): ResearchFile => ({
  id: "f1", filename: "session.mp3", kind: "audio", sizeBytes: 100, blobPathname: "x",
  participantId: "p1", status: "ready", error: null, statusChangedAt: "2026-10-09T10:00:00.000Z",
  durationSec: 60, segments: [{ id: "a1", speaker: "Speaker 1", text: "hi", startSec: 0, endSec: 1 }],
  tableText: null, speakerRoles: { "Speaker 1": "participant" }, reviewed: true,
  uploadedAt: "2026-10-09T10:00:00.000Z", ...extra,
});
```

`lib/study.test.ts`:

```ts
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
```

`lib/readiness.test.ts` (with the factory above):

```ts
import { describe, expect, it } from "vitest";
import { getBlockers } from "./readiness";
import type { StudySetup } from "./types";

const study: StudySetup = { startDate: "2026-10-01", endDate: "2026-10-10", methodology: "usability-test", methodologyOther: "" };
const messages = (...args: Parameters<typeof getBlockers>) => getBlockers(...args).map((b) => b.message);

describe("getBlockers", () => {
  it("is empty for a complete study", () => {
    expect(getBlockers(study, [participant("p1", "P1")], [file()])).toEqual([]);
  });

  it("requires complete, consistent study setup", () => {
    expect(messages(null, [participant("p1", "P1")], [file()])).toEqual([
      "Add the research start date", "Add the research end date", "Choose a methodology",
    ]);
    expect(messages({ ...study, endDate: "2026-09-30" }, [participant("p1", "P1")], [file()]))
      .toEqual(["The research end date is before the start date"]);
    expect(messages({ ...study, methodology: "other" }, [participant("p1", "P1")], [file()]))
      .toEqual(["Describe the methodology (you chose Other)"]);
  });

  it("requires at least one file", () => {
    expect(messages(study, [], [])).toEqual(["Upload at least one research file"]);
  });

  it("blocks untagged, unfinished, failed, and unreviewed files", () => {
    const files = [
      file({ id: "a", participantId: null }),
      file({ id: "b", participantId: null }),
      file({ id: "c", status: "processing" }),
      file({ id: "d", status: "failed", filename: "session2.mp3" }),
      file({ id: "e", reviewed: false, filename: "p1.mp3" }),
      file({ id: "t", kind: "table", reviewed: true, participantId: "study", filename: "sus.csv" }),
    ];
    expect(messages(study, [participant("p1", "P1")], files)).toEqual([
      "2 files need a participant",
      "1 file is still processing",
      "session2.mp3 failed — retry or remove it",
      "P1: p1.mp3 transcript not reviewed",
    ]);
    const review = getBlockers(study, [participant("p1", "P1")], files).find((b) => b.message.startsWith("P1:"));
    expect(review?.href).toBe("/upload/review/e");
  });

  it("requires mode and duration for participants with files, and files for every participant", () => {
    const people = [
      participant("p1", "P1", { mode: null, durationMinutes: null }),
      participant("p2", "P2"),
    ];
    expect(messages(study, people, [file()])).toEqual([
      "P1: choose online or in person",
      "P1: add the session duration",
      "P2 has no files — add files or remove P2",
    ]);
  });
});
```

`lib/fileUpdates.test.ts` (with the factory above):

```ts
import { describe, expect, it } from "vitest";
import { applyFileUpdate, isDuplicateUpload, markStale, UpdateError } from "./fileUpdates";

const ids = ["p1", "p2"];

describe("applyFileUpdate", () => {
  it("assigns participants, Study-wide only for tables, and only known ids", () => {
    expect(applyFileUpdate(file(), { participantId: "p2" }, ids).participantId).toBe("p2");
    expect(applyFileUpdate(file(), { participantId: null }, ids).participantId).toBeNull();
    expect(applyFileUpdate(file({ kind: "table" }), { participantId: "study" }, ids).participantId).toBe("study");
    expect(() => applyFileUpdate(file(), { participantId: "study" }, ids)).toThrow(UpdateError);
    expect(() => applyFileUpdate(file(), { participantId: "p9" }, ids)).toThrow("Unknown participant");
  });

  it("edits segment text keeping the original once, and reverts", () => {
    const edited = applyFileUpdate(file(), { segmentId: "a1", text: "hello" }, ids);
    expect(edited.segments[0]).toMatchObject({ text: "hello", originalText: "hi" });
    const again = applyFileUpdate(edited, { segmentId: "a1", text: "hello there" }, ids);
    expect(again.segments[0]).toMatchObject({ text: "hello there", originalText: "hi" });
    const reverted = applyFileUpdate(again, { segmentId: "a1", revert: true }, ids);
    expect(reverted.segments[0]).toEqual({ id: "a1", speaker: "Speaker 1", text: "hi", startSec: 0, endSec: 1 });
    const backToOriginal = applyFileUpdate(edited, { segmentId: "a1", text: "hi" }, ids);
    expect(backToOriginal.segments[0].originalText).toBeUndefined();
    expect(() => applyFileUpdate(file(), { segmentId: "zz", text: "x" }, ids)).toThrow("Unknown segment");
    expect(() => applyFileUpdate(file(), { segmentId: "a1", text: "   " }, ids)).toThrow("Text can't be empty");
  });

  it("only marks reviewed when a speaker is the participant", () => {
    const noParticipant = file({ reviewed: false, speakerRoles: { "Speaker 1": "moderator" } });
    expect(() => applyFileUpdate(noParticipant, { reviewed: true }, ids)).toThrow("Mark at least one speaker as the participant");
    expect(applyFileUpdate(file({ reviewed: false }), { reviewed: true }, ids).reviewed).toBe(true);
    const roles = applyFileUpdate(noParticipant, { speakerRoles: { "Speaker 1": "participant", Ghost: "other" } }, ids);
    expect(roles.speakerRoles).toEqual({ "Speaker 1": "participant" });
  });
});

describe("markStale", () => {
  it("fails uploaded or processing files older than 10 minutes", () => {
    const now = new Date("2026-10-09T10:20:00.000Z");
    const changed = markStale([
      file({ id: "old-processing", status: "processing", statusChangedAt: "2026-10-09T10:05:00.000Z" }),
      file({ id: "old-uploaded", status: "uploaded", statusChangedAt: "2026-10-09T10:00:00.000Z" }),
      file({ id: "fresh", status: "processing", statusChangedAt: "2026-10-09T10:15:00.000Z" }),
      file({ id: "ready", status: "ready", statusChangedAt: "2026-10-09T09:00:00.000Z" }),
    ], now);
    expect(changed.map((f) => [f.id, f.status, f.error])).toEqual([
      ["old-processing", "failed", "Processing timed out — retry"],
      ["old-uploaded", "failed", "Processing never started — retry"],
    ]);
  });
});

describe("isDuplicateUpload", () => {
  it("matches the same name and size, ignoring case", () => {
    const existing = [{ filename: "Session1.mp3", sizeBytes: 1000 }];
    expect(isDuplicateUpload("session1.MP3", 1000, existing)).toBe(true);
    expect(isDuplicateUpload("session1.mp3", 999, existing)).toBe(false);
  });
});
```

`lib/analysisDocuments.test.ts` (with the factory above):

```ts
import { describe, expect, it } from "vitest";
import { formatPosition, toAnalysisDocuments } from "./analysisDocuments";

describe("formatPosition", () => {
  it("formats timestamps, pages, and lines", () => {
    expect(formatPosition({ id: "x", speaker: "A", text: "", startSec: 765 })).toBe("[12:45]");
    expect(formatPosition({ id: "x", speaker: "A", text: "", startSec: 3725 })).toBe("[1:02:05]");
    expect(formatPosition({ id: "x", speaker: "A", text: "", page: 3 })).toBe("[p.3]");
    expect(formatPosition({ id: "x", speaker: "A", text: "", line: 40 })).toBe("[line 40]");
    expect(formatPosition({ id: "x", speaker: "A", text: "" })).toBe("");
  });
});

describe("toAnalysisDocuments", () => {
  it("builds one interview per participant from reviewed files using role names and edited text", () => {
    const people = [participant("p2", "P2"), participant("p1", "P1")];
    const files = [
      file({
        id: "f1", participantId: "p1", filename: "s1.mp3", uploadedAt: "2026-10-09T10:00:00.000Z",
        segments: [
          { id: "a1", speaker: "Speaker 1", text: "How was it?", startSec: 5 },
          { id: "a2", speaker: "Speaker 2", text: "Fine thanks", originalText: "Fine tanks", startSec: 9 },
        ],
        speakerRoles: { "Speaker 1": "moderator", "Speaker 2": "participant" },
      }),
      file({
        id: "f2", participantId: "p1", kind: "transcript", filename: "notes.txt", uploadedAt: "2026-10-09T11:00:00.000Z",
        segments: [{ id: "s1", speaker: "Notes", text: "Looked tired", line: 1 }], speakerRoles: { Notes: "other" },
      }),
      file({ id: "f3", participantId: "p2", reviewed: false }),
      file({ id: "f4", kind: "table", participantId: "study", filename: "sus.csv", tableText: "a | b", segments: [] }),
    ];
    const docs = toAnalysisDocuments(people, files);
    expect(docs.map((d) => [d.filename, d.type])).toEqual([["P1", "interview"], ["sus.csv", "survey"]]);
    expect(docs[0].content).toBe(
      "--- s1.mp3 ---\n[00:05] Moderator: How was it?\n[00:09] Participant: Fine thanks\n\n--- notes.txt ---\n[line 1] Notes: Looked tired",
    );
    expect(docs[1].content).toBe("a | b");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test`
Expected: FAIL — cannot resolve `./study`, `./readiness`, `./fileUpdates`, `./analysisDocuments`.

- [ ] **Step 3: Implement**

`lib/study.ts`:

```ts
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
```

`lib/readiness.ts`:

```ts
import type { Participant, ResearchFile, StudySetup } from "./types";

export interface Blocker {
  message: string;
  href: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function participantLabelFor(participantId: string | null, participants: Participant[]): string {
  if (participantId === "study") return "Study-wide";
  return participants.find((p) => p.id === participantId)?.label ?? "Untagged";
}

// Everything that must be fixed before analysis can run, in the order the
// researcher would fix it. Shared by the Upload checklist and /api/analyze.
export function getBlockers(
  study: StudySetup | null,
  participants: Participant[],
  files: ResearchFile[],
): Blocker[] {
  const blockers: Blocker[] = [];
  const setup = (message: string) => blockers.push({ message, href: "/upload#study" });

  if (!study?.startDate) setup("Add the research start date");
  if (!study?.endDate) setup("Add the research end date");
  if (study?.startDate && study.endDate && study.endDate < study.startDate) {
    setup("The research end date is before the start date");
  }
  if (!study?.methodology) setup("Choose a methodology");
  else if (study.methodology === "other" && !study.methodologyOther.trim()) {
    setup("Describe the methodology (you chose Other)");
  }

  if (files.length === 0) {
    blockers.push({ message: "Upload at least one research file", href: "/upload#files" });
    return blockers;
  }

  const untagged = files.filter((f) => f.participantId === null).length;
  if (untagged) blockers.push({ message: `${plural(untagged, "file needs", "files need")} a participant`, href: "/upload#files" });

  const unfinished = files.filter((f) => f.status === "uploaded" || f.status === "processing").length;
  if (unfinished) blockers.push({ message: `${plural(unfinished, "file is", "files are")} still processing`, href: "/upload#files" });

  for (const f of files) {
    if (f.status === "failed") blockers.push({ message: `${f.filename} failed — retry or remove it`, href: "/upload#files" });
  }
  for (const f of files) {
    if (f.status === "ready" && f.kind !== "table" && !f.reviewed) {
      blockers.push({
        message: `${participantLabelFor(f.participantId, participants)}: ${f.filename} transcript not reviewed`,
        href: `/upload/review/${f.id}`,
      });
    }
  }

  for (const p of participants) {
    const hasFiles = files.some((f) => f.participantId === p.id);
    if (!hasFiles) {
      blockers.push({ message: `${p.label} has no files — add files or remove ${p.label}`, href: "/upload#participants" });
      continue;
    }
    if (!p.mode) blockers.push({ message: `${p.label}: choose online or in person`, href: "/upload#participants" });
    if (!p.durationMinutes) blockers.push({ message: `${p.label}: add the session duration`, href: "/upload#participants" });
  }

  return blockers;
}
```

`lib/fileUpdates.ts`:

```ts
import type { ResearchFile, SpeakerRole } from "./types";

export class UpdateError extends Error {}

export type FileUpdate =
  | { participantId: string | null }
  | { speakerRoles: Record<string, SpeakerRole> }
  | { segmentId: string; text: string }
  | { segmentId: string; revert: true }
  | { reviewed: boolean };

const ROLES: SpeakerRole[] = ["participant", "moderator", "other"];

export function applyFileUpdate(file: ResearchFile, update: FileUpdate, participantIds: string[]): ResearchFile {
  if ("participantId" in update) {
    const id = update.participantId;
    if (id === "study" && file.kind !== "table") throw new UpdateError("Only CSV or Excel files can be Study-wide");
    if (id !== null && id !== "study" && !participantIds.includes(id)) throw new UpdateError("Unknown participant");
    return { ...file, participantId: id };
  }

  if ("speakerRoles" in update) {
    const speakers = new Set(file.segments.map((s) => s.speaker));
    const roles: Record<string, SpeakerRole> = {};
    for (const [speaker, role] of Object.entries(update.speakerRoles)) {
      if (speakers.has(speaker) && ROLES.includes(role)) roles[speaker] = role;
    }
    return { ...file, speakerRoles: roles };
  }

  if ("segmentId" in update) {
    const index = file.segments.findIndex((s) => s.id === update.segmentId);
    if (index === -1) throw new UpdateError("Unknown segment");
    const segment = file.segments[index];
    let next = { ...segment };
    if ("revert" in update) {
      if (segment.originalText !== undefined) next.text = segment.originalText;
      delete next.originalText;
    } else {
      const text = update.text.trim();
      if (!text) throw new UpdateError("Text can't be empty");
      const original = segment.originalText ?? segment.text;
      next = { ...next, text };
      if (text === original) delete next.originalText;
      else next.originalText = original;
    }
    const segments = [...file.segments];
    segments[index] = next;
    return { ...file, segments };
  }

  if (update.reviewed && file.kind !== "table" && !Object.values(file.speakerRoles).includes("participant")) {
    throw new UpdateError("Mark at least one speaker as the participant");
  }
  return { ...file, reviewed: update.reviewed };
}

export const STALE_AFTER_MS = 10 * 60 * 1000;

// Files whose upload or processing never finished (closed tab, killed
// function). Returns only the files it changed, already marked failed.
export function markStale(files: ResearchFile[], now: Date): ResearchFile[] {
  return files
    .filter(
      (f) =>
        (f.status === "uploaded" || f.status === "processing") &&
        now.getTime() - new Date(f.statusChangedAt).getTime() > STALE_AFTER_MS,
    )
    .map((f) => ({
      ...f,
      status: "failed" as const,
      error: f.status === "processing" ? "Processing timed out — retry" : "Processing never started — retry",
      statusChangedAt: now.toISOString(),
    }));
}

export function isDuplicateUpload(
  filename: string,
  sizeBytes: number,
  files: Pick<ResearchFile, "filename" | "sizeBytes">[],
): boolean {
  const name = filename.toLowerCase();
  return files.some((f) => f.filename.toLowerCase() === name && f.sizeBytes === sizeBytes);
}
```

`lib/analysisDocuments.ts`:

```ts
import { NOTES_SPEAKER } from "./speakers";
import type { Document, Participant, ResearchFile, Segment } from "./types";

const two = (n: number) => String(n).padStart(2, "0");

export function formatPosition(segment: Segment): string {
  if (segment.startSec !== undefined) {
    const total = Math.floor(segment.startSec);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0 ? `[${h}:${two(m)}:${two(s)}]` : `[${two(m)}:${two(s)}]`;
  }
  if (segment.page !== undefined) return `[p.${segment.page}]`;
  if (segment.line !== undefined) return `[line ${segment.line}]`;
  return "";
}

function speakerName(file: ResearchFile, segment: Segment): string {
  const role = file.speakerRoles[segment.speaker];
  if (role === "participant") return "Participant";
  if (role === "moderator") return "Moderator";
  return segment.speaker === NOTES_SPEAKER ? "Notes" : "Other";
}

const labelNumber = (label: string) => Number(label.replace(/\D/g, "")) || 0;

// Turns reviewed files into the Document[] that analysis, scores, the deck,
// and Ask the Agent consume: one interview per participant (filename = their
// label) and one survey per table file.
export function toAnalysisDocuments(participants: Participant[], files: ResearchFile[]): Document[] {
  const usable = files.filter((f) => f.status === "ready" && f.reviewed);
  const docs: Document[] = [];

  const ordered = [...participants].sort((a, b) => labelNumber(a.label) - labelNumber(b.label));
  for (const p of ordered) {
    const own = usable
      .filter((f) => f.participantId === p.id && f.kind !== "table")
      .sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
    if (own.length === 0) continue;
    const content = own
      .map((f) => {
        const lines = f.segments.map((s) => `${formatPosition(s)} ${speakerName(f, s)}: ${s.text}`.trim());
        return [`--- ${f.filename} ---`, ...lines].join("\n");
      })
      .join("\n\n");
    docs.push({ id: `participant-${p.id}`, filename: p.label, type: "interview", content, uploadedAt: own[0].uploadedAt });
  }

  for (const f of usable) {
    if (f.kind === "table" && f.tableText) {
      docs.push({ id: f.id, filename: f.filename, type: "survey", content: f.tableText, uploadedAt: f.uploadedAt });
    }
  }
  return docs;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/study.ts lib/study.test.ts lib/readiness.ts lib/readiness.test.ts lib/fileUpdates.ts lib/fileUpdates.test.ts lib/analysisDocuments.ts lib/analysisDocuments.test.ts
git commit -m "feat: add readiness rules, study validation, file updates, and analysis adapter

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Store — study, participants (with label counter), per-file records, legacy migration

**Files:**
- Modify: `lib/store.ts`
- Create: `lib/legacy.ts`, `lib/legacy.test.ts`, `lib/store.test.ts`

**Interfaces:**
- Consumes: `parseSpeakerLines`, `defaultSpeakerRoles` (Task 2); types (Task 2).
- Produces (`lib/store.ts`): `getStudySetup(): Promise<StudySetup | null>`, `setStudySetup(s: StudySetup): Promise<void>`, `getParticipants(): Promise<Participant[]>`, `setParticipants(list: Participant[]): Promise<void>`, `allocateParticipantLabel(): Promise<string>`, `listFiles(): Promise<ResearchFile[]>` (sorted by `uploadedAt`, migrates legacy documents once), `getFile(id: string): Promise<ResearchFile | null>`, `putFile(file: ResearchFile): Promise<void>`, `deleteFile(id: string): Promise<void>`. `clearAll()` also clears these. Existing exports stay until Task 10.
- Produces (`lib/legacy.ts`): `legacyDocumentToFile(doc: Document): ResearchFile`.

- [ ] **Step 1: Write the failing tests**

`lib/legacy.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { legacyDocumentToFile } from "./legacy";

describe("legacyDocumentToFile", () => {
  it("turns an old interview into an untagged, unreviewed transcript with suggested roles", () => {
    const f = legacyDocumentToFile({ id: "d1", filename: "interview-1.txt", type: "interview", content: "Interviewer: hi\nParticipant: hello", uploadedAt: "2026-09-01T00:00:00.000Z" });
    expect(f).toMatchObject({ id: "d1", kind: "transcript", participantId: null, status: "ready", reviewed: false, blobPathname: null });
    expect(f.speakerRoles).toEqual({ Interviewer: "moderator", Participant: "participant" });
    expect(f.segments).toHaveLength(2);
  });

  it("turns an old survey into a reviewed table", () => {
    const f = legacyDocumentToFile({ id: "d2", filename: "survey.csv", type: "survey", content: "q | a", uploadedAt: "2026-09-01T00:00:00.000Z" });
    expect(f).toMatchObject({ kind: "table", tableText: "q | a", reviewed: true, segments: [] });
  });
});
```

`lib/store.test.ts` (runs against the in-memory store — Vitest does not load `.env*` files, so Turso is off):

```ts
import { beforeEach, describe, expect, it } from "vitest";
import {
  addDocuments, allocateParticipantLabel, clearAll, deleteFile, getFile, getParticipants,
  getStudySetup, listFiles, putFile, setParticipants, setStudySetup,
} from "./store";
import type { ResearchFile } from "./types";

const file = (id: string, uploadedAt: string): ResearchFile => ({
  id, filename: `${id}.txt`, kind: "transcript", sizeBytes: 1, blobPathname: `b/${id}`, participantId: null,
  status: "uploaded", error: null, statusChangedAt: uploadedAt, durationSec: null, segments: [],
  tableText: null, speakerRoles: {}, reviewed: false, uploadedAt,
});

beforeEach(async () => {
  await clearAll();
});

describe("store", () => {
  it("saves study setup and participants", async () => {
    await setStudySetup({ startDate: "2026-10-01", endDate: null, methodology: "survey", methodologyOther: "" });
    expect((await getStudySetup())?.methodology).toBe("survey");
    await setParticipants([{ id: "p", label: "P1", mode: null, durationMinutes: null, durationSource: null }]);
    expect(await getParticipants()).toHaveLength(1);
  });

  it("never reuses a participant label, even after deletion", async () => {
    expect(await allocateParticipantLabel()).toBe("P1");
    expect(await allocateParticipantLabel()).toBe("P2");
    await setParticipants([]);
    expect(await allocateParticipantLabel()).toBe("P3");
  });

  it("stores files individually and lists them by upload time", async () => {
    await putFile(file("b", "2026-10-09T11:00:00.000Z"));
    await putFile(file("a", "2026-10-09T10:00:00.000Z"));
    expect((await listFiles()).map((f) => f.id)).toEqual(["a", "b"]);
    await putFile({ ...file("a", "2026-10-09T10:00:00.000Z"), status: "ready" });
    expect((await getFile("a"))?.status).toBe("ready");
    await deleteFile("a");
    expect(await getFile("a")).toBeNull();
  });

  it("migrates legacy documents into untagged files once", async () => {
    await addDocuments([{ id: "d1", filename: "interview-1.txt", type: "interview", content: "P1: hi", uploadedAt: "2026-09-01T00:00:00.000Z" }]);
    expect((await listFiles()).map((f) => [f.id, f.participantId])).toEqual([["d1", null]]);
    expect(await listFiles()).toHaveLength(1);
  });

  it("clearAll removes study, participants, counter, and files", async () => {
    await setStudySetup({ startDate: "2026-10-01", endDate: null, methodology: null, methodologyOther: "" });
    await allocateParticipantLabel();
    await putFile(file("a", "2026-10-09T10:00:00.000Z"));
    await clearAll();
    expect(await getStudySetup()).toBeNull();
    expect(await listFiles()).toEqual([]);
    expect(await allocateParticipantLabel()).toBe("P1");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test`
Expected: FAIL — `./legacy` missing; store exports missing.

- [ ] **Step 3: Implement `lib/legacy.ts`**

```ts
import { defaultSpeakerRoles, parseSpeakerLines } from "./speakers";
import type { Document, ResearchFile } from "./types";

// Documents uploaded before per-file records existed become untagged files,
// so the researcher must assign and review them before the next analysis.
export function legacyDocumentToFile(doc: Document): ResearchFile {
  const isTable = doc.type === "survey";
  const segments = isTable ? [] : parseSpeakerLines(doc.content);
  return {
    id: doc.id,
    filename: doc.filename,
    kind: isTable ? "table" : "transcript",
    sizeBytes: doc.content.length,
    blobPathname: null,
    participantId: null,
    status: "ready",
    error: null,
    statusChangedAt: doc.uploadedAt,
    durationSec: null,
    segments,
    tableText: isTable ? doc.content : null,
    speakerRoles: isTable ? {} : defaultSpeakerRoles(segments),
    reviewed: isTable,
    uploadedAt: doc.uploadedAt,
  };
}
```

- [ ] **Step 4: Extend `lib/store.ts`**

Add to the type import: `Participant, ResearchFile, StudySetup`. Add `import { legacyDocumentToFile } from "./legacy";`.

Add to `interface Store`:

```ts
  study: StudySetup | null;
  participants: Participant[];
  participantCounter: number;
  files: Record<string, ResearchFile>;
```

Add keys after the existing ones:

```ts
const STUDY_KEY = "research:study";
const PARTICIPANTS_KEY = "research:participants";
const PARTICIPANT_COUNTER_KEY = "research:participant-counter";
const FILE_KEY_PREFIX = "research:file:";
```

Add to the `memoryStore` initial object: `study: null, participants: [], participantCounter: 0, files: {},`.

Add these functions (after `getDocuments`):

```ts
export async function getStudySetup(): Promise<StudySetup | null> {
  if (turso) return await getValue<StudySetup>(STUDY_KEY);
  return memoryStore.study;
}

export async function setStudySetup(study: StudySetup): Promise<void> {
  if (turso) return setValue(STUDY_KEY, study);
  memoryStore.study = study;
}

export async function getParticipants(): Promise<Participant[]> {
  if (turso) return (await getValue<Participant[]>(PARTICIPANTS_KEY)) ?? [];
  return memoryStore.participants;
}

export async function setParticipants(participants: Participant[]): Promise<void> {
  if (turso) return setValue(PARTICIPANTS_KEY, participants);
  memoryStore.participants = participants;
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
  const legacy = await getDocuments();
  if (legacy.length === 0) return;
  for (const doc of legacy) await putFile(legacyDocumentToFile(doc));
  if (turso) await deleteValue(DOCUMENTS_KEY);
  else memoryStore.documents = [];
}

export async function listFiles(): Promise<ResearchFile[]> {
  await migrateLegacyDocuments();
  let files: ResearchFile[];
  if (turso) {
    await ensureSchema();
    const result = await turso.execute({
      sql: "SELECT value FROM kv_store WHERE key LIKE ?",
      args: [`${FILE_KEY_PREFIX}%`],
    });
    files = result.rows.map((row) => JSON.parse(row.value as string) as ResearchFile);
  } else {
    files = Object.values(memoryStore.files);
  }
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

export async function deleteFile(id: string): Promise<void> {
  if (turso) return deleteValue(`${FILE_KEY_PREFIX}${id}`);
  delete memoryStore.files[id];
}
```

In `clearAll()`, Turso branch: add to the `Promise.all` list `deleteValue(STUDY_KEY), deleteValue(PARTICIPANTS_KEY), deleteValue(PARTICIPANT_COUNTER_KEY),` and after it:

```ts
    await ensureSchema();
    await turso.execute({ sql: "DELETE FROM kv_store WHERE key LIKE ?", args: [`${FILE_KEY_PREFIX}%`] });
```

Memory branch: add `memoryStore.study = null; memoryStore.participants = []; memoryStore.participantCounter = 0; memoryStore.files = {};`.

Note: a Turso `RETURNING` clause requires libSQL ≥ 0.3 / SQLite 3.35 — Turso supports it. If `npm run build` or the preview reports a syntax error, replace it with a `SELECT` after the upsert.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/store.ts lib/legacy.ts lib/legacy.test.ts lib/store.test.ts
git commit -m "feat: store study setup, participants, and per-file records with legacy migration

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: File processing — blobs, tables, text/DOCX/PDF extraction, audio pipeline

**Files:**
- Create: `lib/blobAccess.ts`, `lib/blobs.ts`, `lib/tables.ts`, `lib/tables.test.ts`, `lib/extract.ts`, `lib/extract.test.ts`, `lib/audio.ts`, `lib/audio.test.ts`, `lib/processFile.ts`, `lib/processFile.test.ts`
- Modify: `lib/openai.ts` (add `transcribeDiarized`)

**Interfaces:**
- Consumes: `parseSpeakerLines`, `defaultSpeakerRoles` (Task 2); `firstChunkSpeakerNames`, `pickReferenceClips`, `mergeChunks`, `DiarizedSegmentInput` (Task 3); `mapLimit` (Task 3).
- Produces (`lib/blobAccess.ts`): `BLOB_ACCESS: "private" | "public"` (client-safe).
- Produces (`lib/blobs.ts`): `downloadBlob(pathname: string): Promise<string>` (local path in a fresh temp dir), `deleteBlobs(pathnames: (string | null)[]): Promise<void>`, `openBlob(pathname: string, range: string | null)` (returns the `@vercel/blob` `get` result).
- Produces (`lib/tables.ts`): `parseCsvToText(raw: string): string`, `parseXlsxToText(data: ArrayBuffer): Promise<string>`.
- Produces (`lib/extract.ts`): `extractTranscriptSegments(filename: string, data: Buffer): Promise<Segment[]>`, `extractPdfSegments(data: Buffer): Promise<Segment[]>`.
- Produces (`lib/openai.ts`): `transcribeDiarized(filePath: string, known?: { names: string[]; references: string[] }): Promise<DiarizedSegmentInput[]>`.
- Produces (`lib/audio.ts`): `CHUNK_SECONDS = 120`, `parseDurationSec(ffmpegOutput: string): number | null`, `transcribeAudioFile(localPath: string): Promise<{ durationSec: number; segments: Segment[] }>`.
- Produces (`lib/processFile.ts`): `class ProcessingError extends Error`, `assertHasSegments(segments: Segment[], kind: FileKind): void`, `processingErrorMessage(error: unknown, kind: FileKind): string`, `processFile(file: ResearchFile): Promise<ResearchFile>`.

- [ ] **Step 1: Write the failing tests**

`lib/tables.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { parseCsvToText } from "./tables";

describe("parseCsvToText", () => {
  it("turns rows into pipe-separated lines and drops blank lines", () => {
    expect(parseCsvToText("q,a\r\n\r\nEasy?,Yes\n")).toBe("q | a\nEasy? | Yes");
  });
});
```

`lib/extract.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { extractTranscriptSegments } from "./extract";

describe("extractTranscriptSegments", () => {
  it("reads .txt and .md as UTF-8 speaker lines", async () => {
    const segments = await extractTranscriptSegments("notes.md", Buffer.from("Moderator: Hi\nP1: Café is fine", "utf8"));
    expect(segments.map((s) => [s.speaker, s.text])).toEqual([["Moderator", "Hi"], ["P1", "Café is fine"]]);
  });
});
```

`lib/audio.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { parseDurationSec } from "./audio";

describe("parseDurationSec", () => {
  it("reads ffmpeg's Duration line", () => {
    expect(parseDurationSec("  Duration: 00:42:10.52, start: 0.000000, bitrate: 128 kb/s")).toBeCloseTo(2530.52);
    expect(parseDurationSec("no duration here")).toBeNull();
  });
});
```

`lib/processFile.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import OpenAI from "openai";
import { assertHasSegments, ProcessingError, processingErrorMessage } from "./processFile";

describe("assertHasSegments", () => {
  it("rejects a recording with no speech and a document with no text", () => {
    expect(() => assertHasSegments([], "audio")).toThrow("No speech was found in this recording");
    expect(() => assertHasSegments([], "pdf")).toThrow("This file has no readable text");
    expect(() => assertHasSegments([{ id: "a1", speaker: "A", text: "hi" }], "audio")).not.toThrow();
  });
});

describe("processingErrorMessage", () => {
  it("explains failures in plain words", () => {
    expect(processingErrorMessage(new ProcessingError("Custom"), "audio")).toBe("Custom");
    const apiError = new OpenAI.APIError(429, undefined, "rate limited", new Headers());
    expect(processingErrorMessage(apiError, "audio")).toBe("Transcription failed (OpenAI error 429) — retry");
    expect(processingErrorMessage(new Error("x"), "pdf")).toBe("Could not read this PDF");
    expect(processingErrorMessage(new Error("x"), "audio")).toBe("Audio could not be decoded");
    expect(processingErrorMessage(new Error("x"), "table")).toBe("Could not read this spreadsheet");
    expect(processingErrorMessage(new Error("x"), "transcript")).toBe("Could not read this document");
  });
});
```

If `new OpenAI.APIError(429, undefined, "rate limited", new Headers())` does not match the SDK constructor signature, check `node_modules/openai/core/error.d.ts` and adjust only the test's construction.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test`
Expected: FAIL — modules missing.

- [ ] **Step 3: Implement**

`lib/blobAccess.ts` (set to `"public"` if the spike found private storage unavailable):

```ts
// Shared by the browser upload and the server, so it lives in a module with
// no server-only imports.
export const BLOB_ACCESS: "private" | "public" = "private";
```

`lib/blobs.ts`:

```ts
import { createWriteStream } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { del, get } from "@vercel/blob";
import { BLOB_ACCESS } from "./blobAccess";

export async function downloadBlob(pathname: string): Promise<string> {
  const result = await get(pathname, { access: BLOB_ACCESS });
  if (!result || result.statusCode !== 200) throw new Error("The uploaded file could not be found in storage");
  const dir = await mkdtemp(path.join(tmpdir(), "research-"));
  const local = path.join(dir, path.basename(pathname));
  await pipeline(Readable.fromWeb(result.stream as WebReadableStream), createWriteStream(local));
  return local;
}

export function openBlob(pathname: string, range: string | null) {
  return get(pathname, { access: BLOB_ACCESS, ...(range ? { headers: { Range: range } } : {}) });
}

// Best effort: a failed blob delete is logged but never blocks removing the
// file's record.
export async function deleteBlobs(pathnames: (string | null)[]): Promise<void> {
  const list = pathnames.filter((p): p is string => Boolean(p));
  if (list.length === 0) return;
  try {
    await del(list);
  } catch (error) {
    console.error("Blob delete failed", error);
  }
}
```

`lib/tables.ts` (moved from `app/api/upload/route.ts`):

```ts
import ExcelJS from "exceljs";

export function parseCsvToText(raw: string): string {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((row) => row.split(",").join(" | "))
    .join("\n");
}

export async function parseXlsxToText(data: ArrayBuffer): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data);
  return workbook.worksheets
    .map((sheet) => {
      const rows: string[] = [];
      sheet.eachRow((row) => {
        const cells = (row.values as ExcelJS.CellValue[]).slice(1);
        rows.push(cells.map((cell) => (cell == null ? "" : String(cell))).join(" | "));
      });
      const body = rows.join("\n");
      return workbook.worksheets.length > 1 ? `--- Sheet: ${sheet.name} ---\n${body}` : body;
    })
    .join("\n\n");
}
```

`lib/extract.ts`:

```ts
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { parseSpeakerLines } from "./speakers";
import type { Segment } from "./types";

export async function extractTranscriptSegments(filename: string, data: Buffer): Promise<Segment[]> {
  const text = filename.toLowerCase().endsWith(".docx")
    ? (await mammoth.extractRawText({ buffer: data })).value
    : data.toString("utf8");
  return parseSpeakerLines(text);
}

export async function extractPdfSegments(data: Buffer): Promise<Segment[]> {
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { text } = await extractText(pdf, { mergePages: false });
  return text
    .flatMap((pageText, i) => parseSpeakerLines(pageText, { page: i + 1 }))
    .map((s, i) => ({ ...s, id: `s${i + 1}` }));
}
```

Append to `lib/openai.ts`:

```ts
import { createReadStream } from "node:fs";
import type { DiarizedSegmentInput } from "./chunks";

const TRANSCRIBE_MODEL = "gpt-4o-transcribe-diarize";

export async function transcribeDiarized(
  filePath: string,
  known?: { names: string[]; references: string[] },
): Promise<DiarizedSegmentInput[]> {
  const result = await client.audio.transcriptions.create({
    file: createReadStream(filePath),
    model: TRANSCRIBE_MODEL,
    response_format: "diarized_json",
    chunking_strategy: "auto",
    ...(known ? { known_speaker_names: known.names, known_speaker_references: known.references } : {}),
  });
  const segments = (result as unknown as { segments?: DiarizedSegmentInput[] }).segments ?? [];
  return segments.map(({ speaker, start, end, text }) => ({ speaker, start, end, text }));
}
```

(Move the two new `import` lines to the top of the file with the other imports.)

`lib/audio.ts`:

```ts
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { firstChunkSpeakerNames, mergeChunks, pickReferenceClips, type ChunkTranscript } from "./chunks";
import { mapLimit } from "./limit";
import { transcribeDiarized } from "./openai";
import type { Segment } from "./types";

const run = promisify(execFile);

export const CHUNK_SECONDS = 120;
const CHUNK_CONCURRENCY = 40;

function ffmpeg(): string {
  if (!ffmpegPath) throw new Error("ffmpeg is not available");
  return ffmpegPath;
}

export function parseDurationSec(ffmpegOutput: string): number | null {
  const m = ffmpegOutput.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

// `ffmpeg -i` with no output exits non-zero but prints the duration.
async function probeDuration(file: string): Promise<number> {
  try {
    await run(ffmpeg(), ["-hide_banner", "-i", file]);
  } catch (error) {
    const duration = parseDurationSec(String((error as { stderr?: string }).stderr ?? ""));
    if (duration !== null) return duration;
  }
  throw new Error("Could not read the audio duration");
}

async function splitIntoChunks(input: string, dir: string): Promise<string[]> {
  await run(
    ffmpeg(),
    ["-hide_banner", "-y", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k",
      "-f", "segment", "-segment_time", String(CHUNK_SECONDS), "-reset_timestamps", "1",
      path.join(dir, "chunk%03d.mp3")],
    { maxBuffer: 10 * 1024 * 1024 },
  );
  return (await readdir(dir)).filter((n) => n.startsWith("chunk")).sort().map((n) => path.join(dir, n));
}

async function cutReference(input: string, start: number, duration: number, out: string): Promise<string> {
  await run(ffmpeg(), ["-hide_banner", "-y", "-ss", String(start), "-t", String(duration), "-i", input, "-ac", "1", "-b:a", "32k", out]);
  return `data:audio/mpeg;base64,${(await readFile(out)).toString("base64")}`;
}

// Transcribes a recording of any length: split into 2-minute chunks,
// transcribe chunk 1, then the rest in parallel using voice samples from
// chunk 1 so speaker labels stay consistent across chunks.
export async function transcribeAudioFile(localPath: string): Promise<{ durationSec: number; segments: Segment[] }> {
  const durationSec = await probeDuration(localPath);
  const dir = await mkdtemp(path.join(tmpdir(), "chunks-"));
  const chunkPaths = await splitIntoChunks(localPath, dir);
  if (chunkPaths.length === 0) throw new Error("No audio chunks were produced");

  const chunkDurations = await Promise.all(chunkPaths.map(probeDuration));
  const offsets = chunkDurations.map((_, i) => chunkDurations.slice(0, i).reduce((a, b) => a + b, 0));

  const first = await transcribeDiarized(chunkPaths[0]);
  const clips = pickReferenceClips(first, firstChunkSpeakerNames(first));
  const references = await Promise.all(
    clips.map((c, i) => cutReference(chunkPaths[0], c.start, c.duration, path.join(dir, `ref${i}.mp3`))),
  );
  const known = clips.length > 0 ? { names: clips.map((c) => c.name), references } : undefined;

  const rest = await mapLimit(chunkPaths.slice(1), CHUNK_CONCURRENCY, async (chunkPath, i): Promise<ChunkTranscript> => {
    const index = i + 1;
    let segments;
    try {
      segments = await transcribeDiarized(chunkPath, known);
    } catch (error) {
      if (!known) throw error;
      console.error("Speaker references rejected; retrying chunk without them", error);
      segments = await transcribeDiarized(chunkPath);
    }
    return { index, offsetSec: offsets[index], segments };
  });

  return { durationSec, segments: mergeChunks([{ index: 0, offsetSec: 0, segments: first }, ...rest]) };
}
```

`lib/processFile.ts`:

```ts
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import OpenAI from "openai";
import { transcribeAudioFile } from "./audio";
import { downloadBlob } from "./blobs";
import { extractPdfSegments, extractTranscriptSegments } from "./extract";
import { defaultSpeakerRoles } from "./speakers";
import { parseCsvToText, parseXlsxToText } from "./tables";
import type { FileKind, ResearchFile, Segment } from "./types";

export class ProcessingError extends Error {}

export function assertHasSegments(segments: Segment[], kind: FileKind): void {
  if (segments.length > 0) return;
  throw new ProcessingError(kind === "audio" ? "No speech was found in this recording" : "This file has no readable text");
}

export function processingErrorMessage(error: unknown, kind: FileKind): string {
  if (error instanceof ProcessingError) return error.message;
  if (error instanceof OpenAI.APIError) return `Transcription failed (OpenAI error ${error.status ?? "unknown"}) — retry`;
  switch (kind) {
    case "pdf":
      return "Could not read this PDF";
    case "audio":
      return "Audio could not be decoded";
    case "table":
      return "Could not read this spreadsheet";
    default:
      return "Could not read this document";
  }
}

// Downloads the original from Blob and returns the file with its transcript
// or table filled in and status "ready". Throws on failure; the caller stores
// the failure message.
export async function processFile(file: ResearchFile): Promise<ResearchFile> {
  if (!file.blobPathname) throw new ProcessingError("This file has no stored original to process — remove it and upload again");
  const local = await downloadBlob(file.blobPathname);
  const ready = (patch: Partial<ResearchFile>): ResearchFile => ({
    ...file, ...patch, status: "ready", error: null, statusChangedAt: new Date().toISOString(),
  });
  try {
    switch (file.kind) {
      case "audio": {
        const { durationSec, segments } = await transcribeAudioFile(local);
        assertHasSegments(segments, "audio");
        return ready({ durationSec, segments, speakerRoles: {}, reviewed: false });
      }
      case "transcript": {
        const segments = await extractTranscriptSegments(file.filename, await readFile(local));
        assertHasSegments(segments, "transcript");
        return ready({ segments, speakerRoles: defaultSpeakerRoles(segments), reviewed: false });
      }
      case "pdf": {
        const segments = await extractPdfSegments(await readFile(local));
        assertHasSegments(segments, "pdf");
        return ready({ segments, speakerRoles: defaultSpeakerRoles(segments), reviewed: false });
      }
      case "table": {
        const data = await readFile(local);
        const tableText = file.filename.toLowerCase().endsWith(".xlsx")
          ? await parseXlsxToText(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer)
          : parseCsvToText(data.toString("utf8"));
        if (!tableText.trim()) throw new ProcessingError("This spreadsheet is empty");
        return ready({ tableText, reviewed: true });
      }
    }
  } finally {
    await rm(path.dirname(local), { recursive: true, force: true });
  }
}
```

- [ ] **Step 4: Run the tests and the type check**

Run: `npm test && npx tsc --noEmit -p .`
Expected: tests PASS; tsc exits 0.

- [ ] **Step 5: Commit**

```bash
git add lib/blobAccess.ts lib/blobs.ts lib/tables.ts lib/tables.test.ts lib/extract.ts lib/extract.test.ts lib/audio.ts lib/audio.test.ts lib/processFile.ts lib/processFile.test.ts lib/openai.ts
git commit -m "feat: process uploaded files — chunked diarized audio, text, DOCX, PDF, tables

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: API routes

**Files:**
- Create: `app/api/study/route.ts`, `app/api/participants/route.ts`, `app/api/participants/[id]/route.ts`, `app/api/files/route.ts`, `app/api/files/upload-token/route.ts`, `app/api/files/[id]/route.ts`, `app/api/files/[id]/process/route.ts`, `app/api/files/[id]/audio/route.ts`, `app/api/readiness/route.ts`, `lib/fileSummary.ts`
- Modify: `app/api/clear/route.ts`
- Delete: `app/api/upload/route.ts`, `app/api/documents/route.ts`, `app/api/study-metadata/route.ts`; in `lib/openai.ts` delete the old `transcribeAudio` (Whisper) function.

**Interfaces:**
- Consumes: store (Task 5), `applyFileUpdate`, `markStale`, `UpdateError` (Task 4), `getBlockers` (Task 4), `normalizeStudySetup`, `EMPTY_STUDY` (Task 4), `syncAudioDurations` (Task 3), `processFile`, `processingErrorMessage` (Task 6), `deleteBlobs`, `openBlob` (Task 6), `fileKindFor`, `ALLOWED_CONTENT_TYPES`, `MAX_UPLOAD_BYTES` (Task 2).
- Produces (`lib/fileSummary.ts`): `type FileSummary = Omit<ResearchFile, "segments" | "tableText"> & { segmentCount: number }`, `toFileSummary(file: ResearchFile): FileSummary`.
- Produces HTTP: as in the spec's *API Routes* table, plus `DELETE /api/participants/:id` (409 if the participant has files). `GET /api/files` → `{ files: FileSummary[] }`; `GET /api/files/:id` → `{ file: ResearchFile }`; `GET /api/readiness` → `{ blockers: Blocker[], participantCount: number }`.

- [ ] **Step 1: Write the summary helper**

`lib/fileSummary.ts`:

```ts
import type { ResearchFile } from "./types";

// What the Upload page polls: everything but the (possibly large) transcript.
export type FileSummary = Omit<ResearchFile, "segments" | "tableText"> & { segmentCount: number };

export function toFileSummary(file: ResearchFile): FileSummary {
  const { segments, tableText, ...rest } = file;
  void tableText;
  return { ...rest, segmentCount: segments.length };
}
```

- [ ] **Step 2: Study and participant routes**

`app/api/study/route.ts`:

```ts
import { NextResponse } from "next/server";
import { getStudySetup, setStudySetup } from "@/lib/store";
import { EMPTY_STUDY, normalizeStudySetup } from "@/lib/study";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ study: (await getStudySetup()) ?? EMPTY_STUDY });
}

export async function PUT(request: Request) {
  const study = normalizeStudySetup(await request.json().catch(() => null));
  await setStudySetup(study);
  return NextResponse.json({ study });
}
```

`app/api/participants/route.ts`:

```ts
import { NextResponse } from "next/server";
import { allocateParticipantLabel, getParticipants, setParticipants } from "@/lib/store";
import type { Participant } from "@/lib/types";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ participants: await getParticipants() });
}

export async function POST() {
  const participant: Participant = {
    id: crypto.randomUUID(),
    label: await allocateParticipantLabel(),
    mode: null,
    durationMinutes: null,
    durationSource: null,
  };
  await setParticipants([...(await getParticipants()), participant]);
  return NextResponse.json({ participant }, { status: 201 });
}
```

`app/api/participants/[id]/route.ts`:

```ts
import { NextResponse } from "next/server";
import { syncAudioDurations } from "@/lib/durations";
import { getParticipants, listFiles, setParticipants } from "@/lib/store";
import type { Participant } from "@/lib/types";

export const runtime = "nodejs";

export async function PATCH(request: Request, ctx: RouteContext<"/api/participants/[id]">) {
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const participants = await getParticipants();
  const current = participants.find((p) => p.id === id);
  if (!current) return NextResponse.json({ error: "Participant not found" }, { status: 404 });

  let next: Participant = { ...current };
  if ("mode" in body) {
    if (body.mode !== null && body.mode !== "online" && body.mode !== "in-person") {
      return NextResponse.json({ error: "Mode must be online or in person" }, { status: 400 });
    }
    next.mode = body.mode as Participant["mode"];
  }
  if ("durationMinutes" in body) {
    const minutes = body.durationMinutes;
    if (minutes === null) {
      next = { ...next, durationMinutes: null, durationSource: null };
    } else if (typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0 && minutes <= 600) {
      next = { ...next, durationMinutes: Math.round(minutes), durationSource: "manual" };
    } else {
      return NextResponse.json({ error: "Duration must be between 1 and 600 minutes" }, { status: 400 });
    }
  }

  // Clearing a manual duration falls back to the audio length, if any.
  const updated = syncAudioDurations(participants.map((p) => (p.id === id ? next : p)), await listFiles());
  await setParticipants(updated);
  return NextResponse.json({ participant: updated.find((p) => p.id === id) });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/participants/[id]">) {
  const { id } = await ctx.params;
  if ((await listFiles()).some((f) => f.participantId === id)) {
    return NextResponse.json({ error: "Move or remove this participant's files first" }, { status: 409 });
  }
  await setParticipants((await getParticipants()).filter((p) => p.id !== id));
  return NextResponse.json({ deleted: true });
}
```

- [ ] **Step 3: File routes**

`app/api/files/upload-token/route.ts`:

```ts
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { ALLOWED_CONTENT_TYPES, fileKindFor, MAX_UPLOAD_BYTES } from "@/lib/fileKinds";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json()) as HandleUploadBody;
  try {
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!fileKindFor(pathname)) throw new Error(`Unsupported file type: ${pathname}`);
        return {
          allowedContentTypes: ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(json);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Upload refused" }, { status: 400 });
  }
}
```

(If TypeScript requires `onUploadCompleted`, add `onUploadCompleted: async () => {},` — the record is created by the browser in the next call, so nothing happens here.)

`app/api/files/route.ts`:

```ts
import { NextResponse } from "next/server";
import { fileKindFor } from "@/lib/fileKinds";
import { toFileSummary } from "@/lib/fileSummary";
import { markStale } from "@/lib/fileUpdates";
import { listFiles, putFile } from "@/lib/store";
import type { ResearchFile } from "@/lib/types";

export const runtime = "nodejs";

export async function GET() {
  const files = await listFiles();
  const stale = markStale(files, new Date());
  await Promise.all(stale.map(putFile));
  const byId = new Map(stale.map((f) => [f.id, f]));
  return NextResponse.json({ files: files.map((f) => toFileSummary(byId.get(f.id) ?? f)) });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const filename = typeof body.filename === "string" ? body.filename : "";
  const kind = fileKindFor(filename);
  if (!kind) return NextResponse.json({ error: `Unsupported file type: ${filename}` }, { status: 400 });
  if (typeof body.blobPathname !== "string" || typeof body.sizeBytes !== "number") {
    return NextResponse.json({ error: "Missing upload details" }, { status: 400 });
  }
  const now = new Date().toISOString();
  const file: ResearchFile = {
    id: crypto.randomUUID(),
    filename,
    kind,
    sizeBytes: body.sizeBytes,
    blobPathname: body.blobPathname,
    participantId: null,
    status: "uploaded",
    error: null,
    statusChangedAt: now,
    durationSec: null,
    segments: [],
    tableText: null,
    speakerRoles: {},
    reviewed: false,
    uploadedAt: now,
  };
  await putFile(file);
  return NextResponse.json({ file: toFileSummary(file) }, { status: 201 });
}
```

`app/api/files/[id]/route.ts`:

```ts
import { NextResponse } from "next/server";
import { deleteBlobs } from "@/lib/blobs";
import { syncAudioDurations } from "@/lib/durations";
import { applyFileUpdate, UpdateError, type FileUpdate } from "@/lib/fileUpdates";
import { deleteFile, getFile, getParticipants, listFiles, putFile, setParticipants } from "@/lib/store";

export const runtime = "nodejs";

async function resyncDurations() {
  await setParticipants(syncAudioDurations(await getParticipants(), await listFiles()));
}

export async function GET(_request: Request, ctx: RouteContext<"/api/files/[id]">) {
  const { id } = await ctx.params;
  const file = await getFile(id);
  if (!file) return NextResponse.json({ error: "File not found" }, { status: 404 });
  return NextResponse.json({ file });
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/files/[id]">) {
  const { id } = await ctx.params;
  const file = await getFile(id);
  if (!file) return NextResponse.json({ error: "File not found" }, { status: 404 });
  const update = (await request.json().catch(() => null)) as FileUpdate | null;
  if (!update || typeof update !== "object") return NextResponse.json({ error: "Invalid update" }, { status: 400 });

  try {
    const participantIds = (await getParticipants()).map((p) => p.id);
    const updated = applyFileUpdate(file, update, participantIds);
    await putFile(updated);
    if ("participantId" in update) await resyncDurations();
    return NextResponse.json({ file: updated });
  } catch (error) {
    if (error instanceof UpdateError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/files/[id]">) {
  const { id } = await ctx.params;
  const file = await getFile(id);
  if (!file) return NextResponse.json({ deleted: true });
  await deleteBlobs([file.blobPathname]);
  await deleteFile(id);
  await resyncDurations();
  return NextResponse.json({ deleted: true });
}
```

`app/api/files/[id]/process/route.ts`:

```ts
import { NextResponse } from "next/server";
import { syncAudioDurations } from "@/lib/durations";
import { STALE_AFTER_MS } from "@/lib/fileUpdates";
import { processFile, processingErrorMessage } from "@/lib/processFile";
import { getFile, getParticipants, listFiles, putFile, setParticipants } from "@/lib/store";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(_request: Request, ctx: RouteContext<"/api/files/[id]/process">) {
  const { id } = await ctx.params;
  const file = await getFile(id);
  if (!file) return NextResponse.json({ error: "File not found" }, { status: 404 });
  const runningFor = Date.now() - new Date(file.statusChangedAt).getTime();
  if (file.status === "processing" && runningFor < STALE_AFTER_MS) {
    return NextResponse.json({ error: "This file is already being processed" }, { status: 409 });
  }
  if (file.status === "ready") return NextResponse.json({ file });

  const processing = { ...file, status: "processing" as const, error: null, statusChangedAt: new Date().toISOString() };
  await putFile(processing);

  try {
    const ready = await processFile(processing);
    // Re-read so a participant assigned while this was processing is kept.
    const latest = (await getFile(id)) ?? processing;
    const saved = { ...ready, participantId: latest.participantId };
    await putFile(saved);
    if (saved.kind === "audio") {
      await setParticipants(syncAudioDurations(await getParticipants(), await listFiles()));
    }
    return NextResponse.json({ file: saved });
  } catch (error) {
    console.error(`Processing failed for ${file.filename}`, error);
    const latest = (await getFile(id)) ?? processing;
    const failed = {
      ...latest,
      status: "failed" as const,
      error: processingErrorMessage(error, file.kind),
      statusChangedAt: new Date().toISOString(),
    };
    await putFile(failed);
    return NextResponse.json({ file: failed }, { status: 502 });
  }
}
```

`app/api/files/[id]/audio/route.ts`:

```ts
import { NextResponse } from "next/server";
import { openBlob } from "@/lib/blobs";
import { getFile } from "@/lib/store";

export const runtime = "nodejs";

// Streams the original recording for the review player so a private blob
// never needs a public URL. Range requests are passed through for seeking.
export async function GET(request: Request, ctx: RouteContext<"/api/files/[id]/audio">) {
  const { id } = await ctx.params;
  const file = await getFile(id);
  if (!file?.blobPathname || file.kind !== "audio") {
    return NextResponse.json({ error: "Recording not found" }, { status: 404 });
  }
  const range = request.headers.get("range");
  const blob = await openBlob(file.blobPathname, range);
  if (!blob || blob.statusCode !== 200) return NextResponse.json({ error: "Recording not found" }, { status: 404 });

  const headers = new Headers({ "Content-Type": blob.blob.contentType || "audio/mpeg", "Cache-Control": "private, no-store" });
  const contentRange = blob.headers.get("content-range");
  const length = blob.headers.get("content-length");
  if (length) headers.set("Content-Length", length);
  if (contentRange) {
    headers.set("Content-Range", contentRange);
    headers.set("Accept-Ranges", "bytes");
  }
  return new Response(blob.stream, { status: contentRange ? 206 : 200, headers });
}
```

`app/api/readiness/route.ts`:

```ts
import { NextResponse } from "next/server";
import { getBlockers } from "@/lib/readiness";
import { getParticipants, getStudySetup, listFiles } from "@/lib/store";

export const runtime = "nodejs";

export async function GET() {
  const [study, participants, files] = await Promise.all([getStudySetup(), getParticipants(), listFiles()]);
  return NextResponse.json({
    blockers: getBlockers(study, participants, files),
    participantCount: participants.filter((p) => files.some((f) => f.participantId === p.id && f.status === "ready")).length,
  });
}
```

Replace `app/api/clear/route.ts`:

```ts
import { NextResponse } from "next/server";
import { deleteBlobs } from "@/lib/blobs";
import { clearAll, listFiles } from "@/lib/store";

export const runtime = "nodejs";

export async function POST() {
  await deleteBlobs((await listFiles()).map((f) => f.blobPathname));
  await clearAll();
  return NextResponse.json({ cleared: true });
}
```

- [ ] **Step 4: Delete the replaced routes and old transcription**

```bash
git rm app/api/upload/route.ts app/api/documents/route.ts app/api/study-metadata/route.ts
```
Delete `transcribeAudio` from `lib/openai.ts`.

- [ ] **Step 5: Type check, lint, tests**

Run: `npx next typegen && npx tsc --noEmit -p . && npx eslint app lib && npm test`
Expected: tsc reports errors **only** in files that still import the removed routes' consumers: `components/UploadForm.tsx` (fetches `/api/upload`, `/api/documents` — fetch URLs are strings, so no type error), `components/StudyDetailsForm.tsx`, `components/AnalysisRunner.tsx`. Any type error in the new routes must be fixed now. (`next typegen` generates the `RouteContext` types.)

- [ ] **Step 6: Commit**

```bash
git add app/api lib/fileSummary.ts lib/openai.ts
git commit -m "feat: add study, participant, file, processing, audio, and readiness routes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Upload page — study setup, files, participants, readiness

**Files:**
- Create: `components/StudySetupForm.tsx`, `components/UploadWorkspace.tsx`, `components/FileRow.tsx`, `components/ParticipantsTable.tsx`, `components/ReadinessChecklist.tsx`, `lib/format.ts`, `lib/format.test.ts`
- Modify: `app/upload/page.tsx`
- Delete: `components/UploadForm.tsx`, `components/StudyDetailsForm.tsx`

**Interfaces:**
- Consumes: `/api/study`, `/api/participants`, `/api/participants/:id`, `/api/files`, `/api/files/upload-token`, `/api/files/:id`, `/api/files/:id/process`, `/api/readiness`, `/api/clear` (Task 7); `FileSummary` (Task 7); `Blocker`, `participantLabelFor` (Task 4); `METHODOLOGY_LABELS` (Task 4); `durationFlags` (Task 3); `fileKindFor`, `ACCEPTED_EXTENSIONS` (Task 2); `isDuplicateUpload` (Task 4); `mapLimit` (Task 3); `BLOB_ACCESS` (Task 6).
- Produces (`lib/format.ts`): `formatBytes(bytes: number): string`.

- [ ] **Step 1: Write the failing test**

`lib/format.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { formatBytes } from "./format";

describe("formatBytes", () => {
  it("formats sizes for file rows", () => {
    expect(formatBytes(900)).toBe("900 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(2.4 * 1024 * 1024)).toBe("2.4 MB");
    expect(formatBytes(1.2 * 1024 ** 3)).toBe("1.2 GB");
  });
});
```

Run: `npm test` → FAIL (module missing).

- [ ] **Step 2: Implement `lib/format.ts`**

```ts
export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return unit === 0 ? `${value} B` : `${value.toFixed(1)} ${units[unit]}`;
}
```

Run: `npm test` → PASS.

- [ ] **Step 3: Study setup form**

`components/StudySetupForm.tsx`:

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { EMPTY_STUDY, METHODOLOGY_LABELS } from "@/lib/study";
import type { Methodology, StudySetup } from "@/lib/types";

interface StudySetupFormProps {
  onSaved: () => void;
}

const inputClass = "mt-1 w-full rounded-md border border-navy-950/10 px-3 py-2 text-sm text-navy-950";

export function StudySetupForm({ onSaved }: StudySetupFormProps) {
  const [study, setStudy] = useState<StudySetup>(EMPTY_STUDY);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetch("/api/study")
      .then((res) => res.json())
      .then((body: { study: StudySetup }) => setStudy(body.study))
      .catch(() => setStatus("error"));
  }, []);

  function save(next: StudySetup, delayMs: number) {
    setStudy(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setStatus("saving");
      try {
        const res = await fetch("/api/study", { method: "PUT", body: JSON.stringify(next) });
        if (!res.ok) throw new Error();
        setStatus("saved");
        onSaved();
      } catch {
        setStatus("error");
      }
    }, delayMs);
  }

  const complete =
    study.startDate && study.endDate && study.methodology &&
    (study.methodology !== "other" || study.methodologyOther.trim());

  return (
    <div>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-navy-950">
          Study setup {complete && <span className="ml-1 text-green-600">&#10003;</span>}
        </h2>
        <span className="text-xs text-navy-600">
          {status === "saving" ? "Saving…" : status === "saved" ? "Saved" : status === "error" ? "Could not save" : ""}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-4">
        <label className="text-xs font-medium text-navy-600">
          Start date
          <input type="date" className={inputClass} value={study.startDate ?? ""}
            onChange={(e) => save({ ...study, startDate: e.target.value || null }, 0)} />
        </label>
        <label className="text-xs font-medium text-navy-600">
          End date
          <input type="date" className={inputClass} value={study.endDate ?? ""} min={study.startDate ?? undefined}
            onChange={(e) => save({ ...study, endDate: e.target.value || null }, 0)} />
        </label>
        <label className="text-xs font-medium text-navy-600">
          Methodology
          <select className={inputClass} value={study.methodology ?? ""}
            onChange={(e) => save({ ...study, methodology: (e.target.value || null) as Methodology | null }, 0)}>
            <option value="">Choose…</option>
            {Object.entries(METHODOLOGY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      </div>
      {study.methodology === "other" && (
        <label className="mt-3 block text-xs font-medium text-navy-600">
          Describe the methodology
          <input type="text" maxLength={100} className={inputClass} value={study.methodologyOther}
            onChange={(e) => save({ ...study, methodologyOther: e.target.value }, 600)} />
        </label>
      )}
    </div>
  );
}
```

- [ ] **Step 4: File row**

`components/FileRow.tsx`:

```tsx
"use client";

import Link from "next/link";
import type { FileSummary } from "@/lib/fileSummary";
import { formatBytes } from "@/lib/format";
import type { Participant } from "@/lib/types";

const NEW_PARTICIPANT = "__new";

const STATUS_STYLES: Record<FileSummary["status"], string> = {
  uploaded: "bg-navy-950/5 text-navy-600",
  processing: "bg-blue-soft text-blue",
  ready: "bg-mint-soft text-navy-950",
  failed: "bg-red-50 text-red-600",
};

const STATUS_LABELS: Record<FileSummary["status"], string> = {
  uploaded: "Uploaded",
  processing: "Processing…",
  ready: "Ready",
  failed: "Failed",
};

interface FileRowProps {
  file: FileSummary;
  participants: Participant[];
  onAssign: (fileId: string, participantId: string | null | typeof NEW_PARTICIPANT) => void;
  onRetry: (fileId: string) => void;
  onRemove: (fileId: string) => void;
}

export { NEW_PARTICIPANT };

export function FileRow({ file, participants, onAssign, onRetry, onRemove }: FileRowProps) {
  const untagged = file.participantId === null;
  return (
    <li className={`flex flex-wrap items-center gap-3 rounded-lg border px-4 py-2 text-sm shadow-sm ${untagged ? "border-orange bg-orange-soft/40" : "border-navy-950/5 bg-white"}`}>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-navy-950">{file.filename}</p>
        <p className="text-xs text-navy-600">
          {file.kind} · {formatBytes(file.sizeBytes)}
          {untagged && <span className="ml-2 font-medium text-orange">Assign a participant</span>}
          {file.status === "failed" && file.error && <span className="ml-2 text-red-600">{file.error}</span>}
        </p>
      </div>
      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLES[file.status]}`}>
        {STATUS_LABELS[file.status]}
      </span>
      <select
        aria-label={`Participant for ${file.filename}`}
        value={file.participantId ?? ""}
        onChange={(e) => onAssign(file.id, e.target.value === "" ? null : e.target.value)}
        className="rounded-md border border-navy-950/10 px-2 py-1 text-xs text-navy-950"
      >
        <option value="">Assign a participant…</option>
        {participants.map((p) => (
          <option key={p.id} value={p.id}>{p.label}</option>
        ))}
        {file.kind === "table" && <option value="study">Study-wide</option>}
        <option value={NEW_PARTICIPANT}>+ New participant</option>
      </select>
      {file.status === "ready" && file.kind !== "table" && (
        <Link href={`/upload/review/${file.id}`} className="text-xs font-medium text-blue hover:underline">
          {file.reviewed ? "Reviewed ✓" : "Review transcript"}
        </Link>
      )}
      {file.status === "failed" && (
        <button type="button" onClick={() => onRetry(file.id)} className="text-xs font-medium text-blue hover:underline">
          Retry
        </button>
      )}
      <button type="button" onClick={() => onRemove(file.id)} className="text-xs text-navy-300 hover:text-orange">
        Remove
      </button>
    </li>
  );
}
```

- [ ] **Step 5: Participants table and readiness checklist**

`components/ParticipantsTable.tsx`:

```tsx
"use client";

import { durationFlags } from "@/lib/durations";
import type { FileSummary } from "@/lib/fileSummary";
import type { Participant, SessionMode } from "@/lib/types";

interface ParticipantsTableProps {
  participants: Participant[];
  files: FileSummary[];
  onUpdate: (id: string, patch: { mode?: SessionMode | null; durationMinutes?: number | null }) => void;
  onDelete: (id: string) => void;
}

export function ParticipantsTable({ participants, files, onUpdate, onDelete }: ParticipantsTableProps) {
  const flags = durationFlags(participants);
  if (participants.length === 0) {
    return <p className="text-sm text-navy-600">Participants appear here once you assign files to them.</p>;
  }
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-navy-950/10 text-left text-xs text-navy-600">
          <th className="py-2 font-medium">Participant</th>
          <th className="py-2 font-medium">Session mode</th>
          <th className="py-2 font-medium">Duration (min)</th>
          <th className="py-2 font-medium">Files</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {participants.map((p) => {
          const fileCount = files.filter((f) => f.participantId === p.id).length;
          return (
            <tr key={p.id} className="border-b border-navy-950/5 align-top">
              <td className="py-2 font-semibold text-navy-950">{p.label}</td>
              <td className="py-2">
                <select
                  aria-label={`${p.label} session mode`}
                  value={p.mode ?? ""}
                  onChange={(e) => onUpdate(p.id, { mode: (e.target.value || null) as SessionMode | null })}
                  className="rounded-md border border-navy-950/10 px-2 py-1 text-xs"
                >
                  <option value="">Choose…</option>
                  <option value="online">Online</option>
                  <option value="in-person">In person</option>
                </select>
              </td>
              <td className="py-2">
                <input
                  aria-label={`${p.label} session duration in minutes`}
                  type="number"
                  min={1}
                  max={600}
                  key={`${p.id}-${p.durationMinutes}`}
                  defaultValue={p.durationMinutes ?? ""}
                  onBlur={(e) => {
                    const value = e.target.value === "" ? null : Number(e.target.value);
                    if (value !== p.durationMinutes) onUpdate(p.id, { durationMinutes: value });
                  }}
                  className="w-20 rounded-md border border-navy-950/10 px-2 py-1 text-xs"
                />
                {p.durationSource === "audio" && (
                  <span className="ml-2 rounded-full bg-navy-950/5 px-2 py-0.5 text-[10px] text-navy-600">from audio</span>
                )}
                {flags.get(p.id) && <p className="mt-1 text-[11px] text-orange">⚠ {flags.get(p.id)}</p>}
              </td>
              <td className="py-2 text-navy-950">{fileCount}</td>
              <td className="py-2 text-right">
                {fileCount === 0 && (
                  <button type="button" onClick={() => onDelete(p.id)} className="text-xs text-navy-300 hover:text-orange">
                    Remove {p.label}
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
```

`components/ReadinessChecklist.tsx`:

```tsx
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Blocker } from "@/lib/readiness";

export function ReadinessChecklist({ blockers }: { blockers: Blocker[] }) {
  const router = useRouter();
  return (
    <div>
      <h2 className="text-sm font-bold text-navy-950">Ready to analyse</h2>
      {blockers.length === 0 ? (
        <p className="mt-2 text-sm text-green-600">&#10003; Everything is in place.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {blockers.map((b) => (
            <li key={`${b.href}-${b.message}`} className="text-sm text-navy-950">
              <span className="mr-2 text-orange">•</span>
              <Link href={b.href} className="hover:underline">{b.message}</Link>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        disabled={blockers.length > 0}
        onClick={() => router.push("/analysis")}
        className="mt-4 inline-flex items-center justify-center rounded-lg bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark disabled:cursor-not-allowed disabled:bg-navy-300"
      >
        Continue to analysis
      </button>
    </div>
  );
}
```

- [ ] **Step 6: Upload workspace (state, polling, uploads, sample data)**

`components/UploadWorkspace.tsx`:

```tsx
"use client";

import { upload } from "@vercel/blob/client";
import { useCallback, useEffect, useState } from "react";
import { BLOB_ACCESS } from "@/lib/blobAccess";
import { ACCEPTED_EXTENSIONS, fileKindFor } from "@/lib/fileKinds";
import type { FileSummary } from "@/lib/fileSummary";
import { isDuplicateUpload } from "@/lib/fileUpdates";
import { mapLimit } from "@/lib/limit";
import type { Blocker } from "@/lib/readiness";
import type { Participant, SessionMode } from "@/lib/types";
import { FileRow, NEW_PARTICIPANT } from "./FileRow";
import { HypothesisUpload } from "./HypothesisUpload";
import { ParticipantsTable } from "./ParticipantsTable";
import { ReadinessChecklist } from "./ReadinessChecklist";
import { StudySetupForm } from "./StudySetupForm";

interface LocalUpload {
  key: string;
  file: File;
  progress: number;
  error: string | null;
}

interface Preset {
  participant: "new" | "study";
  autoReview: boolean;
}

const UPLOAD_CONCURRENCY = 3;
const MULTIPART_ABOVE_BYTES = 50 * 1024 * 1024;

const SAMPLE_TEXT: { path: string; preset: Preset }[] = [
  { path: "/sample-data/interview-1.txt", preset: { participant: "new", autoReview: true } },
  { path: "/sample-data/interview-2.txt", preset: { participant: "new", autoReview: true } },
  { path: "/sample-data/interview-3.txt", preset: { participant: "new", autoReview: true } },
  { path: "/sample-data/survey-1.csv", preset: { participant: "study", autoReview: false } },
];
const SAMPLE_AUDIO: { path: string; preset: Preset }[] = [1, 2, 3].map((n) => ({
  path: `/sample-data/interview-audio-${n}.mp3`,
  preset: { participant: "new", autoReview: false },
}));

const card = "rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm";

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? "Request failed");
  return body as T;
}

export function UploadWorkspace() {
  const [files, setFiles] = useState<FileSummary[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [blockers, setBlockers] = useState<Blocker[]>([]);
  const [uploads, setUploads] = useState<LocalUpload[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [f, p, r] = await Promise.all([
      fetch("/api/files").then((res) => json<{ files: FileSummary[] }>(res)),
      fetch("/api/participants").then((res) => json<{ participants: Participant[] }>(res)),
      fetch("/api/readiness").then((res) => json<{ blockers: Blocker[] }>(res)),
    ]);
    setFiles(f.files);
    setParticipants(p.participants);
    setBlockers(r.blockers);
  }, []);

  useEffect(() => {
    refresh().catch(() => setMessage("Could not load your research files"));
  }, [refresh]);

  const busy = files.some((f) => f.status === "uploaded" || f.status === "processing");
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => refresh().catch(() => {}), 3000);
    return () => clearInterval(timer);
  }, [busy, refresh]);

  async function createParticipant(): Promise<Participant> {
    const { participant } = await json<{ participant: Participant }>(await fetch("/api/participants", { method: "POST" }));
    return participant;
  }

  async function patchFile(id: string, body: object) {
    await json(await fetch(`/api/files/${id}`, { method: "PATCH", body: JSON.stringify(body) }));
  }

  async function uploadOne(file: File, preset?: Preset) {
    const key = crypto.randomUUID();
    const setUpload = (patch: Partial<LocalUpload>) =>
      setUploads((prev) => prev.map((u) => (u.key === key ? { ...u, ...patch } : u)));
    setUploads((prev) => [...prev, { key, file, progress: 0, error: null }]);
    try {
      const blob = await upload(file.name, file, {
        access: BLOB_ACCESS,
        handleUploadUrl: "/api/files/upload-token",
        multipart: file.size > MULTIPART_ABOVE_BYTES,
        onUploadProgress: ({ percentage }) => setUpload({ progress: percentage }),
      });
      const { file: created } = await json<{ file: FileSummary }>(
        await fetch("/api/files", {
          method: "POST",
          body: JSON.stringify({ filename: file.name, sizeBytes: file.size, blobPathname: blob.pathname }),
        }),
      );
      setUploads((prev) => prev.filter((u) => u.key !== key));
      if (preset) {
        const participantId = preset.participant === "study" ? "study" : (await createParticipant()).id;
        await patchFile(created.id, { participantId });
      }
      await refresh();
      const processed = await fetch(`/api/files/${created.id}/process`, { method: "POST" });
      if (processed.ok && preset?.autoReview) await patchFile(created.id, { reviewed: true });
    } catch (error) {
      setUpload({ error: error instanceof Error ? error.message : "Upload failed" });
    } finally {
      await refresh().catch(() => {});
    }
  }

  async function addFiles(selected: File[], preset?: Preset) {
    setMessage(null);
    const skipped: string[] = [];
    const accepted = selected.filter((f) => {
      if (!fileKindFor(f.name)) {
        skipped.push(`${f.name} (unsupported type)`);
        return false;
      }
      if (isDuplicateUpload(f.name, f.size, files)) {
        skipped.push(`${f.name} (already uploaded)`);
        return false;
      }
      return true;
    });
    if (skipped.length) setMessage(`Not uploaded: ${skipped.join(", ")}`);
    await mapLimit(accepted, UPLOAD_CONCURRENCY, (f) => uploadOne(f, preset));
  }

  async function loadSamples(samples: { path: string; preset: Preset }[]) {
    setMessage(null);
    const loaded = await Promise.all(
      samples.map(async ({ path, preset }) => {
        const blob = await (await fetch(path)).blob();
        return { file: new File([blob], path.split("/").pop() as string, { type: blob.type }), preset };
      }),
    );
    await mapLimit(loaded, UPLOAD_CONCURRENCY, ({ file, preset }) =>
      isDuplicateUpload(file.name, file.size, files) ? Promise.resolve() : uploadOne(file, preset),
    );
  }

  async function assign(fileId: string, value: string | null) {
    try {
      const participantId = value === NEW_PARTICIPANT ? (await createParticipant()).id : value;
      await patchFile(fileId, { participantId });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not assign the file");
    }
    await refresh();
  }

  async function retry(fileId: string) {
    await fetch(`/api/files/${fileId}/process`, { method: "POST" });
    await refresh();
  }

  async function remove(fileId: string) {
    if (!window.confirm("Remove this file and its transcript?")) return;
    await fetch(`/api/files/${fileId}`, { method: "DELETE" });
    await refresh();
  }

  async function updateParticipant(id: string, patch: { mode?: SessionMode | null; durationMinutes?: number | null }) {
    try {
      await json(await fetch(`/api/participants/${id}`, { method: "PATCH", body: JSON.stringify(patch) }));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update the participant");
    }
    await refresh();
  }

  async function deleteParticipant(id: string) {
    await fetch(`/api/participants/${id}`, { method: "DELETE" });
    await refresh();
  }

  async function clearAllData() {
    if (!window.confirm("Clear all study details, files, transcripts, analysis, and chat history? This can't be undone.")) return;
    await fetch("/api/clear", { method: "POST" });
    window.location.reload();
  }

  return (
    <div className="mt-6 space-y-5">
      <section id="study" className={`${card} space-y-5`}>
        <StudySetupForm onSaved={() => refresh().catch(() => {})} />
        <HypothesisUpload />
      </section>

      <section id="files" className={card}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-navy-950">Research files</h2>
          {files.length > 0 && (
            <button type="button" onClick={clearAllData} className="text-xs font-medium text-orange hover:underline">
              Clear all
            </button>
          )}
        </div>
        <label
          htmlFor="file-input"
          className="mt-3 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-navy-950/15 px-6 py-8 text-center hover:border-blue"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            addFiles(Array.from(e.dataTransfer.files));
          }}
        >
          <span className="text-sm font-medium text-navy-950">Drop files here or click to select</span>
          <span className="mt-1 text-xs text-navy-600">
            Audio (.mp3, .wav, .m4a) · transcripts and notes (.txt, .md, .docx) · PDF · CSV or Excel · up to 500 MB each
          </span>
          <input
            id="file-input"
            type="file"
            multiple
            accept={ACCEPTED_EXTENSIONS.join(",")}
            className="hidden"
            onChange={(e) => {
              addFiles(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </label>
        <div className="mt-3 flex justify-center gap-4">
          <button type="button" onClick={() => loadSamples(SAMPLE_TEXT)} className="text-xs font-medium text-blue hover:underline">
            Use sample research files
          </button>
          <button type="button" onClick={() => loadSamples(SAMPLE_AUDIO)} className="text-xs font-medium text-blue hover:underline">
            Use sample audio
          </button>
        </div>
        {message && <p className="mt-3 text-sm text-orange">{message}</p>}
        <ul className="mt-4 space-y-2">
          {uploads.map((u) => (
            <li key={u.key} className="rounded-lg border border-navy-950/5 bg-white px-4 py-2 text-sm shadow-sm">
              <div className="flex items-center justify-between">
                <span className="truncate text-navy-950">{u.file.name}</span>
                {u.error ? (
                  <span className="flex gap-3 text-xs">
                    <span className="text-red-600">Upload failed: {u.error}</span>
                    <button type="button" className="font-medium text-blue hover:underline"
                      onClick={() => { setUploads((prev) => prev.filter((x) => x.key !== u.key)); uploadOne(u.file); }}>
                      Retry
                    </button>
                    <button type="button" className="text-navy-300 hover:text-orange"
                      onClick={() => setUploads((prev) => prev.filter((x) => x.key !== u.key))}>
                      Remove
                    </button>
                  </span>
                ) : (
                  <span className="text-xs text-navy-600">Uploading {u.progress.toFixed(0)}%</span>
                )}
              </div>
              {!u.error && (
                <div className="mt-1.5 h-1 rounded bg-navy-950/5">
                  <div className="h-1 rounded bg-blue" style={{ width: `${u.progress}%` }} />
                </div>
              )}
            </li>
          ))}
          {files.map((f) => (
            <FileRow key={f.id} file={f} participants={participants} onAssign={assign} onRetry={retry} onRemove={remove} />
          ))}
        </ul>
      </section>

      <section id="participants" className={card}>
        <h2 className="mb-3 text-sm font-bold text-navy-950">Participants</h2>
        <ParticipantsTable participants={participants} files={files} onUpdate={updateParticipant} onDelete={deleteParticipant} />
      </section>

      <section className={card}>
        <ReadinessChecklist blockers={blockers} />
      </section>
    </div>
  );
}
```

Replace `app/upload/page.tsx`:

```tsx
import { UploadWorkspace } from "@/components/UploadWorkspace";

export default function UploadPage() {
  return (
    <main className="mx-auto max-w-4xl px-8 py-10">
      <h1 className="text-2xl font-semibold text-navy-950">Upload Research</h1>
      <p className="mt-1 text-sm text-navy-600">
        Set up the study, add each participant&apos;s files, and review transcripts before analysis.
      </p>
      <UploadWorkspace />
    </main>
  );
}
```

Delete the replaced components:

```bash
git rm components/UploadForm.tsx components/StudyDetailsForm.tsx
```

- [ ] **Step 7: Type check, lint, tests, and a local run**

Run: `npx tsc --noEmit -p . && npx eslint app lib components && npm test`
Expected: remaining tsc errors only in `components/AnalysisRunner.tsx`, `app/insights/page.tsx`, `app/page.tsx`, `lib/deck.ts`, `app/api/ask/route.ts` (fixed in Task 10). No errors in the files from this task.

Then `npm run dev` (port 3000 may be taken by the user's own server — use `npx next dev -p 3124`) and check in a browser at `/upload`: fill study setup (shows Saved and ✓); click *Use sample research files* → four rows appear, reach Ready, P1–P3 created, survey shows Study-wide; the checklist lists missing modes/durations; set them; checklist empties and *Continue to analysis* enables. Select an unsupported file (e.g. a `.zip`) → it is listed under "Not uploaded" and nothing is sent. Select a sample file a second time → "(already uploaded)".

- [ ] **Step 8: Commit**

```bash
git add app/upload/page.tsx components lib/format.ts lib/format.test.ts
git commit -m "feat: upload page with study setup, per-file uploads, participants, and readiness checklist

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Transcript review page

**Files:**
- Create: `app/upload/review/[fileId]/page.tsx`, `components/TranscriptReview.tsx`

**Interfaces:**
- Consumes: `GET/PATCH /api/files/:id`, `GET /api/files/:id/audio` (Task 7); `formatPosition` (Task 4); `ResearchFile`, `SpeakerRole` (Task 2).

- [ ] **Step 1: Page wrapper**

`app/upload/review/[fileId]/page.tsx`:

```tsx
import { TranscriptReview } from "@/components/TranscriptReview";

export default async function ReviewPage({ params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  return (
    <main className="mx-auto max-w-4xl px-8 py-10">
      <TranscriptReview fileId={fileId} />
    </main>
  );
}
```

- [ ] **Step 2: Review component**

`components/TranscriptReview.tsx`:

```tsx
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatPosition } from "@/lib/analysisDocuments";
import type { ResearchFile, Segment, SpeakerRole } from "@/lib/types";

const ROLE_STYLES: Record<SpeakerRole | "unset", string> = {
  participant: "bg-blue-soft text-blue",
  moderator: "bg-navy-950/5 text-navy-600",
  other: "bg-orange-soft text-orange",
  unset: "bg-white text-navy-600 ring-1 ring-navy-950/15",
};

export function TranscriptReview({ fileId }: { fileId: string }) {
  const router = useRouter();
  const [file, setFile] = useState<ResearchFile | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    fetch(`/api/files/${fileId}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "Could not load this file");
        setFile(body.file);
      })
      .catch((e: Error) => setError(e.message));
  }, [fileId]);

  async function patch(update: object) {
    setError(null);
    const res = await fetch(`/api/files/${fileId}`, { method: "PATCH", body: JSON.stringify(update) });
    const body = await res.json();
    if (!res.ok) {
      setError(body.error ?? "Could not save");
      return null;
    }
    setFile(body.file);
    return body.file as ResearchFile;
  }

  if (error && !file) return <p className="text-sm text-orange">{error}</p>;
  if (!file) return <p className="text-sm text-navy-600">Loading transcript…</p>;

  const speakers = [...new Set(file.segments.map((s) => s.speaker))];
  const hasParticipant = Object.values(file.speakerRoles).includes("participant");

  function seek(segment: Segment) {
    if (segment.startSec === undefined || !audio.current) return;
    audio.current.currentTime = segment.startSec;
    audio.current.play().catch(() => {});
  }

  return (
    <div>
      <Link href="/upload#files" className="text-xs font-medium text-blue hover:underline">&larr; Back to upload</Link>
      <h1 className="mt-2 text-2xl font-semibold text-navy-950">Review transcript</h1>
      <p className="mt-1 text-sm text-navy-600">
        {file.filename} · mark who is the participant, and correct any mis-heard words.
      </p>

      {file.kind === "audio" && (
        <audio ref={audio} controls preload="metadata" src={`/api/files/${fileId}/audio`} className="mt-4 w-full" />
      )}

      <section className="mt-5 rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
        <h2 className="text-sm font-bold text-navy-950">Speakers</h2>
        <ul className="mt-3 space-y-2">
          {speakers.map((speaker) => {
            const first = file.segments.find((s) => s.speaker === speaker);
            return (
              <li key={speaker} className="flex items-center gap-3 text-sm">
                <span className="w-32 shrink-0 font-semibold text-navy-950">{speaker}</span>
                <select
                  aria-label={`Role for ${speaker}`}
                  value={file.speakerRoles[speaker] ?? ""}
                  onChange={(e) =>
                    patch({ speakerRoles: { ...file.speakerRoles, [speaker]: e.target.value || undefined } })
                  }
                  className="rounded-md border border-navy-950/10 px-2 py-1 text-xs"
                >
                  <option value="">Choose role…</option>
                  <option value="participant">Participant</option>
                  <option value="moderator">Moderator</option>
                  <option value="other">Other</option>
                </select>
                <span className="truncate text-xs text-navy-600">&ldquo;{first?.text}&rdquo;</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="mt-5 rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
        <h2 className="text-sm font-bold text-navy-950">Transcript</h2>
        <ol className="mt-3 space-y-2">
          {file.segments.map((segment) => {
            const role = file.speakerRoles[segment.speaker] ?? "unset";
            return (
              <li key={segment.id} className="flex gap-3 text-sm">
                <button
                  type="button"
                  onClick={() => seek(segment)}
                  disabled={segment.startSec === undefined}
                  className="w-20 shrink-0 text-left font-mono text-xs text-blue disabled:text-navy-300"
                >
                  {formatPosition(segment).replace(/[[\]]/g, "")}
                </button>
                <span className={`h-fit shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${ROLE_STYLES[role]}`}>
                  {segment.speaker}
                </span>
                <div className="min-w-0 flex-1">
                  {editing === segment.id ? (
                    <textarea
                      autoFocus
                      defaultValue={segment.text}
                      onBlur={async (e) => {
                        if (e.target.value.trim() !== segment.text) await patch({ segmentId: segment.id, text: e.target.value });
                        setEditing(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setEditing(null);
                        if (e.key === "Enter" && !e.shiftKey) (e.target as HTMLTextAreaElement).blur();
                      }}
                      className="w-full rounded-md border border-blue px-2 py-1 text-sm"
                    />
                  ) : (
                    <button type="button" onClick={() => setEditing(segment.id)} className="text-left text-navy-950 hover:bg-navy-950/5">
                      {segment.text}
                    </button>
                  )}
                  {segment.originalText !== undefined && (
                    <p className="mt-0.5 text-[11px] text-navy-600">
                      <span className="rounded bg-orange-soft px-1 text-orange">edited</span> was &ldquo;{segment.originalText}&rdquo; ·{" "}
                      <button type="button" className="text-blue hover:underline" onClick={() => patch({ segmentId: segment.id, revert: true })}>
                        Revert
                      </button>
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {error && <p className="mt-4 text-sm text-orange">{error}</p>}
      <button
        type="button"
        disabled={!hasParticipant}
        onClick={async () => {
          if (await patch({ reviewed: true })) router.push("/upload#files");
        }}
        className="mt-5 inline-flex items-center justify-center rounded-lg bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark disabled:cursor-not-allowed disabled:bg-navy-300"
      >
        {file.reviewed ? "Reviewed — back to upload" : "Mark as reviewed"}
      </button>
      {!hasParticipant && <p className="mt-2 text-xs text-navy-600">Choose which speaker is the participant first.</p>}
    </div>
  );
}
```

`speakerRoles` sent with `undefined` values is dropped by `JSON.stringify`, which clears that role — `applyFileUpdate` keeps only known speakers with valid roles.

- [ ] **Step 3: Type check, lint, and a local check**

Run: `npx tsc --noEmit -p . && npx eslint app components`
Expected: no errors in the two new files. In the browser: open *Review transcript* on a sample text file — roles are pre-filled; edit a line (shows "edited" and the original), Revert restores it; on a sample audio file, clicking a timestamp plays the recording from there; *Mark as reviewed* stays disabled until a speaker is Participant.

- [ ] **Step 4: Commit**

```bash
git add app/upload/review components/TranscriptReview.tsx
git commit -m "feat: transcript review page with speaker roles, edits, and audio seeking

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Wire analysis, Insights header, Dashboard, deck, and Ask the Agent to the new data

**Files:**
- Create: `components/StudyHeader.tsx`, `lib/studyHeader.ts`, `lib/studyHeader.test.ts`
- Modify: `lib/analysis.ts`, `app/api/analyze/route.ts`, `components/AnalysisRunner.tsx`, `lib/deck.ts`, `app/api/ask/route.ts`, `app/insights/page.tsx`, `app/page.tsx`, `lib/store.ts`, `lib/types.ts`

**Interfaces:**
- Consumes: `toAnalysisDocuments` (Task 4), `getBlockers` (Task 4), `methodologyLabel` (Task 4), `durationFlags` (Task 3), store (Task 5), `/api/readiness` (Task 7).
- Produces (`lib/analysis.ts`): `loadAnalysisDocuments(): Promise<Document[]>`.
- Produces (`lib/studyHeader.ts`): `formatResearchPeriod(start: string | null, end: string | null): string | null`, `sessionSummary(participants: Participant[]): string`, `averageDuration(participants: Participant[]): number | null`.

- [ ] **Step 1: Write the failing test**

`lib/studyHeader.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { averageDuration, formatResearchPeriod, sessionSummary } from "./studyHeader";
import type { Participant } from "./types";

const p = (mode: Participant["mode"], durationMinutes: number | null): Participant => ({
  id: crypto.randomUUID(), label: "P", mode, durationMinutes, durationSource: "manual",
});

afterEach(() => vi.unstubAllEnvs());

describe("formatResearchPeriod", () => {
  it("formats in UTC so dates never shift a day in western time zones", () => {
    vi.stubEnv("TZ", "America/Los_Angeles");
    expect(formatResearchPeriod("2026-10-01", "2026-10-10")).toBe("1 Oct 2026 – 10 Oct 2026");
    expect(formatResearchPeriod("2026-10-01", null)).toBe("From 1 Oct 2026");
    expect(formatResearchPeriod(null, null)).toBeNull();
  });
});

describe("sessionSummary and averageDuration", () => {
  it("counts sessions by mode and averages known durations", () => {
    const people = [p("online", 40), p("online", 50), p("in-person", null), p(null, 30)];
    expect(sessionSummary(people)).toBe("4 sessions · 2 online, 1 in person");
    expect(sessionSummary([p("online", 40)])).toBe("1 session · 1 online");
    expect(averageDuration(people)).toBe(40);
    expect(averageDuration([p("online", null)])).toBeNull();
  });
});
```

Run: `npm test` → FAIL (module missing).

- [ ] **Step 2: Implement `lib/studyHeader.ts`**

```ts
import type { Participant } from "./types";

// Dates are stored as "YYYY-MM-DD" (UTC midnight when parsed), so they are
// formatted in UTC; local formatting shows the previous day west of UTC.
function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}

export function formatResearchPeriod(start: string | null, end: string | null): string | null {
  if (start && end) return `${formatDate(start)} – ${formatDate(end)}`;
  if (start) return `From ${formatDate(start)}`;
  if (end) return `Until ${formatDate(end)}`;
  return null;
}

export function sessionSummary(participants: Participant[]): string {
  const online = participants.filter((p) => p.mode === "online").length;
  const inPerson = participants.filter((p) => p.mode === "in-person").length;
  const modes = [online && `${online} online`, inPerson && `${inPerson} in person`].filter(Boolean).join(", ");
  const count = `${participants.length} session${participants.length === 1 ? "" : "s"}`;
  return modes ? `${count} · ${modes}` : count;
}

export function averageDuration(participants: Participant[]): number | null {
  const known = participants.map((p) => p.durationMinutes).filter((d): d is number => d !== null);
  return known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : null;
}
```

Run: `npm test` → PASS.

- [ ] **Step 3: Analysis gate and adapter**

In `lib/analysis.ts`, add:

```ts
import { toAnalysisDocuments } from "./analysisDocuments";
import { getParticipants, listFiles } from "./store";

export async function loadAnalysisDocuments(): Promise<Document[]> {
  const [participants, files] = await Promise.all([getParticipants(), listFiles()]);
  return toAnalysisDocuments(participants, files);
}
```

(merge `getParticipants, listFiles` into the existing `./store` import.)

Replace `app/api/analyze/route.ts`:

```ts
import { NextResponse } from "next/server";
import { runAnalysis } from "@/lib/analysis";
import { toAnalysisDocuments } from "@/lib/analysisDocuments";
import { getBlockers } from "@/lib/readiness";
import { getParticipants, getStudySetup, listFiles } from "@/lib/store";

export const runtime = "nodejs";

export async function POST() {
  const [study, participants, files] = await Promise.all([getStudySetup(), getParticipants(), listFiles()]);
  const blockers = getBlockers(study, participants, files);
  if (blockers.length > 0) {
    return NextResponse.json({ error: "This study isn't ready for analysis yet", blockers }, { status: 400 });
  }
  try {
    const result = await runAnalysis(toAnalysisDocuments(participants, files));
    return NextResponse.json({ analysis: result });
  } catch (error) {
    console.error("Analysis failed", error);
    return NextResponse.json({ error: "Analysis failed. Please try again." }, { status: 502 });
  }
}
```

In `lib/deck.ts`: replace `getDocuments` in the `./store` import with nothing (keep `getAnalysis`), add `import { loadAnalysisDocuments, runAnalysis } from "./analysis";` (merge with the existing `runAnalysis` import), and replace `const documents = await getDocuments();` with `const documents = await loadAnalysisDocuments();`.

In `app/api/ask/route.ts`: replace `getDocuments` in the store import (keep `getAnalysis, addChatMessage`), add `import { loadAnalysisDocuments } from "@/lib/analysis";`, replace `const documents = await getDocuments();` with `const documents = await loadAnalysisDocuments();`, and change the empty error to `"No reviewed research yet — finish the Upload checklist first"`.

- [ ] **Step 4: Analysis page shows blockers**

In `components/AnalysisRunner.tsx`:
- Replace the `Document` type import with `import type { Blocker } from "@/lib/readiness";` and keep `AnalysisResult`.
- Replace `const [documents, setDocuments] = useState<Document[]>([]);` with:

```tsx
  const [participantCount, setParticipantCount] = useState(0);
  const [blockers, setBlockers] = useState<Blocker[]>([]);
```

- Replace the first lines of `run()` (the `/api/documents` fetch through the `no-documents` return) with:

```tsx
      const readiness = (await (await fetch("/api/readiness")).json()) as {
        blockers: Blocker[];
        participantCount: number;
      };
      setParticipantCount(readiness.participantCount);
      if (readiness.blockers.length > 0) {
        setBlockers(readiness.blockers);
        return;
      }
```

- Replace the `if (error === "no-documents") { ... }` block with:

```tsx
  if (blockers.length > 0) {
    return (
      <div className="mt-6 rounded-xl border border-navy-950/5 bg-white p-6 text-sm shadow-sm">
        <p className="font-medium text-navy-950">This study isn&apos;t ready for analysis yet:</p>
        <ul className="mt-2 space-y-1">
          {blockers.map((b) => (
            <li key={`${b.href}-${b.message}`}>
              <a href={b.href} className="text-blue hover:underline">{b.message}</a>
            </li>
          ))}
        </ul>
      </div>
    );
  }
```

- Replace `const interviewCount = documents.filter((d) => d.type === "interview").length;` with `const interviewCount = participantCount;`.

- [ ] **Step 5: Insights header and Dashboard**

`components/StudyHeader.tsx`:

```tsx
import Link from "next/link";
import { durationFlags } from "@/lib/durations";
import { methodologyLabel } from "@/lib/study";
import { averageDuration, formatResearchPeriod, sessionSummary } from "@/lib/studyHeader";
import type { HypothesisTask, Participant, StudySetup } from "@/lib/types";

interface StudyHeaderProps {
  study: StudySetup | null;
  participants: Participant[];
  hypothesisTasks: HypothesisTask[];
}

export function StudyHeader({ study, participants, hypothesisTasks }: StudyHeaderProps) {
  const period = study ? formatResearchPeriod(study.startDate, study.endDate) : null;
  const methodology = study ? methodologyLabel(study) : null;
  if (!period && !methodology) {
    return (
      <p className="mt-4 text-sm text-navy-600">
        No study details yet.{" "}
        <Link href="/upload#study" className="font-medium text-blue hover:underline">Add study details</Link>.
      </p>
    );
  }
  const avg = averageDuration(participants);
  const flags = durationFlags(participants);
  const items = [
    ["Research period", period ?? "—"],
    ["Methodology", methodology ?? "—"],
    ["Sessions", sessionSummary(participants)],
    ["Average session", avg !== null ? `${avg} min` : "—"],
  ];
  return (
    <>
      <div className="mt-4 grid grid-cols-4 gap-4 text-sm">
        {items.map(([label, value]) => (
          <div key={label}>
            <p className="text-navy-600">{label}</p>
            <p className="mt-1 font-medium text-navy-950">{value}</p>
          </div>
        ))}
      </div>
      {flags.size > 0 && (
        <ul className="mt-3 space-y-0.5 text-xs text-orange">
          {participants.filter((p) => flags.has(p.id)).map((p) => (
            <li key={p.id}>⚠ {p.label}: {p.durationMinutes} min — {flags.get(p.id)?.toLowerCase()}</li>
          ))}
        </ul>
      )}
      {hypothesisTasks.length > 0 && (
        <p className="mt-4 text-sm text-navy-600">
          Tested: {[...hypothesisTasks].sort((a, b) => a.order - b.order).map((t) => t.label).join(" → ")}
        </p>
      )}
    </>
  );
}
```

In `app/insights/page.tsx`:
- Store imports: replace `getStudyMetadata` and `getDocuments` with `getStudySetup, getParticipants, listFiles`.
- Replace the `Promise.all` destructuring with:

```tsx
  const [realAnalysis, study, hypothesisTasks, scores, participants, files] = await Promise.all([
    getAnalysis(),
    getStudySetup(),
    getHypothesisTasks(),
    getScores(),
    getParticipants(),
    listFiles(),
  ]);
```

- Replace `const interviewCount = documents.filter(...)` with:

```tsx
  const interviewCount = participants.filter((p) =>
    files.some((f) => f.participantId === p.id && f.status === "ready"),
  ).length;
```

- Replace the whole body of the Overview `<section>` after its `<h2>` (the `{studyMetadata ? (...) : (...)}` expression) with `<StudyHeader study={study} participants={participants} hypothesisTasks={hypothesisTasks} />`, and add `import { StudyHeader } from "@/components/StudyHeader";`.

In `app/page.tsx` (Dashboard):

```tsx
import { getParticipants, listFiles } from "@/lib/store";
```

and replace the three `documents`-based lines and `stats` with:

```tsx
  const [participants, files] = await Promise.all([getParticipants(), listFiles()]);
  const transcripts = files.filter((f) => f.kind !== "table").length;
  const tables = files.filter((f) => f.kind === "table").length;

  const stats = [
    { label: "Participants", value: participants.length, icon: PeopleIcon },
    { label: "Recordings & transcripts", value: transcripts, icon: MicIcon },
    { label: "Surveys & spreadsheets", value: tables, icon: ClipboardIcon },
  ];
```

- [ ] **Step 6: Remove dead code**

In `lib/store.ts`: delete `addDocuments`, `setStudyMetadata`, `getStudyMetadata`, the `studyMetadata` field of `Store`/`memoryStore`; make `getDocuments` non-exported (rename to `getLegacyDocuments`, used only by `migrateLegacyDocuments`); keep `deleteValue(STUDY_METADATA_KEY)` in `clearAll` so old data is cleaned up. In `lib/types.ts`: delete `StudyMetadata`. In `lib/store.test.ts`, replace the `addDocuments` call in the migration test with a direct seed:

```ts
// Seed the legacy key the way old versions stored documents.
(globalThis as unknown as { __researchStore: { documents: unknown[] } }).__researchStore.documents.push(
  { id: "d1", filename: "interview-1.txt", type: "interview", content: "P1: hi", uploadedAt: "2026-09-01T00:00:00.000Z" },
);
```

and remove `addDocuments` from its import.

- [ ] **Step 7: Full check**

Run: `npx tsc --noEmit -p . && npx eslint app lib components && npm test && npm run build`
Expected: all pass; `next build` completes. (`npm run build` needs `OPENAI_API_KEY` in the environment — it is in `.env.local`.)

- [ ] **Step 8: Commit**

```bash
git add -A app components lib
git commit -m "feat: gate analysis on readiness and feed it from reviewed files; study header on Insights

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Remove the spike, deploy a preview, and verify end to end

**Files:**
- Delete: `app/spike/`, `app/api/spike/`, `scripts/make-long-sample.mjs`
- Modify: `next.config.ts` (drop the spike route from `outputFileTracingIncludes`)

- [ ] **Step 1: Remove spike code**

```bash
git rm -r app/spike app/api/spike scripts/make-long-sample.mjs
```
In `next.config.ts`, delete the `"/api/spike/transcribe": [...]` line.

Run: `npx tsc --noEmit -p . && npm test && npm run build` → all pass.

- [ ] **Step 2: Commit and deploy a preview**

```bash
git add -A next.config.ts
git commit -m "chore: remove upload and transcription spike

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
npx vercel deploy --yes
```
Expected: `readyState: READY`.

- [ ] **Step 3: End-to-end run on the preview (signed in to Vercel)**

Check each, and record pass/fail:
1. `/upload`: set start/end date and *Usability test* → "Saved", ✓.
2. *Use sample research files* → 4 rows reach Ready; P1–P3 created; survey is Study-wide.
3. Upload the ~33-minute test recording (rebuild with the spike script from git history if deleted: `git show HEAD~1:scripts/make-long-sample.mjs > /tmp/m.mjs`) → progress bar, Processing, then Ready within 5 minutes; assign to a new participant → duration fills with "from audio".
4. Review that recording: speakers listed; set roles; click a timestamp → audio plays from there; edit a line → "edited"; Mark as reviewed.
5. Upload a `.pdf` with speaker lines → Ready; review shows `p.1` positions.
6. Leave one participant's mode empty → checklist shows it; *Continue to analysis* disabled; `/analysis` shows the same blockers.
7. Fix everything → Analyze runs → Insights header shows the period, methodology, "N sessions · …", average duration, and the score table shows P-labels.
8. Dashboard counts match.
9. Clear all → files, participants, study cleared; `npx vercel blob list` shows no leftover blobs from this run.

- [ ] **Step 4: Report**

Tell the user what passed, anything that failed with the error, the preview URL, and that production is unchanged until they ask to deploy it.
