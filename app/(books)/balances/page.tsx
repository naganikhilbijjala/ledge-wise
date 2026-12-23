import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { AutoForm, PrintButton } from "@/components/filters";
import { loadIndex } from "@/lib/books/load";
import { GROUPS, balanceMeaning } from "@/lib/books/constants";
import { computeBalances } from "@/lib/books/engine";
import { fmtDate, isValidISO, todayIST } from "@/lib/books/dates";
import { fmtDrCr, fmtMoney, fmtPct, round2 } from "@/lib/books/format";
import { cn } from "@/lib/utils";

const SORTS = { name: "Name", group: "Group", balance: "Balance (largest first)" } as const;

export default async function BalancesPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string; q?: string; sort?: string; asof?: string; zero?: string }>;
}) {
  const sp = await searchParams;
  const ix = await loadIndex();
  const asof = isValidISO(sp.asof) ? sp.asof : undefined;
  const all = [...computeBalances(ix, { upTo: asof }).values()];
  const group = sp.group && (GROUPS as readonly string[]).includes(sp.group) ? sp.group : "";
  const q = (sp.q ?? "").trim().toLowerCase();
  const sort = (sp.sort ?? "group") as keyof typeof SORTS;
  const hideZero = sp.zero === "hide";

  let rows = all.filter((r) => (!group || r.account.group === group) && (!q || r.account.name.toLowerCase().includes(q)));
  if (hideZero) rows = rows.filter((r) => Math.abs(r.balance) >= 0.005);
  rows.sort((a, b) =>
    sort === "name"
      ? a.account.name.localeCompare(b.account.name)
      : sort === "balance"
        ? Math.abs(b.balance) - Math.abs(a.balance)
        : GROUPS.indexOf(a.account.group as never) - GROUPS.indexOf(b.account.group as never) || a.account.sortOrder - b.account.sortOrder,
  );
  const totalDr = round2(all.filter((r) => r.balance > 0).reduce((s, r) => s + r.balance, 0));
  const totalCr = round2(-all.filter((r) => r.balance < 0).reduce((s, r) => s + r.balance, 0));
  const diff = round2(totalDr - totalCr);
  const shownTotal = rows.reduce((s, r) => s + r.balance, 0);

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
          <select name="sort" defaultValue={sort} className="field">
            {Object.entries(SORTS).map(([k, v]) => (
              <option key={k} value={k}>
                Sort: {v}
              </option>
            ))}
          </select>
          <select name="zero" defaultValue={sp.zero ?? ""} className="field">
            <option value="">Show settled accounts</option>
            <option value="hide">Hide settled accounts</option>
          </select>
          <label className="text-gray-500">As on</label>
          <input type="date" name="asof" defaultValue={asof} className="field" />
          <span className={cn("ml-auto rounded px-2 py-1", diff === 0 ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700")}>
            Book check: Dr {fmtMoney(totalDr, { decimals: 0 })} = Cr {fmtMoney(totalCr, { decimals: 0 })} →{" "}
            {diff === 0 ? "OK - books balance" : `PROBLEM - off by ${fmtMoney(diff)}`}
          </span>
        </AutoForm>
      </div>
      <div className="px-4">
        <div className="overflow-auto rounded border border-gray-300 bg-white print-full" style={{ maxHeight: "calc(100vh - 170px)" }}>
          <table className="sheet w-full">
            <thead>
              <tr>
                <th>Account</th>
                <th>Group</th>
                <th className="num">Opening</th>
                <th className="num">Total Debit (In)</th>
                <th className="num">Total Credit (Out)</th>
                <th className="num">Balance</th>
                <th>What this means</th>
                <th className="num">Interest %</th>
                <th className="num">Yearly interest</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.account.id} className={cn(!r.account.isActive && "text-gray-400")}>
                  <td>
                    <Link href={`/ledger?account=${r.account.id}`} className="hover:text-amber-700 hover:underline">
                      {r.account.name}
                    </Link>
                  </td>
                  <td className="text-gray-500">{r.account.group}</td>
                  <td className="num">{r.opening ? fmtDrCr(r.opening) : ""}</td>
                  <td className="num">{fmtMoney(r.dr, { blankZero: true })}</td>
                  <td className="num">{fmtMoney(r.cr, { blankZero: true })}</td>
                  <td className={cn("num font-medium", r.balance < 0 && "text-red-700")}>{fmtDrCr(r.balance)}</td>
                  <td className="text-gray-600">{balanceMeaning(r.account.group, r.balance, r.account.id === ix.books.gstAccountId)}</td>
                  <td className="num text-gray-500">{r.account.interestRate ? fmtPct(r.account.interestRate, 2) : ""}</td>
                  <td className="num">{fmtMoney(r.yearlyInterest, { blankZero: true, decimals: 0 })}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5}>
                  {rows.length} account(s){group ? ` in ${group}` : ""}
                </td>
                <td className="num">{fmtDrCr(shownTotal)}</td>
                <td />
                <td />
                <td className="num">{fmtMoney(rows.reduce((s, r) => s + r.yearlyInterest, 0), { decimals: 0 })}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
