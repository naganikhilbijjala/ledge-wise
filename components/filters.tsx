"use client";

import { Printer } from "lucide-react";

/** A GET form whose selects/dates submit as soon as they change - no "Go" button needed. */
export function AutoForm({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <form
      className={className ?? "flex flex-wrap items-center gap-2 text-sm"}
      onChange={(e) => {
        const t = e.target as HTMLElement;
        if (t.dataset.noauto !== undefined) return;
        if (t.tagName === "SELECT" || (t as HTMLInputElement).type === "date" || (t as HTMLInputElement).type === "checkbox")
          (e.currentTarget as HTMLFormElement).requestSubmit();
      }}
    >
      {children}
    </form>
  );
}

export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="flex items-center gap-1 rounded border border-gray-300 bg-white px-2 py-1 text-sm hover:bg-gray-50"
    >
      <Printer size={14} /> Print
    </button>
  );
}
