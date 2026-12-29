import { describe, expect, it } from "vitest";
import { drawnByMonth, indexBooks, type BookAccount, type BookEntry } from "../engine";
import { computeProgress } from "../progress";
import { interestDue, overdraftsFromBooks, type DebtRec, type DebtTxnRec } from "../debts";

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

describe("overdraft interest follows what was used", () => {
  const ix = indexBooks({
    accounts: [acc("OD", "Bank", -1000000), acc("Shop", "Customer")],
    types: [], commodities: [], batches: [], gstAccountId: null,
    // 10 lakh drawn; 12 lakh from 16 Sep; paid off and in credit from 1 Oct; 6 lakh again from 11 Nov
    entries: [
      entry("2026-09-16", "OD", "Shop", 200000), entry("2026-10-01", "Shop", "OD", 1300000), entry("2026-11-11", "OD", "Shop", 700000),
      entry("2026-12-01", "OD", "Shop", 999999),
    ],
  });
  const use = drawnByMonth(ix, "OD", "2026-11-20")!;
  it("averages the closing balance over the days; in credit is nothing; lines after today are left out", () => {
    expect(use).toEqual({ opening: 1000000, first: "2026-09", average: { "2026-09": 1100000, "2026-10": 0, "2026-11": 400000 }, charged: {} });
  });
  it("each month is due on its own use; before the books on the opening balance, later on today's", () => {
    const od = debt({ id: "bank", kind: "Overdraft", rate: 0.0365, frequency: "Monthly", accountId: "OD" });
    const debts = overdraftsFromBooks([od], [], () => -600000, () => use);
    const [r] = interestDue(debts, [], { from: "2026-08", to: "2026-12", today: "2026-11-20" });
    expect(r.periods.map((p) => p.due)).toEqual([3100, 3300, 0, 1200, 1825]);
    expect(r.periods[2].status).toBe("paid");
  });
  it("past months show the real interest: money log first, then what the bank took; a small fee is not the interest", () => {
    const books = indexBooks({
      accounts: [
        acc("OD", "Bank", -1000000), acc("Lender", "Lender"),
        { ...acc("Bank Interest & Charges", "Expense"), isFinanceCost: true }, { ...acc("Interest on Loans", "Expense"), isFinanceCost: true },
      ],
      types: [], commodities: [], batches: [], gstAccountId: null,
      entries: [
        entry("2026-07-31", "OD", "Bank Interest & Charges", 3050), entry("2026-08-31", "OD", "Bank Interest & Charges", 3060),
        entry("2026-09-05", "OD", "Bank Interest & Charges", 118), { ...entry("2026-09-06", "OD", "Interest on Loans", 9000), partyId: "Lender" },
      ],
    });
    const od = debt({ id: "bank", kind: "Overdraft", rate: 0.0365, frequency: "Monthly", accountId: "OD" });
    const log = [txn("2026-08-31", "Interest", 3000, "bank")];
    const debts = overdraftsFromBooks([od], log, () => -1015228, (id) => drawnByMonth(books, id, "2026-10-10"));
    const [r] = interestDue(debts, log, { from: "2026-07", to: "2026-11", today: "2026-10-10" });
    expect(r.periods.map((p) => [p.source, p.status])).toEqual([["books", "paid"], ["log", "paid"], ["estimate", "late"], ["estimate", "due"], ["estimate", "upcoming"]]);
    expect(r.periods.slice(0, 2).map((p) => [p.due, p.paid])).toEqual([[3050, 3050], [3000, 3000]]);
  });
});
