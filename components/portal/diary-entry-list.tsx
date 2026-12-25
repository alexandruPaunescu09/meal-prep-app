import type { FoodLogEntry } from "@/lib/supabase/types";
import { formatNumber } from "@/lib/format";
import { formatEntryAmount } from "@/lib/portal/format-amount";
import { MACRO_TEXT } from "@/lib/portal/macro-colors";

/** Logged (non-plan) foods of one meal. Rows open for editing through `onSelect`. */
export default function DiaryEntryList({
  entries,
  onSelect,
  isUnsynced,
  isSaving,
}: {
  entries: FoodLogEntry[];
  onSelect?: (entry: FoodLogEntry) => void;
  /** True for entries whose write has not reached the server yet. */
  isSaving?: (id: string) => boolean;
  isUnsynced?: (id: string) => boolean;
}) {
  if (entries.length === 0) return null;
  return (
    <ul className="divide-y divide-stone-100 bg-white rounded-2xl border border-stone-200 overflow-hidden">
      {entries.map((e) => {
        const hasMacros = e.protein != null || e.carbs != null || e.fat != null;
        const body = (
          <>
            <span className="min-w-0 flex-1 text-left">
              <span className="block text-sm font-medium text-stone-900 truncate">{e.name}</span>
              <span className="block text-xs text-stone-500 truncate">
                {[
                  e.brand,
                  e.source_kind === "quick" ? "Quick add" : formatEntryAmount(e.quantity, e.quantity_unit),
                  isSaving?.(e.id) ? "Saving…" : isUnsynced?.(e.id) ? "Waiting to sync" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {hasMacros && (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mt-0.5 tabular-nums">
                  {e.protein != null && (
                    <span className={MACRO_TEXT.protein}>P {formatNumber(Math.round(e.protein), 0)}g</span>
                  )}
                  {e.carbs != null && (
                    <span className={MACRO_TEXT.carbs}>C {formatNumber(Math.round(e.carbs), 0)}g</span>
                  )}
                  {e.fat != null && (
                    <span className={MACRO_TEXT.fat}>F {formatNumber(Math.round(e.fat), 0)}g</span>
                  )}
                </span>
              )}
            </span>
            <span className="text-sm font-semibold text-stone-900 shrink-0 tabular-nums">
              {formatNumber(Math.round(e.calories ?? 0), 0)} kcal
            </span>
          </>
        );
        return (
          <li key={e.id}>
            {onSelect ? (
              <button
                type="button"
                disabled={isSaving?.(e.id)}
                onClick={() => onSelect(e)}
                className="w-full flex items-center gap-3 px-4 py-3 min-h-[48px] hover:bg-stone-50 active:bg-stone-100 transition-colors"
              >
                {body}
              </button>
            ) : (
              <div className="flex items-center gap-3 px-4 py-3 min-h-[48px]">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
