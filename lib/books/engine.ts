/**
 * The books engine: every report the workbook calculated with formulas,
 * calculated here from the stored inputs (Masters, Rules, Daybook, Processing, Stock).
 *
 * Pure functions on plain data. No database, no React, so it runs on the
 * server for reports and in the browser for the live Daybook "Check" column.
 *
 * Sign convention: a balance is positive when Dr (they owe you / you hold it)
 * and negative when Cr (you owe it / it is income).
 */
import { LAST_VOUCHER_BEFORE_NARRATION } from "./constants";
import { addDays, dateWarning, daysBetween, monthEnd, monthRange, monthStart, monthKey } from "./dates";
import { round2 } from "./format";
import type { VchNumber } from "./voucher";

// ---------------------------------------------------------------- types

export interface BookAccount {
  id: string;
  name: string;
  group: string;
  opening: number;
  creditDays: number | null;
  phone: string | null;
  notes: string | null;
  interestRate: number | null;
  debtsSheetBalance: number | null;
  isFinanceCost: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface BookType {
  id: string;
  name: string;
  fromGroups: string[];
  toGroups: string[];
  needsQty: boolean;
  needsBill: boolean;
  needsBatch: boolean;
  needsParty: boolean;
  needsNarration: boolean;
  vchSeries: string;
  isActive: boolean;
  sortOrder: number;
}

export interface BookCommodity {
  id: string;
  name: string;
  unit: string;
  openingQty: number;
  openingRate: number;
  otherLoss: number;
  sortOrder: number;
}

export interface BookEntry extends VchNumber {
  id: string;
  voucherNo: number;
  date: string;
  typeId: string;
  fromId: string;
  toId: string;
  amount: number;
  gstRate: number | null;
  gstOverride: number | null;
  billNo: string | null;
  partyId: string | null;
  commodityId: string | null;
  qty: number | null;
  narration: string | null;
  /** The day it was first saved (left out = not saved yet). */
  entered?: string;
}

export interface BookBatch {
  id: string;
  batchNo: string;
  date: string | null;
  millId: string | null;
  inputCommodityId: string;
  inputQty: number;
  outputCommodityId: string | null;
  outputQty: number | null;
  notes: string | null;
  sortOrder: number;
  /** The day it was first saved (left out = not saved yet). */
  entered?: string;
}

export interface Books {
  accounts: BookAccount[];
  types: BookType[];
  commodities: BookCommodity[];
  entries: BookEntry[];
  batches: BookBatch[];
  gstAccountId: string | null;
}

export interface BookIndex {
  books: Books;
  account: Map<string, BookAccount>;
  type: Map<string, BookType>;
  commodity: Map<string, BookCommodity>;
  /** Entries sorted by date, then voucher number. */
  entries: BookEntry[];
}

export function indexBooks(books: Books): BookIndex {
  return {
    books,
    account: new Map(books.accounts.map((a) => [a.id, a])),
    type: new Map(books.types.map((t) => [t.id, t])),
    commodity: new Map(books.commodities.map((c) => [c.id, c])),
    entries: [...books.entries].sort(compareEntries),
  };
}

export function compareEntries(a: BookEntry, b: BookEntry): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : a.voucherNo - b.voucherNo;
}

function groupOf(ix: BookIndex, id: string | null | undefined): string {
  return (id && ix.account.get(id)?.group) || "";
}

const pos = (n: number | null | undefined) => (n && n > 0 ? n : 0);
const same = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

// ---------------------------------------------------------------- GST & postings

/** GST in rupees: the typed-over figure, else Amount x GST %. (A rate below 1 is read as a fraction, like the sheet.) */
export function gstOf(e: Pick<BookEntry, "amount" | "gstRate" | "gstOverride">): number {
  if (e.gstOverride !== null && e.gstOverride !== undefined) return e.gstOverride;
  if (!e.gstRate) return 0;
  const rate = e.gstRate < 1 ? e.gstRate : e.gstRate / 100;
  return round2(e.amount * rate);
}

/** A sale is any entry whose FROM account is an Income account. */
export function isSale(ix: BookIndex, e: BookEntry): boolean {
  return groupOf(ix, e.fromId) === "Income";
}

/** GST on a sale is charged to the customer; GST on anything else is added to what the FROM side pays. */
export function gstSplit(ix: BookIndex, e: BookEntry): { saleGst: number; otherGst: number } {
  const g = gstOf(e);
  return isSale(ix, e) ? { saleGst: g, otherGst: 0 } : { saleGst: 0, otherGst: g };
}

export interface Posting {
  accountId: string;
  dr: number;
  cr: number;
}

/**
 * The double entry for one Daybook line.
 *   TO account   Dr  amount (+ GST on a sale: the customer pays it)
 *   FROM account Cr  amount (+ GST on a purchase/expense: we pay it)
 *   GST account  Cr  sale GST / Dr purchase GST
 */
export function postings(ix: BookIndex, e: BookEntry): Posting[] {
  const { saleGst, otherGst } = gstSplit(ix, e);
  const out: Posting[] = [
    { accountId: e.toId, dr: e.amount + saleGst, cr: 0 },
    { accountId: e.fromId, dr: 0, cr: e.amount + otherGst },
  ];
  const gst = ix.books.gstAccountId;
  if (gst && (saleGst || otherGst)) out.push({ accountId: gst, dr: otherGst, cr: saleGst });
  return out;
}

// ---------------------------------------------------------------- BALANCES

export interface BalanceRow {
  account: BookAccount;
  opening: number;
  dr: number;
  cr: number;
  balance: number;
  /** Yearly interest on what is owed (balance Cr x rate). */
  yearlyInterest: number;
}

export function computeBalances(ix: BookIndex, opts: { upTo?: string } = {}): Map<string, BalanceRow> {
  const rows = new Map<string, BalanceRow>();
  for (const a of ix.books.accounts) {
    rows.set(a.id, { account: a, opening: a.opening, dr: 0, cr: 0, balance: 0, yearlyInterest: 0 });
  }
  for (const e of ix.entries) {
    if (opts.upTo && e.date > opts.upTo) continue;
    for (const p of postings(ix, e)) {
      const r = rows.get(p.accountId);
      if (!r) continue;
      r.dr += p.dr;
      r.cr += p.cr;
    }
  }
  for (const r of rows.values()) {
    r.dr = round2(r.dr);
    r.cr = round2(r.cr);
    r.balance = round2(r.opening + r.dr - r.cr);
    r.yearlyInterest = r.balance < 0 ? -r.balance * (r.account.interestRate ?? 0) : 0;
  }
  return rows;
}

// ---------------------------------------------------------------- LEDGER

export interface LedgerRow {
  entry: BookEntry;
  other: BookAccount | undefined;
  dr: number;
  cr: number;
  running: number;
}

export interface Ledger {
  account: BookAccount;
  opening: number;
  rows: LedgerRow[];
  closing: number;
  qtyIn: number;
  qtyOut: number;
}

export function computeLedger(
  ix: BookIndex,
  accountId: string,
  opts: { from?: string; to?: string; commodityId?: string } = {},
): Ledger | null {
  const account = ix.account.get(accountId);
  if (!account) return null;
  const isGst = ix.books.gstAccountId === accountId;
  let opening = opts.commodityId ? 0 : account.opening;
  const rows: LedgerRow[] = [];
  let qtyIn = 0;
  let qtyOut = 0;
  for (const e of ix.entries) {
    const mine = postings(ix, e).filter((p) => p.accountId === accountId);
    if (!mine.length) continue;
    if (opts.commodityId && e.commodityId !== opts.commodityId) continue;
    const dr = mine.reduce((s, p) => s + p.dr, 0);
    const cr = mine.reduce((s, p) => s + p.cr, 0);
    if (opts.to && e.date > opts.to) continue;
    if (opts.from && e.date < opts.from) {
      if (!opts.commodityId) opening += dr - cr;
      continue;
    }
    const otherId = e.toId === accountId ? e.fromId : e.fromId === accountId ? e.toId : isGst ? (isSale(ix, e) ? e.toId : e.fromId) : e.toId;
    rows.push({ entry: e, other: ix.account.get(otherId), dr, cr, running: 0 });
    if (pos(e.qty)) {
      if (groupOf(ix, e.toId) === "Purchase") qtyIn += e.qty!;
      if (groupOf(ix, e.fromId) === "Income") qtyOut += e.qty!;
    }
  }
  let run = round2(opening);
  for (const r of rows) {
    run = round2(run + r.dr - r.cr);
    r.running = run;
  }
  return { account, opening: round2(opening), rows, closing: run, qtyIn, qtyOut };
}

/** How much of an overdraft was used: see drawnByMonth. */
export interface OverdraftUse {
  /** Drawn before the first Daybook line (the opening balance). */
  opening: number;
  /** First month with a Daybook line. */
  first: string;
  /** Average drawn over the days of each month, first month to this month. */
  average: Record<string, number>;
  /** Interest & charges the bank took from the account, by month (Daybook lines). */
  charged: Record<string, number>;
}

/**
 * Average amount drawn from an overdraft in each month, day by day on the closing balance (banks charge
 * interest on that). Days in credit count as nothing drawn; the rest of this month is taken at today's balance.
 */
export function drawnByMonth(ix: BookIndex, accountId: string, today: string): OverdraftUse | null {
  const led = computeLedger(ix, accountId, { to: today });
  if (!led) return null;
  const closing = new Map(led.rows.map((r) => [r.entry.date, r.running]));
  const first = (led.rows[0]?.entry.date ?? today).slice(0, 7);
  let bal = led.opening;
  const average: Record<string, number> = {};
  for (const month of monthRange(`${first}-01`, today)) {
    const end = monthEnd(month);
    let sum = 0;
    let days = 0;
    for (let d = `${month}-01`; d <= end; d = addDays(d, 1)) {
      bal = closing.get(d) ?? bal;
      sum += Math.max(0, -bal);
      days++;
    }
    average[month] = sum / days;
  }
  // Interest paid to a lender out of this account names the lender in Party, or goes to "Interest on Loans": not the bank's.
  const charged: Record<string, number> = {};
  for (const { entry: e, cr } of led.rows) {
    const to = ix.account.get(e.toId);
    if (e.fromId !== accountId || !to?.isFinanceCost) continue;
    if (e.partyId ? e.partyId !== accountId : !/bank/i.test(to.name)) continue;
    const m = e.date.slice(0, 7);
    charged[m] = (charged[m] ?? 0) + cr;
  }
  return { opening: Math.max(0, -led.opening), first, average, charged };
}

// ---------------------------------------------------------------- CHECK column

export interface EntryDraft {
  /** null / left out = a new entry */
  voucherNo?: number | null;
  date: string | null;
  typeId: string | null;
  fromId: string | null;
  toId: string | null;
  amount: number | null;
  gstRate: number | null;
  billNo: string | null;
  partyId: string | null;
  commodityId: string | null;
  qty: number | null;
  narration: string | null;
  /** The day it was first saved (left out = not saved yet). */
  entered?: string;
}

/** A narration that says something - a lone "." or "-" does not count. */
export const hasNarration = (s: string | null | undefined) => /[\p{L}\p{N}]/u.test(s ?? "");

/** Does this entry still need a narration? Only on types that ask for one, and never on old entries. */
export function narrationMissing(t: BookType | undefined, e: Pick<EntryDraft, "voucherNo" | "narration">): boolean {
  if (!t?.needsNarration || hasNarration(e.narration)) return false;
  return !e.voucherNo || e.voucherNo > LAST_VOUCHER_BEFORE_NARRATION;
}

function groupsText(groups: string[]): string {
  return groups.join(" or ");
}

/**
 * Same checks, same order and same wording as the workbook's Check column
 * (plus the old-date and narration checks, which the workbook does not have - last, so they never hide another problem).
 * Returns "OK" or the first problem. It warns; it never blocks saving.
 */
export function checkEntry(
  ix: { account: Map<string, Pick<BookAccount, "group">>; type: Map<string, BookType> },
  e: EntryDraft,
  ctx: { today?: string; batchNos?: Set<string> } = {},
): string {
  if (!e.date) return "Date is not a real date - retype it";
  if (!e.fromId || !e.toId || e.amount === null || e.amount === undefined) return "Fill FROM / TO / Amount";
  if (e.fromId === e.toId) return "FROM and TO are same";
  const from = ix.account.get(e.fromId);
  const to = ix.account.get(e.toId);
  if (!from) return "FROM name not in Masters";
  if (!to) return "TO name not in Masters";
  if (!(e.amount > 0)) return "Amount must be more than 0";
  const t = e.typeId ? ix.type.get(e.typeId) : undefined;
  if (!t) return "Pick a Transaction Type";
  if (t.fromGroups.length && !t.fromGroups.includes(from.group)) return `FROM should be: ${groupsText(t.fromGroups)}`;
  if (t.toGroups.length && !t.toGroups.includes(to.group)) return `TO should be: ${groupsText(t.toGroups)}`;
  if (t.needsParty && !e.partyId) return "Pick the lender in the Party column";
  if (t.needsBill && !e.billNo?.trim()) return "Enter the Bill No";
  if (t.needsBatch && !e.billNo?.trim()) return "Enter the Batch No";
  if (t.needsBatch && ctx.batchNos && e.billNo && !ctx.batchNos.has(e.billNo.trim().toLowerCase()))
    return "That Batch No is not on the Processing sheet";
  if (pos(e.qty) && !e.commodityId) return "Pick a commodity for this quantity";
  if (!pos(e.qty) && t.needsQty) return "Enter the quantity";
  if (e.gstRate !== null && e.gstRate !== undefined && !Number.isFinite(e.gstRate))
    return "GST % must be a number - or leave it blank";
  const wrongDate = ctx.today ? dateWarning(e.date, ctx.today, e.entered) : null;
  if (wrongDate) return wrongDate;
  if (narrationMissing(t, e)) return "Write a narration - what it was for";
  return "OK";
}

/** Due date of a credit sale: bill date + the customer's Credit Days. */
export function dueDate(ix: BookIndex, e: BookEntry): string | null {
  const to = ix.account.get(e.toId);
  if (!to || to.group !== "Customer") return null;
  const t = ix.type.get(e.typeId);
  if (!t?.needsBill) return null;
  return to.creditDays ? addDays(e.date, to.creditDays) : null;
}

// ---------------------------------------------------------------- STOCK & PROCESSING

export interface BatchRow {
  batch: BookBatch;
  lossQty: number | null;
  lossPct: number | null;
  inputRate: number;
  inputCost: number;
  processingCost: number;
  totalCost: number;
  costPerUnit: number | null;
}

export interface StockRow {
  commodity: BookCommodity;
  openingValue: number;
  bought: number;
  purchaseValue: number;
  avgPurchaseRate: number | null;
  produced: number;
  avgProductionCost: number | null;
  sold: number;
  saleValue: number;
  avgSaleRate: number | null;
  usedInProcessing: number;
  closing: number;
  valuationRate: number;
  value: number;
  marginPerUnit: number | null;
  marginPct: number | null;
}

export interface StockResult {
  rows: StockRow[];
  batches: BatchRow[];
  totalValue: number;
  byCommodity: Map<string, StockRow>;
}

export function computeStock(ix: BookIndex): StockResult {
  const { commodities, batches } = ix.books;
  const acc = new Map<string, { bought: number; purchaseValue: number; sold: number; saleValue: number }>();
  for (const c of commodities) acc.set(c.id, { bought: 0, purchaseValue: 0, sold: 0, saleValue: 0 });

  // Processing cost of each batch = expenses tagged with its batch number in Bill / Ref No.
  const batchCost = new Map<string, number>();
  for (const e of ix.entries) {
    const a = e.commodityId ? acc.get(e.commodityId) : undefined;
    const toG = groupOf(ix, e.toId);
    const fromG = groupOf(ix, e.fromId);
    if (a && toG === "Purchase") {
      a.purchaseValue += e.amount;
      a.bought += pos(e.qty);
    }
    if (a && fromG === "Income") {
      a.saleValue += e.amount;
      a.sold += pos(e.qty);
    }
    if (e.billNo && toG === "Expense") {
      const k = e.billNo.trim().toLowerCase();
      batchCost.set(k, (batchCost.get(k) ?? 0) + e.amount);
    }
  }

  // One average cost per commodity: (opening + bought + made in batches) / all of its quantity. A batch's input is
  // charged at that same average, whether it was bought or made here, so that cost of goods sold + closing stock
  // = opening stock + purchases + processing. What a batch costs depends on its input's average, which may itself
  // come from batches, so it is worked out by repeating until nothing changes.
  const ordered = [...batches].sort((a, b) => a.sortOrder - b.sortOrder);
  const costOfBatch = (b: BookBatch) => batchCost.get(b.batchNo.trim().toLowerCase()) ?? 0;
  const average = new Map(commodities.map((c) => [c.id, c.openingRate]));
  for (let pass = 0, moved = true; moved && pass < 500; pass++) {
    moved = false;
    for (const c of commodities) {
      const a = acc.get(c.id)!;
      const made = ordered.filter((b) => b.outputCommodityId === c.id);
      const units = c.openingQty + a.bought + made.reduce((s, b) => s + (b.outputQty ?? 0), 0);
      if (!units) continue;
      const cost = made.reduce((s, b) => s + b.inputQty * (average.get(b.inputCommodityId) ?? 0) + costOfBatch(b), 0);
      const next = (c.openingQty * c.openingRate + a.purchaseValue + cost) / units;
      if (Math.abs(next - average.get(c.id)!) > 1e-9) moved = true;
      average.set(c.id, next);
    }
  }
  const batchRows: BatchRow[] = [];
  for (const b of ordered) {
    const inputRate = average.get(b.inputCommodityId) ?? 0;
    const inputCost = b.inputQty * inputRate;
    const processingCost = costOfBatch(b);
    const totalCost = inputCost + processingCost;
    const hasOut = b.outputQty !== null && b.outputQty !== undefined;
    batchRows.push({
      batch: b,
      lossQty: hasOut ? b.inputQty - b.outputQty! : null,
      lossPct: hasOut && b.inputQty ? (b.inputQty - b.outputQty!) / b.inputQty : null,
      inputRate,
      inputCost,
      processingCost,
      totalCost,
      costPerUnit: hasOut && b.outputQty ? totalCost / b.outputQty : null,
    });
  }

  const rows: StockRow[] = [...commodities]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((c) => {
      const a = acc.get(c.id)!;
      const produced = batchRows.filter((r) => r.batch.outputCommodityId === c.id);
      const producedQty = produced.reduce((s, r) => s + (r.batch.outputQty ?? 0), 0);
      const producedCost = produced.reduce((s, r) => s + r.totalCost, 0);
      const used = batchRows.filter((r) => r.batch.inputCommodityId === c.id).reduce((s, r) => s + r.batch.inputQty, 0);
      const closing = c.openingQty + a.bought + producedQty - a.sold - used - c.otherLoss;
      const units = c.openingQty + a.bought + producedQty;
      const valuationRate = units === 0 ? 0 : (c.openingQty * c.openingRate + a.purchaseValue + producedCost) / units;
      const avgSaleRate = a.sold > 0 ? a.saleValue / a.sold : null;
      return {
        commodity: c,
        openingValue: c.openingQty * c.openingRate,
        bought: a.bought,
        purchaseValue: a.purchaseValue,
        avgPurchaseRate: a.bought > 0 ? a.purchaseValue / a.bought : null,
        produced: producedQty,
        avgProductionCost: producedQty > 0 ? producedCost / producedQty : null,
        sold: a.sold,
        saleValue: a.saleValue,
        avgSaleRate,
        usedInProcessing: used,
        closing,
        valuationRate,
        value: closing * valuationRate,
        marginPerUnit: avgSaleRate === null ? null : avgSaleRate - valuationRate,
        marginPct: avgSaleRate ? (avgSaleRate - valuationRate) / avgSaleRate : null,
      };
    });

  return {
    rows,
    batches: batchRows,
    totalValue: rows.reduce((s, r) => s + r.value, 0),
    byCommodity: new Map(rows.map((r) => [r.commodity.id, r])),
  };
}

export interface StockLine {
  key: string;
  date: string;
  kind: "bought" | "made" | "used" | "sold";
  entry: BookEntry | null;
  batch: BookBatch | null;
  /** Who it was bought from / sold to. */
  other: BookAccount | undefined;
  in: number;
  out: number;
  /** Purchase or sale amount, without GST; null for processing. */
  amount: number | null;
  /** Stock after this line. */
  balance: number;
}

export interface StockMonth {
  /** YYYY-MM; "" for batches with no date. */
  month: string;
  opening: number;
  bought: number;
  purchaseValue: number;
  made: number;
  used: number;
  sold: number;
  saleValue: number;
  closing: number;
}

export interface StockLedger {
  commodity: BookCommodity;
  lines: StockLine[];
  months: StockMonth[];
  /** After Other Loss, which has no date: the same closing stock as on the Stock page. */
  closing: number;
}

/** Everything that moved one commodity, by date: bought, made and used in processing, sold. Same rules as computeStock. */
export function computeStockLedger(ix: BookIndex, commodityId: string): StockLedger | null {
  const commodity = ix.commodity.get(commodityId);
  if (!commodity) return null;
  const lines: StockLine[] = [];
  const add = (l: Pick<StockLine, "key" | "date" | "kind"> & Partial<StockLine>) =>
    lines.push({ entry: null, batch: null, other: undefined, in: 0, out: 0, amount: null, balance: 0, ...l });
  for (const e of ix.entries) {
    if (e.commodityId !== commodityId) continue;
    if (groupOf(ix, e.toId) === "Purchase")
      add({ key: `${e.id}-in`, date: e.date, kind: "bought", entry: e, other: ix.account.get(e.fromId), in: pos(e.qty), amount: e.amount });
    if (groupOf(ix, e.fromId) === "Income")
      add({ key: `${e.id}-out`, date: e.date, kind: "sold", entry: e, other: ix.account.get(e.toId), out: pos(e.qty), amount: e.amount });
  }
  for (const b of [...ix.books.batches].sort((x, y) => x.sortOrder - y.sortOrder)) {
    if (b.outputCommodityId === commodityId) add({ key: `${b.id}-in`, date: b.date ?? "", kind: "made", batch: b, in: b.outputQty ?? 0 });
    if (b.inputCommodityId === commodityId) add({ key: `${b.id}-out`, date: b.date ?? "", kind: "used", batch: b, out: b.inputQty });
  }
  // on one day, what came in is put before what went out
  const order = { bought: 0, made: 1, used: 2, sold: 3 };
  lines.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
  let run = commodity.openingQty;
  const months: StockMonth[] = [];
  for (const l of lines) {
    const month = monthKey(l.date);
    let m = months.at(-1);
    if (!m || m.month !== month) {
      m = { month, opening: run, bought: 0, purchaseValue: 0, made: 0, used: 0, sold: 0, saleValue: 0, closing: run };
      months.push(m);
    }
    run += l.in - l.out;
    l.balance = m.closing = run;
    m[l.kind] += l.in + l.out;
    if (l.kind === "bought") m.purchaseValue += l.amount ?? 0;
    if (l.kind === "sold") m.saleValue += l.amount ?? 0;
  }
  return { commodity, lines, months, closing: run - commodity.otherLoss };
}

/** A stretch of days on which the books say there was less than nothing of an item. */
export interface BelowZero {
  from: string;
  /** The day it was back at zero or more; null = still below. */
  until: string | null;
  lowest: number;
}

/** When did the stock go below zero? Looked at once a day, after everything of that day. */
export function stockBelowZero(ledger: StockLedger): BelowZero[] {
  const out: BelowZero[] = [];
  let open: BelowZero | null = null;
  ledger.lines.forEach((l, i) => {
    if (ledger.lines[i + 1]?.date === l.date) return; // not the last line of the day
    if (l.balance < -0.0005) {
      if (!open) out.push((open = { from: l.date, until: null, lowest: l.balance }));
      open.lowest = Math.min(open.lowest, l.balance);
    } else if (open) {
      open.until = l.date;
      open = null;
    }
  });
  return out;
}

// ---------------------------------------------------------------- RECEIVABLES

export type BillStatus = "PAID" | "OVERDUE" | "OPEN";

export interface BillRow {
  key: string;
  isOpening: boolean;
  entry: BookEntry | null;
  billNo: string;
  date: string;
  customer: BookAccount;
  amount: number;
  received: number;
  balance: number;
  dueDate: string;
  daysOverdue: number;
  status: BillStatus;
  bucket: string;
  daysToCollect: number | null;
}

/**
 * Bill by bill, oldest first. Every rupee a customer pays clears their OLDEST
 * unpaid bill first. A "bill" is the customer's opening due plus every entry
 * that increases what they owe, so the total always equals the Balances sheet.
 */
export function computeReceivables(ix: BookIndex, today: string): BillRow[] {
  const firstDate = ix.entries[0]?.date ?? today;
  const out: BillRow[] = [];
  for (const c of ix.books.accounts) {
    if (c.group !== "Customer") continue;
    const bills: { entry: BookEntry | null; date: string; amount: number }[] = [];
    const payments: { date: string; amount: number }[] = [];
    let advance = 0;
    if (c.opening > 0) bills.push({ entry: null, date: firstDate, amount: c.opening });
    if (c.opening < 0) advance = -c.opening;
    for (const e of ix.entries) {
      const { saleGst, otherGst } = gstSplit(ix, e);
      if (e.toId === c.id) bills.push({ entry: e, date: e.date, amount: e.amount + saleGst });
      if (e.fromId === c.id) payments.push({ date: e.date, amount: e.amount + otherGst });
    }
    const totalPaid = advance + payments.reduce((s, p) => s + p.amount, 0);
    let cumBills = 0;
    for (const b of bills) {
      cumBills += b.amount;
      const balance = round2(Math.min(b.amount, Math.max(0, cumBills - totalPaid)));
      const due = b.entry && c.creditDays ? addDays(b.date, c.creditDays) : b.date;
      const daysOverdue = balance > 0 ? Math.max(0, daysBetween(due, today)) : 0;
      const status: BillStatus = balance <= 0 ? "PAID" : daysOverdue > 0 ? "OVERDUE" : "OPEN";
      let daysToCollect: number | null = null;
      if (b.entry && balance <= 0) {
        let paid = advance;
        let payDate: string | null = paid >= cumBills - 0.005 ? b.date : null;
        for (const p of payments) {
          if (payDate) break;
          paid += p.amount;
          if (paid >= cumBills - 0.005) payDate = p.date;
        }
        daysToCollect = payDate ? Math.max(0, daysBetween(b.date, payDate)) : null;
      }
      out.push({
        key: b.entry ? b.entry.id : `opening-${c.id}`,
        isOpening: !b.entry,
        entry: b.entry,
        billNo: b.entry ? b.entry.billNo ?? "" : "OPENING",
        date: b.date,
        customer: c,
        amount: round2(b.amount),
        received: round2(b.amount - balance),
        balance,
        dueDate: due,
        daysOverdue,
        status,
        bucket:
          balance <= 0
            ? "-"
            : daysOverdue === 0
              ? "Not due yet"
              : daysOverdue <= 30
                ? "1-30 days late"
                : daysOverdue <= 60
                  ? "31-60 days late"
                  : daysOverdue <= 90
                    ? "61-90 days late"
                    : "Over 90 days late",
        daysToCollect,
      });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// ---------------------------------------------------------------- P&L

export interface PnlLine {
  account: BookAccount;
  values: number[];
  total: number;
}

export interface Pnl {
  months: string[];
  revenue: PnlLine[];
  totalRevenue: number[];
  cogs: number[];
  grossProfit: number[];
  grossMargin: (number | null)[];
  opex: PnlLine[];
  totalOpex: number[];
  operatingProfit: number[];
  finance: PnlLine[];
  totalFinance: number[];
  netProfit: number[];
  operatingMargin: (number | null)[];
  netMargin: (number | null)[];
  cogsQty: { commodity: BookCommodity; values: number[] }[];
  borrowed: number;
  yearlyInterest: number;
  avgInterestRate: number | null;
  returnOnBorrowed: (number | null)[];
  returnOverall: number | null;
  interestCover: number | null;
}

const sumArr = (rows: number[][], n: number) => Array.from({ length: n }, (_, i) => rows.reduce((s, r) => s + r[i], 0));

/**
 * Month-by-month profit & loss. Cost of goods sold costs each month's sold quantity at the
 * commodity's current valuation rate: one average for the whole period, so an estimate.
 */
export function computePnl(
  ix: BookIndex,
  months: string[],
  today: string,
  stock: StockResult = computeStock(ix),
  balances: Map<string, BalanceRow> = computeBalances(ix),
): Pnl {
  const n = months.length;
  const col = new Map(months.map((m, i) => [m, i]));
  const accts = [...ix.books.accounts].sort((a, b) => a.sortOrder - b.sortOrder);
  const income = accts.filter((a) => a.group === "Income");
  const expense = accts.filter((a) => a.group === "Expense");
  const line = new Map<string, number[]>();
  for (const a of [...income, ...expense]) line.set(a.id, new Array(n).fill(0));
  const qty = new Map<string, number[]>(ix.books.commodities.map((c) => [c.id, new Array(n).fill(0)]));

  for (const e of ix.entries) {
    const i = col.get(monthKey(e.date));
    if (i === undefined) continue;
    const from = ix.account.get(e.fromId);
    const to = ix.account.get(e.toId);
    // Revenue: credits to income accounts. Expenses: debits to expense accounts. Net of reversals.
    if (from?.group === "Income") line.get(from.id)![i] += e.amount;
    if (to?.group === "Income") line.get(to.id)![i] -= e.amount;
    if (to?.group === "Expense") line.get(to.id)![i] -= e.amount;
    if (from?.group === "Expense") line.get(from.id)![i] += e.amount;
    if (from?.group === "Income" && e.commodityId && e.qty) qty.get(e.commodityId)![i] += e.qty;
  }

  const mk = (list: BookAccount[]): PnlLine[] =>
    list
      .map((a) => ({ account: a, values: line.get(a.id)!, total: line.get(a.id)!.reduce((s, v) => s + v, 0) }))
      .filter((l) => l.values.some((v) => Math.abs(v) > 0.005));

  const revenue = mk(income);
  const opex = mk(expense.filter((a) => !a.isFinanceCost));
  const finance = mk(expense.filter((a) => a.isFinanceCost));
  const totalRevenue = sumArr(revenue.map((l) => l.values), n);
  const cogs = Array.from({ length: n }, (_, i) =>
    -ix.books.commodities.reduce((s, c) => s + qty.get(c.id)![i] * (stock.byCommodity.get(c.id)?.valuationRate ?? 0), 0),
  );
  const grossProfit = totalRevenue.map((v, i) => v + cogs[i]);
  const totalOpex = sumArr(opex.map((l) => l.values), n);
  const operatingProfit = grossProfit.map((v, i) => v + totalOpex[i]);
  const totalFinance = sumArr(finance.map((l) => l.values), n);
  const netProfit = operatingProfit.map((v, i) => v + totalFinance[i]);
  const margin = (num: number[]) => num.map((v, i) => (totalRevenue[i] ? v / totalRevenue[i] : null));

  let borrowed = 0;
  let yearlyInterest = 0;
  for (const r of balances.values()) {
    if ((r.account.group === "Lender" || r.account.group === "Bank") && r.balance < 0) borrowed -= r.balance;
    yearlyInterest += r.yearlyInterest;
  }
  const returnOnBorrowed = months.map((m, i) => {
    if (!borrowed) return null;
    const end = monthEnd(m) < today ? monthEnd(m) : today;
    const days = daysBetween(monthStart(m), end) + 1;
    return days > 0 ? (operatingProfit[i] * 365) / days / borrowed : null;
  });
  const daysAll = n ? daysBetween(monthStart(months[0]), today) + 1 : 0;
  const returnOverall = borrowed && daysAll > 0 ? (operatingProfit.reduce((s, v) => s + v, 0) * 365) / daysAll / borrowed : null;

  return {
    months,
    revenue,
    totalRevenue,
    cogs,
    grossProfit,
    grossMargin: margin(grossProfit),
    opex,
    totalOpex,
    operatingProfit,
    finance,
    totalFinance,
    netProfit,
    operatingMargin: margin(operatingProfit),
    netMargin: margin(netProfit),
    cogsQty: ix.books.commodities
      .map((c) => ({ commodity: c, values: qty.get(c.id)! }))
      .filter((r) => r.values.some((v) => v)),
    borrowed,
    yearlyInterest,
    avgInterestRate: borrowed ? yearlyInterest / borrowed : null,
    returnOnBorrowed,
    returnOverall,
    interestCover: returnOverall !== null && yearlyInterest ? (returnOverall * borrowed) / yearlyInterest : null,
  };
}

// ---------------------------------------------------------------- LOAN TIE-OUT

export interface LoanRow {
  lender: BookAccount;
  owed: number;
  debtsSheet: number | null;
  difference: number | null;
  rate: number;
  yearlyInterest: number;
  interestPaid: number;
  status: string;
}

/**
 * What each lender is owed per the books, against the Debts list (`debtsOwed`: account id -> still
 * owed on the debts linked to it). Without it, the old "Debts sheet" figure from Masters is used.
 */
export function computeLoans(
  ix: BookIndex,
  balances: Map<string, BalanceRow> = computeBalances(ix),
  debtsOwed?: Map<string, number>,
): LoanRow[] {
  const paid = new Map<string, number>();
  for (const e of ix.entries) {
    if (e.partyId && ix.account.get(e.toId)?.isFinanceCost) paid.set(e.partyId, (paid.get(e.partyId) ?? 0) + e.amount);
  }
  return ix.books.accounts
    .filter((a) => a.group === "Lender")
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((a) => {
      const owed = -(balances.get(a.id)?.balance ?? 0);
      const sheet = debtsOwed ? (debtsOwed.get(a.id) ?? null) : a.debtsSheetBalance;
      const diff = sheet === null ? null : round2(owed - sheet);
      const rate = a.interestRate ?? 0;
      return {
        lender: a,
        owed,
        debtsSheet: sheet,
        difference: diff,
        rate,
        yearlyInterest: owed * rate,
        interestPaid: paid.get(a.id) ?? 0,
        status:
          diff === null
            ? "Not on Debts list"
            : Math.round(diff) === 0
              ? "Agrees with Debts list"
              : diff > 0
                ? "This book shows MORE owed"
                : "This book shows LESS owed",
      };
    });
}

// ---------------------------------------------------------------- DASHBOARD

export interface Dashboard {
  cash: number;
  bank: number;
  totalMoney: number;
  investments: number;
  customersOwe: number;
  overdue: number;
  notYetDue: number;
  overdueBills: number;
  lentOut: number;
  owedFarmers: number;
  owedMill: number;
  owedLenders: number;
  overdraft: number;
  totalOwe: number;
  stockValue: number;
  netWorth: number;
  stock: StockRow[];
  period: {
    sales: number;
    purchases: number;
    expenses: number;
    roughProfit: number;
    qtyBought: { commodity: BookCommodity; qty: number }[];
    qtySold: { commodity: BookCommodity; qty: number }[];
    millingYield: number | null;
    gstOnSales: number;
    gstOnPurchases: number;
  };
  sinceStart: { sales: number; purchases: number; expenses: number; household: number; interestPaid: number };
  gstPaidToDept: number;
  gstStillToPay: number;
  collection: { avgDays: number | null; slowest: number | null; fastest: number | null; count: number };
  yearlyInterest: number;
  checks: { label: string; ok: boolean; detail: string; href?: string }[];
}

export function computeDashboard(
  ix: BookIndex,
  period: { from: string; to: string },
  today: string,
  pre?: { balances?: Map<string, BalanceRow>; stock?: StockResult; bills?: BillRow[]; loans?: LoanRow[] },
): Dashboard {
  const balances = pre?.balances ?? computeBalances(ix);
  const stock = pre?.stock ?? computeStock(ix);
  const bills = pre?.bills ?? computeReceivables(ix, today);
  const loans = pre?.loans ?? computeLoans(ix, balances);
  const rows = [...balances.values()];
  const sumG = (g: string, sign: 1 | -1 | 0) =>
    rows
      .filter((r) => r.account.group === g && (sign === 0 || Math.sign(r.balance) === sign))
      .reduce((s, r) => s + r.balance, 0);
  const sumCol = (g: string, k: "dr" | "cr") => rows.filter((r) => r.account.group === g).reduce((s, r) => s + r[k], 0);

  const cash = sumG("Cash", 0);
  const bank = sumG("Bank", 1);
  const investments = sumG("Investment", 1);
  const customersOwe = sumG("Customer", 1);
  const lentOut = sumG("Borrower", 1);
  const owedFarmers = -sumG("Farmer / Supplier", -1);
  const owedMill = -sumG("Mill / Service", -1);
  const owedLenders = -sumG("Lender", -1);
  const overdraft = -sumG("Bank", -1);
  const totalOwe = owedFarmers + owedMill + owedLenders + overdraft;
  const overdueBills = bills.filter((b) => b.status === "OVERDUE");

  // period figures
  const inP = (d: string) => d >= period.from && d <= period.to;
  let sales = 0,
    purchases = 0,
    expenses = 0,
    gstOnSales = 0,
    gstOnPurchases = 0;
  const bought = new Map<string, number>();
  const sold = new Map<string, number>();
  for (const e of ix.entries) {
    if (!inP(e.date)) continue;
    const fg = groupOf(ix, e.fromId);
    const tg = groupOf(ix, e.toId);
    const g = gstOf(e);
    if (fg === "Income") {
      sales += e.amount;
      gstOnSales += g;
      if (e.commodityId && pos(e.qty)) sold.set(e.commodityId, (sold.get(e.commodityId) ?? 0) + e.qty!);
    }
    if (tg === "Purchase") {
      purchases += e.amount;
      if (e.commodityId && pos(e.qty)) bought.set(e.commodityId, (bought.get(e.commodityId) ?? 0) + e.qty!);
    }
    if (tg === "Expense") expenses += e.amount;
    if (tg === "Purchase" || tg === "Expense") gstOnPurchases += g;
  }
  const pb = ix.books.batches.filter((b) => b.date && inP(b.date) && b.outputQty !== null);
  const pin = pb.reduce((s, b) => s + b.inputQty, 0);
  const qtyList = (m: Map<string, number>) =>
    [...m.entries()].map(([id, qty]) => ({ commodity: ix.commodity.get(id)!, qty })).filter((r) => r.commodity);

  const gstId = ix.books.gstAccountId;
  const gstPaidToDept = gstId ? ix.entries.filter((e) => e.toId === gstId).reduce((s, e) => s + e.amount, 0) : 0;
  const gstStillToPay = gstId ? -(balances.get(gstId)?.balance ?? 0) : 0;
  const collected = bills.map((b) => b.daysToCollect).filter((d): d is number => d !== null);
  const yearlyInterest = rows.reduce((s, r) => s + r.yearlyInterest, 0);

  // health checks
  const totalSigned = round2(rows.reduce((s, r) => s + r.balance, 0));
  const ctx = { today, batchNos: new Set(ix.books.batches.map((b) => b.batchNo.trim().toLowerCase())) };
  const problems = ix.entries.filter((e) => checkEntry(ix, e, ctx) !== "OK").length;
  const negative = stock.rows.filter((r) => r.closing < -0.0005);
  const loanMismatch = loans.filter((l) => l.difference !== null && Math.round(l.difference) !== 0);

  return {
    cash,
    bank,
    totalMoney: cash + bank,
    investments,
    customersOwe,
    overdue: overdueBills.reduce((s, b) => s + b.balance, 0),
    notYetDue: bills.filter((b) => b.status === "OPEN").reduce((s, b) => s + b.balance, 0),
    overdueBills: overdueBills.length,
    lentOut,
    owedFarmers,
    owedMill,
    owedLenders,
    overdraft,
    totalOwe,
    stockValue: stock.totalValue,
    netWorth: cash + bank + investments + customersOwe + lentOut + stock.totalValue - totalOwe,
    stock: stock.rows,
    period: {
      sales,
      purchases,
      expenses,
      roughProfit: sales - purchases - expenses,
      qtyBought: qtyList(bought),
      qtySold: qtyList(sold),
      millingYield: pin ? pb.reduce((s, b) => s + (b.outputQty ?? 0), 0) / pin : null,
      gstOnSales,
      gstOnPurchases,
    },
    sinceStart: {
      sales: sumCol("Income", "cr"),
      purchases: sumCol("Purchase", "dr"),
      expenses: sumCol("Expense", "dr"),
      household: sumCol("Capital / Loan", "dr"),
      interestPaid: ix.entries.filter((e) => ix.account.get(e.toId)?.isFinanceCost).reduce((s, e) => s + e.amount, 0),
    },
    gstPaidToDept,
    gstStillToPay,
    collection: {
      avgDays: collected.length ? collected.reduce((s, d) => s + d, 0) / collected.length : null,
      slowest: collected.length ? Math.max(...collected) : null,
      fastest: collected.length ? Math.min(...collected) : null,
      count: collected.length,
    },
    yearlyInterest,
    checks: [
      {
        label: "Books balance (Dr = Cr)",
        ok: totalSigned === 0,
        detail: totalSigned === 0 ? "OK - books balance" : `Off by ${totalSigned} - check opening balances in Masters`,
        href: "/balances",
      },
      {
        label: "Daybook entries",
        ok: problems === 0,
        detail: problems === 0 ? "OK - all entries valid" : `${problems} row(s) need fixing`,
        href: "/daybook?problems=1",
      },
      {
        label: "Negative stock",
        ok: negative.length === 0,
        detail: negative.length === 0 ? "OK - no negative stock" : `Check: ${negative.map((r) => r.commodity.name).join(", ")}`,
        href: "/stock",
      },
      {
        label: "Loans agree with Debts list",
        ok: loanMismatch.length === 0,
        detail:
          loanMismatch.length === 0 ? "OK - every lender agrees" : `${loanMismatch.length} lender(s) differ`,
        href: "/loans",
      },
    ],
  };
}
