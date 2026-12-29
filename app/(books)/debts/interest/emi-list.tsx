"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { payEmi } from "@/lib/books/actions";
import { fmtMonth } from "@/lib/books/dates";
import { parseUserNumber } from "@/lib/books/format";
import { PEOPLE, type EmiToLog } from "@/lib/books/debts";

/** EMIs with nothing in the money log: check the amount and date, press Paid. */
export function EmiList({ rows, today }: { rows: EmiToLog[]; today: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="no-print px-4 pt-3">
      <div className="rounded border border-gray-200 bg-white p-3">
        <div className="text-sm font-semibold text-gray-700">EMIs not in the money log ({rows.length})</div>
        <p className="mb-1 text-xs text-gray-500">
          Press Paid to add the EMI to Money sent &amp; paid. Money in hand does not change. For this month&apos;s EMI the principal part also comes
          off the loan.
        </p>
        {msg && <p className={msg.ok ? "text-sm text-green-700" : "text-sm text-red-700"}>{msg.text}</p>}
        <div className="max-h-60 overflow-y-auto">
          {rows.map((r) => (
            <EmiLine key={r.debtId + r.month} row={r} today={today} onDone={setMsg} />
          ))}
        </div>
      </div>
    </div>
  );
}

function EmiLine({ row, today, onDone }: { row: EmiToLog; today: string; onDone: (m: { ok: boolean; text: string }) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [amount, setAmount] = useState(String(row.amount));
  const [date, setDate] = useState(row.date);
  const [person, setPerson] = useState(row.person);
  const what = `${row.name}, ${fmtMonth(row.month)}`;
  // a double tap must not send it twice
  const busy = useRef(false);
  const pay = () => {
    if (busy.current) return;
    busy.current = true;
    start(async () => {
      try {
        const r = await payEmi({ debtId: row.debtId, month: row.month, date, amount: parseUserNumber(amount) || 0, person });
        onDone(r.ok ? { ok: true, text: `Added: ${what}` } : { ok: false, text: `${what}: ${r.error}` });
        if (r.ok) router.refresh();
        else busy.current = false;
      } catch {
        busy.current = false;
        onDone({ ok: false, text: `${what}: could not reach the server. Try again.` });
      }
    });
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 py-1.5 text-sm">
      <span className="w-20 text-gray-500">{fmtMonth(row.month)}</span>
      <span className="min-w-[11rem] flex-1">{row.name}</span>
      <input className="field w-24 text-right" inputMode="decimal" aria-label={`Amount, ${what}`} value={amount} onChange={(e) => setAmount(e.target.value)} />
      <input className="field w-36" type="date" max={today} aria-label={`Date paid, ${what}`} value={date} onChange={(e) => setDate(e.target.value)} />
      <select className="field w-24" aria-label={`Who paid, ${what}`} value={person} onChange={(e) => setPerson(e.target.value)}>
        <option value="">Who?</option>
        {[...new Set([...PEOPLE, ...(row.person ? [row.person] : [])])].map((p) => (
          <option key={p}>{p}</option>
        ))}
      </select>
      <button
        type="button"
        disabled={pending}
        onClick={pay}
        className="flex items-center gap-1 rounded border border-green-300 bg-green-50 px-3 py-1 font-medium text-green-800 disabled:opacity-50"
      >
        <Check size={14} /> {pending ? "Adding..." : "Paid"}
      </button>
    </div>
  );
}
