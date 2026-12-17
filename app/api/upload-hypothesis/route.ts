import { NextResponse } from "next/server";
import mammoth from "mammoth";
import { setHypothesisTasks } from "@/lib/store";
import {
  extractHypothesisTasksFromText,
  extractHypothesisTasksFromImage,
} from "@/lib/openai";

export const runtime = "nodejs";

const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png"];

export async function POST(request: Request) {
  const formData = await request.formData();
  const file = formData.get("file") as File | null;

  if (!file) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  const filename = file.name.toLowerCase();

  try {
    let tasks;
    if (IMAGE_EXTENSIONS.some((ext) => filename.endsWith(ext))) {
      const buffer = Buffer.from(await file.arrayBuffer());
      const base64 = buffer.toString("base64");
      const mimeType = file.type || "image/jpeg";
      tasks = await extractHypothesisTasksFromImage(base64, mimeType);
    } else if (filename.endsWith(".docx")) {
      const buffer = Buffer.from(await file.arrayBuffer());
      const { value: text } = await mammoth.extractRawText({ buffer });
      tasks = await extractHypothesisTasksFromText(text);
    } else {
      const text = await file.text();
      tasks = await extractHypothesisTasksFromText(text);
    }

    await setHypothesisTasks(tasks);
    return NextResponse.json({ tasks });
  } catch (error) {
    console.error("Hypothesis task extraction failed", error);
    return NextResponse.json(
      { error: `Could not extract tasks from "${file.name}"` },
      { status: 502 },
    );
  }
}
