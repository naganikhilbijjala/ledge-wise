import { describe, expect, it } from "vitest";
import { indexBooks, type BookAccount, type BookEntry } from "../engine";
import { computeProgress } from "../progress";
import type { DebtRec, DebtTxnRec } from "../debts";

const acc = (id: string, group: string, opening = 0): BookAccount => ({
  id, name: id, group, opening, creditDays: null, phone: null, notes: null, interestRate: null,
  debtsSheetBalance: null, isFinanceCost: false, isActive: true, sortOrder: 0,
});
let v = 0;
const entry = (date: string, fromId: string, toId: string, amount: number): BookEntry => ({
  id: `e${++v}`, voucherNo: v, vchSeries: null, vchYear: null, vchNo: null, date, typeId: "t", fromId, toId, amount, gstRate: null,
  gstOverride: null, billNo: null, partyId: null, commodityId: null, qty: null, narration: null,
});
const debt = (p: Partial<DebtRec> & { id: string }): DebtRec => ({
  name: p.id, kind: "Private loan", amount: 0, paidBefore: 0, rate: 0.12, frequency: "Yearly", dueMonth: null, dueDay: null, emi: null,
  limit: null, takenOn: null, status: "Active", clearedOn: null, accountId: null, coversId: null, notes: null, sortOrder: 0, ...p,
});
const txn = (date: string, type: string, amount: number, debtId: string, fromFund = true): DebtTxnRec => ({
  id: `t${++v}`, date, type, person: null, amount, debtId, forMonth: null, fromFund, note: null, seq: v,
});

describe("progress", () => {
  const ix = indexBooks({
    accounts: [acc("OD", "Bank", -1000000), acc("Cash", "Cash", 50000), acc("Farmer", "Farmer / Supplier"), acc("Shop", "Customer")],
    types: [], commodities: [], batches: [], gstAccountId: null,
    entries: [entry("2026-08-05", "OD", "Shop", 200000), entry("2026-09-10", "Cash", "Farmer", 30000)],
  });
  const debts = [
    debt({ id: "bank", kind: "Overdraft", amount: 9999999, accountId: "OD" }),
    debt({ id: "old", amount: 300000, status: "Cleared", clearedOn: "2026-09-20" }),
    debt({ id: "new", amount: 400000, takenOn: "2026-09-15" }),
    debt({ id: "lent", kind: "Lent out", amount: 700000 }),
  ];
  const txns = [txn("2026-07-10", "Interest", 5000, "old"), txn("2026-08-20", "Principal", 100000, "old"), txn("2026-09-20", "Principal", 200000, "old", false)];
  const p = computeProgress(ix, debts, txns, 50000, "2026-09-25");

  it("owed: overdraft from the Daybook, loans by the day they were taken and paid, lent money not counted", () => {
    expect(p.months.map((m) => [m.month, m.asOf, m.owed])).toEqual([
      ["2026-07", "2026-07-31", 1300000],
      ["2026-08", "2026-08-31", 1400000],
      ["2026-09", "2026-09-25", 1600000],
    ]);
  });
  it("assets count customers; an advance to a farmer is not an asset", () => {
    expect(p.months.map((m) => m.assets)).toEqual([50000, 250000, 220000]);
  });
  it("a loan paid with loan money is a transfer, not principal paid", () => {
    expect(p.flows.map((f) => [f.month, f.interest, f.principal, f.transfer, f.newLoanTotal, f.overdraftChange])).toEqual([
      ["2026-07", 5000, 0, 0, 0, null],
      ["2026-08", 0, 100000, 0, 0, 200000],
      ["2026-09", 0, 0, 200000, 400000, 0],
    ]);
  });
  it("the moves add up to the change in debt", () => {
    const moved = p.flows.reduce((s, f) => s + f.newLoanTotal + (f.overdraftChange ?? 0) - f.principal - f.transfer, 0);
    expect(p.months.at(-1)!.owed - p.months[0].owed).toBe(moved);
  });
  it("the plan starts from the first month's debt and goes down", () => {
    expect(p.months[0].plan).toBe(1300000);
    expect(p.months[1].plan).toBeCloseTo(1300000 - (50000 - 13000), 0);
  });
});
