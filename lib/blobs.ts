import { createWriteStream } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { BlobNotFoundError, del, get, head } from "@vercel/blob";
import { BLOB_ACCESS } from "./blobAccess";
import {
  copyLocalUploadToTemp,
  deleteLocalUpload,
  isLocalUploadPathname,
  localUploadSize,
  openLocalUpload,
} from "./localUploads";

export async function downloadBlob(pathname: string): Promise<string> {
  if (isLocalUploadPathname(pathname)) {
    const local = await copyLocalUploadToTemp(pathname);
    if (!local) throw new Error("The uploaded file could not be found in local storage");
    return local;
  }
  const result = await get(pathname, { access: BLOB_ACCESS });
  if (!result || result.statusCode !== 200) throw new Error("The uploaded file could not be found in storage");
  const dir = await mkdtemp(path.join(tmpdir(), "research-"));
  const local = path.join(dir, path.basename(pathname));
  await pipeline(Readable.fromWeb(result.stream as WebReadableStream), createWriteStream(local));
  return local;
}

export function openBlob(pathname: string, range: string | null) {
  return get(pathname, { access: BLOB_ACCESS, ...(range ? { headers: { Range: range } } : {}) });
}

export function openLocalBlob(pathname: string, range: string | null): Promise<Response | null> {
  return openLocalUpload(pathname, range);
}

// Confirms an upload exists before a record points at it. head() goes through
// the Blob API with the store token, so it works for private blobs without an
// access option (its type takes none). Returns null when the blob is missing.
export async function headBlob(pathname: string): Promise<{ size: number } | null> {
  if (isLocalUploadPathname(pathname)) {
    const size = await localUploadSize(pathname);
    return size === null ? null : { size };
  }
  try {
    const result = await head(pathname);
    return { size: result.size };
  } catch (error) {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  }
}

// Best effort: a failed blob delete is logged but never blocks removing the
// file's record.
export async function deleteBlobs(pathnames: (string | null)[]): Promise<void> {
  const list = pathnames.filter((p): p is string => Boolean(p));
  if (list.length === 0) return;

  const local = list.filter(isLocalUploadPathname);
  const remote = list.filter((pathname) => !isLocalUploadPathname(pathname));
  for (const pathname of local) {
    try {
      await deleteLocalUpload(pathname);
    } catch (error) {
      console.error("Local upload delete failed", error);
    }
  }
  if (remote.length > 0) {
    try {
      await del(remote);
    } catch (error) {
      console.error("Blob delete failed", error);
    }
  }
}
