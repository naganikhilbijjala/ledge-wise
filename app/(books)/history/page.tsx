import prisma from "@/lib/prisma";
import { PageHeader } from "@/components/shell";
import { DataTable } from "@/components/data-table";
import { isUndoable, restoreFloor } from "@/lib/books/undo";
import { GoBackHere, RestorePanel } from "./restore-panel";
import { fmtAt, zoneAbbr } from "@/lib/books/dates";
import { zoneFor } from "@/lib/books/time-zone";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

type Json = Record<string, unknown> | null;

const LABELS: Record<string, string> = {
  date: "Date",
  vchSeries: "Numbering",
  vchNo: "Vch No",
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
  phone: "Phone",
  notes: "Notes",
  creditDays: "Credit days",
  interestRate: "Interest %",
  isFinanceCost: "Finance cost",
  isActive: "Active",
  unit: "Unit",
  openingQty: "Opening qty",
  openingRate: "Opening rate",
  otherLoss: "Other loss",
  batchNo: "Batch No",
  millId: "Mill",
  inputCommodityId: "Input",
  outputCommodityId: "Output",
  kind: "Kind",
  paidBefore: "Paid before",
  rate: "Rate",
  frequency: "Frequency",
  dueMonth: "Due month",
  dueDay: "Due day",
  emi: "EMI",
  limit: "Limit",
  takenOn: "Taken on",
  settledTo: "Interest settled up to",
  status: "Status",
  clearedOn: "Cleared on",
  accountId: "Account",
  coversId: "Covers loan",
  type: "Type",
  person: "Person",
  debtId: "Debt",
  forMonth: "For month",
  fromFund: "From the money sent",
  note: "Note",
  fromGroups: "FROM groups",
  toGroups: "TO groups",
  value: "Value",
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
  const session = await getServerSession(authOptions);
  const zone = await zoneFor(session?.user?.id);
  const [logs, accounts, types, coms, floor, debts] = await Promise.all([
    prisma.auditLog.findMany({ orderBy: [{ at: "desc" }, { id: "desc" }], take: 500 }),
    prisma.account.findMany({ select: { id: true, name: true } }),
    prisma.txnType.findMany({ select: { id: true, name: true } }),
    prisma.commodity.findMany({ select: { id: true, name: true } }),
    restoreFloor(),
    prisma.debt.findMany({ select: { id: true, name: true } }),
  ]);
  const names = new Map([...accounts, ...types, ...coms, ...debts].map((x) => [x.id, x.name]));

  return (
    <div className="pb-6">
      <PageHeader title="Edit history" sub="Every change to the books - who, when and what (the latest 500). Made a mistake? Press Ctrl+Z on any page, or Undo in the menu." />
      <div className="px-4">
        <RestorePanel floor={floor ? fmtAt(floor, zone) : null} zone={zone} />
        <DataTable
          countLabel="change(s)"
          empty="Nothing changed yet."
          columns={[
            { key: "when", header: `When (${zoneAbbr(zone)})`, className: "text-gray-500" },
            { key: "who", header: "Who" },
            { key: "action", header: "Action" },
            { key: "what", header: "What" },
            { key: "back", header: "" },
            { key: "details", header: "Details", className: "!whitespace-normal min-w-[22rem] text-gray-600" },
          ]}
          rows={logs.map((l) => ({
            key: l.id,
            cells: {
              when: { t: fmtAt(l.at, zone), v: l.at.getTime() },
              who: l.userName ?? "-",
              action: {
                t: l.undoneAt ? `${l.action} (undone)` : l.action,
                cls: l.undoneAt
                  ? "text-gray-400 line-through"
                  : l.action === "delete"
                    ? "text-red-700"
                    : l.action === "create"
                      ? "text-green-700"
                      : l.action === "undo" || l.action === "redo" || l.action === "restore"
                        ? "text-amber-700"
                        : "",
              },
              back: isUndoable(l.entity) && (l.undoable || l.entity !== "setting") && (!floor || l.at >= floor) ? { t: "", n: <GoBackHere at={l.at.toISOString()} /> } : "",
              what: l.summary,
              details:
                l.before && !l.after
                  ? Object.entries(l.before as Record<string, unknown>)
                      .filter(([k]) => k in LABELS)
                      .map(([k, v]) => {
                        const t = v === null || v === "" ? "blank" : String(v);
                        return `${LABELS[k]}: ${names.get(t) ?? (/^\d{4}-\d{2}-\d{2}T/.test(t) ? t.slice(0, 10) : t.slice(0, 40))}`;
                      })
                      .join(" · ")
                  : changes(l.before as Json, l.after as Json, names),
            },
          }))}
        />
      </div>
    </div>
  );
}
