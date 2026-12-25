/**
 * Undo, redo and "go back to a date", built on the Edit history (AuditLog).
 *
 * Every change saves a full copy of the record before and after it. So:
 *  - undo   = put the record back to its `before` copy (only if nobody changed it since),
 *  - redo   = undo the undo,
 *  - go back to time T = for every record changed after T, put back the `before` copy of the
 *    FIRST change after T - that is exactly how the record looked at T.
 * Each of these is itself written to the Edit history, so it can be undone too.
 *
 * Logins (who has access) are never undone or rolled back.
 */
import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { vchLabel } from "./voucher";
import { fixNumber } from "./voucher-db";

/** What can be undone, parents before children (the order records are put back in). */
export const UNDOABLE = ["account", "commodity", "txnType", "setting", "debt", "batch", "entry", "debtTxn"] as const;
export type Entity = (typeof UNDOABLE)[number];
export const isUndoable = (e: string): e is Entity => (UNDOABLE as readonly string[]).includes(e);

type Snap = Record<string, unknown> | null;
type Tx = Prisma.TransactionClient;
type AuditRow = Prisma.AuditLogGetPayload<object>;
interface Who {
  id: string;
  name: string;
}
interface Delegate {
  findUnique(a: { where: object }): Promise<unknown>;
  upsert(a: { where: object; create: object; update: object }): Promise<unknown>;
  delete(a: { where: object }): Promise<unknown>;
}

const delegate = (tx: Tx, e: Entity) => (tx as unknown as Record<Entity, Delegate>)[e];
const whereOf = (e: Entity, id: string) => (e === "setting" ? { key: id } : { id });

/** A record as plain JSON - the same form the Edit history stores. */
export const toSnap = (v: unknown): Snap => (v == null ? null : (JSON.parse(JSON.stringify(v)) as Snap));
const asSnap = (v: Prisma.JsonValue | null): Snap =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

// Times and who-saved-it don't count as a difference.
const IGNORE = new Set(["updatedAt", "updatedById", "createdAt"]);
// Columns added later: a copy saved before then does not have them, which is not a difference.
const ADDED_LATER = new Set(["needsNarration", "vchSeries", "vchYear", "vchNo", "coversId"]);

/** Same record contents? */
export function sameSnap(a: Snap, b: Snap): boolean {
  if (!a || !b) return !a && !b;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (IGNORE.has(k) || (ADDED_LATER.has(k) && !(k in a && k in b))) continue;
    if (JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)) return false;
  }
  return true;
}

async function current(tx: Tx, e: Entity, id: string): Promise<Snap> {
  return toSnap(await delegate(tx, e).findUnique({ where: whereOf(e, id) }));
}

interface Put {
  entity: Entity;
  id: string;
  to: Snap;
}

/**
 * Put several records into the given states. Removals go children-first and put-backs
 * parents-first, so links between them (an entry's accounts) are always there.
 */
async function putAll(tx: Tx, puts: Put[]) {
  const rank = (e: Entity) => UNDOABLE.indexOf(e);
  for (const p of puts.filter((p) => !p.to).sort((a, b) => rank(b.entity) - rank(a.entity))) {
    const d = delegate(tx, p.entity);
    const where = whereOf(p.entity, p.id);
    if (await d.findUnique({ where })) await d.delete({ where });
  }
  for (const p of puts.filter((p) => p.to).sort((a, b) => rank(a.entity) - rank(b.entity))) {
    const data = { ...p.to! };
    delete data.updatedAt;
    await delegate(tx, p.entity).upsert({ where: whereOf(p.entity, p.id), create: data, update: data });
    if (p.entity === "entry" && !data.vchNo) await fixNumber(tx, p.id);
  }
}

/** A short name for a record, for the history ("S-0012", "account Ramesh"). */
export function describe(e: Entity, s: Snap, id: string): string {
  const v = (k: string) => (s?.[k] == null ? "" : String(s[k]));
  switch (e) {
    case "entry":
      return s ? vchLabel(s) : "an entry";
    case "account":
      return `account ${v("name") || id}`;
    case "commodity":
      return `commodity ${v("name") || id}`;
    case "txnType":
      return `rule ${v("name") || id}`;
    case "batch":
      return `batch ${v("batchNo") || id}`;
    case "debt":
      return `debt ${v("name") || id}`;
    case "debtTxn":
      return `money log ${v("type")} ${v("amount")}`.trim();
    case "setting":
      return id === "gstAccountId" ? "the GST account" : "the payoff plan money";
  }
}

// ---------------------------------------------------------------- undo / redo

/** Undo / redo rows (and restores) are themselves undoable; a fresh edit clears redo. */
const FRESH = ["create", "update", "delete", "restore"];

async function withGroup(row: AuditRow): Promise<AuditRow[]> {
  if (!row.groupId) return [row];
  return prisma.auditLog.findMany({ where: { groupId: row.groupId, undoneAt: null }, orderBy: { at: "desc" } });
}

async function undoTarget(userId: string) {
  const last = await prisma.auditLog.findFirst({
    where: { userId, undoable: true, undoneAt: null, action: { not: "undo" } },
    orderBy: [{ at: "desc" }, { id: "desc" }],
  });
  return last ? withGroup(last) : null;
}

async function redoTarget(userId: string) {
  const last = await prisma.auditLog.findFirst({
    where: { userId, undoable: true, undoneAt: null, action: "undo" },
    orderBy: [{ at: "desc" }, { id: "desc" }],
  });
  if (!last) return null;
  const newer = await prisma.auditLog.count({ where: { userId, at: { gt: last.at }, action: { in: FRESH } } });
  return newer ? null : withGroup(last);
}

/** "Changed V-0012", or "Went back to 20 Dec, 6:00 pm (5 changes)" for a group. */
function label(rows: AuditRow[]): string {
  const strip = (s: string) => s.replace(/^(Undid|Redid): /, "");
  if (rows.length === 1) return strip(rows[0].summary);
  return `${strip(rows[0].summary).split(": ")[0]} (${rows.length} changes)`;
}

export interface UndoState {
  undo: { id: string; label: string } | null;
  redo: { id: string; label: string } | null;
}

/** What Ctrl+Z / Ctrl+Y would do now for this person. */
export async function undoState(userId: string): Promise<UndoState> {
  const [u, r] = await Promise.all([undoTarget(userId), redoTarget(userId)]);
  return {
    undo: u?.length ? { id: u[0].id, label: label(u) } : null,
    redo: r?.length ? { id: r[0].id, label: label(r) } : null,
  };
}

/** Reverse a set of changes (one undo step). Fails, changing nothing, if a record was changed since. */
async function reverse(user: Who, rows: AuditRow[], action: "undo" | "redo"): Promise<string> {
  const groupId = rows.length > 1 ? randomUUID() : null;
  const what = label(rows);
  await prisma.$transaction(async (tx) => {
    const puts: Put[] = [];
    for (const row of rows) {
      if (!isUndoable(row.entity)) throw new Error("That change cannot be undone");
      const now = await current(tx, row.entity, row.entityId);
      if (!sameSnap(now, asSnap(row.after))) {
        const by = await tx.auditLog.findFirst({
          where: { entity: row.entity, entityId: row.entityId, at: { gt: row.at } },
          orderBy: { at: "desc" },
        });
        throw new Error(
          `Can't ${action}: ${describe(row.entity, now ?? asSnap(row.before), row.entityId)} was changed again` +
            (by?.userName ? ` by ${by.userName}` : "") +
            " after that. Fix it by hand, or use Edit history to go back to a time.",
        );
      }
      puts.push({ entity: row.entity, id: row.entityId, to: asSnap(row.before) });
    }
    await putAll(tx, puts);
    const at = new Date();
    for (const row of rows) {
      await tx.auditLog.create({
        data: {
          userId: user.id,
          userName: user.name,
          action,
          entity: row.entity,
          entityId: row.entityId,
          summary: `${action === "undo" ? "Undid" : "Redid"}: ${row.summary.replace(/^(Undid|Redid): /, "")}`,
          before: (row.after ?? Prisma.DbNull) as Prisma.InputJsonValue,
          after: (row.before ?? Prisma.DbNull) as Prisma.InputJsonValue,
          undoable: true,
          undoOf: row.id,
          groupId,
          at,
        },
      });
    }
    await tx.auditLog.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { undoneAt: at } });
  });
  return what;
}

/** Ctrl+Z: undo this person's last change. Returns what was undone, or null if there is nothing. */
export async function undoLastFor(user: Who): Promise<string | null> {
  const rows = await undoTarget(user.id);
  return rows?.length ? reverse(user, rows, "undo") : null;
}

/** Ctrl+Y: redo what this person last undid. */
export async function redoLastFor(user: Who): Promise<string | null> {
  const rows = await redoTarget(user.id);
  return rows?.length ? reverse(user, rows, "redo") : null;
}

// ---------------------------------------------------------------- go back to a date

/** The earliest time we can go back to: the last full Excel import replaced everything. */
export async function restoreFloor(): Promise<Date | null> {
  const imp = await prisma.auditLog.findFirst({ where: { action: "import" }, orderBy: { at: "desc" } });
  return imp?.at ?? null;
}

export interface RestorePlan {
  /** Changes that would be reversed. */
  changes: number;
  people: string[];
  /** Records that would be put back, removed or changed back. */
  records: { what: string; how: "put back" | "removed" | "changed back" }[];
  puts: Put[];
}

/** What going back to `at` would do (nothing is changed). */
export async function planRestore(at: Date): Promise<RestorePlan> {
  const floor = await restoreFloor();
  if (floor && at < floor) {
    throw new Error("The books were re-imported from Excel after that time, so they can't go back that far");
  }
  const after = await prisma.auditLog.findMany({ where: { at: { gt: at } }, orderBy: [{ at: "asc" }, { id: "asc" }] });
  const first = new Map<string, AuditRow>();
  for (const row of after) {
    if (!isUndoable(row.entity)) continue;
    // settings were saved in an older form before undo existed: skip those
    if (row.entity === "setting" && !row.undoable) continue;
    const k = `${row.entity}\u0000${row.entityId}`;
    if (!first.has(k)) first.set(k, row);
  }
  const puts: Put[] = [];
  const records: RestorePlan["records"] = [];
  for (const row of first.values()) {
    const e = row.entity as Entity;
    const then = asSnap(row.before);
    const now = await current(prisma, e, row.entityId);
    if (sameSnap(now, then)) continue;
    puts.push({ entity: e, id: row.entityId, to: then });
    records.push({ what: describe(e, then ?? now, row.entityId), how: !then ? "removed" : !now ? "put back" : "changed back" });
  }
  const people = [...new Set(after.filter((r) => isUndoable(r.entity)).map((r) => r.userName ?? "someone"))];
  return { changes: after.filter((r) => isUndoable(r.entity)).length, people, records, puts };
}

/** Put the books back to how they were at `at`. One group in the history, so Ctrl+Z undoes all of it. */
export async function restoreTo(user: Who, at: Date, whenText: string): Promise<number> {
  const plan = await planRestore(at);
  if (!plan.puts.length) return 0;
  const groupId = randomUUID();
  await prisma.$transaction(
    async (tx) => {
      const nowAt = new Date();
      for (const p of plan.puts) {
        const now = await current(tx, p.entity, p.id);
        await tx.auditLog.create({
          data: {
            userId: user.id,
            userName: user.name,
            action: "restore",
            entity: p.entity,
            entityId: p.id,
            summary: `Went back to ${whenText}: ${describe(p.entity, p.to ?? now, p.id)}`,
            before: (now ?? Prisma.DbNull) as Prisma.InputJsonValue,
            after: (p.to ?? Prisma.DbNull) as Prisma.InputJsonValue,
            undoable: true,
            groupId,
            at: nowAt,
          },
        });
      }
      await putAll(tx, plan.puts);
    },
    { timeout: 60_000 },
  );
  return plan.puts.length;
}
