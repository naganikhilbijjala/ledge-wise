import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { PrintButton } from "@/components/filters";
import { DataTable } from "@/components/data-table";
import { loadIndex } from "@/lib/books/load";
import { computeBalances, computeLoans } from "@/lib/books/engine";
import { fmtMoney, fmtPct } from "@/lib/books/format";
import { cn } from "@/lib/utils";

export default async function LoansPage() {
  const ix = await loadIndex();
  const balances = computeBalances(ix);
  const loans = computeLoans(ix, balances);
  const banks = [...balances.values()].filter((r) => r.account.group === "Bank" && r.balance < 0);
  const link = (id: string, name: string) => ({
    t: name,
    n: (
      <Link href={`/ledger?account=${id}`} className="hover:text-amber-700 hover:underline">
        {name}
      </Link>
    ),
  });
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
        <DataTable
          countLabel="lenders"
          maxHeight="none"
          columns={[
            { key: "lender", header: "Lender" },
            { key: "owed", header: "Still owed (this book)", align: "right", total: "money0", className: "font-medium" },
            { key: "sheet", header: "Still owed (Debts sheet)", align: "right", total: "money0" },
            { key: "diff", header: "Difference", align: "right" },
            { key: "rate", header: "Rate", align: "right" },
            { key: "yearly", header: "Interest per year", align: "right", total: "money0" },
            { key: "paid", header: "Interest paid so far", align: "right", total: "money0" },
            { key: "status", header: "Status" },
            { key: "notes", header: "Notes", className: "max-w-xs truncate text-gray-500" },
          ]}
          rows={loans.map((l) => ({
            key: l.lender.id,
            cells: {
              lender: link(l.lender.id, l.lender.name),
              owed: { t: fmtMoney(l.owed, { decimals: 0 }), v: l.owed },
              sheet: { t: l.debtsSheet === null ? "" : fmtMoney(l.debtsSheet, { decimals: 0 }), v: l.debtsSheet },
              diff: {
                t: l.difference === null ? "" : fmtMoney(l.difference, { blankZero: true, decimals: 0 }),
                v: l.difference || null,
                cls: cn(l.difference && Math.round(l.difference) !== 0 && "font-semibold text-red-700"),
              },
              rate: { t: l.rate ? fmtPct(l.rate, 2) : "", v: l.rate || null },
              yearly: { t: fmtMoney(l.yearlyInterest, { blankZero: true, decimals: 0 }), v: l.yearlyInterest || null },
              paid: { t: fmtMoney(l.interestPaid, { blankZero: true, decimals: 0 }), v: l.interestPaid || null },
              status: {
                t: l.status,
                cls: l.status.startsWith("Agrees") ? "text-green-700" : l.status.startsWith("This") ? "text-red-700" : "text-gray-500",
              },
              notes: l.lender.notes ?? "",
            },
          }))}
        />
        {banks.length > 0 && (
          <>
            <h2 className="mb-2 mt-5 text-sm font-semibold text-gray-700">Bank overdrafts</h2>
            <DataTable
              countLabel="banks"
              maxHeight="none"
              columns={[
                { key: "bank", header: "Bank" },
                { key: "used", header: "Overdraft used", align: "right", total: "money0" },
                { key: "rate", header: "Rate", align: "right" },
                { key: "yearly", header: "Interest per year", align: "right", total: "money0" },
              ]}
              rows={banks.map((b) => ({
                key: b.account.id,
                cells: {
                  bank: link(b.account.id, b.account.name),
                  used: { t: fmtMoney(-b.balance, { decimals: 0 }), v: -b.balance },
                  rate: { t: b.account.interestRate ? fmtPct(b.account.interestRate, 2) : "", v: b.account.interestRate || null },
                  yearly: { t: fmtMoney(b.yearlyInterest, { blankZero: true, decimals: 0 }), v: b.yearlyInterest || null },
                },
              }))}
            />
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
