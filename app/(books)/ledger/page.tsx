import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { AutoForm, PrintButton } from "@/components/filters";
import { loadIndex } from "@/lib/books/load";
import { GROUPS, balanceMeaning } from "@/lib/books/constants";
import { computeLedger } from "@/lib/books/engine";
import { fmtDate, isValidISO } from "@/lib/books/dates";
import { fmtDrCr, fmtMoney, fmtQty } from "@/lib/books/format";

export default async function LedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ account?: string; commodity?: string; from?: string; to?: string }>;
}) {
  const sp = await searchParams;
  const ix = await loadIndex();
  const accounts = ix.books.accounts;
  const cash = accounts.find((a) => a.group === "Cash");
  const accountId = sp.account && ix.account.has(sp.account) ? sp.account : cash?.id ?? accounts[0]?.id;
  const from = isValidISO(sp.from) ? sp.from : undefined;
  const to = isValidISO(sp.to) ? sp.to : undefined;
  const commodityId = sp.commodity && ix.commodity.has(sp.commodity) ? sp.commodity : undefined;
  const L = accountId ? computeLedger(ix, accountId, { from, to, commodityId }) : null;
  const totalDr = L?.rows.reduce((s, r) => s + r.dr, 0) ?? 0;
  const totalCr = L?.rows.reduce((s, r) => s + r.cr, 0) ?? 0;

  return (
    <div className="pb-6">
      <PageHeader
        title={L ? `Ledger — ${L.account.name}` : "Ledger"}
        sub={
          L && (
            <>
              {L.account.group} · Closing balance <b className="text-gray-800">{fmtDrCr(L.closing)}</b> —{" "}
              {balanceMeaning(L.account.group, L.closing, ix.books.gstAccountId === L.account.id)}
              {L.account.phone && <> · {L.account.phone}</>}
            </>
          )
        }
      >
        <PrintButton />
      </PageHeader>
      <div className="no-print px-4 pb-3">
        <AutoForm>
          <select name="account" defaultValue={accountId} className="field max-w-xs">
            {GROUPS.map((g) => {
              const list = accounts.filter((a) => a.group === g);
              return list.length ? (
                <optgroup key={g} label={g}>
                  {list.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.isActive ? "" : " (inactive)"}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </select>
          <select name="commodity" defaultValue={commodityId ?? ""} className="field">
            <option value="">All commodities</option>
            {ix.books.commodities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input type="date" name="from" defaultValue={from} className="field" title="From date" />
          <input type="date" name="to" defaultValue={to} className="field" title="To date" />
          {(from || to || commodityId) && (
            <Link href={`/ledger?account=${accountId}`} className="text-amber-700 hover:underline">
              clear filters
            </Link>
          )}
          {L && (L.qtyIn > 0 || L.qtyOut > 0) && (
            <span className="ml-2 text-gray-600">
              Qty received {fmtQty(L.qtyIn)} · delivered {fmtQty(L.qtyOut)}
            </span>
          )}
        </AutoForm>
      </div>
      {L && (
        <div className="px-4">
          <div className="overflow-auto rounded border border-gray-300 bg-white print-full" style={{ maxHeight: "calc(100vh - 170px)" }}>
            <table className="sheet w-full">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Vch No</th>
                  <th>Transaction Type</th>
                  <th>Particulars (other account)</th>
                  <th className="num">Debit (came IN)</th>
                  <th className="num">Credit (went OUT)</th>
                  <th className="num">Running balance</th>
                  <th>Commodity</th>
                  <th className="num">Qty</th>
                  <th className="num">Rate</th>
                  <th>Bill / Ref</th>
                  <th>Narration</th>
                </tr>
              </thead>
              <tbody>
                <tr className="section">
                  <td colSpan={6}>{commodityId ? "Opening balance (left out - commodity filter is on)" : from ? `Balance brought forward on ${fmtDate(from)}` : "Opening balance"}</td>
                  <td className="num">{fmtDrCr(L.opening)}</td>
                  <td colSpan={5} />
                </tr>
                {L.rows.map((r) => (
                  <tr key={r.entry.id}>
                    <td>{fmtDate(r.entry.date)}</td>
                    <td className="text-gray-500">V-{String(r.entry.voucherNo).padStart(4, "0")}</td>
                    <td>{ix.type.get(r.entry.typeId)?.name}</td>
                    <td>
                      {r.other && (
                        <Link href={`/ledger?account=${r.other.id}`} className="hover:text-amber-700 hover:underline">
                          {r.other.name}
                        </Link>
                      )}
                    </td>
                    <td className="num">{fmtMoney(r.dr, { blankZero: true })}</td>
                    <td className="num">{fmtMoney(r.cr, { blankZero: true })}</td>
                    <td className="num font-medium">{fmtDrCr(r.running)}</td>
                    <td>{r.entry.commodityId ? ix.commodity.get(r.entry.commodityId)?.name : ""}</td>
                    <td className="num">{fmtQty(r.entry.qty)}</td>
                    <td className="num">{r.entry.qty ? fmtMoney(r.entry.amount / r.entry.qty) : ""}</td>
                    <td>{r.entry.billNo}</td>
                    <td className="max-w-xs truncate" title={r.entry.narration ?? ""}>
                      {r.entry.narration}
                    </td>
                  </tr>
                ))}
                {L.rows.length === 0 && (
                  <tr>
                    <td colSpan={12} className="py-6 text-center text-gray-500">
                      No entries for this account{from || to ? " in these dates" : ""}.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>Total · closing balance</td>
                  <td className="num">{fmtMoney(totalDr)}</td>
                  <td className="num">{fmtMoney(totalCr)}</td>
                  <td className="num">{fmtDrCr(L.closing)}</td>
                  <td colSpan={5} />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
