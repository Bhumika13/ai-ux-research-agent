"use client";

import { upload } from "@vercel/blob/client";
import { useState } from "react";
import { BLOB_ACCESS } from "@/lib/blobAccess";
import type { FileSummary } from "@/lib/fileSummary";
import { createLimiter } from "@/lib/limit";

const UPLOAD_CONCURRENCY = 3;
// At most 2 transcriptions at once bounds audio-processing load (2 × 40 chunks).
const PROCESS_CONCURRENCY = 2;
const MULTIPART_ABOVE_BYTES = 50 * 1024 * 1024;

export interface QueueItem {
  file: File;
  // Preset assignment (sample data only): a participant id or "study".
  participantId: string | null;
  autoReview: boolean;
}

export interface LocalUpload extends QueueItem {
  key: string;
  status: "waiting" | "uploading" | "failed";
  progress: number;
  error: string | null;
  // Set once POST /api/files succeeded, so a retry never uploads twice.
  fileId: string | null;
}

export async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? "Request failed");
  return body as T;
}

export async function patchFile(id: string, body: object) {
  await json(await fetch(`/api/files/${id}`, { method: "PATCH", body: JSON.stringify(body) }));
}

// Uploads run 3 at a time and cover only the blob upload, the file record and
// a preset assignment; the slot is then released and the file joins a
// separate processing queue of 2, so a long transcription never holds up
// the remaining uploads.
export function useUploadQueue(refresh: () => Promise<void>) {
  const [uploads, setUploads] = useState<LocalUpload[]>([]);
  const [uploadSlot] = useState(() => createLimiter(UPLOAD_CONCURRENCY));
  const [processSlot] = useState(() => createLimiter(PROCESS_CONCURRENCY));

  const update = (key: string, patch: Partial<LocalUpload>) =>
    setUploads((prev) => prev.map((u) => (u.key === key ? { ...u, ...patch } : u)));
  const dismiss = (key: string) => setUploads((prev) => prev.filter((u) => u.key !== key));
  const refreshQuietly = () => refresh().catch(() => {});

  function process(fileId: string, autoReview: boolean) {
    return processSlot(async () => {
      const res = await fetch(`/api/files/${fileId}/process`, { method: "POST" });
      if (res.ok && autoReview) await patchFile(fileId, { reviewed: true });
    })
      .catch(() => {})
      .finally(refreshQuietly);
  }

  async function run(row: LocalUpload) {
    await uploadSlot(async () => {
      let fileId = row.fileId;
      try {
        if (!fileId) {
          update(row.key, { status: "uploading", progress: 0 });
          const { mode } = await json<{ mode: "local" | "blob" }>(
            await fetch("/api/files/upload-token"),
          );
          let blobPathname: string;
          if (mode === "local") {
            const formData = new FormData();
            formData.append("file", row.file);
            const { blobPathname: localPathname } = await json<{ blobPathname: string }>(
              await fetch("/api/files/local-upload", { method: "POST", body: formData }),
            );
            blobPathname = localPathname;
          } else {
            const blob = await upload(row.file.name, row.file, {
              access: BLOB_ACCESS,
              handleUploadUrl: "/api/files/upload-token",
              multipart: row.file.size > MULTIPART_ABOVE_BYTES,
              onUploadProgress: ({ percentage }) => update(row.key, { progress: percentage }),
            });
            blobPathname = blob.pathname;
          }
          const { file: created } = await json<{ file: FileSummary }>(
            await fetch("/api/files", {
              method: "POST",
              body: JSON.stringify({ filename: row.file.name, blobPathname }),
            }),
          );
          fileId = created.id;
          update(row.key, { fileId });
        }
        if (row.participantId) await patchFile(fileId, { participantId: row.participantId });
        dismiss(row.key);
        void process(fileId, row.autoReview);
      } catch (error) {
        update(row.key, { status: "failed", fileId, error: error instanceof Error ? error.message : "Upload failed" });
      }
    });
    await refreshQuietly();
  }

  // Every item shows as a "Waiting" row right away, then uploads in turn.
  function enqueue(items: QueueItem[]) {
    const rows: LocalUpload[] = items.map((item) => ({
      ...item, key: crypto.randomUUID(), status: "waiting", progress: 0, error: null, fileId: null,
    }));
    setUploads((prev) => [...prev, ...rows]);
    rows.forEach((row) => void run(row));
  }

  // Keeps the row's preset; a row whose record already exists only redoes
  // the steps after the upload.
  function retry(row: LocalUpload) {
    const next: LocalUpload = { ...row, status: "waiting", error: null };
    update(row.key, next);
    void run(next);
  }

  return { uploads, enqueue, retry, dismiss };
}
