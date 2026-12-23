import Link from "next/link";
import { PrintButton } from "@/components/filters";
import { DataTable } from "@/components/data-table";
import { DebtsTabs } from "@/components/debts-tabs";
import { loadIndex } from "@/lib/books/load";
import { loadDebts } from "@/lib/books/debts-load";
import { computeDebts, owedByAccount } from "@/lib/books/debts";
import { computeBalances, computeLoans } from "@/lib/books/engine";
import { fmtMoney, fmtPct } from "@/lib/books/format";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function LoansPage() {
  const [ix, { debts, txns }] = await Promise.all([loadIndex(), loadDebts()]);
  const balances = computeBalances(ix);
  const debtRows = computeDebts(debts, txns);
  const owed = owedByAccount(debtRows);
  const loans = computeLoans(ix, balances, owed);
  const banks = [...balances.values()].filter((r) => r.account.group === "Bank" && (r.balance < 0 || owed.has(r.account.id)));
  const unlinked = debtRows.filter((r) => !r.debt.accountId && r.debt.status !== "Cleared" && r.debt.kind !== "Lent out");
  const link = (id: string, name: string) => ({
    t: name,
    n: (
      <Link href={`/ledger?account=${id}`} className="hover:text-amber-700 hover:underline">
        {name}
      </Link>
    ),
  });
  const linkedNames = (accountId: string) =>
    debtRows.filter((r) => r.debt.accountId === accountId).map((r) => `${r.debt.name}${r.debt.status === "Cleared" ? " (cleared)" : ""}`).join(", ");
  const mismatched = loans.filter((l) => l.difference !== null && Math.round(l.difference) !== 0).length;
  const diffCell = (diff: number | null, books?: number, list?: number | null) => ({
    t: diff === null ? "" : fmtMoney(diff, { blankZero: true, decimals: 0 }),
    v: diff || null,
    cls: cn(diff && Math.round(diff) !== 0 && "font-semibold text-red-700"),
    f: diff === null || books === undefined ? undefined : `Books ${fmtMoney(books, { decimals: 0 })} − Debts list ${fmtMoney(list ?? 0, { decimals: 0 })} = ${fmtMoney(diff, { decimals: 0 })}`,
  });

  return (
    <div className="pb-6">
      <DebtsTabs active="/loans" />
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pb-3 pt-3">
        <div>
          <h1 className="page-title">Check against books</h1>
          <p className="page-sub">
            What each lender is still owed per the Daybook, against the Debts list. If they differ, one of them has missed an entry.
          </p>
        </div>
        <PrintButton />
      </div>
      <div className="px-4">
        <div className={cn("mb-3 rounded px-3 py-2 text-sm", mismatched ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800")}>
          {mismatched
            ? `${mismatched} lender(s) disagree with the Debts list. Add the missing Daybook entry, or fix the loan on the Debts list.`
            : "Every lender agrees with the Debts list."}
        </div>
        <DataTable
          countLabel="lenders"
          maxHeight="none"
          columns={[
            { key: "lender", header: "Lender (books)" },
            { key: "owed", header: "Still owed (books)", align: "right", total: "money0", className: "font-medium" },
            { key: "sheet", header: "Still owed (Debts list)", align: "right", total: "money0" },
            { key: "diff", header: "Difference", align: "right" },
            { key: "rate", header: "Rate (books)", align: "right" },
            { key: "paid", header: "Interest paid (books)", align: "right", total: "money0" },
            { key: "status", header: "Status" },
          ]}
          rows={loans.map((l) => ({
            key: l.lender.id,
            cells: {
              lender: link(l.lender.id, l.lender.name),
              owed: {
                t: fmtMoney(l.owed, { decimals: 0 }),
                v: l.owed,
                f: `${l.lender.name}'s Cr balance on Balances (opening + lines TO it − lines FROM it, sign turned round) = ${fmtMoney(l.owed, { decimals: 0 })}`,
              },
              sheet: {
                t: l.debtsSheet === null ? "" : fmtMoney(l.debtsSheet, { decimals: 0 }),
                v: l.debtsSheet,
                f: l.debtsSheet === null ? undefined : `Still owed on the Debts list for ${linkedNames(l.lender.id)} = ${fmtMoney(l.debtsSheet, { decimals: 0 })}`,
              },
              diff: diffCell(l.difference, l.owed, l.debtsSheet),
              rate: { t: l.rate ? fmtPct(l.rate, 2) : "", v: l.rate || null },
              paid: { t: fmtMoney(l.interestPaid, { blankZero: true, decimals: 0 }), v: l.interestPaid || null },
              status: {
                t: l.status,
                cls: l.status.startsWith("Agrees") ? "text-green-700" : l.status.startsWith("This") ? "text-red-700" : "text-gray-500",
              },
            },
          }))}
        />
        {banks.length > 0 && (
          <>
            <h2 className="mb-2 mt-5 text-sm font-semibold text-gray-700">Bank accounts and loans</h2>
            <DataTable
              countLabel="banks"
              maxHeight="none"
              columns={[
                { key: "bank", header: "Bank (books)" },
                { key: "used", header: "Owed (books)", align: "right", total: "money0" },
                { key: "list", header: "Owed (Debts list)", align: "right", total: "money0" },
                { key: "diff", header: "Difference", align: "right" },
                { key: "rate", header: "Rate (books)", align: "right" },
              ]}
              rows={banks.map((b) => {
                const list = owed.get(b.account.id) ?? null;
                return {
                  key: b.account.id,
                  cells: {
                    bank: link(b.account.id, b.account.name),
                    used: { t: fmtMoney(-b.balance, { decimals: 0 }), v: -b.balance, f: `${b.account.name}'s balance on Balances, sign turned round = ${fmtMoney(-b.balance, { decimals: 0 })}` },
                    list: {
                      t: list === null ? "" : fmtMoney(list, { decimals: 0 }),
                      v: list,
                      f: list === null ? undefined : `Still owed on the Debts list for ${linkedNames(b.account.id)} = ${fmtMoney(list, { decimals: 0 })}`,
                    },
                    diff: diffCell(list === null ? null : -b.balance - list, -b.balance, list),
                    rate: { t: b.account.interestRate ? fmtPct(b.account.interestRate, 2) : "", v: b.account.interestRate || null },
                  },
                };
              })}
            />
          </>
        )}
        {unlinked.length > 0 && (
          <p className="mt-3 text-sm text-gray-600">
            Not in the books (no account linked on the Debts list): {unlinked.map((r) => r.debt.name).join(", ")}.
          </p>
        )}
        <p className="mt-2 text-xs text-gray-500">
          Link a loan to its lender account in the &quot;Account in the books&quot; column of the Debts list. Interest paid (books) counts Interest
          Paid entries that name the lender in the Party column.
        </p>
      </div>
    </div>
  );
}
