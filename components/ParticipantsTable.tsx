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
          <th className="py-2 font-medium">Duration (min, optional)</th>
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
                  aria-label={`${p.label} session duration in minutes (optional)`}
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
