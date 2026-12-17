import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { parseSpeakerLines } from "./speakers";
import type { Segment } from "./types";

export async function extractTranscriptSegments(filename: string, data: Buffer): Promise<Segment[]> {
  const text = filename.toLowerCase().endsWith(".docx")
    ? (await mammoth.extractRawText({ buffer: data })).value
    : data.toString("utf8");
  return parseSpeakerLines(text);
}

export async function extractPdfSegments(data: Buffer): Promise<Segment[]> {
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { text } = await extractText(pdf, { mergePages: false });
  return text
    .flatMap((pageText, i) => parseSpeakerLines(pageText, { page: i + 1 }))
    .map((s, i) => ({ ...s, id: `s${i + 1}` }));
}
