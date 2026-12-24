"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { DataGrid, type GridColumn, type Option } from "@/components/grid/data-grid";
import { useSheet, type SheetRow } from "@/components/grid/use-sheet";
import { RowStatusCell } from "@/components/grid/row-status";
import { GROUPS } from "@/lib/books/constants";
import { fm2, fmtDrCr, fmtMoney, parseUserNumber, round2 } from "@/lib/books/format";
import { deleteAccount, saveAccount } from "@/lib/books/actions";
import { cn } from "@/lib/utils";

export interface AccountRow extends SheetRow {
  name: string;
  group: string;
  opening: number | null;
  drcr: "Dr" | "Cr";
  creditDays: number | null;
  phone: string | null;
  interestRate: number | null;
  debtsSheetBalance: number | null;
  isFinanceCost: boolean;
  isActive: boolean;
  notes: string | null;
  balance: number;
  dr?: number;
  cr?: number;
  used: number;
}

const GROUP_OPTIONS: Option[] = GROUPS.map((g) => ({ value: g, label: g }));
const DRCR: Option[] = [
  { value: "Dr", label: "Dr", hint: "they owe you / you hold it" },
  { value: "Cr", label: "Cr", hint: "you owe it" },
];

function num<R>(set: (r: R, n: number | null) => R, label: string) {
  return (r: R, s: string) => {
    const n = parseUserNumber(s);
    return Number.isNaN(n) ? `${label} must be a number` : set(r, n);
  };
}

export function MastersSheet({ rows, totalOpening, gstAccountId }: { rows: AccountRow[]; totalOpening: number; gstAccountId: string | null }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const sheet = useSheet<AccountRow>({
    saved: rows,
    isEmpty: (r) => !r.name.trim(),
    blank: (key, prev) => ({
      key,
      id: null,
      name: "",
      group: group || prev?.group || "Customer",
      opening: null,
      drcr: "Dr",
      creditDays: null,
      phone: null,
      interestRate: null,
      debtsSheetBalance: null,
      isFinanceCost: false,
      isActive: true,
      notes: null,
      balance: 0,
      used: 0,
    }),
    save: (r) =>
      saveAccount({
        id: r.id,
        name: r.name,
        group: r.group,
        openingBalance: r.opening === null ? 0 : r.drcr === "Cr" ? -r.opening : r.opening,
        creditDays: r.creditDays,
        phone: r.phone,
        notes: r.notes,
        interestRate: r.interestRate,
        debtsSheetBalance: r.debtsSheetBalance,
        isFinanceCost: r.isFinanceCost,
        isActive: r.isActive,
      }),
    remove: deleteAccount,
    describe: (r) => `account "${r.name}"`,
  });

  const columns = useMemo<GridColumn<AccountRow>[]>(
    () => [
      {
        key: "name",
        header: "Account Name",
        width: 230,
        kind: "text",
        sticky: true,
        text: (r) => r.name,
        parse: (r, s) => (s.trim() ? { ...r, name: s.trim() } : "The name cannot be blank"),
        render: (r) => (
          <span className={cn(!r.isActive && "text-gray-400 line-through")}>
            {r.name}
            {r.id === gstAccountId && <span className="ml-1 rounded bg-blue-100 px-1 text-[10px] text-blue-800">GST</span>}
          </span>
        ),
      },
      {
        key: "group",
        phone: 2,
        header: "Group",
        width: 140,
        kind: "select",
        text: (r) => r.group,
        value: (r) => r.group,
        options: () => GROUP_OPTIONS,
        choose: (r, v) => ({ ...r, group: (v as string) || r.group }),
      },
      {
        key: "opening",
        header: "Opening Balance",
        width: 120,
        kind: "number",
        align: "right",
        text: (r) => fmtMoney(r.opening, { blankZero: true }),
        editText: (r) => (r.opening ? String(r.opening) : ""),
        parse: num((r, n) => ({ ...r, opening: n === null ? null : Math.abs(n), drcr: n !== null && n < 0 ? "Cr" : r.drcr }), "Opening"),
      },
      {
        key: "drcr",
        header: "Dr / Cr",
        width: 58,
        kind: "select",
        text: (r) => (r.opening ? r.drcr : ""),
        value: (r) => r.drcr,
        options: () => DRCR,
        choose: (r, v) => ({ ...r, drcr: v === "Cr" ? "Cr" : "Dr" }),
      },
      {
        key: "creditDays",
        header: "Credit Days",
        title: "Days a customer gets to pay (30, 60, 90). Makes the overdue warnings work.",
        width: 78,
        kind: "number",
        align: "right",
        text: (r) => (r.creditDays === null ? "" : String(r.creditDays)),
        parse: num((r, n) => ({ ...r, creditDays: n === null ? null : Math.round(n) }), "Credit days"),
      },
      {
        key: "phone",
        header: "Phone",
        width: 110,
        kind: "text",
        text: (r) => r.phone ?? "",
        parse: (r, s) => ({ ...r, phone: s.trim() || null }),
      },
      {
        key: "rate",
        header: "Interest % / yr",
        title: "Type 15 for 15% a year. Used for lenders and bank overdrafts.",
        width: 92,
        kind: "number",
        align: "right",
        text: (r) => (r.interestRate === null ? "" : `${round2(r.interestRate * 100)}%`),
        editText: (r) => (r.interestRate === null ? "" : String(round2(r.interestRate * 100))),
        parse: (r, s) => {
          const n = parseUserNumber(s.replace("%", ""));
          if (Number.isNaN(n)) return "Interest must be a number like 15";
          return { ...r, interestRate: n === null ? null : n / 100 };
        },
      },
      {
        key: "finance",
        header: "Finance cost",
        title: "Expense accounts for interest - shown under FINANCE COST in the P&L, not operating expenses.",
        width: 92,
        kind: "checkbox",
        align: "center",
        readOnly: (r) => r.group !== "Expense",
        text: (r) => (r.isFinanceCost ? "Yes" : ""),
        value: (r) => r.isFinanceCost,
        choose: (r, v) => ({ ...r, isFinanceCost: !!v }),
      },
      {
        key: "active",
        header: "Active",
        title: "Untick to hide from the Daybook dropdowns. Old entries stay.",
        width: 54,
        kind: "checkbox",
        align: "center",
        text: (r) => (r.isActive ? "Yes" : "No"),
        value: (r) => r.isActive,
        choose: (r, v) => ({ ...r, isActive: !!v }),
      },
      {
        key: "notes",
        header: "Notes",
        width: 260,
        kind: "text",
        text: (r) => r.notes ?? "",
        parse: (r, s) => ({ ...r, notes: s.trim() || null }),
      },
      {
        key: "balance",
        phone: 1,
        header: "Balance now",
        width: 130,
        kind: "readonly",
        align: "right",
        text: (r) => (r.id ? fmtDrCr(r.balance) : ""),
        formula: (r) =>
          r.id
            ? `Opening ${fmtDrCr(r.opening ? (r.drcr === "Cr" ? -r.opening : r.opening) : 0)} + Debits ${fm2(r.dr)} (lines TO it) − Credits ${fm2(r.cr)} (lines FROM it) = ${fmtDrCr(r.balance)}`
            : null,
        render: (r) =>
          r.id ? (
            <Link href={`/ledger?account=${r.id}`} className="hover:text-amber-700 hover:underline" onMouseDown={(e) => e.stopPropagation()}>
              {fmtDrCr(r.balance)}
            </Link>
          ) : null,
      },
      {
        key: "used",
        header: "Entries",
        width: 62,
        kind: "readonly",
        align: "right",
        text: (r) => (r.used ? String(r.used) : ""),
        formula: (r) => (r.id ? `Daybook lines that use ${r.name} as FROM, TO or Party = ${r.used}` : null),
      },
    ],
    [gstAccountId],
  );

  const needle = q.trim().toLowerCase();
  const display = useMemo(() => {
    if (!needle && !group) return sheet.rows;
    const last = sheet.rows[sheet.rows.length - 1];
    return [...sheet.rows.slice(0, -1).filter((r) => (!group || r.group === group) && (!needle || r.name.toLowerCase().includes(needle))), last];
  }, [sheet.rows, needle, group]);
  const ref = useMemo(() => ({ rows: display }), [display]);
  const onChange = useCallback((_: number, r: AccountRow) => sheet.onChange(r), [sheet.onChange]);
  const onRowLeave = useCallback((i: number) => sheet.onRowLeave(ref.rows[i]), [sheet.onRowLeave, ref]);
  const onDeleteRow = useCallback((i: number) => sheet.onDelete(ref.rows[i]), [sheet.onDelete, ref]);
  const st = sheet.status;
  const rowEnd = useCallback(
    (r: AccountRow) => <RowStatusCell status={st.get(r.key)} canDelete={(!!r.id && !r.used) || st.has(r.key)} onDelete={() => sheet.onDelete(r)} />,
    [st, sheet.onDelete],
  );
  const off = round2(totalOpening);

  return (
    <div className="flex h-full flex-col px-3 pb-2 pt-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h1 className="page-title mr-2">Masters</h1>
        <select className="field" value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">All groups</option>
          {GROUPS.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <div className="relative">
          <Search size={14} className="absolute left-2 top-2 text-gray-400" />
          <input className="field w-52 pl-7" placeholder="Search name..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <span className="hidden text-sm text-gray-500 md:inline">Add a new person, bank or expense head on the blank row at the bottom. Renaming is safe - every entry follows.</span>
        <span className={cn("ml-auto rounded px-2 py-1 text-sm", off === 0 ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700")}>
          Opening balances: {off === 0 ? "Dr = Cr, OK" : `off by ${fmtDrCr(off)}`}
        </span>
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
        rowEnd={rowEnd}
        rowEndWidth={44}
      />
    </div>
  );
}
