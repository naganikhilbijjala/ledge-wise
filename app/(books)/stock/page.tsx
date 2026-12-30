import { loadIndex } from "@/lib/books/load";
import { computeStock, computeStockLedger, stockBelowZero } from "@/lib/books/engine";
import { vchLabel } from "@/lib/books/voucher";
import type { StockLedgerView } from "./stock-ledger";
import { StockSheet, type StockGridRow } from "./stock-sheet";

export default async function StockPage() {
  const ix = await loadIndex();
  const st = computeStock(ix);
  const rows: StockGridRow[] = st.rows.map((r) => ({
    key: r.commodity.id,
    id: r.commodity.id,
    name: r.commodity.name,
    unit: r.commodity.unit,
    openingQty: r.commodity.openingQty,
    openingRate: r.commodity.openingRate,
    otherLoss: r.commodity.otherLoss,
    calc: {
      openingValue: r.openingValue,
      bought: r.bought,
      purchaseValue: r.purchaseValue,
      avgPurchaseRate: r.avgPurchaseRate,
      produced: r.produced,
      avgProductionCost: r.avgProductionCost,
      sold: r.sold,
      saleValue: r.saleValue,
      avgSaleRate: r.avgSaleRate,
      usedInProcessing: r.usedInProcessing,
      closing: r.closing,
      valuationRate: r.valuationRate,
      value: r.value,
      marginPerUnit: r.marginPerUnit,
      marginPct: r.marginPct,
    },
  }));
  const name = (id: string | null) => (id ? ix.commodity.get(id)?.name : null) ?? "-";
  const ledgers: StockLedgerView[] = ix.books.commodities.map((c) => {
    const l = computeStockLedger(ix, c.id)!;
    return {
      id: c.id,
      name: c.name,
      unit: c.unit,
      opening: c.openingQty,
      otherLoss: c.otherLoss,
      closing: l.closing,
      below: stockBelowZero(l),
      months: l.months,
      lines: l.lines.map((x) => ({
        key: x.key,
        date: x.date,
        kind: x.kind,
        ref: x.batch ? x.batch.batchNo : x.entry ? vchLabel(x.entry) : "",
        who: x.batch ? (x.kind === "made" ? `From ${name(x.batch.inputCommodityId)}` : `Into ${name(x.batch.outputCommodityId)}`) : x.other?.name ?? "",
        accountId: x.other?.id ?? null,
        in: x.in,
        out: x.out,
        amount: x.amount,
        balance: x.balance,
        note: x.entry?.narration ?? x.batch?.notes ?? "",
      })),
    };
  });
  return <StockSheet rows={rows} totalValue={st.totalValue} ledgers={ledgers} />;
}
