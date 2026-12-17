"use client";

import { useState } from "react";
import type { AnalysisResult } from "@/lib/types";

interface ChatEntry {
  question: string;
  answer: string;
  pendingAnalysis?: AnalysisResult;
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
  const [savingIndex, setSavingIndex] = useState<number | null>(null);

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
        return body as {
          answer: string;
          changed?: boolean;
          analysis?: AnalysisResult;
        };
      });

      const minDisplay = new Promise((resolve) =>
        setTimeout(resolve, ACTIVITY_STEPS.length * STEP_DELAY_MS),
      );

      const [result] = await Promise.all([askPromise, minDisplay]);

      clearInterval(timer);
      setVisibleActivity(ACTIVITY_STEPS.length);
      setHistory((prev) => [
        ...prev,
        {
          question: trimmed,
          answer: result.answer,
          pendingAnalysis: result.changed ? result.analysis : undefined,
        },
      ]);
      setQuestion("");
    } catch (err) {
      clearInterval(timer);
      setError(err instanceof Error ? err.message : "The agent could not answer");
    } finally {
      setPending(false);
    }
  }

  async function handleApply(entryIndex: number, analysis: AnalysisResult) {
    if (savingIndex !== null) return;
    setSavingIndex(entryIndex);
    setError(null);
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apply: true, analysis }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "The report could not be saved");
      setHistory((prev) =>
        prev.map((entry, index) =>
          index === entryIndex
            ? { ...entry, answer: `${entry.answer}\n\nChanges saved to the Insights report.`, pendingAnalysis: undefined }
            : entry,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "The report could not be saved");
    } finally {
      setSavingIndex(null);
    }
  }

  return (
    <div className="mt-6">
      <div className="rounded-xl border border-navy-950/5 bg-white p-4 shadow-sm">
        <p className="text-sm font-medium text-navy-950">Ask your research agent</p>
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="What are the biggest problems with the onboarding experience?"
          rows={3}
          className="mt-2 w-full resize-none rounded-lg border border-navy-950/10 p-3 text-sm text-navy-950 focus:border-blue focus:outline-none"
        />
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={handleSend}
            disabled={pending || question.trim().length === 0}
            className="inline-flex items-center justify-center rounded-lg bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark disabled:cursor-not-allowed disabled:bg-navy-300"
          >
            {pending ? "Thinking..." : "Send"}
          </button>
        </div>
      </div>

      {pending && (
        <div className="mt-4 rounded-xl border border-navy-950/5 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-navy-600">
            Agent activity
          </p>
          <ul className="mt-3 space-y-2">
            {ACTIVITY_STEPS.map((step, index) => (
              <li
                key={step}
                className={`text-sm transition-opacity ${
                  index < visibleActivity ? "opacity-100 text-navy-950" : "opacity-0"
                }`}
              >
                {step}
              </li>
            ))}
          </ul>
          {visibleActivity >= ACTIVITY_STEPS.length && (
            <p className="mt-2 text-sm font-medium text-orange">✓ Recommendation ready</p>
          )}
        </div>
      )}

      {error && <p className="mt-4 text-sm text-orange">{error}</p>}

      <ul className="mt-6 space-y-6">
        {history
          .slice()
          .reverse()
          .map((entry, index) => (
            <li key={index} className="rounded-xl border border-navy-950/5 bg-white p-4 shadow-sm">
              <p className="text-sm font-medium text-navy-950">{entry.question}</p>
              <p className="mt-2 whitespace-pre-wrap text-sm text-navy-600">{entry.answer}</p>
              {entry.pendingAnalysis && (
                <button
                  type="button"
                  onClick={() => handleApply(history.length - 1 - index, entry.pendingAnalysis!)}
                  disabled={savingIndex !== null}
                  className="mt-4 inline-flex items-center justify-center rounded-lg bg-orange px-4 py-2 text-sm font-medium text-white hover:bg-orange-soft disabled:cursor-not-allowed"
                >
                  {savingIndex === history.length - 1 - index ? "Saving..." : "Apply changes"}
                </button>
              )}
            </li>
          ))}
      </ul>
    </div>
  );
}
