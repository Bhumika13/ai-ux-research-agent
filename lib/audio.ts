import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import OpenAI from "openai";
import { firstChunkSpeakerNames, mergeChunks, pickReferenceClips, type ChunkTranscript } from "./chunks";
import { getAzureOpenAITranscriptionConfig, transcribeDiarizedAudio as transcribeAzureDiarizedAudio } from "./azureOpenAI";
import { getAIProvider, getOpenAIConfig, transcribeOpenAIAudio } from "./aiProvider";
import { mapLimit } from "./limit";
import { ProcessingError } from "./processingError";
import type { Segment } from "./types";

export const MAX_AUDIO_SECONDS = 90 * 60;
export const CHUNK_SECONDS = 120;
const CHUNK_CONCURRENCY = 40;
const run = promisify(execFile);

async function transcribeDiarizedAudio(
  filePath: string,
  known?: { names: string[]; references: string[] },
) {
  if (getAIProvider() === "openai") return transcribeOpenAIAudio(filePath, known);
  return transcribeAzureDiarizedAudio(filePath, known);
}

export function assertSupportedDuration(seconds: number): void {
  if (seconds > MAX_AUDIO_SECONDS) {
    throw new ProcessingError("Recordings longer than 90 minutes aren't supported yet — split the file and upload the parts");
  }
}

export function parseDurationSec(ffmpegOutput: string): number | null {
  const m = ffmpegOutput.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

function ffmpeg(): string {
  if (!ffmpegPath) throw new ProcessingError("Audio processing is unavailable because ffmpeg is not installed");
  return ffmpegPath;
}

function stderrFrom(error: unknown): string {
  return error && typeof error === "object" && "stderr" in error && typeof error.stderr === "string"
    ? error.stderr
    : "";
}

async function probeDuration(filePath: string): Promise<number> {
  try {
    await run(ffmpeg(), ["-hide_banner", "-i", filePath]);
  } catch (error) {
    const duration = parseDurationSec(stderrFrom(error));
    if (duration !== null && Number.isFinite(duration) && duration > 0) {
      assertSupportedDuration(duration);
      return duration;
    }
    throw new ProcessingError("Could not read the audio duration or decode this recording");
  }
  throw new ProcessingError("Could not read the audio duration");
}

async function splitIntoChunks(input: string, dir: string): Promise<string[]> {
  await run(
    ffmpeg(),
    [
      "-hide_banner", "-y", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k",
      "-f", "segment", "-segment_time", String(CHUNK_SECONDS), "-reset_timestamps", "1",
      path.join(dir, "chunk%03d.mp3"),
    ],
    { maxBuffer: 10 * 1024 * 1024 },
  );
  return (await readdir(dir))
    .filter((name) => /^chunk\d+\.mp3$/.test(name))
    .sort()
    .map((name) => path.join(dir, name));
}

async function cutReference(input: string, start: number, duration: number, output: string): Promise<string> {
  await run(ffmpeg(), [
    "-hide_banner", "-y", "-ss", String(start), "-t", String(duration), "-i", input,
    "-ac", "1", "-b:a", "32k", output,
  ]);
  return `data:audio/mpeg;base64,${(await readFile(output)).toString("base64")}`;
}

function isSpeakerReferenceRejection(error: unknown): boolean {
  return error instanceof OpenAI.APIError
    && error.status === 400
    && /known_speaker_(?:names|references)|speaker reference/i.test(error.message);
}

export async function transcribeAudioFile(
  localPath: string,
): Promise<{ durationSec: number; segments: Segment[] }> {
  if (getAIProvider() === "openai") getOpenAIConfig();
  else getAzureOpenAITranscriptionConfig();
  const durationSec = await probeDuration(localPath);
  const dir = await mkdtemp(path.join(tmpdir(), "audio-chunks-"));
  try {
    const chunkPaths = await splitIntoChunks(localPath, dir);
    if (chunkPaths.length === 0) throw new ProcessingError("No audio chunks could be created from this recording");

    const chunkDurations = await Promise.all(chunkPaths.map(probeDuration));
    const offsets = chunkDurations.map((_, index) =>
      chunkDurations.slice(0, index).reduce((total, seconds) => total + seconds, 0),
    );

    const firstSegments = await transcribeDiarizedAudio(chunkPaths[0]);
    const clips = pickReferenceClips(firstSegments, firstChunkSpeakerNames(firstSegments));
    const references = await Promise.all(
      clips.map((clip, index) =>
        cutReference(chunkPaths[0], clip.start, clip.duration, path.join(dir, `reference${index}.mp3`)),
      ),
    );
    const known = clips.length > 0 ? { names: clips.map((clip) => clip.name), references } : undefined;

    const remainingChunks = await mapLimit(
      chunkPaths.slice(1),
      CHUNK_CONCURRENCY,
      async (chunkPath, offsetIndex): Promise<ChunkTranscript> => {
        const index = offsetIndex + 1;
        let segments: ChunkTranscript["segments"];
        try {
          segments = await transcribeDiarizedAudio(chunkPath, known);
        } catch (error) {
          if (!known || !isSpeakerReferenceRejection(error)) throw error;
          console.warn("Transcription rejected speaker references; retrying this chunk without them");
          segments = await transcribeDiarizedAudio(chunkPath);
        }
        return { index, offsetSec: offsets[index], segments };
      },
    );

    return {
      durationSec,
      segments: mergeChunks([
        { index: 0, offsetSec: 0, segments: firstSegments },
        ...remainingChunks,
      ]),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
