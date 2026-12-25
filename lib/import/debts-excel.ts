/**
 * Reads the separate "Debts" workbook into Debt and DebtTxn rows:
 *   All Debts            active loans (private, bank overdrafts, EMI loans, ECLGS) + "Lending to Others"
 *   Cleared              paid-off loans (kept so old payments stay linked)
 *   Payments from Apr26  the money log (A-E), plus the "Used Loan Amount" table (K-O):
 *                        payments made with loan money, which do not touch the money in hand
 * "Still owed" after import equals the workbook's Remaining column: older repayments that are
 * not in the log go into Paid before.
 */
import ExcelJS from "exceljs";
import { randomUUID } from "crypto";
import { toISO } from "../books/dates";
import type { DebtRec, DebtTxnRec } from "../books/debts";
import { raw, type Raw } from "./excel";

export interface DebtsImport {
  debts: DebtRec[];
  txns: DebtTxnRec[];
  warnings: string[];
  /** Money in hand per the workbook (Payments from Apr26!H5), to check against. */
  workbookBalance: number | null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const s = (v: Raw) => (v === null ? "" : v instanceof Date ? toISO(v) : String(v)).trim();
const n = (v: Raw) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && !isNaN(+v) ? +v : null);

/** Due month / day for lenders whose "Interest Repayment Date" is free text (from the Monthly Interests sheet). */
const DUE_OVERRIDES: Record<string, { month?: number; day?: number | null; frequency?: string; takenOn?: string }> = {
  pkistiaha: { month: 10, day: 17 },
  ksreedhar: { month: 6, day: 14 },
  tkrishnamurthy: { month: 1, day: null, frequency: "Quarterly" },
  chvenkateshwarlu: { month: 4, day: 13 },
  vsatish: { month: 5, day: 1 },
  pratapanisrinu: { month: 4, day: 1 },
  mallaya: { month: 4, day: null, takenOn: "2026-10-01" },
  ukiran: { month: 8, day: 3 },
};

/** Debt name -> account name in the books, where the names differ. */
const ACCOUNT_ALIASES: Record<string, string> = {
  vsatish: "Pallavi Traders",
  mallaya: "U. Mallaya",
  sbibanketc: "SBI Bank - ESHWAR KZJ OD",
  sbibankanandhi: "SBI Bank - Anandi KZJ OD",
  etceclgs: "ECLGS SBI ETC",
  anandhieclgs: "ECLGS SBI ANANDI",
  siddharthaindustries: "Siddrtha Ind",
};

/** Words in a payment's comment -> the debt it was paid to. First match wins. */
const PAYEE_RULES: [RegExp, string][] = [
  [/eclgs.*(anandi|anandhi)|(anandi|anandhi).*eclgs/, "Anandhi ECLGS"],
  [/eclgs.*(eshwar|etc)|(eshwar|etc).*eclgs/, "ETC ECLGS"],
  [/sbi.*(anandi|anandhi)/, "SBI Bank (Anandhi)"],
  [/sbi.*(eshwar|etc)/, "SBI Bank (ETC)"],
  [/credila|education loan/, "HDFC Credila Edu Loan"],
  [/pallavi/, "V Satish"],
  [/\bch\.? ?venkate/, "CH Venkateshwarlu"],
  [/\bk\.? ?venkate/, "K. Venkateshwarlu"],
  [/ram ?narsaya/, "V. Ram Narsaya"],
  [/temple/, "Temple"],
  [/sathya ?nar?a?yana|sathyanaryana/, "V. Sathya Narayana"],
  [/sathyam/, "S Sathyam"],
  [/sridevi/, "S. Sridevi"],
  [/upend[ae]r/, "V Upender"],
  [/murali/, "V Murali"],
  [/krishna ?murthy/, "T. Krishna Murthy"],
  [/sri ?rama/, "Sri Rama Entp"],
  [/krishna reddy/, "P Krishna Reddy"],
  [/sreedhar|sridhar/, "K Sreedhar"],
  [/\bt\.? ?satish/, "T Satish"],
  [/\bv\.? ?satish/, "V Satish"],
  [/thirupatamma/, "G Thirupatamma"],
  [/kist|kisht/, "P KISTIAHA"],
  [/kiran/, "U Kiran"],
  [/vasu/, "T. Vasu"],
  [/mallaya/, "U. Mallaya"],
  [/ramesh/, "B Ramesh"],
  [/maheshwar/, "B. Maheshwar"],
  [/manoj/, "V. Manoj"],
  [/rangaya/, "V. Rangaya"],
  [/veladri/, "B. Veladri"],
  [/ranjith/, "B Ranjith"],
  [/prasadh/, "S Prasadh"],
  [/srinu/, "Pratapani Srinu"],
];

export function matchPayee(text: string, names: Set<string>): string | null {
  const t = text.toLowerCase().replace(/\s+/g, " ");
  for (const [re, name] of PAYEE_RULES) if (re.test(t) && names.has(name)) return name;
  return null;
}

function parseDue(v: Raw): { month: number | null; day: number | null } {
  if (v instanceof Date) return { month: v.getUTCMonth() + 1, day: v.getUTCDate() };
  const t = s(v).toLowerCase();
  if (/every month/.test(t)) return { month: null, day: parseInt(t, 10) || null };
  const m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?[- ]+([a-z]{3})/);
  if (m && MONTHS.includes(m[2])) return { month: MONTHS.indexOf(m[2]) + 1, day: +m[1] };
  for (let i = 0; i < 12; i++) if (t.includes(MONTHS[i])) return { month: i + 1, day: null };
  return { month: null, day: null };
}

function parseFrequency(t: string): string {
  const x = t.toLowerCase();
  if (x.includes("emi")) return "EMI";
  if (x.includes("half")) return "Half yearly";
  if (x.includes("quarter")) return "Quarterly";
  if (x.includes("month")) return "Monthly";
  return "Yearly";
}

/** "Cleared - moved from All Debts, 7-Sep-2026" / "Cleared on 4th March" -> ISO date */
function clearedDate(comment: string, year = 2026): string | null {
  const m = comment.toLowerCase().match(/(\d{1,2})(?:st|nd|rd|th)?[- ]+([a-z]{3})[a-z]*(?:[- ]+(\d{4}))?/);
  if (!m || !MONTHS.includes(m[2])) return null;
  const y = m[3] ? +m[3] : year;
  return `${y}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

function parseDate(v: Raw, prev: string | null, warn: (m: string) => void, where: string): string | null {
  let iso: string | null = null;
  if (v instanceof Date) iso = toISO(v);
  else {
    const t = s(v);
    const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{1,4})$/);
    if (m) iso = `${m[3].padStart(4, "0")}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    else if (/^\d{4}-\d{2}-\d{2}$/.test(t)) iso = t;
  }
  if (!iso) return null;
  const y = +iso.slice(0, 4);
  if (y < 2020 && prev) {
    const fixed = prev.slice(0, 4) + iso.slice(4);
    warn(`${where}: year ${iso.slice(0, 4)} looks like a typo - imported as ${fixed}`);
    iso = fixed;
  }
  return iso;
}

const PERSON: Record<string, string> = { venny: "Venny", sunny: "Sunny", amma: "Amma", nana: "Nana" };

export async function readDebtsWorkbook(file: string, accounts: { id: string; name: string }[]): Promise<DebtsImport> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const warnings: string[] = [];
  const warn = (m: string) => warnings.push(m);
  const sheet = (name: string) => {
    const ws = wb.getWorksheet(name);
    if (!ws) throw new Error(`Sheet "${name}" not found in ${file}`);
    return ws;
  };
  const accByNorm = new Map(accounts.map((a) => [norm(a.name), a.id]));
  const accountFor = (name: string) => {
    const k = norm(name);
    return accByNorm.get(norm(ACCOUNT_ALIASES[k] ?? "")) ?? accByNorm.get(k) ?? null;
  };

  const debts: DebtRec[] = [];
  const taken = new Set<string>();
  // sheet figures, so Paid before can be set once the log is read
  const target = new Map<string, number>(); // id -> still owed per the workbook
  const add = (d: Omit<DebtRec, "id" | "sortOrder" | "accountId" | "coversId"> & { accountName?: string }, owedNow: number) => {
    let name = d.name.replace(/\s+/g, " ").trim();
    if (taken.has(name)) name = `${name} (cleared)`;
    taken.add(name);
    const { accountName, ...rest } = d;
    const rec: DebtRec = { ...rest, name, id: randomUUID(), sortOrder: debts.length + 1, accountId: accountFor(accountName ?? name), coversId: null };
    debts.push(rec);
    target.set(rec.id, owedNow);
    return rec;
  };

  // ---- All Debts
  const all = sheet("All Debts");
  let section: "private" | "bank" | "lent" | "done" = "private";
  for (let r = 2; r <= all.rowCount && section !== "done"; r++) {
    const c = (col: number) => raw(all.getCell(r, col));
    const a = s(c(1));
    if (!a && !(section === "lent" && s(c(2)))) continue;
    if (/^non bank total/i.test(a)) {
      section = "bank";
      continue;
    }
    if (/^bank total/i.test(a) || /^total$/i.test(a)) {
      if (section === "lent") section = "done";
      continue;
    }
    if (/^lending to others/i.test(a)) {
      section = "lent";
      r++; // header row
      continue;
    }
    if (section === "lent") {
      const lentTo = s(c(2));
      const amount = n(c(4));
      if (!amount) continue;
      const nameBase = lentTo || a;
      add(
        {
          name: lentTo ? `${lentTo} - from ${a}` : a,
          kind: "Lent out",
          amount,
          paidBefore: 0,
          rate: n(c(5)) ?? 0,
          frequency: "None",
          dueMonth: null,
          dueDay: null,
          emi: null,
          limit: null,
          takenOn: c(6) instanceof Date ? toISO(c(6) as Date) : null,
          status: "Active",
          clearedOn: null,
          notes: [`Original lender: ${a}`, s(c(3)) && `Source: ${s(c(3))}`].filter(Boolean).join(". "),
          accountName: nameBase,
        },
        amount,
      );
      continue;
    }
    const amount = n(c(2)) ?? 0;
    const remaining = n(c(6)) ?? amount - (n(c(5)) ?? 0);
    let rate = n(c(3)) ?? 0;
    if (rate > 1) rate /= 100;
    const payType = s(c(4));
    const comment = s(c(9));
    const due = parseDue(c(8));
    const key = norm(a);
    const o = DUE_OVERRIDES[key] ?? {};
    if (section === "private") {
      const notes = [s(c(8)) && `Due: ${s(c(8))}`, comment].filter(Boolean).join(". ") || null;
      add(
        {
          name: a,
          kind: "Private loan",
          amount,
          paidBefore: 0,
          rate,
          frequency: o.frequency ?? parseFrequency(payType),
          dueMonth: o.month ?? due.month,
          dueDay: o.day !== undefined ? o.day : due.day,
          emi: null,
          limit: null,
          takenOn: o.takenOn ?? null,
          status: "Active",
          clearedOn: null,
          notes,
        },
        remaining,
      );
    } else {
      const od = /od limit/i.test(comment);
      const emiLoan = /emi/i.test(payType);
      const eclgs = /eclgs/i.test(a);
      add(
        {
          name: a,
          kind: od ? "Overdraft" : emiLoan ? "EMI loan" : "Bank loan",
          amount: od ? remaining : amount,
          paidBefore: 0,
          rate,
          frequency: emiLoan ? "EMI" : "Monthly",
          dueMonth: null,
          dueDay: null,
          emi: null,
          limit: od ? amount : null,
          takenOn: eclgs && /aug-2026/i.test(comment) ? "2026-08-01" : null,
          status: "Active",
          clearedOn: null,
          notes: [payType && !/^monthly( emi)?$/i.test(payType) ? payType : "", od ? "" : comment].filter(Boolean).join(". ") || null,
        },
        remaining,
      );
    }
  }

  // EMIs from the Payoff Analysis sheet
  const payoff = wb.getWorksheet("Payoff Analysis");
  if (payoff) {
    for (let r = 40; r <= 60; r++) {
      const label = s(raw(payoff.getCell(r, 1))).toLowerCase();
      const emi = n(raw(payoff.getCell(r, 5)));
      if (!emi) continue;
      const d = debts.find((x) => x.kind === "EMI loan" && ((label.includes("icici") && /icici/i.test(x.name)) || (label.includes("credila") && /credila/i.test(x.name))));
      if (d) d.emi = emi;
    }
  }
  for (const d of debts) if (d.frequency === "EMI" && !d.emi) warn(`${d.name}: EMI amount not found - type it on the Debts page`);

  // ---- Cleared
  const cl = wb.getWorksheet("Cleared");
  if (cl) {
    for (let r = 2; r <= cl.rowCount; r++) {
      const c = (col: number) => raw(cl.getCell(r, col));
      const a = s(c(1));
      if (!a) continue;
      const amount = Math.max(n(c(2)) ?? 0, n(c(5)) ?? 0);
      if (!amount) continue;
      let rate = n(c(3)) ?? 0;
      if (rate > 1) rate /= 100;
      const payType = s(c(4));
      const comment = [s(c(9)), s(c(10))].filter(Boolean).join(" | ");
      const due = parseDue(c(8));
      add(
        {
          name: a,
          kind: /emi/i.test(payType) ? "EMI loan" : /sbi|bank/i.test(a) ? "Bank loan" : "Private loan",
          amount,
          paidBefore: 0,
          rate,
          frequency: parseFrequency(payType),
          dueMonth: due.month,
          dueDay: due.day,
          emi: null,
          limit: null,
          takenOn: null,
          status: "Cleared",
          clearedOn: clearedDate(comment),
          notes: [s(c(8)) && `Due: ${s(c(8))}`, comment].filter(Boolean).join(". ") || null,
        },
        0,
      );
    }
  }

  // ---- Payments from Apr26
  const names = new Set(debts.map((d) => d.name));
  const idOf = new Map(debts.map((d) => [d.name, d.id]));
  const pay = sheet("Payments from Apr26");
  const txns: DebtTxnRec[] = [];
  let prev: string | null = null;
  let seq = 0;
  for (let r = 2; r <= pay.rowCount; r++) {
    const c = (col: number) => raw(pay.getCell(r, col));
    const amt = n(c(3));
    if (amt === null || amt === 0) continue;
    const where = `Payments row ${r}`;
    let date = parseDate(c(1), prev, warn, where);
    const comment = s(c(4));
    if (!date) {
      date = prev;
      warn(`${where} (${comment || amt}): no date - imported with the date above it (${date})`);
    }
    if (!date) continue;
    prev = date;
    const typeText = s(c(5)).toLowerCase();
    const payee = matchPayee(comment, names);
    const type =
      typeText === "transfer"
        ? "Sent"
        : typeText === "interest"
          ? "Interest"
          : typeText === "principal"
            ? "Principal"
            : typeText === "misc"
              ? "Other"
              : amt > 0
                ? "Sent"
                : payee
                  ? "Interest"
                  : "Other";
    if (!typeText) warn(`${where} (${comment}): no Type - imported as ${type}`);
    if ((type === "Sent") !== amt > 0) warn(`${where} (${comment}): amount sign does not match type ${typeText} - check it`);
    const who = PERSON[s(c(2)).toLowerCase()] ?? (s(c(2)) || (type === "Sent" ? null : "Nana"));
    if ((type === "Interest" || type === "Principal") && !payee) warn(`${where}: could not tell which loan "${comment}" is - left blank`);
    txns.push({
      id: randomUUID(),
      date,
      type,
      person: who,
      amount: Math.abs(amt),
      debtId: type === "Sent" ? null : payee ? idOf.get(payee)! : null,
      forMonth: null,
      fromFund: true,
      note: (comment && !/^money transfer$/i.test(comment) ? comment : null) ?? (c(1) === null ? "(date missing in Excel)" : null),
      seq: ++seq,
    });
  }
  // "Used Loan Amount" table: paid with loan money, not from the money sent
  for (let r = 2; r <= 29; r++) {
    const c = (col: number) => raw(pay.getCell(r, col));
    const amt = n(c(12));
    const date = c(11) instanceof Date ? toISO(c(11) as Date) : null;
    if (!amt || !date) continue;
    const payeeText = s(c(13));
    const payee = matchPayee(payeeText, names);
    if (!payee) warn(`Loan-money table row ${r}: could not tell which loan "${payeeText}" is`);
    txns.push({
      id: randomUUID(),
      date,
      type: /interest/i.test(s(c(14))) ? "Interest" : "Principal",
      person: "Nana",
      amount: amt,
      debtId: payee ? idOf.get(payee)! : null,
      forMonth: null,
      fromFund: false,
      note: ["Paid with loan money", s(c(15))].filter(Boolean).join(" - "),
      seq: ++seq,
    });
  }
  const workbookBalance = n(raw(pay.getCell(5, 8)));

  // ---- Paid before = whatever makes "still owed" equal the workbook's Remaining
  const logged = new Map<string, number>();
  for (const t of txns) if (t.type === "Principal" && t.debtId) logged.set(t.debtId, (logged.get(t.debtId) ?? 0) + t.amount);
  for (const d of debts) {
    const want = target.get(d.id) ?? 0;
    const pb = d.amount - want - (logged.get(d.id) ?? 0);
    if (pb < -0.5) warn(`${d.name}: the log has ${Math.round(-pb)} more principal paid than the workbook's Remaining - check it`);
    d.paidBefore = Math.max(0, Math.round(pb * 100) / 100);
    if (d.status === "Cleared" && !d.clearedOn) {
      const last = txns.filter((t) => t.debtId === d.id && t.type === "Principal").map((t) => t.date).sort().pop();
      d.clearedOn = last ?? null;
    }
  }
  for (const d of debts) if (!d.accountId && d.status === "Active" && d.kind !== "Lent out") warn(`${d.name}: no matching account in the books (Loans check will skip it)`);
  return { debts, txns, warnings, workbookBalance };
}
