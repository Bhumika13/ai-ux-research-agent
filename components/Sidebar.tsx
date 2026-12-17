"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  HomeIcon,
  UploadIcon,
  SparkleIcon,
  ChartIcon,
  ChatIcon,
} from "./icons";

const STEPS = [
  { href: "/", label: "Dashboard", icon: HomeIcon },
  { href: "/upload", label: "Upload", icon: UploadIcon },
  { href: "/analysis", label: "Analysis", icon: SparkleIcon },
  { href: "/insights", label: "Insights", icon: ChartIcon },
  { href: "/ask", label: "Ask Agent", icon: ChatIcon },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const checkedInitialNavigation = useRef(false);

  useEffect(() => {
    if (checkedInitialNavigation.current) return;
    checkedInitialNavigation.current = true;
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type === "reload" && pathname !== "/") {
      router.replace("/");
    }
  }, [pathname, router]);

  return (
    <aside className="flex w-60 shrink-0 flex-col bg-navy-950 px-4 py-6">
      <div className="flex items-center gap-2 px-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange text-sm font-bold text-navy-950">
          R
        </span>
        <span className="text-sm font-semibold tracking-tight text-white">
          Research Agent
        </span>
      </div>

      <nav className="mt-8 flex flex-col gap-1">
        {STEPS.map((step) => {
          const active = pathname === step.href;
          const Icon = step.icon;
          return (
            <Link
              key={step.href}
              href={step.href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-navy-800 text-white"
                  : "text-navy-300 hover:bg-navy-800/60 hover:text-white"
              }`}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              {step.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
