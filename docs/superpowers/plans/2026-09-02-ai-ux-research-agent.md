# AI UX Research Agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a working Next.js prototype with 5 screens (Dashboard, Upload, AI Analysis, Insights, Ask the Agent) backed by real Claude API calls, where the "AI working" screens show a believable step-by-step activity sequence rather than a bare final answer.

**Architecture:** Next.js 16 App Router + TypeScript + Tailwind CSS v4. A module-level in-memory store (`lib/store.ts`) holds uploaded documents, the analysis result, and chat history for the life of the server process. Three Route Handlers (`/api/upload`, `/api/analyze`, `/api/ask`) call a thin Claude wrapper (`lib/claude.ts`, `@anthropic-ai/sdk`, model `claude-opus-5`). Screens that show "the agent working" (`/analysis`, `/ask`) are client components that fire the real API call and a fixed-cadence step-reveal timer in parallel, then reveal the real result once both finish.

**Tech Stack:** Next.js 16.3.4 (already scaffolded), React 19, TypeScript, Tailwind CSS v4, `@anthropic-ai/sdk`.

**Spec:** `docs/superpowers/specs/2026-09-02-ai-ux-research-agent-design.md`

## Global Constraints

- Model: `claude-opus-5` for every Claude API call (per spec — no other model unless told otherwise).
- Accept only `.txt` and `.csv` on upload; `.pdf` is shown in the UI as disabled/"coming soon", not wired up.
- No database, no auth, no persistence beyond the server process — a single shared in-memory store.
- Dashboard project card (name, participant/interview/survey counts) is hardcoded, not derived from uploads.
- API Route Handlers run on the Node.js runtime (`export const runtime = "nodejs"`) so the in-memory store is available (Anthropic SDK also requires Node APIs).
- Route Handlers and Server Components in Next 16 can be prerendered/cached under Cache Components even for `GET` — anything reading the in-memory store must opt out with `export const dynamic = "force-dynamic"`.
- **No automated test suite for this prototype** (explicit spec decision). Every task's verification step is a manual check (`npm run dev` + browser, or `curl`) instead of an automated test — this replaces the usual "write failing test" step pattern throughout this plan.
- Claude API key: read from the environment the standard SDK way (`new Anthropic()` with no args resolves `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` / an `ant auth login` profile). The user will supply their own key in `.env.local` (not committed).

---

### Task 1: Shared types & in-memory store

**Files:**
- Create: `lib/types.ts`
- Create: `lib/store.ts`

**Interfaces:**
- Produces: `Document { id, filename, type: "interview"|"survey", content, uploadedAt }`, `Theme { label, percentage }`, `AnalysisResult { themes: Theme[], painPoints: string[], generatedAt }`, `ChatMessage { role: "user"|"agent", content, timestamp }` (all from `lib/types.ts`)
- Produces: `addDocuments(docs: Document[]): void`, `getDocuments(): Document[]`, `setAnalysis(result: AnalysisResult): void`, `getAnalysis(): AnalysisResult | null`, `addChatMessage(msg: ChatMessage): void`, `getChatHistory(): ChatMessage[]` (all from `lib/store.ts`)

- [ ] **Step 1: Write `lib/types.ts`**

```typescript
export interface Document {
  id: string;
  filename: string;
  type: "interview" | "survey";
  content: string;
  uploadedAt: string;
}

export interface Theme {
  label: string;
  percentage: number;
}

export interface AnalysisResult {
  themes: Theme[];
  painPoints: string[];
  generatedAt: string;
}

export interface ChatMessage {
  role: "user" | "agent";
  content: string;
  timestamp: string;
}
```

- [ ] **Step 2: Write `lib/store.ts`**

Use `globalThis` to survive Next.js dev-server module re-evaluation (hot reload would otherwise reset the store on every edit):

```typescript
import type { Document, AnalysisResult, ChatMessage } from "./types";

interface Store {
  documents: Document[];
  analysis: AnalysisResult | null;
  chatHistory: ChatMessage[];
}

const globalForStore = globalThis as unknown as { __researchStore?: Store };

const store: Store =
  globalForStore.__researchStore ??
  (globalForStore.__researchStore = {
    documents: [],
    analysis: null,
    chatHistory: [],
  });

export function addDocuments(docs: Document[]): void {
  store.documents.push(...docs);
}

export function getDocuments(): Document[] {
  return store.documents;
}

export function setAnalysis(result: AnalysisResult): void {
  store.analysis = result;
}

export function getAnalysis(): AnalysisResult | null {
  return store.analysis;
}

export function addChatMessage(msg: ChatMessage): void {
  store.chatHistory.push(msg);
}

export function getChatHistory(): ChatMessage[] {
  return store.chatHistory;
}
```

- [ ] **Step 3: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: no errors referencing `lib/types.ts` or `lib/store.ts`.

- [ ] **Step 4: Commit**

```bash
git add lib/types.ts lib/store.ts
git commit -m "feat: add shared types and in-memory research store

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 2: Claude client wrapper

**Files:**
- Create: `lib/claude.ts`
- Modify: `package.json` (add `@anthropic-ai/sdk`)
- Create: `.env.local` (gitignored — placeholder for the user's key)
- Modify: `.env.local` is already covered by the scaffolded `.gitignore`'s `.env*` pattern — verify, don't assume

**Interfaces:**
- Consumes: `Document`, `AnalysisResult` from `lib/types.ts` (Task 1)
- Produces: `analyzeDocuments(docs: Document[]): Promise<AnalysisResult>`, `askAgent(question: string, docs: Document[], analysis: AnalysisResult | null): Promise<string>` (both from `lib/claude.ts`)

- [ ] **Step 1: Install the Anthropic SDK**

Run: `npm install @anthropic-ai/sdk`

- [ ] **Step 2: Confirm `.env.local` is gitignored**

Run: `grep -n "env" .gitignore`
Expected: a line matching `.env*` or `.env.local` — the scaffolded Next.js `.gitignore` already includes this. If it's missing, add `.env*.local` to `.gitignore` before continuing.

- [ ] **Step 3: Create `.env.local` with a placeholder**

```
ANTHROPIC_API_KEY=your-key-here
```

Tell the user to replace `your-key-here` with their real Anthropic API key before running the app.

- [ ] **Step 4: Write `lib/claude.ts`**

```typescript
import Anthropic from "@anthropic-ai/sdk";
import type { Document, AnalysisResult } from "./types";

const client = new Anthropic();

function formatDocuments(docs: Document[]): string {
  return docs
    .map(
      (d, i) =>
        `--- Document ${i + 1} (${d.type}: ${d.filename}) ---\n${d.content}`,
    )
    .join("\n\n");
}

function extractText(content: Anthropic.ContentBlock[]): string {
  return content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}

function extractJson<T>(text: string): T {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) {
    throw new Error("No JSON object found in Claude response");
  }
  return JSON.parse(match[0]) as T;
}

export async function analyzeDocuments(
  docs: Document[],
): Promise<AnalysisResult> {
  const response = await client.messages.create({
    model: "claude-opus-5",
    max_tokens: 4096,
    system:
      "You are a UX research analyst. You read raw interview transcripts and survey responses and synthesize them into structured findings. Respond with ONLY a single JSON object, no prose, no markdown code fences, matching this exact shape: " +
      '{"themes": [{"label": string, "percentage": number}], "painPoints": [string, string]}. ' +
      "Include 3-5 themes ordered by percentage descending (percentage = share of participants whose feedback touches that theme, an integer 1-100). Include 3-6 concise pain point statements written from the user's perspective, one to two sentences each.",
    messages: [
      {
        role: "user",
        content: `Analyze the following UX research documents and identify recurring themes and pain points:\n\n${formatDocuments(docs)}`,
      },
    ],
  });

  const parsed = extractJson<{
    themes: { label: string; percentage: number }[];
    painPoints: string[];
  }>(extractText(response.content));

  return {
    themes: parsed.themes,
    painPoints: parsed.painPoints,
    generatedAt: new Date().toISOString(),
  };
}

export async function askAgent(
  question: string,
  docs: Document[],
  analysis: AnalysisResult | null,
): Promise<string> {
  const analysisContext = analysis
    ? `\n\nPreviously identified themes: ${analysis.themes
        .map((t) => `${t.label} (${t.percentage}%)`)
        .join(", ")}.\nPreviously identified pain points:\n${analysis.painPoints
        .map((p) => `- ${p}`)
        .join("\n")}`
    : "";

  const response = await client.messages.create({
    model: "claude-opus-5",
    max_tokens: 2048,
    system:
      "You are a UX research agent. Answer the researcher's question using only evidence from the provided research documents and prior analysis. Be specific, cite concrete patterns from the data, and where relevant suggest UX opportunities. Keep the answer focused and well-organized with short paragraphs or bullet points. Do not use markdown headers.",
    messages: [
      {
        role: "user",
        content: `Research documents:\n\n${formatDocuments(docs)}${analysisContext}\n\nQuestion: ${question}`,
      },
    ],
  });

  return extractText(response.content);
}
```

- [ ] **Step 5: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: no errors referencing `lib/claude.ts`.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json lib/claude.ts .gitignore
git commit -m "feat: add Claude API wrapper for analysis and Q&A

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

Do not commit `.env.local` — confirm `git status` shows it as ignored, not staged.

---

### Task 3: Upload API route + documents endpoint

**Files:**
- Create: `app/api/upload/route.ts`
- Create: `app/api/documents/route.ts`

**Interfaces:**
- Consumes: `Document` from `lib/types.ts`, `addDocuments`/`getDocuments` from `lib/store.ts` (Task 1)
- Produces: `POST /api/upload` (multipart `FormData` with repeated `files` and `types` fields) → `{ documents: Document[] }` or `{ error: string }` (400); `GET /api/documents` → `{ documents: Document[] }`

- [ ] **Step 1: Write `app/api/upload/route.ts`**

```typescript
import { NextResponse } from "next/server";
import { addDocuments, getDocuments } from "@/lib/store";
import type { Document } from "@/lib/types";

export const runtime = "nodejs";

function parseCsvToText(raw: string): string {
  const rows = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return rows.map((row) => row.split(",").join(" | ")).join("\n");
}

export async function POST(request: Request) {
  const formData = await request.formData();
  const files = formData.getAll("files") as File[];
  const types = formData.getAll("types") as string[];

  if (files.length === 0) {
    return NextResponse.json({ error: "No files provided" }, { status: 400 });
  }

  const documents: Document[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const type: Document["type"] = types[i] === "survey" ? "survey" : "interview";
    const raw = await file.text();
    const content = file.name.toLowerCase().endsWith(".csv")
      ? parseCsvToText(raw)
      : raw;

    documents.push({
      id: crypto.randomUUID(),
      filename: file.name,
      type,
      content,
      uploadedAt: new Date().toISOString(),
    });
  }

  addDocuments(documents);

  return NextResponse.json({ documents: getDocuments() });
}
```

- [ ] **Step 2: Write `app/api/documents/route.ts`**

```typescript
import { NextResponse } from "next/server";
import { getDocuments } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ documents: getDocuments() });
}
```

- [ ] **Step 3: Manually verify with the dev server**

Run: `npm run dev` (leave running), then in another terminal:

```bash
printf 'Q: What did you struggle with?\nA: I could not tell if my upload worked.\n' > /tmp/sample-interview.txt
curl -s -X POST http://localhost:3000/api/upload -F "files=@/tmp/sample-interview.txt" -F "types=interview"
curl -s http://localhost:3000/api/documents
```

Expected: both calls return JSON with a `documents` array containing one entry whose `type` is `"interview"` and `content` includes the sample text. Stop the dev server after checking.

- [ ] **Step 4: Commit**

```bash
git add app/api/upload/route.ts app/api/documents/route.ts
git commit -m "feat: add upload and documents API routes

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 4: Analyze API route

**Files:**
- Create: `app/api/analyze/route.ts`

**Interfaces:**
- Consumes: `getDocuments`/`setAnalysis` from `lib/store.ts` (Task 1), `analyzeDocuments` from `lib/claude.ts` (Task 2)
- Produces: `POST /api/analyze` → `{ analysis: AnalysisResult }` (200), `{ error: string }` (400 if no documents, 502 if the Claude call fails)

- [ ] **Step 1: Write `app/api/analyze/route.ts`**

```typescript
import { NextResponse } from "next/server";
import { getDocuments, setAnalysis } from "@/lib/store";
import { analyzeDocuments } from "@/lib/claude";

export const runtime = "nodejs";

export async function POST() {
  const documents = getDocuments();

  if (documents.length === 0) {
    return NextResponse.json(
      { error: "No documents uploaded yet" },
      { status: 400 },
    );
  }

  try {
    const result = await analyzeDocuments(documents);
    setAnalysis(result);
    return NextResponse.json({ analysis: result });
  } catch (error) {
    console.error("Analysis failed", error);
    return NextResponse.json(
      { error: "Analysis failed. Please try again." },
      { status: 502 },
    );
  }
}
```

- [ ] **Step 2: Manually verify with a real Claude call**

Ensure `.env.local` has a real `ANTHROPIC_API_KEY` (ask the user if it's still the placeholder). Run: `npm run dev`, then in another terminal repeat the upload from Task 3 Step 3 if the store was reset, and:

```bash
curl -s -X POST http://localhost:3000/api/analyze
```

Expected: JSON `{ "analysis": { "themes": [...], "painPoints": [...], "generatedAt": "..." } }` with 3-5 themes and 3-6 pain points. If it 502s, read the server log for the Claude error (bad key, rate limit, etc.) before proceeding.

- [ ] **Step 3: Commit**

```bash
git add app/api/analyze/route.ts
git commit -m "feat: add analyze API route

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 5: Ask API route

**Files:**
- Create: `app/api/ask/route.ts`

**Interfaces:**
- Consumes: `getDocuments`/`getAnalysis`/`addChatMessage` from `lib/store.ts` (Task 1), `askAgent` from `lib/claude.ts` (Task 2)
- Produces: `POST /api/ask` (JSON body `{ question: string }`) → `{ answer: string }` (200), `{ error: string }` (400 empty question or no documents, 502 if the Claude call fails)

- [ ] **Step 1: Write `app/api/ask/route.ts`**

```typescript
import { NextResponse } from "next/server";
import { getDocuments, getAnalysis, addChatMessage } from "@/lib/store";
import { askAgent } from "@/lib/claude";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json()) as { question?: string };
  const question = body.question?.trim();

  if (!question) {
    return NextResponse.json({ error: "Question is required" }, { status: 400 });
  }

  const documents = getDocuments();
  if (documents.length === 0) {
    return NextResponse.json(
      { error: "No documents uploaded yet" },
      { status: 400 },
    );
  }

  addChatMessage({
    role: "user",
    content: question,
    timestamp: new Date().toISOString(),
  });

  try {
    const answer = await askAgent(question, documents, getAnalysis());
    addChatMessage({
      role: "agent",
      content: answer,
      timestamp: new Date().toISOString(),
    });
    return NextResponse.json({ answer });
  } catch (error) {
    console.error("Ask agent failed", error);
    return NextResponse.json(
      { error: "The agent could not answer right now. Please try again." },
      { status: 502 },
    );
  }
}
```

- [ ] **Step 2: Manually verify with a real Claude call**

With the dev server running and documents already uploaded (Task 3):

```bash
curl -s -X POST http://localhost:3000/api/ask -H "Content-Type: application/json" -d "{\"question\":\"What are the biggest problems with the onboarding experience?\"}"
```

Expected: JSON `{ "answer": "..." }` with a substantive answer referencing the uploaded content.

- [ ] **Step 3: Commit**

```bash
git add app/api/ask/route.ts
git commit -m "feat: add ask API route

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 6: Global layout and navigation

**Files:**
- Modify: `app/layout.tsx`
- Create: `components/Nav.tsx`

**Interfaces:**
- Produces: `<Nav />` component rendered in the root layout, present on every screen

- [ ] **Step 1: Write `components/Nav.tsx`**

```tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const STEPS = [
  { href: "/", label: "Dashboard" },
  { href: "/upload", label: "Upload" },
  { href: "/analysis", label: "Analysis" },
  { href: "/insights", label: "Insights" },
  { href: "/ask", label: "Ask Agent" },
];

export function Nav() {
  const pathname = usePathname();

  return (
    <nav className="border-b border-neutral-200 bg-white">
      <div className="mx-auto flex max-w-3xl items-center gap-1 px-6 py-3">
        {STEPS.map((step) => {
          const active = pathname === step.href;
          return (
            <Link
              key={step.href}
              href={step.href}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                active
                  ? "bg-indigo-50 text-indigo-700"
                  : "text-neutral-500 hover:text-neutral-900"
              }`}
            >
              {step.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
```

- [ ] **Step 2: Modify `app/layout.tsx`**

Replace the file's contents with:

```tsx
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Nav } from "@/components/Nav";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "AI UX Research Agent",
  description: "AI-powered UX research analysis prototype",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-neutral-50">
        <Nav />
        {children}
      </body>
    </html>
  );
}
```

- [ ] **Step 3: Manually verify**

Run: `npm run dev`, open `http://localhost:3000` in a browser.
Expected: the default "Create Next App" homepage still renders (unchanged in this task), with a nav bar above it showing Dashboard / Upload / Analysis / Insights / Ask Agent, "Dashboard" highlighted.

- [ ] **Step 4: Commit**

```bash
git add app/layout.tsx components/Nav.tsx
git commit -m "feat: add root layout navigation

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 7: Dashboard screen

**Files:**
- Modify: `app/page.tsx`

**Interfaces:**
- Produces: `/` renders the hardcoded project card with an "Analyse Research" link to `/upload`

- [ ] **Step 1: Replace `app/page.tsx`**

```tsx
import Link from "next/link";

const project = {
  name: "Banking Onboarding Research",
  participants: 24,
  interviews: 18,
  surveys: 6,
};

export default function DashboardPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-semibold text-neutral-900">Research Dashboard</h1>
      <p className="mt-1 text-sm text-neutral-500">Projects</p>

      <div className="mt-6 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-medium text-neutral-900">{project.name}</h2>

        <dl className="mt-4 grid grid-cols-3 gap-4 text-sm">
          <div>
            <dt className="text-neutral-500">Participants</dt>
            <dd className="mt-1 text-xl font-semibold text-neutral-900">
              {project.participants}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500">Interviews</dt>
            <dd className="mt-1 text-xl font-semibold text-neutral-900">
              {project.interviews}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500">Surveys</dt>
            <dd className="mt-1 text-xl font-semibold text-neutral-900">
              {project.surveys}
            </dd>
          </div>
        </dl>

        <Link
          href="/upload"
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
        >
          Analyse Research
        </Link>
      </div>
    </main>
  );
}
```

- [ ] **Step 2: Manually verify**

Run: `npm run dev`, open `http://localhost:3000`.
Expected: "Research Dashboard" heading, "Banking Onboarding Research" card showing 24 / 18 / 6, and an "Analyse Research" button that navigates to `/upload` (will 404 until Task 8 — that's expected here).

- [ ] **Step 3: Commit**

```bash
git add app/page.tsx
git commit -m "feat: add research dashboard screen

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 8: Upload screen

**Files:**
- Create: `components/UploadForm.tsx`
- Create: `app/upload/page.tsx`

**Interfaces:**
- Consumes: `POST /api/upload` (Task 3)
- Produces: `/upload` screen; on successful upload, client-side navigation to `/analysis`

- [ ] **Step 1: Write `components/UploadForm.tsx`**

```tsx
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

interface StagedFile {
  file: File;
  type: "interview" | "survey";
}

const ACCEPTED_EXTENSIONS = [".txt", ".csv"];

export function UploadForm() {
  const router = useRouter();
  const [staged, setStaged] = useState<StagedFile[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFilesSelected(fileList: FileList | null) {
    if (!fileList) return;
    const accepted = Array.from(fileList).filter((file) =>
      ACCEPTED_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext)),
    );
    setStaged((prev) => [
      ...prev,
      ...accepted.map((file) => ({ file, type: "interview" as const })),
    ]);
  }

  function updateType(index: number, type: "interview" | "survey") {
    setStaged((prev) =>
      prev.map((item, i) => (i === index ? { ...item, type } : item)),
    );
  }

  function removeFile(index: number) {
    setStaged((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit() {
    if (staged.length === 0) return;
    setSubmitting(true);
    setError(null);

    const formData = new FormData();
    for (const { file, type } of staged) {
      formData.append("files", file);
      formData.append("types", type);
    }

    try {
      const response = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error ?? "Upload failed");
      }
      router.push("/analysis");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
      setSubmitting(false);
    }
  }

  return (
    <div className="mt-6">
      <label
        htmlFor="file-input"
        className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-neutral-300 bg-white px-6 py-10 text-center hover:border-indigo-400"
      >
        <span className="text-sm font-medium text-neutral-700">
          Click to select research files
        </span>
        <span className="mt-1 text-xs text-neutral-400">
          .txt and .csv supported &middot; .pdf coming soon
        </span>
        <input
          id="file-input"
          type="file"
          multiple
          accept=".txt,.csv"
          className="hidden"
          onChange={(e) => handleFilesSelected(e.target.files)}
        />
      </label>

      {staged.length > 0 && (
        <ul className="mt-4 space-y-2">
          {staged.map((item, index) => (
            <li
              key={`${item.file.name}-${index}`}
              className="flex items-center justify-between rounded-lg border border-neutral-200 bg-white px-4 py-2 text-sm"
            >
              <span className="truncate text-neutral-700">{item.file.name}</span>
              <div className="flex items-center gap-3">
                <select
                  value={item.type}
                  onChange={(e) =>
                    updateType(index, e.target.value as "interview" | "survey")
                  }
                  className="rounded-md border border-neutral-200 px-2 py-1 text-xs"
                >
                  <option value="interview">Interview</option>
                  <option value="survey">Survey</option>
                </select>
                <button
                  type="button"
                  onClick={() => removeFile(index)}
                  className="text-xs text-neutral-400 hover:text-red-500"
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <button
        type="button"
        disabled={submitting || staged.length === 0}
        onClick={handleSubmit}
        className="mt-6 inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-neutral-300"
      >
        {submitting ? "Uploading..." : "Upload & Continue"}
      </button>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </div>
  );
}
```

- [ ] **Step 2: Write `app/upload/page.tsx`**

```tsx
import { UploadForm } from "@/components/UploadForm";

export default function UploadPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-semibold text-neutral-900">Upload Research</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Add interview transcripts and survey exports for analysis.
      </p>
      <UploadForm />
    </main>
  );
}
```

- [ ] **Step 3: Manually verify in the browser**

Run: `npm run dev`, open `http://localhost:3000/upload`, select a `.txt` file, confirm it appears in the staged list with an Interview/Survey dropdown, click "Upload & Continue".
Expected: browser navigates to `/analysis` (will 404 until Task 9 — that's expected here). Confirm `curl -s http://localhost:3000/api/documents` shows the uploaded file.

- [ ] **Step 4: Commit**

```bash
git add components/UploadForm.tsx app/upload/page.tsx
git commit -m "feat: add upload research screen

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 9: AI Analysis screen

**Files:**
- Create: `components/AnalysisRunner.tsx`
- Create: `app/analysis/page.tsx`

**Interfaces:**
- Consumes: `GET /api/documents` (Task 3), `POST /api/analyze` (Task 4), `Document`/`AnalysisResult` from `lib/types.ts` (Task 1)
- Produces: `/analysis` screen; a "View Insights" button once analysis completes, navigating to `/insights`

- [ ] **Step 1: Write `components/AnalysisRunner.tsx`**

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AnalysisResult, Document } from "@/lib/types";

interface StepDefinition {
  key: string;
  label: (interviewCount: number) => string;
}

const STEPS: StepDefinition[] = [
  { key: "reading", label: (n) => `Reading ${n} interview${n === 1 ? "" : "s"}` },
  { key: "patterns", label: () => "Identifying recurring patterns" },
  { key: "grouping", label: () => "Grouping responses" },
  { key: "pain-points", label: () => "Detecting pain points" },
  { key: "insights", label: () => "Generating insights" },
];

const STEP_DELAY_MS = 900;

export function AnalysisRunner() {
  const router = useRouter();
  const [documents, setDocuments] = useState<Document[]>([]);
  const [visibleSteps, setVisibleSteps] = useState(0);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    async function run() {
      const docsResponse = await fetch("/api/documents");
      const docsBody = (await docsResponse.json()) as { documents: Document[] };
      setDocuments(docsBody.documents);

      if (docsBody.documents.length === 0) {
        setError("no-documents");
        return;
      }

      const timer = setInterval(() => {
        setVisibleSteps((prev) => Math.min(prev + 1, STEPS.length));
      }, STEP_DELAY_MS);

      try {
        const analyzePromise = fetch("/api/analyze", { method: "POST" }).then(
          async (res) => {
            const body = await res.json();
            if (!res.ok) throw new Error(body.error ?? "Analysis failed");
            return body.analysis as AnalysisResult;
          },
        );

        const minDisplay = new Promise((resolve) =>
          setTimeout(resolve, STEPS.length * STEP_DELAY_MS),
        );

        const [analysis] = await Promise.all([analyzePromise, minDisplay]);

        clearInterval(timer);
        setVisibleSteps(STEPS.length);
        setResult(analysis);
      } catch (err) {
        clearInterval(timer);
        setError(err instanceof Error ? err.message : "Analysis failed");
      }
    }

    run();
  }, []);

  if (error === "no-documents") {
    return (
      <div className="mt-6 rounded-xl border border-neutral-200 bg-white p-6 text-sm text-neutral-600">
        No research has been uploaded yet.{" "}
        <a href="/upload" className="font-medium text-indigo-600 hover:underline">
          Go upload some files
        </a>
        .
      </div>
    );
  }

  if (error) {
    return (
      <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error}
      </div>
    );
  }

  const interviewCount = documents.filter((d) => d.type === "interview").length;

  return (
    <div className="mt-6 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
        AI Research Agent
      </h2>

      <ul className="mt-4 space-y-3">
        {STEPS.map((step, index) => (
          <li
            key={step.key}
            className={`flex items-center gap-2 text-sm transition-opacity ${
              index < visibleSteps ? "opacity-100" : "opacity-0"
            }`}
          >
            <span className="text-green-600">✓</span>
            <span className="text-neutral-700">{step.label(interviewCount)}</span>
          </li>
        ))}
      </ul>

      {result ? (
        <div className="mt-6 border-t border-neutral-100 pt-4">
          <p className="text-sm font-medium text-green-700">Analysis complete</p>
          <button
            type="button"
            onClick={() => router.push("/insights")}
            className="mt-4 inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
          >
            View Insights
          </button>
        </div>
      ) : (
        <p className="mt-6 text-xs text-neutral-400">Working…</p>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Write `app/analysis/page.tsx`**

```tsx
import { AnalysisRunner } from "@/components/AnalysisRunner";

export default function AnalysisPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-semibold text-neutral-900">AI Analysis</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Your research agent is analyzing the uploaded documents.
      </p>
      <AnalysisRunner />
    </main>
  );
}
```

- [ ] **Step 3: Manually verify end to end**

With documents already uploaded (Task 8) and a real API key set, run: `npm run dev`, open `http://localhost:3000/analysis`.
Expected: checklist items appear one at a time roughly every 900ms, the first item reads "Reading N interviews" with the real count, and after all five appear plus the real Claude response returns, "Analysis complete" and a "View Insights" button show up (click will 404 until Task 10 — expected here). Also open `/analysis` directly with zero uploaded documents (restart the dev server to clear the store) and confirm the "No research has been uploaded yet" message shows instead.

- [ ] **Step 4: Commit**

```bash
git add components/AnalysisRunner.tsx app/analysis/page.tsx
git commit -m "feat: add AI analysis screen with agent activity animation

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 10: Insights screen

**Files:**
- Create: `app/insights/page.tsx`

**Interfaces:**
- Consumes: `getAnalysis` from `lib/store.ts` (Task 1)
- Produces: `/insights` screen with theme bars, pain points, and a link to `/ask`

- [ ] **Step 1: Write `app/insights/page.tsx`**

```tsx
import Link from "next/link";
import { getAnalysis } from "@/lib/store";

export const dynamic = "force-dynamic";

export default function InsightsPage() {
  const analysis = getAnalysis();

  if (!analysis) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12">
        <h1 className="text-2xl font-semibold text-neutral-900">Insights</h1>
        <p className="mt-4 text-sm text-neutral-600">
          No analysis yet.{" "}
          <Link href="/upload" className="font-medium text-indigo-600 hover:underline">
            Upload research
          </Link>{" "}
          to get started.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-semibold text-neutral-900">Insights</h1>

      <section className="mt-8">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
          Top Themes
        </h2>
        <ul className="mt-4 space-y-3">
          {analysis.themes.map((theme) => (
            <li key={theme.label}>
              <div className="flex items-center justify-between text-sm">
                <span className="text-neutral-700">{theme.label}</span>
                <span className="font-medium text-neutral-900">{theme.percentage}%</span>
              </div>
              <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-neutral-100">
                <div
                  className="h-full rounded-full bg-indigo-500"
                  style={{ width: `${theme.percentage}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-10">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
          Pain Points
        </h2>
        <ul className="mt-4 space-y-4">
          {analysis.painPoints.map((point, index) => (
            <li
              key={index}
              className="border-l-2 border-indigo-200 pl-4 text-sm text-neutral-700"
            >
              {point}
            </li>
          ))}
        </ul>
      </section>

      <Link
        href="/ask"
        className="mt-10 inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
      >
        Ask the Agent
      </Link>
    </main>
  );
}
```

- [ ] **Step 2: Manually verify end to end**

With an analysis already generated (Task 9), open `http://localhost:3000/insights`.
Expected: theme rows with percentage bars, a pain points list, and an "Ask the Agent" link (404 until Task 11 — expected here). Restart the dev server and load `/insights` directly with no analysis yet — confirm the "No analysis yet" message and upload link show instead.

- [ ] **Step 3: Commit**

```bash
git add app/insights/page.tsx
git commit -m "feat: add insights screen

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 11: Ask the Agent screen

**Files:**
- Create: `components/AskAgent.tsx`
- Create: `app/ask/page.tsx`

**Interfaces:**
- Consumes: `POST /api/ask` (Task 5)
- Produces: `/ask` screen — full end-to-end flow complete after this task

- [ ] **Step 1: Write `components/AskAgent.tsx`**

```tsx
"use client";

import { useState } from "react";

interface ChatEntry {
  question: string;
  answer: string;
}

const ACTIVITY_STEPS = [
  "🔎 Searching interview responses",
  "📊 Comparing participant feedback",
  "🧩 Grouping similar problems",
  "💡 Generating UX opportunities",
];

const STEP_DELAY_MS = 700;

export function AskAgent() {
  const [question, setQuestion] = useState("");
  const [visibleActivity, setVisibleActivity] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ChatEntry[]>([]);

  async function handleSend() {
    const trimmed = question.trim();
    if (!trimmed || pending) return;

    setPending(true);
    setError(null);
    setVisibleActivity(0);

    const timer = setInterval(() => {
      setVisibleActivity((prev) => Math.min(prev + 1, ACTIVITY_STEPS.length));
    }, STEP_DELAY_MS);

    try {
      const askPromise = fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
      }).then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "The agent could not answer");
        return body.answer as string;
      });

      const minDisplay = new Promise((resolve) =>
        setTimeout(resolve, ACTIVITY_STEPS.length * STEP_DELAY_MS),
      );

      const [answer] = await Promise.all([askPromise, minDisplay]);

      clearInterval(timer);
      setVisibleActivity(ACTIVITY_STEPS.length);
      setHistory((prev) => [...prev, { question: trimmed, answer }]);
      setQuestion("");
    } catch (err) {
      clearInterval(timer);
      setError(err instanceof Error ? err.message : "The agent could not answer");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-6">
      <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <p className="text-sm font-medium text-neutral-700">Ask your research agent</p>
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="What are the biggest problems with the onboarding experience?"
          rows={3}
          className="mt-2 w-full resize-none rounded-lg border border-neutral-200 p-3 text-sm focus:border-indigo-400 focus:outline-none"
        />
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={handleSend}
            disabled={pending || question.trim().length === 0}
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-neutral-300"
          >
            {pending ? "Thinking..." : "Send"}
          </button>
        </div>
      </div>

      {pending && (
        <div className="mt-4 rounded-xl border border-neutral-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
            Agent activity
          </p>
          <ul className="mt-3 space-y-2">
            {ACTIVITY_STEPS.map((step, index) => (
              <li
                key={step}
                className={`text-sm transition-opacity ${
                  index < visibleActivity ? "opacity-100 text-neutral-700" : "opacity-0"
                }`}
              >
                {step}
              </li>
            ))}
          </ul>
          {visibleActivity >= ACTIVITY_STEPS.length && (
            <p className="mt-2 text-sm font-medium text-green-700">✓ Recommendation ready</p>
          )}
        </div>
      )}

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      <ul className="mt-6 space-y-6">
        {history
          .slice()
          .reverse()
          .map((entry, index) => (
            <li key={index} className="rounded-xl border border-neutral-200 bg-white p-4">
              <p className="text-sm font-medium text-neutral-900">{entry.question}</p>
              <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-600">{entry.answer}</p>
            </li>
          ))}
      </ul>
    </div>
  );
}
```

- [ ] **Step 2: Write `app/ask/page.tsx`**

```tsx
import { AskAgent } from "@/components/AskAgent";

export default function AskPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-semibold text-neutral-900">Ask the Agent</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Ask follow-up questions about the research and watch the agent work.
      </p>
      <AskAgent />
    </main>
  );
}
```

- [ ] **Step 3: Manually verify end to end**

With documents uploaded and an analysis already generated, open `http://localhost:3000/ask`, type "What are the biggest problems with the onboarding experience?", click Send.
Expected: the four activity lines fade in one at a time roughly every 700ms, "✓ Recommendation ready" appears, and a real Claude answer referencing the uploaded content appears below in the history list. Submitting a second question appends another entry above the first (list is reverse-chronological).

- [ ] **Step 4: Commit**

```bash
git add components/AskAgent.tsx app/ask/page.tsx
git commit -m "feat: add ask the agent screen

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 12: End-to-end walkthrough and README

**Files:**
- Modify: `README.md`

**Interfaces:**
- None — this task only verifies the full flow and documents setup

- [ ] **Step 1: Write sample fixture files for manual testing**

Create two throwaway files (not committed) for a full walkthrough:

```bash
cat > /tmp/interview-1.txt << 'EOF'
Interviewer: Walk me through applying for the account.
Participant: I filled in my details, hit submit, and then... nothing. No confirmation, no email, I had no idea if it worked. I ended up calling support the next day just to check.
EOF

cat > /tmp/interview-2.txt << 'EOF'
Interviewer: Tell me about uploading your ID documents.
Participant: The upload button didn't show any progress bar, so I clicked it three times thinking it failed. Later I found out it had actually uploaded fine the first time.
EOF
```

- [ ] **Step 2: Run the full manual walkthrough**

Run: `npm run dev`, then in a browser:
1. Open `/` — confirm the dashboard card and click "Analyse Research".
2. On `/upload`, upload both fixture files (tag both as Interview), click "Upload & Continue".
3. On `/analysis`, watch the checklist animate and confirm it lands on "Analysis complete", click "View Insights".
4. On `/insights`, confirm themes and pain points render and relate to the fixture content (waiting for the upload experience, document upload uncertainty), click "Ask the Agent".
5. On `/ask`, ask "What are the biggest problems with the onboarding experience?", confirm the activity sequence plays and a real answer appears.

Expected: no console errors in the browser dev tools, no 500s in the terminal running `npm run dev`.

- [ ] **Step 3: Update `README.md`**

Replace the default `create-next-app` README with:

```markdown
# AI UX Research Agent

A prototype UX research analysis tool. Upload interview/survey files, run an AI analysis pass, review synthesized insights, and ask an AI research agent follow-up questions — all backed by the Claude API.

## Setup

1. `npm install`
2. Copy your Anthropic API key into `.env.local`:
   \`\`\`
   ANTHROPIC_API_KEY=your-key-here
   \`\`\`
3. `npm run dev` and open [http://localhost:3000](http://localhost:3000)

## Flow

1. **Dashboard** (`/`) — the sample project card, click "Analyse Research".
2. **Upload** (`/upload`) — add `.txt`/`.csv` interview or survey files.
3. **AI Analysis** (`/analysis`) — the agent reads the documents and identifies themes and pain points.
4. **Insights** (`/insights`) — top themes and pain points from the analysis.
5. **Ask the Agent** (`/ask`) — ask free-form questions about the research.

Data is held in memory for the life of the server process — restarting `npm run dev` clears uploaded documents, the analysis, and chat history.
```

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: update README with setup and flow instructions

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```
