"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Blocker } from "@/lib/readiness";

export function ReadinessChecklist({ blockers }: { blockers: Blocker[] }) {
  const router = useRouter();
  return (
    <div>
      <h2 className="text-sm font-bold text-navy-950">Ready to analyse</h2>
      {blockers.length === 0 ? (
        <p className="mt-2 text-sm text-green-600">&#10003; Everything is in place.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {blockers.map((b) => (
            <li key={`${b.href}-${b.message}`} className="text-sm text-navy-950">
              <span className="mr-2 text-orange">•</span>
              <Link href={b.href} className="hover:underline">{b.message}</Link>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        disabled={blockers.length > 0}
        onClick={() => router.push("/analysis")}
        className="mt-4 inline-flex items-center justify-center rounded-lg bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark disabled:cursor-not-allowed disabled:bg-navy-300"
      >
        Continue to analysis
      </button>
    </div>
  );
}
