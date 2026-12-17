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
