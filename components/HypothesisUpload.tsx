"use client";

import { useState } from "react";

export function HypothesisUpload() {
  const [status, setStatus] = useState<"idle" | "uploading" | "done" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function handleFileSelected(
    fileList: FileList | null,
    input: HTMLInputElement,
  ) {
    const file = fileList?.[0];
    if (!file) return;

    setStatus("uploading");
    setMessage(null);

    const formData = new FormData();
    formData.append("file", file);

    try {
      const response = await fetch("/api/upload-hypothesis", {
        method: "POST",
        body: formData,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Upload failed");
      setStatus("done");
      setMessage(`Extracted ${body.tasks.length} tasks.`);
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : "Upload failed");
    } finally {
      input.value = "";
    }
  }

  return (
    <div className="rounded-xl border border-navy-950/5 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-navy-950">Hypothesis / task doc</p>
      <p className="mt-1 text-xs text-navy-600">
        .txt, .csv, .docx, or a photo of a written task list. Optional.
      </p>
      <label
        htmlFor="hypothesis-input"
        className="mt-3 inline-flex cursor-pointer items-center justify-center rounded-lg border border-navy-950/10 px-3 py-1.5 text-xs font-medium text-navy-950 hover:border-blue"
      >
        {status === "uploading" ? "Extracting tasks..." : "Choose file"}
        <input
          id="hypothesis-input"
          type="file"
          accept=".txt,.csv,.docx,.jpg,.jpeg,.png"
          className="hidden"
          onChange={(e) => handleFileSelected(e.target.files, e.target)}
        />
      </label>
      {message && (
        <p className={`mt-2 text-xs ${status === "error" ? "text-orange" : "text-navy-600"}`}>
          {message}
        </p>
      )}
    </div>
  );
}
