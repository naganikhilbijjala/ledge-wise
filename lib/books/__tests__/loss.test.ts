import { describe, expect, it } from "vitest";
import { checkLoss, lossSummary, twoStepLosses, usualLosses, type LossBatch } from "../loss";

const b = (inputQty: number, outputQty: number | null, i = "F", o = "P"): LossBatch => ({ inputCommodityId: i, inputQty, outputCommodityId: o, outputQty });

describe("milling loss", () => {
  const rows = [b(100, 92), b(100, 91), b(100, 92), b(200, 170), b(50, null), b(100, 98, "F", "Pol"), b(100, 90, "Pol", "P")];
  const usual = usualLosses(rows);

  it("usual = middle batch of the same kind, and only with enough batches", () => {
    expect(usual.get("F>P")).toBeCloseTo(0.085);
    expect(usual.has("F>Pol")).toBe(false);
  });
  it("flags only what is above usual + allowance, with the extra quantity", () => {
    const hi = checkLoss(rows[3], usual, 0.02);
    expect(hi.state).toBe("high");
    expect(hi.extraQty).toBeCloseTo(13);
    expect(checkLoss(rows[1], usual, 0.02).state).toBe("ok");
    expect(checkLoss(rows[3], usual, 0.07).state).toBe("ok");
  });
  it("at the mill, too few to compare, and more out than in", () => {
    expect(checkLoss(rows[4], usual, 0.02).state).toBe("none");
    expect(checkLoss(rows[5], usual, 0.02).state).toBe("few");
    expect(checkLoss(b(100, 60, "F", "Pol"), usual, 0.02).state).toBe("high");
    expect(checkLoss(b(100, 101), usual, 0.02).state).toBe("gain");
  });
  it("totals per kind, weighted by quantity, and both steps together", () => {
    const s = lossSummary(rows, usual, 0.02);
    expect(s[0]).toMatchObject({ pair: "F>P", batches: 4, inputQty: 500, outputQty: 445, flagged: 1 });
    expect(s[0].lossPct).toBeCloseTo(0.11);
    const two = twoStepLosses(s);
    expect(two).toHaveLength(1);
    expect(two[0].ids).toEqual(["F", "Pol", "P"]);
    expect(two[0].lossPct).toBeCloseTo(1 - 0.98 * 0.9);
  });
});
