import { NextResponse } from "next/server";
import { deleteBlobs, headBlob } from "@/lib/blobs";
import { fileKindFor } from "@/lib/fileKinds";
import { toFileSummary } from "@/lib/fileSummary";
import { markStale } from "@/lib/fileUpdates";
import { clearAnalysis, clearFilesAndParticipants, listFiles, putFile, updateFileFields } from "@/lib/store";
import type { ResearchFile } from "@/lib/types";

export const runtime = "nodejs";

export async function GET() {
  const files = await listFiles();
  const stale = markStale(files, new Date());
  // Only the status fields, so a concurrent participant change is kept.
  await Promise.all(
    stale.map((f) => updateFileFields(f.id, { status: f.status, error: f.error, statusChangedAt: f.statusChangedAt })),
  );
  const byId = new Map(stale.map((f) => [f.id, f]));
  return NextResponse.json({ files: files.map((f) => toFileSummary(byId.get(f.id) ?? f)) });
}

export async function DELETE() {
  const removedFiles = await clearFilesAndParticipants();
  await deleteBlobs(removedFiles.map((file) => file.blobPathname));
  return NextResponse.json({ cleared: true });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const filename = typeof body.filename === "string" ? body.filename : "";
  const kind = fileKindFor(filename);
  if (!kind) return NextResponse.json({ error: `Unsupported file type: ${filename}` }, { status: 400 });
  if (typeof body.blobPathname !== "string" || !body.blobPathname) {
    return NextResponse.json({ error: "Missing upload details" }, { status: 400 });
  }
  const blobPathname = body.blobPathname;
  // The blob's own name must have the same kind, so a record can't point an
  // audio filename at an HTML or other upload.
  if (fileKindFor(blobPathname) !== kind) {
    return NextResponse.json({ error: "The uploaded file does not match its name" }, { status: 400 });
  }
  const blob = await headBlob(blobPathname);
  if (!blob) return NextResponse.json({ error: "Upload not found" }, { status: 400 });
  const now = new Date().toISOString();
  const file: ResearchFile = {
    id: crypto.randomUUID(),
    filename,
    kind,
    sizeBytes: blob.size,
    blobPathname,
    participantId: null,
    status: "uploaded",
    error: null,
    statusChangedAt: now,
    durationSec: null,
    segments: [],
    tableText: null,
    speakerRoles: {},
    reviewed: false,
    uploadedAt: now,
  };
  await putFile(file);
  await clearAnalysis();
  return NextResponse.json({ file: toFileSummary(file) }, { status: 201 });
}
