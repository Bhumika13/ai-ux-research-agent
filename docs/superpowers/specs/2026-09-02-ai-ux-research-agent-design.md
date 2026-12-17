# AI UX Research Agent — Prototype Design

## Purpose

A working prototype demonstrating an AI-powered UX research analysis tool. A researcher uploads raw research artifacts (interview transcripts, survey exports), triggers an AI analysis pass, reviews synthesized insights (themes, pain points), and can ask an AI agent free-form follow-up questions about the research — with the UI showing the agent's "reasoning" activity, not just a final answer.

## Stack

- Next.js 14 (App Router), TypeScript, Tailwind CSS
- `@anthropic-ai/sdk`, model `claude-opus-5`, via Next.js Route Handlers (Node.js runtime)
- No database, no auth — single-session, server-side in-memory store

## Screens & Routes

1. **`/` — Research Dashboard**: a single hardcoded project card ("Banking Onboarding Research", 24 participants, 18 interviews, 6 surveys) with an "Analyse Research" button → `/upload`.
2. **`/upload` — Upload Research**: file picker accepting `.txt` and `.csv` (`.pdf` shown as a disabled option, "coming soon"). Each file is tagged as Interview or Survey via a selector before upload. Submits to `POST /api/upload`, then navigates to `/analysis`.
3. **`/analysis` — AI Analysis**: on mount, calls `POST /api/analyze`. A fixed checklist (Reading N interviews → Identifying recurring patterns → Grouping responses → Detecting pain points → Generating insights) reveals items on a staggered client-side timer, independent of real API latency; the first item's count reflects real uploaded interview count. "Analysis complete" and a button to `/insights` appear once both the timer sequence and the real API response are ready.
4. **`/insights` — Insights**: renders the stored analysis — a "Top Themes" bar list (label + percentage) and a "Pain Points" list — plus a link to `/ask`.
5. **`/ask` — Ask the Agent**: a chat-style input. On submit, `POST /api/ask` runs in the background while a fixed activity sequence animates (🔎 Searching interview responses → 📊 Comparing participant feedback → 🧩 Grouping similar problems → 💡 Generating UX opportunities → ✓ Recommendation ready); the real answer replaces the final step once both are ready.

## Data Model (`lib/store.ts`)

```ts
interface Document { id: string; filename: string; type: "interview" | "survey"; content: string; uploadedAt: string }
interface AnalysisResult { themes: { label: string; percentage: number }[]; painPoints: string[]; generatedAt: string }
interface ChatMessage { role: "user" | "agent"; content: string; timestamp: string }
```

A single module-level in-memory store instance (documents, analysis result, chat history) backs all API routes. Resets on server restart — acceptable for a prototype, no persistence required.

## API Routes

- `POST /api/upload` — accepts `multipart/form-data` with files + type tags, parses `.txt` as plain text and `.csv` by joining rows into text, stores as `Document`s.
- `POST /api/analyze` — builds a prompt from all stored documents, asks Claude to respond with JSON only (`{themes, painPoints}`), parses with a try/catch fallback, stores the result.
- `POST /api/ask` — takes `{ question }`, builds a prompt from stored documents + the analysis result + question, returns Claude's answer, appends to chat history.

## Error Handling

- No documents uploaded when reaching `/analysis` → show a message + link back to `/upload` instead of calling the API.
- Claude API errors (network, rate limit, bad response) → caught server-side, surfaced as a friendly inline error in the UI with a retry action.
- Empty question submitted on `/ask` → no-op, no API call.

## Testing

Manual only for this prototype: run the dev server, upload sample `.txt`/`.csv` files, walk the full flow end to end, confirm real Claude output appears on Insights and Ask. No automated test suite.

## Out of Scope

Authentication, multi-project support, persistence beyond the server process lifetime, `.pdf` parsing, streaming responses.
