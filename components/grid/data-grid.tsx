"use client";

/**
 * A small spreadsheet: a table you move around with the keyboard and type into.
 * Works like Google Sheets:
 *   arrows / Tab / Shift+Tab move      typing replaces the cell      Enter or F2 or double-click edits
 *   Enter or Tab saves and moves to the next typed-in cell (like Tally); Esc cancels
 *   Delete clears the cell              Ctrl+C / Ctrl+V copy & paste (also many rows pasted from Excel)
 *   click a heading to sort; its ▾ opens an Excel-style filter (unsaved / blank rows stay at the bottom)
 * The parent owns the rows; the grid only reports edits (onChange) and when the
 * cursor leaves a row (onRowLeave), which is when the parent saves it.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { FormulaBar } from "./formula-bar";
import { PhoneSaveBar } from "./phone-save-bar";
import type { RowStatus } from "./use-sheet";
import { usePhone, useTouch } from "@/lib/use-phone";
import { applyView, ColumnMenu, distinctValues, HeaderTools, sortKeyOf, useColumnView } from "./column-menu";

export type CellKind = "text" | "number" | "date" | "select" | "multiselect" | "checkbox" | "readonly";

export interface Option {
  value: string;
  label: string;
  /** Options are listed under group headings, in the order the groups first appear. */
  section?: string;
  hint?: string;
}

export interface GridColumn<R> {
  key: string;
  header: React.ReactNode;
  title?: string;
  width: number;
  kind: CellKind;
  align?: "left" | "right" | "center";
  /** What the cell shows. */
  text: (row: R) => string;
  /** What the editor starts with (defaults to text). */
  editText?: (row: R) => string;
  /** Apply typed or pasted text: return the new row, or an error message. */
  parse?: (row: R, input: string) => R | string;
  options?: (row: R) => Option[];
  value?: (row: R) => string | string[] | boolean | null;
  choose?: (row: R, value: string | string[] | boolean | null) => R;
  readOnly?: (row: R) => boolean;
  cellClass?: (row: R) => string | undefined;
  render?: (row: R) => React.ReactNode;
  sticky?: boolean;
  /** How a worked-out box is calculated, with this row's figures - shown in the formula bar (like Excel). */
  formula?: (row: R) => string | null | undefined;
  /** On a phone, columns with a number here move right after the first column (1 first), so the
   *  figures that matter are on screen without swiping. */
  phone?: number;
  /** Value to sort by (defaults to the shown text, read as a number or date where it looks like one). */
  sortValue?: (row: R) => string | number | null;
}

interface Props<R> {
  rows: R[];
  columns: GridColumn<R>[];
  rowKey: (row: R) => string;
  onChange: (index: number, row: R) => void;
  onRowLeave?: (index: number) => void;
  /** Saved / not saved, by row key: for the Save bar on phones. */
  status?: Map<string, RowStatus>;
  rowClass?: (row: R, index: number) => string | undefined;
  /** Rendered in a narrow trailing column (status, delete button...). */
  rowEnd?: (row: R, index: number) => React.ReactNode;
  rowEndWidth?: number;
  onDeleteRow?: (index: number) => void;
  /** Put the cursor here on first render (e.g. the blank row at the bottom). */
  startAt?: { row: number; col: number } | null;
  className?: string;
  footer?: React.ReactNode;
  /** Rows kept at the bottom, outside sorting and filtering. Default: rows that are not saved yet (id null). */
  isDraft?: (row: R) => boolean;
}

type Sel = { r: number; c: number };
type Move = "next" | "prev" | "down";
type Edit = { r: number; c: number; text: string; hi: number; multi?: string[] };

const editable = <R,>(col: GridColumn<R>, row: R) => col.kind !== "readonly" && !(col.readOnly?.(row) ?? false);

/** What a cell "says", for filtering. */
const cellText = <R,>(col: GridColumn<R>, row: R) =>
  col.kind === "checkbox" ? (col.value?.(row) ? "Yes" : "No") : col.text(row);
const cellSortKey = <R,>(col: GridColumn<R>, row: R) =>
  col.sortValue
    ? col.sortValue(row)
    : col.kind === "checkbox"
      ? (col.value?.(row) ? 0 : 1)
      : sortKeyOf(col.text(row), col.kind === "date" ? "date" : col.kind === "number" || col.align === "right" ? "number" : "text");
const defaultDraft = (row: unknown) => !!row && typeof row === "object" && "id" in row && (row as { id: unknown }).id == null;

function matchOption(opts: Option[], text: string): Option | undefined {
  const t = text.trim().toLowerCase();
  if (!t) return undefined;
  return opts.find((o) => o.label.toLowerCase() === t) ?? opts.find((o) => o.label.toLowerCase().startsWith(t));
}

function filterOptions(opts: Option[], text: string): Option[] {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return opts;
  return opts.filter((o) => {
    const l = `${o.label} ${o.hint ?? ""}`.toLowerCase();
    return words.every((w) => l.includes(w));
  });
}

export function DataGrid<R>(props: Props<R>) {
  const { rowKey } = props;
  const phone = usePhone();
  const touch = useTouch();
  // On a phone: the important figures next to the name, narrower columns, the first one fixed.
  const columns = useMemo(() => {
    const cols = props.columns;
    if (!phone || !cols.length) return cols;
    const [first, ...rest] = cols;
    const front = rest.filter((c) => c.phone).sort((a, b) => a.phone! - b.phone!);
    const back = rest.filter((c) => !c.phone);
    const anySticky = cols.some((c) => c.sticky);
    return [
      { ...first, sticky: anySticky ? first.sticky : true, width: Math.min(first.width, 118) },
      ...[...front, ...back].map((c) => ({ ...c, width: Math.min(c.width, c.kind === "checkbox" ? c.width : 132) })),
    ];
  }, [props.columns, phone]);
  const all = props.rows;

  // ---- sorting / filtering: `view` lists indexes into props.rows, in the order shown ----
  const cv = useColumnView();
  const isDraft = props.isDraft ?? defaultDraft;
  const colByKey = useMemo(() => new Map(columns.map((c) => [c.key, c])), [columns]);
  const view = useMemo(() => {
    if (!cv.active) return all.map((_, i) => i);
    const body: number[] = [];
    const tail: number[] = [];
    all.forEach((r, i) => (isDraft(r) ? tail : body).push(i));
    const ordered = applyView(
      body.length,
      (j, k) => { const c = colByKey.get(k); return c ? cellText(c, all[body[j]]) : ""; },
      (j, k) => { const c = colByKey.get(k); return c ? cellSortKey(c, all[body[j]]) : null; },
      cv.sort,
      cv.filters,
    ).map((j) => body[j]);
    return [...ordered, ...tail];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, cv.active, cv.sort, cv.filters, colByKey]);
  const rows = useMemo(() => view.map((i) => all[i]), [view, all]);
  const viewRef = useRef(view);
  viewRef.current = view;
  // the parent always hears ORIGINAL row indexes
  const onChange = useCallback((r: number, row: R) => props.onChange(viewRef.current[r] ?? r, row), [props.onChange]);
  const onRowLeave = useMemo(
    () => (props.onRowLeave ? (r: number) => props.onRowLeave!(viewRef.current[r] ?? r) : undefined),
    [props.onRowLeave],
  );
  const onDeleteRow = useMemo(
    () => (props.onDeleteRow ? (r: number) => props.onDeleteRow!(viewRef.current[r] ?? r) : undefined),
    [props.onDeleteRow],
  );
  const rowClass = useMemo(
    () => (props.rowClass ? (row: R, r: number) => props.rowClass!(row, viewRef.current[r] ?? r) : undefined),
    [props.rowClass],
  );
  const rowEnd = useMemo(
    () => (props.rowEnd ? (row: R, r: number) => props.rowEnd!(row, viewRef.current[r] ?? r) : undefined),
    [props.rowEnd],
  );
  const wrap = useRef<HTMLDivElement>(null);
  const cells = useRef(new Map<string, HTMLTableCellElement>());
  const [sel, setSelState] = useState<Sel | null>(props.startAt ? { r: props.startAt.row, c: props.startAt.col } : null);
  const selKey = useRef<string | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const selRef = useRef(sel);
  selRef.current = sel;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const editRef = useRef(edit);
  editRef.current = edit;
  /** Select a cell, remembering WHICH row it is so the cursor follows it when the order changes. */
  const setSel = useCallback(
    (s: Sel | null) => {
      const row = s ? rowsRef.current[s.r] : undefined;
      selKey.current = row ? rowKey(row) : null;
      setSelState(s);
    },
    [rowKey],
  );
  useLayoutEffect(() => {
    const s = selRef.current;
    if (!s || !selKey.current || editRef.current) return;
    const at = rows.findIndex((r) => rowKey(r) === selKey.current);
    if (at >= 0 && at !== s.r) setSelState({ r: at, c: s.c });
  }, [rows, rowKey]);

  const focusGrid = () => wrap.current?.focus({ preventScroll: true });

  useEffect(() => {
    if (props.startAt) {
      setSel({ r: props.startAt.row, c: props.startAt.col });
      requestAnimationFrame(() => {
        cells.current.get(`${props.startAt!.row}:${props.startAt!.col}`)?.scrollIntoView({ block: "nearest" });
      });
    }
    // only on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!sel) return;
    cells.current.get(`${sel.r}:${sel.c}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [sel]);

  const moveTo = useCallback(
    (r: number, c: number) => {
      const max = rowsRef.current.length - 1;
      const nr = Math.max(0, Math.min(max, r));
      const nc = Math.max(0, Math.min(columns.length - 1, c));
      const prev = selRef.current;
      if (prev && prev.r !== nr) onRowLeave?.(prev.r);
      setSel({ r: nr, c: nc });
    },
    [columns.length, onRowLeave, setSel],
  );

  /** Tab / Enter: go to the next typed-in cell (skipping worked-out ones), wrapping onto the next row. */
  const step = useCallback(
    (r: number, c: number, dir: Move) => {
      if (dir === "down") return moveTo(r + 1, c);
      const n = columns.length;
      const all = rowsRef.current;
      let rr = r;
      let cc = c;
      for (let guard = 0; guard < n * 3; guard++) {
        cc += dir === "next" ? 1 : -1;
        if (cc >= n) {
          if (rr >= all.length - 1) {
            // finished the bottom row: save it, then jump to the fresh row that appears below
            pendingNext.current = rr;
            onRowLeave?.(rr);
            return;
          }
          rr++;
          cc = 0;
        }
        if (cc < 0) {
          if (rr === 0) return moveTo(r, c);
          rr--;
          cc = n - 1;
        }
        if (all[rr] && editable(columns[cc], all[rr])) break;
      }
      moveTo(rr, cc);
    },
    [columns, moveTo, onRowLeave],
  );

  const pendingNext = useRef<number | null>(null);
  useEffect(() => {
    const r = pendingNext.current;
    if (r === null || rows.length <= r + 1) return;
    pendingNext.current = null;
    const c = columns.findIndex((col) => editable(col, rows[r + 1]));
    setSel({ r: r + 1, c: Math.max(0, c) });
  }, [rows, columns, setSel]);

  const applyText = useCallback(
    (r: number, c: number, text: string): boolean => {
      const row = rowsRef.current[r];
      const col = columns[c];
      if (!row || !col || !editable(col, row)) return false;
      if (col.kind === "select") {
        if (!text.trim()) {
          if (col.choose) onChange(r, col.choose(row, null));
          return true;
        }
        const opt = matchOption(col.options?.(row) ?? [], text);
        if (!opt) {
          setMessage(`"${text}" is not in the list for ${typeof col.header === "string" ? col.header : "this column"}`);
          return false;
        }
        onChange(r, col.choose!(row, opt.value));
        return true;
      }
      if (col.kind === "checkbox") {
        const t = text.trim().toLowerCase();
        onChange(r, col.choose!(row, ["1", "y", "yes", "true", "✓", "x"].includes(t)));
        return true;
      }
      if (!col.parse) return false;
      const res = col.parse(row, text);
      if (typeof res === "string") {
        setMessage(res);
        return false;
      }
      setMessage(null);
      onChange(r, res);
      return true;
    },
    [columns, onChange],
  );

  const startEdit = useCallback(
    (r: number, c: number, initial?: string) => {
      const row = rowsRef.current[r];
      const col = columns[c];
      if (!row || !col || !editable(col, row)) return;
      if (col.kind === "checkbox") {
        onChange(r, col.choose!(row, !col.value?.(row)));
        return;
      }
      if (col.kind === "multiselect") {
        setEdit({ r, c, text: "", hi: 0, multi: [...((col.value?.(row) as string[]) ?? [])] });
        return;
      }
      if (col.kind === "select") {
        const opts = col.options?.(row) ?? [];
        const cur = col.value?.(row);
        const hi = initial === undefined ? Math.max(0, opts.findIndex((o) => o.value === cur)) : 0;
        setEdit({ r, c, text: initial ?? "", hi });
        return;
      }
      setEdit({ r, c, text: initial ?? (col.editText ?? col.text)(row), hi: 0 });
    },
    [columns, onChange],
  );

  const finishEdit = useCallback(
    (commit: boolean, move?: Move, picked?: Option): boolean => {
      const e = editRef.current;
      if (!e) return true;
      const col = columns[e.c];
      const row = rowsRef.current[e.r];
      let ok = true;
      if (commit && row) {
        if (col.kind === "select") {
          if (picked) onChange(e.r, col.choose!(row, picked.value));
          else if (e.text.trim()) ok = applyText(e.r, e.c, e.text);
        } else if (col.kind === "multiselect") {
          onChange(e.r, col.choose!(row, e.multi ?? []));
        } else {
          // opened but not changed: nothing to save
          ok = e.text === (col.editText ?? col.text)(row) || applyText(e.r, e.c, e.text);
        }
      }
      if (!ok && commit) return false;
      editRef.current = null;
      setEdit(null);
      if (!commit) setMessage(null);
      focusGrid();
      if (move) step(e.r, e.c, move);
      return true;
    },
    [applyText, columns, step, onChange],
  );

  // The page is being left, or the phone locked / switched to another app, with a box still open:
  // keep what was typed. useSheet then saves the row (its clean-up runs after a layout effect's).
  const finishRef = useRef(finishEdit);
  finishRef.current = finishEdit;
  useLayoutEffect(() => {
    const h = () => {
      if (document.visibilityState === "hidden") finishRef.current(true);
    };
    document.addEventListener("visibilitychange", h);
    return () => {
      document.removeEventListener("visibilitychange", h);
      finishRef.current(true);
    };
  }, []);

  const onKeyDown = (ev: React.KeyboardEvent) => {
    if (edit || !sel) return;
    const row = rows[sel.r];
    const col = columns[sel.c];
    const k = ev.key;
    if (k === "ArrowDown") moveTo(sel.r + 1, sel.c);
    else if (k === "ArrowUp") moveTo(sel.r - 1, sel.c);
    else if (k === "ArrowRight") moveTo(sel.r, sel.c + 1);
    else if (k === "ArrowLeft") moveTo(sel.r, sel.c - 1);
    else if (k === "Tab") step(sel.r, sel.c, ev.shiftKey ? "prev" : "next");
    else if (k === "Home") moveTo(ev.ctrlKey ? 0 : sel.r, 0);
    else if (k === "End") moveTo(ev.ctrlKey ? rows.length - 1 : sel.r, columns.length - 1);
    else if (k === "PageDown") moveTo(sel.r + 15, sel.c);
    else if (k === "PageUp") moveTo(sel.r - 15, sel.c);
    else if (k === "Enter" || k === "F2") startEdit(sel.r, sel.c);
    else if (k === " " && col?.kind === "checkbox") startEdit(sel.r, sel.c);
    else if (k === "Delete" && (ev.ctrlKey || ev.metaKey) && onDeleteRow) onDeleteRow(sel.r);
    else if ((k === "Delete" || k === "Backspace") && row && editable(col, row) && col.kind !== "checkbox") {
      if (col.kind === "multiselect") onChange(sel.r, col.choose!(row, []));
      else applyText(sel.r, sel.c, "");
    } else if ((ev.ctrlKey || ev.metaKey) && k.toLowerCase() === "c" && row) {
      navigator.clipboard?.writeText(col.text(row)).catch(() => {});
      setMessage("Copied");
      return;
    } else if (k.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey && col?.kind !== "checkbox") {
      startEdit(sel.r, sel.c, k);
    } else return;
    ev.preventDefault();
  };

  const onPaste = (ev: React.ClipboardEvent) => {
    if (edit || !sel) return;
    const text = ev.clipboardData.getData("text/plain");
    if (!text) return;
    ev.preventDefault();
    const lines = text.replace(/\r/g, "").split("\n");
    if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
    let errors = 0;
    lines.forEach((line, i) => {
      const r = sel.r + i;
      if (r >= rowsRef.current.length) return;
      line.split("\t").forEach((val, j) => {
        const c = sel.c + j;
        if (c < columns.length && !applyText(r, c, val)) errors++;
      });
      if (i < lines.length - 1) onRowLeave?.(r);
    });
    setMessage(errors ? `Pasted, but ${errors} cell(s) could not be read` : `Pasted ${lines.length} row(s)`);
  };

  const onBlur = (ev: React.FocusEvent) => {
    if (wrap.current?.contains(ev.relatedTarget as Node)) return;
    if (edit) finishEdit(true);
    if (selRef.current) onRowLeave?.(selRef.current.r);
  };

  const onCellDown = useCallback(
    (r: number, c: number, ev: React.MouseEvent) => {
      const s = selRef.current;
      const e = editRef.current;
      if (e && e.r === r && e.c === c) return;
      if (e && !finishEdit(true)) return;
      if (s && s.r === r && s.c === c && ev.detail === 1) {
        // a second tap on the selected cell opens it (handy on phones); keep the click from
        // taking focus away from the editor that opens
        ev.preventDefault();
        startEdit(r, c);
      } else {
        moveTo(r, c);
      }
    },
    [finishEdit, moveTo, startEdit],
  );

  const widthOf = (c: GridColumn<R>) => Math.max(c.width, 64) + 18;
  const totalWidth = columns.reduce((s, c) => s + widthOf(c), 0) + (props.rowEnd ? props.rowEndWidth ?? 40 : 0);
  const stickyLeft = useMemo(() => {
    let x = 0;
    return columns.map((c) => {
      const left = x;
      if (c.sticky) x += Math.max(c.width, 64) + 18;
      return c.sticky ? left : undefined;
    });
  }, [columns]);

  const selCol = sel ? columns[sel.c] : undefined;
  const selRow = sel ? rows[sel.r] : undefined;
  const selStatus = selRow !== undefined ? props.status?.get(rowKey(selRow)) : undefined;
  const pending = !!selStatus && selStatus.state !== "saved";
  const saveBar = touch && !!props.status && !!sel && (!!edit || pending);

  // On a phone nothing says "you have left the row", so a changed row also saves itself after a
  // short pause. New rows wait for Save (or leaving): they are half filled in while you type.
  const idleRow = touch && sel && !edit && selStatus?.state === "dirty" && selRow !== undefined && !isDraft(selRow) ? selRow : null;
  useEffect(() => {
    if (!idleRow) return;
    const t = setTimeout(() => selRef.current && onRowLeave?.(selRef.current.r), 4000);
    return () => clearTimeout(t);
  }, [idleRow, onRowLeave]);

  // the bar takes room at the bottom: keep the selected box in view
  useEffect(() => {
    const s = selRef.current;
    if (saveBar && s) cells.current.get(`${s.r}:${s.c}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [saveBar]);

  return (
    <div className={cn("flex min-h-0 flex-col", saveBar && "pb-14", props.className)}>
      <FormulaBar
        name={selCol ? (typeof selCol.header === "string" ? selCol.header : selCol.key) : ""}
        formula={selCol && selRow !== undefined ? selCol.formula?.(selRow) : null}
        value={selCol && selRow !== undefined ? (selCol.kind === "checkbox" ? cellText(selCol, selRow) : (selCol.editText ?? selCol.text)(selRow)) : ""}
        calculated={!!selCol && selRow !== undefined && !editable(selCol, selRow)}
      />
      <div
        ref={wrap}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onBlur={onBlur}
        className="relative min-h-0 flex-1 overflow-auto rounded border border-gray-300 bg-white outline-none focus:ring-1 focus:ring-amber-400"
      >
        <table className="sheet table-fixed" style={{ width: totalWidth }}>
          <colgroup>
            {columns.map((c) => (
              <col key={c.key} style={{ width: widthOf(c) }} />
            ))}
            {props.rowEnd && <col style={{ width: props.rowEndWidth ?? 40 }} />}
          </colgroup>
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th
                  key={c.key}
                  title={c.title}
                  className={cn(c.align === "right" && "num", c.kind === "readonly" && "bg-gray-200/70", c.sticky && "z-20")}
                  style={stickyLeft[i] !== undefined ? { left: stickyLeft[i], position: "sticky", zIndex: 30 } : undefined}
                >
                  <HeaderTools
                    label={c.header}
                    colKey={c.key}
                    align={c.align}
                    sort={cv.sort}
                    filtered={!!cv.filters[c.key]}
                    onSort={cv.cycleSort}
                    onOpen={(key, anchor) => cv.setMenu({ key, anchor })}
                  />
                </th>
              ))}
              {props.rowEnd && <th />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <GridRow
                key={rowKey(row)}
                row={row}
                r={r}
                columns={columns}
                stickyLeft={stickyLeft}
                selCol={sel?.r === r ? sel.c : -1}
                edit={edit?.r === r ? edit : null}
                setEdit={setEdit}
                finishEdit={finishEdit}
                onCellDown={onCellDown}
                startEdit={startEdit}
                cellsRef={cells}
                rowClass={rowClass}
                rowEnd={rowEnd}
              />
            ))}
          </tbody>
          {props.footer}
        </table>
      </div>
      <div className="no-print flex h-6 items-center gap-3 px-1 text-xs text-gray-500">
        {message && <span className="text-amber-700">{message}</span>}
        {cv.active && (
          <span className="flex items-center gap-1 rounded bg-amber-100 px-1.5 text-amber-800">
            {Object.keys(cv.filters).length > 0 ? `Filtered: showing ${rows.filter((r) => !isDraft(r)).length} of ${all.filter((r) => !isDraft(r)).length}` : "Sorted"}
            <button type="button" className="underline" onClick={cv.clearAll}>
              clear
            </button>
          </span>
        )}
        <span className="ml-auto hidden md:inline">Type to fill · Enter = save &amp; next box · Arrows move · Esc = cancel · Ctrl+V pastes rows from Excel</span>
      </div>
      {saveBar && (
        <PhoneSaveBar
          editing={!!edit}
          status={selStatus}
          message={edit ? message : null}
          onCancel={() => finishEdit(false)}
          onNext={() => {
            if (edit) finishEdit(true, "next");
            else step(sel.r, sel.c, "next");
          }}
          onSave={() => {
            if (finishEdit(true)) onRowLeave?.(sel.r);
          }}
        />
      )}
      {cv.menu && colByKey.get(cv.menu.key) && (() => {
        const col = colByKey.get(cv.menu.key)!;
        const kind = col.kind === "date" ? "date" : col.kind === "number" || col.align === "right" ? "number" : "text";
        return (
          <ColumnMenu
            key={cv.menu.key}
            anchor={cv.menu.anchor}
            title={typeof col.header === "string" ? col.header : col.key}
            values={distinctValues(all.filter((r) => !isDraft(r)).map((r) => cellText(col, r)), kind)}
            selected={cv.filters[col.key] ?? null}
            sortDir={cv.sort?.key === col.key ? cv.sort.dir : null}
            onSort={(dir) => cv.setSort(dir ? { key: col.key, dir } : null)}
            onApply={(vals) => {
              cv.setFilter(col.key, vals);
              cv.setMenu(null);
            }}
            onClose={() => cv.setMenu(null)}
          />
        );
      })()}
    </div>
  );
}

interface RowProps<R> {
  row: R;
  r: number;
  columns: GridColumn<R>[];
  stickyLeft: (number | undefined)[];
  selCol: number;
  edit: Edit | null;
  setEdit: React.Dispatch<React.SetStateAction<Edit | null>>;
  finishEdit: (commit: boolean, move?: Move, picked?: Option) => boolean;
  onCellDown: (r: number, c: number, ev: React.MouseEvent) => void;
  startEdit: (r: number, c: number, initial?: string) => void;
  cellsRef: React.MutableRefObject<Map<string, HTMLTableCellElement>>;
  rowClass?: (row: R, index: number) => string | undefined;
  rowEnd?: (row: R, index: number) => React.ReactNode;
}

function GridRowInner<R>(p: RowProps<R>) {
  const { row, r, columns } = p;
  return (
    <tr className={p.rowClass?.(row, r)}>
      {columns.map((col, c) => {
        const selected = p.selCol === c;
        const editing = p.edit && p.edit.c === c ? p.edit : null;
        const ro = !editable(col, row);
        return (
          <td
            key={col.key}
            ref={(el) => {
              if (el) p.cellsRef.current.set(`${r}:${c}`, el);
              else p.cellsRef.current.delete(`${r}:${c}`);
            }}
            onMouseDown={(ev) => {
              if (editing) return;
              p.onCellDown(r, c, ev);
            }}
            onDoubleClick={() => !editing && p.startEdit(r, c)}
            className={cn(
              "relative cursor-default select-none overflow-hidden text-ellipsis",
              col.align === "right" && "num",
              col.align === "center" && "text-center",
              ro && "bg-gray-50 text-gray-600",
              col.cellClass?.(row),
              selected && "outline outline-2 -outline-offset-2 outline-amber-500",
              editing && "overflow-visible p-0",
              col.sticky && "z-[5] bg-white",
            )}
            style={p.stickyLeft[c] !== undefined ? { left: p.stickyLeft[c], position: "sticky" } : undefined}
            title={!editing ? (ro && col.formula?.(row)) || col.text(row) || undefined : undefined}
          >
            {editing ? (
              <Editor col={col} row={row} edit={editing} setEdit={p.setEdit} finishEdit={p.finishEdit} />
            ) : col.kind === "checkbox" ? (
              // a read-only box with nothing to say (does not apply to this row) is left empty
              ro && !col.text(row) ? null : (
                <span className={cn("inline-block h-3.5 w-3.5 rounded-sm border align-middle", col.value?.(row) ? "border-amber-600 bg-amber-500" : "border-gray-400")} />
              )
            ) : col.render ? (
              col.render(row)
            ) : (
              col.text(row)
            )}
          </td>
        );
      })}
      {p.rowEnd && <td className="px-1 text-center">{p.rowEnd(row, r)}</td>}
    </tr>
  );
}

const GridRow = memo(GridRowInner) as typeof GridRowInner;

function Editor<R>({
  col,
  row,
  edit,
  setEdit,
  finishEdit,
}: {
  col: GridColumn<R>;
  row: R;
  edit: Edit;
  setEdit: React.Dispatch<React.SetStateAction<Edit | null>>;
  finishEdit: (commit: boolean, move?: Move, picked?: Option) => boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);
  const isSelect = col.kind === "select";
  const isMulti = col.kind === "multiselect";
  const all = useMemo(() => (isSelect || isMulti ? col.options?.(row) ?? [] : []), [col, row, isSelect, isMulti]);
  const list = useMemo(() => (isSelect ? filterOptions(all, edit.text) : all), [all, edit.text, isSelect]);

  useLayoutEffect(() => {
    const el = input.current ?? box.current;
    el?.focus();
    if (input.current && !isSelect && edit.text.length > 1) input.current.select();
    const td = (input.current ?? box.current)?.closest("td");
    if (td && (isSelect || isMulti)) {
      const rc = td.getBoundingClientRect();
      const up = rc.bottom + 280 > window.innerHeight && rc.top > 300;
      setPos({ left: rc.left, top: up ? rc.top : rc.bottom, width: Math.max(rc.width, 260), up });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isSelect) return;
    document.getElementById(`opt-${edit.hi}`)?.scrollIntoView({ block: "nearest" });
  }, [edit.hi, isSelect]);

  const key = (ev: React.KeyboardEvent) => {
    ev.stopPropagation();
    const k = ev.key;
    if (k === "Escape") {
      ev.preventDefault();
      finishEdit(false);
      return;
    }
    if (isMulti) {
      if (k === "Enter" || k === "Tab") {
        ev.preventDefault();
        finishEdit(true, k === "Tab" ? (ev.shiftKey ? "prev" : "next") : undefined);
      }
      return;
    }
    if (isSelect) {
      if (k === "ArrowDown" || k === "ArrowUp") {
        ev.preventDefault();
        setEdit((e) => e && { ...e, hi: Math.max(0, Math.min(list.length - 1, e.hi + (k === "ArrowDown" ? 1 : -1))) });
        return;
      }
      if (k === "Enter" || k === "Tab") {
        ev.preventDefault();
        const picked = list[edit.hi];
        finishEdit(true, k === "Tab" && ev.shiftKey ? "prev" : "next", picked);
      }
      return;
    }
    if (k === "Enter" || k === "Tab") {
      ev.preventDefault();
      finishEdit(true, k === "Tab" && ev.shiftKey ? "prev" : "next");
    } else if (k === "ArrowDown" || k === "ArrowUp") {
      ev.preventDefault();
      finishEdit(true, k === "ArrowDown" ? "down" : undefined);
    }
  };

  if (isMulti) {
    const chosen = new Set(edit.multi ?? []);
    return (
      <div ref={box} tabIndex={-1} onKeyDown={key} className="h-full px-2 py-1 outline-none">
        {(edit.multi ?? []).join(", ") || <span className="text-gray-400">anything</span>}
        {pos && (
          <div
            className="fixed z-50 max-h-72 overflow-auto rounded border border-gray-300 bg-white p-1 text-[13px] shadow-lg"
            style={{ left: pos.left, top: pos.up ? undefined : pos.top, bottom: pos.up ? window.innerHeight - pos.top : undefined, width: pos.width }}
            onMouseDown={(e) => e.preventDefault()}
          >
            {all.map((o) => (
              <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-amber-50">
                <input
                  type="checkbox"
                  checked={chosen.has(o.value)}
                  onChange={() =>
                    setEdit((e) => {
                      if (!e) return e;
                      const s = new Set(e.multi ?? []);
                      if (s.has(o.value)) s.delete(o.value);
                      else s.add(o.value);
                      return { ...e, multi: all.map((x) => x.value).filter((v) => s.has(v)) };
                    })
                  }
                />
                {o.label}
              </label>
            ))}
            <div className="flex justify-end gap-2 border-t border-gray-200 p-1">
              <button className="rounded px-2 py-0.5 text-gray-600 hover:bg-gray-100" onClick={() => finishEdit(false)}>
                Cancel
              </button>
              <button className="rounded bg-amber-500 px-2 py-0.5 text-white" onClick={() => finishEdit(true)}>
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  let lastSection: string | undefined;
  return (
    <>
      {/* 16px on touch screens: iPhones zoom the page into any smaller box */}
      <input
        ref={input}
        value={edit.text}
        inputMode={col.kind === "number" ? "decimal" : undefined}
        placeholder={isSelect ? col.text(row) || "type to search" : col.kind === "date" ? "dd/mm/yyyy" : undefined}
        onChange={(e) => setEdit((x) => x && { ...x, text: e.target.value, hi: 0 })}
        onKeyDown={key}
        className={cn(
          "h-full w-full border-0 bg-amber-50 px-2 py-1 text-[13px] [@media(pointer:coarse)]:text-base outline outline-2 -outline-offset-2 outline-amber-600",
          col.align === "right" && "text-right",
        )}
      />
      {isSelect && pos && (
        <div
          className="fixed z-50 max-h-72 overflow-auto rounded border border-gray-300 bg-white py-1 text-[13px] shadow-lg"
          style={{ left: pos.left, top: pos.up ? undefined : pos.top, bottom: pos.up ? window.innerHeight - pos.top : undefined, width: pos.width }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {list.length === 0 && <div className="px-3 py-2 text-gray-500">Nothing matches &quot;{edit.text}&quot;</div>}
          {list.map((o, i) => {
            const head = o.section && o.section !== lastSection ? o.section : null;
            lastSection = o.section;
            return (
              <div key={o.value}>
                {head && <div className="px-3 pb-0.5 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">{head}</div>}
                <div
                  id={`opt-${i}`}
                  className={cn("flex cursor-pointer justify-between gap-2 px-3 py-1", i === edit.hi ? "bg-amber-100" : "hover:bg-gray-50")}
                  onMouseEnter={() => setEdit((e) => e && { ...e, hi: i })}
                  onClick={() => finishEdit(true, undefined, o)}
                >
                  <span className="truncate">{o.label}</span>
                  {o.hint && <span className="shrink-0 text-xs text-gray-400">{o.hint}</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
