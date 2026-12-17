"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AnalysisResult } from "@/lib/types";
import type { Blocker } from "@/lib/readiness";
import { CheckIcon } from "@/components/icons";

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
  const [participantCount, setParticipantCount] = useState(0);
  const [blockers, setBlockers] = useState<Blocker[]>([]);
  const [visibleSteps, setVisibleSteps] = useState(0);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [readinessError, setReadinessError] = useState<string | null>(null);
  const [analysisUnavailable, setAnalysisUnavailable] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    async function run() {
      let readiness: { blockers: Blocker[]; participantCount: number };
      try {
        const res = await fetch("/api/readiness");
        if (!res.ok) throw new Error("Readiness check failed");
        readiness = await res.json();
      } catch {
        setReadinessError("Could not check whether the study is ready — reload the page to try again");
        return;
      }
      setParticipantCount(readiness.participantCount);
      if (readiness.blockers.length > 0) {
        setBlockers(readiness.blockers);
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
        console.error("AI analysis is unavailable", err);
        setAnalysisUnavailable(err instanceof Error ? err.message : "Analysis failed. Please try again.");
      }
    }

    run();
  }, []);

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

  if (readinessError) {
    return (
      <div className="mt-6 rounded-xl border border-orange/30 bg-orange-soft p-6 text-sm text-navy-950">
        {readinessError}
      </div>
    );
  }

  if (analysisUnavailable) {
    return (
      <div className="mt-6 rounded-xl border border-navy-950/5 bg-white p-6 text-sm text-navy-600 shadow-sm">
        <p>AI-generated findings aren&apos;t available right now. {analysisUnavailable}</p>
        <p className="mt-2">Your uploaded-file report and SUS scores remain available.</p>
        <Link href="/insights" className="mt-3 inline-flex font-medium text-blue hover:underline">
          View uploaded research
        </Link>
      </div>
    );
  }

  const interviewCount = participantCount;

  return (
    <div className="mt-6 rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
        AI Research Agent
      </h2>

      <ul className="mt-4 space-y-3">
        {STEPS.map((step, index) => (
          <li
            key={step.key}
            className={`flex items-center gap-3 text-sm transition-opacity ${
              index < visibleSteps ? "opacity-100" : "opacity-0"
            }`}
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-soft text-orange">
              <CheckIcon className="h-3 w-3" />
            </span>
            <span className="text-navy-950">{step.label(interviewCount)}</span>
          </li>
        ))}
      </ul>

      {result ? (
        <div className="mt-6 border-t border-navy-950/10 pt-4">
          <div className="rounded-lg bg-orange px-4 py-3 text-sm font-semibold text-white">
            Analysis complete
          </div>
          <button
            type="button"
            onClick={() => router.push("/insights")}
            className="mt-4 inline-flex items-center justify-center rounded-lg bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark"
          >
            View Insights
          </button>
        </div>
      ) : (
        <p className="mt-6 text-xs text-navy-300">Working…</p>
      )}
    </div>
  );
}
