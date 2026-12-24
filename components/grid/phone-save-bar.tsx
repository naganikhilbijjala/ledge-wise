"use client";

/**
 * On phones and tablets: Cancel / Next / Save for the row being typed in. iPhone number keyboards
 * have no Enter key and tapping outside does not always close a box, so saving needs a button.
 * It sits just above the on-screen keyboard (which covers anything at the bottom of the page).
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { RowStatus } from "./use-sheet";

/** How much of the bottom of the page the keyboard covers. */
function useKeyboardHeight(): number {
  const [h, setH] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const f = () => setH(vv.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    f();
    vv.addEventListener("resize", f);
    vv.addEventListener("scroll", f);
    return () => {
      vv.removeEventListener("resize", f);
      vv.removeEventListener("scroll", f);
    };
  }, []);
  return h;
}

export function PhoneSaveBar({
  editing,
  status,
  message,
  onCancel,
  onNext,
  onSave,
}: {
  editing: boolean;
  status?: RowStatus;
  message: string | null;
  onCancel: () => void;
  onNext: () => void;
  onSave: () => void;
}) {
  const bottom = useKeyboardHeight();
  const saving = status?.state === "saving";
  const problem = message ?? status?.message;
  return createPortal(
    <div
      role="toolbar"
      aria-label="Save this row"
      className="no-print fixed inset-x-0 z-40 flex min-h-14 items-center gap-2 border-t border-gray-300 bg-white px-3 py-2 text-sm shadow-lg"
      style={{ bottom }}
      onMouseDown={(ev) => ev.preventDefault()} // keep the box open (and the keyboard up) while tapping here
    >
      {editing && (
        <button type="button" onClick={onCancel} aria-label="Cancel this box" className="-ml-1 p-2 text-gray-500">
          <X size={18} />
        </button>
      )}
      <span role="status" className={cn("min-w-0 flex-1 text-xs leading-tight", problem ? "text-red-700" : "text-gray-500")}>
        {saving ? "Saving..." : problem ?? "Not saved yet"}
      </span>
      <button type="button" onClick={onNext} className="h-10 shrink-0 rounded border border-gray-300 px-4 font-medium text-gray-700">
        Next
      </button>
      <button
        type="button"
        onClick={onSave}
        disabled={saving}
        className="flex h-10 shrink-0 items-center gap-1.5 rounded bg-amber-500 px-4 font-medium text-white disabled:opacity-60"
      >
        {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Save
      </button>
    </div>,
    document.body, // outside the sheet: tapping it must not count as leaving the row
  );
}
