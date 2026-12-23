"use client";

import { useRef, useState } from "react";
import { FormulaBar } from "@/components/grid/formula-bar";

/**
 * Wrap a server-rendered table or panel: clicking any box marked with
 * data-f="how it is worked out" (and data-name="what it is") shows it in a formula bar.
 */
export function FormulaZone({ children, className }: { children: React.ReactNode; className?: string }) {
  const [pick, setPick] = useState<{ name: string; f: string; value: string } | null>(null);
  const last = useRef<HTMLElement | null>(null);
  return (
    <div
      className={className}
      onClick={(e) => {
        const el = (e.target as HTMLElement).closest<HTMLElement>("[data-f]");
        if (!el) return;
        last.current?.classList.remove("outline", "outline-2", "-outline-offset-2", "outline-amber-500");
        el.classList.add("outline", "outline-2", "-outline-offset-2", "outline-amber-500");
        last.current = el;
        setPick({ name: el.dataset.name ?? "", f: el.dataset.f ?? "", value: el.innerText });
      }}
    >
      <FormulaBar name={pick?.name ?? ""} formula={pick?.f} value={pick?.value} />
      {children}
    </div>
  );
}
