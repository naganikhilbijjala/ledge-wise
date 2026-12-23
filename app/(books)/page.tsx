import Link from "next/link";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { FormulaZone } from "@/components/formula-zone";
import { loadIndex } from "@/lib/books/load";
import { loadDebts } from "@/lib/books/debts-load";
import { computeDebts, debtTotals, fundLedger, interestDue, owedByAccount } from "@/lib/books/debts";
import { computeBalances, computeDashboard, computeLoans, computeReceivables, computeStock } from "@/lib/books/engine";
import { fmtDate, isValidISO, monthEnd, monthKey, todayIST } from "@/lib/books/dates";
import { fmtMoney, fmtPct, fmtQty } from "@/lib/books/format";
import { cn } from "@/lib/utils";

function Line({ label, value, strong, href, tone, f }: { label: string; value: string; strong?: boolean; href?: string; tone?: "red" | "green"; f?: string }) {
  const v = (
    <span
      data-f={f}
      data-name={f ? label.trim() : undefined}
      className={cn("tabular-nums", f && "cursor-default", strong && "font-semibold", tone === "red" && "text-red-700", tone === "green" && "text-green-700")}
    >
      {value}
    </span>
  );
  return (
    <div className={cn("flex items-baseline justify-between gap-4 py-1 text-sm", strong && "border-t border-gray-200 pt-1.5")}>
      {href ? (
        <Link href={href} className="text-gray-700 hover:text-amber-700 hover:underline">
          {label}
        </Link>
      ) : (
        <span className={cn("text-gray-700", strong && "font-semibold text-gray-900")}>{label}</span>
      )}
      {v}
    </div>
  );
}

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card p-4">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h2>
      {children}
    </section>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const today = todayIST();
  const from = isValidISO(sp.from) ? sp.from : `${monthKey(today)}-01`;
  const to = isValidISO(sp.to) ? sp.to : monthEnd(monthKey(from));
  const ix = await loadIndex();
  const balances = computeBalances(ix);
  const stock = computeStock(ix);
  const bills = computeReceivables(ix, today);
  const { debts, txns } = await loadDebts();
  const debtRows = computeDebts(debts, txns);
  const debtTot = debtTotals(debtRows);
  const loans = computeLoans(ix, balances, owedByAccount(debtRows));
  const ledger = fundLedger(txns);
  const inHand = ledger.length ? ledger[ledger.length - 1].balance : 0;
  const nowMonth = monthKey(today);
  const dueLeft = interestDue(debts, txns, { from: nowMonth, to: nowMonth, today }).reduce(
    (s, r) => s + r.periods.reduce((a, p) => a + Math.max(0, p.due - p.paid), 0),
    0,
  );
  const d = computeDashboard(ix, { from, to }, today, { balances, stock, bills, loans });
  const m = (n: number) => fmtMoney(n, { decimals: 0 });

  return (
    <div className="pb-8">
      <PageHeader title="Dashboard" sub={`The whole business on one page · today ${fmtDate(today)}`}>
        <form className="flex items-center gap-2 text-sm">
          <label className="text-gray-500">Period</label>
          <input type="date" name="from" defaultValue={from} className="field" />
          <span className="text-gray-400">to</span>
          <input type="date" name="to" defaultValue={to} className="field" />
          <button className="rounded bg-amber-500 px-3 py-1.5 text-white hover:bg-amber-600">Show</button>
        </form>
      </PageHeader>

      <FormulaZone className="px-4 [&>div:first-child]:mb-3">
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <Box title="Money position today">
            <Line label="Cash in hand" f={`Total balance of every Cash account = ${m(d.cash)}`} value={m(d.cash)} href="/ledger" />
            <Line label="Money in bank(s)" f={`Total of the Bank accounts that are in credit (Dr) = ${m(d.bank)}`} value={m(d.bank)} href="/balances?group=Bank" />
            <Line label="Total money available" f={`Cash in hand ${m(d.cash)} + Money in bank(s) ${m(d.bank)} = ${m(d.totalMoney)}`} value={m(d.totalMoney)} strong />
            <Line label="Investments held" f={`Total Dr balance of the Investment accounts = ${m(d.investments)}`} value={m(d.investments)} href="/balances?group=Investment" />
          </Box>
          <Box title="Money others owe you">
            <Line label="Outstanding from customers" f={`Total Dr balance of the Customer accounts (= open bills on Receivables) = ${m(d.customersOwe)}`} value={m(d.customersOwe)} href="/receivables" />
            <Line label="   of which OVERDUE" f={`Balance Due of the bills past their Due Date = ${m(d.overdue)}`} value={m(d.overdue)} tone={d.overdue ? "red" : undefined} href="/receivables?status=OVERDUE" />
            <Line label="   still within credit period" f={`Balance Due of the bills not yet due = ${m(d.notYetDue)}`} value={m(d.notYetDue)} />
            <Line label="Number of overdue bills" f={`Bills on Receivables with status OVERDUE = ${d.overdueBills}`} value={String(d.overdueBills)} />
            <Line label="Money lent out (to come back)" f={`Total Dr balance of the Borrower accounts = ${m(d.lentOut)}`} value={m(d.lentOut)} href="/balances?group=Borrower" />
          </Box>
          <Box title="Money you owe">
            <Line label="Owed to farmers / suppliers" f={`Total Cr balance of the Farmer / Supplier accounts = ${m(d.owedFarmers)}`} value={m(d.owedFarmers)} href="/balances?group=Farmer+%2F+Supplier" />
            <Line label="Owed to mill / service providers" f={`Total Cr balance of the Mill / Service accounts = ${m(d.owedMill)}`} value={m(d.owedMill)} />
            <Line label="Owed to private lenders" f={`Total Cr balance of the Lender accounts = ${m(d.owedLenders)}`} value={m(d.owedLenders)} href="/loans" />
            <Line label="Bank overdraft used" f={`Total Cr balance of the Bank accounts (overdrafts) = ${m(d.overdraft)}`} value={m(d.overdraft)} href="/balances?group=Bank" />
            <Line label="Total you owe" f={`Farmers ${m(d.owedFarmers)} + Mill ${m(d.owedMill)} + Lenders ${m(d.owedLenders)} + Overdraft ${m(d.overdraft)} = ${m(d.totalOwe)}`} value={m(d.totalOwe)} strong tone="red" />
          </Box>
          <Box title="Net worth">
            <Line label="Cash + bank + investments + receivables + money lent + stock − owed" f={`Cash ${m(d.cash)} + Bank ${m(d.bank)} + Investments ${m(d.investments)} + Customers ${m(d.customersOwe)} + Lent out ${m(d.lentOut)} + Stock ${m(d.stockValue)} − Owed ${m(d.totalOwe)} = ${m(d.netWorth)}`} value={m(d.netWorth)} strong tone={d.netWorth < 0 ? "red" : "green"} />
          </Box>
        </div>

        <div className="space-y-4">
          <Box title={`Selected period · ${fmtDate(from)} – ${fmtDate(to)}`}>
            <Line label="Sales" f={`Daybook lines FROM an Income account in the period = ${m(d.period.sales)}`} value={m(d.period.sales)} />
            <Line label="Purchases (goods bought)" f={`Daybook lines TO a Purchase account in the period = ${m(d.period.purchases)}`} value={m(d.period.purchases)} />
            <Line label="Expenses (mill, transport, labour…)" f={`Daybook lines TO an Expense account in the period = ${m(d.period.expenses)}`} value={m(d.period.expenses)} />
            <Line label="Rough profit (sales − purchases − expenses)" f={`Sales ${m(d.period.sales)} − Purchases ${m(d.period.purchases)} − Expenses ${m(d.period.expenses)} = ${m(d.period.roughProfit)}`} value={m(d.period.roughProfit)} strong tone={d.period.roughProfit < 0 ? "red" : "green"} />
            <p className="pt-1 text-xs text-gray-500">Cash-style profit: ignores stock still lying with you. See P&amp;L for the proper figure.</p>
            {d.period.qtyBought.length > 0 && (
              <div className="pt-2 text-sm">
                <div className="text-gray-500">Bought</div>
                {d.period.qtyBought.map((q) => (
                  <Line key={q.commodity.id} label={q.commodity.name} value={`${fmtQty(q.qty)} ${q.commodity.unit}`} />
                ))}
              </div>
            )}
            {d.period.qtySold.length > 0 && (
              <div className="pt-2 text-sm">
                <div className="text-gray-500">Sold</div>
                {d.period.qtySold.map((q) => (
                  <Line key={q.commodity.id} label={q.commodity.name} value={`${fmtQty(q.qty)} ${q.commodity.unit}`} />
                ))}
              </div>
            )}
            <Line label="Milling yield (output ÷ input)" f={"Output Qty ÷ Input Qty of the Processing batches dated in the period"} value={d.period.millingYield === null ? "-" : fmtPct(d.period.millingYield)} />
          </Box>
          <Box title="GST">
            <Line label="GST on sales in the period" f={`GST on lines FROM an Income account in the period = ${m(d.period.gstOnSales)}`} value={m(d.period.gstOnSales)} />
            <Line label="GST on purchases & expenses in the period" f={`GST on lines TO a Purchase or Expense account in the period = ${m(d.period.gstOnPurchases)}`} value={m(d.period.gstOnPurchases)} />
            <Line label="Net GST for the period" f={`GST on sales ${m(d.period.gstOnSales)} − GST on purchases ${m(d.period.gstOnPurchases)} = ${m(d.period.gstOnSales - d.period.gstOnPurchases)}`} value={m(d.period.gstOnSales - d.period.gstOnPurchases)} strong />
            <Line label="GST paid to the department (all time)" f={`Daybook lines TO the GST account (Settings) = ${m(d.gstPaidToDept)}`} value={m(d.gstPaidToDept)} />
            <Line
              label={d.gstStillToPay >= 0 ? "GST still to pay to the government" : "GST paid in advance"}
              value={m(Math.abs(d.gstStillToPay))}
              strong
              f={`Cr balance of the GST account (GST collected − GST paid and claimed) = ${m(d.gstStillToPay)}`}
            />
          </Box>
          <Box title="Since the books started">
            <Line label="Total sales" f={`Total Credit of the Income accounts = ${m(d.sinceStart.sales)}`} value={m(d.sinceStart.sales)} />
            <Line label="Total purchases" f={`Total Debit of the Purchase accounts = ${m(d.sinceStart.purchases)}`} value={m(d.sinceStart.purchases)} />
            <Line label="Total expenses" f={`Total Debit of the Expense accounts = ${m(d.sinceStart.expenses)}`} value={m(d.sinceStart.expenses)} />
            <Line label="Money taken for household" f={`Total Debit of the Capital / Loan accounts = ${m(d.sinceStart.household)}`} value={m(d.sinceStart.household)} />
            <Line label="Interest paid so far" f={`Daybook lines TO the accounts marked Finance cost = ${m(d.sinceStart.interestPaid)}`} value={m(d.sinceStart.interestPaid)} />
          </Box>
        </div>

        <div className="space-y-4">
          <Box title="Health checks (should all be OK)">
            {d.checks.map((c) => (
              <Link key={c.label} href={c.href ?? "#"} className="flex items-start gap-2 py-1 text-sm hover:underline">
                {c.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-green-600" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0 text-red-600" />}
                <span>
                  <span className="font-medium">{c.label}:</span> <span className={c.ok ? "text-gray-600" : "text-red-700"}>{c.detail}</span>
                </span>
              </Link>
            ))}
            <div className="pt-1 text-xs text-gray-500">{ix.entries.length} entries recorded</div>
          </Box>
          <Box title="Stock on hand">
            <div className="grid grid-cols-[1fr_auto_auto] gap-x-6 text-sm">
              <span className="pb-1 text-xs text-gray-500">Commodity</span>
              <span className="pb-1 text-right text-xs text-gray-500">Quantity</span>
              <span className="pb-1 text-right text-xs text-gray-500">Value (Rs)</span>
              {d.stock
                .filter((s) => Math.abs(s.closing) > 0.0005)
                .map((s) => (
                  <div key={s.commodity.id} className={cn("contents", s.closing < 0 && "text-red-700")}>
                    <Link href="/stock" className="py-1 text-gray-700 hover:text-amber-700 hover:underline">
                      {s.commodity.name}
                    </Link>
                    <span className="py-1 text-right tabular-nums">
                      {fmtQty(s.closing)} {s.commodity.unit}
                    </span>
                    <span
                      className="cursor-default py-1 text-right tabular-nums"
                      data-name={`${s.commodity.name} value`}
                      data-f={`Closing stock ${fmtQty(s.closing)} × Valuation Rate ${fmtMoney(s.valuationRate)} = ${m(s.value)}`}
                    >
                      {m(s.value)}
                    </span>
                  </div>
                ))}
              <span className="col-span-2 mt-0.5 border-t border-gray-200 pt-1.5 font-semibold text-gray-900">Total stock value</span>
              <span
                className="mt-0.5 cursor-default border-t border-gray-200 pt-1.5 text-right font-semibold tabular-nums"
                data-name="Total stock value"
                data-f={`Total of STOCK VALUE on the Stock page = ${m(d.stockValue)}`}
              >
                {m(d.stockValue)}
              </span>
            </div>
          </Box>
          <Box title="How fast the money comes back">
            <Line label="Average days to collect a bill" f={`Average of Days to Collect over the ${d.collection.count} fully paid bills (Receivables)`} value={d.collection.avgDays === null ? "-" : d.collection.avgDays.toFixed(1)} />
            <Line label="Slowest bill so far (days)" f={"Longest Days to Collect among the fully paid bills"} value={d.collection.slowest === null ? "-" : String(d.collection.slowest)} />
            <Line label="Fastest bill so far (days)" f={"Shortest Days to Collect among the fully paid bills"} value={d.collection.fastest === null ? "-" : String(d.collection.fastest)} />
            <Line label="Bills counted (fully paid)" f={"Bills on Receivables with status PAID"} value={String(d.collection.count)} />
          </Box>
          <Box title="Family debts (Debts list)">
            <Line label="Total still owed (all loans + bank)" f={`Total of Still owed on the Debts list (active loans, not money lent out) = ${m(debtTot.owed)}`} value={m(debtTot.owed)} tone="red" href="/debts" />
            <Line label="Interest per year" f={`Total of Interest / yr on the Debts list = ${m(debtTot.yearlyInterest)}`} value={m(debtTot.yearlyInterest)} href="/debts" />
            <Line label="Every month (interest + EMIs)" f={`Total of Per month on the Debts list = ${m(debtTot.monthlyCost)}`} value={m(debtTot.monthlyCost)} href="/debts/payoff" />
            <Line label="Interest still to pay this month" f={`Interest due this month − interest paid for it (Interest due tab) = ${m(dueLeft)}`} value={m(dueLeft)} tone={dueLeft ? "red" : undefined} href="/debts/interest" />
            <Line label="Money in hand with Nana" f={`Everything sent − everything paid out of it (Money sent & paid) = ${m(inHand)}`} value={m(inHand)} tone={inHand < 0 ? "red" : "green"} href="/debts/money" />
          </Box>
          <Box title="Yearly interest burden (books)">
            <Line label="Interest per year on what is owed" f={`Each Lender / Bank balance owed × its interest % in Masters, added up = ${m(d.yearlyInterest)}`} value={m(d.yearlyInterest)} tone="red" href="/loans" />
            <Line label="Which is per month" f={`Interest per year ${m(d.yearlyInterest)} ÷ 12 = ${m(d.yearlyInterest / 12)}`} value={m(d.yearlyInterest / 12)} />
          </Box>
        </div>
      </div>
      </FormulaZone>
    </div>
  );
}
