/**
 * Cascading choices for a Daybook line, shared by the grid and the add / edit form:
 *   Transaction Type -> FROM (only the groups the rule allows) -> TO (allowed groups, never the FROM account).
 */
import type { BookType } from "@/lib/books/engine";

export interface Acc {
  id: string;
  name: string;
  group: string;
  isActive: boolean;
  creditDays: number | null;
}

export interface Choice {
  value: string;
  label: string;
  hint?: string;
  section?: string;
}

export interface EntryDraft {
  typeId: string | null;
  fromId: string | null;
  toId: string | null;
  partyId: string | null;
}

/** Accounts allowed for a side: only the rule's groups (all accounts when the type has no rule for that side). */
export function allowedAccounts(accounts: Acc[], groups: string[] | undefined, current: string | null, exclude: string | null): Choice[] {
  const list = accounts.filter((a) => (a.isActive || a.id === current) && a.id !== exclude);
  const ok = groups?.length ? list.filter((a) => groups.includes(a.group)) : list;
  const out: Choice[] = ok.map((a) => ({ value: a.id, label: a.name, hint: a.group, section: groups?.length ? groups.join(" / ") : undefined }));
  // an old line may use an account the rule does not allow: keep it visible so it can be seen and changed
  const cur = current ? list.find((a) => a.id === current) : undefined;
  if (cur && !ok.includes(cur)) out.unshift({ value: cur.id, label: cur.name, hint: cur.group, section: "Current (not allowed by the rule)" });
  return out;
}

export const fromChoices = (accounts: Acc[], t: BookType | undefined, r: EntryDraft) => allowedAccounts(accounts, t?.fromGroups, r.fromId, r.toId);
export const toChoices = (accounts: Acc[], t: BookType | undefined, r: EntryDraft) => allowedAccounts(accounts, t?.toGroups, r.toId, r.fromId);
/** Party: lenders when the type needs one (Interest Paid), otherwise anyone. */
export const partyChoices = (accounts: Acc[], t: BookType | undefined, r: EntryDraft) =>
  allowedAccounts(accounts, t?.needsParty ? ["Lender"] : undefined, r.partyId, null);

/**
 * A new type was picked: drop a FROM / TO / Party the new rule does not allow,
 * then fill empty sides when only one account fits, or one is nearly always used.
 */
export function applyType<R extends EntryDraft>(
  r: R,
  typeId: string | null,
  accounts: Acc[],
  types: Map<string, BookType>,
  defaults: Record<string, { fromId: string | null; toId: string | null }>,
): R {
  const t = typeId ? types.get(typeId) : undefined;
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const fits = (id: string | null, groups: string[] | undefined) => !!id && (!groups?.length || groups.includes(byId.get(id)?.group ?? ""));
  let fromId = fits(r.fromId, t?.fromGroups) ? r.fromId : null;
  let toId = fits(r.toId, t?.toGroups) ? r.toId : null;
  const partyId = t?.needsParty && r.partyId && byId.get(r.partyId)?.group !== "Lender" ? null : r.partyId;
  const only = (groups: string[] | undefined, exclude: string | null) => {
    if (!groups?.length) return null;
    const ok = accounts.filter((a) => a.isActive && groups.includes(a.group) && a.id !== exclude);
    return ok.length === 1 ? ok[0].id : null;
  };
  const d = typeId ? defaults[typeId] : undefined;
  fromId ??= only(t?.fromGroups, toId) ?? (fits(d?.fromId ?? null, t?.fromGroups) && d?.fromId !== toId ? d!.fromId : null);
  toId ??= only(t?.toGroups, fromId) ?? (fits(d?.toId ?? null, t?.toGroups) && d?.toId !== fromId ? d!.toId : null);
  return { ...r, typeId, fromId, toId, partyId };
}

/** Picking a FROM that equals TO clears TO (and the other way round). */
export const setFrom = <R extends EntryDraft>(r: R, fromId: string | null): R => ({ ...r, fromId, toId: r.toId === fromId ? null : r.toId });
export const setTo = <R extends EntryDraft>(r: R, toId: string | null): R => ({ ...r, toId, fromId: r.fromId === toId ? null : r.fromId });
