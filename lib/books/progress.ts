// Progress page: is the family debt going up or down, month by month. Pure functions only.
//
// The Debts list keeps one fixed figure for an overdraft, so its rise and fall never shows there.
// Here an overdraft is its balance in the Daybook at each month end; every other loan is the amount
// taken less the principal paid by then.

import { computeBalances, computeStock, indexBooks, type BookIndex } from "./engine";
import { isOwed, simulatePayoff, type DebtRec, type DebtTxnRec, type PayoffDebt } from "./debts";
import { monthEnd, monthRange } from "./dates";

export interface ProgressMonth {
  month: string;
  /** The day the figures are for: the month end, or today. */
  asOf: string;
  owed: number;
  plan: number | null;
  overdrafts: number;
  /** Cash, stock at cost, customer dues, money lent out, investments, less what farmers are owed. */
  assets: number;
  /** owed - assets */
  net: number;
}

export interface ProgressFlow {
  month: string;
  interest: number;
  /** Principal paid with the money sent. */
  principal: number;
  /** Principal paid with loan money: one lender swapped for another, the debt does not go down. */
  transfer: number;
  newLoans: { name: string; amount: number }[];
  newLoanTotal: number;
  /** Overdraft drawn (+) or paid back (-) in the month; null before the books start. */
  overdraftChange: number | null;
}

export interface Progress {
  months: ProgressMonth[];
  flows: ProgressFlow[];
}

const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
const before = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

export function computeProgress(ix: BookIndex, debts: DebtRec[], txns: DebtTxnRec[], monthlyMoney: number, today: string): Progress {
  const now = today.slice(0, 7);
  const loans = debts.filter(isOwed);
  const ods = loans.filter((d) => d.kind === "Overdraft" && d.accountId && ix.account.has(d.accountId));
  const odIds = new Set(ods.map((d) => d.accountId));
  const loanAccounts = new Set(loans.map((d) => d.accountId).filter(Boolean));
  const firstLog = txns.reduce((m, t) => (t.date.slice(0, 7) < m ? t.date.slice(0, 7) : m), now);
  // the overdrafts are known from the month before their first Daybook line (their opening balance)
  const firstEntry = ix.entries.find((e) => (odIds.size ? odIds.has(e.fromId) || odIds.has(e.toId) : true) && e.date <= today);
  const start = firstEntry ? before(firstEntry.date.slice(0, 7)) : now;

  const paidBy = (d: DebtRec, day: string) =>
    d.paidBefore + sum(txns.filter((t) => t.type === "Principal" && t.debtId === d.id && t.date <= day), (t) => t.amount);
  const owedOn = (d: DebtRec, day: string, bal: ReturnType<typeof computeBalances>) => {
    if (ods.includes(d)) return Math.max(0, -(bal.get(d.accountId!)?.balance ?? 0));
    if (d.takenOn && d.takenOn > day) return 0;
    if (d.status === "Cleared" && (!d.clearedOn || d.clearedOn <= day)) return 0;
    return Math.max(0, d.amount - paidBy(d, day));
  };

  const at = monthRange(`${start}-01`, today).map((month) => {
    const asOf = month === now ? today : monthEnd(month);
    const bal = computeBalances(ix, { upTo: asOf });
    const stock = computeStock(
      indexBooks({ ...ix.books, entries: ix.books.entries.filter((e) => e.date <= asOf), batches: ix.books.batches.filter((b) => !b.date || b.date <= asOf) }),
    ).totalValue;
    let assets = stock;
    for (const r of bal.values()) {
      const g = r.account.group;
      if (["Cash", "Customer", "Borrower", "Investment"].includes(g) || (g === "Bank" && !loanAccounts.has(r.account.id))) assets += r.balance;
      // an advance to a farmer is often a purchase not typed yet, so only what we owe them counts
      else if (g === "Farmer / Supplier") assets += Math.min(0, r.balance);
    }
    const each = loans.map((d) => ({ d, owed: owedOn(d, asOf, bal) }));
    return { month, asOf, each, assets, owed: sum(each, (x) => x.owed), overdrafts: sum(each.filter((x) => ods.includes(x.d)), (x) => x.owed) };
  });

  const begin: PayoffDebt[] = at[0].each.map(({ d, owed }) => ({
    id: d.id,
    name: d.name,
    kind: d.kind,
    balance: owed,
    rate: d.rate,
    emi: d.frequency === "EMI" ? d.emi : null,
  }));
  const plan = simulatePayoff(begin, monthlyMoney, Math.max(1, at.length - 1)).owed;
  const months: ProgressMonth[] = at.map((m, i) => ({
    month: m.month,
    asOf: m.asOf,
    owed: m.owed,
    plan: plan[i] ?? null,
    overdrafts: m.overdrafts,
    assets: m.assets,
    net: m.owed - m.assets,
  }));

  const odAt = new Map(months.map((m) => [m.month, m.overdrafts]));
  const flows = monthRange(`${firstLog < start ? firstLog : start}-01`, today).map((month): ProgressFlow => {
    const inMonth = txns.filter((t) => t.date.slice(0, 7) === month);
    const newLoans = loans.filter((d) => d.takenOn?.slice(0, 7) === month && !ods.includes(d)).map((d) => ({ name: d.name, amount: d.amount }));
    const a = odAt.get(before(month));
    const b = odAt.get(month);
    return {
      month,
      interest: sum(inMonth.filter((t) => t.type === "Interest"), (t) => t.amount),
      principal: sum(inMonth.filter((t) => t.type === "Principal" && t.fromFund), (t) => t.amount),
      transfer: sum(inMonth.filter((t) => t.type === "Principal" && !t.fromFund), (t) => t.amount),
      newLoans,
      newLoanTotal: sum(newLoans, (x) => x.amount),
      overdraftChange: a === undefined || b === undefined ? null : b - a,
    };
  });
  return { months, flows };
}
