"use client";

/**
 * Undo / Redo, like a spreadsheet: Ctrl+Z / Ctrl+Y (Cmd on a Mac) anywhere, the buttons in the
 * menu, and a note after every save with an Undo button. Unsaved typing in a sheet row is taken
 * back first; after that, your saved changes, newest first.
 */
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Redo2, Undo2, X } from "lucide-react";
import { redoLast, undoLast } from "@/lib/books/actions";
import { NOT_SAVED_EVENT, savesSettled, tryLocalUndo } from "@/components/grid/local-undo";
import type { UndoState } from "@/lib/books/undo";
import { cn } from "@/lib/utils";

type Note = { text: string; tone: "ok" | "error"; offer?: "undo" | "redo" };

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

export function UndoButtons({ state, collapsed }: { state: UndoState; collapsed: boolean }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const busyRef = useRef(false);
  const own = useRef(false); // the next new "last change" is our own undo/redo, not a save
  const lastId = useRef(state.undo?.id ?? null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = useCallback((n: Note | null, ms = 7000) => {
    clearTimeout(timer.current);
    setNote(n);
    if (n) timer.current = setTimeout(() => setNote(null), ms);
  }, []);

  // A new change of yours arrived (a save): offer to undo it.
  useEffect(() => {
    const id = state.undo?.id ?? null;
    if (id === lastId.current) return;
    lastId.current = id;
    if (own.current) {
      own.current = false;
      return;
    }
    if (state.undo && !state.undo.label.startsWith("Redid")) show({ text: `Saved: ${state.undo.label}`, tone: "ok", offer: "undo" });
  }, [state.undo, show]);

  // A sheet row that could not be saved after you had already left its page.
  useEffect(() => {
    const h = (ev: Event) => show({ text: `Your last row was NOT saved: ${(ev as CustomEvent<string>).detail}`, tone: "error" }, 15000);
    window.addEventListener(NOT_SAVED_EVENT, h);
    return () => window.removeEventListener(NOT_SAVED_EVENT, h);
  }, [show]);

  const go = useCallback(
    async (what: "undo" | "redo") => {
      if (busyRef.current) return;
      if (what === "undo" && tryLocalUndo()) {
        show({ text: "Took back your last edit (not saved yet)", tone: "ok" }, 3000);
        return;
      }
      busyRef.current = true;
      setBusy(true);
      try {
        await savesSettled();
        const res = await (what === "undo" ? undoLast() : redoLast());
        if (!res.ok) show({ text: res.error, tone: "error" }, 10000);
        else if (!res.data.what) show({ text: what === "undo" ? "Nothing to undo" : "Nothing to redo", tone: "ok" }, 2500);
        else {
          own.current = true;
          show({ text: `${what === "undo" ? "Undid" : "Redid"}: ${res.data.what}`, tone: "ok", offer: what === "undo" ? "redo" : "undo" });
          startTransition(() => router.refresh());
        }
      } catch {
        show({ text: "Could not reach the server", tone: "error" });
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [router, show],
  );

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
      const k = ev.key.toLowerCase();
      const redo = k === "y" || (k === "z" && ev.shiftKey);
      if (k !== "z" && k !== "y") return;
      if (typing(ev.target)) return; // inside a text box: the browser's own undo of the typing
      ev.preventDefault();
      void go(redo ? "redo" : "undo");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const btn = "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <>
      <div className={cn("flex gap-1", collapsed && "md:flex-col")}>
        <button
          className={btn}
          disabled={busy || !state.undo}
          onClick={() => void go("undo")}
          title={state.undo ? `Undo: ${state.undo.label} (Ctrl+Z)` : "Nothing to undo"}
        >
          <Undo2 size={16} className="shrink-0" />
          <span className={cn(collapsed && "md:hidden")}>Undo</span>
        </button>
        <button
          className={btn}
          disabled={busy || !state.redo}
          onClick={() => void go("redo")}
          title={state.redo ? `Redo: ${state.redo.label} (Ctrl+Y)` : "Nothing to redo"}
        >
          <Redo2 size={16} className="shrink-0" />
          <span className={cn(collapsed && "md:hidden")}>Redo</span>
        </button>
      </div>
      {note &&
        createPortal(
        <div
          role="status"
          className={cn(
            "no-print fixed bottom-4 left-1/2 z-50 flex w-max max-w-[90vw] max-md:bottom-20 -translate-x-1/2 items-center gap-3 rounded-lg px-4 py-2.5 text-sm shadow-lg",
            note.tone === "error" ? "bg-red-700 text-white" : "bg-gray-900 text-white",
          )}
        >
          <span className={cn("min-w-0", note.tone === "ok" && "truncate")}>{note.text}</span>
          {note.offer && (
            <button
              className="shrink-0 font-semibold text-amber-300 hover:text-amber-200"
              onClick={() => void go(note.offer!)}
              disabled={busy}
            >
              {note.offer === "undo" ? "Undo" : "Redo"}
              <span className="ml-1 hidden font-normal text-gray-400 sm:inline">{note.offer === "undo" ? "Ctrl+Z" : "Ctrl+Y"}</span>
            </button>
          )}
          <button className="shrink-0 text-gray-400 hover:text-white" onClick={() => show(null)} aria-label="Close">
            <X size={15} />
          </button>
        </div>,
          document.body, // not inside the side menu: it is moved with a transform, which traps fixed boxes
        )}
    </>
  );
}
