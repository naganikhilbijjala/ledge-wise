import { describe, expect, it } from "vitest";
import {
  checkEntry,
  computeBalances,
  computeLedger,
  computeReceivables,
  computePnl,
  computeStock,
  computeStockLedger,
  stockBelowZero,
  indexBooks,
  type BookAccount,
  type BookEntry,
  type BookType,
  type Books,
} from "@/lib/books/engine";
import { dateWarning, parseUserDate } from "@/lib/books/dates";

const acc = (id: string, group: string, opening = 0, extra: Partial<BookAccount> = {}): BookAccount => ({
  id,
  name: id,
  group,
  opening,
  creditDays: null,
  phone: null,
  notes: null,
  interestRate: null,
  debtsSheetBalance: null,
  isFinanceCost: false,
  isActive: true,
  sortOrder: 0,
  ...extra,
});
const type = (id: string, from: string[], to: string[], extra: Partial<BookType> = {}): BookType => ({
  id,
  name: id,
  fromGroups: from,
  toGroups: to,
  needsQty: false,
  needsBill: false,
  needsBatch: false,
  needsParty: false,
  needsNarration: false,
  vchSeries: "V",
  isActive: true,
  sortOrder: 0,
  ...extra,
});
let v = 0;
const entry = (date: string, typeId: string, fromId: string, toId: string, amount: number, extra: Partial<BookEntry> = {}): BookEntry => ({
  id: `e${++v}`,
  voucherNo: v,
  vchSeries: null,
  vchYear: null,
  vchNo: null,
  date,
  typeId,
  fromId,
  toId,
  amount,
  gstRate: null,
  gstOverride: null,
  billNo: null,
  partyId: null,
  commodityId: null,
  qty: null,
  narration: null,
  ...extra,
});

function books(entries: BookEntry[]): Books {
  return {
    accounts: [acc("Cash", "Cash", 1000), acc("Sale", "Income"), acc("Ravi", "Customer"), acc("GST", "Other"), acc("Farmer", "Farmer / Supplier"), acc("Purchase", "Purchase"), acc("Capital", "Capital / Loan", -1000)],
    types: [
      type("Credit Sale", ["Income"], ["Customer"], { needsBill: true, needsQty: true }),
      type("Payment Received", ["Customer"], ["Cash", "Bank"]),
      type("Purchase", ["Farmer / Supplier", "Cash", "Bank"], ["Purchase"], { needsQty: true }),
    ],
    commodities: [{ id: "Powder", name: "Powder", unit: "Quintal", openingQty: 10, openingRate: 100, otherLoss: 0, sortOrder: 0 }],
    entries,
    batches: [],
    gstAccountId: "GST",
  };
}

describe("postings and balances", () => {
  it("charges sale GST to the customer and credits the GST account", () => {
    const ix = indexBooks(books([entry("2026-08-01", "Credit Sale", "Sale", "Ravi", 1000, { gstRate: 5, billNo: "B1", commodityId: "Powder", qty: 1 })]));
    const b = computeBalances(ix);
    expect(b.get("Ravi")!.balance).toBe(1050);
    expect(b.get("Sale")!.balance).toBe(-1000);
    expect(b.get("GST")!.balance).toBe(-50);
    expect([...b.values()].reduce((s, r) => s + r.balance, 0)).toBe(0);
  });

  it("adds purchase GST to what we owe the farmer and debits the GST account", () => {
    const ix = indexBooks(books([entry("2026-08-01", "Purchase", "Farmer", "Purchase", 2000, { gstRate: 5, commodityId: "Powder", qty: 2 })]));
    const b = computeBalances(ix);
    expect(b.get("Farmer")!.balance).toBe(-2100);
    expect(b.get("Purchase")!.balance).toBe(2000);
    expect(b.get("GST")!.balance).toBe(100);
  });

  it("ledger running balance starts from the opening and honours a date range", () => {
    const ix = indexBooks(
      books([
        entry("2026-08-01", "Payment Received", "Ravi", "Cash", 200),
        entry("2026-08-05", "Payment Received", "Ravi", "Cash", 300),
      ]),
    );
    const l = computeLedger(ix, "Cash", { from: "2026-08-03" })!;
    expect(l.opening).toBe(1200);
    expect(l.rows.map((r) => r.running)).toEqual([1500]);
  });
});

describe("receivables", () => {
  it("clears the oldest bill first and reports days to collect", () => {
    const ix = indexBooks(
      books([
        entry("2026-08-01", "Credit Sale", "Sale", "Ravi", 1000, { billNo: "B1" }),
        entry("2026-08-10", "Credit Sale", "Sale", "Ravi", 500, { billNo: "B2" }),
        entry("2026-08-20", "Payment Received", "Ravi", "Cash", 1200),
      ]),
    );
    const bills = computeReceivables(ix, "2026-09-01");
    expect(bills.map((b) => [b.billNo, b.balance, b.status, b.daysToCollect])).toEqual([
      ["B1", 0, "PAID", 19],
      ["B2", 300, "OVERDUE", null],
    ]);
  });
});

describe("check column", () => {
  const ix = indexBooks(books([]));
  const base = { date: "2026-08-01", typeId: "Credit Sale", fromId: "Sale", toId: "Ravi", amount: 100, gstRate: null, billNo: "B1", partyId: null, commodityId: "Powder", qty: 1, narration: null };
  it("passes a good entry", () => expect(checkEntry(ix, base)).toBe("OK"));
  it("says which group belongs on the TO side", () =>
    expect(checkEntry(ix, { ...base, toId: "Cash" })).toBe("TO should be: Customer"));
  it("asks for the bill number on a credit sale", () => expect(checkEntry(ix, { ...base, billNo: "" })).toBe("Enter the Bill No"));
  it("asks for quantity where goods move", () => expect(checkEntry(ix, { ...base, qty: null })).toBe("Enter the quantity"));
  it("flags a future date", () => expect(checkEntry(ix, { ...base, date: "2027-10-10" }, { today: "2026-12-23" })).toMatch(/future/));
  it("flags a date almost a year before it was typed, but not an old entry that was right", () => {
    const today = "2026-12-29";
    expect(checkEntry(ix, { ...base, date: "2025-10-14" }, { today })).toBe("Date is 14/10/2025 - check the year");
    expect(checkEntry(ix, { ...base, date: "2026-04-01" }, { today })).toBe("OK");
    expect(checkEntry(ix, { ...base, date: "2026-10-14", entered: "2026-10-15" }, { today: "2028-01-01" })).toBe("OK");
    expect(checkEntry(ix, { ...base, date: "2025-10-14", entered: "2026-10-15" }, { today: "2028-01-01" })).toMatch(/check the year/);
    expect(dateWarning(null, today)).toBeNull();
    expect(dateWarning(today, today)).toBeNull();
    expect(dateWarning("2026-12-30", today)).toMatch(/future/);
  });
  it("asks for a narration only on types that need one", () => {
    const other = type("Other", [], [], { needsNarration: true });
    const ix2 = { account: ix.account, type: new Map([...ix.type, [other.id, other]]) };
    const e = { ...base, typeId: "Other" };
    for (const narration of [null, "", " . "]) expect(checkEntry(ix2, { ...e, narration })).toMatch(/narration/);
    expect(checkEntry(ix2, { ...e, narration: "Auditor fee" })).toBe("OK");
    expect(checkEntry(ix2, { ...e, narration: "ఆడిటర్" })).toBe("OK");
    expect(checkEntry(ix2, base)).toBe("OK");
    // old entries are left alone
    expect(checkEntry(ix2, { ...e, voucherNo: 655 })).toBe("OK");
    expect(checkEntry(ix2, { ...e, voucherNo: 656 })).toMatch(/narration/);
  });
});

describe("stock", () => {
  it("closing = opening + bought - sold", () => {
    const ix = indexBooks(
      books([
        entry("2026-08-01", "Purchase", "Farmer", "Purchase", 400, { commodityId: "Powder", qty: 2 }),
        entry("2026-08-02", "Credit Sale", "Sale", "Ravi", 900, { commodityId: "Powder", qty: 5, billNo: "B" }),
      ]),
    );
    const row = computeStock(ix).rows[0];
    expect(row.closing).toBe(7);
    expect(row.valuationRate).toBe((10 * 100 + 400) / 12);
  });
  it("stock ledger: every movement by date, monthly totals, and the same closing stock as the Stock page", () => {
    const b = books([
      entry("2026-08-05", "Credit Sale", "Sale", "Ravi", 900, { commodityId: "Powder", qty: 3, billNo: "B" }),
      entry("2026-08-05", "Purchase", "Farmer", "Purchase", 400, { commodityId: "Powder", qty: 2 }),
      entry("2026-09-02", "Purchase", "Farmer", "Purchase", 900, { commodityId: "Powder", qty: 3 }),
      entry("2026-09-20", "Purchase", "Farmer", "Purchase", 100, { commodityId: "Powder", qty: 2 }),
    ]);
    b.commodities = [{ ...b.commodities[0], otherLoss: 0.5 }, { ...b.commodities[0], id: "Fine", name: "Fine", openingQty: 0 }];
    b.batches = [{ id: "b1", batchNo: "P-1", date: "2026-09-10", millId: null, inputCommodityId: "Powder", inputQty: 4, outputCommodityId: "Fine", outputQty: 3.8, notes: null, sortOrder: 1 }];
    const ix = indexBooks(b);
    const l = computeStockLedger(ix, "Powder")!;
    expect(l.lines.map((x) => [x.kind, x.balance])).toEqual([["bought", 12], ["sold", 9], ["bought", 12], ["used", 8], ["bought", 10]]);
    expect(l.months).toEqual([
      { month: "2026-08", opening: 10, bought: 2, purchaseValue: 400, made: 0, used: 0, sold: 3, saleValue: 900, closing: 9 },
      { month: "2026-09", opening: 9, bought: 5, purchaseValue: 1000, made: 0, used: 4, sold: 0, saleValue: 0, closing: 10 },
    ]);
    const st = computeStock(ix);
    expect(l.closing).toBe(st.byCommodity.get("Powder")!.closing);
    expect(computeStockLedger(ix, "Fine")!.closing).toBe(st.byCommodity.get("Fine")!.closing);
  });
  it("says when stock went below zero, by the end of each day", () => {
    const sell = (d: string, qty: number) => entry(d, "Credit Sale", "Sale", "Ravi", 1, { commodityId: "Powder", qty, billNo: "B" });
    const buy = (d: string, qty: number) => entry(d, "Purchase", "Farmer", "Purchase", 1, { commodityId: "Powder", qty });
    const below = (es: BookEntry[]) => {
      const b = books(es);
      b.commodities = [{ ...b.commodities[0], id: "Powder", name: "Powder", openingQty: 10, otherLoss: 0 }];
      return stockBelowZero(computeStockLedger(indexBooks(b), "Powder")!);
    };
    expect(below([sell("2026-08-01", 12), buy("2026-08-01", 2)])).toEqual([]); // the same day evens out
    expect(below([sell("2026-08-01", 11), sell("2026-08-05", 2), buy("2026-08-09", 3), sell("2026-08-10", 4)])).toEqual([
      { from: "2026-08-01", until: "2026-08-09", lowest: -3 },
      { from: "2026-08-10", until: null, lowest: -4 },
    ]);
  });
  it("a batch's input costs the average of what was bought and what was made; no cost appears from nowhere", () => {
    const com = (id: string, openingQty = 0, openingRate = 0) => ({ ...books([]).commodities[0], id, name: id, openingQty, openingRate });
    const batch = (n: number, inputCommodityId: string, inputQty: number, outputCommodityId: string, outputQty: number) => ({
      id: `b${n}`, batchNo: `P-${n}`, date: "2026-08-05", millId: null, inputCommodityId, inputQty, outputCommodityId, outputQty, notes: null, sortOrder: n,
    });
    const b = books([
      entry("2026-08-02", "Purchase", "Farmer", "Purchase", 200000, { commodityId: "Polish", qty: 10 }), // bought at 20,000
      entry("2026-08-20", "Credit Sale", "Sale", "Ravi", 700000, { commodityId: "Ground", qty: 38, billNo: "B" }),
    ]);
    b.commodities = [com("Ground"), com("Polish"), com("Fingers", 50, 15000)];
    // 40 made from fingers at 15,000 + 10 bought at 20,000; 40 of it ground, 5% lost
    b.batches = [batch(2, "Polish", 40, "Ground", 38), batch(1, "Fingers", 40, "Polish", 40)];
    const ix = indexBooks(b);
    const st = computeStock(ix);
    expect(st.byCommodity.get("Polish")!.valuationRate).toBeCloseTo((200000 + 600000) / 50, 6); // 16,000, not 20,000
    expect(st.batches.find((r) => r.batch.batchNo === "P-2")!.inputRate).toBeCloseTo(16000, 6);
    expect(st.byCommodity.get("Ground")!.valuationRate).toBeCloseTo((40 * 16000) / 38, 6); // the loss is in the cost
    const cogs = -computePnl(ix, ["2026-08"], "2026-08-31").cogs[0];
    expect(cogs + st.totalValue).toBeCloseTo(50 * 15000 + 200000, 4);
  });
});

describe("typing dates", () => {
  it.each([
    ["5.8.2026", "2026-08-05"],
    ["05/08/26", "2026-08-05"],
    [".1-09-2026", "2026-09-01"],
    ["5/8", "2026-08-05"],
    ["12", "2026-12-12"],
    ["2026-08-05", "2026-08-05"],
    ["31/2/2026", null],
    ["abc", null],
  ])("%s -> %s", (input, out) => expect(parseUserDate(input, "2026-12-01")).toBe(out));
});
