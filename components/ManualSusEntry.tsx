"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type {
  ManualSusEntry as SavedManualSusEntry,
  SusScore,
} from "@/lib/types";

const SUS_QUESTIONS = [
  "I think that I would like to use this system frequently.",
  "I found the system unnecessarily complex.",
  "I thought the system was easy to use.",
  "I think that I would need the support of a technical person to be able to use this system.",
  "I found the various functions in this system were well integrated.",
  "I thought there was too much inconsistency in this system.",
  "I would imagine that most people would learn to use this system very quickly.",
  "I found the system very cumbersome to use.",
  "I felt very confident using the system.",
  "I needed to learn a lot of things before I could get going with this system.",
];

const SCALE = [
  { value: 1, label: "Strongly disagree" },
  { value: 2, label: "Disagree" },
  { value: 3, label: "Neither agree nor disagree" },
  { value: 4, label: "Agree" },
  { value: 5, label: "Strongly agree" },
];

interface ParticipantAnswers {
  participant: string;
  answers: (number | null)[];
}

interface ManualSusEntryProps {
  participantOptions: string[];
  savedEntries: SavedManualSusEntry[];
  savedScores: SusScore[];
}

function calculateRowScore(answers: (number | null)[]): number | null {
  let total = 0;
  for (const [index, answer] of answers.entries()) {
    if (answer === null) return null;
    total += index % 2 === 0 ? answer - 1 : 5 - answer;
  }
  return total * 2.5;
}

export function ManualSusEntry({
  participantOptions,
  savedEntries = [],
  savedScores = [],
}: ManualSusEntryProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [participantCount, setParticipantCount] = useState(
    participantOptions.length > 0 ? String(participantOptions.length) : "",
  );
  const [rows, setRows] = useState<ParticipantAnswers[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function toggleForm() {
    if (isOpen) {
      setIsOpen(false);
      setError(null);
      return;
    }
    if (rows.length === 0) {
      if (savedEntries.length > 0) {
        setParticipantCount(String(savedEntries.length));
        setRows(savedEntries.map((entry) => ({
          participant: entry.participant,
          answers: [...entry.answers],
        })));
      } else if (savedScores.length > 0) {
        setParticipantCount(String(savedScores.length));
        setRows(savedScores.map((entry) => ({
          participant: entry.participant,
          answers: Array(10).fill(null),
        })));
      }
    }
    setError(null);
    setIsOpen(true);
  }

  function createRows(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const count = Number(participantCount);
    if (!Number.isInteger(count) || count < 1 || count > 100) {
      setError("Enter a participant count from 1 to 100.");
      return;
    }

    setError(null);
    setRows(
      Array.from({ length: count }, (_, index) => ({
        participant:
          rows[index]?.participant ??
          participantOptions[index] ??
          `Participant ${index + 1}`,
        answers: rows[index]?.answers ?? Array(10).fill(null),
      })),
    );
  }

  function updateParticipant(rowIndex: number, participant: string) {
    setRows((current) =>
      current.map((row, index) => (index === rowIndex ? { ...row, participant } : row)),
    );
  }

  function updateAnswer(rowIndex: number, questionIndex: number, value: number) {
    setRows((current) =>
      current.map((row, index) =>
        index === rowIndex
          ? {
              ...row,
              answers: row.answers.map((answer, answerIndex) =>
                answerIndex === questionIndex ? value : answer,
              ),
            }
          : row,
      ),
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSaving(true);
    try {
      const response = await fetch("/api/scores/sus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entries: rows.map((row) => ({ ...row, answers: row.answers })),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(typeof result.error === "string" ? result.error : "Could not save SUS scores.");
        return;
      }
      setRows([]);
      setIsOpen(false);
      router.refresh();
    } catch (saveError) {
      console.error("Could not save manual SUS scores", saveError);
      setError("Could not save SUS scores. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="mt-5 border-t border-navy-950/10 pt-4">
      <button
        type="button"
        onClick={toggleForm}
        aria-expanded={isOpen}
        className="inline-flex items-center justify-center rounded-lg border border-navy-950/10 px-3 py-2 text-sm font-medium text-navy-950 hover:border-blue"
      >
        {isOpen
          ? "Cancel SUS editing"
          : savedEntries.length > 0
            ? "Edit manually entered SUS responses"
            : savedScores.length > 0
              ? "Re-enter manual SUS responses"
            : "Add SUS scores manually"}
      </button>

      {isOpen && (
        <div className="mt-4 rounded-lg bg-navy-950/[0.02] p-4">
          <h3 className="text-sm font-semibold text-navy-950">
            {savedEntries.length > 0 ? "Edit participant SUS responses" : "Enter participant SUS scores"}
          </h3>
          <p className="mt-1 text-sm text-navy-600">
            First enter the participant count. Then add one response per question for each
            participant; scores are recalculated automatically as you edit. Your saved answers and
            current edits stay filled if you close and reopen this form. Ready session files count as
            participants, and multiple files assigned to one session count once.
          </p>
          {savedScores.length > 0 && savedEntries.length === 0 && (
            <p className="mt-2 text-sm text-orange">
              These earlier scores were saved without their 10 answers. Re-enter the responses
              below to edit them and recalculate the scores.
            </p>
          )}

          <form onSubmit={createRows} className="mt-4 flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="sus-participant-count" className="block text-sm font-medium text-navy-950">
                How many participants?
              </label>
              <input
                id="sus-participant-count"
                type="number"
                min={1}
                max={100}
                step={1}
                required
                value={participantCount}
                onChange={(event) => setParticipantCount(event.target.value)}
                className="mt-1 w-32 rounded-lg border border-navy-950/15 bg-white px-3 py-2 text-sm text-navy-950"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center rounded-lg border border-navy-950/10 px-3 py-2 text-sm font-medium text-navy-950 hover:border-blue"
            >
              {rows.length > 0 ? "Update participant table" : "Create participant table"}
            </button>
          </form>

          {rows.length > 0 && (
            <form onSubmit={submit} className="mt-5">
              <p className="mb-2 text-xs text-navy-600">
                Choose 1 = strongly disagree, 2 = disagree, 3 = neither, 4 = agree, 5 = strongly
                agree. Questions are listed down the side; scroll horizontally to reach all
                participants.
              </p>
              <div className="overflow-x-auto rounded-lg border border-navy-950/10 bg-white">
                <table className="min-w-max border-collapse text-sm">
                  <caption className="sr-only">
                    SUS questions with one answer column per participant and calculated scores
                  </caption>
                  <thead>
                    <tr className="border-b border-navy-950/10 bg-navy-950/[0.02] text-left text-xs text-navy-600">
                      <th scope="col" className="sticky left-0 z-10 min-w-80 bg-white px-3 py-3">
                        SUS question
                      </th>
                      {rows.map((row, rowIndex) => (
                        <th
                          key={rowIndex}
                          scope="col"
                          className="min-w-48 px-2 py-3 text-center"
                        >
                          <label className="mb-1 block font-semibold text-navy-950" htmlFor={`sus-participant-${rowIndex}`}>
                            Participant {rowIndex + 1}
                          </label>
                          <input
                            id={`sus-participant-${rowIndex}`}
                            value={row.participant}
                            onChange={(event) => updateParticipant(rowIndex, event.target.value)}
                            maxLength={80}
                            required
                            className="w-full rounded border border-navy-950/15 bg-white px-2 py-1.5 text-center text-sm font-normal text-navy-950"
                          />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {SUS_QUESTIONS.map((question, questionIndex) => (
                      <tr key={question} className="border-b border-navy-950/5 last:border-0">
                        <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-3 text-left font-medium text-navy-950">
                          <span className="mr-1 text-navy-600">Q{questionIndex + 1}.</span> {question}
                        </th>
                        {rows.map((row, rowIndex) => (
                          <td key={rowIndex} className="px-2 py-2 text-center">
                            <label className="sr-only" htmlFor={`sus-${rowIndex}-${questionIndex}`}>
                              {row.participant}, question {questionIndex + 1}: {question}
                            </label>
                            <select
                              id={`sus-${rowIndex}-${questionIndex}`}
                              required
                              value={row.answers[questionIndex] ?? ""}
                              onChange={(event) =>
                                updateAnswer(rowIndex, questionIndex, Number(event.target.value))
                              }
                              className="w-full rounded border border-navy-950/15 bg-white px-1 py-2 text-sm text-navy-950"
                            >
                              <option value="" disabled>Choose</option>
                              {SCALE.map((item) => (
                                <option key={item.value} value={item.value}>
                                  {item.value} — {item.label}
                                </option>
                              ))}
                            </select>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-navy-950/10 bg-navy-950/[0.02]">
                      <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-3 text-left font-semibold text-navy-950">
                        Calculated SUS score
                      </th>
                      {rows.map((row, rowIndex) => (
                        <td key={rowIndex} className="px-3 py-3 text-center font-semibold text-navy-950">
                          {calculateRowScore(row.answers) ?? "—"}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>

              {error && <p role="alert" className="mt-4 text-sm text-orange">{error}</p>}
              <button
                type="submit"
                disabled={isSaving}
                className="mt-4 inline-flex items-center justify-center rounded-lg bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSaving
                  ? "Saving..."
                  : savedEntries.length > 0
                    ? "Recalculate and save SUS scores"
                    : "Calculate and save all SUS scores"}
              </button>
            </form>
          )}

          {error && rows.length === 0 && <p role="alert" className="mt-4 text-sm text-orange">{error}</p>}
        </div>
      )}
    </div>
  );
}
