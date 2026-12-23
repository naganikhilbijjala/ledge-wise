"use client";

/**
 * Excel-style "AutoFilter" for a column: sort A→Z / Z→A and tick the values to show.
 * Shared by the editable DataGrid and the read-only DataTable.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Filter } from "lucide-react";
import { cn } from "@/lib/utils";

export type SortDir = "asc" | "desc";
export interface SortState {
  key: string;
  dir: SortDir;
}
/** column key -> the cell texts that may show (a column without an entry is not filtered) */
export type Filters = Record<string, string[]>;

export const BLANK = "(Blanks)";

/** A sortable value from what a cell shows: numbers ("1,20,000.00 Cr", "5.2%") and dd/mm/yyyy dates sort as such. */
export function sortKeyOf(text: string, kind?: "number" | "date" | "text"): string | number | null {
  const t = text.trim();
  if (!t || t === "-") return null;
  if (kind !== "text") {
    const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
    if (d) return Number(d[3] + d[2] + d[1]);
    if (kind === "number" || /^[-+(]?[\d,]*\.?\d+\)?\s*(%|dr|cr)?$/i.test(t)) {
      const n = Number(t.replace(/[,%()\s]|dr|cr/gi, ""));
      if (!Number.isNaN(n)) return /cr$/i.test(t) || /^\(.*\)$/.test(t) ? -n : n;
    }
  }
  return t.toLowerCase();
}

export function compareKeys(a: string | number | null, b: string | number | null): number {
  if (a === b) return 0;
  if (a === null) return 1; // blanks last, like Excel
  if (b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "number") return -1;
  if (typeof b === "number") return 1;
  return a.localeCompare(b, "en-IN", { numeric: true });
}

/** Order + filter a list of row indices. `text(i, key)` is what the cell shows; `key(i, col)` its sort value. */
export function applyView(
  count: number,
  text: (i: number, col: string) => string,
  sortKey: (i: number, col: string) => string | number | null,
  sort: SortState | null,
  filters: Filters,
): number[] {
  let idx = Array.from({ length: count }, (_, i) => i);
  const active = Object.entries(filters);
  if (active.length) {
    const sets = active.map(([k, vals]) => [k, new Set(vals)] as const);
    idx = idx.filter((i) => sets.every(([k, s]) => s.has(text(i, k).trim() || BLANK)));
  }
  if (sort) {
    const keys = new Map(idx.map((i) => [i, sortKey(i, sort.key)]));
    const dir = sort.dir === "asc" ? 1 : -1;
    idx.sort((a, b) => {
      const ka = keys.get(a) ?? null;
      const kb = keys.get(b) ?? null;
      if (ka === null || kb === null) return compareKeys(ka, kb) || a - b; // blanks stay last either way
      return dir * compareKeys(ka, kb) || a - b;
    });
  }
  return idx;
}

/** Header content: label (click = sort) + a ▾ button that opens the filter menu. */
export function HeaderTools({
  label,
  colKey,
  align,
  sort,
  filtered,
  onSort,
  onOpen,
}: {
  label: React.ReactNode;
  colKey: string;
  align?: "left" | "right" | "center";
  sort: SortState | null;
  filtered: boolean;
  onSort: (key: string) => void;
  onOpen: (key: string, anchor: HTMLElement) => void;
}) {
  const sorted = sort?.key === colKey ? sort.dir : null;
  return (
    <div className={cn("flex items-center gap-0.5", align === "right" && "flex-row-reverse")}>
      <button
        type="button"
        className={cn("min-w-0 flex-1 truncate text-inherit", align === "right" ? "text-right" : "text-left")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onSort(colKey)}
        title="Click to sort"
      >
        {label}
      </button>
      {sorted && (sorted === "asc" ? <ArrowUp size={11} className="shrink-0 text-amber-700" /> : <ArrowDown size={11} className="shrink-0 text-amber-700" />)}
      <button
        type="button"
        aria-label="Filter and sort"
        title="Filter and sort"
        className={cn(
          "no-print shrink-0 rounded p-0.5 hover:bg-gray-300/70",
          filtered ? "bg-amber-200 text-amber-800" : "text-gray-400",
        )}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          onOpen(colKey, e.currentTarget);
        }}
      >
        {filtered ? <Filter size={11} /> : <ChevronDown size={11} />}
      </button>
    </div>
  );
}

/** The dropdown: sort buttons, a search box and a tick-list of the values in the column. */
export function ColumnMenu({
  anchor,
  title,
  values,
  selected,
  sortDir,
  onSort,
  onApply,
  onClose,
}: {
  anchor: HTMLElement;
  title: string;
  /** distinct cell texts, in sorted order */
  values: string[];
  /** null = no filter (everything ticked) */
  selected: string[] | null;
  sortDir: SortDir | null;
  onSort: (dir: SortDir | null) => void;
  onApply: (vals: string[] | null) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(selected ?? values));
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    const w = 260;
    setPos({ left: Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)), top: Math.min(r.bottom + 4, window.innerHeight - 380) });
  }, [anchor]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [anchor, onClose]);

  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => (needle ? values.filter((v) => v.toLowerCase().includes(needle)) : values), [values, needle]);
  const LIMIT = 400;
  const allShownTicked = shown.every((v) => ticked.has(v));

  const apply = () => {
    let vals = needle ? shown.filter((v) => ticked.has(v)) : values.filter((v) => ticked.has(v));
    if (!needle && vals.length === values.length) return onApply(null);
    if (vals.length === 0) vals = ["\u0000nothing"];
    onApply(vals);
  };

  if (!pos) return null;
  return (
    <div
      ref={box}
      className="fixed z-[60] w-[260px] rounded-md border border-gray-300 bg-white p-2 text-[13px] font-normal normal-case tracking-normal text-gray-800 shadow-xl"
      style={pos}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="mb-1 truncate px-1 text-xs font-semibold text-gray-500">{title}</div>
      <div className="mb-2 grid grid-cols-2 gap-1">
        <button type="button" className={cn("rounded border px-2 py-1 text-left hover:bg-amber-50", sortDir === "asc" && "border-amber-500 bg-amber-50")} onClick={() => onSort(sortDir === "asc" ? null : "asc")}>
          ↑ Sort A → Z
        </button>
        <button type="button" className={cn("rounded border px-2 py-1 text-left hover:bg-amber-50", sortDir === "desc" && "border-amber-500 bg-amber-50")} onClick={() => onSort(sortDir === "desc" ? null : "desc")}>
          ↓ Sort Z → A
        </button>
      </div>
      <input
        autoFocus
        className="field mb-1 w-full"
        placeholder="Search values..."
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && apply()}
      />
      <div className="max-h-56 overflow-auto rounded border border-gray-200 py-0.5">
        <label className="flex cursor-pointer items-center gap-2 px-2 py-0.5 font-medium hover:bg-gray-50">
          <input
            type="checkbox"
            checked={allShownTicked}
            onChange={() =>
              setTicked((t) => {
                const n = new Set(t);
                for (const v of shown) {
                  if (allShownTicked) n.delete(v);
                  else n.add(v);
                }
                return n;
              })
            }
          />
          (Select all{needle ? " shown" : ""})
        </label>
        {shown.slice(0, LIMIT).map((v) => (
          <label key={v} className="flex cursor-pointer items-center gap-2 px-2 py-0.5 hover:bg-gray-50">
            <input
              type="checkbox"
              checked={ticked.has(v)}
              onChange={() =>
                setTicked((t) => {
                  const n = new Set(t);
                  if (n.has(v)) n.delete(v);
                  else n.add(v);
                  return n;
                })
              }
            />
            <span className="truncate">{v}</span>
          </label>
        ))}
        {shown.length > LIMIT && <div className="px-2 py-1 text-xs text-gray-500">+{shown.length - LIMIT} more - type to narrow down</div>}
        {shown.length === 0 && <div className="px-2 py-1 text-xs text-gray-500">Nothing matches</div>}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <button type="button" className="rounded px-2 py-1 text-gray-600 hover:bg-gray-100" onClick={() => onApply(null)}>
          Clear filter
        </button>
        <div className="flex gap-1">
          <button type="button" className="rounded px-2 py-1 text-gray-600 hover:bg-gray-100" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="rounded bg-amber-500 px-3 py-1 font-medium text-white hover:bg-amber-600" onClick={apply}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}

/** Sort + filter state for one table, with the menu that edits it. */
export function useColumnView() {
  const [sort, setSort] = useState<SortState | null>(null);
  const [filters, setFilters] = useState<Filters>({});
  const [menu, setMenu] = useState<{ key: string; anchor: HTMLElement } | null>(null);
  const cycleSort = (key: string) =>
    setSort((s) => (s?.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null));
  const setFilter = (key: string, vals: string[] | null) =>
    setFilters((f) => {
      const n = { ...f };
      if (vals) n[key] = vals;
      else delete n[key];
      return n;
    });
  const clearAll = () => {
    setSort(null);
    setFilters({});
  };
  return { sort, setSort, filters, setFilter, menu, setMenu, cycleSort, clearAll, active: !!sort || Object.keys(filters).length > 0 };
}

/** Distinct texts for the filter list, sorted the way the column sorts. */
export function distinctValues(texts: string[], kind?: "number" | "date" | "text"): string[] {
  const set = new Set(texts.map((t) => t.trim() || BLANK));
  return [...set].sort((a, b) => {
    if (a === BLANK) return 1;
    if (b === BLANK) return -1;
    return compareKeys(sortKeyOf(a, kind), sortKeyOf(b, kind));
  });
}
