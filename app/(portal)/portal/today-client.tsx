"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCheck, Plus } from "lucide-react";
import {
  FoodLogEntry,
  MealEntryStatus,
  MealReview,
  MealType,
  NutritionTotals,
  PortalEntry,
} from "@/lib/supabase/types";
import type { ResolvedTargets } from "@/lib/calculations/meal-plan";
import { calculateDiaryDay, MEAL_TYPES, planEntryNutrition, sumTotals } from "@/lib/calculations/diary";
import MealCard, { MealCardData } from "@/components/portal/meal-card";
import MealDetailSheet from "@/components/portal/meal-detail-sheet";
import DayScrubber from "@/components/portal/day-scrubber";
import DiarySummary from "@/components/portal/diary-summary";
import DiarySection from "@/components/portal/diary-section";
import DiaryEntryList from "@/components/portal/diary-entry-list";
import PortionFactorSheet from "@/components/portal/portion-factor-sheet";
import AddFoodSheet from "@/components/portal/add-food-sheet";
import EditEntrySheet from "@/components/portal/edit-entry-sheet";
import CopyMealSheet from "@/components/portal/copy-meal-sheet";
import NutritionSheet from "@/components/portal/nutrition-sheet";
import { coverage as coverageOf, entryTotals } from "@/lib/calculations/nutrition-details";
import { useToast } from "@/components/ui/toast";
import { navigateDayWithTransition } from "@/components/portal/day-transition";
import { MEAL_SECTION_LABEL } from "@/components/portal/diary-section";
import { addDaysLocal, parseLocalDate, sortByMealType } from "@/lib/portal/entry-helpers";
import { useMealStatus } from "@/lib/portal/use-meal-status";
import { useDiaryLog } from "@/lib/portal/use-diary-log";
import { entryToInput } from "@/lib/portal/diary-draft";
import { formatShortDate, todayInTz } from "@/lib/format";

const FULL_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Meal section that fits the current local time (used by the quick-add button). */
export function defaultMealForNow(now: Date = new Date()): MealType {
  const h = now.getHours();
  if (h < 11) return "breakfast";
  if (h < 15) return "lunch";
  if (h < 21) return "dinner";
  return "snack";
}

function daysApart(a: string, b: string): number {
  const da = parseLocalDate(a);
  const db = parseLocalDate(b);
  if (!da || !db) return 0;
  return Math.round((db.getTime() - da.getTime()) / 86400000);
}

export default function TodayClient({
  planName,
  hasPlans,
  contactEmail,
  selectedDate,
  todayDate,
  isFuture,
  mealDates,
  targets,
  entries,
  statuses,
  reviews,
  logEntries,
  readStartedAt,
}: {
  planName: string | null;
  /** The customer has at least one plan (false = "plan is being prepared" notice). */
  hasPlans: boolean;
  contactEmail: string | null;
  selectedDate: string;
  todayDate: string;
  isFuture: boolean;
  /** YYYY-MM-DD days that have plan meals (scrubber dots + "Go to" hint). */
  mealDates: string[];
  targets: ResolvedTargets;
  entries: PortalEntry[];
  statuses: MealEntryStatus[];
  reviews: MealReview[];
  logEntries: FoodLogEntry[];
  readStartedAt: number;
}) {
  const router = useRouter();
  const toast = useToast();
  const [openEntryId, setOpenEntryId] = useState<string | null>(null);
  const [factorEntryId, setFactorEntryId] = useState<string | null>(null);
  const [addToMeal, setAddToMeal] = useState<MealType | null>(null);
  const [editEntryId, setEditEntryId] = useState<string | null>(null);
  const [copyToMeal, setCopyToMeal] = useState<MealType | null>(null);
  const [showNutrition, setShowNutrition] = useState(false);

  // pendingDate: the date the user has tapped/picked but for which the
  // server-rendered prop hasn't caught up yet. Drives the scrubber's
  // selected-pill style, the calendar's spinner, and the cards-area
  // skeleton. Cleared when selectedDate matches.
  const [pendingDate, setPendingDate] = useState<string | null>(null);

  if (pendingDate && pendingDate === selectedDate) {
    setPendingDate(null);
  }

  // A 100ms gate — fast loads (cache hit, etc.) never flash skeletons.
  const isPending = pendingDate !== null && pendingDate !== selectedDate;
  const [skeletonGate, setSkeletonGate] = useState(false);
  useEffect(() => {
    if (!isPending) return;
    const t = setTimeout(() => setSkeletonGate(true), 100);
    return () => {
      clearTimeout(t);
      setSkeletonGate(false);
    };
  }, [isPending]);
  const showSkeleton = isPending && skeletonGate;

  // Offline writes just reached the server: re-fetch so the totals reflect them.
  useEffect(() => {
    const onFlushed = () => router.refresh();
    window.addEventListener("portal:queue-flushed", onFlushed);
    return () => window.removeEventListener("portal:queue-flushed", onFlushed);
  }, [router]);

  // The diary keys on the customer's local date. SSR runs in UTC, so remember the browser's
  // timezone in a cookie (read by the page) and re-render once if the date it used was wrong.
  useEffect(() => {
    let tz: string | undefined;
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return;
    }
    if (!tz) return;
    const current = document.cookie.match(/(?:^|; )tz=([^;]*)/)?.[1];
    if (current === undefined || decodeURIComponent(current) !== tz) {
      document.cookie = `tz=${encodeURIComponent(tz)}; path=/; max-age=31536000; samesite=lax`;
    }
    if (todayInTz(tz) !== todayDate) router.refresh();
  }, [todayDate, router]);

  const canLog = !isFuture;

  // Quick-add `+` in the bottom bar: open the add sheet on the meal that fits the time of day.
  // On a day that cannot be logged (future), go to today's diary instead.
  useEffect(() => {
    const onQuickAdd = () => {
      if (canLog) setAddToMeal(defaultMealForNow());
      else router.push("/portal?add=1");
    };
    window.addEventListener("portal:quick-add", onQuickAdd);
    return () => window.removeEventListener("portal:quick-add", onQuickAdd);
  }, [canLog, router]);

  // Arrived via `/portal?add=1` (quick-add from another tab): open the sheet, then drop the param.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("add") !== "1" || !canLog) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time open from a deep link
    setAddToMeal(defaultMealForNow());
    params.delete("add");
    const qs = params.toString();
    router.replace(qs ? `/portal?${qs}` : "/portal", { scroll: false });
  }, [canLog, router]);

  const { stateOf, saving, applyChanges } = useMealStatus(statuses);

  // Server entries plus the customer's own unsynced changes (optimistic / queued offline).
  const diaryLog = useDiaryLog(logEntries, selectedDate, readStartedAt);
  const dayLog = diaryLog.entries;

  const sorted = useMemo(() => sortByMealType(entries), [entries]);
  const mealDateSet = useMemo(() => new Set(mealDates), [mealDates]);

  const diary = useMemo(
    () =>
      calculateDiaryDay({
        planEntries: sorted,
        statuses: sorted.flatMap((e) => {
          const o = stateOf(e.id);
          return o.status
            ? [{ meal_plan_entry_id: e.id, status: o.status, portion_factor: o.factor }]
            : [];
        }),
        logEntries: dayLog,
      }),
    [sorted, stateOf, dayLog]
  );

  // What the Nutrition sheet shows. Future days show the plan (nothing can be eaten yet); other
  // days show what was eaten. `items` also drives the micronutrient coverage note.
  const nutrition = useMemo(() => {
    const planItems = sorted
      .filter((e) => {
        const st = stateOf(e.id).status;
        return isFuture ? st !== "skipped" : st === "eaten";
      })
      .map((e) => ({ meal: e.meal_type, t: planEntryNutrition(e) }));
    const logItems = dayLog.map((l) => ({ meal: l.meal_type, t: entryTotals(l) }));
    const items = [...planItems, ...logItems];
    const byMeal = isFuture
      ? (Object.fromEntries(
          MEAL_TYPES.map((m) => [m, sumTotals(items.filter((i) => i.meal === m).map((i) => i.t))])
        ) as Record<MealType, NutritionTotals>)
      : diary.byMeal;
    return {
      totals: isFuture ? diary.projected : diary.eaten,
      byMeal,
      coverage: coverageOf(items.map((i) => i.t)),
    };
  }, [sorted, stateOf, dayLog, isFuture, diary]);

  const cards: MealCardData[] = useMemo(() => {
    const reviewByEntry = new Map(reviews.map((r) => [r.meal_plan_entry_id, r]));
    return sorted.map((e) => {
      const n = planEntryNutrition(e);
      const o = stateOf(e.id);
      return {
        entryId: e.id,
        mealType: e.meal_type,
        recipeName: e.recipe?.name ?? null,
        ingredientName: e.ingredient?.name ?? null,
        portions: e.portions,
        quantity: e.quantity,
        calories: n.calories,
        protein: n.protein,
        carbs: n.carbs,
        fat: n.fat,
        status: o.status,
        portionFactor: o.factor,
        rating: reviewByEntry.get(e.id)?.rating ?? null,
      };
    });
  }, [sorted, stateOf, reviews]);

  const pendingCards = cards.filter((c) => c.status === null);
  const loggedCount = cards.length - pendingCards.length;

  function toggleEaten(entryId: string) {
    const cur = stateOf(entryId);
    void applyChanges([
      { entryId, status: cur.status === "eaten" ? null : "eaten", factor: null },
    ]);
  }

  async function markRemainingEaten() {
    // Skip meals whose own save is still in flight (their tap decides their state).
    const targetsToMark = pendingCards.filter((c) => !saving.has(c.entryId)).map((c) => c.entryId);
    if (targetsToMark.length === 0) return;
    const ok = await applyChanges(
      targetsToMark.map((entryId) => ({ entryId, status: "eaten" as const, factor: null }))
    );
    if (ok) {
      toast.success(
        `Marked ${targetsToMark.length} meal${targetsToMark.length === 1 ? "" : "s"} as eaten`,
        {
          action: {
            label: "Undo",
            onClick: () =>
              void applyChanges(
                targetsToMark.map((entryId) => ({ entryId, status: null, factor: null }))
              ),
          },
        }
      );
    }
  }

  async function deleteEntry(entry: FoodLogEntry) {
    setEditEntryId(null);
    if (!(await diaryLog.remove(entry))) return;
    // Undo re-creates the same entry (same id), so it is idempotent even when queued offline.
    const canUndo = entry.source_kind === "quick" || Boolean(entry.food_id ?? entry.ingredient_id ?? entry.recipe_id);
    toast.success(`Removed ${entry.name}`, {
      action: canUndo
        ? { label: "Undo", onClick: () => void diaryLog.save(entryToInput(entry), entry) }
        : undefined,
    });
  }

  const selectedJsDate = parseLocalDate(selectedDate);
  const isToday = selectedDate === todayDate;
  const dateLabel = selectedJsDate
    ? `${FULL_WEEKDAYS[selectedJsDate.getDay()]} ${formatShortDate(selectedJsDate)
        .split(" ")
        .slice(1)
        .join(" ")}`
    : selectedDate;
  const heading = isToday ? `Today, ${dateLabel}` : dateLabel;
  const dayKind = isToday ? null : isFuture ? "Upcoming" : "Past";

  // Nearest other day that has plan meals, for the empty-day hint.
  const nearestWithMeals = useMemo(() => {
    let best: string | null = null;
    let bestDist = Infinity;
    for (const d of mealDates) {
      if (d === selectedDate) continue;
      const dist = Math.abs(daysApart(selectedDate, d));
      if (dist < bestDist || (dist === bestDist && best !== null && d > best)) {
        best = d;
        bestDist = dist;
      }
    }
    return best;
  }, [mealDates, selectedDate]);

  function goTo(d: string) {
    const direction = d >= (pendingDate ?? selectedDate) ? "day-forward" : "day-backward";
    setPendingDate(d);
    navigateDayWithTransition(direction, () => {
      router.push(`/portal?date=${d}`);
    });
  }

  // Horizontal swipe on the diary changes the day.
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  function onTouchStart(e: React.TouchEvent) {
    const t = e.touches[0];
    swipeStart.current = { x: t.clientX, y: t.clientY };
  }
  function onTouchEnd(e: React.TouchEvent) {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || openEntryId || factorEntryId || addToMeal || editEntryId || copyToMeal) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2) return;
    goTo(addDaysLocal(pendingDate ?? selectedDate, dx < 0 ? 1 : -1));
  }

  const open = openEntryId ? sorted.find((e) => e.id === openEntryId) ?? null : null;
  const openReview = open ? reviews.find((r) => r.meal_plan_entry_id === open.id) ?? null : null;
  const editEntry = editEntryId ? dayLog.find((l) => l.id === editEntryId) ?? null : null;
  const factorCard = factorEntryId ? cards.find((c) => c.entryId === factorEntryId) ?? null : null;

  const sectionsToShow = canLog
    ? MEAL_TYPES
    : MEAL_TYPES.filter((m) => cards.some((c) => c.mealType === m));

  return (
    <div className="space-y-4">
      <DayScrubber
        selectedDate={selectedDate}
        todayDate={todayDate}
        planDates={mealDateSet}
        pendingDate={pendingDate}
        onPendingChange={setPendingDate}
      />

      <div
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        style={{ viewTransitionName: "portal-day" }}
        className="space-y-4 lg:grid lg:grid-cols-[minmax(0,22rem)_1fr] lg:gap-6 lg:space-y-0 lg:items-start"
      >
        <div className="space-y-4 lg:sticky lg:top-[calc(4rem+env(safe-area-inset-top))]">
          <section>
            <h1 className="text-2xl font-bold text-stone-900">{heading}</h1>
            <p className="text-sm text-stone-600 mt-1 tabular-nums">
              {dayKind && <span className="text-emerald-700 font-medium">{dayKind}</span>}
              {dayKind && (cards.length > 0 || planName) ? " · " : null}
              {cards.length > 0 && !isFuture && (
                <>
                  {loggedCount} of {cards.length} plan meals logged
                  {planName ? " · " : null}
                </>
              )}
              {planName && <span className="text-stone-500">{planName}</span>}
            </p>
          </section>

          {showSkeleton ? (
            <div className="bg-stone-100 rounded-2xl border border-stone-200 h-44 animate-pulse" aria-hidden="true" />
          ) : (
            <>
              <DiarySummary
                eaten={diary.eaten}
                projected={diary.projected}
                targets={targets}
                hasPendingPlan={diary.counts.planPending > 0}
                isFuture={isFuture}
                onOpenNutrition={() => setShowNutrition(true)}
              />

              {canLog && pendingCards.length > 0 && (
                <div className="flex justify-end lg:justify-stretch">
                  <button
                    type="button"
                    onClick={() => void markRemainingEaten()}
                    className="inline-flex items-center justify-center gap-1.5 lg:w-full min-h-[38px] px-3.5 py-1.5 rounded-full lg:rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 transition-colors"
                  >
                    <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    Mark remaining eaten ({pendingCards.length})
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <div className="space-y-4 min-w-0">
          {!hasPlans && (
            <div className="bg-white rounded-2xl border border-stone-200 p-4 space-y-2 text-sm text-stone-600">
              <p className="text-stone-900 font-medium">Your meal plan is being prepared.</p>
              <p>
                As soon as it&apos;s ready, your meals for each day will show up here. You can already
                log what you eat.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  href="/portal/profile"
                  className="inline-flex items-center px-4 py-2 min-h-[44px] bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-sm font-medium transition-colors"
                >
                  Review my profile
                </Link>
                {contactEmail && (
                  <a
                    href={`mailto:${contactEmail}`}
                    className="inline-flex items-center px-4 py-2 min-h-[44px] border border-stone-300 text-stone-700 rounded-lg text-sm font-medium hover:bg-stone-50"
                  >
                    Contact us
                  </a>
                )}
              </div>
            </div>
          )}

          {showSkeleton ? (
            <div className="space-y-3" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="bg-stone-100 rounded-2xl border border-stone-200 h-24 animate-pulse" />
              ))}
            </div>
          ) : (
            <>
              {cards.length === 0 && (
                <div className="bg-white rounded-2xl border border-stone-200 p-4 text-center text-stone-600 text-sm space-y-3">
                  <p>
                    {isFuture
                      ? "No meals are scheduled for this day yet."
                      : hasPlans
                        ? "No plan meals for this day. Log what you ate below."
                        : "Log what you ate below."}
                  </p>
                  {nearestWithMeals && (
                    <Link
                      href={`/portal?date=${nearestWithMeals}`}
                      onClick={() => setPendingDate(nearestWithMeals)}
                      className="inline-flex items-center px-4 py-2 min-h-[44px] bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg font-medium transition-colors"
                    >
                      Go to {formatShortDate(nearestWithMeals)}
                    </Link>
                  )}
                </div>
              )}

              {sectionsToShow.map((m) => {
                const sectionCards = cards.filter((c) => c.mealType === m);
                const sectionLogs = dayLog.filter((l) => l.meal_type === m);
                const empty = sectionCards.length === 0 && sectionLogs.length === 0;
                return (
                  <DiarySection
                    key={m}
                    mealType={m}
                    eatenKcal={diary.byMeal[m].calories}
                    canAdd={canLog}
                    onAdd={setAddToMeal}
                    onCopy={setCopyToMeal}
                  >
                    {sectionCards.map((c) => (
                      <MealCard
                        key={c.entryId}
                        meal={c}
                        saving={saving.has(c.entryId)}
                        onTap={() => setOpenEntryId(c.entryId)}
                        onToggleEaten={canLog ? () => toggleEaten(c.entryId) : undefined}
                        onChangeAmount={canLog ? () => setFactorEntryId(c.entryId) : undefined}
                      />
                    ))}
                    <DiaryEntryList
                      entries={sectionLogs}
                      onSelect={canLog ? (e) => setEditEntryId(e.id) : undefined}
                      isUnsynced={diaryLog.unsynced}
                      isSaving={diaryLog.isSaving}
                    />
                    {empty &&
                      (canLog ? (
                        <button
                          type="button"
                          onClick={() => setAddToMeal(m)}
                          className="w-full min-h-[44px] flex items-center justify-center gap-1.5 rounded-2xl border border-dashed border-stone-300 bg-white/70 px-4 py-2.5 text-sm font-medium text-emerald-700 hover:border-emerald-400 hover:bg-emerald-50/60 transition-colors"
                        >
                          <Plus className="w-4 h-4" aria-hidden="true" />
                          Add to {MEAL_SECTION_LABEL[m]}
                        </button>
                      ) : (
                        <p className="text-sm text-stone-500 px-1">Nothing logged yet.</p>
                      ))}
                  </DiarySection>
                );
              })}
            </>
          )}
        </div>
      </div>

      {showNutrition && (
        <NutritionSheet
          totals={nutrition.totals}
          byMeal={nutrition.byMeal}
          coverage={nutrition.coverage}
          planned={isFuture}
          dateLabel={heading}
          onClose={() => setShowNutrition(false)}
        />
      )}

      {open && (
        <MealDetailSheet
          entry={open}
          existingReview={openReview}
          existingStatus={stateOf(open.id).status}
          onChangeStatus={(status) =>
            applyChanges([{ entryId: open.id, status, factor: null }])
          }
          isFuture={isFuture}
          onClose={() => setOpenEntryId(null)}
        />
      )}

      {factorCard && (
        <PortionFactorSheet
          mealTitle={factorCard.recipeName ?? factorCard.ingredientName ?? "Meal"}
          plannedKcal={factorCard.calories}
          current={factorCard.portionFactor}
          onClose={() => setFactorEntryId(null)}
          onSave={(factor) => {
            setFactorEntryId(null);
            void applyChanges([{ entryId: factorCard.entryId, status: "eaten", factor }]);
          }}
        />
      )}

      <AddFoodSheet
        initialMeal={canLog ? addToMeal : null}
        logDate={selectedDate}
        onSave={diaryLog.save}
        onClose={() => setAddToMeal(null)}
      />

      {copyToMeal && canLog && (
        <CopyMealSheet
          mealType={copyToMeal}
          targetDate={selectedDate}
          onSave={diaryLog.save}
          onRemove={diaryLog.remove}
          onClose={() => setCopyToMeal(null)}
        />
      )}

      {editEntry && canLog && (
        <EditEntrySheet
          key={editEntry.id}
          entry={editEntry}
          logDate={selectedDate}
          onSave={diaryLog.save}
          onDelete={() => void deleteEntry(editEntry)}
          onClose={() => setEditEntryId(null)}
        />
      )}
    </div>
  );
}
