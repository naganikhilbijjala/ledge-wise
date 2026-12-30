import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { DebtsTabs } from "@/components/debts-tabs";
import { Fold, MoreText } from "@/components/fold";
import { DataTable, type TCol } from "@/components/data-table";
import { PrintButton } from "@/components/filters";
import { loadDebts } from "@/lib/books/debts-load";
import { dueByMonth, dueTotalsByMonth, emisToLog, interestDue, type DueStatus } from "@/lib/books/debts";
import { financialYear, fmtMonth, fyRange, monthRange, todayIST } from "@/lib/books/dates";
import { fmtMoney, fmtPct } from "@/lib/books/format";
import { cn } from "@/lib/utils";
import { EmiList } from "./emi-list";
import { MonthView } from "./month-view";

export const dynamic = "force-dynamic";

const CELL: Record<DueStatus, string> = {
  paid: "bg-green-50 text-green-800",
  part: "bg-amber-100 text-amber-900",
  late: "bg-red-100 text-red-800 font-medium",
  due: "bg-blue-50 text-blue-800 font-medium",
  upcoming: "text-gray-600",
  unlogged: "bg-gray-100 text-gray-500 italic",
};
const WORD: Record<DueStatus, string> = {
  paid: "Paid",
  part: "Part paid",
  late: "Not paid",
  due: "Due this month",
  upcoming: "Coming",
  unlogged: "EMI not in the log",
};

export default async function InterestPage({ searchParams }: { searchParams: Promise<{ fy?: string; view?: string }> }) {
  const sp = await searchParams;
  const { debts, txns } = await loadDebts();
  const today = todayIST();
  const month = today.slice(0, 7);
  const fy = sp.fy && /^\d{4}-\d{2}$/.test(sp.fy) ? sp.fy : financialYear(today);
  const { from, to } = fyRange(fy);
  const months = monthRange(from, to);
  const start = txns.length ? txns.map((t) => t.date).sort()[0].slice(0, 7) : month;
  // months before the money log starts are left blank: nothing in the log can say if they were paid
  const rows = interestDue(debts, txns, { from: months[0] < start ? start : months[0], to: months[months.length - 1], today });
  const yearTable = sp.view === "year";
  // everything not paid since the money log started, whatever year is shown
  const soFar = interestDue(debts, txns, { from: start, to: month, today });
  const owing = soFar
    .flatMap((r) => r.periods.filter((p) => p.status === "late" || p.status === "part" || p.status === "due").map((p) => ({ debt: r.debt, p })))
    .sort((a, b) => a.p.month.localeCompare(b.p.month) || (a.p.day ?? 0) - (b.p.day ?? 0));
  const owingTotal = owing.reduce((s, x) => s + x.p.due - x.p.paid, 0);
  const earlier = owing.filter((x) => x.p.month < month);
  const thisMonth = dueTotalsByMonth(soFar).get(month);
  const emis = emisToLog(debts, txns, { from: start, today });
  const fyNow = financialYear(today);
  const fyStart = Number(financialYear(start + "-01").slice(0, 4));
  const fyOptions: string[] = [];
  for (let y = fyStart; y <= Number(fyNow.slice(0, 4)) + 1; y++) fyOptions.push(`${y}-${String((y + 1) % 100).padStart(2, "0")}`);

  // the month boxes: from the start of the log to the end of next year
  const lastMonth = fyRange(fyOptions[fyOptions.length - 1]).to.slice(0, 7);
  const allMonths = yearTable ? [] : dueByMonth(interestDue(debts, txns, { from: start, to: lastMonth, today }), monthRange(`${start}-01`, `${lastMonth}-01`));
  const href = (f: string, year: boolean) => `/debts/interest?fy=${f}${year ? "&view=year" : ""}`;

  const cols: TCol[] = [
    { key: "name", header: "Lender" },
    { key: "rate", header: "Rate", align: "right" },
    { key: "freq", header: "Paid", title: "How often interest is paid" },
    ...months.map((m) => ({ key: m, header: fmtMonth(m).replace(" 20", " '"), align: "right" as const, total: "money0" as const })),
    { key: "year", header: "Year due", align: "right", total: "money0", className: "font-medium" },
    { key: "paid", header: "Year paid", align: "right", total: "money0" },
    { key: "extra", header: "Paid extra", title: "Interest paid when nothing was due any more. Not counted towards coming months.", align: "right", total: "money0" },
  ];

  return (
    <div className="pb-6">
      <DebtsTabs active="/debts/interest" />
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pb-3 pt-3">
        <div>
          <h1 className="page-title">Interest due</h1>
          <MoreText className="page-sub">
            When each lender&apos;s interest falls due, worked out on what was owed at the time. Interest lines in the money log tick them off (oldest
            first, or the month in &quot;For month&quot;). To pay a month early, fill &quot;For month&quot;.
          </MoreText>
        </div>
        <div className={cn("no-print flex flex-wrap items-center gap-2", !yearTable && "max-md:hidden")}>
          {[false, true].map((y) => (
            <Link key={String(y)} href={href(fy, y)} className={cn("rounded border px-2 py-1 text-sm", y === yearTable ? "border-amber-400 bg-amber-50 font-medium" : "border-gray-200 bg-white")}>
              {y ? "Year table" : "Months"}
            </Link>
          ))}
          <span className="w-2" />
          {fyOptions.map((f) => (
            <Link key={f} href={href(f, yearTable)} className={cn("rounded border px-2 py-1 text-sm", f === fy ? "border-amber-400 bg-amber-50 font-medium" : "border-gray-200 bg-white")}>
              FY {f}
            </Link>
          ))}
          <PrintButton />
        </div>
      </div>
      {!yearTable && (
        <MonthView all={allMonths} now={month} fy={fy}>
          {earlier.length > 0 && (
            <details className="group mt-3 rounded border border-red-200 bg-white">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-1">
                  Unpaid from before {fmtMonth(month)} ({earlier.length})
                  <ChevronDown size={14} className="shrink-0 text-gray-500 transition-transform group-open:rotate-180" />
                </span>
                <b className="tabular-nums text-red-700">{fmtMoney(earlier.reduce((s, x) => s + x.p.due - x.p.paid, 0), { decimals: 0 })}</b>
              </summary>
              <ul>
                {earlier.map(({ debt, p }) => (
                  <li key={debt.id + p.month} className="flex items-baseline justify-between gap-3 border-t border-gray-100 px-3 py-2">
                    <span>
                      <span className="block">{debt.name}</span>
                      <span className="block text-xs text-gray-500">
                        {p.day ? `${p.day} ` : ""}
                        {fmtMonth(p.month)}
                        {p.paid ? `, part paid ${fmtMoney(p.paid, { decimals: 0 })}` : ""}
                      </span>
                    </span>
                    <span className="tabular-nums">{fmtMoney(p.due - p.paid, { decimals: 0 })}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </MonthView>
      )}
      {yearTable && (
        <Fold
          className="px-4"
          label={
            <>
              {fmtMonth(month)} due <b>{fmtMoney(thisMonth?.due ?? 0, { decimals: 0 })}</b> · Still to pay{" "}
              <b className={owingTotal > 0 ? "text-red-700" : "text-green-700"}>{fmtMoney(owingTotal, { decimals: 0 })}</b>
            </>
          }
        >
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <div className="rounded border border-gray-200 bg-white p-3">
            <div className="mb-1 text-sm font-semibold text-gray-700">{fmtMonth(month)}</div>
            <div className="grid grid-cols-3 gap-2 text-sm">
              <div>
                <div className="text-xs text-gray-500">Due</div>
                <div className="font-semibold tabular-nums">{fmtMoney(thisMonth?.due ?? 0, { decimals: 0 })}</div>
              </div>
              <div>
                <div className="text-xs text-gray-500">Paid</div>
                <div className="font-semibold tabular-nums text-green-700">{fmtMoney(thisMonth?.paid ?? 0, { decimals: 0 })}</div>
              </div>
              <div>
                <div className="text-xs text-gray-500">Left</div>
                <div className="font-semibold tabular-nums">{fmtMoney(Math.max(0, (thisMonth?.due ?? 0) - (thisMonth?.paid ?? 0)), { decimals: 0 })}</div>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              {(["paid", "part", "late", "due", "upcoming", "unlogged"] as DueStatus[]).map((s) => (
                <span key={s} className={cn("rounded px-1.5 py-0.5", CELL[s], s === "upcoming" && "bg-gray-50")}>
                  {WORD[s]}
                </span>
              ))}
            </div>
          </div>
          <div className={cn("rounded border bg-white p-3", owing.length ? "border-red-200" : "border-green-200")}>
            <div className="mb-1 flex justify-between text-sm font-semibold text-gray-700">
              <span>Still to pay (up to this month)</span>
              <span className={cn("tabular-nums", owingTotal > 0 && "text-red-700")}>{fmtMoney(owingTotal, { decimals: 0 })}</span>
            </div>
            {owing.length === 0 ? (
              <div className="text-sm text-green-700">All interest due so far is paid.</div>
            ) : (
              <div className="max-h-48 overflow-y-auto text-sm">
                <table className="w-full">
                  <tbody>
                    {owing.map(({ debt, p }) => (
                      <tr key={debt.id + p.month} className="border-t border-gray-100">
                        <td className="py-0.5 pr-2 text-gray-500">
                          {p.day ? `${p.day} ` : ""}
                          {fmtMonth(p.month)}
                        </td>
                        <td className="pr-2">{debt.name}</td>
                        <td className={cn("pr-2 text-xs", p.status === "due" ? "text-blue-700" : "text-red-700")}>{WORD[p.status]}</td>
                        <td className="text-right tabular-nums">{fmtMoney(p.due - p.paid, { decimals: 0 })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
        </Fold>
      )}
      {emis.length > 0 && <EmiList rows={emis} today={today} />}
      {yearTable && (
        <div className="px-4 pt-3">
          <DataTable
            countLabel="loans"
            maxHeight="none"
            columns={cols}
            rows={rows.map((r) => {
              const by = new Map(r.periods.map((p) => [p.month, p]));
              const yearDue = r.periods.reduce((s, p) => s + p.due, 0);
              const yearPaid = r.periods.reduce((s, p) => s + p.paid, 0);
              return {
                key: r.debt.id,
                cells: {
                  name: { t: r.debt.name, cls: r.debt.status === "Cleared" ? "text-gray-400" : undefined },
                  rate: { t: fmtPct(r.debt.rate, 2), v: r.debt.rate },
                  freq: r.debt.frequency,
                  ...Object.fromEntries(
                    months.map((m) => {
                      const p = by.get(m);
                      if (!p) return [m, { t: "" }];
                      const per = { Monthly: 12, Quarterly: 4, "Half yearly": 2, Yearly: 1 }[r.debt.frequency] ?? 12;
                      const how =
                        p.source === "log"
                          ? `Interest paid for ${fmtMonth(m)} in the money log = ${fmtMoney(p.paid, { decimals: 0 })}`
                          : p.source === "books"
                            ? `Interest and charges the bank took from the account in ${fmtMonth(m)}, from the Daybook = ${fmtMoney(p.paid, { decimals: 0 })}`
                            : r.debt.frequency === "EMI"
                          ? `The EMI ${fmtMoney(p.due, { decimals: 0 })}`
                          : p.days
                            ? `Average overdraft used in ${fmtMonth(m)}${m === month ? " (rest of the month at today's balance)" : ""} ${fmtMoney(p.owed, { decimals: 0 })} × ${fmtPct(r.debt.rate, 2)} × ${p.days} days ÷ 365 = ${fmtMoney(p.due, { decimals: 0 })}`
                            : `Still owed at the start of ${fmtMonth(m)} ${fmtMoney(p.owed, { decimals: 0 })} × ${fmtPct(r.debt.rate, 2)} ÷ ${per} (${r.debt.frequency.toLowerCase()}) = ${fmtMoney(p.due - (p.over ?? 0), { decimals: 0 })}${p.over ? `. ${fmtMoney(p.over, { decimals: 0 })} more was paid (an older rate, or older years), so what was really paid is shown` : ""}`;
                      const bankNote = p.source === "estimate" ? " - an estimate: the real figure is not in the money log or the Daybook" : "";
                      return [
                        m,
                        {
                          t: `${p.source === "estimate" && p.due ? "~" : ""}${fmtMoney(p.due, { decimals: 0 })}`,
                          v: p.due,
                          f: `${how}${bankNote}. ${WORD[p.status]}${p.paid && (!p.source || p.source === "estimate") ? `: paid ${fmtMoney(p.paid, { decimals: 0 })}` : ""}`,
                          cls: cn("whitespace-nowrap", CELL[p.status]),
                        },
                      ];
                    }),
                  ),
                  year: { t: fmtMoney(yearDue, { blankZero: true, decimals: 0 }), v: yearDue || null, f: `Total of the dues in FY ${fy} = ${fmtMoney(yearDue, { decimals: 0 })}` },
                  paid: {
                    t: fmtMoney(yearPaid, { blankZero: true, decimals: 0 }),
                    v: yearPaid || null,
                    f: `Interest lines for ${r.debt.name} in the money log, matched to these dues (oldest first)${r.periods.some((p) => p.source === "books") ? ", and interest the bank took in the Daybook" : ""} = ${fmtMoney(yearPaid, { decimals: 0 })}`,
                  },
                  extra: {
                    t: fmtMoney(r.extra, { blankZero: true, decimals: 0 }),
                    v: r.extra || null,
                    cls: "text-gray-500",
                    f: r.extra ? `Interest paid for ${r.debt.name} when nothing was due any more (not counted towards coming months) = ${fmtMoney(r.extra, { decimals: 0 })}` : undefined,
                  },
                },
              };
            })}
          />
          <p className="mt-2 text-xs text-gray-500">
            Hover a month to see what was paid. Due months and days come from the Debts list (Interest paid / Due month / Due day). Bank and EMI
            loans are monthly. Bank interest is what was really paid (money log), or what the bank took from the account (Daybook). A figure
            with ~ is an estimate, because neither has that month yet: months to come use today&apos;s balance, so they look the same until then. Interest paid counts from {fmtMonth(start)}, when the money log starts. EMI months with nothing in the log are
            shown grey and not counted as owing (they are usually auto-debited) - press Paid in the EMI list above to add them.
          </p>
        </div>
      )}
      {!yearTable && (
        <p className="px-4 pt-3 text-xs text-gray-500">
          A figure with ~ is an estimate: the bank decides its own interest. Paid dates come from Money sent &amp; paid, which starts in {fmtMonth(start)}.
        </p>
      )}
    </div>
  );
}
