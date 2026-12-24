"use client";

import { useCallback, useMemo } from "react";
import { DataGrid, type GridColumn, type Option } from "@/components/grid/data-grid";
import { useSheet, type SheetRow } from "@/components/grid/use-sheet";
import { RowStatusCell } from "@/components/grid/row-status";
import { fmtDate, parseUserDate, todayIST } from "@/lib/books/dates";
import { fm, fm2, fmtMoney, fmtPct, fmtQty, fq, parseUserNumber } from "@/lib/books/format";
import { deleteBatch, saveBatch } from "@/lib/books/actions";

export interface BatchRow extends SheetRow {
  batchNo: string;
  date: string | null;
  millId: string | null;
  inputCommodityId: string | null;
  inputQty: number | null;
  outputCommodityId: string | null;
  outputQty: number | null;
  notes: string | null;
  inputCost: number | null;
  processingCost: number | null;
  totalCost: number | null;
  costPerUnit: number | null;
  inputRate?: number;
  inputRateFrom?: string;
  expenseLines?: number;
}

function nextBatchNo(prev: string | undefined): string {
  const m = prev?.match(/^(.*?)(\d+)$/);
  if (!m) return "";
  return m[1] + String(+m[2] + 1).padStart(m[2].length, "0");
}

export function ProcessingSheet({
  rows,
  accounts,
  commodities,
}: {
  rows: BatchRow[];
  accounts: { id: string; name: string; group: string }[];
  commodities: { id: string; name: string; unit: string }[];
}) {
  const acc = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const com = useMemo(() => new Map(commodities.map((c) => [c.id, c])), [commodities]);
  const comOptions = useMemo<Option[]>(() => commodities.map((c) => ({ value: c.id, label: c.name, hint: c.unit })), [commodities]);
  const millOptions = useMemo<Option[]>(
    () => [
      ...accounts.filter((a) => a.group === "Mill / Service").map((a) => ({ value: a.id, label: a.name, hint: a.group, section: "Mills" })),
      ...accounts.filter((a) => a.group !== "Mill / Service").map((a) => ({ value: a.id, label: a.name, hint: a.group, section: "Others (milling for a customer)" })),
    ],
    [accounts],
  );

  const sheet = useSheet<BatchRow>({
    saved: rows,
    isEmpty: (r) => !r.inputCommodityId && !r.inputQty && !r.outputQty,
    blank: (key, prev) => ({
      key,
      id: null,
      batchNo: nextBatchNo(prev?.batchNo),
      date: todayIST(),
      millId: prev?.millId ?? null,
      inputCommodityId: prev?.inputCommodityId ?? null,
      inputQty: null,
      outputCommodityId: prev?.outputCommodityId ?? null,
      outputQty: null,
      notes: null,
      inputCost: null,
      processingCost: null,
      totalCost: null,
      costPerUnit: null,
    }),
    save: (r, newId) => saveBatch({ ...r, newId }),
    remove: deleteBatch,
    describe: (r) => `batch ${r.batchNo}`,
  });

  const columns = useMemo<GridColumn<BatchRow>[]>(() => {
    const num = (set: (r: BatchRow, n: number | null) => BatchRow, label: string) => (r: BatchRow, s: string) => {
      const n = parseUserNumber(s);
      return Number.isNaN(n) ? `${label} must be a number` : set(r, n);
    };
    const loss = (r: BatchRow) => (r.outputQty === null || r.inputQty === null ? null : r.inputQty - r.outputQty);
    return [
      { key: "batch", header: "Batch No", width: 80, kind: "text", sticky: true, text: (r) => r.batchNo, parse: (r, s) => ({ ...r, batchNo: s.trim() }) },
      {
        key: "date",
        header: "Date",
        width: 96,
        kind: "date",
        text: (r) => fmtDate(r.date),
        parse: (r, s) => {
          if (!s.trim()) return { ...r, date: null };
          const d = parseUserDate(s, r.date ?? todayIST());
          return d ? { ...r, date: d } : "Type a date like 05/08/2026";
        },
      },
      {
        key: "mill",
        header: "Mill / Processor",
        width: 160,
        kind: "select",
        text: (r) => (r.millId ? acc.get(r.millId)?.name ?? "?" : ""),
        value: (r) => r.millId,
        options: () => millOptions,
        choose: (r, v) => ({ ...r, millId: (v as string) || null }),
      },
      {
        key: "in",
        header: "INPUT commodity",
        width: 140,
        kind: "select",
        text: (r) => (r.inputCommodityId ? com.get(r.inputCommodityId)?.name ?? "?" : ""),
        value: (r) => r.inputCommodityId,
        options: () => comOptions,
        // picking the output commodity as input clears the output (a batch turns one thing into another)
        choose: (r, v) => {
          const id = (v as string) || null;
          return { ...r, inputCommodityId: id, outputCommodityId: r.outputCommodityId === id ? null : r.outputCommodityId };
        },
      },
      {
        key: "inQty",
        phone: 1,
        header: "Input Qty",
        width: 80,
        kind: "number",
        align: "right",
        text: (r) => fmtQty(r.inputQty),
        editText: (r) => (r.inputQty === null ? "" : String(r.inputQty)),
        parse: num((r, n) => ({ ...r, inputQty: n }), "Input qty"),
      },
      {
        key: "out",
        header: "OUTPUT commodity",
        width: 140,
        kind: "select",
        text: (r) => (r.outputCommodityId ? com.get(r.outputCommodityId)?.name ?? "?" : ""),
        value: (r) => r.outputCommodityId,
        options: (r) => comOptions.filter((o) => o.value !== r.inputCommodityId),
        choose: (r, v) => ({ ...r, outputCommodityId: (v as string) || null }),
      },
      {
        key: "outQty",
        phone: 2,
        header: "Output Qty",
        title: "Leave blank while the goods are still at the mill",
        width: 84,
        kind: "number",
        align: "right",
        text: (r) => (r.outputQty === null ? "" : fmtQty(r.outputQty) || "0"),
        editText: (r) => (r.outputQty === null ? "" : String(r.outputQty)),
        parse: num((r, n) => ({ ...r, outputQty: n }), "Output qty"),
        cellClass: (r) => (r.id && r.outputQty === null ? "bg-amber-50" : undefined),
      },
      {
        key: "loss",
        header: "Loss Qty",
        width: 72,
        kind: "readonly",
        align: "right",
        text: (r) => fmtQty(loss(r)),
        formula: (r) => (loss(r) === null ? "Type the Output Qty" : `Input Qty ${fq(r.inputQty)} − Output Qty ${fq(r.outputQty)} = ${fq(loss(r))}`),
      },
      {
        key: "lossPct",
        phone: 3,
        header: "Loss %",
        width: 64,
        kind: "readonly",
        align: "right",
        text: (r) => (loss(r) !== null && r.inputQty ? fmtPct(loss(r)! / r.inputQty) : ""),
        formula: (r) => (loss(r) !== null && r.inputQty ? `Loss Qty ${fq(loss(r))} ÷ Input Qty ${fq(r.inputQty)} = ${fmtPct(loss(r)! / r.inputQty)}` : null),
        cellClass: (r) => (loss(r) !== null && r.inputQty && loss(r)! / r.inputQty > 0.25 ? "font-semibold text-red-700" : undefined),
      },
      {
        key: "inCost",
        header: "Cost of input",
        width: 104,
        kind: "readonly",
        align: "right",
        text: (r) => fmtMoney(r.inputCost, { decimals: 0, blankZero: true }),
        formula: (r) =>
          r.id && r.inputRate !== undefined
            ? `Input Qty ${fq(r.inputQty)} × ${r.inputCommodityId ? com.get(r.inputCommodityId)?.name ?? "input" : "input"} ${r.inputRateFrom} ${fm2(r.inputRate)} = ${fm(r.inputCost)}`
            : null,
      },
      {
        key: "procCost",
        header: "Processing cost",
        title: "Expenses in the Daybook with this Batch No in Bill / Batch No",
        width: 104,
        kind: "readonly",
        align: "right",
        text: (r) => fmtMoney(r.processingCost, { decimals: 0, blankZero: true }),
        formula: (r) =>
          r.id
            ? `Total of ${r.expenseLines ?? 0} expense line(s) in the Daybook with Bill / Batch No "${r.batchNo}" = ${fm(r.processingCost)}`
            : null,
      },
      {
        key: "total",
        header: "TOTAL BATCH COST",
        width: 118,
        kind: "readonly",
        align: "right",
        text: (r) => fmtMoney(r.totalCost, { decimals: 0, blankZero: true }),
        formula: (r) => (r.id ? `Cost of input ${fm(r.inputCost)} + Processing cost ${fm(r.processingCost)} = ${fm(r.totalCost)}` : null),
      },
      {
        key: "cpu",
        phone: 4,
        header: "Cost per unit of output",
        width: 110,
        kind: "readonly",
        align: "right",
        text: (r) => fmtMoney(r.costPerUnit, { blankZero: true }),
        formula: (r) =>
          r.id && r.outputQty ? `TOTAL BATCH COST ${fm(r.totalCost)} ÷ Output Qty ${fq(r.outputQty)} = ${fm2(r.costPerUnit)}` : null,
      },
      { key: "notes", header: "Notes", width: 200, kind: "text", text: (r) => r.notes ?? "", parse: (r, s) => ({ ...r, notes: s.trim() || null }) },
    ];
  }, [acc, com, comOptions, millOptions]);

  const ref = useMemo(() => ({ rows: sheet.rows }), [sheet.rows]);
  const onChange = useCallback((_: number, r: BatchRow) => sheet.onChange(r), [sheet.onChange]);
  const onRowLeave = useCallback((i: number) => sheet.onRowLeave(ref.rows[i]), [sheet.onRowLeave, ref]);
  const onDeleteRow = useCallback((i: number) => sheet.onDelete(ref.rows[i]), [sheet.onDelete, ref]);
  const st = sheet.status;
  const rowEnd = useCallback(
    (r: BatchRow) => <RowStatusCell status={st.get(r.key)} canDelete={!!r.id || st.has(r.key)} onDelete={() => sheet.onDelete(r)} />,
    [st, sheet.onDelete],
  );
  const atMill = sheet.rows.filter((r) => r.id && r.outputQty === null);

  return (
    <div className="flex h-full flex-col px-3 pb-2 pt-3">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h1 className="page-title">Processing</h1>
        <span className="hidden text-sm text-gray-500 md:inline">
          One row per milling batch: fingers in, powder out. Put the Batch No on the mill charge in the Daybook and its cost lands here.
        </span>
        {atMill.length > 0 && (
          <span className="ml-auto rounded bg-amber-50 px-2 py-1 text-sm text-amber-800">
            Still at the mill: {atMill.map((r) => `${r.batchNo} (${fmtQty(r.inputQty)})`).join(", ")}
          </span>
        )}
      </div>
      <DataGrid
        className="flex-1"
        rows={sheet.rows}
        columns={columns}
        rowKey={(r) => r.key}
        onChange={onChange}
        onRowLeave={onRowLeave}
        status={sheet.status}
        onDeleteRow={onDeleteRow}
        rowEnd={rowEnd}
        rowEndWidth={44}
        startAt={{ row: sheet.rows.length - 1, col: 0 }}
      />
    </div>
  );
}
