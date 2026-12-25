"use client";

import Link from "next/link";
import { CookingPot, LayoutDashboard } from "lucide-react";
import { useEffect } from "react";
import { attachQueueFlusher } from "@/lib/portal/write-queue";
import SyncStatus from "./sync-status";

export default function TopBar({ greeting, isAdmin = false }: { greeting: string; isAdmin?: boolean }) {
  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch((e) => {
        console.warn("Service worker registration failed", e);
      });
    }
    return attachQueueFlusher();
  }, []);

  return (
    <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm">
      <div className="px-4 py-3 flex items-center gap-3 max-w-5xl mx-auto">
        <div className="w-8 h-8 bg-emerald-700 rounded-lg flex items-center justify-center">
          <CookingPot className="w-4 h-4 text-white" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-stone-900 truncate">{greeting}</p>
        </div>
        <SyncStatus />
        {isAdmin && (
          <Link
            href="/"
            className="md:hidden inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-lg bg-stone-100 text-xs font-medium text-stone-700"
          >
            <LayoutDashboard className="w-4 h-4" aria-hidden="true" />
            Coach view
          </Link>
        )}
      </div>
    </header>
  );
}
