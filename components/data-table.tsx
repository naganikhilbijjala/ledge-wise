"use client";

/**
 * A read-only report table with Excel-style sorting and filtering on every column.
 * Server pages build plain rows (text + optional sort value + optional JSX to show) and pass them in.
 */
import { useMemo, useState } from "react";
import { FormulaBar } from "@/components/grid/formula-bar";
import { usePhone } from "@/lib/use-phone";
import { applyView, ColumnMenu, distinctValues, HeaderTools, sortKeyOf, useColumnView } from "@/components/grid/column-menu";
import { fmtDrCr, fmtMoney, fmtQty } from "@/lib/books/format";
import { cn } from "@/lib/utils";

export interface TCol {
  key: string;
  header: string;
  title?: string;
  align?: "left" | "right" | "center";
  /** How to sort the column. Defaults to "number" for right-aligned columns. */
  kind?: "text" | "number" | "date";
  className?: string;
  /** Show a total of the visible rows' sort values in the footer. */
  total?: "money" | "money0" | "drcr" | "qty" | "count";
  width?: number;
  /** How every box in this column is worked out (when the boxes have no `f` of their own). */
  f?: string;
  /** On a phone, columns with a number here move right after the first column (1 first). */
  phone?: number;
}

export interface TCell {
  /** Text the cell says (also what the filter lists). */
  t: string;
  /** Sort value / number for totals (defaults to the text read as a number or date). */
  v?: string | number | null;
  /** What to show instead of the plain text (links, badges...). */
  n?: React.ReactNode;
  cls?: string;
  /** Stretch over this many columns (label rows like "Opening balance"). */
  span?: number;
  /** How this number is worked out, with the figures - shown in the formula bar when clicked. */
  f?: string;
}

export interface TRow {
  key: string;
  cls?: string;
  /**
   * "top" / "bottom" rows (opening, closing balance) stay put and are never filtered.
   * Bottom rows are the footer, always in view; the usual count / totals row then shows only while rows are filtered out.
   */
  pin?: "top" | "bottom";
  cells: Record<string, TCell | string | null | undefined>;
}

const cellOf = (c: TCell | string | null | undefined): TCell => (c == null ? { t: "" } : typeof c === "string" ? { t: c } : c);

export function DataTable({
  columns: allColumns,
  rows,
  countLabel = "row(s)",
  maxHeight = "calc(100vh - 170px)",
  empty = "Nothing to show.",
  className,
  tableClassName,
}: {
  columns: TCol[];
  rows: TRow[];
  countLabel?: string;
  maxHeight?: string;
  empty?: string;
  className?: string;
  tableClassName?: string;
}) {
  const phone = usePhone();
  // On a phone the important figures come right after the first column (not when cells span columns).
  // (Label rows that stretch over several columns then just show their label in the first one.)
  const reordered = phone && allColumns.some((c) => c.phone);
  const columns = useMemo(() => {
    if (!reordered) return allColumns;
    const [first, ...rest] = allColumns;
    return [first, ...rest.filter((c) => c.phone).sort((a, b) => a.phone! - b.phone!), ...rest.filter((c) => !c.phone)];
  }, [allColumns, reordered]);
  const cv = useColumnView();
  const [pick, setPick] = useState<{ row: string; col: string } | null>(null);
  const kindOf = (c: TCol) => c.kind ?? (c.align === "right" ? "number" : "text");
  const colByKey = useMemo(() => new Map(columns.map((c) => [c.key, c])), [columns]);

  const { top, body, bottom } = useMemo(() => {
    const top: TRow[] = [];
    const body: TRow[] = [];
    const bottom: TRow[] = [];
    for (const r of rows) (r.pin === "top" ? top : r.pin === "bottom" ? bottom : body).push(r);
    return { top, body, bottom };
  }, [rows]);

  const shown = useMemo(() => {
    if (!cv.active) return body;
    const sortKey = (i: number, k: string) => {
      const cell = cellOf(body[i].cells[k]);
      const col = colByKey.get(k);
      return cell.v !== undefined ? cell.v : sortKeyOf(cell.t, col ? kindOf(col) : "text");
    };
    return applyView(body.length, (i, k) => cellOf(body[i].cells[k]).t, sortKey, cv.sort, cv.filters).map((i) => body[i]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body, cv.active, cv.sort, cv.filters, colByKey]);

  const hasTotals = columns.some((c) => c.total);
  const totalOf = (c: TCol) => {
    if (c.total === "count") return String(shown.filter((r) => cellOf(r.cells[c.key]).t.trim()).length);
    let s = 0;
    for (const r of shown) {
      const cell = cellOf(r.cells[c.key]);
      const v = cell.v !== undefined ? cell.v : sortKeyOf(cell.t, "number");
      if (typeof v === "number") s += v;
    }
    if (c.total === "drcr") return fmtDrCr(s);
    if (c.total === "qty") return fmtQty(s);
    return fmtMoney(s, { decimals: c.total === "money0" ? 0 : 2 });
  };

  const hasFormulas = useMemo(
    () => columns.some((c) => c.f) || rows.some((r) => Object.values(r.cells).some((c) => !!c && typeof c === "object" && !!c.f)),
    [columns, rows],
  );
  const pickedCol = pick ? colByKey.get(pick.col) : undefined;
  const pickedCell = pick ? cellOf(rows.find((r) => r.key === pick.row)?.cells[pick.col]) : undefined;

  const renderRow = (r: TRow) => {
    let skip = 0;
    return (
      <tr key={r.key} className={r.cls}>
        {columns.map((c) => {
          if (skip > 0) {
            skip--;
            return null;
          }
          const cell = cellOf(r.cells[c.key]);
          const span = reordered ? undefined : cell.span;
          if (span && span > 1) skip = span - 1;
          const f = cell.f ?? (cell.t ? c.f : undefined);
          const picked = pick?.row === r.key && pick.col === c.key;
          return (
            <td
              key={c.key}
              colSpan={span}
              title={f ? `= ${f}` : undefined}
              onClick={hasFormulas ? () => setPick({ row: r.key, col: c.key }) : undefined}
              className={cn(
                c.align === "right" && "num",
                c.align === "center" && "text-center",
                !span && c.className,
                cell.cls,
                picked && "outline outline-2 -outline-offset-2 outline-amber-500",
              )}
            >
              {cell.n ?? cell.t}
            </td>
          );
        })}
      </tr>
    );
  };

  const menuCol = cv.menu ? colByKey.get(cv.menu.key) : undefined;
  return (
    <div className={className}>
      {hasFormulas && (
        <FormulaBar
          name={pickedCol?.header ?? ""}
          formula={pickedCell ? pickedCell.f ?? (pickedCell.t ? pickedCol?.f : undefined) : undefined}
          value={pickedCell?.t}
          calculated={false}
        />
      )}
      <div className="overflow-auto rounded border border-gray-300 bg-white print-full" style={{ maxHeight }}>
        <table className={cn("sheet sheet-fix1 w-full", tableClassName)}>
          {columns.some((c) => c.width) && (
            <colgroup>
              {columns.map((c) => (
                <col key={c.key} style={c.width ? { width: c.width } : undefined} />
              ))}
            </colgroup>
          )}
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} title={c.title} className={cn(c.align === "right" && "num")}>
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
            </tr>
          </thead>
          <tbody>
            {top.map(renderRow)}
            {shown.map(renderRow)}
            {body.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="py-6 text-center text-gray-500">
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className={cn(bottom.length > 0 && "foot-rows")}>
            {(!bottom.length || shown.length !== body.length) && (
              <tr>
                {columns.map((c, i) => (
                  <td key={c.key} className={cn(c.align === "right" && "num")}>
                    {i === 0 ? (
                      <span>
                        {shown.length !== body.length ? `${shown.length} of ${body.length}` : body.length} {countLabel}
                      </span>
                    ) : hasTotals && c.total ? (
                      totalOf(c)
                    ) : null}
                  </td>
                ))}
              </tr>
            )}
            {bottom.map(renderRow)}
          </tfoot>
        </table>
      </div>
      {cv.active && (
        <div className="no-print mt-1 text-xs text-amber-800">
          <span className="rounded bg-amber-100 px-1.5 py-0.5">
            {Object.keys(cv.filters).length ? `Filtered: ${shown.length} of ${body.length} shown` : "Sorted"}{" "}
            <button type="button" className="underline" onClick={cv.clearAll}>
              clear
            </button>
          </span>
        </div>
      )}
      {cv.menu && menuCol && (
        <ColumnMenu
          key={menuCol.key}
          anchor={cv.menu.anchor}
          title={menuCol.header}
          values={distinctValues(
            body.map((r) => cellOf(r.cells[menuCol.key]).t),
            kindOf(menuCol),
          )}
          selected={cv.filters[menuCol.key] ?? null}
          sortDir={cv.sort?.key === menuCol.key ? cv.sort.dir : null}
          onSort={(dir) => cv.setSort(dir ? { key: menuCol.key, dir } : null)}
          onApply={(vals) => {
            cv.setFilter(menuCol.key, vals);
            cv.setMenu(null);
          }}
          onClose={() => cv.setMenu(null)}
        />
      )}
    </div>
  );
}
