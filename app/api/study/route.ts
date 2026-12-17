import { NextResponse } from "next/server";
import { getStudySetup, setStudySetup } from "@/lib/store";
import { EMPTY_STUDY, normalizeStudySetup } from "@/lib/study";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ study: (await getStudySetup()) ?? EMPTY_STUDY });
}

export async function PUT(request: Request) {
  const study = normalizeStudySetup(await request.json().catch(() => null));
  await setStudySetup(study);
  return NextResponse.json({ study });
}
