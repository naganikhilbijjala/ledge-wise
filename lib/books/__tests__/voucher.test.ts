import { describe, expect, it } from "vitest";
import { financialYear, keepsNumber, numberAll, vchLabel } from "../voucher";

describe("voucher numbers", () => {
  it("the financial year turns on 1 April", () => {
    expect(financialYear("2027-03-31")).toBe(2026);
    expect(financialYear("2027-04-01")).toBe(2027);
    expect(financialYear("2027-01-01")).toBe(2026);
  });
  it("shows the series number, or the internal one when there is none", () => {
    expect(vchLabel({ vchSeries: "S", vchNo: 12, voucherNo: 655 })).toBe("S-0012");
    expect(vchLabel({ vchSeries: null, vchNo: null, voucherNo: 655 })).toBe("#655");
    expect(vchLabel({ voucherNo: null })).toBe("");
  });
  it("numbers each series on its own, by date, from 1 every April", () => {
    const e = (voucherNo: number, date: string, typeId: string) => ({ voucherNo, date, typeId });
    const { entries, last } = numberAll(
      [e(1, "2026-08-05", "S"), e(2, "2026-08-01", "S"), e(3, "2026-08-01", "V"), e(4, "2026-08-05", "P"), e(5, "2027-04-01", "S")],
      (t) => t,
    );
    expect(Object.fromEntries(entries.map((x) => [x.voucherNo, vchLabel(x)]))).toEqual({ 1: "S-0002", 2: "S-0001", 3: "V-0001", 4: "P-0001", 5: "S-0001" });
    expect(Object.fromEntries(last)).toEqual({ "S-2026": 2, "V-2026": 1, "P-2026": 1, "S-2027": 1 });
  });
  it("an edit keeps the number unless the series or the year changes", () => {
    const was = { typeId: "cash", vchSeries: "S", vchYear: 2026, vchNo: 4 };
    expect(keepsNumber(was, "cash", "S", 2026)).toBe(true);
    expect(keepsNumber(was, "credit", "S", 2026)).toBe(true);
    expect(keepsNumber(was, "cash", "V", 2026)).toBe(true); // the rule changed later: old entries keep theirs
    expect(keepsNumber(was, "other", "V", 2026)).toBe(false);
    expect(keepsNumber(was, "cash", "S", 2027)).toBe(false);
    expect(keepsNumber({ ...was, vchNo: null }, "cash", "S", 2026)).toBe(false);
  });
});
