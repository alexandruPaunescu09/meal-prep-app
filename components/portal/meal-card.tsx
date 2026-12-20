"use client";

import { Star, Check, X as XIcon, Loader2, Coffee, Salad, UtensilsCrossed, Apple } from "lucide-react";
import { MealStatus } from "@/lib/supabase/types";
import { formatNumber } from "@/lib/format";
import { formatFactor } from "@/components/portal/portion-factor-sheet";
import { MACRO_TEXT } from "@/lib/portal/macro-colors";

interface MealCardData {
  entryId: string;
  mealType: string;
  recipeName: string | null;
  ingredientName: string | null;
  portions: number;
  quantity: number | null;
  /** Planned nutrition of the whole entry (before any portion factor). */
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  status: MealStatus | null;
  /** Share of the planned portion eaten (null = 1). Only meaningful while eaten. */
  portionFactor: number | null;
  rating: number | null;
}

const mealTypeLabels: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
};

const MEAL_BADGE: Record<string, { cls: string; Icon: typeof Coffee }> = {
  breakfast: { cls: "bg-amber-50 text-amber-700", Icon: Coffee },
  lunch: { cls: "bg-emerald-50 text-emerald-700", Icon: Salad },
  dinner: { cls: "bg-sky-50 text-sky-700", Icon: UtensilsCrossed },
  snack: { cls: "bg-rose-50 text-rose-700", Icon: Apple },
};

/**
 * Plan meal inside a diary section. Controlled: the diary owns the (optimistic) status so the
 * day summary updates in the same render. `onToggleEaten` / `onChangeAmount` are only wired when
 * the day can be logged.
 */
export default function MealCard({
  meal,
  onTap,
  saving = false,
  onToggleEaten,
  onChangeAmount,
}: {
  meal: MealCardData;
  onTap: () => void;
  saving?: boolean;
  /** One-tap "Eaten" toggle (omitted for future days). */
  onToggleEaten?: () => void;
  /** "Ate a different amount" (only offered while eaten). */
  onChangeAmount?: () => void;
}) {
  const status = meal.status;
  const eaten = status === "eaten";
  const factor = eaten ? (meal.portionFactor ?? 1) : 1;
  const kcal = meal.calories * factor;
  const badge = MEAL_BADGE[meal.mealType] ?? MEAL_BADGE.snack;

  const title =
    meal.recipeName ??
    (meal.ingredientName ? `${meal.ingredientName}${meal.quantity ? ` (${meal.quantity}g)` : ""}` : "—");

  return (
    <div className="bg-white rounded-2xl border border-stone-200 hover:border-emerald-300 transition-colors">
      <div className="p-3 flex items-center gap-3">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${badge.cls}`}
          aria-hidden="true"
        >
          <badge.Icon className="w-5 h-5" />
        </div>

        <button
          type="button"
          onClick={onTap}
          className="min-w-0 flex-1 text-left rounded-xl focus-visible:outline-2 focus-visible:outline-emerald-600"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs uppercase tracking-wide text-stone-500 font-medium">
              Plan · {mealTypeLabels[meal.mealType] ?? meal.mealType}
            </span>
            {eaten && (
              <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-medium">
                <Check className="w-3 h-3" aria-hidden="true" />
                Eaten{meal.portionFactor != null && meal.portionFactor !== 1 ? ` ${formatFactor(meal.portionFactor)}` : ""}
              </span>
            )}
            {status === "skipped" && (
              <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-stone-200 text-stone-700 font-medium">
                <XIcon className="w-3 h-3" aria-hidden="true" />
                Skipped
              </span>
            )}
            {meal.rating != null && (
              <span
                className="inline-flex items-center gap-0.5 text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-medium"
                aria-label={`Rated ${meal.rating} out of 5`}
              >
                <Star className="w-3 h-3 fill-current" aria-hidden="true" />
                {meal.rating}
              </span>
            )}
          </div>
          <h3 className="font-semibold text-sm text-stone-900 mt-0.5 line-clamp-2 break-words">{title}</h3>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-stone-600 mt-1 tabular-nums">
            <span className="font-semibold text-stone-900">
              {formatNumber(Math.round(kcal), 0)} kcal{meal.portions !== 1 ? ` (×${meal.portions})` : ""}
            </span>
            <span className={MACRO_TEXT.protein}>P {formatNumber(Math.round(meal.protein * factor), 0)}g</span>
            <span className={MACRO_TEXT.carbs}>C {formatNumber(Math.round(meal.carbs * factor), 0)}g</span>
            <span className={MACRO_TEXT.fat}>F {formatNumber(Math.round(meal.fat * factor), 0)}g</span>
          </div>
        </button>

        {onToggleEaten && (
          <button
            type="button"
            onClick={onToggleEaten}
            disabled={saving}
            aria-pressed={eaten}
            aria-label={`Mark ${mealTypeLabels[meal.mealType] ?? meal.mealType} (${meal.recipeName ?? meal.ingredientName ?? "meal"}) as eaten`}
            className={`w-11 h-11 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors disabled:opacity-70 ${
              eaten
                ? "bg-emerald-700 border-emerald-700 text-white shadow-2xs"
                : "bg-white border-emerald-300 text-emerald-700 hover:bg-emerald-50"
            }`}
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : eaten ? (
              <Check className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Check className="w-4 h-4 opacity-40" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      {eaten && onChangeAmount && (
        <div className="px-3 pb-2.5 -mt-1 flex justify-end">
          <button
            type="button"
            onClick={onChangeAmount}
            disabled={saving}
            className="min-h-[32px] px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-medium disabled:opacity-70"
          >
            {meal.portionFactor != null && meal.portionFactor !== 1
              ? `Portion ${formatFactor(meal.portionFactor)} · Adjust`
              : "Adjust portion"}
          </button>
        </div>
      )}
    </div>
  );
}

export type { MealCardData };
