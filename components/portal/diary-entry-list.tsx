import type { FoodLogEntry } from "@/lib/supabase/types";
import { formatNumber } from "@/lib/format";
import { formatEntryAmount } from "@/lib/portal/format-amount";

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
    <ul className="divide-y divide-gray-100 bg-white rounded-2xl border border-gray-200">
      {entries.map((e) => {
        const body = (
          <>
            <span className="min-w-0 flex-1 text-left">
              <span className="block text-sm font-medium text-gray-900 truncate">{e.name}</span>
              <span className="block text-xs text-gray-500 truncate">
                {[
                  e.brand,
                  e.source_kind === "quick" ? "Quick add" : formatEntryAmount(e.quantity, e.quantity_unit),
                  isSaving?.(e.id) ? "Saving…" : isUnsynced?.(e.id) ? "Waiting to sync" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <span className="text-sm font-medium text-gray-900 shrink-0">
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
                className="w-full flex items-center gap-3 px-4 py-3 min-h-[48px] active:bg-gray-50"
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
