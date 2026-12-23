"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Result } from "@/lib/books/actions";
import { onLocalUndo, trackSave } from "./local-undo";

export interface SheetRow {
  key: string;
  id: string | null;
}

export type RowStatus = { state: "dirty" | "saving" | "error" | "saved"; message?: string };

export type SaveResult<R> = Result<{ id: string; patch?: Partial<R> }>;

interface Options<R extends SheetRow> {
  /** Rows as saved on the server. */
  saved: R[];
  /** A blank row for the bottom of the sheet; `prev` is the row above it. */
  blank: (key: string, prev: R | undefined) => R;
  /** A row that is still completely empty is never saved. */
  isEmpty: (row: R) => boolean;
  save: (row: R) => Promise<SaveResult<R>>;
  remove?: (id: string) => Promise<Result>;
  /** Text shown in the delete confirmation. */
  describe?: (row: R) => string;
}

/**
 * The state behind an editable sheet: unsaved edits, the blank row at the bottom, and saving
 * a row when the cursor leaves it. Row order stays as it was when the page opened (like a
 * spreadsheet) - new rows are added at the bottom until the page is reloaded.
 *
 * Edits are tracked in refs as well as state, because "edit the last cell and leave the row"
 * happens in one keystroke: the save must see the edit even before React re-renders.
 */
export function useSheet<R extends SheetRow>(opts: Options<R>) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const savedById = useMemo(() => new Map(opts.saved.map((r) => [r.id!, r])), [opts.saved]);
  const [order, setOrder] = useState<string[]>(() => opts.saved.map((r) => r.id!));
  const [drafts, setDrafts] = useState<Map<string, R>>(() => new Map());
  const [status, setStatus] = useState<Map<string, RowStatus>>(() => new Map());
  const [newKey, setNewKey] = useState("new-1");
  const counter = useRef(1);
  const latest = useRef(new Map<string, R>()); // newest version of every edited row
  const revs = useRef(new Map<string, number>()); // bumps on every edit
  const dirty = useRef(new Set<string>());
  const inFlight = useRef(new Set<string>());
  // unsaved edits, newest last: what the row was before each one (undefined = as saved)
  const history = useRef<{ key: string; prev: R | undefined }[]>([]);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  // Fresh server data (after a save, or someone else's edit): drop local copies that are saved.
  useEffect(() => {
    setOrder((o) => {
      const have = new Set(o);
      const extra = opts.saved.map((r) => r.id!).filter((id) => !have.has(id));
      const kept = o.filter((id) => savedById.has(id) || dirty.current.has(id) || inFlight.current.has(id));
      return extra.length || kept.length !== o.length ? [...kept, ...extra] : o;
    });
    setDrafts((d) => {
      const next = new Map(d);
      for (const k of d.keys()) {
        if (!k.startsWith("new-") && !dirty.current.has(k) && !inFlight.current.has(k) && savedById.has(k)) {
          next.delete(k);
          latest.current.delete(k);
        }
      }
      return next.size === d.size ? d : next;
    });
  }, [opts.saved, savedById]);

  const rowsNoBlank = useMemo(
    () => order.map((k) => drafts.get(k) ?? savedById.get(k)).filter((r): r is R => !!r),
    [order, drafts, savedById],
  );
  const blankRow = useMemo(
    () => drafts.get(newKey) ?? opts.blank(newKey, rowsNoBlank[rowsNoBlank.length - 1]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drafts, newKey, rowsNoBlank],
  );
  const rows = useMemo(() => [...rowsNoBlank, blankRow], [rowsNoBlank, blankRow]);

  const setRowStatus = (key: string, s: RowStatus | null) =>
    setStatus((m) => {
      const n = new Map(m);
      if (s) n.set(key, s);
      else n.delete(key);
      return n;
    });

  const onChange = useCallback((row: R) => {
    history.current.push({ key: row.key, prev: dirty.current.has(row.key) ? latest.current.get(row.key) : undefined });
    if (history.current.length > 200) history.current.shift();
    latest.current.set(row.key, row);
    revs.current.set(row.key, (revs.current.get(row.key) ?? 0) + 1);
    dirty.current.add(row.key);
    setDrafts((d) => new Map(d).set(row.key, row));
    setRowStatus(row.key, { state: "dirty" });
  }, []);

  // Ctrl+Z on a row that is not saved yet: take back the last edit, box by box.
  useEffect(
    () =>
      onLocalUndo(() => {
        while (history.current.length) {
          const { key, prev } = history.current.pop()!;
          if (!dirty.current.has(key) || inFlight.current.has(key)) {
            // already saved: that is the server's undo now
            history.current = history.current.filter((h) => h.key !== key);
            continue;
          }
          revs.current.set(key, (revs.current.get(key) ?? 0) + 1);
          if (prev) {
            latest.current.set(key, prev);
            setDrafts((d) => new Map(d).set(key, prev));
          } else {
            dirty.current.delete(key);
            latest.current.delete(key);
            setDrafts((d) => {
              const n = new Map(d);
              n.delete(key);
              return n;
            });
            setRowStatus(key, null);
          }
          return true;
        }
        return false;
      }),
    [],
  );

  const saveRow = useCallback(
    async (key: string) => {
      const o = optsRef.current;
      const row = latest.current.get(key);
      if (!row || inFlight.current.has(key)) return;
      if (key.startsWith("new-") && o.isEmpty(row)) return;
      const rev = revs.current.get(key) ?? 0;
      dirty.current.delete(key);
      inFlight.current.add(key);
      setRowStatus(key, { state: "saving" });
      let res: SaveResult<R>;
      try {
        res = await trackSave(o.save(row));
      } catch (e) {
        res = { ok: false, error: e instanceof Error ? e.message : "Could not reach the server" };
      }
      inFlight.current.delete(key);
      if (!res.ok) {
        dirty.current.add(key);
        setRowStatus(key, { state: "error", message: res.error });
        return;
      }
      const id = res.data.id;
      const changedMeanwhile = (revs.current.get(key) ?? 0) !== rev;
      const merged = { ...(latest.current.get(key) ?? row), ...(res.data.patch ?? {}), key: id, id } as R;
      if (key !== id) {
        // a new row got its id: re-file it under the id and start a fresh blank row
        latest.current.delete(key);
        revs.current.set(id, revs.current.get(key) ?? 0);
        revs.current.delete(key);
        if (dirty.current.delete(key)) dirty.current.add(id);
        setOrder((ord) => [...ord.filter((k) => k !== id), id]);
        counter.current++;
        setNewKey(`new-${counter.current}`);
      }
      latest.current.set(id, merged);
      setDrafts((d) => {
        const n = new Map(d);
        n.delete(key);
        n.set(id, merged);
        return n;
      });
      setStatus((m) => {
        const n = new Map(m);
        n.delete(key);
        n.set(id, { state: changedMeanwhile ? "dirty" : "saved" });
        return n;
      });
      if (changedMeanwhile) {
        dirty.current.add(id);
        void saveRowRef.current(id);
      }
      startTransition(() => router.refresh());
    },
    [router],
  );
  const saveRowRef = useRef(saveRow);
  saveRowRef.current = saveRow;

  const onRowLeave = useCallback(
    (row: R | undefined) => {
      if (row && dirty.current.has(row.key)) void saveRow(row.key);
    },
    [saveRow],
  );

  const onDelete = useCallback(
    async (row: R | undefined) => {
      const o = optsRef.current;
      if (!row) return;
      if (!row.id) {
        // discard an unsaved new row
        latest.current.delete(row.key);
        dirty.current.delete(row.key);
        setDrafts((d) => {
          const n = new Map(d);
          n.delete(row.key);
          return n;
        });
        setRowStatus(row.key, null);
        return;
      }
      if (!o.remove) return;
      if (!window.confirm(`Delete ${o.describe?.(row) ?? "this row"}?\n\nChanged your mind? Press Ctrl+Z (or Undo in the menu) to bring it back.`)) return;
      const res = await trackSave(o.remove(row.id));
      if (!res.ok) {
        setRowStatus(row.key, { state: "error", message: res.error });
        return;
      }
      dirty.current.delete(row.key);
      latest.current.delete(row.key);
      setOrder((ord) => ord.filter((k) => k !== row.key));
      setRowStatus(row.key, null);
      startTransition(() => router.refresh());
    },
    [router],
  );

  const dirtyCount = [...status.values()].filter((s) => s.state === "dirty" || s.state === "saving" || s.state === "error").length;

  // Don't lose typing when the tab is closed.
  useEffect(() => {
    if (!dirtyCount) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirtyCount]);

  return { rows, status, onChange, onRowLeave, onDelete, dirtyCount };
}
