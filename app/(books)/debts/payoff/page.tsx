import { DebtsTabs } from "@/components/debts-tabs";
import { MoreText } from "@/components/fold";
import { DataTable } from "@/components/data-table";
import { PrintButton } from "@/components/filters";
import { loadDebts } from "@/lib/books/debts-load";
import { avalancheOrder, computeDebts, fmtDuration, monthAfter, payoffInput, simulatePayoff } from "@/lib/books/debts";
import { fmtMonth, todayIST } from "@/lib/books/dates";
import { fmtMoney, fmtPct } from "@/lib/books/format";
import { cn } from "@/lib/utils";
import { PayoffForm } from "./payoff-form";

export const dynamic = "force-dynamic";

export default async function PayoffPage() {
  const { debts, txns, payoff } = await loadDebts();
  const today = todayIST();
  const { debts: input, covered } = payoffInput(computeDebts(debts, txns), payoff.includeOverdrafts);
  const available = payoff.incomes.reduce((s, i) => s + i.monthly, 0);
  const plan = simulatePayoff(input, available);
  const scenarios = [available, ...payoff.scenarios.filter((x) => Math.round(x) !== Math.round(available))].map((amt) => ({ amt, res: simulatePayoff(input, amt) }));
  const clearedIn = new Map(plan.cleared.map((c) => [c.id, c.month]));
  const privateIds = new Set(input.filter((d) => d.kind === "Private loan").map((d) => d.id));
  const privateDone = (res: typeof plan) => {
    const ms = res.cleared.filter((c) => privateIds.has(c.id)).map((c) => c.month);
    return ms.length && ms.every((m) => m !== null) ? Math.max(...(ms as number[])) : null;
  };
  const when = (m: number | null) => (m === null ? "-" : `${fmtMonth(monthAfter(today, m))} (${fmtDuration(m)})`);

  // must-pay per kind
  const kinds = new Map<string, number>();
  for (const d of input) kinds.set(d.kind, (kinds.get(d.kind) ?? 0) + (d.emi ? d.emi : (d.balance * d.rate) / 12));

  return (
    <div className="pb-6">
      <DebtsTabs active="/debts/payoff" />
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pb-3 pt-3">
        <div>
          <h1 className="page-title">Payoff plan</h1>
          <MoreText className="page-sub">
            Each month the interest and EMIs are paid first; whatever is left goes to the costliest loan (highest rate first). When a loan is
            cleared, its interest goes to the next one.
          </MoreText>
        </div>
        <PrintButton />
      </div>
      <div className="grid gap-3 px-4 lg:grid-cols-2">
        <PayoffForm settings={payoff} />
        <div className="rounded border border-gray-200 bg-white p-3 text-sm">
          <div className="mb-2 font-semibold text-gray-700">Every month</div>
          <table className="w-full">
            <tbody>
              <tr>
                <td className="py-0.5">Money for the debts</td>
                <td className="text-right font-semibold tabular-nums">{fmtMoney(available, { decimals: 0 })}</td>
              </tr>
              {[...kinds].map(([k, v]) => (
                <tr key={k} className="text-gray-600">
                  <td className="py-0.5 pl-3">- {k === "EMI loan" ? "EMIs" : `${k} interest`}</td>
                  <td className="text-right tabular-nums">{fmtMoney(-v, { decimals: 0 })}</td>
                </tr>
              ))}
              <tr className="border-t border-gray-200">
                <td className="py-1 font-medium" title="= every loan's interest for a month (owed × rate ÷ 12) + every EMI">
                  Must pay just to stand still
                </td>
                <td className="text-right font-medium tabular-nums">{fmtMoney(plan.minimum, { decimals: 0 })}</td>
              </tr>
              <tr className={cn("border-t-2", plan.surplus < 0 ? "border-red-300 text-red-700" : "border-green-300 text-green-800")}>
                <td className="py-1 font-semibold" title="= Money for the debts − Must pay just to stand still">
                  {plan.surplus < 0 ? "SHORT every month" : "Left to pay back principal"}
                </td>
                <td className="text-right text-base font-semibold tabular-nums">{fmtMoney(plan.surplus, { decimals: 0 })}</td>
              </tr>
            </tbody>
          </table>
          <div className={cn("mt-3 rounded px-3 py-2", plan.months === null ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800")}>
            {plan.months === null ? (
              plan.surplus < 0 ? (
                "The money coming in does not cover the interest - the debt grows every month."
              ) : (
                "At this amount the debts take more than 40 years to clear."
              )
            ) : (
              <>
                Debt-free by <b>{when(plan.months)}</b>, paying {fmtMoney(plan.totalInterest, { decimals: 0 })} interest on the way.
                {privateDone(plan) !== null && (
                  <>
                    {" "}
                    Private loans cleared by <b>{when(privateDone(plan))}</b>.
                  </>
                )}
              </>
            )}
          </div>
          {covered.length > 0 && (
            <p className="mt-2 text-xs text-gray-500">
              <b>{fmtMoney(covered.reduce((s, c) => s + c.amount, 0), { decimals: 0 })}</b> is left out of this plan, because money lent to
              others will pay it: {covered.map((c) => `${fmtMoney(c.amount, { decimals: 0 })} of ${c.loan} (${c.lent})`).join(", ")}. This
              counts on them paying the interest and the money back. If one stops, clear its &quot;Covers loan&quot; box on the Debts list.
            </p>
          )}
          {!payoff.includeOverdrafts && <p className="mt-2 text-xs text-gray-500">Bank overdrafts are left out (they are working capital).</p>}
        </div>
      </div>

      <h2 className="mb-2 mt-5 px-4 text-sm font-semibold text-gray-700">What if more money went to the debts?</h2>
      <div className="px-4">
        <DataTable
          countLabel="amounts"
          maxHeight="none"
          columns={[
            { key: "amt", header: "Money for debts per month", align: "right" },
            { key: "left", header: "Left for principal", align: "right" },
            { key: "private", header: "Private loans cleared by" },
            { key: "free", header: "Debt-free by" },
            { key: "interest", header: "Total interest paid", align: "right" },
          ]}
          rows={scenarios.map(({ amt, res }, i) => ({
            key: String(i),
            cls: i === 0 ? "bg-amber-50 font-medium" : undefined,
            cells: {
              amt: { t: fmtMoney(amt, { decimals: 0 }) + (i === 0 ? " (now)" : ""), v: amt },
              left: {
                t: fmtMoney(res.surplus, { decimals: 0 }),
                v: res.surplus,
                cls: res.surplus < 0 ? "text-red-700" : undefined,
                f: `Money per month ${fmtMoney(amt, { decimals: 0 })} − Must pay (interest + EMIs) ${fmtMoney(res.minimum, { decimals: 0 })} = ${fmtMoney(res.surplus, { decimals: 0 })}`,
              },
              private: when(privateDone(res)),
              free: res.months === null ? "Never at this amount" : when(res.months),
              interest: {
                t: res.months === null ? "-" : fmtMoney(res.totalInterest, { decimals: 0 }),
                v: res.totalInterest,
                f: res.months === null ? undefined : `Interest added month by month (owed × rate ÷ 12) until every loan is cleared = ${fmtMoney(res.totalInterest, { decimals: 0 })}`,
              },
            },
          }))}
        />
      </div>

      <h2 className="mb-2 mt-5 px-4 text-sm font-semibold text-gray-700">Order to pay off (costliest first)</h2>
      <div className="px-4">
        <DataTable
          countLabel="loans"
          maxHeight="none"
          columns={[
            { key: "n", header: "#", align: "right" },
            { key: "name", header: "Loan" },
            { key: "kind", header: "Kind" },
            { key: "rate", header: "Rate", align: "right" },
            { key: "bal", header: "Still owed", align: "right", total: "money0" },
            { key: "mi", header: "Interest per month", align: "right", total: "money0" },
            { key: "yi", header: "Saved per year once cleared", align: "right", total: "money0" },
            { key: "when", header: "Cleared by (this plan)" },
          ]}
          rows={avalancheOrder(input).map((d, i) => ({
            key: d.id,
            cells: {
              n: String(i + 1),
              name: d.name,
              kind: d.kind + (d.emi ? ` (EMI ${fmtMoney(d.emi, { decimals: 0 })})` : ""),
              rate: { t: fmtPct(d.rate, 2), v: d.rate },
              bal: { t: fmtMoney(d.balance, { decimals: 0 }), v: d.balance },
              mi: {
                t: fmtMoney((d.balance * d.rate) / 12, { decimals: 0 }),
                v: (d.balance * d.rate) / 12,
                f: `Still owed ${fmtMoney(d.balance, { decimals: 0 })} × ${fmtPct(d.rate, 2)} ÷ 12 = ${fmtMoney((d.balance * d.rate) / 12, { decimals: 0 })}`,
              },
              yi: {
                t: fmtMoney(d.balance * d.rate, { decimals: 0 }),
                v: d.balance * d.rate,
                f: `Still owed ${fmtMoney(d.balance, { decimals: 0 })} × ${fmtPct(d.rate, 2)} = ${fmtMoney(d.balance * d.rate, { decimals: 0 })}`,
              },
              when: {
                t: when(clearedIn.get(d.id) ?? null),
                v: clearedIn.get(d.id) ?? 99999,
                f: `Month by month: interest and EMIs first, then all money left goes to the loans above this one, then to this one`,
              },
            },
          }))}
        />
      </div>

      {plan.years.length > 0 && (
        <>
          <h2 className="mb-2 mt-5 px-4 text-sm font-semibold text-gray-700">Year by year (this plan)</h2>
          <div className="px-4">
            <DataTable
              countLabel="years"
              maxHeight="none"
              columns={[
                { key: "y", header: "Year", align: "right" },
                { key: "to", header: "Up to" },
                { key: "interest", header: "Interest paid", align: "right", total: "money0" },
                { key: "principal", header: "Principal paid", align: "right", total: "money0" },
                { key: "owed", header: "Still owed at the end", align: "right" },
              ]}
              rows={plan.years.slice(0, 40).map((y) => ({
                key: String(y.year),
                cells: {
                  y: String(y.year),
                  to: fmtMonth(monthAfter(today, Math.min(y.year * 12, plan.months ?? y.year * 12))),
                  interest: { t: fmtMoney(y.interest, { decimals: 0 }), v: y.interest },
                  principal: { t: fmtMoney(y.principal, { decimals: 0 }), v: y.principal },
                  owed: {
                    t: fmtMoney(y.owedEnd, { decimals: 0 }),
                    v: y.owedEnd,
                    f: `Owed at the start of the year + interest ${fmtMoney(y.interest, { decimals: 0 })} − paid ${fmtMoney(y.interest + y.principal, { decimals: 0 })} = ${fmtMoney(y.owedEnd, { decimals: 0 })}`,
                  },
                },
              }))}
            />
          </div>
        </>
      )}
      <p className="mt-2 px-4 text-xs text-gray-500">
        A projection: it assumes the same money every month, today&apos;s rates, and no new borrowing. ECLGS is treated as interest-only. Change the
        money above to see the effect.
      </p>
    </div>
  );
}
