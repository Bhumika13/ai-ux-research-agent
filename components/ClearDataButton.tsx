"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function ClearDataButton() {
  const router = useRouter();
  const [clearing, setClearing] = useState(false);

  async function handleClear() {
    const confirmed = window.confirm(
      "Clear all uploaded research, analysis, and chat history? This can't be undone.",
    );
    if (!confirmed) return;

    setClearing(true);
    try {
      await fetch("/api/clear", { method: "POST" });
      router.refresh();
    } finally {
      setClearing(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleClear}
      disabled={clearing}
      className="text-sm font-medium text-navy-300 hover:text-orange disabled:cursor-not-allowed disabled:text-navy-300/50"
    >
      {clearing ? "Clearing..." : "Clear research data"}
    </button>
  );
}
