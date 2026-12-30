"use client";

import { useCallback, useMemo, useState } from "react";
import { DataGrid, type GridColumn, type Option } from "@/components/grid/data-grid";
import { useSheet, type SheetRow } from "@/components/grid/use-sheet";
import { RowStatusCell } from "@/components/grid/row-status";
import { UNITS } from "@/lib/books/constants";
import { fm, fm2, fmtMoney, fmtPct, fmtQty, fq, parseUserNumber } from "@/lib/books/format";
import { deleteCommodity, saveCommodity } from "@/lib/books/actions";
import { fmtDate } from "@/lib/books/dates";
import { cn } from "@/lib/utils";
import { StockLedger, type StockLedgerView } from "./stock-ledger";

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

export function StockSheet({ rows, totalValue, ledgers }: { rows: StockGridRow[]; totalValue: number; ledgers: StockLedgerView[] }) {
  // the item clicked last: its ledger is shown below the table
  const [picked, setPicked] = useState<string | null>(null);
  const ledger = ledgers.find((l) => l.id === picked);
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
    const ro = (
      key: string,
      header: string,
      width: number,
      f: (c: Calc) => string,
      fx: (c: Calc, r: StockGridRow) => string,
      extra: Partial<GridColumn<StockGridRow>> = {},
    ): GridColumn<StockGridRow> => ({
      key,
      // on a phone: closing stock, its value and the rate next to the name
      phone: ({ c: 1, v: 2, vr: 3 } as Record<string, number>)[key],
      header,
      width,
      kind: "readonly",
      align: "right",
      text: (r) => (r.calc ? f(r.calc) : ""),
      formula: (r) => (r.calc ? fx(r.calc, r) : null),
      ...extra,
    });
    const producedCost = (c: Calc) => (c.avgProductionCost ?? 0) * c.produced;
    const units = (c: Calc, r: StockGridRow) => (r.openingQty ?? 0) + c.bought + c.produced;
    const money = (n: number | null) => fmtMoney(n, { blankZero: true });
    return [
      { key: "name", header: "Commodity", width: 150, kind: "text", sticky: true, text: (r) => r.name, render: (r) => <span data-item={r.id ?? undefined} className={cn(r.id && r.id === picked && "font-semibold text-amber-800")}>{r.name}</span>, parse: (r, s) => (s.trim() ? { ...r, name: s.trim() } : "Name cannot be blank") },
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
      ro("ov", "Opening Value", 108, (c) => fmtMoney(c.openingValue, { blankZero: true, decimals: 0 }), (c, r) =>
        `Opening Qty ${fq(r.openingQty)} × Opening Cost Rate ${fm2(r.openingRate)} = ${fm(c.openingValue)}`,
      ),
      ro("b", "Bought", 72, (c) => fmtQty(c.bought), (c, r) =>
        `Total Quantity on Daybook lines TO a Purchase account with commodity ${r.name} = ${fq(c.bought)}`,
      ),
      ro("pv", "Purchase Value", 112, (c) => fmtMoney(c.purchaseValue, { blankZero: true, decimals: 0 }), (c, r) =>
        `Total Amount of Daybook lines TO a Purchase account with commodity ${r.name} = ${fm(c.purchaseValue)}`,
      ),
      ro("apr", "Avg Purchase Rate", 124, (c) => money(c.avgPurchaseRate), (c) =>
        c.bought ? `Purchase Value ${fm(c.purchaseValue)} ÷ Bought ${fq(c.bought)} = ${fm2(c.avgPurchaseRate)}` : "Nothing bought yet",
      ),
      ro("p", "Produced", 74, (c) => fmtQty(c.produced), (c, r) => `Total Output Qty of Processing batches that make ${r.name} = ${fq(c.produced)}`),
      ro("apc", "Avg Production Cost", 136, (c) => money(c.avgProductionCost), (c) =>
        c.produced
          ? `Total batch cost ${fm(producedCost(c))} (input + milling) ÷ Produced ${fq(c.produced)} = ${fm2(c.avgProductionCost)}`
          : "Nothing produced yet",
      ),
      ro("s", "Sold", 70, (c) => fmtQty(c.sold), (c, r) => `Total Quantity on Daybook lines FROM an Income account with commodity ${r.name} = ${fq(c.sold)}`),
      ro("sv", "Sale Value", 100, (c) => fmtMoney(c.saleValue, { blankZero: true, decimals: 0 }), (c, r) =>
        `Total Amount of Daybook lines FROM an Income account with commodity ${r.name} = ${fm(c.saleValue)}`,
      ),
      ro("asr", "Avg Sale Rate", 100, (c) => money(c.avgSaleRate), (c) =>
        c.sold ? `Sale Value ${fm(c.saleValue)} ÷ Sold ${fq(c.sold)} = ${fm2(c.avgSaleRate)}` : "Nothing sold yet",
      ),
      ro("u", "Used in Processing", 128, (c) => fmtQty(c.usedInProcessing), (c, r) =>
        `Total Input Qty of Processing batches that use ${r.name} = ${fq(c.usedInProcessing)}`,
      ),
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
      ro("c", "CLOSING STOCK", 116, (c) => (Math.abs(c.closing) < 0.0005 ? "0" : fmtQty(c.closing)), (c, r) =>
        `Opening ${fq(r.openingQty)} + Bought ${fq(c.bought)} + Produced ${fq(c.produced)} − Sold ${fq(c.sold)} − Used in Processing ${fq(c.usedInProcessing)} − Other Loss ${fq(r.otherLoss)} = ${fq(c.closing)}`,
      {
        cellClass: (r) => (r.calc && r.calc.closing < -0.0005 ? "font-bold text-red-700 bg-red-50" : "font-semibold"),
      }),
      ro("vr", "Valuation Rate", 104, (c) => money(c.valuationRate), (c, r) =>
        units(c, r)
          ? `(Opening Value ${fm(c.openingValue)} + Purchase Value ${fm(c.purchaseValue)} + Production cost ${fm(producedCost(c))}) ÷ (Opening ${fq(r.openingQty)} + Bought ${fq(c.bought)} + Produced ${fq(c.produced)}) = ${fm2(c.valuationRate)}`
          : "No stock has come in yet",
      ),
      ro("v", "STOCK VALUE", 110, (c) => fmtMoney(c.value, { blankZero: true, decimals: 0 }), (c) =>
        `Closing Stock ${fq(c.closing)} × Valuation Rate ${fm2(c.valuationRate)} = ${fm(c.value)}`,
        { cellClass: () => "font-semibold" },
      ),
      ro("m", "Margin / unit", 90, (c) => money(c.marginPerUnit), (c) =>
        c.avgSaleRate === null ? "Nothing sold yet" : `Avg Sale Rate ${fm2(c.avgSaleRate)} − Valuation Rate ${fm2(c.valuationRate)} = ${fm2(c.marginPerUnit)}`,
      ),
      ro("mp", "Margin %", 70, (c) => fmtPct(c.marginPct), (c) =>
        c.avgSaleRate ? `Margin / unit ${fm2(c.marginPerUnit)} ÷ Avg Sale Rate ${fm2(c.avgSaleRate)} = ${fmtPct(c.marginPct)}` : "Nothing sold yet",
      ),
    ];
  }, [picked]);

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
  // below zero on some day in the past, though the closing stock is fine (those in the red box are left out)
  const wasBelow = ledgers.filter((l) => l.below.length > 0 && !negative.some((r) => r.id === l.id));

  return (
    <div className="px-3 pb-6 pt-3">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h1 className="page-title">Stock</h1>
        <span className="hidden text-sm text-gray-500 md:inline">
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
      {wasBelow.length > 0 && (
        <div className="mb-2 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <b>Stock went below zero:</b>
          <ul className="list-disc pl-5">
            {wasBelow.map((l) => (
              <li key={l.id}>
                {l.name}:{" "}
                {l.below
                  .slice(0, 3)
                  .map((b) => `${b.from ? fmtDate(b.from) : "the start"} to ${b.until ? fmtDate(b.until) : "now"} (lowest ${fmtQty(b.lowest)})`)
                  .join(", ")}
                {l.below.length > 3 && ` and ${l.below.length - 3} more times`}
              </li>
            ))}
          </ul>
          You cannot sell or mill what you do not have: the opening stock is too low, a purchase or batch is missing, or a date is wrong.
          Click the item below to see where.
        </div>
      )}
      <div
        // on press, not click: selecting a box can move the table under the finger, and then no click arrives
        onMouseDownCapture={(ev) => {
          const id = (ev.target as HTMLElement).closest("tr")?.querySelector<HTMLElement>("[data-item]")?.dataset.item;
          if (id) setPicked(id);
        }}
      >
        <DataGrid rows={sheet.rows} columns={columns} rowKey={(r) => r.key} onChange={onChange} onRowLeave={onRowLeave} status={sheet.status} rowEnd={rowEnd} rowEndWidth={44} />
      </div>
      <p className="hidden text-xs text-gray-500 md:block">
        Valuation rate = (opening qty × opening rate + purchase value + cost of everything milled into it) ÷ (opening qty + bought + produced).
        For powder this is the true landed cost - fingers, milling and loss included.
      </p>
      {ledger ? (
        <StockLedger item={ledger} />
      ) : (
        <p className="mt-4 rounded border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-500">
          Click an item above to see its purchases, sales and monthly averages here.
        </p>
      )}
    </div>
  );
}
