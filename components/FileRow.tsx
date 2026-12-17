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
