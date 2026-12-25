"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  MealPlanEntry,
  Recipe,
  RecipeIngredient,
  Ingredient,
} from "@/lib/supabase/types";
import {
  generateCookingBatches,
  CookingBatch,
  CookingPlanRecipe,
} from "@/lib/calculations/cooking-plan";
import { cookCheckKey, useCookingChecks } from "@/lib/hooks/use-cooking-checks";
import { escapeHtml, printHtml } from "@/lib/browser";
import { Modal } from "@/components/ui/modal";
import { IconButton } from "@/components/ui/icon-button";
import { RecipeSteps } from "@/components/recipe-steps";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  WEEKDAYS_LONG,
  addDays,
  currentWeekStart,
  formatShortDate,
  formatWeekRange,
  nextWeekStart,
  parseLocalDate,
  todayInTz,
} from "@/lib/format";
import {
  Loader2,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronsUpDown,
  Printer,
  RotateCcw,
} from "lucide-react";

type FullEntry = MealPlanEntry & {
  recipe?: Recipe & {
    recipe_ingredients: (RecipeIngredient & { ingredient: Ingredient })[];
  };
  ingredient?: Ingredient;
  meal_plan?: {
    name: string;
    client?: { name: string } | null;
  };
};

type PlanInWeek = {
  id: string;
  name: string;
  client: { name: string } | null;
};

function defaultWeek(weeks: string[]): string {
  const cur = currentWeekStart();
  const next = nextWeekStart();
  // On a Sunday the next week's Monday-Tuesday batch is cooked today.
  if (parseLocalDate(todayInTz())?.getDay() === 0 && weeks.includes(next)) return next;
  if (weeks.includes(cur)) return cur;
  if (weeks.includes(next)) return next;
  return weeks[0] ?? cur;
}

/** "Monday–Tuesday" */
function batchLabel(b: CookingBatch): string {
  return `${WEEKDAYS_LONG[b.days[0] - 1]}–${WEEKDAYS_LONG[b.days[b.days.length - 1] - 1]}`;
}

/** "2–3 Nov", "30 Oct – 2 Nov" */
function batchDates(b: CookingBatch): string {
  const dm = (d: string) => formatShortDate(d).split(" ").slice(1);
  const [d1, m1] = dm(b.firstDate);
  const [d2, m2] = dm(b.lastDate);
  return m1 === m2 ? `${d1}–${d2} ${m1}` : `${d1} ${m1} – ${d2} ${m2}`;
}

/** "Sunday 1 Nov" */
function cookDay(b: CookingBatch): string {
  const x = parseLocalDate(b.cookDate);
  const weekday = x ? WEEKDAYS_LONG[(x.getDay() + 6) % 7] : "";
  return `${weekday} ${formatShortDate(b.cookDate).split(" ").slice(1).join(" ")}`;
}

export default function WeeklyCookingModal({
  weeks,
  onClose,
}: {
  weeks: string[];
  onClose: () => void;
}) {
  const supabase = createClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [selectedWeek, setSelectedWeek] = useState<string>(() =>
    defaultWeek(weeks)
  );
  const weekOptions = useMemo(() => {
    const set = new Set(weeks);
    if (selectedWeek) set.add(selectedWeek);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [weeks, selectedWeek]);
  const [loading, setLoading] = useState(false);
  const [plans, setPlans] = useState<PlanInWeek[]>([]);
  const [entries, setEntries] = useState<FullEntry[]>([]);
  const {
    checkedItems,
    toggle: toggleRecipe,
    clearAll: clearAllChecks,
  } = useCookingChecks(selectedWeek || null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!selectedWeek) return;
    let cancelled = false;
    async function loadWeek() {
      setLoading(true);

      const { data: plansData, error: plansErr } = await supabase
        .from("meal_plans")
        .select("id, name, client:clients(name)")
        .eq("week_start", selectedWeek);

      if (plansErr) {
        if (!cancelled) {
          toast.error(`Could not load plans: ${plansErr.message}`);
          setPlans([]);
          setEntries([]);
          setLoading(false);
        }
        return;
      }

      const planList = (plansData as unknown as (PlanInWeek[] | null)) ?? [];
      const planIds = planList.map((p) => p.id);

      if (planIds.length === 0) {
        if (!cancelled) {
          setPlans([]);
          setEntries([]);
          setLoading(false);
        }
        return;
      }

      const { data: entriesData, error: entriesErr } = await supabase
        .from("meal_plan_entries")
        .select(`
          *,
          recipe:recipes (
            *,
            recipe_ingredients (
              *,
              ingredient:ingredients (*)
            )
          ),
          ingredient:ingredients (*),
          meal_plan:meal_plans (
            name,
            client:clients (name)
          )
        `)
        .in("meal_plan_id", planIds);

      if (!cancelled) {
        if (entriesErr) {
          toast.error(`Could not load entries: ${entriesErr.message}`);
        }
        setPlans(planList as PlanInWeek[]);
        setEntries((entriesData as FullEntry[]) ?? []);
        setExpanded(new Set());
        setLoading(false);
      }
    }
    loadWeek();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWeek, supabase]);

  const batches = useMemo(
    () => (selectedWeek ? generateCookingBatches(entries, selectedWeek) : []),
    [entries, selectedWeek]
  );
  const todayStr = todayInTz();

  // Expanded rows and checks are keyed per batch + recipe (the same recipe can sit in several batches).
  function toggleExpanded(key: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function shiftWeek(days: number) {
    if (selectedWeek) setSelectedWeek(addDays(selectedWeek, days));
  }

  const allKeys = batches.flatMap((b) =>
    b.recipes.map((r) => cookCheckKey(b.firstDay, r.recipeId))
  );
  const allExpanded = allKeys.length > 0 && allKeys.every((k) => expanded.has(k));

  function toggleAll() {
    setExpanded(allExpanded ? new Set() : new Set(allKeys));
  }

  function handlePrint() {
    const recipeBlock = (r: CookingPlanRecipe, b: CookingBatch) => `<h3>${checkedItems.has(cookCheckKey(b.firstDay, r.recipeId)) ? "&#9745;" : "&#9744;"} ${escapeHtml(r.name)} <span>${formatQty(r.totalPortions)} portion${r.totalPortions !== 1 ? "s" : ""}${r.totalFinalWeightG != null ? " · " + formatWeight(r.totalFinalWeightG) : ""}</span></h3>
        ${
          r.clientBreakdown.length
            ? `<p class="h">Per client</p><table>${r.clientBreakdown
                .map(
                  (c) =>
                    `<tr><td>${escapeHtml(c.clientName)}</td><td class="r">${formatQty(c.portions)} portion${c.portions !== 1 ? "s" : ""}${c.weightG != null ? " · " + formatWeight(c.weightG) : ""}</td></tr>`
                )
                .join("")}</table>`
            : ""
        }
        ${
          r.ingredients.length
            ? `<p class="h">Scaled ingredients</p><table>${r.ingredients
                .map(
                  (i) =>
                    `<tr><td>${escapeHtml(i.name)}</td><td class="r">${formatQty(i.quantity)}${escapeHtml(i.unit)}</td></tr>`
                )
                .join("")}</table>`
            : ""
        }
        ${
          r.seasonings.length
            ? `<p class="h">Seasonings</p><table>${r.seasonings
                .map(
                  (i) =>
                    `<tr><td>${escapeHtml(i.name)}</td><td class="r">${escapeHtml(qtyText(i))}</td></tr>`
                )
                .join("")}</table>`
            : ""
        }
        ${
          r.steps.length
            ? `<p class="h">Steps</p><ol>${r.steps
                .map((s) => `<li>${escapeHtml(s)}</li>`)
                .join("")}</ol>`
            : ""
        }`;
    const batchHtml = batches
      .map((b) => {
        const direct = b.directIngredients.length
          ? `<h3>Raw / direct ingredients</h3><table>${b.directIngredients
              .map(
                (d) =>
                  `<tr><td>${escapeHtml(d.name)}</td><td class="r">${formatQty(d.totalQuantity)}${escapeHtml(d.unit)}</td></tr>`
              )
              .join("")}</table>`
          : "";
        return `<h2>${escapeHtml(batchLabel(b))} <span>${escapeHtml(batchDates(b))}</span></h2>
        <p class="cook">Cook on ${escapeHtml(cookDay(b))}</p>
        ${b.recipes.map((r) => recipeBlock(r, b)).join("")}${direct}`;
      })
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Cooking plan</title><style>
      body{font-family:system-ui,sans-serif;color:#111;margin:24px}
      h1{font-size:18px;margin:0 0 4px} p{margin:0 0 8px;font-size:12px;color:#555}
      h2{font-size:16px;margin:26px 0 2px;border-bottom:2px solid #333;padding-bottom:2px} h2 span{font-weight:normal;color:#555;font-size:12px}
      .cook{font-weight:600;color:#111;margin:0 0 4px}
      h3{font-size:14px;margin:18px 0 4px;border-bottom:1px solid #999;padding-bottom:2px} h3 span{font-weight:normal;color:#555;font-size:12px}
      .h{text-transform:uppercase;letter-spacing:.05em;font-size:10px;margin:6px 0 2px}
      ol{margin:2px 0 0;padding-left:20px;font-size:13px} li{margin-bottom:3px}
      table{width:100%;border-collapse:collapse;font-size:13px} td{padding:2px 6px;border-bottom:1px solid #eee} .r{text-align:right;white-space:nowrap}
    </style></head><body><h1>Cooking plan · ${escapeHtml(formatWeekRange(selectedWeek))}</h1>
    <p>${escapeHtml(plans.map((p) => p.client?.name ?? p.name).join(", "))}</p>
    ${batchHtml}</body></html>`;
    if (!printHtml(html)) toast.error("Could not open the print view.");
  }

  async function handleClearChecks() {
    const count = checkedItems.size;
    const ok = await confirm({
      title: "Clear all checks?",
      message: `Unmark ${count} recipe${count !== 1 ? "s" : ""} for ${formatWeekRange(selectedWeek)}. This is shared across all plans that week.`,
      confirmLabel: "Clear checks",
      tone: "danger",
    });
    if (!ok) return;
    clearAllChecks();
  }

  const checkedCount = checkedItems.size;
  const hasContent = batches.length > 0;

  return (
    <Modal open onClose={onClose} title="Weekly Cooking Plan" size="lg">
      <div className="space-y-3 mb-4">
        <div className="flex items-end gap-2">
          <IconButton
            label="Previous week"
            onClick={() => shiftWeek(-7)}
            disabled={!selectedWeek}
          >
            <ChevronLeft className="w-5 h-5" />
          </IconButton>
          <div className="flex-1">
            <label
              htmlFor="cooking-week"
              className="block text-xs font-medium text-stone-700 mb-1"
            >
              Week
            </label>
            <select
              id="cooking-week"
              value={selectedWeek}
              onChange={(e) => setSelectedWeek(e.target.value)}
              className="w-full px-3 py-2 border rounded-lg text-stone-900 bg-white focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
            >
              {weekOptions.map((w) => (
                <option key={w} value={w}>
                  {formatWeekRange(w)}
                  {weeks.includes(w) ? "" : " (no plans)"}
                </option>
              ))}
            </select>
          </div>
          <IconButton
            label="Next week"
            onClick={() => shiftWeek(7)}
            disabled={!selectedWeek}
          >
            <ChevronRight className="w-5 h-5" />
          </IconButton>
        </div>
        {plans.length > 0 && (
          <p className="text-xs text-stone-500">
            Plans included ({plans.length}):{" "}
            {plans.map((p) => p.client?.name ?? p.name).join(", ")}
          </p>
        )}
        {hasContent && !loading && (
          <div className="flex flex-wrap items-center gap-2">
            {allKeys.length > 0 && (
              <button
                onClick={toggleAll}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-100 text-stone-700 rounded-lg hover:bg-stone-200 transition-colors"
              >
                <ChevronsUpDown className="w-3.5 h-3.5" />
                {allExpanded ? "Collapse all" : "Expand all"}
              </button>
            )}
            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-100 text-stone-700 rounded-lg hover:bg-stone-200 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            {checkedCount > 0 && (
              <button
                onClick={handleClearChecks}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 rounded-lg hover:bg-red-100 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear checks
              </button>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-5 h-5 text-stone-500 animate-spin" />
        </div>
      ) : !hasContent ? (
        <p className="text-sm text-stone-500 text-center py-8">
          {plans.length === 0
            ? "No meal plans for this week."
            : "No entries in this week’s meal plans yet."}
        </p>
      ) : (
        <div className="space-y-8">
          {batches.map((b) => {
            const cooked = b.recipes.filter((r) =>
              checkedItems.has(cookCheckKey(b.firstDay, r.recipeId))
            ).length;
            return (
              <section key={b.firstDay} aria-label={batchLabel(b)} className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1 border-b border-stone-200 pb-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-stone-900">
                      {batchLabel(b)}{" "}
                      <span className="font-normal text-stone-500">
                        · {batchDates(b)}
                      </span>
                    </h3>
                    <p className="flex flex-wrap items-center gap-1.5 text-xs text-stone-600">
                      Cook on {cookDay(b)}
                      {b.cookDate === todayStr && (
                        <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-medium">
                          Today
                        </span>
                      )}
                    </p>
                  </div>
                  {b.recipes.length > 0 && (
                    <span className="text-xs text-stone-500">
                      {cooked} of {b.recipes.length} cooked
                    </span>
                  )}
                </div>

                {b.recipes.length > 0 && (
                  <div className="space-y-2">
                    {b.recipes.map((r) => {
                      const key = cookCheckKey(b.firstDay, r.recipeId);
                      return (
                        <RecipeRow
                          key={key}
                          recipe={r}
                          sectionLabel={batchLabel(b)}
                          checked={checkedItems.has(key)}
                          expanded={expanded.has(key)}
                          onToggleCheck={() => toggleRecipe(r.recipeId, b.firstDay)}
                          onToggleExpand={() => toggleExpanded(key)}
                        />
                      );
                    })}
                  </div>
                )}

                {b.directIngredients.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-stone-500 uppercase tracking-wide mb-2">
                      Raw / direct ingredients
                    </h4>
                    <div className="space-y-1">
                      {b.directIngredients.map((d) => (
                        <div
                          key={d.ingredientId}
                          className="flex items-center justify-between py-1.5 px-3 bg-stone-50 rounded-lg"
                        >
                          <span className="text-sm font-medium text-stone-900">
                            {d.name}
                          </span>
                          <span className="text-sm text-stone-600">
                            {formatQty(d.totalQuantity)}
                            {d.unit}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

function RecipeRow({
  recipe,
  sectionLabel,
  checked,
  expanded,
  onToggleCheck,
  onToggleExpand,
}: {
  recipe: CookingPlanRecipe;
  sectionLabel: string;
  checked: boolean;
  expanded: boolean;
  onToggleCheck: () => void;
  onToggleExpand: () => void;
}) {
  return (
    <div
      className={`bg-stone-50 rounded-lg ${checked ? "opacity-50" : ""}`}
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggleCheck}
          aria-label={`Cooked for ${sectionLabel}: ${recipe.name}`}
          className="w-4 h-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
        />
        <button
          onClick={onToggleExpand}
          aria-expanded={expanded}
          className="flex-1 flex items-center gap-2 text-left"
        >
          {expanded ? (
            <ChevronDown className="w-4 h-4 text-stone-500 shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-stone-500 shrink-0" />
          )}
          <span
            className={`text-sm font-medium text-stone-900 flex-1 ${checked ? "line-through" : ""}`}
          >
            {recipe.name}
          </span>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-stone-600">
              {formatQty(recipe.totalPortions)} portion
              {recipe.totalPortions !== 1 ? "s" : ""}
            </span>
            {recipe.totalFinalWeightG != null && (
              <span className="text-emerald-700 font-medium w-20 text-right">
                {formatWeight(recipe.totalFinalWeightG)}
              </span>
            )}
          </div>
        </button>
      </div>

      {expanded && (
        <div className="px-3 pb-3 pt-1 space-y-3 border-t border-stone-200">
          {recipe.clientBreakdown.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-stone-500 uppercase tracking-wide mb-1.5 mt-2">
                Per client
              </p>
              <div className="space-y-1">
                {recipe.clientBreakdown.map((c) => (
                  <div
                    key={c.clientName}
                    className="flex items-center justify-between text-sm px-2 py-1"
                  >
                    <span className="text-stone-700">{c.clientName}</span>
                    <span className="text-stone-600">
                      {formatQty(c.portions)} portion
                      {c.portions !== 1 ? "s" : ""}
                      {c.weightG != null && (
                        <>
                          {" · "}
                          <span className="text-emerald-700 font-medium">
                            {formatWeight(c.weightG)}
                          </span>
                        </>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {recipe.ingredients.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-stone-500 uppercase tracking-wide mb-1.5">
                Scaled ingredients
              </p>
              <div className="space-y-1">
                {recipe.ingredients.map((ing) => (
                  <div
                    key={ing.ingredientId}
                    className="flex items-center justify-between text-sm px-2 py-1"
                  >
                    <span className="text-stone-700">{ing.name}</span>
                    <span className="text-stone-600">
                      {formatQty(ing.quantity)}
                      {ing.unit}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {recipe.seasonings.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-stone-500 uppercase tracking-wide mb-1.5">
                Seasonings
              </p>
              <div className="space-y-1">
                {recipe.seasonings.map((ing) => (
                  <div
                    key={ing.ingredientId}
                    className="flex items-center justify-between text-sm px-2 py-1"
                  >
                    <span className="text-stone-700">{ing.name}</span>
                    <span className="text-stone-600">{qtyText(ing)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <RecipeSteps steps={recipe.steps} />
        </div>
      )}
    </div>
  );
}

function qtyText(i: { toTaste: boolean; quantity: number; unit: string }): string {
  return i.toTaste ? "to taste" : `${formatQty(i.quantity)}${i.unit}`;
}

function formatQty(n: number): string {
  if (n % 1 === 0) return n.toString();
  return n.toFixed(1);
}

function formatWeight(g: number): string {
  if (g >= 1000) return `${(g / 1000).toFixed(2)} kg`;
  return `${Math.round(g)} g`;
}
