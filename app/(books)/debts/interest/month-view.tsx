"use client";

import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { financialYear, fmtMonth } from "@/lib/books/dates";
import { fmtMoney } from "@/lib/books/format";
import type { DueLine, DueMonth } from "@/lib/books/debts";
import { cn } from "@/lib/utils";

const rs = (n: number) => fmtMoney(n, { decimals: 0 });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

function note(l: DueLine, month: string): { text: string; cls: string } {
  if (l.status === "paid") return { text: l.paidOn ? `Paid ${short(l.paidOn)}` : "Paid", cls: "text-green-700" };
  if (l.status === "part") return { text: `Paid ${rs(l.paid)}, left ${rs(l.due - l.paid)}`, cls: "text-amber-800" };
  if (l.status === "late") return { text: "Not paid", cls: "text-red-700" };
  if (l.status === "unlogged") return { text: "Not in the log", cls: "text-gray-500" };
  if (l.day) return { text: `Due ${short(`${month}-${String(l.day).padStart(2, "0")}`)}`, cls: "text-gray-500" };
  return l.status === "due" ? { text: "Due this month", cls: "text-blue-700" } : { text: "", cls: "" };
}

function Line({ l, month, inner }: { l: DueLine; month: string; inner?: boolean }) {
  const n = note(l, month);
  return (
    <li className={cn("flex items-baseline justify-between gap-3 border-t border-gray-100 py-2", inner ? "pl-6 pr-3" : "px-3")}>
      <span className="min-w-0">
        <span className="block">{l.name}</span>
        {n.text && <span className={cn("block text-xs", n.cls)}>{n.text}</span>}
      </span>
      <span className={cn("shrink-0 tabular-nums", l.status === "paid" && "text-green-700", l.status === "late" && "text-red-700")}>
        {l.estimate ? "~" : ""}
        {rs(l.due)}
      </span>
    </li>
  );
}

function Group({ label, lines, month, now }: { label: string; lines: DueLine[]; month: string; now: string }) {
  if (!lines.length) return null;
  const paid = lines.filter((l) => l.status === "paid").length;
  return (
    <li className="border-t border-gray-100">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-baseline justify-between gap-3 px-3 py-2 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0">
            <span className="flex items-center gap-1">
              {label} ({lines.length})
              <ChevronDown size={14} className="text-gray-500 transition-transform group-open:rotate-180" />
            </span>
            {month <= now && (
              <span className={cn("block text-xs", paid === lines.length ? "text-green-700" : month < now ? "text-red-700" : "text-gray-500")}>
                {paid === lines.length ? "All paid" : `${paid} of ${lines.length} paid`}
              </span>
            )}
          </span>
          <span className="shrink-0 tabular-nums">
            {lines.some((l) => l.estimate) ? "~" : ""}
            {rs(lines.reduce((s, l) => s + l.due, 0))}
          </span>
        </summary>
        <ul>
          {lines.map((l) => (
            <Line key={l.id} l={l} month={month} inner />
          ))}
        </ul>
      </details>
    </li>
  );
}

function Totals({ m, big }: { m: DueMonth; big?: boolean }) {
  const left = m.due - m.paid;
  return (
    <div className="px-3 py-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-gray-600">Total to pay</span>
        <span className={cn("font-semibold tabular-nums", big ? "text-2xl" : "text-lg")}>{rs(m.due)}</span>
      </div>
      <div className="flex justify-between gap-3 text-sm">
        <span className="text-gray-600">
          Paid <b className="font-medium tabular-nums text-green-700">{rs(m.paid)}</b>
        </span>
        <span className="text-gray-600">
          Left <b className="font-medium tabular-nums text-gray-900">{rs(left)}</b>
        </span>
      </div>
    </div>
  );
}

function Lines({ m, now }: { m: DueMonth; now: string }) {
  return (
    <ul>
      {m.named.map((l) => (
        <Line key={l.id} l={l} month={m.month} />
      ))}
      <Group label="Every month" lines={m.monthly} month={m.month} now={now} />
      <Group label="EMIs" lines={m.emis} month={m.month} now={now} />
    </ul>
  );
}

/** Interest due month by month. Phone: one month at a time, then a list of the year. Computer: a box for each month of the year. */
export function MonthView({ all, now, fy, children }: { all: DueMonth[]; now: string; fy: string; children?: React.ReactNode }) {
  const [picked, setPicked] = useState(now);
  const at = Math.max(0, all.findIndex((m) => m.month === picked));
  const m = all[at];
  if (!m) return null;
  const year = (x: DueMonth) => financialYear(`${x.month}-01`);
  const shownFy = year(m);
  const arrow = "flex h-11 w-11 items-center justify-center rounded text-gray-700 disabled:opacity-30";
  return (
    <div className="px-4">
      <section className="md:hidden print:hidden" aria-label="One month">
        <div className="rounded border border-gray-200 bg-white">
          <div className="flex items-center justify-between border-b border-gray-200">
            <button type="button" className={arrow} aria-label="Month before" disabled={at === 0} onClick={() => setPicked(all[at - 1].month)}>
              <ChevronLeft size={22} />
            </button>
            <h2 className="text-lg font-semibold" aria-live="polite">
              {fmtMonth(m.month)}
              {m.month === now && <span className="block text-center text-xs font-normal text-gray-500">this month</span>}
            </h2>
            <button type="button" className={arrow} aria-label="Next month" disabled={at === all.length - 1} onClick={() => setPicked(all[at + 1].month)}>
              <ChevronRight size={22} />
            </button>
          </div>
          <Totals m={m} big />
          <Lines key={m.month} m={m} now={now} />
        </div>
      </section>

      <section className="hidden items-start gap-3 md:grid md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 print:grid print:grid-cols-3" aria-label="All months">
        {all
          .filter((x) => year(x) === fy)
          .map((x) => (
            <div key={x.month} className={cn("break-inside-avoid rounded border bg-white", x.month === now ? "border-amber-400" : "border-gray-200")}>
              <h2 className={cn("border-b border-gray-200 px-3 py-1.5 font-semibold", x.month === now ? "bg-amber-50" : "bg-gray-50")}>
                {fmtMonth(x.month)}
                {x.month === now && <span className="ml-2 text-xs font-normal text-gray-500">this month</span>}
              </h2>
              <Totals m={x} />
              <Lines m={x} now={now} />
            </div>
          ))}
      </section>

      {children}

      <section className="mt-3 rounded border border-gray-200 bg-white md:hidden print:hidden" aria-label="The year">
        <h2 className="px-3 py-2 text-sm font-semibold text-gray-700">All months, FY {shownFy}</h2>
        <ul>
          {all
            .filter((x) => year(x) === shownFy)
            .map((x) => {
              const left = x.due - x.paid;
              return (
                <li key={x.month} className="border-t border-gray-100">
                  <button
                    type="button"
                    aria-current={x.month === m.month ? "true" : undefined}
                    className={cn("flex min-h-11 w-full items-center justify-between gap-3 px-3 py-1.5 text-left", x.month === m.month && "bg-amber-50 font-medium")}
                    onClick={() => {
                      setPicked(x.month);
                      document.querySelector("main")?.scrollTo({ top: 0 });
                      window.scrollTo({ top: 0 });
                    }}
                  >
                    <span>
                      {fmtMonth(x.month)}
                      {x.month <= now && (
                        <span className={cn("block text-xs font-normal", left < 1 ? "text-green-700" : x.month < now ? "text-red-700" : "text-gray-500")}>
                          {left < 1 ? "All paid" : `Left ${rs(left)}`}
                        </span>
                      )}
                    </span>
                    <span className="tabular-nums">{rs(x.due)}</span>
                  </button>
                </li>
              );
            })}
        </ul>
      </section>
    </div>
  );
}
