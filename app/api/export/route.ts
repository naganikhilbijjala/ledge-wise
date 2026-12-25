import { vchLabel } from "@/lib/books/voucher";
import ExcelJS from "exceljs";
import { getServerSession } from "next-auth";
import { authOptions, liveUser } from "@/lib/auth";
import { loadIndex } from "@/lib/books/load";
import { computeBalances, computeReceivables, computeStock, gstOf } from "@/lib/books/engine";
import { balanceMeaning } from "@/lib/books/constants";
import { monthKey, todayIST } from "@/lib/books/dates";

export const dynamic = "force-dynamic";

/** Download the books as an Excel workbook (values, not formulas) - a backup anyone can open. */
export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  if (!(await liveUser(session?.user?.id))) return new Response("Please sign in", { status: 401 });
  const month = new URL(req.url).searchParams.get("month");
  const ix = await loadIndex();
  const today = todayIST();
  const name = (id: string | null) => (id ? ix.account.get(id)?.name ?? "" : "");
  const d = (iso: string | null) => (iso ? new Date(iso + "T00:00:00Z") : null);

  const wb = new ExcelJS.Workbook();
  wb.creator = "LedgeWise";
  const sheet = (title: string, cols: [string, number, string?][]) => {
    const ws = wb.addWorksheet(title, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = cols.map(([header, width, numFmt]) => ({ header, width, style: numFmt ? { numFmt } : {} }));
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } };
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    return ws;
  };
  const M = "#,##0.00";
  const D = "dd-mm-yyyy";

  const day = sheet("Daybook", [
    ["Date", 12, D], ["Voucher No", 10], ["Transaction Type", 24], ["FROM account", 28], ["TO account", 28], ["Amount (Rs)", 14, M],
    ["GST %", 7], ["GST (Rs)", 11, M], ["Total with GST", 14, M], ["Bill / Batch No", 12], ["Party", 20], ["Commodity", 18],
    ["Quantity", 10], ["Unit", 8], ["Rate per unit", 12, M], ["Narration", 40],
  ]);
  for (const e of ix.entries) {
    if (month && month !== "all" && monthKey(e.date) !== month) continue;
    const g = gstOf(e);
    const c = e.commodityId ? ix.commodity.get(e.commodityId) : undefined;
    day.addRow([
      d(e.date), vchLabel(e), ix.type.get(e.typeId)?.name, name(e.fromId), name(e.toId), e.amount,
      e.gstRate, g || null, g ? e.amount + g : null, e.billNo, name(e.partyId), c?.name, e.qty, e.qty ? c?.unit : null,
      e.qty ? e.amount / e.qty : null, e.narration,
    ]);
  }

  const mas = sheet("Masters", [
    ["Account Name", 32], ["Group", 18], ["Opening Balance", 15, M], ["Opening Dr / Cr", 8], ["Credit Days", 8], ["Phone", 14],
    ["Notes", 40], ["Interest rate % per year", 10, "0.00%"], ["Debts sheet", 14, M], ["Finance cost", 8], ["Active", 8],
  ]);
  for (const a of ix.books.accounts)
    mas.addRow([a.name, a.group, Math.abs(a.opening) || null, a.opening ? (a.opening < 0 ? "Cr" : "Dr") : null, a.creditDays, a.phone, a.notes,
      a.interestRate, a.debtsSheetBalance, a.isFinanceCost ? "Yes" : null, a.isActive ? "Yes" : "No"]);

  const bal = sheet("Balances", [["Account", 32], ["Group", 18], ["Opening", 15, M], ["Total Debit (In)", 15, M], ["Total Credit (Out)", 15, M], ["Net Balance", 15, M], ["Dr / Cr", 7], ["What this means", 34], ["Yearly interest", 14, M]]);
  for (const r of computeBalances(ix).values())
    bal.addRow([r.account.name, r.account.group, r.opening, r.dr, r.cr, Math.abs(r.balance), r.balance > 0 ? "Dr" : r.balance < 0 ? "Cr" : "-",
      balanceMeaning(r.account.group, r.balance, r.account.id === ix.books.gstAccountId), r.yearlyInterest || null]);

  const st = computeStock(ix);
  const stock = sheet("Stock", [
    ["Commodity", 20], ["Unit", 9], ["Opening Qty", 11], ["Opening Cost Rate", 12, M], ["Bought", 10], ["Purchase Value", 14, M],
    ["Produced", 10], ["Sold", 10], ["Sale Value", 14, M], ["Used in Processing", 12], ["Other Loss", 10], ["CLOSING STOCK", 12],
    ["Valuation Rate", 12, M], ["STOCK VALUE", 14, M],
  ]);
  for (const r of st.rows)
    stock.addRow([r.commodity.name, r.commodity.unit, r.commodity.openingQty, r.commodity.openingRate, r.bought, r.purchaseValue, r.produced,
      r.sold, r.saleValue, r.usedInProcessing, r.commodity.otherLoss, r.closing, r.valuationRate, r.value]);

  const proc = sheet("Processing", [
    ["Batch No", 10], ["Date", 12, D], ["Mill / Processor", 22], ["INPUT commodity", 18], ["Input Qty", 10], ["OUTPUT commodity", 18],
    ["Output Qty", 10], ["Loss Qty", 9], ["Cost of input", 14, M], ["Processing cost", 14, M], ["TOTAL BATCH COST", 14, M], ["Cost per unit", 12, M], ["Notes", 30],
  ]);
  for (const b of st.batches)
    proc.addRow([b.batch.batchNo, d(b.batch.date), name(b.batch.millId), ix.commodity.get(b.batch.inputCommodityId)?.name, b.batch.inputQty,
      b.batch.outputCommodityId ? ix.commodity.get(b.batch.outputCommodityId)?.name : null, b.batch.outputQty, b.lossQty, b.inputCost,
      b.processingCost, b.totalCost, b.costPerUnit, b.batch.notes]);

  const rec = sheet("Receivables", [
    ["Bill / Ref No", 12], ["Bill Date", 12, D], ["Customer", 28], ["Bill Amount", 14, M], ["Received", 14, M], ["Balance Due", 14, M],
    ["Due Date", 12, D], ["Days Overdue", 10], ["Status", 10], ["Days to Collect", 10],
  ]);
  for (const b of computeReceivables(ix, today))
    rec.addRow([b.billNo, d(b.date), b.customer.name, b.amount, b.received, b.balance, d(b.dueDate), b.daysOverdue || null, b.status, b.daysToCollect]);

  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Turmeric Books ${today}${month && month !== "all" ? ` (${month})` : ""}.xlsx"`,
    },
  });
}
