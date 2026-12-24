import { PageHeader } from "@/components/shell";
import { MoreText } from "@/components/fold";
import { AutoForm, PrintButton } from "@/components/filters";
import { loadIndex } from "@/lib/books/load";
import { FormulaZone } from "@/components/formula-zone";
import { computePnl, computeStock, type PnlLine } from "@/lib/books/engine";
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
  const stock = computeStock(ix);
  const p = computePnl(ix, months, today, stock);
  const n = months.length;
  const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);
  const money = (v: number) => fmtMoney(v, { decimals: 0, blankZero: true });

  const m0 = (v: number | null | undefined) => fmtMoney(v ?? 0, { decimals: 0 });
  const label = (i: number) => (i < 0 ? `FY ${fy}` : fmtMonth(months[i]));
  /** "A 1,000 + B 2,000 = 3,000" */
  const listSum = (parts: { name: string; v: number }[], total: number) =>
    parts.length ? `${parts.map((x) => `${x.name} ${m0(x.v)}`).join(" + ")} = ${m0(total)}` : "Nothing this month";
  const at = (vals: number[], i: number) => (i < 0 ? sum(vals) : vals[i]);
  type Fx = (i: number) => string | undefined;

  const Row = ({ label: name, values, total, strong, pct, indent, f }: { label: string; values: (number | null)[]; total?: number | null; strong?: boolean; pct?: boolean; indent?: boolean; f?: Fx }) => (
    <tr className={cn(strong && "font-semibold [&>td]:bg-amber-50/60")}>
      <td className={cn(indent && "pl-6")}>{name}</td>
      {values.map((v, i) => (
        <td key={i} className={cn("num cursor-default", v !== null && v < 0 && !pct && "text-red-700")} data-name={`${name} · ${label(i)}`} data-f={v === null ? undefined : f?.(i)}>
          {v === null ? "" : pct ? fmtPct(v) : money(v)}
        </td>
      ))}
      <td
        className={cn("num cursor-default", total !== null && total !== undefined && total < 0 && !pct && "text-red-700")}
        data-name={`${name} · total`}
        data-f={total === null || total === undefined ? undefined : f?.(-1) ?? (pct ? undefined : `Total of the months = ${m0(total)}`)}
      >
        {total === null || total === undefined ? "" : pct ? fmtPct(total) : money(total)}
      </td>
    </tr>
  );
  const Lines = ({ lines, what }: { lines: PnlLine[]; what: string }) => (
    <>
      {lines.map((l) => (
        <Row
          key={l.account.id}
          label={l.account.name}
          values={l.values}
          total={l.total}
          indent
          f={(i) => `${what.replace("{a}", l.account.name)} in ${label(i)} = ${m0(at(l.values, i))}`}
        />
      ))}
    </>
  );
  const valRate = (id: string) => stock.byCommodity.get(id)?.valuationRate ?? 0;
  const cogsFx: Fx = (i) => {
    const parts = p.cogsQty
      .map((r) => ({ r, q: at(r.values, i) }))
      .filter((x) => x.q)
      .map((x) => `${x.r.commodity.name} ${fmtQty(x.q)} × valuation rate ${fmtMoney(valRate(x.r.commodity.id))}`);
    return parts.length ? `${parts.join(" + ")} = ${m0(-at(p.cogs, i))}  (quantity sold × the Stock page valuation rate)` : "Nothing sold this month";
  };
  const pctFx = (num: number[], numName: string): Fx => (i) => {
    const r = at(p.totalRevenue, i);
    return r ? `${numName} ${m0(at(num, i))} ÷ Total revenue ${m0(r)} = ${fmtPct(at(num, i) / r)}` : undefined;
  };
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
        <MoreText className={cn("mx-4 mb-3 rounded px-3 py-2 text-sm", ab >= rate ? "bg-green-50 text-green-900" : "bg-red-50 text-red-900")}>
          For every ₹100 borrowed the business earns ₹{(ab * 100).toFixed(1)} a year before interest, and pays ₹{(rate * 100).toFixed(1)} a year in interest —{" "}
          {ab >= rate
            ? `the borrowing is paying off (₹${((ab - rate) * 100).toFixed(1)} left over per ₹100).`
            : `the borrowing costs more than it earns (₹${((rate - ab) * 100).toFixed(1)} lost per ₹100 each year).`}{" "}
          To break even, profit before interest must reach ₹{(p.yearlyInterest / 12 / 1e5).toFixed(2)} lakh a month; so far it averages ₹
          {((ab * p.borrowed) / 12 / 1e5).toFixed(2)} lakh.
        </MoreText>
      )}
      <div className="px-4">
        <FormulaZone>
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
              <Lines lines={p.revenue} what="Daybook lines FROM {a} (sales), less any lines TO it" />
              <Row
                label="Total revenue"
                values={p.totalRevenue}
                total={tRev}
                strong
                f={(i) => listSum(p.revenue.map((l) => ({ name: l.account.name, v: at(l.values, i) })).filter((x) => x.v), at(p.totalRevenue, i))}
              />
              <Row label="Cost of goods sold" values={p.cogs} total={sum(p.cogs)} indent f={cogsFx} />
              <Row
                label="GROSS PROFIT"
                values={p.grossProfit}
                total={sum(p.grossProfit)}
                strong
                f={(i) => `Total revenue ${m0(at(p.totalRevenue, i))} − Cost of goods sold ${m0(-at(p.cogs, i))} = ${m0(at(p.grossProfit, i))}`}
              />
              <Row label="Gross margin %" values={p.grossMargin} total={ratio(sum(p.grossProfit))} pct indent f={pctFx(p.grossProfit, "Gross profit")} />
              <Section label="OPERATING EXPENSES" />
              <Lines lines={p.opex} what="Daybook lines TO {a} (shown as minus)" />
              <Row
                label="Total operating expenses"
                values={p.totalOpex}
                total={sum(p.totalOpex)}
                strong
                f={(i) => listSum(p.opex.map((l) => ({ name: l.account.name, v: at(l.values, i) })).filter((x) => x.v), at(p.totalOpex, i))}
              />
              <Row
                label="OPERATING PROFIT"
                values={p.operatingProfit}
                total={sum(p.operatingProfit)}
                strong
                f={(i) => `Gross profit ${m0(at(p.grossProfit, i))} − Operating expenses ${m0(-at(p.totalOpex, i))} = ${m0(at(p.operatingProfit, i))}`}
              />
              <Section label="FINANCE COST (interest)" />
              <Lines lines={p.finance} what="Daybook lines TO {a} (shown as minus)" />
              <Row
                label="Total finance cost"
                values={p.totalFinance}
                total={sum(p.totalFinance)}
                strong
                f={(i) => listSum(p.finance.map((l) => ({ name: l.account.name, v: at(l.values, i) })).filter((x) => x.v), at(p.totalFinance, i))}
              />
              <Row
                label="NET PROFIT"
                values={p.netProfit}
                total={sum(p.netProfit)}
                strong
                f={(i) => `Operating profit ${m0(at(p.operatingProfit, i))} − Finance cost ${m0(-at(p.totalFinance, i))} = ${m0(at(p.netProfit, i))}`}
              />
              <Row label="Operating margin %" values={p.operatingMargin} total={ratio(sum(p.operatingProfit))} pct indent f={pctFx(p.operatingProfit, "Operating profit")} />
              <Row label="Net margin %" values={p.netMargin} total={ratio(sum(p.netProfit))} pct indent f={pctFx(p.netProfit, "Net profit")} />
              <Section label="RETURN ON BORROWED MONEY (yearly %)" />
              <Row
                label="Return on borrowed money"
                values={p.returnOnBorrowed}
                total={p.returnOverall}
                pct
                indent
                f={(i) =>
                  `Operating profit ${m0(at(p.operatingProfit, i))} × 365 ÷ days ${i < 0 ? "since the first month" : "in the month"} ÷ Money borrowed ${m0(p.borrowed)} = ${fmtPct(i < 0 ? p.returnOverall : p.returnOnBorrowed[i])} a year`
                }
              />
              <tr>
                <td className="pl-6">Average interest rate we pay</td>
                <td colSpan={n} />
                <td className="num" data-name="Average interest rate" data-f={`Interest per year ${m0(p.yearlyInterest)} ÷ Money borrowed ${m0(p.borrowed)} = ${fmtPct(p.avgInterestRate)}`}>
                  {fmtPct(p.avgInterestRate)}
                </td>
              </tr>
              <tr>
                <td className="pl-6">Money borrowed today (lenders + bank OD)</td>
                <td colSpan={n} />
                <td className="num" data-name="Money borrowed" data-f={`Cr balances of every Lender and Bank account (Balances page) = ${m0(p.borrowed)}`}>
                  {fmtMoney(p.borrowed, { decimals: 0 })}
                </td>
              </tr>
              <tr>
                <td className="pl-6">Interest on it, per year</td>
                <td colSpan={n} />
                <td className="num" data-name="Interest per year" data-f={`Each lender's / bank's balance owed × its interest % (Masters), added up = ${m0(p.yearlyInterest)}`}>
                  {fmtMoney(p.yearlyInterest, { decimals: 0 })}
                </td>
              </tr>
              <tr>
                <td className="pl-6">Operating profit covers the interest (times)</td>
                <td colSpan={n} />
                <td
                  className="num"
                  data-name="Interest cover"
                  data-f={p.interestCover === null ? undefined : `Yearly operating profit ${m0((p.returnOverall ?? 0) * p.borrowed)} ÷ Interest per year ${m0(p.yearlyInterest)} = ${p.interestCover.toFixed(2)} times`}
                >
                  {p.interestCover === null ? "" : p.interestCover.toFixed(2)}
                </td>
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
        </FormulaZone>
        <p className="mt-2 text-xs text-gray-500">
          Return figures are annualised from the months shown, so a few months is only a rough guide - turmeric is seasonal. Accounts marked
          &quot;Finance cost&quot; in Masters are shown under FINANCE COST.
        </p>
      </div>
    </div>
  );
}
