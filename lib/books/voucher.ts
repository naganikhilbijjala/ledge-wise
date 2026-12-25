/**
 * Voucher numbers, like Tally: sales, purchases and everything else are each numbered 1, 2, 3...
 * and start again every 1 April. Which series a type uses is set on the Rules page.
 *
 * `voucherNo` (one running number for all entries) stays as the entry's permanent internal number:
 * it keeps entries of one day in order. People only see the series number.
 */
export const VCH_SERIES = [
  { value: "S", label: "Sale (S-)" },
  { value: "P", label: "Purchase (P-)" },
  { value: "V", label: "Others (V-)" },
] as const;

export const OTHER_SERIES = "V";
export const isSeries = (s: unknown): s is string => VCH_SERIES.some((x) => x.value === s);

export interface VchNumber {
  vchSeries: string | null;
  /** Year the financial year starts in: 2026 = April 2026 to March 2027. */
  vchYear: number | null;
  vchNo: number | null;
}

/** "2027-03-31" -> 2026, "2027-04-01" -> 2027 */
export function financialYear(iso: string): number {
  const y = Number(iso.slice(0, 4));
  return Number(iso.slice(5, 7)) >= 4 ? y : y - 1;
}

/** "S-0012". Falls back to the internal number ("#655") for a record that has no series number. */
export function vchLabel(e: { vchSeries?: string | null; vchNo?: number | null; voucherNo?: number | null }): string {
  if (e.vchSeries && e.vchNo) return `${e.vchSeries}-${String(e.vchNo).padStart(4, "0")}`;
  return e.voucherNo ? `#${e.voucherNo}` : "";
}

/** An entry keeps its number unless it moved to another financial year, or to a type of another series. */
export function keepsNumber(before: VchNumber & { typeId: string }, typeId: string, series: string, year: number): boolean {
  return !!before.vchNo && before.vchYear === year && (before.typeId === typeId || before.vchSeries === series);
}

export const counterKey = (series: string, year: number) => `${series}-${year}`;

/** Number a whole book from 1, oldest first (used by the workbook import). Also returns the last number of each series. */
export function numberAll<E extends { date: string; voucherNo: number; typeId: string }>(
  entries: E[],
  seriesOf: (typeId: string) => string,
): { entries: (E & { vchSeries: string; vchYear: number; vchNo: number })[]; last: Map<string, number> } {
  const last = new Map<string, number>();
  const out = [...entries]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.voucherNo - b.voucherNo))
    .map((e) => {
      const vchSeries = seriesOf(e.typeId);
      const vchYear = financialYear(e.date);
      const vchNo = (last.get(counterKey(vchSeries, vchYear)) ?? 0) + 1;
      last.set(counterKey(vchSeries, vchYear), vchNo);
      return { ...e, vchSeries, vchYear, vchNo };
    });
  return { entries: out, last };
}
