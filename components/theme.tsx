"use client";

/**
 * Light / dark mode. Each device remembers its own choice ("ledgewise-theme": light | dark |
 * system); "system" follows the phone's or computer's setting. The colours themselves flip in
 * app/globals.css (the --c-* variables under .dark).
 */
import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

import { THEME_KEY as KEY } from "@/lib/theme-script";

type Theme = "light" | "dark" | "system";

function apply(t: Theme) {
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

const NEXT: Record<Theme, Theme> = { system: "dark", dark: "light", light: "system" };
const LABEL: Record<Theme, string> = { system: "Theme: device", dark: "Theme: dark", light: "Theme: light" };

export function ThemeToggle({ collapsed }: { collapsed?: boolean }) {
  const [theme, setTheme] = useState<Theme>("system");

  useEffect(() => {
    setTheme((localStorage.getItem(KEY) as Theme) || "system");
  }, []);

  useEffect(() => {
    apply(theme);
    if (theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const h = () => apply("system");
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, [theme]);

  const change = () => {
    const t = NEXT[theme];
    localStorage.setItem(KEY, t);
    setTheme(t);
  };

  const Icon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
  return (
    <button
      onClick={change}
      className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-gray-600 hover:bg-gray-100"
      title={`${LABEL[theme]} - click to change (device / dark / light)`}
    >
      <Icon size={17} className="shrink-0" />
      <span className={cn(collapsed && "md:hidden")}>{LABEL[theme]}</span>
    </button>
  );
}
