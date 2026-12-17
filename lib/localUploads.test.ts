import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  copyLocalUploadToTemp,
  deleteLocalUpload,
  localUploadSize,
  openLocalUpload,
  saveLocalUpload,
} from "./localUploads";

describe("local uploads", () => {
  it("stores, reads ranges from, copies, and deletes an upload", async () => {
    const file = new File(["abcdef"], "session.csv", { type: "text/csv" });
    const pathname = await saveLocalUpload(file);
    let tempFile: string | null = null;
    try {
      expect(await localUploadSize(pathname)).toBe(6);

      const response = await openLocalUpload(pathname, "bytes=1-3");
      expect(response?.status).toBe(206);
      expect(response?.headers.get("content-range")).toBe("bytes 1-3/6");
      expect(await response?.text()).toBe("bcd");

      tempFile = await copyLocalUploadToTemp(pathname);
      expect(tempFile && await readFile(tempFile, "utf8")).toBe("abcdef");
    } finally {
      if (tempFile) await rm(path.dirname(tempFile), { recursive: true, force: true });
      await deleteLocalUpload(pathname);
    }

    expect(await localUploadSize(pathname)).toBeNull();
  });
});
