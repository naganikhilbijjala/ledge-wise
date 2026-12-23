import { loadIndex } from "@/lib/books/load";
import { computeStock } from "@/lib/books/engine";
import { ProcessingSheet, type BatchRow } from "./processing-sheet";

export default async function ProcessingPage() {
  const ix = await loadIndex();
  const st = computeStock(ix);
  const rows: BatchRow[] = st.batches.map((b) => ({
    key: b.batch.id,
    id: b.batch.id,
    batchNo: b.batch.batchNo,
    date: b.batch.date,
    millId: b.batch.millId,
    inputCommodityId: b.batch.inputCommodityId,
    inputQty: b.batch.inputQty,
    outputCommodityId: b.batch.outputCommodityId,
    outputQty: b.batch.outputQty,
    notes: b.batch.notes,
    inputCost: b.inputCost,
    processingCost: b.processingCost,
    totalCost: b.totalCost,
    costPerUnit: b.costPerUnit,
  }));
  return (
    <ProcessingSheet
      rows={rows}
      accounts={ix.books.accounts.filter((a) => a.isActive).map((a) => ({ id: a.id, name: a.name, group: a.group }))}
      commodities={ix.books.commodities.map((c) => ({ id: c.id, name: c.name, unit: c.unit }))}
    />
  );
}
