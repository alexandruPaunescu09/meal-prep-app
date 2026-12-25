"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { SIGN_OUT_FAILED_MESSAGE, signOutAndClear } from "@/lib/portal/local-state";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import AuthWatcher from "@/components/auth-watcher";
import MyDiaryLink from "@/components/admin/my-diary-link";
import {
  LayoutDashboard,
  Carrot,
  CookingPot,
  CalendarDays,
  Users,
  Package,
  ClipboardList,
  Star,
  LogOut,
  Loader2,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeKey?: "reviews";
  children?: { name: string; href: string; badgeKey?: "foods" }[];
}

const navigation: NavItem[] = [
  { name: "Dashboard", href: "/", icon: LayoutDashboard },
  {
    name: "Ingredients",
    href: "/ingredients",
    icon: Carrot,
    children: [
      { name: "Categories", href: "/ingredients/categories" },
      { name: "Import receipt", href: "/ingredients/import" },
      { name: "Customer foods", href: "/ingredients/foods", badgeKey: "foods" },
    ],
  },
  {
    name: "Recipes",
    href: "/recipes",
    icon: CookingPot,
    children: [{ name: "Import recipe", href: "/recipes/import" }],
  },
  { name: "Meal Plans", href: "/meal-plans", icon: CalendarDays },
  {
    name: "Prep",
    href: "/prep",
    icon: ClipboardList,
    children: [{ name: "Prep rules", href: "/prep/rules" }],
  },
  {
    name: "Reviews",
    href: "/reviews",
    icon: Star,
    badgeKey: "reviews",
    children: [{ name: "Review tags", href: "/reviews/tags" }],
  },
  { name: "Clients", href: "/clients", icon: Users },
  { name: "Containers", href: "/containers", icon: Package },
];

export default function AppShell({
  children,
  unreadReviews = 0,
  pendingFoods = 0,
  userEmail = null,
  diaryLinked = false,
}: {
  /** The admin's profile is linked to a client record, so /portal (My diary) is open to them. */
  diaryLinked?: boolean;
  children: React.ReactNode;
  unreadReviews?: number;
  /** Customer-added foods waiting for review (badge on Ingredients > Customer foods). */
  pendingFoods?: number;
  userEmail?: string | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createClient();
  const toast = useToast();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const hamburgerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  async function handleLogout() {
    setSigningOut(true);
    if (!(await signOutAndClear(supabase))) {
      toast.error(SIGN_OUT_FAILED_MESSAGE);
      setSigningOut(false);
      return;
    }
    router.push("/login");
    router.refresh();
  }

  useEffect(() => {
    try {
      if (localStorage.getItem("admin:sidebar-collapsed") === "1") {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCollapsed(true);
      }
    } catch {
      /* storage unavailable */
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem("admin:sidebar-collapsed", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  // Escape closes the drawer; focus moves in on open and back on close.
  useEffect(() => {
    if (sidebarOpen) {
      wasOpen.current = true;
      closeRef.current?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") setSidebarOpen(false);
      };
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      hamburgerRef.current?.focus();
    }
  }, [sidebarOpen]);

  function isActive(href: string) {
    return pathname === href || (href !== "/" && pathname.startsWith(href));
  }

  return (
    <div className="h-full flex">
      <AuthWatcher />
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 lg:hidden"
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        aria-label="Main navigation"
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 ${
          collapsed ? "lg:w-16" : "lg:w-60"
        } shrink-0 bg-[#14221d] text-white flex flex-col transition-transform lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className={`h-16 flex items-center gap-3 px-6 ${collapsed ? "lg:px-0 lg:justify-center" : ""} border-b border-white/10`}>
          <div className="w-8 h-8 shrink-0 bg-emerald-500 rounded-lg flex items-center justify-center">
            <CookingPot className="w-4 h-4 text-white" />
          </div>
          <span className={`font-bold text-lg ${collapsed ? "lg:hidden" : ""}`}>Meal Prep</span>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close navigation menu"
            className="ml-auto lg:hidden p-1 rounded hover:bg-white/10"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navigation.map((item) => {
            const active = isActive(item.href);
            const childActive = item.children?.some((c) => isActive(c.href));
            const badge =
              item.badgeKey === "reviews" && unreadReviews > 0
                ? unreadReviews
                : null;
            const childBadge =
              pendingFoods > 0 &&
              item.children?.some((c) => c.badgeKey === "foods");
            const showChildren = Boolean(item.children) && (active || childActive);
            return (
              <div key={item.name}>
                <Link
                  href={item.href}
                  title={item.name}
                  aria-label={collapsed ? item.name : undefined}
                  aria-current={active && !childActive ? "page" : undefined}
                  onClick={() => setSidebarOpen(false)}
                  className={`relative flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    collapsed ? "lg:justify-center lg:px-0" : ""
                  } ${
                    active && !childActive
                      ? "bg-emerald-700 text-white"
                      : active
                        ? "text-white"
                        : "text-stone-300 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <item.icon className="w-5 h-5 shrink-0" />
                  <span className={`flex-1 ${collapsed ? "lg:hidden" : ""}`}>
                    {item.name}
                  </span>
                  {badge != null && (
                    <span
                      className={`text-xs font-semibold bg-emerald-500 text-white px-1.5 py-0.5 rounded-full min-w-[1.25rem] text-center ${
                        collapsed
                          ? "lg:absolute lg:top-0.5 lg:right-1 lg:min-w-[1.25rem] lg:px-1 lg:py-0 lg:text-xs"
                          : ""
                      }`}
                      aria-label={`${badge} unread`}
                    >
                      {badge}
                    </span>
                  )}
                  {childBadge && !badge && collapsed && (
                    <span
                      className="hidden lg:block absolute top-1.5 right-2.5 w-2 h-2 rounded-full bg-emerald-400"
                      aria-label={`${pendingFoods} to review`}
                    />
                  )}
                </Link>
                {showChildren && item.children && (
                  <div
                    className={`mt-1 ml-5 pl-3 border-l border-white/10 space-y-1 ${
                      collapsed ? "lg:hidden" : ""
                    }`}
                  >
                    {item.children.map((child) => {
                      const cActive = isActive(child.href);
                      return (
                        <Link
                          key={child.href}
                          href={child.href}
                          aria-current={cActive ? "page" : undefined}
                          onClick={() => setSidebarOpen(false)}
                          className={`block px-3 py-1.5 rounded-lg text-sm transition-colors ${
                            cActive
                              ? "bg-emerald-700 text-white font-medium"
                              : "text-stone-400 hover:bg-white/10 hover:text-white"
                          }`}
                        >
                          <span className="flex items-center justify-between gap-2">
                            {child.name}
                            {child.badgeKey === "foods" && pendingFoods > 0 && (
                              <span
                                className="text-xs font-semibold bg-emerald-500 text-white px-1.5 py-0.5 rounded-full min-w-[1.25rem] text-center"
                                aria-label={`${pendingFoods} to review`}
                              >
                                {pendingFoods}
                              </span>
                            )}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="px-3 py-4 border-t border-white/10">
          <MyDiaryLink linked={diaryLinked} collapsed={collapsed} onNavigate={() => setSidebarOpen(false)} />
          {userEmail && (
            <p
              className={`px-3 pb-2 text-xs text-stone-400 truncate ${
                collapsed ? "lg:hidden" : ""
              }`}
              title={userEmail}
            >
              Signed in as {userEmail}
            </p>
          )}
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={`hidden lg:flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-stone-400 hover:bg-white/10 hover:text-white w-full transition-colors ${
              collapsed ? "lg:justify-center lg:px-0" : ""
            }`}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-5 h-5 shrink-0" />
            ) : (
              <PanelLeftClose className="w-5 h-5 shrink-0" />
            )}
            {!collapsed && "Collapse"}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            title="Sign out"
            aria-label={collapsed ? "Sign out" : undefined}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-stone-400 hover:bg-white/10 hover:text-white w-full transition-colors disabled:opacity-60 ${
              collapsed ? "lg:justify-center lg:px-0" : ""
            }`}
          >
            {signingOut ? (
              <Loader2 className="w-5 h-5 animate-spin shrink-0" />
            ) : (
              <LogOut className="w-5 h-5 shrink-0" />
            )}
            <span className={collapsed ? "lg:hidden" : ""}>
              {signingOut ? "Signing out..." : "Sign out"}
            </span>
          </button>
        </div>
      </aside>

      {/* Main content: inert while the mobile drawer is open */}
      <main
        className="flex-1 flex flex-col min-w-0"
        inert={sidebarOpen ? true : undefined}
      >
        {/* Mobile header */}
        <header className="sticky top-0 z-30 h-16 shrink-0 flex items-center px-4 border-b border-stone-200 bg-white lg:hidden">
          <button
            ref={hamburgerRef}
            type="button"
            aria-label="Open navigation menu"
            aria-expanded={sidebarOpen}
            className="p-2 -ml-2 rounded-lg hover:bg-stone-100"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu className="w-6 h-6 text-stone-700" />
          </button>
          <span className="ml-2 font-semibold text-stone-900">Meal Prep</span>
        </header>

        <div className="flex-1 overflow-auto p-4 lg:p-6 bg-[#faf9f6]">
          <div className="max-w-[1600px] mx-auto w-full">{children}</div>
        </div>
      </main>
    </div>
  );
}
