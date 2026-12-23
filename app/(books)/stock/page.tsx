import { loadIndex } from "@/lib/books/load";
import { computeStock } from "@/lib/books/engine";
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
  return <StockSheet rows={rows} totalValue={st.totalValue} />;
}
