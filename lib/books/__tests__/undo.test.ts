import { describe, expect, it } from "vitest";
import { describe as name, sameSnap, toSnap } from "../undo";

describe("undo helpers", () => {
  it("ignores timestamps and who saved when comparing records", () => {
    const a = { id: "1", name: "Ravi", phone: null, updatedAt: "2026-01-01", updatedById: "u1" };
    const b = { id: "1", name: "Ravi", updatedAt: "2026-02-01", updatedById: "u2" };
    expect(sameSnap(a, b)).toBe(true);
    expect(sameSnap(a, { ...b, name: "Ravi K" })).toBe(false);
  });
  it("a copy saved before a column was added still counts as the same", () => {
    expect(sameSnap({ id: "1", amount: "5" }, { id: "1", amount: "5", vchSeries: "S", vchYear: 2026, vchNo: 3 })).toBe(true);
    expect(sameSnap({ id: "1", vchNo: 2 }, { id: "1", vchNo: 3 })).toBe(false);
  });
  it("treats 'did not exist' as its own state", () => {
    expect(sameSnap(null, null)).toBe(true);
    expect(sameSnap(null, { id: "1" })).toBe(false);
  });
  it("stores records as plain JSON (dates as text)", () => {
    expect(toSnap({ d: new Date("2026-04-01T00:00:00Z") })).toEqual({ d: "2026-04-01T00:00:00.000Z" });
  });
  it("names records for the history", () => {
    expect(name("entry", { voucherNo: 655, vchSeries: "S", vchNo: 12 }, "x")).toBe("S-0012");
    expect(name("account", { name: "Cash" }, "x")).toBe("account Cash");
  });
});
