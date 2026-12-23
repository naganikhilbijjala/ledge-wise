import prisma from "@/lib/prisma";
import { PageHeader } from "@/components/shell";

type Json = Record<string, unknown> | null;

const LABELS: Record<string, string> = {
  date: "Date",
  amount: "Amount",
  gstRate: "GST %",
  gstOverride: "GST (Rs)",
  billNo: "Bill No",
  qty: "Quantity",
  narration: "Narration",
  name: "Name",
  group: "Group",
  openingBalance: "Opening",
  inputQty: "Input qty",
  outputQty: "Output qty",
  typeId: "Type",
  fromId: "FROM",
  toId: "TO",
  partyId: "Party",
  commodityId: "Commodity",
};

function changes(before: Json, after: Json, names: Map<string, string>): string {
  if (!before || !after) return "";
  const out: string[] = [];
  for (const k of Object.keys(LABELS)) {
    if (!(k in after)) continue;
    const show = (v: unknown) => {
      if (v === null || v === undefined || v === "") return "blank";
      const s = String(v);
      return names.get(s) ?? (/^\d{4}-\d{2}-\d{2}T/.test(s) ? s.slice(0, 10) : s);
    };
    const a = show(before[k]);
    const b = show(after[k]);
    if (a !== b) out.push(`${LABELS[k]}: ${a} → ${b}`);
  }
  return out.join(" · ");
}

export default async function HistoryPage() {
  const [logs, accounts, types, coms] = await Promise.all([
    prisma.auditLog.findMany({ orderBy: { at: "desc" }, take: 300 }),
    prisma.account.findMany({ select: { id: true, name: true } }),
    prisma.txnType.findMany({ select: { id: true, name: true } }),
    prisma.commodity.findMany({ select: { id: true, name: true } }),
  ]);
  const names = new Map([...accounts, ...types, ...coms].map((x) => [x.id, x.name]));
  const fmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

  return (
    <div className="pb-6">
      <PageHeader title="Edit history" sub="Every change to the books - who, when and what. The latest 300 changes." />
      <div className="px-4">
        <div className="overflow-auto rounded border border-gray-300 bg-white">
          <table className="sheet w-full">
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>What</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="text-gray-500">{fmt.format(l.at)}</td>
                  <td>{l.userName ?? "-"}</td>
                  <td className={l.action === "delete" ? "text-red-700" : l.action === "create" ? "text-green-700" : ""}>{l.summary}</td>
                  <td className="whitespace-normal text-gray-600">
                    {l.action === "delete" && l.before
                      ? Object.entries(l.before as Record<string, unknown>)
                          .filter(([k]) => k in LABELS)
                          .map(([k, v]) => `${LABELS[k]}: ${names.get(String(v)) ?? (v === null ? "blank" : String(v).slice(0, 40))}`)
                          .join(" · ")
                      : changes(l.before as Json, l.after as Json, names)}
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-gray-500">
                    Nothing changed yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
