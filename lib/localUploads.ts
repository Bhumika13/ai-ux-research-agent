import { createReadStream } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm, stat, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { tmpdir } from "node:os";

const LOCAL_UPLOAD_DIR = path.join(process.cwd(), ".local-uploads");
const LOCAL_PATH_PATTERN = /^local\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\.[a-z0-9]+)?$/i;

function localFilePath(pathname: string): string | null {
  const match = pathname.match(LOCAL_PATH_PATTERN);
  return match ? path.join(LOCAL_UPLOAD_DIR, `${match[1]}${match[2] ?? ""}`) : null;
}

export async function saveLocalUpload(file: File): Promise<string> {
  const extension = path.extname(file.name).toLowerCase();
  const pathname = `local/${randomUUID()}${extension}`;
  const destination = localFilePath(pathname);
  if (!destination) throw new Error("Could not create a local upload path");

  await mkdir(LOCAL_UPLOAD_DIR, { recursive: true });
  await writeFile(destination, Buffer.from(await file.arrayBuffer()), { flag: "wx" });
  return pathname;
}

export async function localUploadSize(pathname: string): Promise<number | null> {
  const filename = localFilePath(pathname);
  if (!filename) return null;
  try {
    return (await stat(filename)).size;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

export async function copyLocalUploadToTemp(pathname: string): Promise<string | null> {
  const filename = localFilePath(pathname);
  if (!filename) return null;
  const dir = await mkdtemp(path.join(tmpdir(), "research-"));
  const local = path.join(dir, `upload${path.extname(filename)}`);
  try {
    await copyFile(filename, local);
    return local;
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new Error("The uploaded file could not be found in local storage");
    }
    throw error;
  }
}

export async function deleteLocalUpload(pathname: string): Promise<boolean> {
  const filename = localFilePath(pathname);
  if (!filename) return false;
  try {
    await unlink(filename);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  return true;
}

export async function openLocalUpload(pathname: string, range: string | null): Promise<Response | null> {
  const filename = localFilePath(pathname);
  if (!filename) return null;

  let size: number;
  try {
    size = (await stat(filename)).size;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return new Response(null, { status: 404 });
    }
    throw error;
  }

  let start = 0;
  let end = size - 1;
  let status = 200;
  if (range) {
    const match = range.match(/^bytes=(\d*)-(\d*)$/);
    if (!match || (!match[1] && !match[2]) || size === 0) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    if (match[1]) {
      start = Number(match[1]);
      end = match[2] ? Number(match[2]) : size - 1;
    } else {
      const suffixLength = Number(match[2]);
      start = Math.max(0, size - suffixLength);
    }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    end = Math.min(end, size - 1);
    status = 206;
  }

  const stream = size === 0
    ? null
    : createReadStream(filename, { start, end });
  const iterator = stream?.[Symbol.asyncIterator]();
  const body = stream
    ? new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
          if (!iterator) {
            controller.close();
            return;
          }
          const result = await iterator.next();
            if (result.done) controller.close();
            else controller.enqueue(new Uint8Array(result.value));
          } catch (error) {
            controller.error(error);
          }
        },
        cancel() {
          stream.destroy();
        },
      })
    : null;
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Content-Length": String(size === 0 ? 0 : end - start + 1),
  });
  if (status === 206) headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  return new Response(body, { status, headers });
}

export function isLocalUploadPathname(pathname: string): boolean {
  return pathname.startsWith("local/");
}
