"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard } from "lucide-react";
import { PORTAL_NAV_ITEMS, isPortalNavActive } from "@/components/portal/nav-items";

export default function TopNav({ isAdmin = false }: { isAdmin?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Portal" className="hidden md:block bg-white border-b border-stone-200">
      <ul className="max-w-5xl mx-auto px-4 flex gap-1">
        {PORTAL_NAV_ITEMS.map((t) => {
          const active = isPortalNavActive(pathname, t);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 -mb-px transition-colors ${
                  active
                    ? "text-emerald-700 border-emerald-700"
                    : "text-stone-600 border-transparent hover:text-stone-900"
                }`}
              >
                <t.icon className="w-4 h-4" aria-hidden="true" />
                {t.label}
              </Link>
            </li>
          );
        })}
        {isAdmin && (
          <li className="ml-auto">
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-4 py-3 text-sm font-medium text-stone-600 hover:text-stone-900"
            >
              <LayoutDashboard className="w-4 h-4" aria-hidden="true" />
              Coach view
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}
