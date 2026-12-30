// Family debt tracking - replaces the separate "Debts" workbook.
// Pure functions only (no database), so they are unit tested like engine.ts.
//
//   Debts list        every loan: amount taken, paid back, still owed, interest per year
//   Money log         money sent to Nana (Sent) and what was paid out of it
//                     (Interest / Principal / Other); "in hand" = sent - paid
//   Interest due      when each lender's interest falls due, and whether it was paid
//   Payoff plan       how long the debts take to clear if the surplus goes to the
//                     costliest loan first (avalanche)

import { addDays } from "./dates";
import type { OverdraftUse } from "./engine";

export const DEBT_KINDS = ["Private loan", "Overdraft", "EMI loan", "Bank loan", "Lent out"] as const;
export const FREQUENCIES = ["Monthly", "Quarterly", "Half yearly", "Yearly", "EMI", "None"] as const;
export const TXN_TYPES = ["Sent", "Interest", "Principal", "Other"] as const;
export const PEOPLE = ["Sunny", "Venny", "Amma", "Nana"] as const;
export const SETTING_PAYOFF = "debts.payoff";

export type DebtKind = (typeof DEBT_KINDS)[number];
export type Frequency = (typeof FREQUENCIES)[number];
export type TxnType = (typeof TXN_TYPES)[number];

export interface DebtRec {
  id: string;
  name: string;
  kind: string;
  amount: number;
  paidBefore: number;
  rate: number;
  frequency: string;
  dueMonth: number | null;
  dueDay: number | null;
  emi: number | null;
  limit: number | null;
  takenOn: string | null;
  /** All interest up to this day is settled (the rate or due month changed): the next falls due one period after it. */
  settledTo?: string | null;
  status: string;
  clearedOn: string | null;
  accountId: string | null;
  /** Lent out only: the loan this money pays back when it returns. */
  coversId: string | null;
  notes: string | null;
  sortOrder: number;
  /** Overdraft linked to a bank account: the amount is its Daybook balance, not a typed figure. */
  fromBooks?: boolean;
  /** Such an overdraft: how much of it was used each month, for the interest. */
  use?: OverdraftUse | null;
}

export interface DebtTxnRec {
  id: string;
  date: string;
  type: string;
  person: string | null;
  amount: number;
  debtId: string | null;
  forMonth: string | null;
  fromFund: boolean;
  note: string | null;
  /** For a stable order of entries on the same day. */
  seq?: number;
  /** The day it was first saved (left out = not saved yet). */
  entered?: string;
}

const r0 = (n: number) => Math.round(n);
const mk = (iso: string) => iso.slice(0, 7);
function addMonths(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}
function monthsBetween(a: string, b: string): number {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
}

export const isOwed = (d: Pick<DebtRec, "kind">) => d.kind !== "Lent out";
/** Interest is whatever the bank debits each month (the due here is only an estimate). */
const BANK_KINDS = ["Overdraft", "Bank loan"];

/**
 * An overdraft goes up and down every day, so one linked to its bank account always owes what the Daybook says
 * (same figure as the Balances page). `balance` is signed: minus = drawn.
 */
export function overdraftsFromBooks(debts: DebtRec[], txns: DebtTxnRec[], balance: (accountId: string) => number | undefined, use?: (accountId: string) => OverdraftUse | null): DebtRec[] {
  const principal = principalBy(txns);
  return debts.map((d) => {
    const bal = d.kind === "Overdraft" && d.status !== "Cleared" && d.accountId ? balance(d.accountId) : undefined;
    if (bal === undefined) return d;
    return { ...d, amount: Math.max(0, -bal) + d.paidBefore + (principal.get(d.id) ?? 0), fromBooks: true, use: use?.(d.accountId!) };
  });
}

/** How many times a year interest is paid. */
export function periodsPerYear(freq: string): number {
  switch (freq) {
    case "Monthly":
    case "EMI":
      return 12;
    case "Quarterly":
      return 4;
    case "Half yearly":
      return 2;
    case "Yearly":
      return 1;
    default:
      return 0;
  }
}

// ---------------------------------------------------------------- DEBTS LIST

export interface DebtRow {
  debt: DebtRec;
  principalLogged: number;
  interestPaid: number;
  paidBack: number;
  remaining: number;
  yearlyInterest: number;
  /** What it costs every month: the EMI, or the interest spread over 12 months. */
  monthlyCost: number;
  lastPayment: string | null;
}

export function principalBy(txns: DebtTxnRec[], beforeISO?: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of txns) {
    if (t.type !== "Principal" || !t.debtId) continue;
    if (beforeISO && t.date >= beforeISO) continue;
    m.set(t.debtId, (m.get(t.debtId) ?? 0) + t.amount);
  }
  return m;
}

export function computeDebts(debts: DebtRec[], txns: DebtTxnRec[]): DebtRow[] {
  const principal = principalBy(txns);
  const interest = new Map<string, number>();
  const last = new Map<string, string>();
  for (const t of txns) {
    if (!t.debtId) continue;
    if (t.type === "Interest") interest.set(t.debtId, (interest.get(t.debtId) ?? 0) + t.amount);
    if ((t.type === "Interest" || t.type === "Principal") && (last.get(t.debtId) ?? "") < t.date) last.set(t.debtId, t.date);
  }
  return [...debts]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((d) => {
      const principalLogged = principal.get(d.id) ?? 0;
      const paidBack = d.paidBefore + principalLogged;
      const remaining = d.amount - paidBack;
      const owed = d.status === "Cleared" ? 0 : Math.max(0, remaining);
      const yearlyInterest = owed * d.rate;
      const monthlyCost = d.status === "Cleared" ? 0 : d.frequency === "EMI" && d.emi ? d.emi : yearlyInterest / 12;
      return {
        debt: d,
        principalLogged,
        interestPaid: interest.get(d.id) ?? 0,
        paidBack,
        remaining,
        yearlyInterest,
        monthlyCost,
        lastPayment: last.get(d.id) ?? null,
      };
    });
}

export interface DebtTotals {
  owed: number;
  yearlyInterest: number;
  monthlyCost: number;
  byKind: { kind: string; count: number; owed: number; yearlyInterest: number; monthlyCost: number; avgRate: number | null }[];
  lentOut: number;
}

export function debtTotals(rows: DebtRow[]): DebtTotals {
  const active = rows.filter((r) => r.debt.status !== "Cleared");
  const kinds = new Map<string, DebtTotals["byKind"][number]>();
  let owed = 0;
  let yearly = 0;
  let monthly = 0;
  let lent = 0;
  for (const r of active) {
    const rem = Math.max(0, r.remaining);
    if (!isOwed(r.debt)) {
      lent += rem;
      continue;
    }
    owed += rem;
    yearly += r.yearlyInterest;
    monthly += r.monthlyCost;
    const k = kinds.get(r.debt.kind) ?? { kind: r.debt.kind, count: 0, owed: 0, yearlyInterest: 0, monthlyCost: 0, avgRate: null };
    k.count++;
    k.owed += rem;
    k.yearlyInterest += r.yearlyInterest;
    k.monthlyCost += r.monthlyCost;
    kinds.set(r.debt.kind, k);
  }
  const byKind = DEBT_KINDS.map((k) => kinds.get(k))
    .filter((k): k is NonNullable<typeof k> => !!k)
    .map((k) => ({ ...k, avgRate: k.owed ? k.yearlyInterest / k.owed : null }));
  return { owed, yearlyInterest: yearly, monthlyCost: monthly, byKind, lentOut: lent };
}

/** Books account id -> still owed on the debts linked to it (cleared debts count 0). */
export function owedByAccount(rows: DebtRow[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    if (!r.debt.accountId || !isOwed(r.debt)) continue;
    const owed = r.debt.status === "Cleared" ? 0 : Math.max(0, r.remaining);
    m.set(r.debt.accountId, (m.get(r.debt.accountId) ?? 0) + owed);
  }
  return m;
}

// ---------------------------------------------------------------- MONEY LOG

export interface FundRow {
  txn: DebtTxnRec;
  /** + money in, - money out (0 when paid with other money). */
  signed: number;
  balance: number;
}

/** Sort the log by date (same day: the order it was typed), with the money in hand after each line. */
export function fundLedger(txns: DebtTxnRec[]): FundRow[] {
  const sorted = [...txns].sort((a, b) => a.date.localeCompare(b.date) || (a.seq ?? 0) - (b.seq ?? 0));
  let bal = 0;
  return sorted.map((t) => {
    const signed = !t.fromFund ? 0 : t.type === "Sent" ? t.amount : -t.amount;
    bal += signed;
    return { txn: t, signed, balance: bal };
  });
}

export interface FundMonth {
  month: string;
  sentBy: Record<string, number>;
  sent: number;
  interest: number;
  principal: number;
  other: number;
  /** Paid with other money (loan money etc.) - not from the money sent. */
  outside: number;
  closing: number;
  interestDue: number;
}

export function fundByMonth(txns: DebtTxnRec[], dueByMonth: Map<string, number> = new Map()): { months: FundMonth[]; people: string[] } {
  const ledger = fundLedger(txns);
  const people = new Set<string>();
  const map = new Map<string, FundMonth>();
  for (const { txn: t, balance } of ledger) {
    const m = mk(t.date);
    const row =
      map.get(m) ??
      ({ month: m, sentBy: {}, sent: 0, interest: 0, principal: 0, other: 0, outside: 0, closing: 0, interestDue: dueByMonth.get(m) ?? 0 } as FundMonth);
    if (t.type === "Sent") {
      const who = t.person?.trim() || "Not named";
      people.add(who);
      row.sentBy[who] = (row.sentBy[who] ?? 0) + t.amount;
      row.sent += t.amount;
    } else if (!t.fromFund) row.outside += t.amount;
    else if (t.type === "Interest") row.interest += t.amount;
    else if (t.type === "Principal") row.principal += t.amount;
    else row.other += t.amount;
    row.closing = balance;
    map.set(m, row);
  }
  const order = [...PEOPLE.filter((p) => people.has(p)), ...[...people].filter((p) => !(PEOPLE as readonly string[]).includes(p)).sort()];
  return { months: [...map.values()].sort((a, b) => a.month.localeCompare(b.month)), people: order };
}

// ---------------------------------------------------------------- INTEREST DUE

/** unlogged: an EMI month with no payment in the log (EMIs are often auto-debited, so not counted as owing). */
export type DueStatus = "paid" | "part" | "late" | "due" | "upcoming" | "unlogged";

export interface DuePeriod {
  month: string;
  /** Day of the month it falls due (null = any time that month). */
  day: number | null;
  due: number;
  paid: number;
  status: DueStatus;
  /** What was still owed at the start of the month (the due is worked out on this), or the average drawn if `days` is set. */
  owed: number;
  /** Overdraft worked out day by day: the days in the month. */
  days?: number;
  /** Bank interest: where the real figure came from (money log or Daybook), or that it is only an estimate. */
  source?: "log" | "books" | "estimate";
  /** Paid above the figure worked out at today's rate; already in both `due` and `paid`. */
  over?: number;
  /** Date of the last money log line that paid some of it. */
  paidOn?: string;
}

export interface DebtDue {
  debt: DebtRec;
  periods: DuePeriod[];
  /** Interest paid when nothing was due any more. */
  extra: number;
}

/** The months a debt's interest falls due between `from` and `to` (YYYY-MM, inclusive). */
export function dueMonthsOf(d: DebtRec, from: string, to: string): string[] {
  const p = periodsPerYear(d.frequency);
  if (!p || !isOwed(d)) return [];
  const step = 12 / p;
  let start = from;
  if (d.takenOn) {
    const first = addMonths(mk(d.takenOn), step);
    if (first > start) start = first;
  }
  if (d.settledTo) {
    const first = addMonths(mk(addDays(d.settledTo, 1)), step);
    if (first > start) start = first;
  }
  let end = to;
  if (d.status === "Cleared") {
    if (!d.clearedOn) return [];
    if (mk(d.clearedOn) < end) end = mk(d.clearedOn);
  }
  const out: string[] = [];
  for (let m = start; m <= end; m = addMonths(m, 1)) {
    if (step === 1) out.push(m);
    else {
      const month = Number(m.slice(5, 7));
      const anchor = d.dueMonth ?? (d.takenOn ? Number(d.takenOn.slice(5, 7)) : 4);
      if ((((month - anchor) % step) + step) % step === 0) out.push(m);
    }
  }
  return out;
}

/**
 * Interest due per debt per month, and how much of it is paid.
 * The amount due is worked out on what was still owed at the start of that month - or, for an overdraft that
 * follows the Daybook, on the average drawn over the days of the month (months to come: today's balance).
 * Bank interest is only estimated until the real figure is known: what was paid in the money log, else what the
 * bank took from the overdraft in the Daybook, then replaces the estimate.
 * Interest payments are matched to dues like the Receivables page matches bills: a payment
 * with "For month" set goes to that month; the rest clear the oldest unpaid month first, but never a month after
 * the payment. A payment bigger than what was due by then (an older rate, or older years) shows in full in the month
 * it paid (`over`); one that found nothing due at all is `extra`.
 * Before the first due after `settledTo` the terms were different, so each month just shows the interest paid in it.
 * A Cleared loan was settled for what was paid, so nothing on it is left unpaid.
 */
export function interestDue(debts: DebtRec[], txns: DebtTxnRec[], opts: { from: string; to: string; today: string }): DebtDue[] {
  const horizon = addMonths(mk(opts.today), 36) > opts.to ? addMonths(mk(opts.today), 36) : opts.to;
  const byDebt = new Map<string, DebtTxnRec[]>();
  for (const t of txns) if (t.debtId) byDebt.set(t.debtId, [...(byDebt.get(t.debtId) ?? []), t]);
  const todayM = mk(opts.today);
  const todayD = Number(opts.today.slice(8, 10));
  // payments are matched from the start of the log, whatever range is shown
  const logStart = txns.reduce((m, t) => (mk(t.date) < m ? mk(t.date) : m), opts.from);
  const out: DebtDue[] = [];
  for (const d of [...debts].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))) {
    const months = dueMonthsOf(d, logStart, horizon);
    if (!months.length && !(d.settledTo && isOwed(d))) continue;
    const own = (byDebt.get(d.id) ?? []).sort((a, b) => a.date.localeCompare(b.date));
    const p = periodsPerYear(d.frequency);
    const periods: DuePeriod[] = months.map((m) => {
      const before = own.filter((t) => t.type === "Principal" && t.date < `${m}-01`).reduce((s, t) => s + t.amount, 0);
      if (d.use && p === 12 && m <= todayM) {
        const drawn = m < d.use.first ? d.use.opening : d.use.average[m] ?? 0;
        const days = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
        return { month: m, day: d.dueDay, due: r0((drawn * d.rate * days) / 365), paid: 0, status: "upcoming", owed: r0(drawn), days };
      }
      const owed = Math.max(0, d.amount - d.paidBefore - before);
      const due = d.frequency === "EMI" ? d.emi ?? 0 : r0((owed * d.rate) / p);
      return { month: m, day: d.dueDay, due, paid: 0, status: "upcoming", owed };
    });
    if (d.settledTo) {
      const firstDue = months[0] ?? "9999-12";
      const old = own.filter((t) => t.type === "Interest" && !t.forMonth && mk(t.date) < firstDue);
      const owedAt = (m: string) => Math.max(0, d.amount - d.paidBefore - own.filter((t) => t.type === "Principal" && t.date < `${m}-01`).reduce((s, t) => s + t.amount, 0));
      periods.unshift(
        ...[...new Set(old.map((t) => mk(t.date)))].map((month): DuePeriod => {
          const paid = old.filter((t) => mk(t.date) === month);
          return { month, day: null, due: paid.reduce((s, t) => s + t.amount, 0), paid: 0, status: "paid", owed: owedAt(month), source: "log" };
        }),
      );
    }
    const at = new Map(periods.map((x, i) => [x.month, i]));
    let extra = 0;
    // `on`: the month the payment has already paid some of
    const loose: { amount: number; date: string; on?: number }[] = [];
    // banks charge their own figure each month: a payment in (or for) the month pays that month
    const bank = BANK_KINDS.includes(d.kind);
    // an EMI pays its own month and no other: a bigger EMI in the past does not pay the coming ones
    const emi = d.frequency === "EMI";
    for (const t of own) {
      if (t.type !== "Interest") continue;
      if (bank || emi) {
        const i = at.get(t.forMonth ?? mk(t.date));
        if (i === undefined) extra += t.amount;
        else {
          periods[i].paid += t.amount;
          periods[i].paidOn = t.date;
        }
        continue;
      }
      const i = t.forMonth ? at.get(t.forMonth) : undefined;
      if (i === undefined) {
        loose.push({ amount: t.amount, date: t.date });
        continue;
      }
      const room = Math.max(0, periods[i].due - periods[i].paid);
      periods[i].paid += Math.min(room, t.amount);
      if (room > 0) periods[i].paidOn = t.date;
      if (t.amount > room) loose.push({ amount: t.amount - room, date: t.date, on: room > 0 ? i : undefined });
    }
    let cur = 0;
    for (const { amount, date, on } of loose) {
      let amt = amount;
      let last = on;
      while (amt > 0.5 && cur < periods.length && periods[cur].month <= mk(date)) {
        const room = periods[cur].due - periods[cur].paid;
        if (room <= 0.5) {
          cur++;
          continue;
        }
        const take = Math.min(room, amt);
        periods[cur].paid += take;
        periods[cur].paidOn = date;
        last = cur;
        amt -= take;
      }
      if (amt > 0.5) {
        if (last === undefined) extra += amt;
        else periods[last].over = (periods[last].over ?? 0) + amt;
      }
    }
    for (const x of periods) {
      if (x.over) {
        x.over = r0(x.over);
        x.due += x.over;
        x.paid += x.over;
      }
      x.paid = r0(x.paid);
      if (d.status === "Cleared" && x.paid < x.due) x.due = x.paid;
      // the EMI can change over the years, so a month with its EMI in the log is paid, at what was really paid
      if (emi && x.paid > 0) x.due = x.paid = Math.max(x.due, x.paid);
      if (bank && !emi) {
        const taken = r0(d.use?.charged[x.month] ?? 0);
        if (x.paid > 0) x.source = "log";
        // much less than the interest can be is only a fee (SMS, cheque book), not the month's interest
        else if (taken > 0 && taken >= x.due / 2) {
          x.source = "books";
          x.paid = taken;
        } else x.source = "estimate";
        if (x.source !== "estimate") x.due = x.paid;
      }
      x.status =
        x.due > 0 && (x.paid >= x.due - 1 || (bank && x.paid > 0))
          ? "paid"
          : x.month < todayM || (x.month === todayM && x.day !== null && todayD > x.day)
            ? x.paid > 0
              ? "part"
              : "late"
            : x.paid > 0
              ? "part"
              : x.month === todayM
                ? "due"
                : "upcoming";
      if (x.due === 0) x.status = "paid";
      if (d.frequency === "EMI" && x.paid === 0 && x.status === "late") x.status = "unlogged";
    }
    out.push({ debt: d, periods: periods.filter((x) => x.month >= opts.from && x.month <= opts.to), extra: r0(extra) });
  }
  return out;
}

export interface EmiToLog {
  debtId: string;
  name: string;
  month: string;
  amount: number;
  date: string;
  person: string;
}

/** EMI months up to today with nothing in the money log, newest first: the "Paid" buttons on the Interest due page. */
export function emisToLog(debts: DebtRec[], txns: DebtTxnRec[], opts: { from: string; today: string }): EmiToLog[] {
  const month = mk(opts.today);
  return interestDue(
    debts.filter((d) => d.frequency === "EMI" && d.status !== "Cleared" && (d.emi ?? 0) > 0),
    txns,
    { from: opts.from, to: month, today: opts.today },
  )
    .flatMap(({ debt: d, periods }) => {
      const last = txns.filter((t) => t.debtId === d.id && t.type === "Interest").at(-1);
      const person = last?.person ?? PEOPLE.find((p) => d.name.toLowerCase().includes(p.toLowerCase())) ?? "";
      const day = d.dueDay ?? (last ? Number(last.date.slice(8, 10)) : null);
      return periods
        .filter((p) => p.paid === 0 && p.owed > 0.5)
        .map((p) => {
          const lastDay = new Date(Date.UTC(Number(p.month.slice(0, 4)), Number(p.month.slice(5, 7)), 0)).getUTCDate();
          const date = day ? `${p.month}-${String(Math.min(day, lastDay)).padStart(2, "0")}` : p.month === month ? opts.today : `${p.month}-01`;
          return { debtId: d.id, name: d.name, month: p.month, amount: d.emi ?? 0, date: date > opts.today ? opts.today : date, person };
        });
    })
    .sort((a, b) => b.month.localeCompare(a.month) || a.name.localeCompare(b.name));
}

/**
 * What one EMI is made of: a month's interest on what is owed, the rest is principal.
 * For a month already over it is all logged as interest, because the balance typed on the Debts list
 * may already have it taken off.
 */
export function splitEmi(amount: number, owed: number, rate: number, isPast: boolean): { interest: number; principal: number } {
  if (isPast) return { interest: amount, principal: 0 };
  const interest = Math.min(amount, Math.max(1, r0((owed * rate) / 12)));
  const principal = Math.min(Math.max(0, amount - interest), Math.max(0, owed));
  return { interest: amount - principal, principal };
}

export interface DueLine {
  id: string;
  name: string;
  day: number | null;
  due: number;
  paid: number;
  status: DueStatus;
  estimate: boolean;
  paidOn: string | null;
}

export interface DueMonth {
  month: string;
  due: number;
  paid: number;
  /** Interest that falls due only in some months, by day. */
  named: DueLine[];
  /** Interest paid every month. */
  monthly: DueLine[];
  emis: DueLine[];
}

/** The same dues month by month, for the month boxes on the Interest due page. Nothing due = no line. */
export function dueByMonth(rows: DebtDue[], months: string[]): DueMonth[] {
  const out = new Map<string, DueMonth>(months.map((month) => [month, { month, due: 0, paid: 0, named: [], monthly: [], emis: [] }]));
  for (const { debt: d, periods } of rows)
    for (const p of periods) {
      const m = out.get(p.month);
      if (!m || (p.due === 0 && p.paid === 0)) continue;
      m.due += p.due;
      m.paid += p.paid;
      const list = d.frequency === "EMI" ? m.emis : d.frequency === "Monthly" ? m.monthly : m.named;
      list.push({ id: d.id, name: d.name, day: p.day, due: p.due, paid: p.paid, status: p.status, estimate: p.source === "estimate", paidOn: p.paidOn ?? null });
    }
  for (const m of out.values()) m.named.sort((a, b) => (a.day ?? 32) - (b.day ?? 32));
  return [...out.values()];
}

export function dueTotalsByMonth(rows: DebtDue[]): Map<string, { due: number; paid: number; late: number }> {
  const m = new Map<string, { due: number; paid: number; late: number }>();
  for (const r of rows)
    for (const p of r.periods) {
      const t = m.get(p.month) ?? { due: 0, paid: 0, late: 0 };
      t.due += p.due;
      t.paid += p.paid;
      if (p.status === "late" || p.status === "part") t.late += Math.max(0, p.due - p.paid);
      m.set(p.month, t);
    }
  return m;
}

// ---------------------------------------------------------------- PAYOFF PLAN

export interface PayoffSettings {
  incomes: { label: string; monthly: number }[];
  /** Other monthly amounts to compare ("what if we could put in 10 lakh a month"). */
  scenarios: number[];
  includeOverdrafts: boolean;
}

export const DEFAULT_PAYOFF: PayoffSettings = {
  incomes: [
    { label: "Sunny (USA) - after tax and expenses", monthly: 396034 },
    { label: "Venny (India) - after tax and expenses", monthly: 305017 },
    { label: "House expenses (Nana)", monthly: -40000 },
  ],
  scenarios: [850000, 1050000, 1300000],
  includeOverdrafts: true,
};

export function readPayoffSettings(raw: string | null | undefined): PayoffSettings {
  if (!raw) return DEFAULT_PAYOFF;
  try {
    const v = JSON.parse(raw) as Partial<PayoffSettings>;
    return {
      incomes: Array.isArray(v.incomes)
        ? v.incomes.filter((i) => i && typeof i.label === "string" && Number.isFinite(i.monthly)).map((i) => ({ label: i.label, monthly: i.monthly }))
        : DEFAULT_PAYOFF.incomes,
      scenarios: Array.isArray(v.scenarios) ? v.scenarios.filter((n) => Number.isFinite(n) && n > 0) : DEFAULT_PAYOFF.scenarios,
      includeOverdrafts: v.includeOverdrafts !== false,
    };
  } catch {
    return DEFAULT_PAYOFF;
  }
}

export interface PayoffDebt {
  id: string;
  name: string;
  kind: string;
  balance: number;
  rate: number;
  emi: number | null;
}

export interface CoveredLoan {
  /** Who the money was lent to (the Lent out row). */
  lent: string;
  loan: string;
  amount: number;
}

/**
 * The loans the payoff plan has to clear. Money lent out that "covers" a loan is taken off it:
 * the borrower's interest and repayment go to that loan. Money lent out with no loan named is ignored.
 */
export function payoffInput(rows: DebtRow[], includeOverdrafts: boolean): { debts: PayoffDebt[]; covered: CoveredLoan[] } {
  const live = rows.filter((r) => r.debt.status !== "Cleared" && r.remaining > 0.5);
  const debts: PayoffDebt[] = live
    .filter((r) => isOwed(r.debt) && (includeOverdrafts || r.debt.kind !== "Overdraft"))
    .map((r) => ({
      id: r.debt.id,
      name: r.debt.name,
      kind: r.debt.kind,
      balance: r.remaining,
      rate: r.debt.rate,
      emi: r.debt.frequency === "EMI" ? r.debt.emi : null,
    }));
  const covered: CoveredLoan[] = [];
  for (const r of live) {
    if (isOwed(r.debt) || !r.debt.coversId) continue;
    const loan = debts.find((d) => d.id === r.debt.coversId);
    const amount = loan ? Math.min(loan.balance, r.remaining) : 0;
    if (!loan || amount <= 0.5) continue;
    loan.balance -= amount;
    covered.push({ lent: r.debt.name, loan: loan.name, amount });
  }
  return { debts: debts.filter((d) => d.balance > 0.5), covered };
}

export interface PayoffResult {
  available: number;
  /** Interest + EMIs in the first month: what must be paid just to stand still. */
  minimum: number;
  surplus: number;
  /** null = never clears (not enough money, or more than 40 years). */
  months: number | null;
  totalInterest: number;
  cleared: { id: string; name: string; month: number | null }[];
  years: { year: number; owedEnd: number; interest: number; principal: number }[];
  /** Owed at the end of each month (0 = at the start). */
  owed: number[];
}

/** Costliest first; same rate: the smaller balance first (it frees its interest sooner). */
export function avalancheOrder<T extends { rate: number; balance: number; name: string }>(debts: T[]): T[] {
  return [...debts].sort((a, b) => b.rate - a.rate || a.balance - b.balance || a.name.localeCompare(b.name));
}

/**
 * Month by month: interest is added, EMIs and interest are paid, and whatever is left of the
 * monthly money goes to the costliest loan's principal. When a loan clears, its interest is
 * freed for the next one.
 */
export function simulatePayoff(input: PayoffDebt[], available: number, maxMonths = 480): PayoffResult {
  const debts = avalancheOrder(input.filter((d) => d.balance > 0.5)).map((d) => ({ ...d, bal: d.balance, clear: null as number | null }));
  const firstMin = debts.reduce((s, d) => s + (d.emi ? Math.min(d.emi, d.bal * (1 + d.rate / 12)) : (d.bal * d.rate) / 12), 0);
  const result: PayoffResult = {
    available,
    minimum: firstMin,
    surplus: available - firstMin,
    months: null,
    totalInterest: 0,
    cleared: [],
    years: [],
    owed: [debts.reduce((s, d) => s + d.bal, 0)],
  };
  if (!debts.length) {
    result.months = 0;
    return result;
  }
  let yearInterest = 0;
  let yearPrincipal = 0;
  let month = 0;
  let stuck = false;
  while (month < maxMonths && debts.some((d) => d.bal > 0.5)) {
    month++;
    let money = available;
    // interest + minimum payments
    for (const d of debts) {
      if (d.bal <= 0.5) continue;
      const interest = (d.bal * d.rate) / 12;
      const minPay = d.emi ? Math.min(d.emi, d.bal + interest) : interest;
      d.bal += interest - minPay;
      money -= minPay;
      yearInterest += interest;
      yearPrincipal += minPay - interest;
      result.totalInterest += interest;
    }
    if (money < 0) {
      stuck = true;
      break;
    }
    // the rest to the costliest loan
    for (const d of debts) {
      if (money <= 0) break;
      if (d.bal <= 0.5) continue;
      const pay = Math.min(money, d.bal);
      d.bal -= pay;
      money -= pay;
      yearPrincipal += pay;
    }
    for (const d of debts) if (d.bal <= 0.5 && d.clear === null) d.clear = month;
    result.owed.push(debts.reduce((s, d) => s + Math.max(0, d.bal), 0));
    if (month % 12 === 0 || debts.every((d) => d.bal <= 0.5)) {
      result.years.push({
        year: Math.ceil(month / 12),
        owedEnd: debts.reduce((s, d) => s + Math.max(0, d.bal), 0),
        interest: yearInterest,
        principal: yearPrincipal,
      });
      yearInterest = 0;
      yearPrincipal = 0;
    }
  }
  result.months = !stuck && debts.every((d) => d.bal <= 0.5) ? month : null;
  result.cleared = debts.map((d) => ({ id: d.id, name: d.name, month: d.clear }));
  return result;
}

/** "Mar 2029" for a month counted from now (1 = next month). */
export function monthAfter(todayISO: string, n: number): string {
  return addMonths(mk(todayISO), n);
}

export function fmtDuration(months: number | null): string {
  if (months === null) return "Never at this amount";
  if (months === 0) return "Nothing owed";
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y ? `${y} yr` : "", m ? `${m} mo` : ""].filter(Boolean).join(" ");
}

export { monthsBetween };
