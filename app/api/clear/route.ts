import { NextResponse } from "next/server";
import { deleteBlobs } from "@/lib/blobs";
import { clearAll, listFiles } from "@/lib/store";

export const runtime = "nodejs";

export async function POST() {
  await deleteBlobs((await listFiles()).map((f) => f.blobPathname));
  await clearAll();
  return NextResponse.json({ cleared: true });
}
