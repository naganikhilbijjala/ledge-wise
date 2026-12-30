import { existsSync } from "fs";
import { describe, expect, it } from "vitest";
import {
  computeDebts,
  debtTotals,
  dueMonthsOf,
  emisToLog,
  fundByMonth,
  fundLedger,
  interestDue,
  overdraftsFromBooks,
  owedByAccount,
  payoffInput,
  simulatePayoff,
  splitEmi,
  type DebtRec,
  type DebtTxnRec, dueByMonth, dueTotalsByMonth
} from "../debts";
import { matchPayee, readDebtsWorkbook } from "../../import/debts-excel";

const debt = (p: Partial<DebtRec> & { id: string }): DebtRec => ({
  name: p.id,
  kind: "Private loan",
  amount: 0,
  paidBefore: 0,
  rate: 0.15,
  frequency: "Yearly",
  dueMonth: null,
  dueDay: null,
  emi: null,
  limit: null,
  takenOn: null,
  status: "Active",
  clearedOn: null,
  accountId: null,
  coversId: null,
  notes: null,
  sortOrder: 0,
  ...p,
});
let n = 0;
const txn = (p: Partial<DebtTxnRec> & { date: string; type: string; amount: number }): DebtTxnRec => ({
  id: `t${++n}`,
  person: null,
  debtId: null,
  forMonth: null,
  fromFund: true,
  note: null,
  seq: n,
  ...p,
});

describe("debts list", () => {
  it("still owed = amount - paid before - principal in the log; interest on what is owed", () => {
    const d = debt({ id: "a", amount: 1500000, paidBefore: 200000, rate: 0.15 });
    const [r] = computeDebts([d], [txn({ date: "2026-05-01", type: "Principal", amount: 300000, debtId: "a" })]);
    expect(r.remaining).toBe(1000000);
    expect(r.yearlyInterest).toBe(150000);
    expect(r.monthlyCost).toBe(12500);
  });
  it("cleared and lent-out loans are not counted in what is owed", () => {
    const rows = computeDebts(
      [
        debt({ id: "a", amount: 100000 }),
        debt({ id: "b", amount: 500000, status: "Cleared", accountId: "acc" }),
        debt({ id: "c", amount: 600000, kind: "Lent out" }),
      ],
      [],
    );
    const t = debtTotals(rows);
    expect(t.owed).toBe(100000);
    expect(t.lentOut).toBe(600000);
    expect(owedByAccount(rows).get("acc")).toBe(0);
  });
  it("EMI loans cost their EMI every month", () => {
    const [r] = computeDebts([debt({ id: "e", kind: "EMI loan", frequency: "EMI", amount: 200000, emi: 33000, rate: 0.105 })], []);
    expect(r.monthlyCost).toBe(33000);
  });
});

describe("money log", () => {
  it("in hand = sent - paid; payments with other money do not touch it", () => {
    const t = [
      txn({ date: "2026-04-08", type: "Sent", amount: 500000, person: "Sunny" }),
      txn({ date: "2026-04-10", type: "Interest", amount: 60000, debtId: "a" }),
      txn({ date: "2026-04-11", type: "Principal", amount: 200000, debtId: "a", fromFund: false }),
      txn({ date: "2026-05-01", type: "Sent", amount: 100000, person: "Venny" }),
      txn({ date: "2026-05-02", type: "Other", amount: 5000 }),
    ];
    const l = fundLedger(t);
    expect(l.map((r) => r.balance)).toEqual([500000, 440000, 440000, 540000, 535000]);
    const { months, people } = fundByMonth(t);
    expect(people).toEqual(["Sunny", "Venny"]);
    expect(months[0]).toMatchObject({ month: "2026-04", sent: 500000, interest: 60000, outside: 200000, closing: 440000 });
    expect(months[1]).toMatchObject({ month: "2026-05", sent: 100000, other: 5000, closing: 535000 });
  });
});

describe("interest due", () => {
  it("due months follow the frequency and the first due month", () => {
    expect(dueMonthsOf(debt({ id: "y", frequency: "Yearly", dueMonth: 5 }), "2026-04", "2027-03")).toEqual(["2026-05"]);
    expect(dueMonthsOf(debt({ id: "q", frequency: "Quarterly", dueMonth: 1 }), "2026-04", "2027-03")).toEqual(["2026-04", "2026-07", "2026-10", "2027-01"]);
    expect(dueMonthsOf(debt({ id: "h", frequency: "Half yearly", dueMonth: 4, takenOn: "2026-10-01" }), "2026-04", "2027-12")).toEqual(["2027-04", "2027-10"]);
    expect(dueMonthsOf(debt({ id: "m", frequency: "Monthly", takenOn: "2026-08-01" }), "2026-07", "2026-10")).toEqual(["2026-09", "2026-10"]);
    expect(dueMonthsOf(debt({ id: "c", frequency: "Monthly", status: "Cleared", clearedOn: "2026-06-10" }), "2026-04", "2026-12")).toEqual(["2026-04", "2026-05", "2026-06"]);
    expect(dueMonthsOf(debt({ id: "l", kind: "Lent out", frequency: "Yearly", dueMonth: 4 }), "2026-04", "2027-03")).toEqual([]);
  });
  it("works out each due on what was owed then, and ticks dues off oldest first", () => {
    const d = debt({ id: "a", amount: 1200000, rate: 0.12, frequency: "Monthly" });
    const t = [
      txn({ date: "2026-04-05", type: "Interest", amount: 12000, debtId: "a" }),
      txn({ date: "2026-04-20", type: "Principal", amount: 600000, debtId: "a" }),
      txn({ date: "2026-06-03", type: "Interest", amount: 9000, debtId: "a" }),
    ];
    const [r] = interestDue([d], t, { from: "2026-04", to: "2026-07", today: "2026-06-15" });
    expect(r.periods.map((p) => [p.month, p.due, p.paid, p.status])).toEqual([
      ["2026-04", 12000, 12000, "paid"],
      ["2026-05", 6000, 6000, "paid"],
      ["2026-06", 6000, 3000, "part"],
      ["2026-07", 6000, 0, "upcoming"],
    ]);
  });
  it("a payment with For month goes to that month; a late month shows as not paid", () => {
    const d = debt({ id: "a", amount: 120000, rate: 0.1, frequency: "Monthly", dueDay: 5 });
    const t = [txn({ date: "2026-06-02", type: "Interest", amount: 1000, debtId: "a", forMonth: "2026-06" })];
    const [r] = interestDue([d], t, { from: "2026-05", to: "2026-06", today: "2026-06-10" });
    expect(r.periods.map((p) => p.status)).toEqual(["late", "paid"]);
  });
});

describe("interest due - matching", () => {
  it("gives the same answer whatever months are shown (matching starts with the log)", () => {
    const d = debt({ id: "t", amount: 400000, rate: 0.15, frequency: "Monthly" });
    const t = ["2026-03-04", "2026-04-02", "2026-05-02"].map((date) => txn({ date, type: "Interest", amount: 5000, debtId: "t" }));
    const wide = interestDue([d], t, { from: "2026-03", to: "2026-07", today: "2026-07-20" })[0].periods;
    const narrow = interestDue([d], t, { from: "2026-04", to: "2026-07", today: "2026-07-20" })[0].periods;
    expect(narrow).toEqual(wide.slice(1));
    expect(narrow.map((p) => p.status)).toEqual(["paid", "paid", "late", "due"]); // July = this month
  });
  it("more than was due by then shows in the month it paid, not as next year's interest paid ahead", () => {
    const d = debt({ id: "k", amount: 900000, rate: 0.12, frequency: "Yearly", dueMonth: 8, dueDay: 3 });
    const t = [txn({ date: "2026-08-18", type: "Interest", amount: 290250, debtId: "k" })];
    const [r] = interestDue([d], t, { from: "2026-04", to: "2028-12", today: "2026-12-29" });
    expect(r.periods.map((p) => [p.month, p.paid, p.status])).toEqual([
      ["2026-08", 290250, "paid"],
      ["2027-08", 0, "upcoming"],
      ["2028-08", 0, "upcoming"],
    ]);
    expect([r.periods[0].due, r.periods[0].over, r.extra]).toEqual([290250, 182250, 0]);
  });
  it("For month pays a month early; what is left over still does not go ahead", () => {
    const d = debt({ id: "q", amount: 1000000, rate: 0.15, frequency: "Quarterly", dueMonth: 1 });
    const t = [txn({ date: "2026-09-09", type: "Interest", amount: 65000, debtId: "q", forMonth: "2026-10" })];
    const [r] = interestDue([d], t, { from: "2026-09", to: "2027-01", today: "2026-12-29" });
    expect(r.periods.map((p) => [p.month, p.paid, p.status])).toEqual([
      ["2026-10", 65000, "paid"],
      ["2027-01", 0, "upcoming"],
    ]);
    expect(r.extra).toBe(0);
  });
  it("interest at an older rate shows as paid; one with nothing left to pay is extra", () => {
    const d = debt({ id: "s", amount: 1500000, rate: 0.15, frequency: "Yearly", dueMonth: 5 });
    const t = [["2026-05-11", 90000], ["2026-07-22", 180000], ["2026-08-18", 28750]].map(([date, amount]) => txn({ date: date as string, type: "Interest", amount: amount as number, debtId: "s" }));
    const [r] = interestDue([d], t, { from: "2026-04", to: "2027-05", today: "2026-12-29" });
    expect(r.periods.map((p) => [p.due, p.paid, p.status])).toEqual([
      [270000, 270000, "paid"],
      [225000, 0, "upcoming"],
    ]);
    expect(r.extra).toBe(28750);
  });
  it("a cleared loan was settled for what was paid: nothing is left unpaid", () => {
    const d = debt({ id: "c", amount: 1000000, rate: 0.15, frequency: "Monthly", dueDay: 10, status: "Cleared", clearedOn: "2026-10-17" });
    const t = [txn({ date: "2026-08-11", type: "Interest", amount: 12500, debtId: "c" }), txn({ date: "2026-10-06", type: "Interest", amount: 9585, debtId: "c" })];
    const [r] = interestDue([d], t, { from: "2026-08", to: "2026-12", today: "2026-12-29" });
    expect(r.periods.map((p) => [p.month, p.due, p.paid, p.status])).toEqual([
      ["2026-08", 12500, 12500, "paid"],
      ["2026-09", 9585, 9585, "paid"],
      ["2026-10", 0, 0, "paid"],
    ]);
  });
  it("terms changed: before the settled date each month shows what was paid, then the new terms start", () => {
    const d = debt({ id: "k", amount: 1300000, rate: 0.15, frequency: "Yearly", dueMonth: 9, settledTo: "2026-08-31" });
    const t = [
      txn({ date: "2026-04-29", type: "Interest", amount: 60000, debtId: "k" }),
      txn({ date: "2026-07-14", type: "Interest", amount: 60000, debtId: "k" }),
      txn({ date: "2026-09-08", type: "Principal", amount: 300000, debtId: "k" }),
      txn({ date: "2026-09-09", type: "Interest", amount: 65000, debtId: "k" }),
    ];
    const show = (x: DebtTxnRec[], today: string) => interestDue([d], x, { from: "2026-04", to: "2028-03", today })[0];
    const r = show(t, "2026-12-29");
    expect(r.periods.map((p) => [p.month, p.due, p.paid, p.status])).toEqual([
      ["2026-04", 60000, 60000, "paid"],
      ["2026-07", 60000, 60000, "paid"],
      ["2026-09", 65000, 65000, "paid"],
      ["2027-09", 150000, 0, "upcoming"],
    ]);
    expect(r.extra).toBe(0);
    const later = show([...t, txn({ date: "2027-09-03", type: "Interest", amount: 150000, debtId: "k" })], "2027-09-10");
    expect(later.periods.at(-1)).toMatchObject({ month: "2027-09", paid: 150000, status: "paid" });
    // quarterly from the day after: first due three months later
    expect(dueMonthsOf({ ...d, frequency: "Quarterly" }, "2026-04", "2027-03")).toEqual(["2026-12", "2027-03"]);
  });
  it("month by month: named lenders, every-month interest and EMIs apart, with the date paid", () => {
    const rows = interestDue(
      [
        debt({ id: "y", name: "Yearly", amount: 100000, rate: 0.12, frequency: "Yearly", dueMonth: 8, dueDay: 20 }),
        debt({ id: "q", name: "Quarterly", amount: 100000, rate: 0.12, frequency: "Quarterly", dueMonth: 8, dueDay: 3 }),
        debt({ id: "m", name: "Monthly", amount: 100000, rate: 0.12, frequency: "Monthly" }),
        debt({ id: "e", name: "Emi", kind: "EMI loan", amount: 100000, emi: 5000, frequency: "EMI" }),
        debt({ id: "z", name: "Nothing left", amount: 0, frequency: "Monthly" }),
      ],
      [txn({ date: "2026-08-01", type: "Interest", amount: 1000, debtId: "m" }), txn({ date: "2026-08-18", type: "Interest", amount: 5000, debtId: "y" })],
      { from: "2026-08", to: "2026-09", today: "2026-08-25" },
    );
    const [aug, sep] = dueByMonth(rows, ["2026-08", "2026-09"]);
    expect(aug.named.map((l) => [l.name, l.due, l.paid, l.status, l.paidOn])).toEqual([
      ["Quarterly", 3000, 0, "late", null],
      ["Yearly", 12000, 5000, "part", "2026-08-18"],
    ]);
    expect(aug.monthly.map((l) => [l.name, l.paidOn])).toEqual([["Monthly", "2026-08-01"]]);
    expect(aug.emis.map((l) => l.name)).toEqual(["Emi"]);
    expect([aug.due, aug.paid]).toEqual([21000, 6000]);
    expect([aug.due, sep.due]).toEqual(["2026-08", "2026-09"].map((m) => dueTotalsByMonth(rows).get(m)!.due));
    expect([sep.named.length, sep.due]).toEqual([0, 6000]);
  });
  it("bank interest: any payment in the month pays that month, even if below the estimate", () => {
    const d = debt({ id: "od", kind: "Overdraft", amount: 17300000, rate: 0.0935, frequency: "Monthly" });
    const t = [txn({ date: "2026-08-31", type: "Interest", amount: 86559, debtId: "od" })];
    const [r] = interestDue([d], t, { from: "2026-08", to: "2026-09", today: "2026-10-05" });
    expect(r.periods.map((p) => [p.status, p.paid])).toEqual([
      ["paid", 86559],
      ["late", 0],
    ]);
    // the real figure replaces the estimate
    expect(r.periods.map((p) => [p.source, p.due])).toEqual([
      ["log", 86559],
      ["estimate", 134796],
    ]);
  });
});

describe("payoff plan", () => {
  it("costliest loan first; freed interest goes to the next", () => {
    const res = simulatePayoff(
      [
        { id: "cheap", name: "Cheap", kind: "Private loan", balance: 100000, rate: 0.12, emi: null },
        { id: "dear", name: "Dear", kind: "Private loan", balance: 100000, rate: 0.18, emi: null },
      ],
      30000,
    );
    expect(res.minimum).toBeCloseTo(2500, 6);
    const when = new Map(res.cleared.map((c) => [c.id, c.month]));
    expect(when.get("dear")!).toBeLessThan(when.get("cheap")!);
    expect(res.months).toBe(when.get("cheap"));
    expect(res.months).toBe(7); // 2 lakh + about 7k interest at 30k a month
    expect(res.totalInterest).toBeGreaterThan(0);
  });
  it("money lent out that covers a loan is taken off it; other lent money is ignored", () => {
    const rows = computeDebts(
      [
        debt({ id: "upender", amount: 600000 }),
        debt({ id: "od", amount: 1000000, kind: "Overdraft" }),
        debt({ id: "mama", amount: 600000, kind: "Lent out", coversId: "upender" }),
        debt({ id: "sid", amount: 500000, kind: "Lent out", coversId: "od" }),
        debt({ id: "loose", amount: 100000, kind: "Lent out" }),
        debt({ id: "back", amount: 100000, kind: "Lent out", coversId: "od", status: "Cleared" }),
      ],
      [txn({ date: "2026-12-01", type: "Principal", amount: 200000, debtId: "sid" })], // 2 lakh of it came back
    );
    const r = payoffInput(rows, true);
    expect(r.debts.map((d) => [d.id, d.balance])).toEqual([["od", 700000]]);
    expect(r.covered).toEqual([
      { lent: "mama", loan: "upender", amount: 600000 },
      { lent: "sid", loan: "od", amount: 300000 },
    ]);
    expect(payoffInput(rows, false)).toEqual({ debts: [], covered: [{ lent: "mama", loan: "upender", amount: 600000 }] });
    expect(debtTotals(rows).owed).toBe(1600000); // still owed in full on the Debts list
  });
  it("not enough money to cover the interest: never clears", () => {
    const res = simulatePayoff([{ id: "a", name: "A", kind: "Overdraft", balance: 1000000, rate: 0.12, emi: null }], 5000);
    expect(res.surplus).toBe(-5000);
    expect(res.months).toBeNull();
  });
});

describe("Debts workbook import", () => {
  const names = new Set(["SBI Bank (Anandhi)", "Anandhi ECLGS", "CH Venkateshwarlu", "K. Venkateshwarlu", "V Satish", "HDFC Credila Edu Loan"]);
  it("tells which loan a payment comment means", () => {
    expect(matchPayee("SBI Anandi Interest March", names)).toBe("SBI Bank (Anandhi)");
    expect(matchPayee("ANANDI    ECLGS", names)).toBe("Anandhi ECLGS");
    expect(matchPayee("ch venkateswarlu", names)).toBe("CH Venkateshwarlu");
    expect(matchPayee("K VENKATESWARLU", names)).toBe("K. Venkateshwarlu");
    expect(matchPayee("pallavi traders  of 1st may", names)).toBe("V Satish");
    expect(matchPayee("Education Loan ", names)).toBe("HDFC Credila Edu Loan");
    expect(matchPayee("Processing", names)).toBeNull();
  });
  const file = process.env.DEBTS_XLSX ?? "Debts.xlsx";
  it.skipIf(!existsSync(file))("matches the workbook's totals and money in hand", async () => {
    const { debts, txns, workbookBalance } = await readDebtsWorkbook(file, []);
    const t = debtTotals(computeDebts(debts, txns));
    expect(Math.round(t.owed)).toBe(49626372);
    expect(Math.round(t.yearlyInterest)).toBe(5497412);
    const l = fundLedger(txns);
    expect(Math.round(l[l.length - 1].balance)).toBe(Math.round(workbookBalance!));
  });
});

describe("EMIs", () => {
  const emi = debt({ id: "e", name: "ICICI Personal Loan (Venny)", kind: "EMI loan", frequency: "EMI", amount: 500000, emi: 14000, rate: 0.12 });
  const log = [
    txn({ date: "2026-10-11", type: "Interest", amount: 31000, debtId: "e", person: "Sunny" }),
    txn({ date: "2026-12-11", type: "Interest", amount: 28000, debtId: "e", person: "Sunny" }),
  ];
  it("pays only its own month: a bigger EMI in the past does not pay the coming ones", () => {
    const [r] = interestDue([emi], log, { from: "2026-10", to: "2027-01", today: "2026-12-28" });
    expect(r.periods.map((p) => [p.due, p.paid, p.status])).toEqual([
      [31000, 31000, "paid"],
      [14000, 0, "unlogged"],
      [28000, 28000, "paid"],
      [14000, 0, "upcoming"],
    ]);
  });
  it("lists the months with nothing logged, on the usual day", () => {
    expect(emisToLog([emi], log, { from: "2026-10", today: "2026-12-28" })).toEqual([
      { debtId: "e", name: emi.name, month: "2026-11", amount: 14000, date: "2026-11-11", person: "Sunny" },
    ]);
    const bare = emisToLog([emi], [], { from: "2026-12", today: "2026-12-28" });
    expect(bare).toMatchObject([{ person: "Venny", date: "2026-12-28" }]);
  });
  it("splits this month's EMI; a past month is all interest; never more principal than is owed", () => {
    expect(splitEmi(14000, 500000, 0.12, false)).toEqual({ interest: 5000, principal: 9000 });
    expect(splitEmi(14000, 500000, 0.12, true)).toEqual({ interest: 14000, principal: 0 });
    expect(splitEmi(14000, 1000, 0.12, false)).toEqual({ interest: 13000, principal: 1000 });
  });
});

describe("overdrafts", () => {
  const od = debt({ id: "od", kind: "Overdraft", amount: 12200000, accountId: "bank" });
  const bal = (n: number) => (id: string) => (id === "bank" ? n : undefined);
  const owed = (d: DebtRec, n: number, log: DebtTxnRec[] = []) => computeDebts(overdraftsFromBooks([d], log, bal(n)), log)[0].remaining;
  it("a linked overdraft owes its Daybook balance, not the typed figure", () => {
    expect(owed(od, -11245018.6)).toBe(11245018.6);
    expect(owed(od, -500000, [txn({ date: "2026-12-01", type: "Principal", amount: 100000, debtId: "od" })])).toBe(500000);
  });
  it("in credit owes nothing; not linked, or another kind of loan, keeps the typed figure", () => {
    expect(owed(od, 5000)).toBe(0);
    expect(owed({ ...od, accountId: null }, -1)).toBe(12200000);
    expect(owed({ ...od, kind: "Bank loan" }, -1)).toBe(12200000);
  });
});
