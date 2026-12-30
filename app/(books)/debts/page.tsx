import prisma from "@/lib/prisma";
import { DebtsTabs } from "@/components/debts-tabs";
import { loadDebts } from "@/lib/books/debts-load";
import { computeDebts, debtTotals, fundLedger, interestDue } from "@/lib/books/debts";
import { todayIST } from "@/lib/books/dates";
import { fmtMoney, fmtPct } from "@/lib/books/format";
import { DebtsSheet, type DebtRowUI } from "./debts-sheet";
import { Fold } from "@/components/fold";

export const dynamic = "force-dynamic";

export default async function DebtsPage() {
  const [{ debts, txns }, accounts] = await Promise.all([
    loadDebts(),
    prisma.account.findMany({
      where: { group: { in: ["Lender", "Bank", "Borrower", "Capital / Loan"] } },
      select: { id: true, name: true, group: true },
      orderBy: [{ group: "asc" }, { name: "asc" }],
    }),
  ]);
  const today = todayIST();
  const rows = computeDebts(debts, txns);
  const tot = debtTotals(rows);
  const ledger = fundLedger(txns);
  const inHand = ledger.length ? ledger[ledger.length - 1].balance : 0;
  const month = today.slice(0, 7);
  const dueNow = interestDue(debts, txns, { from: month, to: month, today });
  const thisMonth = dueNow.reduce((s, d) => s + d.periods.reduce((a, p) => a + Math.max(0, p.due - p.paid), 0), 0);

  const ui: DebtRowUI[] = rows.map((r) => ({
    key: r.debt.id,
    id: r.debt.id,
    name: r.debt.name,
    kind: r.debt.kind,
    amount: r.debt.amount,
    fromBooks: !!r.debt.fromBooks,
    paidBefore: r.debt.paidBefore,
    rate: r.debt.rate,
    frequency: r.debt.frequency,
    dueMonth: r.debt.dueMonth,
    dueDay: r.debt.dueDay,
    emi: r.debt.emi,
    limit: r.debt.limit,
    takenOn: r.debt.takenOn,
    settledTo: r.debt.settledTo ?? null,
    status: r.debt.status,
    clearedOn: r.debt.clearedOn,
    accountId: r.debt.accountId,
    coversId: r.debt.coversId,
    notes: r.debt.notes,
    principalLogged: r.principalLogged,
    interestPaid: r.interestPaid,
    lastPayment: r.lastPayment,
  }));

  const card = (label: string, value: string, sub?: string, cls = "", f?: string) => (
    <div className={`rounded border border-gray-200 bg-white px-3 py-2 ${cls}`} title={f ? `= ${f}` : undefined}>
      <div className="text-xs text-gray-500">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
      {sub && <div className="text-xs text-gray-500">{sub}</div>}
    </div>
  );

  return (
    <div className="flex h-full flex-col">
      <DebtsTabs active="/debts" />
      <Fold
        className="px-3 pt-3"
        label={
          <>
            Owed <b>{fmtMoney(tot.owed, { decimals: 0 })}</b> · In hand <b>{fmtMoney(inHand, { decimals: 0 })}</b> · Due now{" "}
            <b>{fmtMoney(thisMonth, { decimals: 0 })}</b>
          </>
        }
      >
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {card("Total still owed", fmtMoney(tot.owed, { decimals: 0 }), `${rows.filter((r) => r.debt.status !== "Cleared" && r.debt.kind !== "Lent out").length} loans`, "", "Total of Still owed for every active loan (money lent to others not counted)")}
        {card("Interest per year", fmtMoney(tot.yearlyInterest, { decimals: 0 }), tot.owed ? `average ${fmtPct(tot.yearlyInterest / tot.owed, 2)}` : undefined, "", "Total of Interest / yr (still owed × rate) for every active loan; average = interest ÷ owed")}
        {card("Every month (interest + EMIs)", fmtMoney(tot.monthlyCost, { decimals: 0 }), undefined, "", "Total of Per month: the EMI, or Interest / yr ÷ 12")}
        {card("Interest still to pay this month", fmtMoney(thisMonth, { decimals: 0 }), "see Interest due", thisMonth > 0 ? "border-amber-300" : "", "This month's dues − interest paid for them (Interest due tab)")}
        {card("Money in hand with Nana", fmtMoney(inHand, { decimals: 0 }), "sent minus paid out", inHand < 0 ? "border-red-300 text-red-700" : "", "Everything Sent − every Interest, Principal and Other line paid from it (Money sent & paid)")}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 pt-2 text-xs text-gray-600">
        {tot.byKind.map((k) => (
          <span key={k.kind}>
            <b>{k.kind}</b> ({k.count}): {fmtMoney(k.owed, { decimals: 0 })}
            {k.avgRate !== null && ` @ ${fmtPct(k.avgRate, 2)}`} = {fmtMoney(k.yearlyInterest, { decimals: 0 })}/yr
          </span>
        ))}
        {tot.lentOut > 0 && (
          <span>
            <b>Lent to others</b>: {fmtMoney(tot.lentOut, { decimals: 0 })} (not counted above)
          </span>
        )}
      </div>
      </Fold>
      <DebtsSheet rows={ui} accounts={accounts} />
    </div>
  );
}
