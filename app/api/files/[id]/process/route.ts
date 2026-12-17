import { NextResponse } from "next/server";
import { STALE_AFTER_MS } from "@/lib/fileUpdates";
import { processFile, processingErrorMessage } from "@/lib/processFile";
import { getFile, updateFileFields } from "@/lib/store";

export const runtime = "nodejs";
export const maxDuration = 300;

const removed = () => NextResponse.json({ error: "File was removed" }, { status: 410 });

export async function POST(_request: Request, ctx: RouteContext<"/api/files/[id]/process">) {
  const { id } = await ctx.params;
  const file = await getFile(id);
  if (!file) return NextResponse.json({ error: "File not found" }, { status: 404 });
  const runningFor = Date.now() - new Date(file.statusChangedAt).getTime();
  if (file.status === "processing" && runningFor < STALE_AFTER_MS) {
    return NextResponse.json({ error: "This file is already being processed" }, { status: 409 });
  }
  if (file.status === "ready") return NextResponse.json({ file });

  const processing = await updateFileFields(id, {
    status: "processing",
    error: null,
    statusChangedAt: new Date().toISOString(),
  });
  if (!processing) return removed();

  // Every write below merges only this route's own fields onto the stored
  // record (a participant assigned meanwhile is kept) and writes nothing if
  // the file was deleted while it was processing.
  try {
    const ready = await processFile(processing);
    const saved = await updateFileFields(id, {
      status: ready.status,
      error: ready.error,
      statusChangedAt: ready.statusChangedAt,
      durationSec: ready.durationSec,
      segments: ready.segments,
      tableText: ready.tableText,
      speakerRoles: ready.speakerRoles,
      reviewed: ready.reviewed,
    });
    if (!saved) return removed();
    return NextResponse.json({ file: saved });
  } catch (error) {
    console.error(`Processing failed for ${file.filename}`, error);
    const failed = await updateFileFields(id, {
      status: "failed",
      error: processingErrorMessage(error, file.kind),
      statusChangedAt: new Date().toISOString(),
    });
    if (!failed) return removed();
    return NextResponse.json({ file: failed }, { status: 502 });
  }
}
