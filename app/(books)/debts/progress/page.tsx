import { DebtsTabs } from "@/components/debts-tabs";
import { DataTable } from "@/components/data-table";
import { PrintButton } from "@/components/filters";
import { MoreText } from "@/components/fold";
import { loadIndex } from "@/lib/books/load";
import { loadDebts } from "@/lib/books/debts-load";
import { computeProgress } from "@/lib/books/progress";
import { fmtDate, fmtMonth, todayIST } from "@/lib/books/dates";
import { fmtMoney } from "@/lib/books/format";
import { MonthChart, MoveBars } from "./charts";

export const dynamic = "force-dynamic";

const m0 = (n: number | null) => (n === null ? "-" : fmtMoney(n, { decimals: 0 }));

export default async function ProgressPage() {
  const [ix, { debts, txns, payoff }] = await Promise.all([loadIndex(), loadDebts()]);
  const today = todayIST();
  const money = payoff.incomes.reduce((s, i) => s + i.monthly, 0);
  const { months, flows } = computeProgress(ix, debts, txns, money, today);
  const first = months[0];
  const last = months[months.length - 1];
  const since = fmtDate(first.asOf);
  const change = last.owed - first.owed;
  const netChange = last.net - first.net;
  const behind = last.plan === null ? null : last.owed - last.plan;
  const ending = flows.filter((f) => f.month > first.month);
  const total = (f: (x: (typeof flows)[number]) => number, xs = ending) => xs.reduce((s, x) => s + f(x), 0);
  const news = ending.flatMap((f) => f.newLoans.map((n) => ({ ...n, month: f.month })));
  const od = last.overdrafts - first.overdrafts;
  const moves = [
    { label: "Overdrafts", amount: od },
    ...news.map((n) => ({ label: `New: ${n.name}`, amount: n.amount })),
    { label: "Principal paid", amount: -total((x) => x.principal) },
    { label: "Paid with loan money", amount: -total((x) => x.transfer) },
  ];
  const other = change - moves.reduce((s, x) => s + x.amount, 0);
  if (Math.abs(other) >= 1) moves.push({ label: "Other changes", amount: other });
  const shown = moves.filter((x) => Math.abs(x.amount) >= 1).sort((a, b) => b.amount - a.amount);
  const by = new Map(months.map((m) => [m.month, m]));

  const card = (label: string, value: string, sub: string, cls = "", f?: string) => (
    <div className={`rounded border border-gray-200 bg-white px-3 py-2 ${cls}`} title={f ? `= ${f}` : undefined}>
      <div className="text-xs text-gray-500">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
      <div className="text-xs text-gray-500">{sub}</div>
    </div>
  );
  const up = (n: number) => (n > 0 ? "text-red-700" : "text-green-700");
  const word = (n: number) => `${n > 0 ? "up" : "down"} ${m0(Math.abs(n))} since ${since}`;
  const box = "rounded border border-gray-200 bg-white p-3";
  const head = "mb-1 text-sm font-semibold text-gray-700";

  return (
    <div className="pb-6">
      <DebtsTabs active="/debts/progress" />
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pb-3 pt-3">
        <div>
          <h1 className="page-title">Progress</h1>
          <MoreText className="page-sub">
            Is the debt going up or down? Overdrafts are the real balance from the Daybook at each month end, not the fixed figure on the Debts list.
          </MoreText>
        </div>
        <PrintButton />
      </div>

      <div className="grid grid-cols-2 gap-2 px-4 lg:grid-cols-4">
        {card("Total debt now", m0(last.owed), word(change), up(change), "Every loan still owed + the overdraft balances in the Daybook")}
        {card(
          "Against the plan",
          behind === null ? "-" : `${m0(Math.abs(behind))} ${behind > 0 ? "behind" : "ahead"}`,
          last.plan === null ? "The plan's money does not cover the interest" : `the plan says ${m0(last.plan)}`,
          behind === null ? "" : up(behind),
          `Payoff plan run from ${since} at ${m0(money)} a month`,
        )}
        {card("Debt less business assets", m0(last.net), word(netChange), up(netChange), "Total debt − cash, stock at cost, customer dues, money lent out and investments + owed to farmers")}
        {card("New borrowing", m0(total((x) => x.newLoanTotal) + Math.max(0, od)), `since ${since}: ${news.length} new loans, overdrafts ${od >= 0 ? "+" : "-"}${m0(Math.abs(od))}`, "", "New loans + rise in the overdrafts")}
      </div>

      <div className="grid gap-3 px-4 pt-3 lg:grid-cols-2">
        <div className={box}>
          <h2 className={head}>Total debt, plan and actual (₹ lakh)</h2>
          <MonthChart
            kind="line"
            label="Total debt at each month end against the payoff plan"
            months={months.map((m) => m.month)}
            series={[
              { label: "Total debt", color: "var(--chart-1)", values: months.map((m) => m.owed) },
              { label: "Debt less business assets", color: "var(--chart-3)", values: months.map((m) => m.net) },
              { label: "Plan", color: "rgb(var(--c-gray-500))", dashed: true, values: months.map((m) => m.plan) },
            ]}
          />
        </div>
        <div className={box}>
          <h2 className={head}>Interest and principal paid each month (₹ lakh)</h2>
          <MonthChart
            kind="columns"
            label="Interest and principal paid each month, loan transfers left out"
            months={flows.map((f) => f.month)}
            series={[
              { label: "Principal", color: "var(--chart-1)", values: flows.map((f) => f.principal) },
              { label: "Interest", color: "var(--chart-2)", values: flows.map((f) => f.interest) },
            ]}
          />
        </div>
        <div className={`${box} lg:col-span-2`}>
          <h2 className={head}>
            What moved the debt since {since} (₹ lakh)
          </h2>
          <MoveBars rows={shown} />
        </div>
      </div>

      <h2 className="mb-2 mt-5 px-4 text-sm font-semibold text-gray-700">Month by month</h2>
      <div className="px-4">
        <DataTable
          countLabel="months"
          maxHeight="none"
          columns={[
            { key: "m", header: "Month" },
            { key: "interest", header: "Interest paid", align: "right", total: "money0" },
            { key: "principal", header: "Principal paid", align: "right", total: "money0" },
            { key: "transfer", header: "Paid with loan money", title: "One loan paid off with another: not counted as principal paid", align: "right", total: "money0" },
            { key: "new", header: "New loans", align: "right", total: "money0" },
            { key: "od", header: "Overdrafts + / -", align: "right", total: "money0" },
            { key: "owed", header: "Total debt", align: "right" },
            { key: "plan", header: "Plan", align: "right" },
            { key: "net", header: "Less assets", title: "Total debt less business assets", align: "right" },
          ]}
          rows={flows.map((f) => {
            const m = by.get(f.month);
            const names = f.newLoans.map((n) => `${n.name} ${m0(n.amount)}`).join(" + ");
            const num = (v: number | null | undefined, x: { f?: string; cls?: string } = {}) => ({ t: v ? m0(v) : "", v: v || null, ...x });
            return {
              key: f.month,
              cells: {
                m: { t: fmtMonth(f.month) + (m && m.asOf === today ? " (so far)" : ""), v: f.month },
                interest: num(f.interest),
                principal: num(f.principal, { cls: "text-green-700" }),
                transfer: num(f.transfer, { cls: "text-gray-500" }),
                new: num(f.newLoanTotal, { cls: "text-red-700", f: names || undefined }),
                od: num(f.overdraftChange, { cls: (f.overdraftChange ?? 0) > 0 ? "text-red-700" : "text-green-700" }),
                owed: num(m?.owed, { cls: "font-medium" }),
                plan: num(m?.plan),
                net: num(m?.net, { f: m ? `Total debt ${m0(m.owed)} − business assets ${m0(m.assets)} = ${m0(m.net)}` : undefined }),
              },
            };
          })}
        />
        <p className="mt-2 text-xs text-gray-500">
          The debt starts at {since}, the opening balances in the books. The plan is today&apos;s Payoff plan money ({m0(money)} a month) run from that
          day, so changing it there changes this line. &quot;Paid with loan money&quot; lines are the ones with From money sent unticked. Interest is
          what has been logged so far.
        </p>
      </div>
    </div>
  );
}
