"use client";

/**
 * Phones have little room above a sheet, so the sheet gets the screen:
 *  - <Fold label="Owed 4,96,26,372 · ..."> - summary boxes become one line; tap to open them.
 *  - <MoreText> - help text shows one line; tap to read the rest.
 * On a computer (md and up) both show everything, as before.
 */
import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";

export function Fold({ label, children, className }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="no-print flex w-full items-center gap-2 rounded border border-gray-200 bg-white px-3 py-2 text-left text-sm md:hidden"
      >
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {open ? <ChevronUp size={16} className="shrink-0 text-gray-500" /> : <ChevronDown size={16} className="shrink-0 text-gray-500" />}
      </button>
      <div className={cn(open ? "mt-2 block" : "hidden", "md:mt-0 md:block")}>{children}</div>
    </div>
  );
}

export function MoreText({ children, className }: { children: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cn("relative", className)} onClick={() => setOpen((o) => !o)}>
      <div className={cn(!open && "max-md:line-clamp-1 max-md:pr-10")}>{children}</div>
      {!open && <span className="absolute bottom-0 right-0 bg-inherit pl-1 text-xs font-medium text-amber-700 md:hidden">more</span>}
    </div>
  );
}
