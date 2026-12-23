"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { savePayoffSettings } from "@/lib/books/actions";
import { fmtMoney, parseUserNumber } from "@/lib/books/format";
import type { PayoffSettings } from "@/lib/books/debts";

/** The money that goes to the debts every month, and the "what if" amounts. */
export function PayoffForm({ settings }: { settings: PayoffSettings }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [incomes, setIncomes] = useState(settings.incomes.map((i) => ({ label: i.label, amount: String(i.monthly) })));
  const [scenarios, setScenarios] = useState(settings.scenarios.join(", "));
  const [od, setOd] = useState(settings.includeOverdrafts);
  const [msg, setMsg] = useState<string | null>(null);
  const total = incomes.reduce((s, i) => s + (parseUserNumber(i.amount) || 0), 0);

  const save = () => {
    const bad = incomes.find((i) => Number.isNaN(parseUserNumber(i.amount)));
    if (bad) return setMsg(`"${bad.amount}" is not a number`);
    const sc = scenarios
      .split(/[,;\s]+/)
      .filter(Boolean)
      .map((s) => parseUserNumber(s));
    if (sc.some((n) => n === null || Number.isNaN(n))) return setMsg("What-if amounts: numbers separated by commas");
    start(async () => {
      const r = await savePayoffSettings({
        incomes: incomes.filter((i) => i.label.trim() || i.amount.trim()).map((i) => ({ label: i.label.trim() || "Money", monthly: parseUserNumber(i.amount) || 0 })),
        scenarios: sc as number[],
        includeOverdrafts: od,
      });
      setMsg(r.ok ? "Saved" : r.error);
      if (r.ok) router.refresh();
    });
  };

  return (
    <div className="rounded border border-gray-200 bg-white p-3 text-sm">
      <div className="mb-2 font-semibold text-gray-700">Money for the debts, per month</div>
      <p className="mb-2 text-xs text-gray-500">What Sunny, Venny and others can put in every month, minus house expenses (type those as minus).</p>
      <table className="w-full">
        <tbody>
          {incomes.map((i, k) => (
            <tr key={k}>
              <td className="py-0.5 pr-2">
                <input
                  className="field w-full"
                  value={i.label}
                  onChange={(e) => setIncomes(incomes.map((x, j) => (j === k ? { ...x, label: e.target.value } : x)))}
                />
              </td>
              <td className="w-36 py-0.5 pr-1">
                <input
                  className="field w-full text-right"
                  inputMode="decimal"
                  value={i.amount}
                  onChange={(e) => setIncomes(incomes.map((x, j) => (j === k ? { ...x, amount: e.target.value } : x)))}
                />
              </td>
              <td className="w-6">
                <button className="text-gray-300 hover:text-red-600" title="Remove" onClick={() => setIncomes(incomes.filter((_, j) => j !== k))}>
                  <Trash2 size={14} />
                </button>
              </td>
            </tr>
          ))}
          <tr className="border-t border-gray-200">
            <td className="py-1">
              <button className="flex items-center gap-1 text-xs text-amber-700 hover:underline" onClick={() => setIncomes([...incomes, { label: "", amount: "" }])}>
                <Plus size={12} /> Add a line
              </button>
            </td>
            <td className="py-1 pr-1 text-right font-semibold tabular-nums">{fmtMoney(total, { decimals: 0 })}</td>
            <td />
          </tr>
        </tbody>
      </table>
      <label className="mt-2 block text-xs text-gray-600">
        What-if amounts per month (commas)
        <input className="field mt-0.5 w-full" value={scenarios} onChange={(e) => setScenarios(e.target.value)} placeholder="850000, 1050000, 1300000" />
      </label>
      <label className="mt-2 flex items-center gap-1.5 text-xs text-gray-600">
        <input type="checkbox" checked={od} onChange={(e) => setOd(e.target.checked)} />
        Include the bank overdrafts in the plan
      </label>
      <div className="mt-3 flex items-center gap-3">
        <button className="rounded bg-amber-500 px-3 py-1.5 text-white hover:bg-amber-600 disabled:opacity-60" onClick={save} disabled={pending}>
          {pending ? "Saving..." : "Save and recalculate"}
        </button>
        {msg && <span className={msg === "Saved" ? "text-green-700" : "text-red-700"}>{msg}</span>}
      </div>
    </div>
  );
}
