"use client";

import Link from "next/link";
import { UndoButtons } from "@/components/undo-bar";
import { InstallApp } from "@/components/install-app";
import { ThemeToggle } from "@/components/theme";
import { MoreText } from "@/components/fold";
import type { UndoState } from "@/lib/books/undo";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { useEffect, useState } from "react";
import {
  BookOpen,
  BookText,
  ChevronsLeft,
  ChevronsRight,
  Factory,
  FileUp,
  HandCoins,
  HelpCircle,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Scale,
  Settings,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/daybook", label: "Daybook", icon: BookOpen },
  { href: "/ledger", label: "Ledger", icon: BookText },
  { href: "/balances", label: "Balances", icon: Scale },
  { href: "/receivables", label: "Receivables", icon: Receipt },
  { href: "/stock", label: "Stock", icon: Package },
  { href: "/processing", label: "Processing", icon: Factory },
  { href: "/pnl", label: "P&L", icon: TrendingUp },
  { href: "/debts", label: "Debts", icon: HandCoins },
  { href: "/statements", label: "Bank statements", icon: FileUp },
  { href: "/masters", label: "Masters", icon: Users },
  { href: "/settings", label: "Rules & Settings", icon: Settings },
  { href: "/history", label: "Edit history", icon: History },
  { href: "/help", label: "Help", icon: HelpCircle },
];

export function Shell({ user, undo, children }: { user: { name: string }; undo: UndoState; children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(localStorage.getItem("nav-collapsed") === "1");
  }, []);
  useEffect(() => setOpen(false), [pathname]);

  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem("nav-collapsed", c ? "0" : "1");
      return !c;
    });
  };

  return (
    <div className="flex h-screen bg-gray-50">
      {open && <div className="fixed inset-0 z-30 bg-black/40 md:hidden no-print" onClick={() => setOpen(false)} />}
      <aside
        className={cn(
          "no-print fixed inset-y-0 left-0 z-40 flex flex-col border-r border-gray-200 bg-white transition-transform md:static md:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
          collapsed ? "w-52 md:w-14" : "w-52",
        )}
      >
        <div className="flex h-12 items-center gap-2 border-b border-gray-200 px-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" width={28} height={28} className="h-7 w-7 shrink-0" />
          <span className={cn("font-semibold text-gray-800", collapsed && "md:hidden")}>LedgeWise</span>
          <button className="ml-auto md:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href) || (href === "/debts" && pathname.startsWith("/loans"));
            return (
              <Link
                key={href}
                href={href}
                title={label}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm",
                  active ? "bg-amber-100 font-medium text-amber-900" : "text-gray-600 hover:bg-gray-100",
                )}
              >
                <Icon size={17} className="shrink-0" />
                <span className={cn(collapsed && "md:hidden")}>{label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="px-2 pb-1">
          <UndoButtons state={undo} collapsed={collapsed} />
        </div>
        <div className="border-t border-gray-200 p-2">
          <div className={cn("truncate px-2.5 pb-1 text-xs text-gray-500", collapsed && "md:hidden")}>{user.name}</div>
          <InstallApp
            collapsed={collapsed}
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-gray-600 hover:bg-gray-100"
          />
          <ThemeToggle collapsed={collapsed} />
          <button
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-gray-600 hover:bg-red-50 hover:text-red-600"
            title="Sign out"
          >
            <LogOut size={17} className="shrink-0" />
            <span className={cn(collapsed && "md:hidden")}>Sign out</span>
          </button>
          <button
            onClick={toggle}
            className="hidden w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-gray-500 hover:bg-gray-100 md:flex"
            title={collapsed ? "Expand menu" : "Collapse menu"}
          >
            {collapsed ? <ChevronsRight size={17} /> : <ChevronsLeft size={17} />}
            <span className={cn(collapsed && "md:hidden")}>Collapse</span>
          </button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-12 items-center gap-2 border-b border-gray-200 bg-white px-3 md:hidden">
          <button onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu size={20} />
          </button>
          <span className="font-semibold">{(pathname.startsWith("/loans") ? "Debts" : NAV.find((n) => (n.href === "/" ? pathname === "/" : pathname.startsWith(n.href)))?.label)}</span>
        </header>
        <main className="min-h-0 flex-1 overflow-auto print-full">{children}</main>
      </div>
    </div>
  );
}

/** Standard page header used by every report. */
export function PageHeader({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 px-4 pb-3 pt-4">
      <div>
        <h1 className="page-title">{title}</h1>
        {sub && <MoreText className="page-sub">{sub}</MoreText>}
      </div>
      {children && <div className="no-print flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
