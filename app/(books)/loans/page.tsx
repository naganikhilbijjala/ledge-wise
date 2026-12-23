import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { PrintButton } from "@/components/filters";
import { loadIndex } from "@/lib/books/load";
import { computeBalances, computeLoans } from "@/lib/books/engine";
import { fmtMoney, fmtPct } from "@/lib/books/format";
import { cn } from "@/lib/utils";

export default async function LoansPage() {
  const ix = await loadIndex();
  const balances = computeBalances(ix);
  const loans = computeLoans(ix, balances);
  const banks = [...balances.values()].filter((r) => r.account.group === "Bank" && r.balance < 0);
  const t = (k: "owed" | "yearlyInterest" | "interestPaid") => loans.reduce((s, l) => s + l[k], 0);
  const mismatched = loans.filter((l) => l.difference !== null && Math.round(l.difference) !== 0).length;

  return (
    <div className="pb-6">
      <PageHeader
        title="Loans"
        sub="What each lender is still owed per these books, against your separate Debts sheet. If they differ, one of them has missed an entry."
      >
        <PrintButton />
      </PageHeader>
      <div className="px-4">
        <div className={cn("mb-3 rounded px-3 py-2 text-sm", mismatched ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800")}>
          {mismatched
            ? `${mismatched} lender(s) disagree with the Debts sheet. Fix the Daybook, or update the "Debts sheet" figure in Masters.`
            : "Every lender agrees with the Debts sheet."}
        </div>
        <div className="overflow-auto rounded border border-gray-300 bg-white print-full">
          <table className="sheet w-full">
            <thead>
              <tr>
                <th>Lender</th>
                <th className="num">Still owed (this book)</th>
                <th className="num">Still owed (Debts sheet)</th>
                <th className="num">Difference</th>
                <th className="num">Rate</th>
                <th className="num">Interest per year</th>
                <th className="num">Interest paid so far</th>
                <th>Status</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {loans.map((l) => (
                <tr key={l.lender.id}>
                  <td>
                    <Link href={`/ledger?account=${l.lender.id}`} className="hover:text-amber-700 hover:underline">
                      {l.lender.name}
                    </Link>
                  </td>
                  <td className="num font-medium">{fmtMoney(l.owed, { decimals: 0 })}</td>
                  <td className="num">{l.debtsSheet === null ? "" : fmtMoney(l.debtsSheet, { decimals: 0 })}</td>
                  <td className={cn("num", l.difference && Math.round(l.difference) !== 0 && "font-semibold text-red-700")}>
                    {l.difference === null ? "" : fmtMoney(l.difference, { blankZero: true, decimals: 0 })}
                  </td>
                  <td className="num">{l.rate ? fmtPct(l.rate, 2) : ""}</td>
                  <td className="num">{fmtMoney(l.yearlyInterest, { blankZero: true, decimals: 0 })}</td>
                  <td className="num">{fmtMoney(l.interestPaid, { blankZero: true, decimals: 0 })}</td>
                  <td className={cn(l.status.startsWith("Agrees") ? "text-green-700" : l.status.startsWith("This") ? "text-red-700" : "text-gray-500")}>
                    {l.status}
                  </td>
                  <td className="max-w-xs truncate text-gray-500" title={l.lender.notes ?? ""}>
                    {l.lender.notes}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{loans.length} lenders</td>
                <td className="num">{fmtMoney(t("owed"), { decimals: 0 })}</td>
                <td className="num">{fmtMoney(loans.reduce((s, l) => s + (l.debtsSheet ?? 0), 0), { decimals: 0 })}</td>
                <td />
                <td />
                <td className="num">{fmtMoney(t("yearlyInterest"), { decimals: 0 })}</td>
                <td className="num">{fmtMoney(t("interestPaid"), { decimals: 0 })}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
        {banks.length > 0 && (
          <>
            <h2 className="mb-2 mt-5 text-sm font-semibold text-gray-700">Bank overdrafts</h2>
            <div className="overflow-auto rounded border border-gray-300 bg-white">
              <table className="sheet w-full">
                <thead>
                  <tr>
                    <th>Bank</th>
                    <th className="num">Overdraft used</th>
                    <th className="num">Rate</th>
                    <th className="num">Interest per year</th>
                  </tr>
                </thead>
                <tbody>
                  {banks.map((b) => (
                    <tr key={b.account.id}>
                      <td>
                        <Link href={`/ledger?account=${b.account.id}`} className="hover:text-amber-700 hover:underline">
                          {b.account.name}
                        </Link>
                      </td>
                      <td className="num">{fmtMoney(-b.balance, { decimals: 0 })}</td>
                      <td className="num">{b.account.interestRate ? fmtPct(b.account.interestRate, 2) : ""}</td>
                      <td className="num">{fmtMoney(b.yearlyInterest, { blankZero: true, decimals: 0 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <p className="mt-2 text-xs text-gray-500">
          Interest paid is counted from Interest Paid entries that name the lender in the Party column. Update the Debts sheet figure for a
          lender in Masters.
        </p>
      </div>
    </div>
  );
}
