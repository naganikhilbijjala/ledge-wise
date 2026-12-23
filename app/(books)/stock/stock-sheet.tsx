"use client";

import { useCallback, useMemo } from "react";
import { DataGrid, type GridColumn, type Option } from "@/components/grid/data-grid";
import { useSheet, type SheetRow } from "@/components/grid/use-sheet";
import { RowStatusCell } from "@/components/grid/row-status";
import { UNITS } from "@/lib/books/constants";
import { fmtMoney, fmtPct, fmtQty, parseUserNumber } from "@/lib/books/format";
import { deleteCommodity, saveCommodity } from "@/lib/books/actions";

type Calc = {
  openingValue: number;
  bought: number;
  purchaseValue: number;
  avgPurchaseRate: number | null;
  produced: number;
  avgProductionCost: number | null;
  sold: number;
  saleValue: number;
  avgSaleRate: number | null;
  usedInProcessing: number;
  closing: number;
  valuationRate: number;
  value: number;
  marginPerUnit: number | null;
  marginPct: number | null;
};

export interface StockGridRow extends SheetRow {
  name: string;
  unit: string;
  openingQty: number | null;
  openingRate: number | null;
  otherLoss: number | null;
  calc: Calc | null;
}

const UNIT_OPTIONS: Option[] = UNITS.map((u) => ({ value: u, label: u }));

export function StockSheet({ rows, totalValue }: { rows: StockGridRow[]; totalValue: number }) {
  const sheet = useSheet<StockGridRow>({
    saved: rows,
    isEmpty: (r) => !r.name.trim(),
    blank: (key) => ({ key, id: null, name: "", unit: "Quintal", openingQty: null, openingRate: null, otherLoss: null, calc: null }),
    save: (r) => saveCommodity({ ...r }),
    remove: deleteCommodity,
    describe: (r) => `commodity "${r.name}"`,
  });

  const columns = useMemo<GridColumn<StockGridRow>[]>(() => {
    const num = (set: (r: StockGridRow, n: number | null) => StockGridRow, label: string) => (r: StockGridRow, s: string) => {
      const n = parseUserNumber(s);
      return Number.isNaN(n) ? `${label} must be a number` : set(r, n);
    };
    const ro = (key: string, header: string, width: number, f: (c: Calc) => string, extra: Partial<GridColumn<StockGridRow>> = {}): GridColumn<StockGridRow> => ({
      key,
      header,
      width,
      kind: "readonly",
      align: "right",
      text: (r) => (r.calc ? f(r.calc) : ""),
      ...extra,
    });
    const money = (n: number | null) => fmtMoney(n, { blankZero: true });
    return [
      { key: "name", header: "Commodity", width: 150, kind: "text", sticky: true, text: (r) => r.name, parse: (r, s) => (s.trim() ? { ...r, name: s.trim() } : "Name cannot be blank") },
      { key: "unit", header: "Unit", width: 74, kind: "select", text: (r) => r.unit, value: (r) => r.unit, options: () => UNIT_OPTIONS, choose: (r, v) => ({ ...r, unit: (v as string) || r.unit }) },
      {
        key: "oq",
        header: "Opening Qty",
        title: "Physically counted on the day the books started",
        width: 88,
        kind: "number",
        align: "right",
        text: (r) => fmtQty(r.openingQty),
        editText: (r) => (r.openingQty ? String(r.openingQty) : ""),
        parse: num((r, n) => ({ ...r, openingQty: n }), "Opening qty"),
      },
      {
        key: "or",
        header: "Opening Cost Rate",
        width: 124,
        kind: "number",
        align: "right",
        text: (r) => money(r.openingRate),
        editText: (r) => (r.openingRate ? String(r.openingRate) : ""),
        parse: num((r, n) => ({ ...r, openingRate: n }), "Opening rate"),
      },
      ro("ov", "Opening Value", 108, (c) => fmtMoney(c.openingValue, { blankZero: true, decimals: 0 })),
      ro("b", "Bought", 72, (c) => fmtQty(c.bought)),
      ro("pv", "Purchase Value", 112, (c) => fmtMoney(c.purchaseValue, { blankZero: true, decimals: 0 })),
      ro("apr", "Avg Purchase Rate", 124, (c) => money(c.avgPurchaseRate)),
      ro("p", "Produced", 74, (c) => fmtQty(c.produced)),
      ro("apc", "Avg Production Cost", 136, (c) => money(c.avgProductionCost)),
      ro("s", "Sold", 70, (c) => fmtQty(c.sold)),
      ro("sv", "Sale Value", 100, (c) => fmtMoney(c.saleValue, { blankZero: true, decimals: 0 })),
      ro("asr", "Avg Sale Rate", 100, (c) => money(c.avgSaleRate)),
      ro("u", "Used in Processing", 128, (c) => fmtQty(c.usedInProcessing)),
      {
        key: "ol",
        header: "Other Loss",
        title: "Spillage, spoilage, samples - after a physical count. NOT milling loss (that is automatic).",
        width: 78,
        kind: "number",
        align: "right",
        text: (r) => fmtQty(r.otherLoss),
        editText: (r) => (r.otherLoss ? String(r.otherLoss) : ""),
        parse: num((r, n) => ({ ...r, otherLoss: n }), "Other loss"),
      },
      ro("c", "CLOSING STOCK", 116, (c) => (Math.abs(c.closing) < 0.0005 ? "0" : fmtQty(c.closing)), {
        cellClass: (r) => (r.calc && r.calc.closing < -0.0005 ? "font-bold text-red-700 bg-red-50" : "font-semibold"),
      }),
      ro("vr", "Valuation Rate", 104, (c) => money(c.valuationRate)),
      ro("v", "STOCK VALUE", 110, (c) => fmtMoney(c.value, { blankZero: true, decimals: 0 }), { cellClass: () => "font-semibold" }),
      ro("m", "Margin / unit", 90, (c) => money(c.marginPerUnit)),
      ro("mp", "Margin %", 70, (c) => fmtPct(c.marginPct)),
    ];
  }, []);

  const ref = useMemo(() => ({ rows: sheet.rows }), [sheet.rows]);
  const onChange = useCallback((_: number, r: StockGridRow) => sheet.onChange(r), [sheet.onChange]);
  const onRowLeave = useCallback((i: number) => sheet.onRowLeave(ref.rows[i]), [sheet.onRowLeave, ref]);
  const st = sheet.status;
  const rowEnd = useCallback(
    (r: StockGridRow) => (
      <RowStatusCell status={st.get(r.key)} canDelete={(!!r.id && !r.calc?.bought && !r.calc?.sold && !r.calc?.produced && !r.calc?.usedInProcessing) || st.has(r.key)} onDelete={() => sheet.onDelete(r)} />
    ),
    [st, sheet.onDelete],
  );
  const negative = rows.filter((r) => r.calc && r.calc.closing < -0.0005);

  return (
    <div className="flex h-full flex-col px-3 pb-2 pt-3">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h1 className="page-title">Stock</h1>
        <span className="text-sm text-gray-500">
          Closing = Opening + Bought + Produced − Sold − Used in Processing − Other Loss. Type only the white columns.
        </span>
        <span className="ml-auto rounded bg-gray-100 px-2 py-1 text-sm">Total stock value: <b>{fmtMoney(totalValue, { decimals: 0 })}</b></span>
      </div>
      {negative.length > 0 && (
        <div className="mb-2 rounded bg-red-50 px-3 py-2 text-sm text-red-800">
          Negative stock for {negative.map((r) => r.name).join(", ")}: more was sold or milled than you had. Usually a quantity typed on a
          money-only row, or a sale tagged with the wrong commodity.
        </div>
      )}
      <DataGrid className="flex-1" rows={sheet.rows} columns={columns} rowKey={(r) => r.key} onChange={onChange} onRowLeave={onRowLeave} rowEnd={rowEnd} rowEndWidth={44} />
      <p className="text-xs text-gray-500">
        Valuation rate = (opening qty × opening rate + purchase value + cost of everything milled into it) ÷ (opening qty + bought + produced).
        For powder this is the true landed cost - fingers, milling and loss included.
      </p>
    </div>
  );
}
