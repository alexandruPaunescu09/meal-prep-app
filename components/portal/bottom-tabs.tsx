"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { PORTAL_NAV_ITEMS, isPortalNavActive, type PortalNavItem } from "@/components/portal/nav-items";

export default function BottomTabs() {
  const pathname = usePathname();
  const router = useRouter();

  function tab(t: PortalNavItem) {
    const active = isPortalNavActive(pathname, t);
    return (
      <li key={t.href}>
        <Link
          href={t.href}
          aria-current={active ? "page" : undefined}
          className={`flex flex-col items-center justify-center py-3 min-h-[64px] gap-1 text-xs font-medium ${
            active ? "text-emerald-700" : "text-stone-500"
          }`}
        >
          <t.icon className="w-5 h-5" aria-hidden="true" />
          {t.label}
        </Link>
      </li>
    );
  }

  return (
    <nav
      aria-label="Portal"
      className="fixed bottom-0 inset-x-0 z-30 bg-white/90 backdrop-blur-md border-t border-stone-200 pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="grid grid-cols-5 items-center">
        {PORTAL_NAV_ITEMS.slice(0, 2).map(tab)}
        <li className="flex justify-center">
          <button
            type="button"
            aria-label="Quick add food"
            onClick={() => {
              if (pathname === "/portal") window.dispatchEvent(new CustomEvent("portal:quick-add"));
              else router.push("/portal?add=1");
            }}
            className="-mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-700 text-white shadow-md ring-4 ring-[#faf9f6] hover:bg-emerald-800 active:scale-95 transition"
          >
            <Plus className="w-5 h-5" aria-hidden="true" />
          </button>
        </li>
        {PORTAL_NAV_ITEMS.slice(2).map(tab)}
      </ul>
    </nav>
  );
}
