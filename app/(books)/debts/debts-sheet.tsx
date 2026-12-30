"use client";

import { useCallback, useMemo, useState } from "react";
import { DataGrid, type GridColumn, type Option } from "@/components/grid/data-grid";
import { useSheet, type SheetRow } from "@/components/grid/use-sheet";
import { MoreText } from "@/components/fold";
import { RowStatusCell } from "@/components/grid/row-status";
import { DEBT_KINDS, FREQUENCIES } from "@/lib/books/debts";
import { fmtDate, parseUserDate, todayIST } from "@/lib/books/dates";
import { fm, fmtMoney, fmtPct, parseUserNumber, round2 } from "@/lib/books/format";
import { deleteDebt, saveDebt } from "@/lib/books/actions";
import { cn } from "@/lib/utils";

export interface DebtRowUI extends SheetRow {
  name: string;
  kind: string;
  amount: number | null;
  /** Linked overdraft: the amount is its Daybook balance (read only). */
  fromBooks: boolean;
  paidBefore: number | null;
  rate: number | null;
  frequency: string;
  dueMonth: number | null;
  dueDay: number | null;
  emi: number | null;
  limit: number | null;
  takenOn: string | null;
  settledTo: string | null;
  status: string;
  clearedOn: string | null;
  accountId: string | null;
  coversId: string | null;
  notes: string | null;
  // from the money log (read only)
  principalLogged: number;
  interestPaid: number;
  lastPayment: string | null;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const KIND_OPTIONS: Option[] = DEBT_KINDS.map((k) => ({
  value: k,
  label: k,
  hint:
    k === "Overdraft"
      ? "bank OD: amount comes from the Daybook"
      : k === "EMI loan"
        ? "fixed EMI every month"
        : k === "Lent out"
          ? "money others owe us - not counted in the debt"
          : undefined,
}));
const FREQ_OPTIONS: Option[] = FREQUENCIES.map((f) => ({ value: f, label: f }));
const MONTH_OPTIONS: Option[] = [{ value: "", label: "(none)" }, ...MONTH_NAMES.map((m, i) => ({ value: String(i + 1), label: m }))];
const STATUS_OPTIONS: Option[] = [
  { value: "Active", label: "Active" },
  { value: "Cleared", label: "Cleared", hint: "fully paid off" },
];

const owedOf = (r: DebtRowUI) => (r.amount ?? 0) - (r.paidBefore ?? 0) - r.principalLogged;
const live = (r: DebtRowUI) => r.status !== "Cleared";

function num<R>(set: (r: R, n: number | null) => R, label: string) {
  return (r: R, s: string) => {
    const n = parseUserNumber(s);
    return Number.isNaN(n) ? `${label} must be a number` : set(r, n);
  };
}
function date<R>(set: (r: R, d: string | null) => R) {
  return (r: R, s: string) => {
    if (!s.trim()) return set(r, null);
    const d = parseUserDate(s, todayIST());
    return d ? set(r, d) : "Type a date like 05/08/2026";
  };
}

export function DebtsSheet({ rows, accounts }: { rows: DebtRowUI[]; accounts: { id: string; name: string; group: string }[] }) {
  const [showCleared, setShowCleared] = useState(false);
  const accountOptions = useMemo<Option[]>(
    () => [{ value: "", label: "(not in the books)" }, ...accounts.map((a) => ({ value: a.id, label: a.name, section: a.group }))],
    [accounts],
  );
  const accountName = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts]);

  const loanName = useMemo(() => new Map(rows.map((r) => [r.id, r.name])), [rows]);
  const loanOptions = useMemo<Option[]>(
    () => [
      { value: "", label: "(none)" },
      ...rows.filter((r) => r.id && r.kind !== "Lent out" && live(r)).map((r) => ({ value: r.id!, label: r.name, hint: fmtMoney(owedOf(r), { decimals: 0 }) })),
    ],
    [rows],
  );

  const sheet = useSheet<DebtRowUI>({
    saved: rows,
    isEmpty: (r) => !r.name.trim(),
    blank: (key) => ({
      key,
      id: null,
      name: "",
      kind: "Private loan",
      amount: null,
      fromBooks: false,
      paidBefore: null,
      rate: null,
      frequency: "Yearly",
      dueMonth: null,
      dueDay: null,
      emi: null,
      limit: null,
      takenOn: null,
      settledTo: null,
      status: "Active",
      clearedOn: null,
      accountId: null,
      coversId: null,
      notes: null,
      principalLogged: 0,
      interestPaid: 0,
      lastPayment: null,
    }),
    save: (r, newId) =>
      saveDebt({
        id: r.id,
        newId,
        name: r.name,
        kind: r.kind,
        amount: r.amount,
        paidBefore: r.paidBefore,
        rate: r.rate,
        frequency: r.frequency,
        dueMonth: r.dueMonth,
        dueDay: r.dueDay,
        emi: r.emi,
        limit: r.limit,
        takenOn: r.takenOn,
        settledTo: r.settledTo,
        status: r.status,
        clearedOn: r.clearedOn,
        accountId: r.accountId,
        coversId: r.coversId,
        notes: r.notes,
      }),
    remove: deleteDebt,
    describe: (r) => `loan "${r.name}"`,
  });

  const money = (get: (r: DebtRowUI) => number | null) => (r: DebtRowUI) => fmtMoney(get(r), { blankZero: true, decimals: 0 });

  const columns = useMemo<GridColumn<DebtRowUI>[]>(
    () => [
      {
        key: "name",
        header: "Lender",
        width: 200,
        kind: "text",
        sticky: true,
        text: (r) => r.name,
        parse: (r, s) => (s.trim() ? { ...r, name: s.trim() } : "The name cannot be blank"),
        render: (r) => <span className={cn(!live(r) && "text-gray-400 line-through")}>{r.name}</span>,
      },
      {
        key: "kind",
        header: "Kind",
        width: 110,
        kind: "select",
        text: (r) => r.kind,
        value: (r) => r.kind,
        options: () => KIND_OPTIONS,
        choose: (r, v) => {
          const kind = (v as string) || r.kind;
          const frequency = kind === "EMI loan" ? "EMI" : kind === "Overdraft" || kind === "Bank loan" ? "Monthly" : kind === "Lent out" ? "None" : r.frequency;
          return { ...r, kind, frequency };
        },
      },
      {
        key: "amount",
        header: "Amount taken",
        title: "The loan amount. For an overdraft: the amount drawn, from the Daybook (same as Balances) once its account is picked.",
        width: 112,
        kind: "number",
        align: "right",
        readOnly: (r) => r.fromBooks,
        text: money((r) => r.amount),
        formula: (r) => (r.fromBooks ? `Balance of ${accountName.get(r.accountId ?? "") ?? "the bank account"} in the Daybook today (see Balances) = ${fm(r.amount)}` : null),
        editText: (r) => (r.amount ? String(r.amount) : ""),
        parse: num((r, n) => ({ ...r, amount: n }), "Amount"),
      },
      {
        key: "limit",
        header: "OD limit",
        title: "Overdrafts only: the sanctioned limit.",
        width: 100,
        kind: "number",
        align: "right",
        readOnly: (r) => r.kind !== "Overdraft",
        text: money((r) => r.limit),
        editText: (r) => (r.limit ? String(r.limit) : ""),
        parse: num((r, n) => ({ ...r, limit: n }), "Limit"),
      },
      {
        key: "paidBefore",
        header: "Paid before",
        title: "Principal paid back earlier that is NOT in the money log. Principal you add to the money log is counted automatically.",
        width: 100,
        kind: "number",
        align: "right",
        text: money((r) => r.paidBefore),
        editText: (r) => (r.paidBefore ? String(r.paidBefore) : ""),
        parse: num((r, n) => ({ ...r, paidBefore: n }), "Paid before"),
      },
      {
        key: "logged",
        header: "Paid (log)",
        title: "Principal paid, from the Money sent & paid log.",
        width: 96,
        kind: "readonly",
        align: "right",
        text: money((r) => r.principalLogged),
        formula: (r) => (r.id ? `Total of the Principal lines for ${r.name} in Money sent & paid = ${fm(r.principalLogged)}` : null),
      },
      {
        key: "owed",
        phone: 1,
        header: "Still owed",
        width: 112,
        kind: "readonly",
        align: "right",
        text: (r) => (live(r) ? fmtMoney(owedOf(r), { decimals: 0 }) : "Cleared"),
        sortValue: (r) => (live(r) ? owedOf(r) : -1),
        formula: (r) =>
          live(r)
            ? `Amount taken ${fm(r.amount)} − Paid before ${fm(r.paidBefore)} − Paid (log) ${fm(r.principalLogged)} = ${fm(owedOf(r))}`
            : "Cleared - nothing owed",
        cellClass: (r) => cn("font-semibold", live(r) && owedOf(r) < -0.5 && "text-red-700"),
      },
      {
        key: "rate",
        phone: 2,
        header: "Rate %",
        title: "Yearly interest. Type 15 for 15%.",
        width: 70,
        kind: "number",
        align: "right",
        text: (r) => (r.rate ? `${round2(r.rate * 100)}%` : ""),
        editText: (r) => (r.rate ? String(round2(r.rate * 100)) : ""),
        parse: (r, s) => {
          const n = parseUserNumber(s.replace("%", ""));
          if (Number.isNaN(n)) return "Rate must be a number like 15";
          return { ...r, rate: n === null ? null : n / 100 };
        },
      },
      {
        key: "frequency",
        header: "Interest paid",
        title: "How often interest is paid. EMI: a fixed amount every month.",
        width: 100,
        kind: "select",
        text: (r) => r.frequency,
        value: (r) => r.frequency,
        options: () => FREQ_OPTIONS,
        choose: (r, v) => ({ ...r, frequency: (v as string) || r.frequency }),
      },
      {
        key: "dueMonth",
        header: "Due month",
        title: "The month interest falls due (Quarterly / Half yearly: the first of those months). Not needed for Monthly.",
        width: 76,
        kind: "select",
        readOnly: (r) => r.frequency === "Monthly" || r.frequency === "EMI" || r.frequency === "None",
        text: (r) => (r.dueMonth && !["Monthly", "EMI", "None"].includes(r.frequency) ? MONTH_NAMES[r.dueMonth - 1] : ""),
        sortValue: (r) => r.dueMonth,
        value: (r) => (r.dueMonth ? String(r.dueMonth) : ""),
        options: () => MONTH_OPTIONS,
        choose: (r, v) => ({ ...r, dueMonth: v ? Number(v) : null }),
      },
      {
        key: "dueDay",
        header: "Due day",
        width: 62,
        kind: "number",
        align: "right",
        text: (r) => (r.dueDay ? String(r.dueDay) : ""),
        parse: num((r, n) => ({ ...r, dueDay: n === null ? null : Math.round(n) }), "Due day"),
      },
      {
        key: "emi",
        header: "EMI",
        width: 86,
        kind: "number",
        align: "right",
        readOnly: (r) => r.frequency !== "EMI",
        text: money((r) => r.emi),
        editText: (r) => (r.emi ? String(r.emi) : ""),
        parse: num((r, n) => ({ ...r, emi: n }), "EMI"),
      },
      {
        key: "yearly",
        phone: 3,
        header: "Interest / yr",
        width: 100,
        kind: "readonly",
        align: "right",
        text: (r) => (live(r) ? fmtMoney(Math.max(0, owedOf(r)) * (r.rate ?? 0), { blankZero: true, decimals: 0 }) : ""),
        formula: (r) =>
          live(r) ? `Still owed ${fm(Math.max(0, owedOf(r)))} × Rate ${fmtPct(r.rate ?? 0, 2)} = ${fm(Math.max(0, owedOf(r)) * (r.rate ?? 0))}` : null,
      },
      {
        key: "monthly",
        phone: 4,
        header: "Per month",
        title: "EMI, or the yearly interest spread over 12 months.",
        width: 90,
        kind: "readonly",
        align: "right",
        text: (r) =>
          !live(r) || r.kind === "Lent out"
            ? ""
            : fmtMoney(r.frequency === "EMI" && r.emi ? r.emi : (Math.max(0, owedOf(r)) * (r.rate ?? 0)) / 12, { blankZero: true, decimals: 0 }),
        formula: (r) =>
          !live(r) || r.kind === "Lent out"
            ? null
            : r.frequency === "EMI" && r.emi
              ? `The EMI ${fm(r.emi)}`
              : `Interest / yr ${fm(Math.max(0, owedOf(r)) * (r.rate ?? 0))} ÷ 12 = ${fm((Math.max(0, owedOf(r)) * (r.rate ?? 0)) / 12)}`,
      },
      {
        key: "interestPaid",
        header: "Interest paid (log)",
        width: 110,
        kind: "readonly",
        align: "right",
        text: money((r) => r.interestPaid),
        formula: (r) => (r.id ? `Total of the Interest lines for ${r.name} in Money sent & paid = ${fm(r.interestPaid)}` : null),
      },
      {
        key: "last",
        header: "Last paid",
        width: 86,
        kind: "readonly",
        text: (r) => fmtDate(r.lastPayment),
        formula: (r) => (r.lastPayment ? `Latest interest or principal line for ${r.name} in Money sent & paid` : null),
      },
      {
        key: "takenOn",
        header: "Taken on",
        title: "Optional. Interest is first due one period after this date.",
        width: 90,
        kind: "date",
        text: (r) => fmtDate(r.takenOn),
        parse: date((r, d) => ({ ...r, takenOn: d })),
      },
      {
        key: "settledTo",
        header: "Interest settled up to",
        title: "Optional. Fill it when the rate or the due month changes: all interest up to this day is paid, and the next falls due one period after it.",
        width: 150,
        kind: "date",
        text: (r) => fmtDate(r.settledTo),
        parse: date((r, d) => ({ ...r, settledTo: d })),
      },
      {
        key: "status",
        header: "Status",
        width: 72,
        kind: "select",
        text: (r) => r.status,
        value: (r) => r.status,
        options: () => STATUS_OPTIONS,
        choose: (r, v) => ({ ...r, status: v === "Cleared" ? "Cleared" : "Active", clearedOn: v === "Cleared" ? r.clearedOn ?? todayIST() : r.clearedOn }),
        cellClass: (r) => (live(r) ? undefined : "text-green-700"),
      },
      {
        key: "clearedOn",
        header: "Cleared on",
        width: 90,
        kind: "date",
        readOnly: (r) => live(r),
        text: (r) => (live(r) ? "" : fmtDate(r.clearedOn)),
        parse: date((r, d) => ({ ...r, clearedOn: d })),
      },
      {
        key: "account",
        header: "Account in the books",
        title: "The lender / bank account in Masters. The Check against books tab compares the two.",
        width: 170,
        kind: "select",
        text: (r) => (r.accountId ? accountName.get(r.accountId) ?? "" : ""),
        value: (r) => r.accountId ?? "",
        options: () => accountOptions,
        choose: (r, v) => ({ ...r, accountId: (v as string) || null }),
      },
      {
        key: "covers",
        header: "Covers loan",
        title: "Lent out only: the loan this money will pay back when it returns. The payoff plan then leaves that much of the loan out.",
        width: 150,
        kind: "select",
        readOnly: (r) => r.kind !== "Lent out",
        text: (r) => (r.kind === "Lent out" && r.coversId ? loanName.get(r.coversId) ?? "" : ""),
        value: (r) => r.coversId ?? "",
        options: () => loanOptions,
        choose: (r, v) => ({ ...r, coversId: (v as string) || null }),
      },
      {
        key: "notes",
        header: "Notes",
        width: 280,
        kind: "text",
        text: (r) => r.notes ?? "",
        parse: (r, s) => ({ ...r, notes: s.trim() || null }),
      },
    ],
    [accountName, accountOptions, loanName, loanOptions],
  );

  const display = useMemo(() => {
    if (showCleared) return sheet.rows;
    const last = sheet.rows[sheet.rows.length - 1];
    return [...sheet.rows.slice(0, -1).filter((r) => live(r) || !r.id), last];
  }, [sheet.rows, showCleared]);
  const ref = useMemo(() => ({ rows: display }), [display]);
  const onChange = useCallback((_: number, r: DebtRowUI) => sheet.onChange(r), [sheet.onChange]);
  const onRowLeave = useCallback((i: number) => sheet.onRowLeave(ref.rows[i]), [sheet.onRowLeave, ref]);
  const onDeleteRow = useCallback((i: number) => sheet.onDelete(ref.rows[i]), [sheet.onDelete, ref]);
  const st = sheet.status;
  const rowEnd = useCallback(
    (r: DebtRowUI) => (
      <RowStatusCell
        status={st.get(r.key)}
        canDelete={(!!r.id && !r.principalLogged && !r.interestPaid) || st.has(r.key)}
        onDelete={() => sheet.onDelete(r)}
      />
    ),
    [st, sheet.onDelete],
  );
  const clearedCount = rows.filter((r) => !live(r)).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col px-3 pb-2 pt-2">
      <div className="mb-2 flex flex-wrap items-center gap-3 text-sm text-gray-600">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={showCleared} onChange={(e) => setShowCleared(e.target.checked)} />
          Show cleared loans ({clearedCount})
        </label>
        <MoreText className="min-w-0 flex-1 text-gray-500">
          Add a new loan on the blank row at the bottom. Principal paid is counted from the money log - only type <b>Paid before</b> for older
          repayments. When a loan is fully paid, set Status to Cleared.
        </MoreText>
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
        rowClass={(r) => (r.kind === "Lent out" ? "bg-blue-50/40" : undefined)}
      />
    </div>
  );
}
