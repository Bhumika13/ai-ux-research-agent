"use client";

import { useState } from "react";

interface DownloadInsightsPdfButtonProps {
  targetId?: string;
  filename?: string;
}

function normalizeModernColors(clonedDocument: Document) {
  const colorContext = clonedDocument.createElement("canvas").getContext("2d");
  const view = clonedDocument.defaultView;
  const modernColor = /\b(?:lab|lch|oklab|oklch|color)\([^)]*\)/gi;
  if (!colorContext || !view) {
    throw new Error("Could not prepare report colors for PDF export");
  }

  const elements = clonedDocument.querySelectorAll<HTMLElement>("#insights-report, #insights-report *");
  for (const element of elements) {
    const computed = view.getComputedStyle(element);
    for (let index = 0; index < computed.length; index += 1) {
      const property = computed[index];
      const value = computed.getPropertyValue(property);
      if (!modernColor.test(value)) continue;
      modernColor.lastIndex = 0;
      const normalized = value.replace(modernColor, (color) => {
        if (!view.CSS.supports("color", color)) {
          throw new Error(`Could not normalize report color: ${color}`);
        }
        colorContext.clearRect(0, 0, 1, 1);
        colorContext.fillStyle = "#000000";
        colorContext.fillStyle = color;
        colorContext.fillRect(0, 0, 1, 1);
        const [red, green, blue, alpha] = colorContext.getImageData(0, 0, 1, 1).data;
        return `rgba(${red}, ${green}, ${blue}, ${alpha / 255})`;
      });
      modernColor.lastIndex = 0;
      element.style.setProperty(property, normalized, "important");
    }
  }
}

export function DownloadInsightsPdfButton({
  targetId = "insights-report",
  filename = "research-insights-report.pdf",
}: DownloadInsightsPdfButtonProps) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function downloadPdf() {
    const report = document.getElementById(targetId);
    if (!report) {
      setError("Could not find the report to download. Reload the page and try again.");
      return;
    }

    setError(null);
    setIsGenerating(true);
    try {
      const { default: html2pdf } = await import("html2pdf.js");
      await html2pdf()
        .set({
          filename,
          margin: 12,
          image: { type: "jpeg", quality: 0.98 },
          html2canvas: {
            scale: 2,
            useCORS: true,
            ignoreElements: (element: Element) =>
              element.classList.contains("report-actions") ||
              element.tagName === "BUTTON",
            onclone: normalizeModernColors,
          },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        })
        .from(report)
        .save();
    } catch (downloadError) {
      console.error("Could not download PDF report", downloadError);
      setError("Could not create the PDF report. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={downloadPdf}
        disabled={isGenerating}
        className="inline-flex items-center justify-center rounded-lg bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark disabled:cursor-wait disabled:opacity-60"
      >
        {isGenerating ? "Creating PDF..." : "Download PDF report"}
      </button>
      {error && <span role="alert" className="text-xs text-orange">{error}</span>}
    </span>
  );
}
