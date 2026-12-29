import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/debts", label: "Debts list" },
  { href: "/debts/money", label: "Money sent & paid" },
  { href: "/debts/interest", label: "Interest due" },
  { href: "/debts/payoff", label: "Payoff plan" },
  { href: "/debts/progress", label: "Progress" },
  { href: "/loans", label: "Check against books" },
];

/** Tabs across the top of the Debts pages. */
export function DebtsTabs({ active }: { active: string }) {
  return (
    <div className="no-print flex gap-1 overflow-x-auto border-b border-gray-200 px-4 pt-3">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={cn(
            "whitespace-nowrap rounded-t border border-b-0 px-3 py-1.5 text-sm",
            t.href === active ? "border-gray-200 bg-white font-semibold text-amber-800" : "border-transparent text-gray-600 hover:bg-gray-50",
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
