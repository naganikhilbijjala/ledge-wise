import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { AutoForm, PrintButton } from "@/components/filters";
import { loadIndex } from "@/lib/books/load";
import { computeReceivables } from "@/lib/books/engine";
import { fmtDate, todayIST } from "@/lib/books/dates";
import { fmtMoney, fmtQty } from "@/lib/books/format";
import { cn } from "@/lib/utils";

export default async function ReceivablesPage({
  searchParams,
}: {
  searchParams: Promise<{ customer?: string; status?: string }>;
}) {
  const sp = await searchParams;
  const ix = await loadIndex();
  const today = todayIST();
  const all = computeReceivables(ix, today);
  const status = sp.status ?? "unpaid";
  const rows = all.filter(
    (b) =>
      (!sp.customer || b.customer.id === sp.customer) &&
      (status === "all" || (status === "unpaid" ? b.status !== "PAID" : b.status === status)),
  );
  const open = all.filter((b) => b.status !== "PAID");
  const overdue = all.filter((b) => b.status === "OVERDUE");
  const customers = [...new Map(all.map((b) => [b.customer.id, b.customer])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const sum = (l: typeof all) => l.reduce((s, b) => s + b.balance, 0);

  // who owes most
  const byCustomer = [...open.reduce((m, b) => m.set(b.customer.id, (m.get(b.customer.id) ?? 0) + b.balance), new Map<string, number>())]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  return (
    <div className="pb-6">
      <PageHeader
        title="Receivables"
        sub="Bill by bill. Money received clears the customer's OLDEST unpaid bill first - no need to name a bill when a payment comes in."
      >
        <PrintButton />
      </PageHeader>
      <div className="grid gap-3 px-4 pb-3 sm:grid-cols-4">
        {[
          ["Total to receive", sum(open), ""],
          ["Overdue", sum(overdue), "text-red-700"],
          ["Not yet due", sum(open) - sum(overdue), ""],
          ["Open bills", open.length, ""],
        ].map(([l, v, c]) => (
          <div key={l as string} className="card px-4 py-3">
            <div className="text-xs uppercase tracking-wide text-gray-500">{l}</div>
            <div className={cn("text-xl font-semibold tabular-nums", c as string)}>{typeof v === "number" && l !== "Open bills" ? fmtMoney(v, { decimals: 0 }) : v}</div>
          </div>
        ))}
      </div>
      {byCustomer.length > 0 && (
        <div className="no-print flex flex-wrap gap-2 px-4 pb-3 text-sm">
          <span className="text-gray-500">Owes most:</span>
          {byCustomer.map(([id, v]) => (
            <Link key={id} href={`/receivables?customer=${id}`} className="rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-900 hover:bg-amber-100">
              {ix.account.get(id)?.name} · {fmtMoney(v, { decimals: 0 })}
            </Link>
          ))}
        </div>
      )}
      <div className="no-print px-4 pb-3">
        <AutoForm>
          <select name="customer" defaultValue={sp.customer ?? ""} className="field">
            <option value="">All customers</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select name="status" defaultValue={status} className="field">
            <option value="unpaid">Unpaid bills</option>
            <option value="OVERDUE">Overdue only</option>
            <option value="OPEN">Not yet due</option>
            <option value="PAID">Paid</option>
            <option value="all">All bills</option>
          </select>
        </AutoForm>
      </div>
      <div className="px-4">
        <div className="overflow-auto rounded border border-gray-300 bg-white print-full" style={{ maxHeight: "calc(100vh - 290px)" }}>
          <table className="sheet w-full">
            <thead>
              <tr>
                <th>Bill / Ref No</th>
                <th>Bill Date</th>
                <th>Customer</th>
                <th>Commodity</th>
                <th className="num">Qty</th>
                <th className="num">Bill Amount</th>
                <th className="num">Received</th>
                <th className="num">Balance Due</th>
                <th>Due Date</th>
                <th className="num">Days Overdue</th>
                <th>Status</th>
                <th>Age</th>
                <th className="num">Days to Collect</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.key}>
                  <td className={cn(b.isOpening && "text-gray-500")}>{b.billNo || <span className="text-gray-400">{ix.type.get(b.entry!.typeId)?.name}</span>}</td>
                  <td>{fmtDate(b.date)}</td>
                  <td>
                    <Link href={`/ledger?account=${b.customer.id}`} className="hover:text-amber-700 hover:underline">
                      {b.customer.name}
                    </Link>
                  </td>
                  <td>{b.entry?.commodityId ? ix.commodity.get(b.entry.commodityId)?.name : ""}</td>
                  <td className="num">{fmtQty(b.entry?.qty)}</td>
                  <td className="num">{fmtMoney(b.amount)}</td>
                  <td className="num">{fmtMoney(b.received, { blankZero: true })}</td>
                  <td className="num font-medium">{fmtMoney(b.balance, { blankZero: true })}</td>
                  <td>{fmtDate(b.dueDate)}</td>
                  <td className="num">{b.daysOverdue || ""}</td>
                  <td>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[11px] font-semibold",
                        b.status === "PAID" && "bg-green-100 text-green-800",
                        b.status === "OVERDUE" && "bg-red-100 text-red-800",
                        b.status === "OPEN" && "bg-amber-100 text-amber-800",
                      )}
                    >
                      {b.status}
                    </span>
                  </td>
                  <td className="text-gray-600">{b.bucket}</td>
                  <td className="num">{b.daysToCollect ?? ""}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={13} className="py-6 text-center text-gray-500">
                    No bills here.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5}>{rows.length} bill(s)</td>
                <td className="num">{fmtMoney(rows.reduce((s, b) => s + b.amount, 0))}</td>
                <td className="num">{fmtMoney(rows.reduce((s, b) => s + b.received, 0))}</td>
                <td className="num">{fmtMoney(sum(rows))}</td>
                <td colSpan={5} />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-2 text-xs text-gray-500">
          OPENING rows are old dues from before the books started. Every entry that adds to what a customer owes counts as a bill, so the total
          here always equals what Balances says the customers owe. Set Credit Days on a customer in Masters to get real due dates.
        </p>
      </div>
    </div>
  );
}
