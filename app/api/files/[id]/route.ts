import { NextResponse } from "next/server";
import { deleteBlobs } from "@/lib/blobs";
import { applyFileUpdate, parseFileUpdate, UpdateError } from "@/lib/fileUpdates";
import { clearAnalysis, deleteFile, getFile, getParticipants, setFileParticipant, updateFileFields } from "@/lib/store";

export const runtime = "nodejs";

const notFound = () => NextResponse.json({ error: "File not found" }, { status: 404 });

export async function GET(_request: Request, ctx: RouteContext<"/api/files/[id]">) {
  const { id } = await ctx.params;
  const file = await getFile(id);
  if (!file) return notFound();
  return NextResponse.json({ file });
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/files/[id]">) {
  const { id } = await ctx.params;
  const file = await getFile(id);
  if (!file) return notFound();
  const body = await request.json().catch(() => null);
  const update = parseFileUpdate(body);
  if (!update) return NextResponse.json({ error: "Invalid update" }, { status: 400 });

  try {
    if ("participantId" in update) {
      // Validate against the current record, then change only that field so
      // a processing run finishing meanwhile is never overwritten.
      applyFileUpdate(file, update, (await getParticipants()).map((p) => p.id));
      const updated = await setFileParticipant(id, update.participantId);
      if (updated) await clearAnalysis();
      return updated ? NextResponse.json({ file: updated }) : notFound();
    }

    // Roles, edits and review only exist once processing has finished.
    if (file.status !== "ready") {
      return NextResponse.json({ error: "This file is still processing" }, { status: 409 });
    }
    const next = applyFileUpdate(file, update, []);
    const updated = await updateFileFields(id, {
      speakerRoles: next.speakerRoles,
      segments: next.segments,
      reviewed: next.reviewed,
    });
    if (updated) await clearAnalysis();
    return updated ? NextResponse.json({ file: updated }) : notFound();
  } catch (error) {
    if (error instanceof UpdateError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/files/[id]">) {
  const { id } = await ctx.params;
  const file = await getFile(id);
  if (!file) return NextResponse.json({ deleted: true });
  await deleteBlobs([file.blobPathname]);
  await deleteFile(id);
  await clearAnalysis();
  return NextResponse.json({ deleted: true });
}
