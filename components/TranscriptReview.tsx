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
  const cancelEdit = useRef(false);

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
                        if (cancelEdit.current) {
                          cancelEdit.current = false;
                          setEditing(null);
                          return;
                        }
                        if (e.target.value.trim() !== segment.text) await patch({ segmentId: segment.id, text: e.target.value });
                        setEditing(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          cancelEdit.current = true;
                          setEditing(null);
                        }
                        if (e.key === "Enter" && !e.shiftKey) (e.target as HTMLTextAreaElement).blur();
                      }}
                      className="w-full rounded-md border border-blue px-2 py-1 text-sm"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        cancelEdit.current = false;
                        setEditing(segment.id);
                      }}
                      className="text-left text-navy-950 hover:bg-navy-950/5"
                    >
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
