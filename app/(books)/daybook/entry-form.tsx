"use client";

/**
 * Add / edit one Daybook line in a form, for when a grid is not handy (phone, or a careful entry).
 * Same cascading rules as the grid: Type -> allowed FROM -> allowed TO.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Trash2, X } from "lucide-react";
import { checkEntry, gstOf, narrationMissing, type BookType } from "@/lib/books/engine";
import { addDays, fmtDate, isValidISO } from "@/lib/books/dates";
import { fmtMoney, parseUserNumber } from "@/lib/books/format";
import { deleteEntry, saveEntry } from "@/lib/books/actions";
import { cn } from "@/lib/utils";
import { applyType, fromChoices, partyChoices, setFrom, setTo, toChoices, type Acc, type Choice } from "./entry-logic";
import type { EntryRow } from "./daybook-sheet";

interface Props {
  /** null = add a new entry */
  entry: EntryRow | null;
  defaultDate: string;
  today: string;
  accounts: Acc[];
  types: BookType[];
  commodities: { id: string; name: string; unit: string }[];
  batchNos: string[];
  typeDefaults: Record<string, { fromId: string | null; toId: string | null }>;
  onClose: () => void;
  /** after a save or delete: the parent refreshes */
  onSaved: (msg: string) => void;
}

type Form = {
  date: string;
  typeId: string | null;
  fromId: string | null;
  toId: string | null;
  amount: string;
  gstRate: string;
  gstOverride: string;
  billNo: string;
  partyId: string | null;
  commodityId: string | null;
  qty: string;
  narration: string;
};

const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
const num = (s: string) => {
  const n = parseUserNumber(s);
  return n === null || Number.isNaN(n) ? null : n;
};

function toForm(e: EntryRow | null, date: string): Form {
  return {
    date: e?.date ?? date,
    typeId: e?.typeId ?? null,
    fromId: e?.fromId ?? null,
    toId: e?.toId ?? null,
    amount: str(e?.amount),
    gstRate: str(e?.gstRate),
    gstOverride: str(e?.gstOverride),
    billNo: e?.billNo ?? "",
    partyId: e?.partyId ?? null,
    commodityId: e?.commodityId ?? null,
    qty: str(e?.qty),
    narration: e?.narration ?? "",
  };
}

function Select({
    value,
    onChange,
    choices,
    placeholder,
    disabled,
    selRef,
  }: {
    value: string | null;
    onChange: (v: string | null) => void;
    choices: Choice[];
    placeholder: string;
    disabled?: boolean;
    selRef?: React.Ref<HTMLSelectElement>;
  }) {
    const sections = [...new Set(choices.map((c) => c.section ?? ""))];
    return (
      <select
        ref={selRef}
        className="field w-full"
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">{placeholder}</option>
        {sections.length <= 1
          ? choices.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
                {c.hint && !c.section ? ` (${c.hint})` : ""}
              </option>
            ))
          : sections.map((s) => (
              <optgroup key={s} label={s || "Other"}>
                {choices
                  .filter((c) => (c.section ?? "") === s)
                  .map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
              </optgroup>
            ))}
      </select>
    );
}

function L({ label, need, children, hint }: { label: string; need?: boolean; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-0.5 block text-xs font-medium text-gray-600">
        {label}
        {need && <span className="text-red-600"> *</span>}
      </span>
      {children}
      {hint && <span className="mt-0.5 block text-xs text-gray-500">{hint}</span>}
    </label>
  );
}

export function EntryForm(p: Props) {
  const isEdit = !!p.entry?.id;
  const [f, setF] = useState<Form>(() => toForm(p.entry, p.defaultDate));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const first = useRef<HTMLSelectElement>(null);

  const types = useMemo(() => new Map(p.types.map((t) => [t.id, t])), [p.types]);
  const acc = useMemo(() => new Map(p.accounts.map((a) => [a.id, a])), [p.accounts]);
  const t = f.typeId ? types.get(f.typeId) : undefined;
  const set = (patch: Partial<Form>) => {
    setSavedMsg(null);
    setF((x) => ({ ...x, ...patch }));
  };

  const closeRef = useRef(p.onClose);
  closeRef.current = p.onClose;
  useEffect(() => {
    first.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  const amount = num(f.amount);
  const qty = num(f.qty);
  const draft = {
    voucherNo: p.entry?.voucherNo ?? null,
    date: isValidISO(f.date) ? f.date : null,
    typeId: f.typeId,
    fromId: f.fromId,
    toId: f.toId,
    amount,
    gstRate: num(f.gstRate),
    gstOverride: f.gstOverride.trim() ? num(f.gstOverride) : null,
    billNo: f.billNo.trim() || null,
    partyId: f.partyId,
    commodityId: f.commodityId,
    qty: qty || null,
    narration: f.narration.trim() || null,
  };
  const askNarration = narrationMissing(t, { ...draft, narration: null });
  const gst = amount === null ? 0 : gstOf({ amount, gstRate: draft.gstRate, gstOverride: draft.gstOverride });
  const check = f.typeId || f.fromId || amount !== null ? checkEntry({ account: acc, type: types }, draft, { today: p.today, batchNos: new Set(p.batchNos.map((b) => b.trim().toLowerCase())) }) : "";
  const customer = f.toId ? acc.get(f.toId) : undefined;
  const due = t?.needsBill && customer?.group === "Customer" && customer.creditDays && draft.date ? fmtDate(addDays(draft.date, customer.creditDays)) : "";
  const unit = f.commodityId ? p.commodities.find((c) => c.id === f.commodityId)?.unit : undefined;

  const save = async (again: boolean) => {
    if (narrationMissing(t, draft)) return setError("Write a narration - what this entry is for");
    setBusy(true);
    setError(null);
    const res = await saveEntry({ id: p.entry?.id ?? null, ...draft });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    const msg = `${isEdit ? "Saved" : "Added"} V-${String(res.data.voucherNo).padStart(4, "0")}`;
    p.onSaved(msg);
    if (again) {
      // keep the date and type for the next line, clear the rest
      setF((x) => applyType({ ...toForm(null, x.date), typeId: x.typeId }, x.typeId, p.accounts, types, p.typeDefaults));
      setSavedMsg(msg);
      first.current?.focus();
    } else p.onClose();
  };

  const remove = async () => {
    if (!p.entry?.id) return;
    if (!window.confirm(`Delete V-${String(p.entry.voucherNo).padStart(4, "0")}?\n\nThis cannot be undone (it stays in Edit history).`)) return;
    setBusy(true);
    const res = await deleteEntry(p.entry.id);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    p.onSaved(`Deleted V-${String(p.entry.voucherNo).padStart(4, "0")}`);
    p.onClose();
  };

  const fromList = fromChoices(p.accounts, t, f);
  const toList = toChoices(p.accounts, t, f);
  const groupsText = (g?: string[]) => (g?.length ? `Allowed: ${g.join(", ")}` : undefined);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/30 p-2 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <form
        className="w-full max-w-2xl rounded-lg bg-white shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
          <h2 className="text-base font-semibold">
            {isEdit ? `Edit V-${String(p.entry!.voucherNo).padStart(4, "0")}` : "New Daybook entry"}
          </h2>
          <button type="button" onClick={p.onClose} className="rounded p-1 text-gray-500 hover:bg-gray-100" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="grid gap-3 px-4 py-4 sm:grid-cols-2">
          <L label="Date" need>
            <input type="date" className="field w-full" value={f.date} onChange={(e) => set({ date: e.target.value })} required />
          </L>
          <L label="Transaction Type" need>
            <Select
              selRef={first}
              value={f.typeId}
              placeholder="Choose type..."
              choices={p.types.filter((x) => x.isActive || x.id === f.typeId).map((x) => ({ value: x.id, label: x.name }))}
              onChange={(v) => setF((x) => applyType(x, v, p.accounts, types, p.typeDefaults))}
            />
          </L>
          <L label="FROM (money / goods go out of)" need hint={groupsText(t?.fromGroups)}>
            <Select
              value={f.fromId}
              placeholder={f.typeId ? "Choose account..." : "Pick the type first"}
              disabled={!f.typeId}
              choices={fromList}
              onChange={(v) => setF((x) => setFrom(x, v))}
            />
          </L>
          <L label="TO (money / goods come in to)" need hint={groupsText(t?.toGroups)}>
            <Select
              value={f.toId}
              placeholder={f.typeId ? "Choose account..." : "Pick the type first"}
              disabled={!f.typeId}
              choices={toList}
              onChange={(v) => setF((x) => setTo(x, v))}
            />
          </L>
          <L label="Amount (Rs)" need>
            <input className="field w-full text-right" inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} placeholder="0.00" />
          </L>
          <div className="grid grid-cols-2 gap-2">
            <L label="GST %">
              <input className="field w-full text-right" inputMode="decimal" value={f.gstRate} onChange={(e) => set({ gstRate: e.target.value, gstOverride: e.target.value.trim() ? f.gstOverride : "" })} placeholder="e.g. 5" />
            </L>
            <L label="GST (Rs)" hint={f.gstOverride ? "typed over" : undefined}>
              <input
                className={cn("field w-full text-right", f.gstOverride && "text-amber-800")}
                inputMode="decimal"
                value={f.gstOverride}
                disabled={!f.gstRate.trim()}
                onChange={(e) => set({ gstOverride: e.target.value })}
                placeholder={gst ? fmtMoney(gst) : "auto"}
              />
            </L>
          </div>
          {(t?.needsBill || t?.needsBatch || f.billNo) && (
            <L label={t?.needsBatch ? "Batch No" : "Bill No"} need={t?.needsBill || t?.needsBatch} hint={t?.needsBatch ? "The Processing batch this charge belongs to" : undefined}>
              <input
                className="field w-full"
                list={t?.needsBatch ? "batch-nos" : undefined}
                value={f.billNo}
                onChange={(e) => set({ billNo: e.target.value })}
              />
              <datalist id="batch-nos">
                {[...p.batchNos].reverse().map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </L>
          )}
          {(t?.needsParty || f.partyId) && (
            <L label="Party" need={t?.needsParty} hint={t?.needsParty ? "The lender this interest is for" : undefined}>
              <Select value={f.partyId} placeholder="Choose..." choices={partyChoices(p.accounts, t, f)} onChange={(v) => set({ partyId: v })} />
            </L>
          )}
          {(t?.needsQty || f.commodityId || f.qty) && (
            <>
              <L label="Commodity" need={t?.needsQty}>
                <Select
                  value={f.commodityId}
                  placeholder="Choose..."
                  choices={p.commodities.map((c) => ({ value: c.id, label: c.name }))}
                  onChange={(v) => set({ commodityId: v })}
                />
              </L>
              <L
                label={`Quantity${unit ? ` (${unit})` : ""}`}
                need={t?.needsQty}
                hint={qty && amount ? `Rate ${fmtMoney(amount / qty)} per ${unit ?? "unit"}` : undefined}
              >
                <input className="field w-full text-right" inputMode="decimal" value={f.qty} onChange={(e) => set({ qty: e.target.value })} />
              </L>
            </>
          )}
          <div className="sm:col-span-2">
            <L label="Narration" need={askNarration} hint={askNarration ? "What this entry is for - required" : "Optional"}>
              <textarea className="field w-full" rows={2} required={askNarration} value={f.narration} onChange={(e) => set({ narration: e.target.value })} />
            </L>
          </div>
        </div>

        <div className="mx-4 mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded bg-gray-50 px-3 py-2 text-sm">
          <span>
            Total with GST: <b className="tabular-nums">{fmtMoney((amount ?? 0) + gst)}</b>
          </span>
          {due && <span>Due {due}</span>}
          {check && (
            <span className={cn("ml-auto font-medium", check === "OK" ? "text-green-700" : "text-red-700")}>
              Check: {check}
            </span>
          )}
        </div>
        {error && <div className="mx-4 mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        {savedMsg && <div className="mx-4 mb-3 rounded bg-green-50 px-3 py-2 text-sm text-green-700">{savedMsg} - enter the next one</div>}

        <div className="flex items-center gap-2 border-t border-gray-200 px-4 py-3">
          {isEdit && (
            <button type="button" disabled={busy} onClick={remove} className="flex items-center gap-1 rounded px-2 py-1.5 text-sm text-red-700 hover:bg-red-50">
              <Trash2 size={14} /> Delete
            </button>
          )}
          <span className="ml-auto" />
          <button type="button" onClick={p.onClose} className="rounded px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-100">
            Cancel
          </button>
          {!isEdit && (
            <button type="button" disabled={busy} onClick={() => save(true)} className="rounded border border-amber-500 px-3 py-1.5 text-sm font-medium text-amber-800 hover:bg-amber-50">
              Save &amp; add another
            </button>
          )}
          <button type="submit" disabled={busy} className="flex items-center gap-1 rounded bg-amber-500 px-4 py-1.5 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-60">
            {busy && <Loader2 size={14} className="animate-spin" />} Save
          </button>
        </div>
      </form>
    </div>
  );
}
