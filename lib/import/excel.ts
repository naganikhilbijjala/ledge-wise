/**
 * Reads the "Turmeric Business Books" workbook.
 *
 * Only the typed inputs are imported (Masters, Rules, Daybook inputs, Processing,
 * Stock opening figures, Debts-sheet copy). Everything the workbook calculated with
 * formulas is recalculated by lib/books/engine.ts; the workbook's own cached results
 * are returned in `expected` so tests can prove the two agree.
 */
import { OTHER_SERIES } from "../books/voucher";
import ExcelJS from "exceljs";
import { randomUUID } from "crypto";
import { GROUPS } from "../books/constants";
import { isValidISO, parseUserDate, toISO } from "../books/dates";
import type { BookAccount, BookBatch, BookCommodity, BookEntry, BookType, Books } from "../books/engine";

export interface ImportResult {
  books: Books;
  warnings: string[];
  expected: Expected;
}

export interface Expected {
  balances: Map<string, number>;
  stock: Map<string, { closing: number; valuationRate: number; value: number; avgPurchaseRate: number | null; avgSaleRate: number | null }>;
  batches: Map<string, { inputCost: number; totalCost: number; costPerUnit: number | null }>;
  pnl: { months: string[]; rows: Map<string, number[]> };
  dashboard: Map<string, unknown>;
}

const FINANCE_COST_ACCOUNTS = ["Bank Interest & Charges", "Interest on Loans"];
const NEEDS_BILL = ["Credit Sale", "Sale Against Advance"];
const NEEDS_BATCH = ["Mill / Polishing Charge"];
const NEEDS_PARTY = ["Interest Paid"];
const NEEDS_NARRATION = ["Other", "Other Expense", "Personal / Household Drawing", "Payment Sent"];
const SALES = ["Cash Sale", "Credit Sale", "Sale Against Advance"];
const PURCHASES = ["purchase", "credit purchase"];

export type Raw = string | number | boolean | Date | null;

export function raw(cell: ExcelJS.Cell): Raw {
  const v = cell.value as unknown;
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("result" in o) return (o.result as Raw) ?? null;
    if ("formula" in o || "sharedFormula" in o) return null;
    if ("richText" in o) return (o.richText as { text: string }[]).map((r) => r.text).join("");
    if ("text" in o) return String(o.text);
    if ("error" in o) return null;
    return null;
  }
  return v as Raw;
}

function isFormula(cell: ExcelJS.Cell): boolean {
  const v = cell.value as unknown;
  return !!v && typeof v === "object" && !(v instanceof Date) && ("formula" in (v as object) || "sharedFormula" in (v as object));
}

function str(v: Raw): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return toISO(v);
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v);
  return String(v).trim();
}

function num(v: Raw): number | null {
  if (v === null || v === "" || v === undefined) return null;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/,/g, "").trim());
  return Number.isFinite(n) && String(v).trim() !== "" ? n : null;
}

const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

function normUnit(u: string): string {
  const k = key(u);
  if (!k || k === "-") return "";
  if (k.startsWith("bag")) return "Bags";
  if (k.startsWith("quint") || k === "qtl") return "Quintal";
  if (k === "kg" || k === "kgs") return "Kg";
  return u.trim();
}

export async function readWorkbook(path: string, opts: { today: string }): Promise<ImportResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const sheet = (name: string) => {
    const ws = wb.getWorksheet(name);
    if (!ws) throw new Error(`Sheet "${name}" not found in the workbook`);
    return ws;
  };
  const warnings: string[] = [];
  const at = (ws: ExcelJS.Worksheet, r: number, c: number) => raw(ws.getCell(r, c));

  // ---------------- Masters
  const masters = sheet("Masters");
  const accounts: BookAccount[] = [];
  const accByName = new Map<string, BookAccount>();
  for (let r = 4; r <= 106; r++) {
    const name = str(at(masters, r, 1)).replace(/\s+$/, "");
    if (!name) continue;
    let group = str(at(masters, r, 2));
    if (!(GROUPS as readonly string[]).includes(group)) {
      warnings.push(`Masters row ${r}: "${name}" has unknown group "${group}" - set to Other`);
      group = "Other";
    }
    const opening = num(at(masters, r, 3)) ?? 0;
    const drcr = str(at(masters, r, 4));
    if (accByName.has(key(name))) {
      warnings.push(`Masters row ${r}: duplicate account name "${name}" - skipped`);
      continue;
    }
    const a: BookAccount = {
      id: randomUUID(),
      name,
      group,
      opening: drcr === "Cr" ? -opening : opening,
      creditDays: num(at(masters, r, 5)),
      phone: str(at(masters, r, 6)) || null,
      notes: str(at(masters, r, 7)) || null,
      interestRate: num(at(masters, r, 8)),
      debtsSheetBalance: null,
      isFinanceCost: FINANCE_COST_ACCOUNTS.includes(name),
      isActive: true,
      sortOrder: r,
    };
    accounts.push(a);
    accByName.set(key(name), a);
  }

  // ---------------- Commodities (Stock sheet rows, plus any extra names on Lists)
  const stockWs = sheet("Stock");
  const lists = sheet("Lists");
  const commodities: BookCommodity[] = [];
  const comByName = new Map<string, BookCommodity>();
  for (let r = 5; r <= 16; r++) {
    const name = str(at(stockWs, r, 1));
    if (!name) continue;
    const c: BookCommodity = {
      id: randomUUID(),
      name,
      unit: normUnit(str(at(stockWs, r, 2))) || "Quintal",
      openingQty: num(at(stockWs, r, 3)) ?? 0,
      openingRate: num(at(stockWs, r, 4)) ?? 0,
      otherLoss: num(at(stockWs, r, 15)) ?? 0,
      sortOrder: r,
    };
    commodities.push(c);
    comByName.set(key(name), c);
  }
  for (let r = 2; r <= 41; r++) {
    const name = str(at(lists, r, 2));
    if (!name || comByName.has(key(name)) || key(name) === "other") continue;
    const c: BookCommodity = {
      id: randomUUID(),
      name,
      unit: normUnit(str(at(lists, r, 3))) || "Quintal",
      openingQty: 0,
      openingRate: 0,
      otherLoss: 0,
      sortOrder: 100 + r,
    };
    commodities.push(c);
    comByName.set(key(name), c);
  }

  // ---------------- Rules (transaction types)
  const rules = sheet("Rules");
  const types: BookType[] = [];
  const typeByName = new Map<string, BookType>();
  const pipes = (s: string) => (!s || s === "*" ? [] : s.split("|").map((x) => x.trim()).filter(Boolean));
  for (let r = 4; r <= 43; r++) {
    const name = str(at(rules, r, 1));
    if (!name) continue;
    const t: BookType = {
      id: randomUUID(),
      name,
      fromGroups: pipes(str(at(rules, r, 4))),
      toGroups: pipes(str(at(rules, r, 5))),
      needsQty: key(str(at(rules, r, 6))) === "yes",
      needsBill: NEEDS_BILL.includes(name),
      needsBatch: NEEDS_BATCH.includes(name),
      needsParty: NEEDS_PARTY.includes(name),
      needsNarration: NEEDS_NARRATION.includes(name),
      vchSeries: SALES.includes(name) ? "S" : PURCHASES.includes(key(name)) ? "P" : OTHER_SERIES,
      isActive: true,
      sortOrder: r,
    };
    for (const g of [...t.fromGroups, ...t.toGroups]) {
      if (!(GROUPS as readonly string[]).includes(g)) warnings.push(`Rules row ${r}: "${name}" refers to unknown group "${g}"`);
    }
    types.push(t);
    typeByName.set(key(name), t);
  }

  // ---------------- Daybook
  const day = sheet("Daybook");
  const entries: BookEntry[] = [];
  const fixedNames = new Set<string>();
  const lookupCommodity = (name: string, where: string) => {
    if (!name || name === "-") return null;
    const c = comByName.get(key(name));
    if (!c) {
      warnings.push(`${where}: commodity "${name}" is not on the Stock sheet - left blank`);
      return null;
    }
    if (c.name !== name.trim()) fixedNames.add(`"${name}" -> "${c.name}"`);
    return c.id;
  };
  let lastDate = opts.today;
  for (let r = 4; r <= 3000; r++) {
    const cells = [1, 3, 4, 5, 6].map((c) => str(at(day, r, c)));
    if (cells.every((c) => !c)) continue;
    const where = `Daybook row ${r} (V-${String(r - 3).padStart(4, "0")})`;
    const dv = at(day, r, 1);
    let date: string | null = dv instanceof Date ? toISO(dv) : dv ? parseUserDate(str(dv), lastDate) : null;
    if (!date || !isValidISO(date)) {
      warnings.push(`${where}: no usable date ("${str(dv)}") - row skipped`);
      continue;
    }
    lastDate = date;
    const t = typeByName.get(key(cells[1]));
    const from = accByName.get(key(cells[2]));
    const to = accByName.get(key(cells[3]));
    const amount = num(at(day, r, 6));
    if (!t || !from || !to || amount === null) {
      warnings.push(`${where}: missing or unknown type/FROM/TO/amount (${cells.slice(1).join(" | ")}) - row skipped`);
      continue;
    }
    const gstCell = day.getCell(r, 8);
    const partyName = str(at(day, r, 11));
    const party = partyName ? accByName.get(key(partyName)) : undefined;
    if (partyName && !party) warnings.push(`${where}: party "${partyName}" not in Masters - left blank`);
    const qty = num(at(day, r, 13));
    if (date > opts.today) warnings.push(`${where}: date ${date} is in the future - probably a typo, please check`);
    entries.push({
      id: randomUUID(),
      voucherNo: r - 3,
      vchSeries: null, // numbered by scripts/import-excel.ts
      vchYear: null,
      vchNo: null,
      date,
      typeId: t.id,
      fromId: from.id,
      toId: to.id,
      amount,
      gstRate: num(at(day, r, 7)),
      gstOverride: !isFormula(gstCell) ? num(raw(gstCell)) : null,
      billNo: str(at(day, r, 10)) || null,
      partyId: party?.id ?? null,
      commodityId: lookupCommodity(str(at(day, r, 12)), where),
      qty: qty === 0 ? null : qty,
      narration: str(at(day, r, 16)) || null,
    });
  }
  if (fixedNames.size) warnings.push(`Commodity spellings unified: ${[...fixedNames].join(", ")}`);

  // ---------------- Processing
  const proc = sheet("Processing");
  const batches: BookBatch[] = [];
  const firstDate = entries.map((e) => e.date).sort()[0] ?? opts.today;
  let lastBatchDate = firstDate;
  for (let r = 5; r <= 62; r++) {
    const batchNo = str(at(proc, r, 1));
    if (!batchNo) continue;
    if (/^how a batch/i.test(batchNo)) break;
    const where = `Processing row ${r} (${batchNo})`;
    const dv = at(proc, r, 2);
    let date: string | null = null;
    if (dv instanceof Date) date = toISO(dv);
    else if (dv) {
      date = parseUserDate(str(dv), lastBatchDate);
      warnings.push(`${where}: date was typed as text "${str(dv)}" - read as ${date ?? "nothing"}`);
    }
    if (date) {
      if (date < firstDate.slice(0, 4) + "-01-01" || date > opts.today)
        warnings.push(`${where}: date ${date} looks wrong (books run ${firstDate} to today) - please check`);
      lastBatchDate = date;
    }
    const input = lookupCommodity(str(at(proc, r, 4)), where);
    if (!input) {
      warnings.push(`${where}: no input commodity - batch skipped`);
      continue;
    }
    const millName = str(at(proc, r, 3));
    const mill = millName ? accByName.get(key(millName)) : undefined;
    if (millName && !mill) warnings.push(`${where}: mill "${millName}" not in Masters - left blank`);
    batches.push({
      id: randomUUID(),
      batchNo,
      date,
      millId: mill?.id ?? null,
      inputCommodityId: input,
      inputQty: num(at(proc, r, 5)) ?? 0,
      outputCommodityId: lookupCommodity(str(at(proc, r, 6)), where),
      outputQty: num(at(proc, r, 7)),
      notes: str(at(proc, r, 14)) || null,
      sortOrder: r,
    });
  }

  // ---------------- Loan Tie-Out: copy of the separate Debts sheet
  const tie = sheet("Loan Tie-Out");
  for (let r = 5; r <= 60; r++) {
    const name = str(at(tie, r, 10));
    if (!name) continue;
    const a = accByName.get(key(name));
    if (!a) {
      warnings.push(`Loan Tie-Out row ${r}: "${name}" is not in Masters`);
      continue;
    }
    a.debtsSheetBalance = num(at(tie, r, 11)) ?? 0;
  }

  // ---------------- GST account
  const gstName = str(at(lists, 17, 6)) || "G S T";
  const gst = accByName.get(key(gstName));
  if (!gst) warnings.push(`GST account "${gstName}" not found in Masters`);

  return {
    books: { accounts, types, commodities, entries, batches, gstAccountId: gst?.id ?? null },
    warnings,
    expected: readExpected(wb, at),
  };
}

function readExpected(wb: ExcelJS.Workbook, at: (ws: ExcelJS.Worksheet, r: number, c: number) => Raw): Expected {
  const balances = new Map<string, number>();
  const bal = wb.getWorksheet("Balances")!;
  for (let r = 4; r <= 103; r++) {
    const name = str(at(bal, r, 1));
    if (name) balances.set(name, num(at(bal, r, 10)) ?? 0);
  }
  const stock: Expected["stock"] = new Map();
  const st = wb.getWorksheet("Stock")!;
  for (let r = 5; r <= 16; r++) {
    const name = str(at(st, r, 1));
    if (!name) continue;
    stock.set(name, {
      closing: num(at(st, r, 16)) ?? 0,
      valuationRate: num(at(st, r, 17)) ?? 0,
      value: num(at(st, r, 18)) ?? 0,
      avgPurchaseRate: num(at(st, r, 8)),
      avgSaleRate: num(at(st, r, 13)),
    });
  }
  const batches: Expected["batches"] = new Map();
  const pr = wb.getWorksheet("Processing")!;
  for (let r = 5; r <= 61; r++) {
    const b = str(at(pr, r, 1));
    if (!b || /^how/i.test(b)) continue;
    batches.set(b, { inputCost: num(at(pr, r, 10)) ?? 0, totalCost: num(at(pr, r, 12)) ?? 0, costPerUnit: num(at(pr, r, 13)) });
  }
  const pl = wb.getWorksheet("P&L")!;
  const months: string[] = [];
  for (let c = 2; c <= 13; c++) {
    const v = at(pl, 4, c);
    if (v instanceof Date) months.push(toISO(v).slice(0, 7));
  }
  const rows = new Map<string, number[]>();
  for (let r = 5; r <= 50; r++) {
    const label = str(at(pl, r, 1));
    if (!label) continue;
    rows.set(label, months.map((_, i) => num(at(pl, r, 2 + i)) ?? NaN));
  }
  const dashboard = new Map<string, unknown>();
  const db = wb.getWorksheet("Dashboard")!;
  for (let r = 4; r <= 60; r++) {
    for (const [lc, vc] of [
      [2, 3],
      [5, 6],
    ]) {
      const label = str(at(db, r, lc));
      const v = at(db, r, vc);
      if (label && v !== null) dashboard.set(label, v);
    }
  }
  return { balances, stock, batches, pnl: { months, rows }, dashboard };
}
