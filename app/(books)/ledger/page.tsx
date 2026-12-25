import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { AutoForm, PrintButton } from "@/components/filters";
import { DataTable } from "@/components/data-table";
import { AccountPicker } from "./account-picker";
import { loadIndex } from "@/lib/books/load";
import { GROUPS, balanceMeaning } from "@/lib/books/constants";
import { computeLedger } from "@/lib/books/engine";
import { fmtDate, isValidISO } from "@/lib/books/dates";
import { fmtDrCr, fmtMoney, fmtQty } from "@/lib/books/format";

/** A balance in the column of its own side: Dr under Debit, Cr under Credit ("-" in both when it is nil). */
function onSide(balance: number, f?: string) {
  const cell = { t: balance ? fmtMoney(Math.abs(balance)) : "-", f };
  return { dr: balance >= 0 ? cell : "", cr: balance <= 0 ? cell : "" };
}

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
          <AccountPicker
            accounts={accounts.map((a) => ({ id: a.id, name: a.name, group: a.group, isActive: a.isActive }))}
            groups={GROUPS}
            value={accountId}
          />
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
          <DataTable
            countLabel="entries"
            empty={`No entries for this account${from || to ? " in these dates" : ""}.`}
            columns={[
              { key: "date", header: "Date", kind: "date" },
              { key: "vch", header: "Vch No", className: "text-gray-500" },
              { key: "type", header: "Transaction Type" },
              { key: "other", phone: 4, header: "Particulars (other account)" },
              { key: "dr", phone: 1, header: "Debit (came IN)", align: "right", total: "money" },
              { key: "cr", phone: 2, header: "Credit (went OUT)", align: "right", total: "money" },
              { key: "running", phone: 3, header: "Running balance", align: "right", className: "font-medium" },
              { key: "commodity", header: "Commodity" },
              { key: "qty", header: "Qty", align: "right" },
              { key: "rate", header: "Rate", align: "right" },
              { key: "bill", header: "Bill / Ref" },
              { key: "narration", header: "Narration", className: "max-w-xs truncate" },
            ]}
            rows={[
              {
                key: "opening",
                pin: "top",
                cls: "section",
                cells: {
                  date: {
                    t: commodityId ? "Opening balance (left out - commodity filter is on)" : from ? `Brought forward on ${fmtDate(from)}` : "Opening balance",
                    span: 4,
                  },
                  ...onSide(L.opening),
                  running: fmtDrCr(L.opening),
                },
              },
              ...L.rows.map((r, i) => ({
                key: r.entry.id,
                cells: {
                  date: fmtDate(r.entry.date),
                  vch: { t: `V-${String(r.entry.voucherNo).padStart(4, "0")}`, v: r.entry.voucherNo },
                  type: ix.type.get(r.entry.typeId)?.name ?? "",
                  other: r.other
                    ? {
                        t: r.other.name,
                        n: (
                          <Link href={`/ledger?account=${r.other.id}`} className="hover:text-amber-700 hover:underline">
                            {r.other.name}
                          </Link>
                        ),
                      }
                    : "",
                  dr: { t: fmtMoney(r.dr, { blankZero: true }), v: r.dr || null },
                  cr: { t: fmtMoney(r.cr, { blankZero: true }), v: r.cr || null },
                  running: {
                    t: fmtDrCr(r.running),
                    v: r.running,
                    f: `Balance above ${fmtDrCr(i ? L.rows[i - 1].running : L.opening)} + Debit ${fmtMoney(r.dr)} − Credit ${fmtMoney(r.cr)} = ${fmtDrCr(r.running)}`,
                  },
                  commodity: r.entry.commodityId ? ix.commodity.get(r.entry.commodityId)?.name ?? "" : "",
                  qty: { t: fmtQty(r.entry.qty), v: r.entry.qty },
                  rate: r.entry.qty
                    ? { t: fmtMoney(r.entry.amount / r.entry.qty), f: `Amount ${fmtMoney(r.entry.amount)} ÷ Qty ${fmtQty(r.entry.qty)} = ${fmtMoney(r.entry.amount / r.entry.qty)}` }
                    : "",
                  bill: r.entry.billNo ?? "",
                  narration: r.entry.narration ?? "",
                },
              })),
              // the foot, like Tally: each balance under the side it is on
              {
                key: "opening-foot",
                pin: "bottom",
                cells: { date: { t: from ? "Brought forward" : "Opening balance", span: 4 }, ...onSide(L.opening) },
              },
              {
                key: "total",
                pin: "bottom",
                cells: {
                  date: { t: `Current total (${L.rows.length} ${L.rows.length === 1 ? "entry" : "entries"})`, span: 4 },
                  dr: { t: fmtMoney(totalDr), f: `Total of the Debit column = ${fmtMoney(totalDr)}` },
                  cr: { t: fmtMoney(totalCr), f: `Total of the Credit column = ${fmtMoney(totalCr)}` },
                },
              },
              {
                key: "closing",
                pin: "bottom",
                cls: "closing",
                cells: {
                  date: { t: "Closing balance", span: 4 },
                  ...onSide(
                    L.closing,
                    `Opening ${fmtDrCr(L.opening)} + Debits ${fmtMoney(totalDr)} − Credits ${fmtMoney(totalCr)} = ${fmtDrCr(L.closing)}`,
                  ),
                },
              },
            ]}
          />
        </div>
      )}
    </div>
  );
}
