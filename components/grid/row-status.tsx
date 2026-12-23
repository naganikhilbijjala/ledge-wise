"use client";

import { AlertCircle, Check, Loader2, Trash2 } from "lucide-react";
import type { RowStatus } from "./use-sheet";

/** Small trailing cell: saving / saved / error, and a delete button. */
export function RowStatusCell({ status, canDelete, onDelete }: { status?: RowStatus; canDelete: boolean; onDelete: () => void }) {
  return (
    <span className="flex items-center justify-center gap-1">
      {status?.state === "saving" && <Loader2 size={13} className="animate-spin text-gray-400" />}
      {status?.state === "saved" && <Check size={13} className="text-green-600" />}
      {status?.state === "dirty" && <span title="Not saved yet - move to another row to save" className="h-2 w-2 rounded-full bg-amber-500" />}
      {status?.state === "error" && (
        <span title={status.message}>
          <AlertCircle size={13} className="text-red-600" />
        </span>
      )}
      {canDelete && status?.state !== "saving" && (
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onDelete}
          className="text-gray-300 hover:text-red-600"
          title="Delete this row"
          tabIndex={-1}
        >
          <Trash2 size={13} />
        </button>
      )}
    </span>
  );
}
