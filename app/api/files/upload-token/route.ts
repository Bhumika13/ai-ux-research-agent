import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { ALLOWED_CONTENT_TYPES, fileKindFor, MAX_UPLOAD_BYTES } from "@/lib/fileKinds";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({
    mode: process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "local",
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as HandleUploadBody;
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!fileKindFor(pathname)) throw new Error(`Unsupported file type: ${pathname}`);
        return {
          allowedContentTypes: ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(json);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Upload refused" }, { status: 400 });
  }
}
