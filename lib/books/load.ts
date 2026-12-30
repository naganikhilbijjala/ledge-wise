import { cache } from "react";
import prisma from "@/lib/prisma";
import { SETTING_GST_ACCOUNT } from "./constants";
import { toISO } from "./dates";
import { indexBooks, type BookIndex, type Books } from "./engine";

const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Load the whole book from the database as plain data for the engine. */
export async function loadBooks(): Promise<Books> {
  const [accounts, types, commodities, entries, batches, gst] = await Promise.all([
    prisma.account.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.txnType.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.commodity.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.entry.findMany({ orderBy: [{ date: "asc" }, { voucherNo: "asc" }] }),
    prisma.batch.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    prisma.setting.findUnique({ where: { key: SETTING_GST_ACCOUNT } }),
  ]);
  return {
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      group: a.group,
      opening: n(a.openingBalance),
      creditDays: a.creditDays,
      phone: a.phone,
      notes: a.notes,
      interestRate: nn(a.interestRate),
      debtsSheetBalance: nn(a.debtsSheetBalance),
      isFinanceCost: a.isFinanceCost,
      isActive: a.isActive,
      sortOrder: a.sortOrder,
    })),
    types: types.map((t) => ({
      id: t.id,
      name: t.name,
      fromGroups: t.fromGroups,
      toGroups: t.toGroups,
      needsQty: t.needsQty,
      needsBill: t.needsBill,
      needsBatch: t.needsBatch,
      needsParty: t.needsParty,
      needsNarration: t.needsNarration,
      vchSeries: t.vchSeries,
      isActive: t.isActive,
      sortOrder: t.sortOrder,
    })),
    commodities: commodities.map((c) => ({
      id: c.id,
      name: c.name,
      unit: c.unit,
      openingQty: n(c.openingQty),
      openingRate: n(c.openingRate),
      otherLoss: n(c.otherLoss),
      sortOrder: c.sortOrder,
    })),
    entries: entries.map((e) => ({
      id: e.id,
      voucherNo: e.voucherNo,
      vchSeries: e.vchSeries,
      vchYear: e.vchYear,
      vchNo: e.vchNo,
      date: toISO(e.date),
      typeId: e.typeId,
      fromId: e.fromId,
      toId: e.toId,
      amount: n(e.amount),
      gstRate: nn(e.gstRate),
      gstOverride: nn(e.gstOverride),
      billNo: e.billNo,
      partyId: e.partyId,
      commodityId: e.commodityId,
      qty: nn(e.qty),
      narration: e.narration,
      entered: toISO(e.createdAt),
    })),
    batches: batches.map((b) => ({
      id: b.id,
      batchNo: b.batchNo,
      date: b.date ? toISO(b.date) : null,
      millId: b.millId,
      inputCommodityId: b.inputCommodityId,
      inputQty: n(b.inputQty),
      outputCommodityId: b.outputCommodityId,
      outputQty: nn(b.outputQty),
      notes: b.notes,
      sortOrder: b.sortOrder,
      entered: toISO(b.createdAt),
    })),
    gstAccountId: gst?.value ?? null,
  };
}

/** Read once per page, however many parts of it ask. */
export const loadIndex = cache(async (): Promise<BookIndex> => indexBooks(await loadBooks()));
