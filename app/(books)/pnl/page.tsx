import { PageHeader } from "@/components/shell";
import { AutoForm, PrintButton } from "@/components/filters";
import { loadIndex } from "@/lib/books/load";
import { computePnl, type PnlLine } from "@/lib/books/engine";
import { financialYear, fmtMonth, fyRange, monthKey, monthRange, todayIST } from "@/lib/books/dates";
import { fmtMoney, fmtPct, fmtQty } from "@/lib/books/format";
import { cn } from "@/lib/utils";

export default async function PnlPage({ searchParams }: { searchParams: Promise<{ fy?: string }> }) {
  const sp = await searchParams;
  const ix = await loadIndex();
  const today = todayIST();
  const fys = [...new Set([...ix.entries.map((e) => financialYear(e.date)), financialYear(today)])].sort().reverse();
  const fy = sp.fy && fys.includes(sp.fy) ? sp.fy : financialYear(today);
  const { from, to } = fyRange(fy);
  const used = new Set(ix.entries.map((e) => monthKey(e.date)));
  const end = to < today ? to : today;
  const months = monthRange(from, end).filter((m) => used.has(m));
  const p = computePnl(ix, months, today);
  const n = months.length;
  const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);
  const money = (v: number) => fmtMoney(v, { decimals: 0, blankZero: true });

  const Row = ({ label, values, total, strong, pct, indent }: { label: string; values: (number | null)[]; total?: number | null; strong?: boolean; pct?: boolean; indent?: boolean }) => (
    <tr className={cn(strong && "font-semibold [&>td]:bg-amber-50/60")}>
      <td className={cn(indent && "pl-6")}>{label}</td>
      {values.map((v, i) => (
        <td key={i} className={cn("num", v !== null && v < 0 && !pct && "text-red-700")}>
          {v === null ? "" : pct ? fmtPct(v) : money(v)}
        </td>
      ))}
      <td className={cn("num", total !== null && total !== undefined && total < 0 && !pct && "text-red-700")}>
        {total === null || total === undefined ? "" : pct ? fmtPct(total) : money(total)}
      </td>
    </tr>
  );
  const Lines = ({ lines }: { lines: PnlLine[] }) => (
    <>
      {lines.map((l) => (
        <Row key={l.account.id} label={l.account.name} values={l.values} total={l.total} indent />
      ))}
    </>
  );
  const Section = ({ label }: { label: string }) => (
    <tr className="section">
      <td colSpan={n + 2}>{label}</td>
    </tr>
  );
  const tRev = sum(p.totalRevenue);
  const ratio = (num: number) => (tRev ? num / tRev : null);
  const ab = p.returnOverall;
  const rate = p.avgInterestRate;

  return (
    <div className="pb-6">
      <PageHeader
        title="Profit & Loss — month by month"
        sub="Live from the Daybook. Cost of goods sold uses each commodity's current valuation rate from Stock, so it is an estimate, not a tax figure."
      >
        <AutoForm>
          <select name="fy" defaultValue={fy} className="field">
            {fys.map((f) => (
              <option key={f} value={f}>
                FY {f}
              </option>
            ))}
          </select>
        </AutoForm>
        <PrintButton />
      </PageHeader>
      {ab !== null && rate !== null && (
        <div className={cn("mx-4 mb-3 rounded px-3 py-2 text-sm", ab >= rate ? "bg-green-50 text-green-900" : "bg-red-50 text-red-900")}>
          For every ₹100 borrowed the business earns ₹{(ab * 100).toFixed(1)} a year before interest, and pays ₹{(rate * 100).toFixed(1)} a year in interest —{" "}
          {ab >= rate
            ? `the borrowing is paying off (₹${((ab - rate) * 100).toFixed(1)} left over per ₹100).`
            : `the borrowing costs more than it earns (₹${((rate - ab) * 100).toFixed(1)} lost per ₹100 each year).`}{" "}
          To break even, profit before interest must reach ₹{(p.yearlyInterest / 12 / 1e5).toFixed(2)} lakh a month; so far it averages ₹
          {((ab * p.borrowed) / 12 / 1e5).toFixed(2)} lakh.
        </div>
      )}
      <div className="px-4">
        <div className="overflow-auto rounded border border-gray-300 bg-white print-full">
          <table className="sheet w-full">
            <thead>
              <tr>
                <th className="min-w-[220px]"> </th>
                {months.map((m) => (
                  <th key={m} className="num">
                    {fmtMonth(m)}
                  </th>
                ))}
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              <Section label="REVENUE" />
              <Lines lines={p.revenue} />
              <Row label="Total revenue" values={p.totalRevenue} total={tRev} strong />
              <Row label="Cost of goods sold" values={p.cogs} total={sum(p.cogs)} indent />
              <Row label="GROSS PROFIT" values={p.grossProfit} total={sum(p.grossProfit)} strong />
              <Row label="Gross margin %" values={p.grossMargin} total={ratio(sum(p.grossProfit))} pct indent />
              <Section label="OPERATING EXPENSES" />
              <Lines lines={p.opex} />
              <Row label="Total operating expenses" values={p.totalOpex} total={sum(p.totalOpex)} strong />
              <Row label="OPERATING PROFIT" values={p.operatingProfit} total={sum(p.operatingProfit)} strong />
              <Section label="FINANCE COST (interest)" />
              <Lines lines={p.finance} />
              <Row label="Total finance cost" values={p.totalFinance} total={sum(p.totalFinance)} strong />
              <Row label="NET PROFIT" values={p.netProfit} total={sum(p.netProfit)} strong />
              <Row label="Operating margin %" values={p.operatingMargin} total={ratio(sum(p.operatingProfit))} pct indent />
              <Row label="Net margin %" values={p.netMargin} total={ratio(sum(p.netProfit))} pct indent />
              <Section label="RETURN ON BORROWED MONEY (yearly %)" />
              <Row label="Return on borrowed money" values={p.returnOnBorrowed} total={p.returnOverall} pct indent />
              <tr>
                <td className="pl-6">Average interest rate we pay</td>
                <td colSpan={n} />
                <td className="num">{fmtPct(p.avgInterestRate)}</td>
              </tr>
              <tr>
                <td className="pl-6">Money borrowed today (lenders + bank OD)</td>
                <td colSpan={n} />
                <td className="num">{fmtMoney(p.borrowed, { decimals: 0 })}</td>
              </tr>
              <tr>
                <td className="pl-6">Interest on it, per year</td>
                <td colSpan={n} />
                <td className="num">{fmtMoney(p.yearlyInterest, { decimals: 0 })}</td>
              </tr>
              <tr>
                <td className="pl-6">Operating profit covers the interest (times)</td>
                <td colSpan={n} />
                <td className="num">{p.interestCover === null ? "" : p.interestCover.toFixed(2)}</td>
              </tr>
              {p.cogsQty.length > 0 && (
                <>
                  <Section label="QUANTITY SOLD (used for cost of goods sold)" />
                  {p.cogsQty.map((r) => (
                    <tr key={r.commodity.id}>
                      <td className="pl-6">
                        {r.commodity.name} ({r.commodity.unit})
                      </td>
                      {r.values.map((v, i) => (
                        <td key={i} className="num">
                          {fmtQty(v)}
                        </td>
                      ))}
                      <td className="num">{fmtQty(sum(r.values))}</td>
                    </tr>
                  ))}
                </>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-gray-500">
          Return figures are annualised from the months shown, so a few months is only a rough guide - turmeric is seasonal. Accounts marked
          &quot;Finance cost&quot; in Masters are shown under FINANCE COST.
        </p>
      </div>
    </div>
  );
}
