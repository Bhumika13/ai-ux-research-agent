"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ACCEPTED_EXTENSIONS, fileKindFor } from "@/lib/fileKinds";
import type { FileSummary } from "@/lib/fileSummary";
import { isDuplicateUpload } from "@/lib/fileUpdates";
import type { Blocker } from "@/lib/readiness";
import type { Participant, SessionMode } from "@/lib/types";
import { FileRow, NEW_PARTICIPANT } from "./FileRow";
import { HypothesisUpload } from "./HypothesisUpload";
import { ParticipantsTable } from "./ParticipantsTable";
import { ReadinessChecklist } from "./ReadinessChecklist";
import { StudySetupForm } from "./StudySetupForm";
import { json, patchFile, useUploadQueue, type QueueItem } from "./useUploadQueue";

interface Preset {
  participant: "new" | "study";
  autoReview: boolean;
}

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

export function UploadWorkspace() {
  const [files, setFiles] = useState<FileSummary[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [blockers, setBlockers] = useState<Blocker[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const initialLoadStarted = useRef(false);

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
  const { uploads, enqueue, retry: retryUpload, dismiss } = useUploadQueue(refresh);

  useEffect(() => {
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void (async () => {
      try {
        await refresh();
      } catch {
        setMessage("Could not load your research files");
      }
    })();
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

  // Uploaded files plus the ones still in the queue.
  const known = () => [...files, ...uploads.map((u) => ({ filename: u.file.name, sizeBytes: u.file.size }))];

  function addFiles(selected: File[]) {
    setMessage(null);
    const skipped: string[] = [];
    const accepted = selected.filter((f) => {
      if (!fileKindFor(f.name)) {
        skipped.push(`${f.name} (unsupported type)`);
        return false;
      }
      if (isDuplicateUpload(f.name, f.size, known())) {
        skipped.push(`${f.name} (already uploaded)`);
        return false;
      }
      return true;
    });
    if (skipped.length) setMessage(`Not uploaded: ${skipped.join(", ")}`);
    enqueue(accepted.map((file) => ({ file, participantId: null, autoReview: false })));
  }

  async function loadSamples(samples: { path: string; preset: Preset }[]) {
    setMessage(null);
    try {
      const loaded = await Promise.all(
        samples.map(async ({ path, preset }) => {
          const blob = await (await fetch(path)).blob();
          return { file: new File([blob], path.split("/").pop() as string, { type: blob.type }), preset };
        }),
      );
      const fresh = loaded.filter(({ file }) => !isDuplicateUpload(file.name, file.size, known()));
      if (fresh.length < loaded.length) setMessage("Sample files already uploaded were skipped");
      // Participants are created one at a time, before any upload starts.
      const items: QueueItem[] = [];
      for (const { file, preset } of fresh) {
        const participantId = preset.participant === "study" ? "study" : (await createParticipant()).id;
        items.push({ file, participantId, autoReview: preset.autoReview });
      }
      enqueue(items);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load the sample files");
    }
    await refresh().catch(() => {});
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
    // Show "Processing…" at once (this also starts the 3 s polling, which
    // picks up the status the route stores), then refresh when it finishes.
    setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, status: "processing", error: null } : f)));
    await fetch(`/api/files/${fileId}/process`, { method: "POST" }).catch(() => {});
    await refresh().catch(() => {});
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
                {u.status === "failed" ? (
                  <span className="flex gap-3 text-xs">
                    <span className="text-red-600">Upload failed: {u.error}</span>
                    <button type="button" className="font-medium text-blue hover:underline" onClick={() => retryUpload(u)}>
                      Retry
                    </button>
                    <button type="button" className="text-navy-300 hover:text-orange" onClick={() => dismiss(u.key)}>
                      Remove
                    </button>
                  </span>
                ) : (
                  <span className="text-xs text-navy-600">
                    {u.status === "waiting" ? "Waiting" : `Uploading ${u.progress.toFixed(0)}%`}
                  </span>
                )}
              </div>
              {u.status === "uploading" && (
                <div className="mt-1.5 h-1 rounded bg-navy-950/5">
                  <div className="h-1 rounded bg-blue" style={{ width: `${u.progress}%` }} />
                </div>
              )}
            </li>
          ))}
          {files.filter((f) => !uploads.some((u) => u.fileId === f.id)).map((f) => (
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
