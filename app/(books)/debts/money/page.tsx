import Link from "next/link";
import { DebtsTabs } from "@/components/debts-tabs";
import { Fold } from "@/components/fold";
import { DataTable, type TCol } from "@/components/data-table";
import { loadDebts } from "@/lib/books/debts-load";
import { dueTotalsByMonth, fundByMonth, fundLedger, interestDue, PEOPLE } from "@/lib/books/debts";
import { financialYear, fmtMonth, fyRange, todayIST } from "@/lib/books/dates";
import { fmtMoney } from "@/lib/books/format";
import { cn } from "@/lib/utils";
import { MoneySheet, type TxnRowUI } from "./money-sheet";

export const dynamic = "force-dynamic";

export default async function MoneyPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  const { debts, txns } = await loadDebts();
  const today = todayIST();
  const month = today.slice(0, 7);
  const ledger = fundLedger(txns);
  const inHand = ledger.length ? ledger[ledger.length - 1].balance : 0;
  const start = txns.length ? txns.map((t) => t.date).sort()[0].slice(0, 7) : month;
  const dues = dueTotalsByMonth(interestDue(debts, txns, { from: start, to: month, today }));
  const { months, people } = fundByMonth(txns, new Map([...dues].map(([m, v]) => [m, v.due])));
  const fy = fyRange(financialYear(today));
  const inFy = txns.filter((t) => t.date >= fy.from && t.date <= fy.to);
  const sentFy = (p: string) => inFy.filter((t) => t.type === "Sent" && (t.person ?? "") === p).reduce((s, t) => s + t.amount, 0);
  const thisMonth = months.find((m) => m.month === month);

  const balanceById: Record<string, number> = {};
  for (const r of ledger) balanceById[r.txn.id] = r.balance;
  const rows: TxnRowUI[] = ledger.map((r) => ({
    key: r.txn.id,
    id: r.txn.id,
    date: r.txn.date,
    type: r.txn.type,
    person: r.txn.person,
    amount: r.txn.amount,
    debtId: r.txn.debtId,
    forMonth: r.txn.forMonth,
    fromFund: r.txn.fromFund,
    note: r.txn.note,
    entered: r.txn.entered,
  }));
  const peopleList = [...new Set([...PEOPLE, ...txns.map((t) => t.person).filter((p): p is string => !!p)])];

  const cols: TCol[] = [
    { key: "month", header: "Month", kind: "date" },
    ...people.map((p) => ({ key: `p:${p}`, header: `Sent by ${p}`, align: "right" as const, total: "money0" as const })),
    { key: "sent", header: "Total sent", align: "right", total: "money0", className: "font-medium" },
    { key: "interest", header: "Interest paid", align: "right", total: "money0" },
    { key: "principal", header: "Principal paid", align: "right", total: "money0" },
    { key: "other", header: "Other", align: "right", total: "money0" },
    { key: "closing", header: "In hand at month end", align: "right", className: "font-medium" },
    { key: "due", header: "Interest due that month", title: "From the Interest due tab", align: "right", total: "money0" },
    { key: "outside", header: "Paid with loan money", title: "Paid with other money - not from what was sent", align: "right", total: "money0" },
  ];
  const m0 = (n: number) => ({ t: fmtMoney(n, { blankZero: true, decimals: 0 }), v: n || null });

  return (
    <div className="flex h-full flex-col">
      <DebtsTabs active="/debts/money" />
      <div className="flex flex-wrap items-stretch gap-2 px-3 pt-3">
        <Fold
          className="w-full md:w-auto"
          label={
            <>
              In hand with Nana <b className={inHand < 0 ? "text-red-700" : "text-green-700"}>{fmtMoney(inHand, { decimals: 0 })}</b> · {fmtMonth(month)} sent{" "}
              <b>{fmtMoney(thisMonth?.sent ?? 0, { decimals: 0 })}</b>
            </>
          }
        >
        <div className="flex flex-wrap items-stretch gap-2">
        <div className={cn("rounded border bg-white px-3 py-2", inHand < 0 ? "border-red-300" : "border-green-300")}>
          <div className="text-xs text-gray-500">Money in hand with Nana now</div>
          <div className={cn("text-xl font-semibold", inHand < 0 ? "text-red-700" : "text-green-700")}>{fmtMoney(inHand, { decimals: 0 })}</div>
          <div className="text-xs text-gray-500">everything sent minus everything paid out of it</div>
        </div>
        <div className="rounded border border-gray-200 bg-white px-3 py-2 text-sm">
          <div className="text-xs text-gray-500">Sent this year ({financialYear(today)})</div>
          {people
            .filter((p) => sentFy(p))
            .map((p) => (
              <div key={p} className="flex justify-between gap-6">
                <span>{p}</span>
                <span className="tabular-nums">{fmtMoney(sentFy(p), { decimals: 0 })}</span>
              </div>
            ))}
        </div>
        <div className="rounded border border-gray-200 bg-white px-3 py-2 text-sm">
          <div className="text-xs text-gray-500">{fmtMonth(month)}</div>
          <div className="flex justify-between gap-6">
            <span>Sent</span>
            <span className="tabular-nums">{fmtMoney(thisMonth?.sent ?? 0, { decimals: 0 })}</span>
          </div>
          <div className="flex justify-between gap-6">
            <span>Paid out</span>
            <span className="tabular-nums">
              {fmtMoney((thisMonth?.interest ?? 0) + (thisMonth?.principal ?? 0) + (thisMonth?.other ?? 0), { decimals: 0 })}
            </span>
          </div>
          <div className="flex justify-between gap-6">
            <span>Interest due</span>
            <span className="tabular-nums">{fmtMoney(dues.get(month)?.due ?? 0, { decimals: 0 })}</span>
          </div>
        </div>
        </div>
        </Fold>
        <div className="ml-auto flex items-end gap-1 text-sm">
          <Link href="/debts/money" className={cn("rounded border px-2 py-1", view !== "months" ? "border-amber-400 bg-amber-50 font-medium" : "border-gray-200 bg-white")}>
            Log
          </Link>
          <Link
            href="/debts/money?view=months"
            className={cn("rounded border px-2 py-1", view === "months" ? "border-amber-400 bg-amber-50 font-medium" : "border-gray-200 bg-white")}
          >
            Month by month
          </Link>
        </div>
      </div>
      {view === "months" ? (
        <div className="px-3 pt-3">
          <DataTable
            countLabel="months"
            columns={cols}
            rows={[...months].reverse().map((m, i, arr) => ({
              key: m.month,
              cells: {
                month: { t: fmtMonth(m.month), v: m.month },
                ...Object.fromEntries(people.map((p) => [`p:${p}`, m0(m.sentBy[p] ?? 0)])),
                sent: { ...m0(m.sent), f: `${people.filter((p) => m.sentBy[p]).map((p) => `${p} ${fmtMoney(m.sentBy[p], { decimals: 0 })}`).join(" + ") || "Nothing sent"} = ${fmtMoney(m.sent, { decimals: 0 })}` },
                interest: m0(m.interest),
                principal: m0(m.principal),
                other: m0(m.other),
                closing: {
                  t: fmtMoney(m.closing, { decimals: 0 }),
                  v: m.closing,
                  cls: m.closing < 0 ? "text-red-700" : undefined,
                  f: `In hand at the end of the month before ${fmtMoney(arr[i + 1]?.closing ?? 0, { decimals: 0 })} + Sent ${fmtMoney(m.sent, { decimals: 0 })} − Interest ${fmtMoney(m.interest, { decimals: 0 })} − Principal ${fmtMoney(m.principal, { decimals: 0 })} − Other ${fmtMoney(m.other, { decimals: 0 })} = ${fmtMoney(m.closing, { decimals: 0 })}`,
                },
                due: { ...m0(m.interestDue), f: `Total of the dues for ${fmtMonth(m.month)} on the Interest due tab = ${fmtMoney(m.interestDue, { decimals: 0 })}` },
                outside: m0(m.outside),
              },
            }))}
          />
        </div>
      ) : (
        <MoneySheet
          rows={rows}
          balances={balanceById}
          people={peopleList}
          debts={debts.map((d) => ({ id: d.id, name: d.name, status: d.status, kind: d.kind }))}
        />
      )}
    </div>
  );
}
