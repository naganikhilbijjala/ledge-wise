import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { AutoForm, PrintButton } from "@/components/filters";
import { DataTable } from "@/components/data-table";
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
        <DataTable
          countLabel="bill(s)"
          maxHeight="calc(100vh - 290px)"
          empty="No bills here."
          columns={[
            { key: "bill", header: "Bill / Ref No" },
            { key: "date", header: "Bill Date", kind: "date" },
            { key: "customer", header: "Customer" },
            { key: "commodity", header: "Commodity" },
            { key: "qty", header: "Qty", align: "right" },
            { key: "amount", header: "Bill Amount", align: "right", total: "money" },
            { key: "received", header: "Received", align: "right", total: "money" },
            { key: "balance", header: "Balance Due", align: "right", total: "money", className: "font-medium" },
            { key: "due", header: "Due Date", kind: "date" },
            { key: "overdue", header: "Days Overdue", align: "right" },
            { key: "status", header: "Status" },
            { key: "age", header: "Age", className: "text-gray-600" },
            { key: "collect", header: "Days to Collect", align: "right" },
          ]}
          rows={rows.map((b) => {
            const typeName = b.entry ? ix.type.get(b.entry.typeId)?.name ?? "" : "";
            return {
              key: b.key,
              cells: {
                bill: b.billNo
                  ? { t: b.billNo, cls: cn(b.isOpening && "text-gray-500") }
                  : { t: typeName, n: <span className="text-gray-400">{typeName}</span> },
                date: fmtDate(b.date),
                customer: {
                  t: b.customer.name,
                  n: (
                    <Link href={`/ledger?account=${b.customer.id}`} className="hover:text-amber-700 hover:underline">
                      {b.customer.name}
                    </Link>
                  ),
                },
                commodity: b.entry?.commodityId ? ix.commodity.get(b.entry.commodityId)?.name ?? "" : "",
                qty: { t: fmtQty(b.entry?.qty), v: b.entry?.qty ?? null },
                amount: { t: fmtMoney(b.amount), v: b.amount },
                received: { t: fmtMoney(b.received, { blankZero: true }), v: b.received || null },
                balance: { t: fmtMoney(b.balance, { blankZero: true }), v: b.balance || null },
                due: fmtDate(b.dueDate),
                overdue: { t: b.daysOverdue ? String(b.daysOverdue) : "", v: b.daysOverdue || null },
                status: {
                  t: b.status,
                  n: (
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
                  ),
                },
                age: b.bucket,
                collect: { t: b.daysToCollect == null ? "" : String(b.daysToCollect), v: b.daysToCollect ?? null },
              },
            };
          })}
        />
        <p className="mt-2 text-xs text-gray-500">
          OPENING rows are old dues from before the books started. Every entry that adds to what a customer owes counts as a bill, so the total
          here always equals what Balances says the customers owe. Set Credit Days on a customer in Masters to get real due dates.
        </p>
      </div>
    </div>
  );
}
