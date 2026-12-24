import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { AutoForm, PrintButton } from "@/components/filters";
import { DataTable } from "@/components/data-table";
import { loadIndex } from "@/lib/books/load";
import { GROUPS, balanceMeaning } from "@/lib/books/constants";
import { computeBalances } from "@/lib/books/engine";
import { fmtDate, isValidISO, todayIST } from "@/lib/books/dates";
import { fmtDrCr, fmtMoney, fmtPct, round2 } from "@/lib/books/format";
import { cn } from "@/lib/utils";

export default async function BalancesPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string; q?: string; asof?: string; zero?: string }>;
}) {
  const sp = await searchParams;
  const ix = await loadIndex();
  const asof = isValidISO(sp.asof) ? sp.asof : undefined;
  const all = [...computeBalances(ix, { upTo: asof }).values()];
  const group = sp.group && (GROUPS as readonly string[]).includes(sp.group) ? sp.group : "";
  const q = (sp.q ?? "").trim().toLowerCase();
  const hideZero = sp.zero === "hide";

  let rows = all.filter((r) => (!group || r.account.group === group) && (!q || r.account.name.toLowerCase().includes(q)));
  if (hideZero) rows = rows.filter((r) => Math.abs(r.balance) >= 0.005);
  rows.sort(
    (a, b) => GROUPS.indexOf(a.account.group as never) - GROUPS.indexOf(b.account.group as never) || a.account.sortOrder - b.account.sortOrder,
  );
  const totalDr = round2(all.filter((r) => r.balance > 0).reduce((s, r) => s + r.balance, 0));
  const totalCr = round2(-all.filter((r) => r.balance < 0).reduce((s, r) => s + r.balance, 0));
  const diff = round2(totalDr - totalCr);

  return (
    <div className="pb-6">
      <PageHeader
        title="Balances"
        sub={`Where every account stands ${asof ? `on ${fmtDate(asof)}` : `today (${fmtDate(todayIST())})`}. Dr = they owe you / you hold it. Cr = you owe it / it is income.`}
      >
        <PrintButton />
      </PageHeader>
      <div className="no-print px-4 pb-3">
        <AutoForm>
          <select name="group" defaultValue={group} className="field">
            <option value="">All groups</option>
            {GROUPS.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <input name="q" defaultValue={sp.q} placeholder="Search name" className="field w-44" />
          <select name="zero" defaultValue={sp.zero ?? ""} className="field">
            <option value="">Show settled accounts</option>
            <option value="hide">Hide settled accounts</option>
          </select>
          <label className="text-gray-500">As on</label>
          <input type="date" name="asof" defaultValue={asof} className="field" />
          <span className={cn("ml-auto rounded px-2 py-1", diff === 0 ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700")}>
            <span title="Total of every Dr balance must equal the total of every Cr balance - each Daybook line adds the same amount to both sides">
              Book check: Dr {fmtMoney(totalDr, { decimals: 0 })} = Cr {fmtMoney(totalCr, { decimals: 0 })} →
            </span>{" "}
            {diff === 0 ? "OK - books balance" : `PROBLEM - off by ${fmtMoney(diff)}`}
          </span>
        </AutoForm>
      </div>
      <div className="px-4">
        <DataTable
          countLabel={`account(s)${group ? ` in ${group}` : ""}`}
          columns={[
            { key: "name", header: "Account" },
            { key: "group", header: "Group", className: "text-gray-500" },
            { key: "opening", header: "Opening", align: "right" },
            { key: "dr", header: "Total Debit (In)", align: "right", total: "money" },
            { key: "cr", header: "Total Credit (Out)", align: "right", total: "money" },
            { key: "balance", phone: 1, header: "Balance", align: "right", total: "drcr" },
            { key: "meaning", phone: 2, header: "What this means", className: "text-gray-600" },
            { key: "rate", header: "Interest %", align: "right", className: "text-gray-500" },
            { key: "interest", header: "Yearly interest", align: "right", total: "money0" },
          ]}
          rows={rows.map((r) => ({
            key: r.account.id,
            cls: cn(!r.account.isActive && "text-gray-400"),
            cells: {
              name: {
                t: r.account.name,
                n: (
                  <Link href={`/ledger?account=${r.account.id}`} className="hover:text-amber-700 hover:underline">
                    {r.account.name}
                  </Link>
                ),
              },
              group: { t: r.account.group, v: GROUPS.indexOf(r.account.group as never) * 10000 + r.account.sortOrder },
              opening: { t: r.opening ? fmtDrCr(r.opening) : "", v: r.opening || null },
              dr: { t: fmtMoney(r.dr, { blankZero: true }), v: r.dr || null, f: `Total of Daybook lines TO ${r.account.name} (incl. GST it carries) = ${fmtMoney(r.dr)}` },
              cr: { t: fmtMoney(r.cr, { blankZero: true }), v: r.cr || null, f: `Total of Daybook lines FROM ${r.account.name} (incl. GST it carries) = ${fmtMoney(r.cr)}` },
              balance: {
                t: fmtDrCr(r.balance),
                v: round2(r.balance),
                cls: cn("font-medium", r.balance < 0 && "text-red-700"),
                f: `Opening ${fmtDrCr(r.opening)} + Total Debit ${fmtMoney(r.dr)} − Total Credit ${fmtMoney(r.cr)} = ${fmtDrCr(r.balance)}`,
              },
              meaning: balanceMeaning(r.account.group, r.balance, r.account.id === ix.books.gstAccountId),
              rate: { t: r.account.interestRate ? fmtPct(r.account.interestRate, 2) : "", v: r.account.interestRate || null },
              interest: {
                t: fmtMoney(r.yearlyInterest, { blankZero: true, decimals: 0 }),
                v: r.yearlyInterest || null,
                f: r.yearlyInterest ? `Balance owed ${fmtMoney(-r.balance, { decimals: 0 })} × Interest ${fmtPct(r.account.interestRate, 2)} = ${fmtMoney(r.yearlyInterest, { decimals: 0 })}` : undefined,
              },
            },
          }))}
        />
      </div>
    </div>
  );
}
