/**
 * Milling loss on the Processing sheet: what each kind of processing usually loses, and which
 * batches lost clearly more. "Usual" is the middle batch (median), so one bad batch does not move
 * it. It cannot see a loss that happens in EVERY batch - that has become the usual.
 */
export interface LossBatch {
  inputCommodityId: string | null;
  inputQty: number | null;
  outputCommodityId: string | null;
  outputQty: number | null;
}

/** Fewer finished batches than this: too few to say what is usual. */
export const MIN_BATCHES = 4;
/** With too few to compare, only a loss above this is flagged. */
export const VERY_HIGH_LOSS = 0.25;

/** "fingers>powder": batches are only compared with the same kind of processing. */
export const pairOf = (b: LossBatch) => (b.inputCommodityId && b.outputCommodityId ? `${b.inputCommodityId}>${b.outputCommodityId}` : "");

/** Share lost (0.08 = 8%), or null while at the mill. */
export const lossPctOf = (b: LossBatch) => (b.outputQty === null || !b.inputQty ? null : (b.inputQty - b.outputQty) / b.inputQty);

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Usual loss of each kind of processing that has enough finished batches. */
export function usualLosses(batches: LossBatch[]): Map<string, number> {
  const by = new Map<string, number[]>();
  for (const b of batches) {
    const p = lossPctOf(b);
    const k = pairOf(b);
    if (p !== null && k) by.set(k, [...(by.get(k) ?? []), p]);
  }
  return new Map([...by].filter(([, v]) => v.length >= MIN_BATCHES).map(([k, v]) => [k, median(v)]));
}

export interface LossCheck {
  state: "none" | "ok" | "few" | "high" | "gain";
  /** Quantity lost beyond the usual (high only). */
  extraQty: number;
}

/** `points`: how far above the usual loss is still fine (0.02 = 2 percentage points). */
export function checkLoss(b: LossBatch, usual: Map<string, number>, points: number): LossCheck {
  const p = lossPctOf(b);
  if (p === null) return { state: "none", extraQty: 0 };
  if (p < -1e-9) return { state: "gain", extraQty: 0 };
  const u = usual.get(pairOf(b));
  if (u === undefined) return { state: p > VERY_HIGH_LOSS ? "high" : "few", extraQty: 0 };
  return p > u + points + 1e-9 ? { state: "high", extraQty: (p - u) * b.inputQty! } : { state: "ok", extraQty: 0 };
}

export interface LossSummary {
  pair: string;
  batches: number;
  inputQty: number;
  outputQty: number;
  /** Total lost ÷ total input. */
  lossPct: number;
  highest: number;
  usual: number | null;
  flagged: number;
  extraQty: number;
}

/** One line per kind of processing, finished batches only, most batches first. */
export function lossSummary(batches: LossBatch[], usual: Map<string, number>, points: number): LossSummary[] {
  const by = new Map<string, LossSummary>();
  for (const b of batches) {
    const p = lossPctOf(b);
    const pair = pairOf(b);
    if (p === null || !pair) continue;
    const s = by.get(pair) ?? { pair, batches: 0, inputQty: 0, outputQty: 0, lossPct: 0, highest: p, usual: usual.get(pair) ?? null, flagged: 0, extraQty: 0 };
    const c = checkLoss(b, usual, points);
    s.batches++;
    s.inputQty += b.inputQty!;
    s.outputQty += b.outputQty!;
    s.lossPct = (s.inputQty - s.outputQty) / s.inputQty;
    s.highest = Math.max(s.highest, p);
    if (c.state === "high" || c.state === "gain") s.flagged++;
    s.extraQty += c.extraQty;
    by.set(pair, s);
  }
  return [...by.values()].sort((a, b) => b.batches - a.batches);
}

/** Two steps in a row (fingers > polish > powder): the loss from start to finish. */
export function twoStepLosses(rows: LossSummary[]): { ids: [string, string, string]; lossPct: number }[] {
  return rows.flatMap((a) => {
    const [from, mid] = a.pair.split(">");
    return rows
      .filter((b) => b.pair.startsWith(`${mid}>`) && b.pair !== `${mid}>${from}`)
      .map((b) => ({ ids: [from, mid, b.pair.split(">")[1]] as [string, string, string], lossPct: 1 - (1 - a.lossPct) * (1 - b.lossPct) }));
  });
}
