/**
 * Proves the engine reproduces the workbook: import the typed inputs, recalculate,
 * and compare against the values Excel itself calculated (cached in the file).
 *
 * Needs the real workbook, which is private and not committed. Point BOOKS_XLSX at it,
 * or drop it in the repo root as "Turmeric Business Books.xlsx". Skipped otherwise.
 */
import { existsSync } from "fs";
import path from "path";
import { beforeAll, describe, expect, it } from "vitest";
import { readWorkbook, type ImportResult } from "@/lib/import/excel";
import {
  computeBalances,
  computeDashboard,
  computePnl,
  computeReceivables,
  computeStock,
  indexBooks,
  checkEntry,
  type BookIndex,
} from "@/lib/books/engine";

const file = process.env.BOOKS_XLSX ?? path.resolve(__dirname, "../../../Turmeric Business Books.xlsx");
// The workbook was last calculated on this date (Dashboard "Today").
const TODAY = "2026-12-23";

const close = (actual: number, expected: number, tol = 0.02) => {
  const ok = Math.abs(actual - expected) <= Math.max(tol, Math.abs(expected) * 1e-9);
  return ok ? true : `${actual} != ${expected}`;
};

describe.skipIf(!existsSync(file))("engine matches the Excel workbook", () => {
  let imp: ImportResult;
  let ix: BookIndex;

  beforeAll(async () => {
    imp = await readWorkbook(file, { today: TODAY });
    ix = indexBooks(imp.books);
  }, 60_000);

  it("imports every Daybook row", () => {
    expect(imp.books.entries.length).toBe(589);
    expect(imp.books.accounts.length).toBeGreaterThan(90);
    expect(imp.books.batches.length).toBe(32);
    expect(imp.warnings.filter((w) => w.includes("skipped"))).toEqual([]);
  });

  it("every account balance matches the Balances sheet", () => {
    const bal = computeBalances(ix);
    const byName = new Map([...bal.values()].map((r) => [r.account.name, r.balance]));
    const diffs: string[] = [];
    for (const [name, expected] of imp.expected.balances) {
      const got = byName.get(name);
      if (got === undefined) diffs.push(`${name}: missing`);
      else if (close(got, expected) !== true) diffs.push(`${name}: ${got} != ${expected}`);
    }
    expect(diffs).toEqual([]);
    const total = [...bal.values()].reduce((s, r) => s + r.balance, 0);
    expect(Math.round(total)).toBe(0);
  });

  it("stock and processing match the Stock and Processing sheets", () => {
    const st = computeStock(ix);
    const diffs: string[] = [];
    for (const row of st.rows) {
      const e = imp.expected.stock.get(row.commodity.name);
      if (!e) continue;
      for (const k of ["closing", "valuationRate", "value"] as const) {
        const c = close(row[k], e[k], 0.01);
        if (c !== true) diffs.push(`${row.commodity.name}.${k}: ${c}`);
      }
    }
    for (const b of st.batches) {
      const e = imp.expected.batches.get(b.batch.batchNo);
      if (!e) continue;
      const c = close(b.totalCost, e.totalCost, 0.01);
      if (c !== true) diffs.push(`${b.batch.batchNo}.totalCost: ${c}`);
    }
    expect(diffs).toEqual([]);
    expect(close(st.totalValue, imp.expected.dashboard.get("TOTAL STOCK VALUE") as number, 0.01)).toBe(true);
  });

  it("P&L matches month by month", () => {
    const { months, rows } = imp.expected.pnl;
    const p = computePnl(ix, months, TODAY);
    const pairs: [string, number[]][] = [
      ["Total revenue", p.totalRevenue],
      ["Cost of goods sold", p.cogs],
      ["GROSS PROFIT", p.grossProfit],
      ["Total operating expenses", p.totalOpex],
      ["OPERATING PROFIT", p.operatingProfit],
      ["Total finance cost", p.totalFinance],
      ["NET PROFIT", p.netProfit],
    ];
    // One deliberate difference: the workbook's P&L only adds up debits to expense accounts, so an
    // expense moved back out (e.g. "Expenses -> Varsha Spices", recharged to the customer) was
    // ignored there. The engine nets it off, as the Balances sheet does.
    const recharged = months.map((m) =>
      ix.entries
        .filter((e) => e.date.startsWith(m) && ix.account.get(e.fromId)?.group === "Expense")
        .reduce((s, e) => s + e.amount, 0),
    );
    const adjusted = new Set(["Total operating expenses", "OPERATING PROFIT", "NET PROFIT"]);
    expect(recharged.reduce((s, v) => s + v, 0)).toBe(973 + 2004 + 840);
    const diffs: string[] = [];
    for (const [label, got] of pairs) {
      const exp = rows.get(label)!.map((v, i) => (adjusted.has(label) ? v + recharged[i] : v));
      got.forEach((v, i) => {
        const c = close(v, exp[i], 0.01);
        if (c !== true) diffs.push(`${label} ${months[i]}: ${c}`);
      });
    }
    expect(diffs).toEqual([]);
    expect(close(p.avgInterestRate!, rows.get("Average interest rate we pay")![0], 1e-9)).toBe(true);
  });

  it("dashboard figures match", () => {
    const d = computeDashboard(ix, { from: "2026-12-01", to: "2026-12-31" }, TODAY);
    const exp = imp.expected.dashboard;
    const pairs: [string, number][] = [
      ["Cash in hand", d.cash],
      ["Money in bank(s)  (positive balances)", d.bank],
      ["Investments held (SBI Life etc.)", d.investments],
      ["Total outstanding from customers", d.customersOwe],
      ["Money lent out  (to come back)", d.lentOut],
      ["Owed to farmers / suppliers", d.owedFarmers],
      ["Owed to private lenders", d.owedLenders],
      ["Bank overdraft used", d.overdraft],
      ["Cash + bank + investments + receivables + money lent + stock - owed", d.netWorth],
      ["Interest per year on what is actually owed", d.yearlyInterest],
      ["Sales", d.period.sales],
      ["Purchases (goods bought)", d.period.purchases],
      ["Expenses (mill, transport, labour...)", d.period.expenses],
      ["Total sales", d.sinceStart.sales],
      ["Total purchases", d.sinceStart.purchases],
      ["Total expenses", d.sinceStart.expenses],
      ["Money taken for household", d.sinceStart.household],
      ["Interest paid so far", d.sinceStart.interestPaid],
      ["GST paid to the department since the books started", d.gstPaidToDept],
      ["GST STILL TO PAY to the government   (a minus means paid in advance)", d.gstStillToPay],
    ];
    const diffs = pairs
      .map(([label, got]) => [label, close(got, exp.get(label) as number, 0.05)] as const)
      .filter(([, c]) => c !== true)
      .map(([l, c]) => `${l}: ${c}`);
    expect(diffs).toEqual([]);
  });

  it("receivables add up to what customers owe on Balances", () => {
    const bills = computeReceivables(ix, TODAY);
    const bal = computeBalances(ix);
    for (const r of bal.values()) {
      if (r.account.group !== "Customer") continue;
      const due = bills.filter((b) => b.customer.id === r.account.id).reduce((s, b) => s + b.balance, 0);
      expect(close(due, Math.max(0, r.balance)), r.account.name).toBe(true);
    }
  });

  it("every imported row passes the Check column (except future dates and narration, which the workbook does not check)", () => {
    const bad = ix.entries
      .map((e) => ({ e, c: checkEntry(ix, { ...e, narration: e.narration ?? "n/a" }) }))
      .filter((x) => x.c !== "OK")
      .map((x) => `V-${x.e.voucherNo}: ${x.c}`);
    expect(bad).toEqual([]);
  });
});
