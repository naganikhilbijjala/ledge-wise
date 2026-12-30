"use client";

import { useCallback, useMemo } from "react";
import { DataGrid, type GridColumn, type Option } from "@/components/grid/data-grid";
import { useSheet, type SheetRow } from "@/components/grid/use-sheet";
import { MoreText } from "@/components/fold";
import { RowStatusCell } from "@/components/grid/row-status";
import { TXN_TYPES } from "@/lib/books/debts";
import { dateWarning, fmtDate, fmtMonth, parseUserDate, todayIST } from "@/lib/books/dates";
import { fm, fmtMoney, parseUserNumber } from "@/lib/books/format";
import { deleteDebtTxn, saveDebtTxn } from "@/lib/books/actions";
import { cn } from "@/lib/utils";

export interface TxnRowUI extends SheetRow {
  date: string | null;
  type: string;
  person: string | null;
  amount: number | null;
  debtId: string | null;
  forMonth: string | null;
  fromFund: boolean;
  note: string | null;
  entered?: string;
}

const wrongDate = (r: TxnRowUI) => (r.amount ? dateWarning(r.date, todayIST(), r.entered) : null);

const TYPE_HINT: Record<string, string> = {
  Sent: "money sent to Nana (in)",
  Interest: "interest paid to a lender",
  Principal: "loan amount paid back",
  Other: "charges, insurance... (out)",
};
const TYPE_OPTIONS: Option[] = TXN_TYPES.map((t) => ({ value: t, label: t, hint: TYPE_HINT[t] }));
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "2026-05", "05/2026", "may 2026", "may" -> "2026-05" */
function parseMonth(s: string, ref: string): string | null | "bad" {
  const t = s.trim().toLowerCase();
  if (!t) return null;
  let m = t.match(/^(\d{4})-(\d{1,2})$/);
  if (m) return +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${m[2].padStart(2, "0")}` : "bad";
  m = t.match(/^(\d{1,2})[/-](\d{4})$/);
  if (m) return +m[1] >= 1 && +m[1] <= 12 ? `${m[2]}-${m[1].padStart(2, "0")}` : "bad";
  m = t.match(/^([a-z]{3})[a-z]*\s*(\d{4})?$/);
  if (m && MONTHS.includes(m[1])) return `${m[2] ?? ref.slice(0, 4)}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0")}`;
  return "bad";
}

export function MoneySheet({
  rows,
  balances,
  people,
  debts,
}: {
  rows: TxnRowUI[];
  balances: Record<string, number>;
  people: string[];
  debts: { id: string; name: string; status: string; kind: string }[];
}) {
  const debtOptions = useMemo<Option[]>(
    () => [
      { value: "", label: "(none)" },
      ...debts.filter((d) => d.status !== "Cleared").map((d) => ({ value: d.id, label: d.name, section: d.kind })),
      ...debts.filter((d) => d.status === "Cleared").map((d) => ({ value: d.id, label: d.name, section: "Cleared" })),
    ],
    [debts],
  );
  const debtName = useMemo(() => new Map(debts.map((d) => [d.id, d.name])), [debts]);
  const personOptions = useMemo<Option[]>(() => [{ value: "", label: "(none)" }, ...people.map((p) => ({ value: p, label: p }))], [people]);

  const sheet = useSheet<TxnRowUI>({
    saved: rows,
    isEmpty: (r) => !r.amount && !r.note && !r.debtId,
    blank: (key) => ({
      key,
      id: null,
      date: todayIST(),
      type: "Interest",
      person: "Nana",
      amount: null,
      debtId: null,
      forMonth: null,
      fromFund: true,
      note: null,
    }),
    save: (r, newId) =>
      saveDebtTxn({
        id: r.id,
        newId,
        date: r.date,
        type: r.type,
        person: r.person,
        amount: r.amount,
        debtId: r.debtId,
        forMonth: r.forMonth,
        fromFund: r.fromFund,
        note: r.note,
      }),
    remove: deleteDebtTxn,
    describe: (r) => `the ${r.type} line of ${fmtMoney(r.amount, { decimals: 0 })} on ${fmtDate(r.date)}`,
  });

  const columns = useMemo<GridColumn<TxnRowUI>[]>(
    () => [
      {
        key: "date",
        header: "Date",
        width: 92,
        kind: "date",
        sticky: true,
        text: (r) => fmtDate(r.date),
        parse: (r, s) => {
          if (!s.trim()) return { ...r, date: null };
          const d = parseUserDate(s, r.date ?? todayIST());
          return d ? { ...r, date: d } : "Type a date like 05/08/2026";
        },
        cellClass: (r) => (wrongDate(r) ? "bg-red-50 font-semibold text-red-700" : undefined),
      },
      {
        key: "type",
        phone: 4,
        header: "Type",
        width: 86,
        kind: "select",
        text: (r) => r.type,
        value: (r) => r.type,
        options: () => TYPE_OPTIONS,
        choose: (r, v) => {
          const type = (v as string) || r.type;
          return type === "Sent"
            ? { ...r, type, debtId: null, forMonth: null, fromFund: true, person: r.person === "Nana" ? null : r.person }
            : { ...r, type, forMonth: type === "Interest" ? r.forMonth : null };
        },
        cellClass: (r) => (r.type === "Sent" ? "text-green-700 font-medium" : undefined),
      },
      {
        key: "person",
        header: "Sent / paid by",
        title: "Who sent the money (Sent), or who paid it.",
        width: 96,
        kind: "select",
        text: (r) => r.person ?? "",
        value: (r) => r.person ?? "",
        options: () => personOptions,
        choose: (r, v) => ({ ...r, person: (v as string) || null }),
      },
      {
        key: "in",
        phone: 1,
        header: "Money in",
        width: 104,
        kind: "number",
        align: "right",
        readOnly: (r) => r.type !== "Sent",
        text: (r) => (r.type === "Sent" ? fmtMoney(r.amount, { blankZero: true, decimals: 0 }) : ""),
        editText: (r) => (r.type === "Sent" && r.amount ? String(r.amount) : ""),
        parse: (r, s) => {
          const n = parseUserNumber(s);
          return Number.isNaN(n) ? "Amount must be a number" : { ...r, amount: n === null ? null : Math.abs(n) };
        },
        cellClass: () => "text-green-700",
      },
      {
        key: "out",
        phone: 2,
        header: "Paid out",
        width: 104,
        kind: "number",
        align: "right",
        readOnly: (r) => r.type === "Sent",
        text: (r) => (r.type !== "Sent" ? fmtMoney(r.amount, { blankZero: true, decimals: 0 }) : ""),
        editText: (r) => (r.type !== "Sent" && r.amount ? String(r.amount) : ""),
        parse: (r, s) => {
          const n = parseUserNumber(s);
          return Number.isNaN(n) ? "Amount must be a number" : { ...r, amount: n === null ? null : Math.abs(n) };
        },
        cellClass: (r) => (r.fromFund ? undefined : "text-gray-400"),
      },
      {
        key: "debt",
        header: "Loan",
        title: "Which loan the interest or principal was paid to.",
        width: 190,
        kind: "select",
        readOnly: (r) => r.type === "Sent",
        text: (r) => (r.debtId ? debtName.get(r.debtId) ?? "" : ""),
        value: (r) => r.debtId ?? "",
        options: () => debtOptions,
        choose: (r, v) => ({ ...r, debtId: (v as string) || null }),
        cellClass: (r) => (r.type !== "Sent" && r.type !== "Other" && !r.debtId ? "bg-amber-50" : undefined),
      },
      {
        key: "forMonth",
        header: "For month",
        title: "Interest only, optional: the month this interest is for (e.g. May 2026). Blank = the oldest unpaid month, never a month still to come: fill this when paying early.",
        width: 84,
        kind: "text",
        readOnly: (r) => r.type !== "Interest",
        text: (r) => (r.forMonth ? fmtMonth(r.forMonth) : ""),
        editText: (r) => r.forMonth ?? "",
        parse: (r, s) => {
          const m = parseMonth(s, r.date ?? todayIST());
          return m === "bad" ? "Type a month like May 2026 or 2026-05" : { ...r, forMonth: m };
        },
      },
      {
        key: "fromFund",
        header: "From money sent",
        title: "Untick when it was paid with other money (loan money, business cash) - then it does not reduce the money in hand.",
        width: 84,
        kind: "checkbox",
        align: "center",
        readOnly: (r) => r.type === "Sent",
        text: (r) => (r.type === "Sent" ? "" : r.fromFund ? "Yes" : "No"),
        value: (r) => r.fromFund,
        choose: (r, v) => ({ ...r, fromFund: !!v }),
      },
      {
        key: "note",
        header: "Note",
        width: 260,
        kind: "text",
        text: (r) => r.note ?? "",
        parse: (r, s) => ({ ...r, note: s.trim() || null }),
      },
      {
        key: "balance",
        phone: 3,
        header: "In hand after",
        title: "Money left with Nana after this line (in date order).",
        width: 108,
        kind: "readonly",
        align: "right",
        text: (r) => (r.id && balances[r.id] !== undefined ? fmtMoney(balances[r.id], { decimals: 0 }) : ""),
        formula: (r) => {
          if (!r.id || balances[r.id] === undefined) return null;
          const amt = r.amount ?? 0;
          const before = balances[r.id] - (r.type === "Sent" ? amt : r.fromFund ? -amt : 0);
          return r.type === "Sent"
            ? `In hand before ${fm(before)} + Sent ${fm(amt)} = ${fm(balances[r.id])}`
            : r.fromFund
              ? `In hand before ${fm(before)} − Paid out ${fm(amt)} = ${fm(balances[r.id])}`
              : `In hand before ${fm(before)} (paid with other money, so no change) = ${fm(balances[r.id])}`;
        },
        cellClass: (r) => cn("font-medium", r.id && (balances[r.id] ?? 0) < 0 && "text-red-700"),
      },
    ],
    [balances, debtName, debtOptions, personOptions],
  );

  const ref = useMemo(() => ({ rows: sheet.rows }), [sheet.rows]);
  const onChange = useCallback((_: number, r: TxnRowUI) => sheet.onChange(r), [sheet.onChange]);
  const onRowLeave = useCallback((i: number) => sheet.onRowLeave(ref.rows[i]), [sheet.onRowLeave, ref]);
  const onDeleteRow = useCallback((i: number) => sheet.onDelete(ref.rows[i]), [sheet.onDelete, ref]);
  const st = sheet.status;
  const rowEnd = useCallback(
    (r: TxnRowUI) => <RowStatusCell status={st.get(r.key)} canDelete={!!r.id || st.has(r.key)} onDelete={() => sheet.onDelete(r)} />,
    [st, sheet.onDelete],
  );

  const wrong = sheet.rows.filter(wrongDate);

  return (
    <div className="flex min-h-0 flex-1 flex-col px-3 pb-2 pt-2">
      <MoreText className="mb-2 text-sm text-gray-500">
        Every time money is sent to Nana, add a <b className="text-green-700">Sent</b> line. Every interest or loan payment is a line too - pick the
        loan, so the Debts list and Interest due update. Newest lines are at the bottom; add new ones on the blank row.
      </MoreText>
      {wrong.length > 0 && (
        <div className="mb-2 rounded bg-red-50 px-3 py-2 text-sm text-red-800">
          Check the year of {wrong.length === 1 ? "this line" : `these ${wrong.length} lines`}:{" "}
          {wrong.slice(0, 5).map((r) => `${fmtDate(r.date)} ${r.type} ${fmtMoney(r.amount, { decimals: 0 })}`).join(", ")}
          {wrong.length > 5 && ` and ${wrong.length - 5} more`}. The date is in the future, or almost a year before it was typed.
        </div>
      )}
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
        startAt={{ row: sheet.rows.length - 1, col: 1 }}
        rowClass={(r) => (r.type === "Sent" ? "bg-green-50/50" : undefined)}
      />
    </div>
  );
}
