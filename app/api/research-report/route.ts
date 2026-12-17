import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { loadParticipantsAndFiles } from "@/lib/participants";

export const runtime = "nodejs";

export async function GET() {
  const { files } = await loadParticipantsAndFiles();
  const reportWorkbookUploaded = files.some(
    (file) => file.filename.toLowerCase() === "sdis nsg_ ut1 notetaking scrab.xlsx",
  );
  if (!reportWorkbookUploaded) {
    return NextResponse.json({ error: "The report's source workbook is not uploaded" }, { status: 404 });
  }

  const reportPath = path.join(process.cwd(), "output", "sdis-usability-research-report.md");
  const report = await readFile(reportPath);
  return new NextResponse(new Uint8Array(report), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": 'attachment; filename="sdis-usability-research-report.md"',
      "Cache-Control": "no-store",
    },
  });
}
