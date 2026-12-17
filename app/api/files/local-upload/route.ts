import { NextResponse } from "next/server";
import { fileKindFor, MAX_UPLOAD_BYTES } from "@/lib/fileKinds";
import { saveLocalUpload } from "@/lib/localUploads";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: "Local uploads are disabled when Blob storage is configured" }, { status: 409 });
  }

  const formData = await request.formData();
  const value = formData.get("file");
  if (!(value instanceof File)) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }
  if (!fileKindFor(value.name)) {
    return NextResponse.json({ error: `Unsupported file type: ${value.name}` }, { status: 400 });
  }
  if (value.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "File exceeds the 500 MB upload limit" }, { status: 413 });
  }

  const blobPathname = await saveLocalUpload(value);
  return NextResponse.json({ blobPathname }, { status: 201 });
}
