import { describe, expect, it } from "vitest";
import { applyType, fromChoices, setFrom, toChoices, type Acc } from "../../../app/(books)/daybook/entry-logic";
import { applyView, sortKeyOf } from "../../../components/grid/column-menu";
import type { BookType } from "../engine";

const acc = (id: string, group: string): Acc => ({ id, name: id, group, isActive: true, creditDays: null });
const accounts = [acc("cash", "Cash"), acc("sbi", "Bank"), acc("icici", "Bank"), acc("sale", "Income"), acc("ravi", "Customer"), acc("mill", "Expense")];
const type = (id: string, fromGroups: string[], toGroups: string[], extra: Partial<BookType> = {}): BookType =>
  ({ id, name: id, fromGroups, toGroups, needsQty: false, needsBill: false, needsBatch: false, needsParty: false, needsNarration: false, vchSeries: "V", isActive: true, sortOrder: 0, ...extra }) as BookType;
const types = new Map([
  ["cashSale", type("cashSale", ["Income"], ["Cash", "Bank"])],
  ["deposit", type("deposit", ["Cash"], ["Bank"])],
  ["contra", type("contra", ["Bank"], ["Bank"])],
]);
const blank = { typeId: null, fromId: null, toId: null, partyId: null };

describe("cascading Daybook dropdowns", () => {
  it("FROM lists only the groups the type allows", () => {
    expect(fromChoices(accounts, types.get("cashSale"), blank).map((c) => c.value)).toEqual(["sale"]);
    expect(toChoices(accounts, types.get("cashSale"), blank).map((c) => c.value)).toEqual(["cash", "sbi", "icici"]);
  });
  it("TO never offers the FROM account", () => {
    const r = { ...blank, typeId: "contra", fromId: "sbi" };
    expect(toChoices(accounts, types.get("contra"), r).map((c) => c.value)).toEqual(["icici"]);
  });
  it("no type = every account", () => {
    expect(fromChoices(accounts, undefined, blank)).toHaveLength(accounts.length);
  });
  it("keeps an old not-allowed account visible, flagged", () => {
    const c = fromChoices(accounts, types.get("deposit"), { ...blank, fromId: "ravi" });
    expect(c[0]).toMatchObject({ value: "ravi", section: "Current (not allowed by the rule)" });
  });
  it("changing type drops accounts the new rule does not allow and fills the only choice", () => {
    const r = applyType({ ...blank, typeId: "cashSale", fromId: "sale", toId: "cash" }, "deposit", accounts, types, {});
    expect(r).toMatchObject({ typeId: "deposit", fromId: "cash", toId: null });
  });
  it("uses the usual account for a type when it fits", () => {
    const r = applyType(blank, "cashSale", accounts, types, { cashSale: { fromId: "sale", toId: "cash" } });
    expect(r).toMatchObject({ fromId: "sale", toId: "cash" });
  });
  it("picking FROM = TO clears TO", () => {
    expect(setFrom({ ...blank, toId: "sbi" }, "sbi")).toMatchObject({ fromId: "sbi", toId: null });
  });
});

describe("table sort / filter", () => {
  const rows = [
    { name: "B", amt: "1,20,000.00 Dr", date: "05/12/2026" },
    { name: "a", amt: "500.00 Cr", date: "01/11/2026" },
    { name: "C", amt: "", date: "10/01/2027" },
    { name: "d", amt: "9,000.00 Dr", date: "" },
  ];
  const text = (i: number, k: string) => rows[i][k as "name"];
  const key = (i: number, k: string) => sortKeyOf(text(i, k), k === "name" ? "text" : k === "date" ? "date" : "number");
  it("reads Indian money with Dr / Cr and dd/mm/yyyy dates", () => {
    expect(sortKeyOf("1,20,000.00 Dr", "number")).toBe(120000);
    expect(sortKeyOf("500.00 Cr", "number")).toBe(-500);
    expect(sortKeyOf("05/12/2026", "date")).toBe(20261205);
  });
  it("sorts numbers and dates properly, blanks last both ways", () => {
    expect(applyView(4, text, key, { key: "amt", dir: "desc" }, {})).toEqual([0, 3, 1, 2]);
    expect(applyView(4, text, key, { key: "amt", dir: "asc" }, {})).toEqual([1, 3, 0, 2]);
    expect(applyView(4, text, key, { key: "date", dir: "asc" }, {})).toEqual([1, 0, 2, 3]);
    expect(applyView(4, text, key, { key: "name", dir: "asc" }, {})).toEqual([1, 0, 2, 3]);
  });
  it("filters to the ticked values, including (Blanks)", () => {
    expect(applyView(4, text, key, null, { amt: ["(Blanks)", "500.00 Cr"] })).toEqual([1, 2]);
  });
});
