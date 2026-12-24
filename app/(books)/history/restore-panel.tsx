"use client";

/**
 * "Go back to a date" (like Google Sheets version history): pick a time, see what would change,
 * then put the books back to how they were. It is one step in the history - Ctrl+Z undoes it.
 */
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { History, Loader2 } from "lucide-react";
import { previewRestore, restoreBooks, type RestorePreview } from "@/lib/books/actions";
import { fromZoneInput, toZoneInput, zoneAbbr } from "@/lib/books/dates";

const PICK = "ledgewise:go-back";

const fromInput = (s: string) => new Date(`${s}:00+05:30`).toISOString();

/** The "Go back to here" button on a history row: the books as they were right after that change. */
export function GoBackHere({ at }: { at: string }) {
  return (
    <button
      className="whitespace-nowrap rounded border border-gray-300 px-1.5 py-0.5 text-xs text-gray-600 hover:border-amber-500 hover:bg-amber-50 hover:text-amber-800"
      title="Put the books back to how they were right after this change"
      onClick={() => window.dispatchEvent(new CustomEvent(PICK, { detail: at }))}
    >
      Go back to here
    </button>
  );
}

export function RestorePanel({ floor, zone }: { floor: string | null; zone: string }) {
  const localInput = (d: Date) => toZoneInput(d, zone);
  const fromInput = (v: string) => fromZoneInput(v, zone).toISOString();
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [when, setWhen] = useState(""); // datetime-local text
  const [exact, setExact] = useState<string | null>(null); // an exact moment from "Go back to here"
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const iso = () => exact ?? (when ? fromInput(when) : "");

  const look = async (at: string) => {
    setBusy(true);
    setError(null);
    setDone(null);
    setPreview(null);
    const res = await previewRestore(at);
    setBusy(false);
    if (res.ok) setPreview(res.data);
    else setError(res.error);
  };

  useEffect(() => {
    const h = (e: Event) => {
      const at = (e as CustomEvent<string>).detail;
      setExact(at);
      setWhen(localInput(new Date(at)));
      window.scrollTo({ top: 0 });
      document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" });
      void look(at);
    };
    window.addEventListener(PICK, h);
    return () => window.removeEventListener(PICK, h);
  }, []);

  const restore = async () => {
    if (!preview) return;
    if (!window.confirm(`Put the books back to how they were on ${preview.when}?\n\n${preview.records.length} record(s) will change. You can undo this with Ctrl+Z.`)) return;
    setBusy(true);
    const res = await restoreBooks(iso());
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setPreview(null);
    setDone(`Done - the books are back to ${preview.when} (${res.data.count} record(s) changed). Press Ctrl+Z to undo it.`);
    startTransition(() => router.refresh());
  };

  return (
    <div className="mb-3 rounded-lg border border-gray-200 bg-white p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <History size={16} className="text-amber-700" />
        <span className="font-medium text-gray-800">Go back to a date</span>
        <input
          type="datetime-local"
          value={when}
          max={localInput(new Date())}
          onChange={(e) => {
            setWhen(e.target.value);
            setExact(null);
            setPreview(null);
          }}
          className="rounded border border-gray-300 px-2 py-1 text-sm"
        />
        <span className="text-xs text-gray-500">{zoneAbbr(zone)}</span>
        <button
          disabled={!when || busy}
          onClick={() => void look(iso())}
          className="rounded bg-gray-800 px-3 py-1 text-white hover:bg-gray-700 disabled:opacity-40"
        >
          {busy && !preview ? <Loader2 size={14} className="animate-spin" /> : "See what changes"}
        </button>
        <span className="text-xs text-gray-500">
          Or press <b>Go back to here</b> on a row below. Logins are never changed.
          {floor && <> Can go back as far as {floor} (the last import from Excel).</>}
        </span>
      </div>
      {error && <p className="mt-2 text-red-700">{error}</p>}
      {done && <p className="mt-2 text-green-700">{done}</p>}
      {preview && (
        <div className="mt-3 rounded border border-amber-200 bg-amber-50 p-3">
          {preview.records.length === 0 ? (
            <p>The books already look the same as on {preview.when} - nothing to change.</p>
          ) : (
            <>
              <p>
                Going back to <b>{preview.when}</b> reverses <b>{preview.changes}</b> change(s) made after it
                {preview.people.length ? <> by {preview.people.join(", ")}</> : null}. These {preview.records.length} record(s)
                will change:
              </p>
              <ul className="mt-2 max-h-48 list-disc overflow-auto pl-5 text-gray-700">
                {preview.records.map((r, i) => (
                  <li key={i}>
                    {r.what} - <span className="text-gray-500">{r.how}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex gap-2">
                <button
                  disabled={busy}
                  onClick={() => void restore()}
                  className="rounded bg-amber-600 px-3 py-1 font-medium text-white hover:bg-amber-700 disabled:opacity-40"
                >
                  Go back to {preview.when}
                </button>
                <button onClick={() => setPreview(null)} className="rounded border border-gray-300 px-3 py-1 hover:bg-white">
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
