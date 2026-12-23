import { loadIndex } from "@/lib/books/load";
import { computeBalances } from "@/lib/books/engine";
import { MastersSheet, type AccountRow } from "./masters-sheet";

export default async function MastersPage() {
  const ix = await loadIndex();
  const bal = computeBalances(ix);
  const used = new Map<string, number>();
  for (const e of ix.entries) for (const id of [e.fromId, e.toId, e.partyId]) if (id) used.set(id, (used.get(id) ?? 0) + 1);
  const rows: AccountRow[] = ix.books.accounts.map((a) => ({
    key: a.id,
    id: a.id,
    name: a.name,
    group: a.group,
    opening: Math.abs(a.opening),
    drcr: a.opening < 0 ? "Cr" : "Dr",
    creditDays: a.creditDays,
    phone: a.phone,
    interestRate: a.interestRate,
    debtsSheetBalance: a.debtsSheetBalance,
    isFinanceCost: a.isFinanceCost,
    isActive: a.isActive,
    notes: a.notes,
    balance: bal.get(a.id)?.balance ?? 0,
    dr: bal.get(a.id)?.dr ?? 0,
    cr: bal.get(a.id)?.cr ?? 0,
    used: used.get(a.id) ?? 0,
  }));
  const totalOpening = ix.books.accounts.reduce((s, a) => s + a.opening, 0);
  return <MastersSheet rows={rows} totalOpening={totalOpening} gstAccountId={ix.books.gstAccountId} />;
}
