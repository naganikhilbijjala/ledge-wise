"use client";

/**
 * A small spreadsheet: a table you move around with the keyboard and type into.
 * Works like Google Sheets:
 *   arrows / Tab / Shift+Tab move      typing replaces the cell      Enter or F2 or double-click edits
 *   Enter or Tab saves and moves to the next typed-in cell (like Tally); Esc cancels
 *   Delete clears the cell              Ctrl+C / Ctrl+V copy & paste (also many rows pasted from Excel)
 * The parent owns the rows; the grid only reports edits (onChange) and when the
 * cursor leaves a row (onRowLeave), which is when the parent saves it.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";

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
}

interface Props<R> {
  rows: R[];
  columns: GridColumn<R>[];
  rowKey: (row: R) => string;
  onChange: (index: number, row: R) => void;
  onRowLeave?: (index: number) => void;
  rowClass?: (row: R, index: number) => string | undefined;
  /** Rendered in a narrow trailing column (status, delete button...). */
  rowEnd?: (row: R, index: number) => React.ReactNode;
  rowEndWidth?: number;
  onDeleteRow?: (index: number) => void;
  /** Put the cursor here on first render (e.g. the blank row at the bottom). */
  startAt?: { row: number; col: number } | null;
  className?: string;
  footer?: React.ReactNode;
}

type Sel = { r: number; c: number };
type Move = "next" | "prev" | "down";
type Edit = { r: number; c: number; text: string; hi: number; multi?: string[] };

const editable = <R,>(col: GridColumn<R>, row: R) => col.kind !== "readonly" && !(col.readOnly?.(row) ?? false);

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
  const { rows, columns, rowKey, onChange, onRowLeave, onDeleteRow } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const cells = useRef(new Map<string, HTMLTableCellElement>());
  const [sel, setSel] = useState<Sel | null>(props.startAt ?? null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const selRef = useRef(sel);
  selRef.current = sel;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const editRef = useRef(edit);
  editRef.current = edit;

  const focusGrid = () => wrap.current?.focus({ preventScroll: true });

  useEffect(() => {
    if (props.startAt) {
      setSel(props.startAt);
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
    [columns.length, onRowLeave],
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
  }, [rows, columns]);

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
          ok = applyText(e.r, e.c, e.text);
        }
      }
      if (!ok && commit) return false;
      editRef.current = null;
      setEdit(null);
      focusGrid();
      if (move) step(e.r, e.c, move);
      return true;
    },
    [applyText, columns, step, onChange],
  );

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
        // a second tap on the selected cell opens it (handy on phones)
        startEdit(r, c);
      } else {
        moveTo(r, c);
      }
    },
    [finishEdit, moveTo, startEdit],
  );

  const totalWidth = columns.reduce((s, c) => s + c.width, 0) + (props.rowEnd ? props.rowEndWidth ?? 40 : 0);
  const stickyLeft = useMemo(() => {
    let x = 0;
    return columns.map((c) => {
      const left = x;
      if (c.sticky) x += c.width;
      return c.sticky ? left : undefined;
    });
  }, [columns]);

  return (
    <div className={cn("flex min-h-0 flex-col", props.className)}>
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
              <col key={c.key} style={{ width: c.width }} />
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
                  style={stickyLeft[i] !== undefined ? { left: stickyLeft[i], position: "sticky" } : undefined}
                >
                  {c.header}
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
                rowClass={props.rowClass}
                rowEnd={props.rowEnd}
              />
            ))}
          </tbody>
          {props.footer}
        </table>
      </div>
      <div className="no-print flex h-6 items-center gap-3 px-1 text-xs text-gray-500">
        {sel && columns[sel.c] && (
          <span>
            {typeof columns[sel.c].header === "string" ? columns[sel.c].header : columns[sel.c].key}
            {columns[sel.c].kind === "readonly" && " (worked out automatically)"}
          </span>
        )}
        {message && <span className="text-amber-700">{message}</span>}
        <span className="ml-auto hidden md:inline">Type to fill · Enter = save &amp; next box · Arrows move · Esc = cancel · Ctrl+V pastes rows from Excel</span>
      </div>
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
            title={!editing ? col.text(row) || undefined : undefined}
          >
            {editing ? (
              <Editor col={col} row={row} edit={editing} setEdit={p.setEdit} finishEdit={p.finishEdit} />
            ) : col.kind === "checkbox" ? (
              <span className={cn("inline-block h-3.5 w-3.5 rounded-sm border align-middle", col.value?.(row) ? "border-amber-600 bg-amber-500" : "border-gray-400")} />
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
      <input
        ref={input}
        value={edit.text}
        inputMode={col.kind === "number" ? "decimal" : undefined}
        placeholder={isSelect ? col.text(row) || "type to search" : col.kind === "date" ? "dd/mm/yyyy" : undefined}
        onChange={(e) => setEdit((x) => x && { ...x, text: e.target.value, hi: 0 })}
        onKeyDown={key}
        className={cn(
          "h-full w-full border-0 bg-amber-50 px-2 py-1 text-[13px] outline outline-2 -outline-offset-2 outline-amber-600",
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
