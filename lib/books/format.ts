const money = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const qtyFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** 1234567.5 -> "12,34,567.50" ; blank for null/undefined. */
export function fmtMoney(n: number | null | undefined, opts: { blankZero?: boolean; decimals?: 0 | 2 } = {}): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "";
  if (opts.blankZero && Math.abs(n) < 0.005) return "";
  return (opts.decimals === 0 ? money0 : money).format(round2(n));
}

export function fmtQty(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n) || n === 0) return "";
  return qtyFmt.format(n);
}

/** Signed balance -> "1,23,456.00 Dr" / "Cr" / "-" */
export function fmtDrCr(n: number): string {
  const r = round2(n);
  if (r === 0) return "-";
  return `${fmtMoney(Math.abs(r))} ${r > 0 ? "Dr" : "Cr"}`;
}

export function fmtPct(n: number | null | undefined, decimals = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  return `${(n * 100).toFixed(decimals)}%`;
}

/** 4774645 -> "47.75 L"; 12345678 -> "1.23 Cr" */
export function fmtLakh(n: number): string {
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${sign}${(a / 1e5).toFixed(2)} L`;
  return `${sign}${money0.format(a)}`;
}

/** Parse a number typed by a person: "1,23,456.50" -> 123456.5. Returns null for blank, NaN for junk. */
export function parseUserNumber(input: string): number | null {
  const s = input.trim().replace(/[,\s₹]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

// ---- for formula-bar text ("Opening 158.73 + Bought 411.2 = 569.93"): zero shows as 0, never blank
/** quantity */
export const fq = (n: number | null | undefined) => (n ? qtyFmt.format(n) : "0");
/** whole rupees */
export const fm = (n: number | null | undefined) => money0.format(round2(n ?? 0));
/** rupees with paise */
export const fm2 = (n: number | null | undefined) => money.format(round2(n ?? 0));
