"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Trash2, Upload } from "lucide-react";
import { MAX_STATEMENT_BYTES, STATEMENT_ACCEPT } from "@/lib/statements";
import { cn } from "@/lib/utils";

type Line = { name: string; text: string; tone: "ok" | "warn" | "bad" };

export function UploadBox({ banks }: { banks: string[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [bank, setBank] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);

  // one file at a time, so many files together never go over the size limit
  const send = async (files: File[]) => {
    setLines([]);
    for (const [i, f] of files.entries()) {
      setBusy(`Uploading ${i + 1} of ${files.length}...`);
      let line: Line;
      if (f.size > MAX_STATEMENT_BYTES) line = { name: f.name, text: "Bigger than 4 MB - download it for fewer months", tone: "bad" };
      else {
        try {
          const res = await fetch(`/api/statements?bank=${encodeURIComponent(bank)}&name=${encodeURIComponent(f.name)}`, { method: "POST", body: f });
          const r = (await res.json().catch(() => ({}))) as { error?: string; locked?: boolean };
          line = !res.ok
            ? { name: f.name, text: r.error ?? "Not uploaded - try again", tone: res.status === 409 ? "warn" : "bad" }
            : r.locked
              ? { name: f.name, text: "Uploaded, but it is locked with a password", tone: "warn" }
              : { name: f.name, text: "Uploaded", tone: "ok" };
        } catch {
          line = { name: f.name, text: "Not uploaded - check the internet and try again", tone: "bad" };
        }
      }
      setLines((x) => [...x, line]);
    }
    setBusy(null);
    if (input.current) input.current.value = "";
    router.refresh();
  };

  return (
    <div className="max-w-2xl rounded border border-gray-200 bg-white p-4 text-sm">
      <div className="mb-1 font-semibold text-gray-700">1. Which bank account?</div>
      <div className="mb-4 flex flex-wrap gap-2">
        {banks.map((b) => (
          <button
            key={b}
            type="button"
            disabled={!!busy}
            aria-pressed={bank === b}
            onClick={() => setBank(b)}
            className={cn("rounded border px-3 py-2", bank === b ? "border-amber-500 bg-amber-100 font-medium text-amber-900" : "border-gray-300 hover:bg-gray-50")}
          >
            {b}
          </button>
        ))}
      </div>
      <div className="mb-1 font-semibold text-gray-700">2. Choose the files</div>
      <input ref={input} type="file" multiple accept={STATEMENT_ACCEPT} className="hidden" onChange={(e) => void send([...(e.target.files ?? [])])} />
      <button
        type="button"
        disabled={!bank || !!busy}
        onClick={() => input.current?.click()}
        className="flex items-center gap-2 rounded bg-amber-500 px-4 py-2 font-medium text-white hover:bg-amber-600 disabled:opacity-50"
      >
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} {busy ?? "Choose files and upload"}
      </button>
      <p className="mt-2 text-xs text-gray-500">
        {bank ? "You can pick many files together." : "Pick the bank account first."} PDF or Excel from the bank, up to 4 MB each. Not photos.
      </p>
      {lines.length > 0 && (
        <ul className="mt-3 space-y-1" aria-live="polite">
          {lines.map((l, i) => (
            <li key={i} className="break-words">
              {l.name}: <span className={l.tone === "ok" ? "text-green-700" : l.tone === "warn" ? "text-amber-700" : "text-red-700"}>{l.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface FileRow {
  id: string;
  bank: string;
  fileName: string;
  size: string;
  locked: boolean;
  by: string;
  when: string;
  canDelete: boolean;
}

export function StatementsList({ files }: { files: FileRow[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const remove = async (f: FileRow) => {
    if (!window.confirm(`Delete ${f.fileName}?\n\nThis cannot be undone. You would have to upload it again.`)) return;
    setError(null);
    const res = await fetch(`/api/statements/${f.id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Not deleted - try again");
    router.refresh();
  };
  if (!files.length) return <p className="text-sm text-gray-500">No statements uploaded yet.</p>;
  return (
    <div>
      {error && <p className="mb-2 text-sm text-red-700">{error}</p>}
      <div className="overflow-auto rounded border border-gray-300 bg-white">
        <table className="sheet w-full">
          <thead>
            <tr>
              <th>File</th>
              <th>Bank account</th>
              <th className="num">Size</th>
              <th>Uploaded by</th>
              <th>When</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {files.map((f) => (
              <tr key={f.id}>
                <td>
                  <a href={`/api/statements/${f.id}`} className="inline-flex items-center gap-1 hover:text-amber-700 hover:underline">
                    <Download size={13} /> {f.fileName}
                  </a>
                  {f.locked && <span className="ml-2 rounded bg-amber-100 px-1.5 text-xs text-amber-800">locked with a password</span>}
                </td>
                <td>{f.bank}</td>
                <td className="num">{f.size}</td>
                <td>{f.by}</td>
                <td>{f.when}</td>
                <td>
                  {f.canDelete && (
                    <button type="button" onClick={() => void remove(f)} className="p-1 text-gray-400 hover:text-red-700" aria-label={`Delete ${f.fileName}`}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
