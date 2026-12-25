import Link from "next/link";
import {
  Carrot,
  CookingPot,
  CalendarDays,
  Users,
  Star,
  AlertTriangle,
  Package,
  ClipboardList,
  ScanBarcode,
  Receipt,
  Plus,
  CheckCircle2,
  Circle,
  ChevronRight,
} from "lucide-react";
import { getDashboardData, getInactiveClients } from "@/lib/data/dashboard";
import { currentWeekStart, nextWeekStart, formatWeekRange, todayInTz } from "@/lib/format";

export default async function DashboardPage() {
  const thisWeek = currentWeekStart();
  const nextWeek = nextWeekStart();
  const [d, inactive] = await Promise.all([
    getDashboardData(thisWeek, nextWeek),
    getInactiveClients(todayInTz()),
  ]);

  const stats = [
    { label: "Ingredients", value: d.counts.ingredients, href: "/ingredients", icon: Carrot },
    { label: "Recipes", value: d.counts.recipes, href: "/recipes", icon: CookingPot },
    { label: "Meal Plans", value: d.counts.mealPlans, href: "/meal-plans", icon: CalendarDays },
    { label: "Clients", value: d.counts.clients, href: "/clients", icon: Users },
  ];

  const TIERS = {
    rose: {
      row: "bg-rose-50/80 border border-rose-200 text-rose-950 hover:bg-rose-100/80",
      icon: "text-rose-600",
    },
    amber: {
      row: "bg-amber-50/80 border border-amber-200 text-amber-950 hover:bg-amber-100/80",
      icon: "text-amber-600",
    },
    sky: {
      row: "bg-sky-50/80 border border-sky-200 text-sky-950 hover:bg-sky-100/80",
      icon: "text-sky-600",
    },
  } as const;

  const attention = [
    { label: "unread reviews", n: d.attention.unreadReviews, href: "/reviews", icon: Star, tier: "sky" as const },
    { label: "customer foods to review", n: d.attention.pendingFoods, href: "/ingredients/foods", icon: ScanBarcode, tier: "amber" as const },
    { label: "ingredients need a price", n: d.attention.ingredientsNoPrice, href: "/ingredients?f=noprice", icon: Carrot, tier: "amber" as const },
    { label: "ingredients without nutrition data", n: d.attention.ingredientsNoNutrition, href: "/ingredients", icon: Carrot, tier: "amber" as const },
    { label: "recipes without a container type", n: d.attention.recipesNoContainer, href: "/recipes", icon: Package, tier: "sky" as const },
  ].filter((a) => a.n > 0);

  const actions = [
    { label: "Build a meal plan", href: "/meal-plans", icon: CalendarDays, primary: true },
    { label: "Import receipt", href: "/ingredients/import", icon: Receipt, primary: false },
    { label: "Add ingredient", href: "/ingredients?new=1", icon: Plus, primary: false },
    { label: "Scan barcode", href: "/ingredients?scan=1", icon: ScanBarcode, primary: false },
    { label: "Create recipe", href: "/recipes?new=1", icon: CookingPot, primary: false },
    { label: "Add client", href: "/clients?new=1", icon: Users, primary: false },
  ];

  const checklist = [
    { label: "Add ingredients with prices and nutrition", done: d.counts.ingredients > 0, href: "/ingredients" },
    { label: "Build recipes from your ingredients", done: d.counts.recipes > 0, href: "/recipes" },
    { label: "Add your clients", done: d.counts.clients > 0, href: "/clients" },
    { label: "Create a weekly meal plan", done: d.counts.mealPlans > 0, href: "/meal-plans" },
    { label: "Set up prep rules", done: d.counts.prepRules > 0, href: "/prep" },
    { label: "Add container types and track deliveries", done: d.counts.containerTypes > 0, href: "/containers" },
    { label: "Review customer feedback as it arrives", done: d.attention.unreadReviews > 0 ? false : d.counts.clients > 0, href: "/reviews" },
  ];
  const showChecklist = Object.values(d.counts).some((c) => c === 0);

  const prepPct = d.prep.total > 0 ? Math.round((d.prep.done / d.prep.total) * 100) : 0;

  return (
    <div>
      <h1 className="text-2xl font-bold text-stone-900">Dashboard</h1>
      <p className="mt-1 text-sm text-stone-500">
        Overview of your meal prep business.
      </p>

      <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <Link
            key={stat.label}
            href={stat.href}
            className="bg-white rounded-xl border border-stone-200 p-4 sm:p-5 tabular-nums hover:border-emerald-300 hover:shadow-sm transition-all flex items-center gap-3"
          >
            <span className="w-10 h-10 shrink-0 rounded-lg flex items-center justify-center bg-emerald-50 text-emerald-700">
              <stat.icon className="w-5 h-5" aria-hidden="true" />
            </span>
            <span>
              <span className="block text-sm font-medium text-stone-500">{stat.label}</span>
              <span className="block text-2xl font-bold text-stone-900">{stat.value}</span>
            </span>
          </Link>
        ))}
      </div>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-xl border border-stone-200 p-5" aria-labelledby="attention-h">
          <h2 id="attention-h" className="text-sm font-semibold text-stone-800 mb-3 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" aria-hidden="true" />
            Needs attention
          </h2>
          {attention.length === 0 && inactive.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-stone-600">
              <CheckCircle2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              All caught up.
            </p>
          ) : (
            <ul className="space-y-2">
              {inactive.map((c) => (
                <li key={c.clientId}>
                  <Link
                    href={`/clients/${c.clientId}`}
                    className={`flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm transition-colors ${TIERS.rose.row}`}
                  >
                    <Users className={`w-4 h-4 shrink-0 ${TIERS.rose.icon}`} aria-hidden="true" />
                    <span className="flex-1">
                      <strong className="font-semibold">{c.name}</strong>{" "}
                      {c.daysSince == null
                        ? "has no diary activity in 14+ days"
                        : c.lastActivity
                          ? `has not logged for ${c.daysSince} days`
                          : `has not logged anything since getting portal access (${c.daysSince} days)`}
                    </span>
                    <ChevronRight className="w-4 h-4 text-stone-500" aria-hidden="true" />
                  </Link>
                </li>
              ))}
              {attention.map((a) => (
                <li key={a.label}>
                  <Link
                    href={a.href}
                    className={`flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm transition-colors ${TIERS[a.tier].row}`}
                  >
                    <a.icon className={`w-4 h-4 shrink-0 ${TIERS[a.tier].icon}`} aria-hidden="true" />
                    <span className="flex-1 tabular-nums">
                      <strong className="font-semibold">{a.n}</strong> {a.label}
                    </span>
                    <ChevronRight className="w-4 h-4 text-stone-500" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-xl border border-stone-200 p-5" aria-labelledby="week-h">
          <h2 id="week-h" className="text-sm font-semibold text-stone-800 mb-3 flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            This week
          </h2>
          <ul className="space-y-2 text-sm">
            {[
              { label: "This week", week: thisWeek, n: d.plansThisWeek },
              { label: "Next week", week: nextWeek, n: d.plansNextWeek },
            ].map((w) => (
              <li key={w.week}>
                <Link
                  href={`/meal-plans?week=${w.week}`}
                  className="flex items-center gap-3 px-4 py-2.5 rounded-lg bg-stone-50 text-stone-800 hover:bg-emerald-50 transition-colors"
                >
                  <span className="flex-1">
                    <span className="font-medium">{w.label}</span>{" "}
                    <span className="text-stone-500">({formatWeekRange(w.week)})</span>
                    <span className="block text-stone-600 tabular-nums">
                      {w.n === 0 ? "No meal plans yet" : `${w.n} meal plan${w.n === 1 ? "" : "s"}`}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-stone-500" aria-hidden="true" />
                </Link>
              </li>
            ))}
            <li>
              <Link
                href="/prep"
                className="block px-4 py-2.5 rounded-lg bg-stone-50 text-stone-800 hover:bg-emerald-50 transition-colors"
              >
                <span className="flex items-center gap-3">
                  <ClipboardList className="w-4 h-4 text-stone-500 shrink-0" aria-hidden="true" />
                  <span className="flex-1 tabular-nums">
                    Prep tasks:{" "}
                    {d.prep.total === 0
                      ? "none scheduled"
                      : `${d.prep.done} of ${d.prep.total} done`}
                  </span>
                  <ChevronRight className="w-4 h-4 text-stone-500" aria-hidden="true" />
                </span>
                {d.prep.total > 0 && (
                  <span
                    className="mt-2 block h-1.5 rounded-full bg-stone-200 overflow-hidden"
                    role="progressbar"
                    aria-valuenow={prepPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Prep progress this week"
                  >
                    <span className="block h-full bg-emerald-700" style={{ width: `${prepPct}%` }} />
                  </span>
                )}
              </Link>
            </li>
          </ul>
        </section>

        <section className="bg-white rounded-xl border border-stone-200 p-5" aria-labelledby="actions-h">
          <h2 id="actions-h" className="text-sm font-semibold text-stone-800 mb-3">
            Quick actions
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {actions.map((a) => (
              <Link
                key={a.label}
                href={a.href}
                className={`flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  a.primary
                    ? "bg-emerald-700 text-white hover:bg-emerald-800 shadow-2xs"
                    : "bg-white border border-stone-200 text-stone-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                }`}
              >
                <a.icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                {a.label}
              </Link>
            ))}
          </div>
        </section>

        {showChecklist && (
          <section className="bg-white rounded-xl border border-stone-200 p-5" aria-labelledby="start-h">
            <h2 id="start-h" className="text-sm font-semibold text-stone-800 mb-3">
              Getting started
            </h2>
            <ul className="space-y-2 text-sm">
              {checklist.map((step) => (
                <li key={step.label}>
                  <Link
                    href={step.href}
                    className={`flex items-center gap-3 hover:underline ${
                      step.done ? "text-stone-500" : "text-stone-700"
                    }`}
                  >
                    {step.done ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" aria-hidden="true" />
                    ) : (
                      <Circle className="w-5 h-5 text-stone-300 shrink-0" aria-hidden="true" />
                    )}
                    <span className={step.done ? "line-through" : ""}>{step.label}</span>
                    <span className="sr-only">{step.done ? "(done)" : "(to do)"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
