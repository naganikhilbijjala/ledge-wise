"use client";

import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { fmtDate, fmtMonth } from "@/lib/books/dates";
import { fm, fmtMoney, fmtQty, fq } from "@/lib/books/format";

export interface StockLedgerView {
  id: string;
  name: string;
  unit: string;
  opening: number;
  otherLoss: number;
  closing: number;
  /** Stretches of days the stock was below zero. */
  below: { from: string; until: string | null; lowest: number }[];
  months: { month: string; opening: number; bought: number; purchaseValue: number; made: number; used: number; sold: number; saleValue: number; closing: number }[];
  lines: {
    key: string;
    date: string;
    kind: "bought" | "made" | "used" | "sold";
    ref: string;
    who: string;
    accountId: string | null;
    in: number;
    out: number;
    amount: number | null;
    balance: number;
    note: string;
  }[];
}

const WORD = { bought: "Purchase", made: "Made", used: "Used in processing", sold: "Sale" };
const qty = (n: number) => (Math.abs(n) < 0.0005 ? "0" : fmtQty(n));
const blank = (n: number) => ({ t: n ? fmtQty(n) : "", v: n || null });
const rs = (n: number) => ({ t: fmtMoney(n, { blankZero: true, decimals: 0 }), v: n || null });
const rate = (value: number, q: number) => {
  const r = q ? value / q : 0;
  return { t: fmtMoney(r, { blankZero: true, decimals: 0 }), v: r || null, f: q ? `Value ${fm(value)} ÷ Quantity ${fq(q)} = ${fm(r)}` : undefined };
};

/** One commodity below the Stock table: totals of each month, then every purchase, sale and batch. */
export function StockLedger({ item: L }: { item: StockLedgerView }) {
  const sum = (k: "bought" | "purchaseValue" | "made" | "used" | "sold" | "saleValue") => L.months.reduce((s, m) => s + m[k], 0);
  // items that are never milled do not need the processing columns
  const milled = sum("made") > 0 || sum("used") > 0;
  const figures = (m: Omit<StockLedgerView["months"][number], "month" | "opening" | "closing">) => ({
    bought: blank(m.bought),
    pv: rs(m.purchaseValue),
    ap: rate(m.purchaseValue, m.bought),
    made: blank(m.made),
    used: blank(m.used),
    sold: blank(m.sold),
    sv: rs(m.saleValue),
    as: rate(m.saleValue, m.sold),
  });
  return (
    <section className="mt-4" aria-label={`Stock ledger, ${L.name}`}>
      <h2 className="mb-2 text-lg font-semibold">
        {L.name} <span className="text-sm font-normal text-gray-500">({L.unit}) · closing stock {qty(L.closing)}</span>
      </h2>
      <h3 className="mb-1 text-sm font-semibold text-gray-700">Month by month</h3>
      <DataTable
        key={`${L.id}-months`}
        countLabel="months"
        maxHeight="none"
        empty="Nothing bought, made or sold yet."
        columns={[
          { key: "month", header: "Month", kind: "date" },
          { key: "opening", header: "Opening", align: "right" },
          { key: "bought", phone: 1, header: "Bought", align: "right" },
          { key: "pv", header: "Purchase value", align: "right" },
          { key: "ap", phone: 2, header: "Avg purchase", align: "right", className: "font-medium" },
          ...(milled
            ? [
                { key: "made", header: "Made", align: "right" as const },
                { key: "used", header: "Used in processing", align: "right" as const },
              ]
            : []),
          { key: "sold", phone: 3, header: "Sold", align: "right" },
          { key: "sv", header: "Sale value", align: "right" },
          { key: "as", phone: 4, header: "Avg sale", align: "right", className: "font-medium" },
          { key: "closing", header: "Closing", align: "right", className: "font-medium" },
        ]}
        rows={[
          ...L.months.map((m) => ({
            key: m.month || "none",
            cells: {
              month: { t: m.month ? fmtMonth(m.month) : "No date", v: m.month },
              opening: { t: qty(m.opening), v: m.opening },
              ...figures(m),
              closing: {
                t: qty(m.closing),
                v: m.closing,
                cls: m.closing < -0.0005 ? "text-red-700" : undefined,
                f: `Opening ${fq(m.opening)} + Bought ${fq(m.bought)} + Made ${fq(m.made)} − Used ${fq(m.used)} − Sold ${fq(m.sold)} = ${fq(m.closing)}`,
              },
            },
          })),
          {
            key: "total",
            pin: "bottom" as const,
            cells: {
              month: "Total",
              opening: qty(L.opening),
              ...figures({ bought: sum("bought"), purchaseValue: sum("purchaseValue"), made: sum("made"), used: sum("used"), sold: sum("sold"), saleValue: sum("saleValue") }),
              closing: { t: qty(L.closing), f: L.otherLoss ? `After Other Loss ${fq(L.otherLoss)}, which has no date` : undefined },
            },
          },
        ]}
      />
      <h3 className="mb-1 mt-4 text-sm font-semibold text-gray-700">Every purchase, sale and batch</h3>
      <DataTable
        key={`${L.id}-lines`}
        countLabel="lines"
        maxHeight="none"
        empty="Nothing bought, made or sold yet."
        columns={[
          { key: "date", header: "Date", kind: "date" },
          { key: "ref", header: "Vch / Batch", className: "text-gray-500" },
          { key: "kind", header: "Type" },
          { key: "who", phone: 4, header: "Particulars" },
          { key: "in", phone: 1, header: "In", align: "right", total: "qty" },
          { key: "out", phone: 2, header: "Out", align: "right", total: "qty" },
          { key: "balance", header: "Stock left", align: "right", className: "font-medium" },
          { key: "rate", phone: 3, header: "Rate", align: "right" },
          { key: "amount", header: "Amount", align: "right" },
          { key: "note", header: "Narration", className: "max-w-xs truncate" },
        ]}
        rows={[
          { key: "opening", pin: "top" as const, cls: "section", cells: { date: { t: "Opening stock", span: 4 }, balance: qty(L.opening) } },
          ...L.lines.map((l) => ({
            key: l.key,
            cells: {
              date: l.date ? fmtDate(l.date) : "No date",
              ref: l.ref,
              kind: { t: WORD[l.kind], cls: l.kind === "sold" ? "text-green-700" : l.kind === "bought" ? "text-blue-700" : "text-gray-600" },
              who: {
                t: l.who,
                n: l.accountId ? (
                  <Link href={`/ledger?account=${l.accountId}`} className="hover:text-amber-700 hover:underline">
                    {l.who}
                  </Link>
                ) : undefined,
              },
              in: blank(l.in),
              out: blank(l.out),
              balance: { t: qty(l.balance), v: l.balance, cls: l.balance < -0.0005 ? "text-red-700" : undefined },
              rate: l.amount === null ? "" : rate(l.amount, l.in + l.out),
              amount: l.amount === null ? "" : rs(l.amount),
              note: l.note,
            },
          })),
          ...(L.otherLoss ? [{ key: "loss", pin: "bottom" as const, cells: { date: { t: "Other loss", span: 4 }, out: qty(L.otherLoss) } }] : []),
          { key: "closing", pin: "bottom" as const, cls: "closing", cells: { date: { t: "Closing stock", span: 4 }, balance: qty(L.closing) } },
        ]}
      />
    </section>
  );
}
