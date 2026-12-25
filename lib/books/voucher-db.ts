import type { Prisma } from "@prisma/client";
import { toISO } from "./dates";
import { counterKey, financialYear, keepsNumber, type VchNumber } from "./voucher";

/**
 * The number an entry should carry. Takes the next one from the series' counter when it needs a new
 * number. Counters only go up, so the number of a deleted entry is never given to another one
 * (and Ctrl+Z can always bring the deleted entry back with its own number).
 */
export async function numberFor(
  tx: Prisma.TransactionClient,
  typeId: string,
  date: string,
  before?: (VchNumber & { typeId: string }) | null,
): Promise<{ vchSeries: string; vchYear: number; vchNo: number }> {
  const { vchSeries } = await tx.txnType.findUniqueOrThrow({ where: { id: typeId }, select: { vchSeries: true } });
  const vchYear = financialYear(date);
  if (before && keepsNumber(before, typeId, vchSeries, vchYear)) {
    return { vchSeries: before.vchSeries ?? vchSeries, vchYear, vchNo: before.vchNo! };
  }
  const c = await tx.voucherCounter.upsert({
    where: { key: counterKey(vchSeries, vchYear) },
    create: { key: counterKey(vchSeries, vchYear), last: 1 },
    update: { last: { increment: 1 } },
  });
  return { vchSeries, vchYear, vchNo: c.last };
}

/** After an undo from before series numbers existed: make sure the entry has a number that fits it. */
export async function fixNumber(tx: Prisma.TransactionClient, id: string) {
  const e = await tx.entry.findUniqueOrThrow({ where: { id }, include: { type: { select: { vchSeries: true } } } });
  const fits = e.vchNo && e.vchSeries === e.type.vchSeries && e.vchYear === financialYear(toISO(e.date));
  if (!fits) await tx.entry.update({ where: { id }, data: await numberFor(tx, e.typeId, toISO(e.date)) });
}
