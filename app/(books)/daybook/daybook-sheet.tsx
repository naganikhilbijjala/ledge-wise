"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Pencil, Plus, Search } from "lucide-react";
import { DataGrid, type GridColumn, type Option } from "@/components/grid/data-grid";
import { useSheet, type SheetRow } from "@/components/grid/use-sheet";
import { RowStatusCell } from "@/components/grid/row-status";
import { checkEntry, gstOf, type BookType } from "@/lib/books/engine";
import { addDays, fmtDate, fmtMonth, parseUserDate } from "@/lib/books/dates";
import { fm2, fmtMoney, fmtQty, fq, parseUserNumber } from "@/lib/books/format";
import { deleteEntry, saveEntry } from "@/lib/books/actions";
import { vchLabel, type VchNumber } from "@/lib/books/voucher";
import { cn } from "@/lib/utils";
import { applyType, fromChoices, partyChoices, setFrom, setTo, toChoices, type Acc } from "./entry-logic";
import { EntryForm } from "./entry-form";

export interface EntryRow extends SheetRow, VchNumber {
  voucherNo: number | null;
  date: string | null;
  typeId: string | null;
  fromId: string | null;
  toId: string | null;
  amount: number | null;
  gstRate: number | null;
  gstOverride: number | null;
  billNo: string | null;
  partyId: string | null;
  commodityId: string | null;
  qty: number | null;
  narration: string | null;
  entered?: string;
}

interface Props {
  rows: EntryRow[];
  month: string;
  months: string[];
  onlyProblems: boolean;
  today: string;
  accounts: Acc[];
  types: BookType[];
  commodities: { id: string; name: string; unit: string }[];
  batchNos: string[];
  gstAccountId: string | null;
  typeDefaults: Record<string, { fromId: string | null; toId: string | null }>;
}

const isEmptyRow = (r: EntryRow) =>
  !r.typeId && !r.fromId && !r.toId && r.amount === null && !r.narration && !r.billNo && !r.qty && !r.commodityId;

function numParse<R>(set: (r: R, n: number | null) => R, label: string) {
  return (r: R, input: string) => {
    const n = parseUserNumber(input);
    if (Number.isNaN(n)) return `${label} must be a number`;
    return set(r, n);
  };
}

export function DaybookSheet(p: Props) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [problemsOnly, setProblemsOnly] = useState(p.onlyProblems);
  /** undefined = closed, null = new entry, row = edit that row */
  const [form, setForm] = useState<EntryRow | null | undefined>(undefined);
  const [flash, setFlash] = useState<string | null>(null);

  const acc = useMemo(() => new Map(p.accounts.map((a) => [a.id, a])), [p.accounts]);
  const types = useMemo(() => new Map(p.types.map((t) => [t.id, t])), [p.types]);
  const com = useMemo(() => new Map(p.commodities.map((c) => [c.id, c])), [p.commodities]);
  const ctx = useMemo(() => ({ today: p.today, batchNos: new Set(p.batchNos.map((b) => b.trim().toLowerCase())) }), [p.today, p.batchNos]);
  const ix = useMemo(() => ({ account: acc, type: types }), [acc, types]);

  const check = useCallback((r: EntryRow) => (isEmptyRow(r) && !r.id ? "" : checkEntry(ix, r, ctx)), [ix, ctx]);
  const isSale = useCallback((r: EntryRow) => acc.get(r.fromId ?? "")?.group === "Income", [acc]);
  const gst = useCallback(
    (r: EntryRow) => (r.amount === null ? 0 : gstOf({ amount: r.amount, gstRate: r.gstRate, gstOverride: r.gstOverride })),
    [],
  );

  // Rows already there when the page opened. A new line is dated today (India) - only a line
  // you have just added carries its date to the next one, for typing several lines of one day.
  const [opened] = useState(() => new Set(p.rows.map((r) => r.id)));
  const sheet = useSheet<EntryRow>({
    saved: p.rows,
    isEmpty: isEmptyRow,
    blank: (key, prev) => ({
      key,
      id: null,
      voucherNo: null,
      vchSeries: null,
      vchYear: null,
      vchNo: null,
      date: prev?.id && !opened.has(prev.id) ? prev.date : p.today,
      typeId: null,
      fromId: null,
      toId: null,
      amount: null,
      gstRate: null,
      gstOverride: null,
      billNo: null,
      partyId: null,
      commodityId: null,
      qty: null,
      narration: null,
    }),
    save: async (r, newId) => {
      const res = await saveEntry({ ...r, newId });
      if (!res.ok) return res;
      const { id, ...patch } = res.data;
      return { ok: true, data: { id, patch } };
    },
    remove: deleteEntry,
    describe: (r) => `voucher ${vchLabel(r)}`,
  });

  // Cascading dropdowns: the Transaction Type decides which accounts FROM / TO may list.
  const toOpts = useCallback((c: ReturnType<typeof fromChoices>): Option[] => c, []);

  const typeOptions = useMemo<Option[]>(
    () => p.types.filter((t) => t.isActive).map((t) => ({ value: t.id, label: t.name })),
    [p.types],
  );
  const commodityOptions = useMemo<Option[]>(
    () => p.commodities.map((c) => ({ value: c.id, label: c.name, hint: c.unit })),
    [p.commodities],
  );

  const columns = useMemo<GridColumn<EntryRow>[]>(() => {
    const name = (id: string | null) => (id ? acc.get(id)?.name ?? "?" : "");
    return [
      {
        key: "date",
        header: "Date",
        width: 100,
        kind: "date",
        sticky: true,
        text: (r) => fmtDate(r.date),
        parse: (r, s) => {
          const d = parseUserDate(s, r.date ?? p.today);
          return d ? { ...r, date: d } : "Type a date like 05/08/2026 (or just 5 for this month)";
        },
      },
      {
        key: "vch",
        header: "Vch No",
        title: "S = sale, P = purchase, V = all others. Each is numbered on its own and starts again every 1 April.",
        width: 74,
        kind: "readonly",
        text: (r) => vchLabel(r),
      },
      {
        key: "type",
        header: "Transaction Type",
        width: 176,
        kind: "select",
        text: (r) => (r.typeId ? types.get(r.typeId)?.name ?? "?" : ""),
        value: (r) => r.typeId,
        options: () => typeOptions,
        // a new type drops FROM / TO the new rule does not allow, then fills obvious ones
        choose: (r, v) => applyType(r, (v as string) || null, p.accounts, types, p.typeDefaults),
      },
      {
        key: "from",
        phone: 2,
        header: "FROM (goes out of)",
        title: "Money / goods GOES OUT of this account (credit side)",
        width: 196,
        kind: "select",
        text: (r) => name(r.fromId),
        value: (r) => r.fromId,
        options: (r) => toOpts(fromChoices(p.accounts, types.get(r.typeId ?? ""), r)),
        choose: (r, v) => setFrom(r, (v as string) || null),
      },
      {
        key: "to",
        phone: 3,
        header: "TO (comes in to)",
        title: "Money / goods COMES IN to this account (debit side)",
        width: 196,
        kind: "select",
        text: (r) => name(r.toId),
        value: (r) => r.toId,
        options: (r) => toOpts(toChoices(p.accounts, types.get(r.typeId ?? ""), r)),
        choose: (r, v) => setTo(r, (v as string) || null),
      },
      {
        key: "amount",
        phone: 1,
        header: "Amount (Rs)",
        width: 108,
        kind: "number",
        align: "right",
        text: (r) => fmtMoney(r.amount),
        editText: (r) => (r.amount === null ? "" : String(r.amount)),
        parse: numParse((r, n) => ({ ...r, amount: n }), "Amount"),
      },
      {
        key: "gstRate",
        header: "GST %",
        title: "Type 5, 12 or 18. Leave blank for no GST.",
        width: 58,
        kind: "number",
        align: "right",
        text: (r) => (r.gstRate === null ? "" : String(r.gstRate)),
        parse: numParse((r, n) => ({ ...r, gstRate: n, gstOverride: n === null ? null : r.gstOverride }), "GST %"),
      },
      {
        key: "gst",
        header: "GST (Rs)",
        title: "Worked out from GST %. Type over it if the invoice shows a different figure; clear it to go back to automatic.",
        width: 88,
        kind: "number",
        align: "right",
        text: (r) => fmtMoney(gst(r), { blankZero: true }),
        editText: (r) => (r.gstOverride === null ? "" : String(r.gstOverride)),
        parse: numParse((r, n) => ({ ...r, gstOverride: n }), "GST"),
        formula: (r) =>
          r.gstOverride !== null
            ? null
            : r.gstRate && r.amount
              ? `Amount ${fm2(r.amount)} × GST ${r.gstRate < 1 ? r.gstRate * 100 : r.gstRate}% = ${fm2(gst(r))}  (type over it to use the invoice figure)`
              : null,
        cellClass: (r) => (r.gstOverride === null ? "text-gray-500" : "font-medium text-amber-800"),
      },
      {
        key: "total",
        header: "Total with GST",
        width: 108,
        kind: "readonly",
        align: "right",
        text: (r) => (gst(r) ? fmtMoney((r.amount ?? 0) + gst(r)) : ""),
        formula: (r) => (gst(r) ? `Amount ${fm2(r.amount)} + GST ${fm2(gst(r))} = ${fm2((r.amount ?? 0) + gst(r))}` : null),
      },
      {
        key: "bill",
        header: "Bill / Batch No",
        width: 96,
        kind: "text",
        text: (r) => r.billNo ?? "",
        parse: (r, s) => ({ ...r, billNo: s.trim() || null }),
      },
      {
        key: "party",
        header: "Party",
        title: "WHO the row is about, e.g. the lender on an Interest Paid row",
        width: 150,
        kind: "select",
        text: (r) => name(r.partyId),
        value: (r) => r.partyId,
        options: (r) => toOpts(partyChoices(p.accounts, types.get(r.typeId ?? ""), r)),
        choose: (r, v) => ({ ...r, partyId: (v as string) || null }),
      },
      {
        key: "commodity",
        header: "Commodity",
        width: 132,
        kind: "select",
        text: (r) => (r.commodityId ? com.get(r.commodityId)?.name ?? "?" : ""),
        value: (r) => r.commodityId,
        options: () => commodityOptions,
        choose: (r, v) => ({ ...r, commodityId: (v as string) || null }),
      },
      {
        key: "qty",
        header: "Quantity",
        title: "Only on the line where goods physically moved (purchase or sale). Never on payment lines.",
        width: 76,
        kind: "number",
        align: "right",
        text: (r) => fmtQty(r.qty),
        editText: (r) => (r.qty === null ? "" : String(r.qty)),
        parse: numParse((r, n) => ({ ...r, qty: n || null }), "Quantity"),
      },
      {
        key: "unit",
        header: "Unit",
        width: 60,
        kind: "readonly",
        text: (r) => (r.commodityId && r.qty ? com.get(r.commodityId)?.unit ?? "" : ""),
        formula: (r) => (r.commodityId && r.qty ? `The unit of ${com.get(r.commodityId)?.name ?? "the commodity"} (set on the Stock page)` : null),
      },
      {
        key: "rate",
        header: "Rate / unit",
        width: 88,
        kind: "readonly",
        align: "right",
        text: (r) => (r.qty && r.amount ? fmtMoney(r.amount / r.qty) : ""),
        formula: (r) => (r.qty && r.amount ? `Amount ${fm2(r.amount)} ÷ Quantity ${fq(r.qty)} = ${fm2(r.amount / r.qty)}` : null),
      },
      {
        key: "narration",
        phone: 4,
        header: "Narration",
        title: "Needed only where the type does not say what it was for (Narration? on the Rules page). Otherwise optional.",
        width: 220,
        kind: "text",
        text: (r) => r.narration ?? "",
        parse: (r, s) => ({ ...r, narration: s.trim() || null }),
      },
      {
        key: "due",
        header: "Due Date",
        width: 84,
        kind: "readonly",
        text: (r) => {
          const t = types.get(r.typeId ?? "");
          const c = acc.get(r.toId ?? "");
          return t?.needsBill && c?.group === "Customer" && c.creditDays && r.date ? fmtDate(addDays(r.date, c.creditDays)) : "";
        },
        formula: (r) => {
          const t = types.get(r.typeId ?? "");
          const c = acc.get(r.toId ?? "");
          if (!(t?.needsBill && c?.group === "Customer" && r.date)) return "Only for credit sales to a customer";
          return c.creditDays
            ? `Date ${fmtDate(r.date)} + ${c.name}'s Credit Days ${c.creditDays} = ${fmtDate(addDays(r.date, c.creditDays))}`
            : `${c.name} has no Credit Days in Masters`;
        },
      },
      {
        key: "check",
        header: "Check",
        width: 230,
        kind: "readonly",
        text: check,
        formula: (r) => {
          const c = check(r);
          if (!c) return null;
          const t = types.get(r.typeId ?? "");
          const rule = t ? `${t.name} allows FROM: ${t.fromGroups.join(", ") || "any"}; TO: ${t.toGroups.join(", ") || "any"}` : "";
          return c === "OK" ? `OK - the accounts fit the rule. ${rule}` : `${c}. ${rule}`;
        },
        cellClass: (r) => {
          const c = check(r);
          return c === "OK" ? "text-green-700" : c ? "font-medium text-red-700" : undefined;
        },
      },
    ];
  }, [acc, types, com, typeOptions, commodityOptions, toOpts, check, gst, p.accounts, p.today, p.typeDefaults]);

  const needle = q.trim().toLowerCase();
  const display = useMemo(() => {
    if (!needle && !problemsOnly) return sheet.rows;
    const last = sheet.rows[sheet.rows.length - 1];
    const match = (r: EntryRow) => {
      if (problemsOnly && check(r) === "OK") return false;
      if (!needle) return true;
      const hay = [
        vchLabel(r),
        fmtDate(r.date),
        types.get(r.typeId ?? "")?.name,
        acc.get(r.fromId ?? "")?.name,
        acc.get(r.toId ?? "")?.name,
        acc.get(r.partyId ?? "")?.name,
        com.get(r.commodityId ?? "")?.name,
        r.billNo,
        r.narration,
        r.amount === null ? "" : String(r.amount),
      ]
        .join(" ")
        .toLowerCase();
      return needle.split(/\s+/).every((w) => hay.includes(w));
    };
    return [...sheet.rows.slice(0, -1).filter(match), last];
  }, [sheet.rows, needle, problemsOnly, check, types, acc, com]);

  const shown = display.length - 1;
  const problems = sheet.rows.filter((r) => r.id && check(r) !== "OK").length;
  const total = display.slice(0, -1).reduce((s, r) => s + (r.amount ?? 0), 0);

  const displayRef = useMemo(() => ({ rows: display }), [display]);
  const onChange = useCallback((_: number, row: EntryRow) => sheet.onChange(row), [sheet.onChange]);
  const onRowLeave = useCallback((i: number) => sheet.onRowLeave(displayRef.rows[i]), [sheet.onRowLeave, displayRef]);
  const onDeleteRow = useCallback((i: number) => sheet.onDelete(displayRef.rows[i]), [sheet.onDelete, displayRef]);
  const rowClass = useCallback((r: EntryRow) => {
    const c = check(r);
    return c && c !== "OK" ? "[&>td]:bg-red-50" : undefined;
  }, [check]);
  const status = sheet.status;
  const rowEnd = useCallback(
    (r: EntryRow) => (
      <span className="flex items-center justify-center gap-1">
        {r.id && (
          <button
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => setForm(r)}
            className="text-gray-400 hover:text-amber-700"
            title="Edit in a form"
            tabIndex={-1}
          >
            <Pencil size={13} />
          </button>
        )}
        <RowStatusCell status={status.get(r.key)} canDelete={!!r.id || status.has(r.key)} onDelete={() => sheet.onDelete(r)} />
      </span>
    ),
    [status, sheet.onDelete],
  );

  return (
    <div className="flex h-full flex-col px-3 pb-2 pt-3">
      <div className="no-print mb-2 flex flex-wrap items-center gap-2">
        <h1 className="page-title mr-2">Daybook</h1>
        <button
          onClick={() => setForm(null)}
          className="flex items-center gap-1 rounded bg-amber-500 px-3 py-1 text-sm font-medium text-white hover:bg-amber-600"
          title="Add an entry using a form (or type straight into the empty row at the bottom)"
        >
          <Plus size={15} /> New entry
        </button>
        <select
          className="field"
          value={p.month}
          onChange={(e) => router.push(`/daybook?month=${e.target.value}`)}
          aria-label="Show month"
        >
          {[...p.months].reverse().map((m) => (
            <option key={m} value={m}>
              {fmtMonth(m)}
              {m > p.today.slice(0, 7) ? " ⚠ future date - check" : ""}
            </option>
          ))}
          <option value="all">All months</option>
        </select>
        <div className="relative">
          <Search size={14} className="absolute left-2 top-2 text-gray-400" />
          <input className="field w-56 pl-7" placeholder="Search name, bill, narration..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className={cn("flex items-center gap-1.5 rounded px-2 py-1 text-sm", problems ? "bg-red-50 text-red-700" : "text-gray-500")}>
          <input type="checkbox" checked={problemsOnly} onChange={(e) => setProblemsOnly(e.target.checked)} />
          {problems ? `${problems} row(s) need fixing` : "No errors - every entry is valid"}
        </label>
        <span className="ml-auto text-sm text-gray-500">
          {shown} entries · total {fmtMoney(total, { decimals: 0 })}
          {sheet.dirtyCount > 0 && <span className="ml-2 text-amber-700">· {sheet.dirtyCount} unsaved</span>}
          {flash && <span className="ml-2 text-green-700">· {flash}</span>}
        </span>
        <a href={`/api/export?month=${p.month}`} className="flex items-center gap-1 rounded border border-gray-300 bg-white px-2 py-1 text-sm hover:bg-gray-50">
          <Download size={14} /> Excel
        </a>
      </div>
      <DataGrid
        className="flex-1"
        rows={display}
        columns={columns}
        rowKey={(r) => r.key}
        onChange={onChange}
        onRowLeave={onRowLeave}
        status={sheet.status}
        onDeleteRow={onDeleteRow}
        rowClass={rowClass}
        rowEnd={rowEnd}
        rowEndWidth={62}
        startAt={{ row: display.length - 1, col: 0 }}
      />
      {form !== undefined && (
        <EntryForm
          entry={form}
          defaultDate={sheet.rows[sheet.rows.length - 1]?.date ?? p.today}
          today={p.today}
          accounts={p.accounts}
          types={p.types}
          commodities={p.commodities}
          batchNos={p.batchNos}
          typeDefaults={p.typeDefaults}
          onClose={() => setForm(undefined)}
          onSaved={(msg) => {
            setFlash(msg);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
