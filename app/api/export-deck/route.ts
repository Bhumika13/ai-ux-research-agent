import { NextResponse } from "next/server";
import { buildInsightsDeck } from "@/lib/deck";

export const runtime = "nodejs";

export async function GET() {
  try {
    const buffer = await buildInsightsDeck();
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "Content-Disposition": 'attachment; filename="insights-deck.pptx"',
      },
    });
  } catch (error) {
    console.error("Deck export failed", error);
    const message = error instanceof Error ? error.message : "Deck export failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
