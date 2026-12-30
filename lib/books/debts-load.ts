import prisma from "@/lib/prisma";
import { toISO, todayIST } from "./dates";
import { computeBalances, drawnByMonth } from "./engine";
import { loadIndex } from "./load";
import { overdraftsFromBooks, readPayoffSettings, SETTING_PAYOFF, type DebtRec, type DebtTxnRec, type PayoffSettings } from "./debts";

const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** The debts list, the money log and the payoff settings, as plain data for lib/books/debts.ts. */
export async function loadDebts(): Promise<{ debts: DebtRec[]; txns: DebtTxnRec[]; payoff: PayoffSettings }> {
  const [debts, txns, payoff, ix] = await Promise.all([
    prisma.debt.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.debtTxn.findMany({ orderBy: [{ date: "asc" }, { createdAt: "asc" }] }),
    prisma.setting.findUnique({ where: { key: SETTING_PAYOFF } }),
    loadIndex(),
  ]);
  const recs: DebtRec[] = debts.map((d) => ({
    id: d.id,
    name: d.name,
    kind: d.kind,
    amount: Number(d.amount),
    paidBefore: Number(d.paidBefore),
    rate: Number(d.rate),
    frequency: d.frequency,
    dueMonth: d.dueMonth,
    dueDay: d.dueDay,
    emi: nn(d.emi),
    limit: nn(d.limit),
    takenOn: d.takenOn ? toISO(d.takenOn) : null,
    settledTo: d.settledTo ? toISO(d.settledTo) : null,
    status: d.status,
    clearedOn: d.clearedOn ? toISO(d.clearedOn) : null,
    accountId: d.accountId,
    coversId: d.coversId,
    notes: d.notes,
    sortOrder: d.sortOrder,
  }));
  const log: DebtTxnRec[] = txns.map((t, i) => ({
    id: t.id,
    date: toISO(t.date),
    type: t.type,
    person: t.person,
    amount: Number(t.amount),
    debtId: t.debtId,
    forMonth: t.forMonth,
    fromFund: t.fromFund,
    note: t.note,
    seq: i,
    entered: toISO(t.createdAt),
  }));
  const today = todayIST();
  const balances = computeBalances(ix, { upTo: today });
  return {
    debts: overdraftsFromBooks(recs, log, (id) => balances.get(id)?.balance, (id) => drawnByMonth(ix, id, today)),
    txns: log,
    payoff: readPayoffSettings(payoff?.value),
  };
}
