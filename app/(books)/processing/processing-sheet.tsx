"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { DataGrid, type GridColumn, type Option } from "@/components/grid/data-grid";
import { useSheet, type SheetRow } from "@/components/grid/use-sheet";
import { RowStatusCell } from "@/components/grid/row-status";
import { Fold } from "@/components/fold";
import { cn } from "@/lib/utils";
import { checkLoss, lossPctOf, lossSummary, pairOf, twoStepLosses, usualLosses } from "@/lib/books/loss";
import { dateWarning, fmtDate, fmtMonth, parseUserDate, todayIST } from "@/lib/books/dates";
import { fm, fm2, fmtMoney, fmtPct, fmtQty, fq, parseUserNumber } from "@/lib/books/format";
import { deleteBatch, saveBatch } from "@/lib/books/actions";

/** How far above the usual loss a batch may be before it is flagged; each device keeps its choice. */
const ALLOW_KEY = "ledgewise-loss-allow";
const ALLOW = [1, 2, 3, 5];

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
  entered?: string;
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

  // ---- loss check: each batch against the usual loss of the same kind of processing ----
  const [allow, setAllow] = useState(2);
  useEffect(() => {
    const n = Number(localStorage.getItem(ALLOW_KEY));
    if (ALLOW.includes(n)) setAllow(n);
  }, []);
  const usual = useMemo(() => usualLosses(sheet.rows), [sheet.rows]);
  const check = useCallback((r: BatchRow) => checkLoss(r, usual, allow / 100), [usual, allow]);
  const badLoss = useCallback((r: BatchRow) => ["high", "gain"].includes(check(r).state), [check]);
  const wrongDate = useCallback((r: BatchRow) => dateWarning(r.date, todayIST(), r.entered), []);
  const flagged = useCallback((r: BatchRow) => badLoss(r) || !!wrongDate(r), [badLoss, wrongDate]);
  const unitOf = useCallback((id: string | null) => (id ? com.get(id)?.unit ?? "" : ""), [com]);
  const lossText = useCallback(
    (r: BatchRow) => {
      const c = check(r);
      const u = usual.get(pairOf(r));
      if (c.state === "ok") return "OK";
      if (c.state === "few") return "Too few batches to compare";
      if (c.state === "gain") return "More came out than went in - check the figures";
      if (c.state !== "high") return "";
      return u === undefined ? "Very high loss" : `HIGH: usual ${fmtPct(u)}, about ${fmtQty(c.extraQty)} ${unitOf(r.inputCommodityId)} extra lost`;
    },
    [check, usual, unitOf],
  );
  const checkText = useCallback(
    (r: BatchRow) => {
      const d = wrongDate(r);
      return !d ? lossText(r) : badLoss(r) ? `${d}. ${lossText(r)}` : d;
    },
    [wrongDate, badLoss, lossText],
  );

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
        cellClass: (r) => (wrongDate(r) ? "font-semibold text-red-700" : undefined),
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
        phone: 2,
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
        phone: 3,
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
        phone: 1,
        header: "Loss %",
        width: 64,
        kind: "readonly",
        align: "right",
        text: (r) => (loss(r) !== null && r.inputQty ? fmtPct(loss(r)! / r.inputQty) : ""),
        formula: (r) => (loss(r) !== null && r.inputQty ? `Loss Qty ${fq(loss(r))} ÷ Input Qty ${fq(r.inputQty)} = ${fmtPct(loss(r)! / r.inputQty)}` : null),
        cellClass: (r) => (badLoss(r) ? "font-semibold text-red-700" : undefined),
      },
      {
        key: "check",
        phone: 4,
        header: "Check",
        title: "Compares the loss with the usual loss of the same kind of processing, and looks for a wrong year in the date",
        width: 210,
        kind: "readonly",
        text: checkText,
        formula: (r) => {
          const u = usual.get(pairOf(r));
          const p = lossPctOf(r);
          if (p === null) return null;
          return u === undefined ? checkText(r) : `${checkText(r)}. Lost ${fmtPct(p)}; usual (middle batch) ${fmtPct(u)}; flagged above ${fmtPct(u + allow / 100)}`;
        },
        cellClass: (r) => (flagged(r) ? "font-medium text-red-700" : check(r).state === "ok" ? "text-green-700" : "text-gray-500"),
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
        phone: 5,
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
  }, [acc, com, comOptions, millOptions, usual, allow, check, checkText, flagged, badLoss, wrongDate]);

  // ---- filters ----
  const [pair, setPair] = useState("");
  const [mill, setMill] = useState("");
  const [month, setMonth] = useState("");
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const filtering = !!(pair || mill || month || flaggedOnly);
  const name = (id: string) => com.get(id)?.name ?? "?";
  const pairName = (p: string) => p.split(">").map(name).join(" → ");
  const choices = useMemo(() => {
    const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
    const saved = sheet.rows.filter((r) => r.id);
    return {
      pairs: uniq(saved.map(pairOf)),
      mills: uniq(saved.map((r) => r.millId)),
      months: uniq(saved.map((r) => r.date?.slice(0, 7))).sort().reverse(),
    };
  }, [sheet.rows]);
  // kind, mill and month: what the loss figures above the sheet are about
  const inScope = useMemo(
    () => sheet.rows.filter((r) => r.id && (!pair || pairOf(r) === pair) && (!mill || r.millId === mill) && (!month || r.date?.slice(0, 7) === month)),
    [sheet.rows, pair, mill, month],
  );
  const display = useMemo(() => {
    if (!filtering) return sheet.rows;
    const show = new Set(inScope.filter((r) => !flaggedOnly || flagged(r)).map((r) => r.key));
    // a row being changed stays until it is saved, and the blank row is always there
    return sheet.rows.filter((r) => !r.id || show.has(r.key) || (sheet.status.has(r.key) && sheet.status.get(r.key)!.state !== "saved"));
  }, [sheet.rows, sheet.status, filtering, inScope, flaggedOnly, flagged]);
  const summary = useMemo(() => lossSummary(inScope, usual, allow / 100), [inScope, usual, allow]);
  const twoStep = useMemo(() => twoStepLosses(summary), [summary]);
  const toCheck = inScope.filter(flagged).length;
  const rowClass = useCallback((r: BatchRow) => (flagged(r) ? "[&>td]:bg-red-50" : undefined), [flagged]);

  const ref = useMemo(() => ({ rows: display }), [display]);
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
      <div className="no-print mb-2 flex flex-wrap items-center gap-2 text-sm">
        <select className="field min-w-0 max-md:basis-full" value={pair} onChange={(e) => setPair(e.target.value)} aria-label="Kind of processing">
          <option value="">All processing</option>
          {choices.pairs.map((p) => (
            <option key={p} value={p}>
              {pairName(p)}
            </option>
          ))}
        </select>
        <select className="field min-w-0 max-md:flex-1" value={mill} onChange={(e) => setMill(e.target.value)} aria-label="Mill">
          <option value="">All mills</option>
          {choices.mills.map((m) => (
            <option key={m} value={m}>
              {acc.get(m)?.name ?? "?"}
            </option>
          ))}
        </select>
        <select className="field min-w-0 max-md:flex-1" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
          <option value="">All months</option>
          {choices.months.map((m) => (
            <option key={m} value={m}>
              {fmtMonth(m)}
            </option>
          ))}
        </select>
        <label className={cn("flex items-center gap-1.5 rounded px-2 py-1", toCheck ? "bg-red-50 text-red-700" : "text-gray-500")}>
          <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} />
          To check only ({toCheck})
        </label>
        <label className="flex items-center gap-1.5 text-gray-500">
          Above usual by
          <select
            className="field"
            value={allow}
            onChange={(e) => {
              localStorage.setItem(ALLOW_KEY, e.target.value);
              setAllow(Number(e.target.value));
            }}
          >
            {ALLOW.map((n) => (
              <option key={n} value={n}>
                {n}%
              </option>
            ))}
          </select>
        </label>
        {filtering && (
          <button
            type="button"
            className="text-amber-800 underline"
            onClick={() => {
              setPair("");
              setMill("");
              setMonth("");
              setFlaggedOnly(false);
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      {summary.length > 0 && (
        <Fold className="mb-2" label={summary.length === 1 ? `Loss ${fmtPct(summary[0].lossPct)} · ${toCheck} to check` : `Loss % by type · ${toCheck} to check`}>
          <div className="max-h-56 overflow-auto rounded border border-gray-300 bg-white md:w-fit">
            <table className="sheet sheet-fix1 w-full">
              <thead>
                <tr>
                  <th>Loss by processing</th>
                  <th className="num" title="Total lost ÷ total input">Loss %</th>
                  <th className="num" title="The middle batch, over all mills and months">Usual</th>
                  <th className="num">Highest</th>
                  <th className="num">To check</th>
                  <th className="num" title="Lost beyond the usual, in the batches to check">Extra lost</th>
                  <th className="num">Batches</th>
                  <th className="num">Input Qty</th>
                  <th className="num">Output Qty</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((s) => (
                  <tr key={s.pair}>
                    <td className="max-md:!whitespace-normal" title={pairName(s.pair)}>{pairName(s.pair)}</td>
                    <td className="num font-semibold">{fmtPct(s.lossPct)}</td>
                    <td className="num">{s.usual === null ? "-" : fmtPct(s.usual)}</td>
                    <td className="num">{fmtPct(s.highest)}</td>
                    <td className={cn("num", s.flagged > 0 && "font-semibold text-red-700")}>{s.flagged || "-"}</td>
                    <td className="num">{s.extraQty ? `${fmtQty(s.extraQty)} ${unitOf(s.pair.split(">")[0])}` : "-"}</td>
                    <td className="num">{s.batches}</td>
                    <td className="num">{fmtQty(s.inputQty)}</td>
                    <td className="num">{fmtQty(s.outputQty)}</td>
                  </tr>
                ))}
                {twoStep.map((t) => (
                  <tr key={t.ids.join()} title="Both steps together, worked out from their loss %">
                    <td className="max-md:!whitespace-normal" title={t.ids.map(name).join(" → ")}>{t.ids.map(name).join(" → ")}</td>
                    <td className="num font-semibold">{fmtPct(t.lossPct)}</td>
                    <td colSpan={7} className="text-gray-500">
                      both steps together
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>
      )}
      <DataGrid
        className="flex-1"
        rows={display}
        rowClass={rowClass}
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
