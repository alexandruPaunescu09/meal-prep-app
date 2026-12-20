import { BarChart3 } from "lucide-react";
import type { NutritionTotals } from "@/lib/supabase/types";
import type { ResolvedTargets } from "@/lib/calculations/meal-plan";
import { formatNumber } from "@/lib/format";
import { MACRO_BG, MACRO_TEXT, MACRO_TRACK } from "@/lib/portal/macro-colors";

const n0 = (v: number) => formatNumber(Math.round(v), 0);

function MacroBar({
  label,
  value,
  target,
  planned,
  fill,
  track,
  text,
  noBudget = false,
}: {
  label: string;
  value: number;
  target: number | null;
  planned: number;
  fill: string;
  track: string;
  text: string;
  /** Protein + fat already use up the calories, so there is no carb target to show. */
  noBudget?: boolean;
}) {
  if (noBudget) target = null;
  const base = target && target > 0 ? target : Math.max(planned, value, 1);
  const pct = Math.min(100, (value / base) * 100);
  const plannedPct = Math.min(100, (planned / base) * 100);
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs gap-1">
        <span className={`font-medium ${text}`}>{label}</span>
        <span className="text-stone-600 whitespace-nowrap tabular-nums">
          <span className="font-semibold text-stone-900">{n0(value)}</span>
          {target != null ? `/${n0(target)}` : ""} g
          {noBudget && <span className="ml-1 text-[10px] text-stone-500">no carb budget</span>}
        </span>
      </div>
      <div
        className={`relative h-1.5 mt-1 rounded-full overflow-hidden ${track}`}
        role="progressbar"
        aria-label={`${label} eaten`}
        aria-valuemin={0}
        aria-valuemax={Math.round(base)}
        aria-valuenow={Math.round(value)}
      >
        <div className="absolute inset-y-0 left-0 rounded-full bg-stone-300/70" style={{ width: `${plannedPct}%` }} />
        <div className={`absolute inset-y-0 left-0 rounded-full ${fill}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/**
 * Day header: radial kcal arc (eaten / target), a "Planned" ghost arc for the projection (what the
 * day totals if every unmarked plan meal gets eaten) and P/C/F + fiber against the resolved targets.
 */
export default function DiarySummary({
  eaten,
  projected,
  targets,
  hasPendingPlan,
  isFuture,
  onOpenNutrition,
}: {
  onOpenNutrition?: () => void;
  eaten: NutritionTotals;
  projected: NutritionTotals;
  targets: ResolvedTargets;
  hasPendingPlan: boolean;
  isFuture: boolean;
}) {
  const target = targets.calories;
  const base = target && target > 0 ? target : Math.max(projected.calories, eaten.calories, 1);
  const eatenPct = Math.max(0, Math.min(100, (eaten.calories / base) * 100));
  const plannedPct = Math.max(0, Math.min(100, (projected.calories / base) * 100));
  const remaining = target != null ? target - eaten.calories : null;
  const over = remaining != null && remaining < 0;
  const showPlanned = hasPendingPlan && projected.calories > eaten.calories + 0.5;
  const fiber = targets.fiber;

  const r = 46;
  const circ = 2 * Math.PI * r;

  return (
    <section aria-label="Day summary" className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs space-y-3.5">
      <div className="flex items-center gap-4">
        <div className="relative w-28 h-28 shrink-0">
          <svg
            viewBox="0 0 112 112"
            width={112}
            height={112}
            className="w-full h-full"
            role="progressbar"
            aria-label="Calories eaten so far"
            aria-valuemin={0}
            aria-valuemax={Math.round(base)}
            aria-valuenow={Math.round(eaten.calories)}
          >
            <circle cx={56} cy={56} r={r} fill="none" stroke="#f5f5f4" strokeWidth={9} />
            {showPlanned && (
              <circle
                data-testid="planned-ghost"
                cx={56}
                cy={56}
                r={r}
                fill="none"
                stroke="#a7f3d0"
                strokeWidth={9}
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={circ * (1 - plannedPct / 100)}
                transform="rotate(-90 56 56)"
                className="ring-arc"
              />
            )}
            <circle
              cx={56}
              cy={56}
              r={r}
              fill="none"
              stroke={over ? "#f59e0b" : "#047857"}
              strokeWidth={9}
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={circ * (1 - eatenPct / 100)}
              transform="rotate(-90 56 56)"
              className="ring-arc"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none tabular-nums">
            <span className="text-xl font-bold text-stone-900 leading-none">{n0(eaten.calories)}</span>
            <span className="text-[11px] font-medium text-stone-500 mt-1">
              {target != null ? `/ ${n0(target)}` : "kcal"}
            </span>
          </div>
        </div>

        <div className="flex-1 min-w-0 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className={`text-xs font-semibold tabular-nums ${over ? "text-amber-700" : "text-emerald-700"}`}>
              {remaining != null ? `${n0(Math.abs(remaining))} kcal ${over ? "over" : "left"}` : "kcal eaten"}
            </p>
            {onOpenNutrition && (
              <button
                type="button"
                onClick={onOpenNutrition}
                className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-medium whitespace-nowrap"
              >
                <BarChart3 className="w-3.5 h-3.5" aria-hidden />
                {isFuture ? "Planned" : "Details"}
              </button>
            )}
          </div>
          <MacroBar label="Protein" value={eaten.protein} target={targets.protein} planned={projected.protein} fill={MACRO_BG.protein} track={MACRO_TRACK.protein} text={MACRO_TEXT.protein} />
          <MacroBar label="Carbs" value={eaten.carbs} target={targets.carbs} planned={projected.carbs} fill={MACRO_BG.carbs} track={MACRO_TRACK.carbs} text={MACRO_TEXT.carbs} noBudget={targets.carbsOverAllocated} />
          <MacroBar label="Fat" value={eaten.fat} target={targets.fat} planned={projected.fat} fill={MACRO_BG.fat} track={MACRO_TRACK.fat} text={MACRO_TEXT.fat} />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-2.5 border-t border-stone-100 text-xs text-stone-600 tabular-nums">
        {showPlanned && (
          <p>
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-200 mr-1.5 align-middle" />
            Planned: <span className="font-medium text-stone-900">{n0(projected.calories)} kcal</span>
            {isFuture ? " for this day" : " if you eat the rest"}
          </p>
        )}
        <p>
          Fiber <span className="font-semibold text-stone-900">{n0(eaten.fiber)} g</span>
          {fiber ? ` · aim ${n0(fiber.min)}–${n0(fiber.max)} g` : ""}
          {fiber && eaten.fiber >= fiber.min && eaten.fiber <= fiber.max && (
            <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium">
              in range
            </span>
          )}
        </p>
      </div>
    </section>
  );
}
