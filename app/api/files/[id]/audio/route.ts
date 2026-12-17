import { NextResponse } from "next/server";
import { openBlob, openLocalBlob } from "@/lib/blobs";
import { audioContentTypeFor } from "@/lib/fileKinds";
import { getFile } from "@/lib/store";

export const runtime = "nodejs";

// Streams the original recording for the review player so a private blob
// never needs a public URL. Range requests are passed through for seeking.
// The content type comes from the file's extension, never from the blob.
export async function GET(request: Request, ctx: RouteContext<"/api/files/[id]/audio">) {
  const { id } = await ctx.params;
  const file = await getFile(id);
  const contentType = file ? audioContentTypeFor(file.filename) : null;
  if (!file?.blobPathname || file.kind !== "audio" || !contentType) {
    return NextResponse.json({ error: "Recording not found" }, { status: 404 });
  }
  const range = request.headers.get("range");
  const local = await openLocalBlob(file.blobPathname, range);
  if (local) {
    local.headers.set("Content-Type", contentType);
    local.headers.set("X-Content-Type-Options", "nosniff");
    local.headers.set("Cache-Control", "private, no-store");
    return local;
  }
  const blob = await openBlob(file.blobPathname, range);
  if (!blob || blob.statusCode !== 200) return NextResponse.json({ error: "Recording not found" }, { status: 404 });

  const headers = new Headers({
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  });
  const contentRange = blob.headers.get("content-range");
  const length = blob.headers.get("content-length");
  if (length) headers.set("Content-Length", length);
  if (contentRange) {
    headers.set("Content-Range", contentRange);
    headers.set("Accept-Ranges", "bytes");
  }
  return new Response(blob.stream, { status: contentRange ? 206 : 200, headers });
}
