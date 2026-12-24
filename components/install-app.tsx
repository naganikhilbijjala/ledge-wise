"use client";

/**
 * "Install app" on phones and tablets: puts LedgeWise on the home screen as an app.
 * Android (Chrome, Edge, Samsung) shows its own install box; iPhones and other browsers do not let
 * a page do that, so there the button shows the steps. Hidden on computers and inside the
 * installed app. The app still needs the internet: nothing from the books is kept on the phone.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, X } from "lucide-react";
import { INSTALL_EVENT } from "@/lib/install-script";
import { cn } from "@/lib/utils";

type InstallPrompt = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type InstallWindow = Window & { __installPrompt?: InstallPrompt };

function device(): "ios" | "android" | null {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return "ios";
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return "ios"; // iPads say they are a Mac
  return /Android/.test(ua) ? "android" : null;
}

const installed = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function InstallApp({ className, collapsed }: { className?: string; collapsed?: boolean }) {
  const [on, setOn] = useState<"ios" | "android" | null>(null);
  const [ready, setReady] = useState(false); // the phone can show its own install box
  const [steps, setSteps] = useState(false);

  useEffect(() => {
    if (installed()) return;
    setOn(device());
    const sync = () => setReady(!!(window as InstallWindow).__installPrompt);
    const done = () => {
      setOn(null);
      setSteps(false);
    };
    sync();
    window.addEventListener(INSTALL_EVENT, sync);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener(INSTALL_EVENT, sync);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  useEffect(() => {
    if (!steps) return;
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && setSteps(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [steps]);

  if (!on) return null;

  const install = async () => {
    const w = window as InstallWindow;
    const offer = w.__installPrompt;
    if (!ready || !offer) return setSteps(true);
    w.__installPrompt = undefined; // each offer works once
    setReady(false);
    try {
      await offer.prompt();
    } catch {
      setSteps(true);
    }
  };

  return (
    <>
      <button type="button" onClick={() => void install()} className={className} title="Install app">
        <Download size={17} className="shrink-0" />
        <span className={cn(collapsed && "md:hidden")}>Install app</span>
      </button>
      {steps &&
        createPortal(
          <div className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={() => setSteps(false)}>
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="install-title"
              className="w-full max-w-sm rounded-lg bg-white p-4 text-sm text-gray-700 shadow-lg"
              onClick={(ev) => ev.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 id="install-title" className="text-base font-semibold text-gray-900">
                  Install LedgeWise
                </h2>
                <button type="button" autoFocus onClick={() => setSteps(false)} aria-label="Close" className="p-1 text-gray-500">
                  <X size={18} />
                </button>
              </div>
              {on === "ios" ? (
                <ol className="list-decimal space-y-2 pl-5">
                  <li>
                    Tap the browser&apos;s <b>Share</b> button (a square with an arrow pointing up). If you don&apos;t see it, tap <b>•••</b> first.
                  </li>
                  <li>
                    Scroll down and tap <b>Add to Home Screen</b>.
                  </li>
                  <li>
                    Tap <b>Add</b>.
                  </li>
                </ol>
              ) : (
                <ol className="list-decimal space-y-2 pl-5">
                  <li>
                    Open the browser&apos;s menu (<b>⋮</b> or <b>☰</b>).
                  </li>
                  <li>
                    Tap <b>Install app</b> or <b>Add to Home screen</b>.
                  </li>
                  <li>
                    Tap <b>Install</b>.
                  </li>
                </ol>
              )}
              <p className="mt-3 text-xs text-gray-500">
                Opened this from WhatsApp or another app? Open it in {on === "ios" ? "Safari" : "Chrome"} first.
              </p>
            </div>
          </div>,
          document.body, // not inside the side menu: its transform would trap this box
        )}
    </>
  );
}
