"use server";

import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { hash } from "bcryptjs";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { authOptions, liveUser } from "@/lib/auth";
import { GROUPS, SETTING_GST_ACCOUNT } from "./constants";
import { fmtAt, INDIA, isTimeZone, isValidISO, todayIST } from "./dates";
import { zoneFor, zoneKey } from "./time-zone";
import { isSeries, OTHER_SERIES, vchLabel, type VchNumber } from "./voucher";
import { numberFor } from "./voucher-db";
import { loadDebts } from "./debts-load";
import { randomUUID } from "crypto";
import { computeDebts, DEBT_KINDS, FREQUENCIES, readPayoffSettings, SETTING_PAYOFF, splitEmi, TXN_TYPES, type PayoffSettings } from "./debts";
import { isUndoable, planRestore, redoLastFor, restoreTo, sameSnap, toSnap, undoLastFor } from "./undo";

export type Result<T = { id: string }> = { ok: true; data: T } | { ok: false; error: string };

async function requireUser(admin = false) {
  const session = await getServerSession(authOptions);
  // read the login fresh: switched-off people lose access immediately
  const user = await liveUser(session?.user?.id);
  if (!user) throw new Error("Please sign in again");
  if (admin && !user.isAdmin) throw new Error("Only an admin can do this");
  return { id: user.id, name: user.name || user.username };
}

async function audit(
  user: { id: string; name: string },
  action: string,
  entity: string,
  entityId: string,
  summary: string,
  before?: unknown,
  after?: unknown,
) {
  // a save that changed nothing is not a change (and Ctrl+Z should skip it)
  if (action === "update" && before !== undefined && after !== undefined && sameSnap(toSnap(before), toSnap(after))) return;
  await prisma.auditLog.create({
    data: {
      userId: user.id,
      userName: user.name,
      action,
      entity,
      entityId,
      summary,
      before: before === undefined ? undefined : (JSON.parse(JSON.stringify(before)) as Prisma.InputJsonValue),
      after: after === undefined ? undefined : (JSON.parse(JSON.stringify(after)) as Prisma.InputJsonValue),
      // full record copies on both sides (or none = did not exist), so it can be undone
      undoable: isUndoable(entity),
    },
  });
}

async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === "P2002") return { ok: false, error: "That name is already used - names must be unique" };
      if (e.code === "P2003") return { ok: false, error: "It is still used by entries, so it cannot be deleted" };
    }
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong" };
  }
}

const clean = (s: string | null | undefined) => {
  const t = (s ?? "").trim();
  return t === "" ? null : t;
};
const finite = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? null : n);

/**
 * A new row carries an id made by the browser. If the reply to a save got lost (phone locked, no
 * signal) and the row is sent again, it is found by that id and updated - never added twice.
 */
const sentBefore = async (newId: string | null | undefined, count: (id: string) => Promise<number>) =>
  newId && (await count(newId)) ? newId : null;

function revalidateAll() {
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- Daybook entries

export interface EntryInput {
  id?: string | null;
  /** Id to give a new row (see sentBefore). */
  newId?: string;
  date: string | null;
  typeId: string | null;
  fromId: string | null;
  toId: string | null;
  amount: number | null;
  gstRate: number | null;
  gstOverride: number | null;
  billNo: string | null;
  partyId: string | null;
  commodityId: string | null;
  qty: number | null;
  narration: string | null;
}

export async function saveEntry(input: EntryInput): Promise<Result<{ id: string; voucherNo: number } & VchNumber>> {
  return run(async () => {
    const user = await requireUser();
    if (!input.date || !isValidISO(input.date)) throw new Error("Enter a valid date");
    if (!input.typeId) throw new Error("Pick a Transaction Type");
    if (!input.fromId || !input.toId) throw new Error("Fill FROM and TO");
    const amount = finite(input.amount);
    if (amount === null) throw new Error("Enter the amount");
    const data = {
      date: new Date(input.date),
      typeId: input.typeId,
      fromId: input.fromId,
      toId: input.toId,
      amount,
      gstRate: finite(input.gstRate),
      gstOverride: finite(input.gstOverride),
      billNo: clean(input.billNo),
      partyId: input.partyId || null,
      commodityId: input.commodityId || null,
      qty: finite(input.qty) || null,
      narration: clean(input.narration),
      updatedById: user.id,
    };
    const { typeId, date } = input;
    const reply = (e: { id: string; voucherNo: number } & VchNumber) => ({
      id: e.id,
      voucherNo: e.voucherNo,
      vchSeries: e.vchSeries,
      vchYear: e.vchYear,
      vchNo: e.vchNo,
    });
    const id = input.id || (await sentBefore(input.newId, (x) => prisma.entry.count({ where: { id: x } })));
    if (id) {
      const before = await prisma.entry.findUniqueOrThrow({ where: { id } });
      const e = await prisma.$transaction(async (tx) =>
        tx.entry.update({ where: { id }, data: { ...data, ...(await numberFor(tx, typeId, date, before)) } }),
      );
      await audit(user, "update", "entry", e.id, `Changed ${vchLabel(e)}`, before, e);
      revalidateAll();
      return reply(e);
    }
    const e = await prisma.$transaction(async (tx) =>
      tx.entry.create({ data: { ...data, ...(await numberFor(tx, typeId, date)), id: input.newId, createdById: user.id } }),
    );
    await audit(user, "create", "entry", e.id, `Added ${vchLabel(e)}`, undefined, e);
    revalidateAll();
    return reply(e);
  });
}

export async function deleteEntry(id: string): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const before = await prisma.entry.delete({ where: { id } });
    await audit(user, "delete", "entry", id, `Deleted ${vchLabel(before)}`, before);
    revalidateAll();
    return { id };
  });
}

// ---------------------------------------------------------------- Masters (accounts)

export interface AccountInput {
  id?: string | null;
  name: string;
  group: string;
  openingBalance: number | null;
  creditDays: number | null;
  phone: string | null;
  notes: string | null;
  interestRate: number | null;
  debtsSheetBalance: number | null;
  isFinanceCost: boolean;
  isActive: boolean;
}

export async function saveAccount(input: AccountInput): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const name = clean(input.name);
    if (!name) throw new Error("Enter the account name");
    if (!(GROUPS as readonly string[]).includes(input.group)) throw new Error("Pick a group");
    const data = {
      name,
      group: input.group,
      openingBalance: finite(input.openingBalance) ?? 0,
      creditDays: finite(input.creditDays),
      phone: clean(input.phone),
      notes: clean(input.notes),
      interestRate: finite(input.interestRate),
      debtsSheetBalance: finite(input.debtsSheetBalance),
      isFinanceCost: !!input.isFinanceCost,
      isActive: input.isActive !== false,
    };
    if (input.id) {
      const before = await prisma.account.findUniqueOrThrow({ where: { id: input.id } });
      const a = await prisma.account.update({ where: { id: input.id }, data });
      await audit(user, "update", "account", a.id, `Changed account ${a.name}`, before, a);
      revalidateAll();
      return { id: a.id };
    }
    const max = await prisma.account.aggregate({ _max: { sortOrder: true } });
    const a = await prisma.account.create({ data: { ...data, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    await audit(user, "create", "account", a.id, `Added account ${a.name}`, undefined, a);
    revalidateAll();
    return { id: a.id };
  });
}

export async function deleteAccount(id: string): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const used = await prisma.entry.count({ where: { OR: [{ fromId: id }, { toId: id }, { partyId: id }] } });
    if (used) throw new Error(`Used in ${used} Daybook entries - untick "Active" instead of deleting`);
    const before = await prisma.account.delete({ where: { id } });
    await audit(user, "delete", "account", id, `Deleted account ${before.name}`, before);
    revalidateAll();
    return { id };
  });
}

// ---------------------------------------------------------------- Processing batches

export interface BatchInput {
  id?: string | null;
  /** Id to give a new row (see sentBefore). */
  newId?: string;
  batchNo: string;
  date: string | null;
  millId: string | null;
  inputCommodityId: string | null;
  inputQty: number | null;
  outputCommodityId: string | null;
  outputQty: number | null;
  notes: string | null;
}

export async function saveBatch(input: BatchInput): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const batchNo = clean(input.batchNo);
    if (!batchNo) throw new Error("Enter the Batch No");
    if (!input.inputCommodityId) throw new Error("Pick the INPUT commodity");
    if (input.date && !isValidISO(input.date)) throw new Error("Enter a valid date");
    const data = {
      batchNo,
      date: input.date ? new Date(input.date) : null,
      millId: input.millId || null,
      inputCommodityId: input.inputCommodityId,
      inputQty: finite(input.inputQty) ?? 0,
      outputCommodityId: input.outputCommodityId || null,
      outputQty: finite(input.outputQty),
      notes: clean(input.notes),
    };
    const id = input.id || (await sentBefore(input.newId, (x) => prisma.batch.count({ where: { id: x } })));
    if (id) {
      const before = await prisma.batch.findUniqueOrThrow({ where: { id } });
      const b = await prisma.batch.update({ where: { id }, data });
      await audit(user, "update", "batch", b.id, `Changed batch ${b.batchNo}`, before, b);
      revalidateAll();
      return { id: b.id };
    }
    const max = await prisma.batch.aggregate({ _max: { sortOrder: true } });
    const b = await prisma.batch.create({ data: { ...data, id: input.newId, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    await audit(user, "create", "batch", b.id, `Added batch ${b.batchNo}`, undefined, b);
    revalidateAll();
    return { id: b.id };
  });
}

export async function deleteBatch(id: string): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const before = await prisma.batch.delete({ where: { id } });
    await audit(user, "delete", "batch", id, `Deleted batch ${before.batchNo}`, before);
    revalidateAll();
    return { id };
  });
}

// ---------------------------------------------------------------- Commodities (Stock sheet inputs)

export interface CommodityInput {
  id?: string | null;
  name: string;
  unit: string;
  openingQty: number | null;
  openingRate: number | null;
  otherLoss: number | null;
}

export async function saveCommodity(input: CommodityInput): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const name = clean(input.name);
    if (!name) throw new Error("Enter the commodity name");
    const data = {
      name,
      unit: clean(input.unit) ?? "Quintal",
      openingQty: finite(input.openingQty) ?? 0,
      openingRate: finite(input.openingRate) ?? 0,
      otherLoss: finite(input.otherLoss) ?? 0,
    };
    if (input.id) {
      const before = await prisma.commodity.findUniqueOrThrow({ where: { id: input.id } });
      const c = await prisma.commodity.update({ where: { id: input.id }, data });
      await audit(user, "update", "commodity", c.id, `Changed commodity ${c.name}`, before, c);
      revalidateAll();
      return { id: c.id };
    }
    const max = await prisma.commodity.aggregate({ _max: { sortOrder: true } });
    const c = await prisma.commodity.create({ data: { ...data, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    await audit(user, "create", "commodity", c.id, `Added commodity ${c.name}`, undefined, c);
    revalidateAll();
    return { id: c.id };
  });
}

export async function deleteCommodity(id: string): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const used =
      (await prisma.entry.count({ where: { commodityId: id } })) +
      (await prisma.batch.count({ where: { OR: [{ inputCommodityId: id }, { outputCommodityId: id }] } }));
    if (used) throw new Error(`Used in ${used} entries/batches, so it cannot be deleted`);
    const before = await prisma.commodity.delete({ where: { id } });
    await audit(user, "delete", "commodity", id, `Deleted commodity ${before.name}`, before);
    revalidateAll();
    return { id };
  });
}

// ---------------------------------------------------------------- Rules (transaction types)

export interface TxnTypeInput {
  id?: string | null;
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
}

export async function saveTxnType(input: TxnTypeInput): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const name = clean(input.name);
    if (!name) throw new Error("Enter the transaction type name");
    const valid = (g: string[]) => g.filter((x) => (GROUPS as readonly string[]).includes(x));
    const data = {
      name,
      fromGroups: valid(input.fromGroups ?? []),
      toGroups: valid(input.toGroups ?? []),
      needsQty: !!input.needsQty,
      needsBill: !!input.needsBill,
      needsBatch: !!input.needsBatch,
      needsParty: !!input.needsParty,
      needsNarration: !!input.needsNarration,
      vchSeries: isSeries(input.vchSeries) ? input.vchSeries : OTHER_SERIES,
      isActive: input.isActive !== false,
    };
    if (input.id) {
      const before = await prisma.txnType.findUniqueOrThrow({ where: { id: input.id } });
      const t = await prisma.txnType.update({ where: { id: input.id }, data });
      await audit(user, "update", "txnType", t.id, `Changed rule ${t.name}`, before, t);
      revalidateAll();
      return { id: t.id };
    }
    const max = await prisma.txnType.aggregate({ _max: { sortOrder: true } });
    const t = await prisma.txnType.create({ data: { ...data, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    await audit(user, "create", "txnType", t.id, `Added rule ${t.name}`, undefined, t);
    revalidateAll();
    return { id: t.id };
  });
}

export async function deleteTxnType(id: string): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const used = await prisma.entry.count({ where: { typeId: id } });
    if (used) throw new Error(`Used in ${used} Daybook entries - untick "Active" instead of deleting`);
    const before = await prisma.txnType.delete({ where: { id } });
    await audit(user, "delete", "txnType", id, `Deleted rule ${before.name}`, before);
    revalidateAll();
    return { id };
  });
}

// ---------------------------------------------------------------- Settings & users

export async function setGstAccount(accountId: string): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const before = await prisma.setting.findUnique({ where: { key: SETTING_GST_ACCOUNT } });
    const after = await prisma.setting.upsert({
      where: { key: SETTING_GST_ACCOUNT },
      update: { value: accountId },
      create: { key: SETTING_GST_ACCOUNT, value: accountId },
    });
    await audit(user, before ? "update" : "create", "setting", SETTING_GST_ACCOUNT, "Changed the GST account", before ?? undefined, after);
    revalidateAll();
    return { id: accountId };
  });
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cleanEmail = (e: string | null | undefined) => {
  const v = (e ?? "").trim().toLowerCase();
  if (!v) return null;
  if (!EMAIL.test(v)) throw new Error(`"${v}" is not an email address`);
  return v;
};

/** Add a login: a password, a Google email, or both. */
export async function createUser(input: { username: string; name: string; email?: string; password?: string; isAdmin: boolean }): Promise<Result> {
  return run(async () => {
    const admin = await requireUser(true);
    const email = cleanEmail(input.email);
    const username = clean(input.username)?.toLowerCase() ?? email?.split("@")[0];
    if (!username) throw new Error("Enter a username or an email");
    const password = input.password ?? "";
    if (!email && !password) throw new Error("Give a password, or a Google email to sign in with");
    if (password && password.length < 6) throw new Error("Password must be at least 6 characters");
    const u = await prisma.user.create({
      data: {
        username,
        email,
        name: clean(input.name) ?? username,
        passwordHash: password ? await hash(password, 12) : null,
        isAdmin: !!input.isAdmin,
      },
    });
    await audit(admin, "create", "user", u.id, `Added login ${u.username}${email ? ` (${email})` : ""}`);
    revalidatePath("/settings");
    return { id: u.id };
  });
}

export async function updateUser(
  id: string,
  input: { isActive?: boolean; isAdmin?: boolean; password?: string; email?: string | null },
): Promise<Result> {
  return run(async () => {
    const admin = await requireUser(true);
    if (id === admin.id && (input.isActive === false || input.isAdmin === false))
      throw new Error("You cannot remove your own access");
    if (input.password !== undefined && input.password.length < 6) throw new Error("Password must be at least 6 characters");
    const u = await prisma.user.update({
      where: { id },
      data: {
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.isAdmin !== undefined ? { isAdmin: input.isAdmin } : {}),
        ...(input.password ? { passwordHash: await hash(input.password, 12) } : {}),
        ...(input.email !== undefined ? { email: cleanEmail(input.email) } : {}),
      },
    });
    const what = input.password ? " (new password)" : input.email !== undefined ? ` (Google email: ${u.email ?? "removed"})` : "";
    await audit(admin, "update", "user", u.id, `Changed login ${u.username}${what}`);
    revalidatePath("/settings");
    return { id: u.id };
  });
}

/**
 * Remove a login for good. Their past changes stay in Edit history (it keeps the name as text).
 * You cannot delete yourself, nor the last active admin.
 */
export async function deleteUser(id: string): Promise<Result> {
  return run(async () => {
    const admin = await requireUser(true);
    if (id === admin.id) throw new Error("You cannot delete your own login");
    const u = await prisma.user.findUniqueOrThrow({ where: { id } });
    if (u.isAdmin && u.isActive) {
      const admins = await prisma.user.count({ where: { isAdmin: true, isActive: true } });
      if (admins <= 1) throw new Error("Keep at least one admin");
    }
    await prisma.user.delete({ where: { id } });
    const { passwordHash: _ignored, ...before } = u;
    await audit(admin, "delete", "user", u.id, `Deleted login ${u.username}${u.email ? ` (${u.email})` : ""}`, before);
    revalidatePath("/settings");
    return { id };
  });
}

// ---------------------------------------------------------------- Debts (family debt tracking)

export interface DebtInput {
  id?: string | null;
  /** Id to give a new row (see sentBefore). */
  newId?: string;
  name: string;
  kind: string;
  amount: number | null;
  paidBefore: number | null;
  rate: number | null;
  frequency: string;
  dueMonth: number | null;
  dueDay: number | null;
  emi: number | null;
  limit: number | null;
  takenOn: string | null;
  settledTo: string | null;
  status: string;
  clearedOn: string | null;
  accountId: string | null;
  coversId: string | null;
  notes: string | null;
}

export async function saveDebt(input: DebtInput): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const name = clean(input.name);
    if (!name) throw new Error("Enter the lender's name");
    if (!(DEBT_KINDS as readonly string[]).includes(input.kind)) throw new Error("Pick what kind of loan it is");
    if (!(FREQUENCIES as readonly string[]).includes(input.frequency)) throw new Error("Pick how often interest is paid");
    for (const d of [input.takenOn, input.settledTo, input.clearedOn]) if (d && !isValidISO(d)) throw new Error("Enter a valid date");
    const month = finite(input.dueMonth);
    const day = finite(input.dueDay);
    if (month !== null && (month < 1 || month > 12)) throw new Error("Due month must be 1 to 12");
    if (day !== null && (day < 1 || day > 31)) throw new Error("Due day must be 1 to 31");
    const data = {
      name,
      kind: input.kind,
      amount: finite(input.amount) ?? 0,
      paidBefore: finite(input.paidBefore) ?? 0,
      rate: finite(input.rate) ?? 0,
      frequency: input.frequency,
      dueMonth: month === null ? null : Math.round(month),
      dueDay: day === null ? null : Math.round(day),
      emi: finite(input.emi),
      limit: finite(input.limit),
      takenOn: input.takenOn ? new Date(input.takenOn) : null,
      settledTo: input.settledTo ? new Date(input.settledTo) : null,
      status: input.status === "Cleared" ? "Cleared" : "Active",
      clearedOn: input.clearedOn ? new Date(input.clearedOn) : null,
      accountId: input.accountId || null,
      coversId: input.kind === "Lent out" ? input.coversId || null : null,
      notes: clean(input.notes),
    };
    const id = input.id || (await sentBefore(input.newId, (x) => prisma.debt.count({ where: { id: x } })));
    if (id) {
      const before = await prisma.debt.findUniqueOrThrow({ where: { id } });
      // a linked overdraft shows its Daybook balance: that is worked out, not saved
      const linked = data.kind === "Overdraft" && data.accountId && data.accountId === before.accountId;
      const d = await prisma.debt.update({ where: { id }, data: linked ? { ...data, amount: before.amount } : data });
      await audit(user, "update", "debt", d.id, `Changed debt ${d.name}`, before, d);
      revalidateAll();
      return { id: d.id };
    }
    const max = await prisma.debt.aggregate({ _max: { sortOrder: true } });
    const d = await prisma.debt.create({ data: { ...data, id: input.newId, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    await audit(user, "create", "debt", d.id, `Added debt ${d.name}`, undefined, d);
    revalidateAll();
    return { id: d.id };
  });
}

export async function deleteDebt(id: string): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const used = await prisma.debtTxn.count({ where: { debtId: id } });
    if (used) throw new Error(`${used} payment(s) in the money log name this loan - set Status to Cleared instead`);
    const before = await prisma.debt.delete({ where: { id } });
    await audit(user, "delete", "debt", id, `Deleted debt ${before.name}`, before);
    revalidateAll();
    return { id };
  });
}

export interface DebtTxnInput {
  id?: string | null;
  /** Id to give a new row (see sentBefore). */
  newId?: string;
  date: string | null;
  type: string;
  person: string | null;
  amount: number | null;
  debtId: string | null;
  forMonth: string | null;
  fromFund: boolean;
  note: string | null;
}

export async function saveDebtTxn(input: DebtTxnInput): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    if (!input.date || !isValidISO(input.date)) throw new Error("Enter the date");
    if (!(TXN_TYPES as readonly string[]).includes(input.type)) throw new Error("Pick the type: Sent, Interest, Principal or Other");
    const amount = finite(input.amount);
    if (!amount || amount <= 0) throw new Error("Enter the amount (always positive - the type says which way it went)");
    if (input.type === "Principal" && !input.debtId) throw new Error("Pick which loan the principal was paid to");
    if (input.forMonth && !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.forMonth)) throw new Error("For month must look like 2026-05");
    const data = {
      date: new Date(input.date),
      type: input.type,
      person: clean(input.person),
      amount,
      debtId: input.type === "Sent" ? null : input.debtId || null,
      forMonth: input.type === "Interest" ? input.forMonth || null : null,
      fromFund: input.type === "Sent" ? true : input.fromFund !== false,
      note: clean(input.note),
    };
    const label = `${input.type} ${amount} on ${input.date}`;
    const id = input.id || (await sentBefore(input.newId, (x) => prisma.debtTxn.count({ where: { id: x } })));
    if (id) {
      const before = await prisma.debtTxn.findUniqueOrThrow({ where: { id } });
      const t = await prisma.debtTxn.update({ where: { id }, data });
      await audit(user, "update", "debtTxn", t.id, `Changed money log: ${label}`, before, t);
      revalidateAll();
      return { id: t.id };
    }
    const t = await prisma.debtTxn.create({ data: { ...data, id: input.newId } });
    await audit(user, "create", "debtTxn", t.id, `Added to money log: ${label}`, undefined, t);
    revalidateAll();
    return { id: t.id };
  });
}

export async function deleteDebtTxn(id: string): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const before = await prisma.debtTxn.delete({ where: { id } });
    await audit(user, "delete", "debtTxn", id, `Deleted from money log: ${before.type} ${before.amount}`, before);
    revalidateAll();
    return { id };
  });
}

/**
 * "Paid" beside an EMI on the Interest due page: adds the money sent and the EMI paid with it, so the money in
 * hand does not move. This month's EMI is split into interest and principal, so what is owed comes down.
 */
export async function payEmi(input: { debtId: string; month: string; date: string; amount: number; person: string }): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    if (!isValidISO(input.date)) throw new Error("Enter the date");
    if (input.date > todayIST()) throw new Error("That date has not come yet");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month) || input.month > todayIST().slice(0, 7)) throw new Error("That month has not come yet");
    const amount = finite(input.amount);
    if (!amount || amount <= 0) throw new Error("Enter the EMI amount");
    const person = clean(input.person);
    if (!person) throw new Error("Pick who paid it");
    const { debts, txns } = await loadDebts();
    const row = computeDebts(debts, txns).find((r) => r.debt.id === input.debtId);
    if (!row || row.debt.frequency !== "EMI" || row.debt.status === "Cleared") throw new Error("That is not an active EMI loan");
    const { interest, principal } = splitEmi(amount, row.remaining, row.debt.rate, input.month < todayIST().slice(0, 7));
    const base = { date: new Date(input.date), person, fromFund: true, note: `${row.debt.name} EMI` };
    const lines = [
      { ...base, type: "Sent", amount, debtId: null, forMonth: null },
      { ...base, type: "Interest", amount: interest, debtId: row.debt.id, forMonth: input.month },
      ...(principal > 0 ? [{ ...base, type: "Principal", amount: principal, debtId: row.debt.id, forMonth: null }] : []),
    ];
    const id = await prisma.$transaction(async (tx) => {
      // one at a time per loan, so a double tap or two phones cannot add the same EMI twice
      await tx.$queryRaw`SELECT id FROM book_debts WHERE id = ${row.debt.id} FOR UPDATE`;
      const next = new Date(`${input.month}-01T00:00:00Z`);
      next.setUTCMonth(next.getUTCMonth() + 1);
      const there = await tx.debtTxn.count({
        where: {
          debtId: row.debt.id,
          type: "Interest",
          OR: [{ forMonth: input.month }, { forMonth: null, date: { gte: new Date(`${input.month}-01`), lt: next } }],
        },
      });
      if (there) throw new Error("This month's EMI is already in the money log");
      const groupId = randomUUID();
      const at = Date.now();
      let first = "";
      for (const [i, data] of lines.entries()) {
        const t = await tx.debtTxn.create({ data: { ...data, createdAt: new Date(at + i) } });
        first ||= t.id;
        await tx.auditLog.create({
          data: {
            userId: user.id,
            userName: user.name,
            action: "create",
            entity: "debtTxn",
            entityId: t.id,
            summary: `Added to money log: ${data.type} ${data.amount} on ${input.date} (${row.debt.name} EMI)`,
            after: JSON.parse(JSON.stringify(t)) as Prisma.InputJsonValue,
            undoable: true,
            groupId,
            at: new Date(at + i),
          },
        });
      }
      return first;
    });
    revalidateAll();
    return { id };
  });
}

export async function savePayoffSettings(input: PayoffSettings): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const value = JSON.stringify(readPayoffSettings(JSON.stringify(input)));
    const before = await prisma.setting.findUnique({ where: { key: SETTING_PAYOFF } });
    const after = await prisma.setting.upsert({ where: { key: SETTING_PAYOFF }, create: { key: SETTING_PAYOFF, value }, update: { value } });
    await audit(user, before ? "update" : "create", "setting", SETTING_PAYOFF, "Changed the payoff plan money", before ?? undefined, after);
    revalidateAll();
    return { id: SETTING_PAYOFF };
  });
}

// ---------------------------------------------------------------- Undo / redo / go back to a date

/** Ctrl+Z: undo your last change. */
export async function undoLast(): Promise<Result<{ what: string | null }>> {
  return run(async () => {
    const what = await undoLastFor(await requireUser());
    if (what) revalidateAll();
    return { what };
  });
}

/** Ctrl+Y: redo what you last undid. */
export async function redoLast(): Promise<Result<{ what: string | null }>> {
  return run(async () => {
    const what = await redoLastFor(await requireUser());
    if (what) revalidateAll();
    return { what };
  });
}


function readWhen(iso: string): Date {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) throw new Error("Pick a date and time");
  if (at > new Date()) throw new Error("That time is in the future");
  return at;
}

export interface RestorePreview {
  when: string;
  changes: number;
  people: string[];
  records: { what: string; how: string }[];
}

/** What going back to that time would do - changes nothing. */
export async function previewRestore(iso: string): Promise<Result<RestorePreview>> {
  return run(async () => {
    const user = await requireUser();
    const at = readWhen(iso);
    const plan = await planRestore(at);
    return { when: fmtAt(at, await zoneFor(user.id)), changes: plan.changes, people: plan.people, records: plan.records };
  });
}

/** Put the books back to how they were at that time. Logins are not touched. Ctrl+Z undoes it. */
export async function restoreBooks(iso: string): Promise<Result<{ count: number }>> {
  return run(async () => {
    const user = await requireUser();
    const at = readWhen(iso);
    const count = await restoreTo(user, at, fmtAt(at, await zoneFor(user.id)));
    revalidateAll();
    return { count };
  });
}

/** Your own choice: show times in India time (null) or in your time zone. Only changes what you see. */
export async function setMyTimeZone(zone: string | null): Promise<Result> {
  return run(async () => {
    const user = await requireUser();
    const key = zoneKey(user.id);
    if (!zone || zone === INDIA) await prisma.setting.deleteMany({ where: { key } });
    else {
      if (!isTimeZone(zone)) throw new Error("Unknown time zone");
      await prisma.setting.upsert({ where: { key }, create: { key, value: zone }, update: { value: zone } });
    }
    revalidateAll();
    return { id: key };
  });
}
