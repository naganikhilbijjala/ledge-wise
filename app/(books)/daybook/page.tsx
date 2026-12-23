import { loadBooks } from "@/lib/books/load";
import { monthKey, todayIST } from "@/lib/books/dates";
import { DaybookSheet, type EntryRow } from "./daybook-sheet";

export default async function DaybookPage({ searchParams }: { searchParams: Promise<{ month?: string; problems?: string }> }) {
  const sp = await searchParams;
  const books = await loadBooks();
  const today = todayIST();
  const months = [...new Set(books.entries.map((e) => monthKey(e.date)))].sort();
  const current = monthKey(today);
  if (!months.includes(current)) months.push(current);
  const month = sp.month === "all" ? "all" : sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : sp.problems === "1" ? "all" : current;

  const rows: EntryRow[] = books.entries
    .filter((e) => month === "all" || monthKey(e.date) === month)
    .map((e) => ({ ...e, key: e.id }));

  // Most common FROM / TO for each type, used to pre-fill a new line.
  const counts = new Map<string, { from: Map<string, number>; to: Map<string, number>; n: number }>();
  for (const e of books.entries) {
    const c = counts.get(e.typeId) ?? { from: new Map(), to: new Map(), n: 0 };
    c.n++;
    c.from.set(e.fromId, (c.from.get(e.fromId) ?? 0) + 1);
    c.to.set(e.toId, (c.to.get(e.toId) ?? 0) + 1);
    counts.set(e.typeId, c);
  }
  const top = (m: Map<string, number>, n: number) => {
    const [id, k] = [...m.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
    return id && k / n >= 0.6 ? id : null;
  };
  const typeDefaults = Object.fromEntries(
    [...counts.entries()].map(([t, c]) => [t, { fromId: top(c.from, c.n), toId: top(c.to, c.n) }]),
  );

  return (
    <DaybookSheet
      key={month}
      rows={rows}
      month={month}
      months={months}
      onlyProblems={sp.problems === "1"}
      today={today}
      accounts={books.accounts.map((a) => ({ id: a.id, name: a.name, group: a.group, isActive: a.isActive, creditDays: a.creditDays }))}
      types={books.types}
      commodities={books.commodities.map((c) => ({ id: c.id, name: c.name, unit: c.unit }))}
      batchNos={books.batches.map((b) => b.batchNo)}
      gstAccountId={books.gstAccountId}
      typeDefaults={typeDefaults}
    />
  );
}
