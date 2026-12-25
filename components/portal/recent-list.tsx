"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, WifiOff } from "lucide-react";
import type { CatalogItem } from "@/lib/supabase/types";
import { PickList, type RowFavorite } from "@/components/portal/food-search";
import { formatEntryAmount } from "@/lib/portal/format-amount";
import { useOwnerId } from "@/lib/portal/owner";
import { usePendingDiary } from "@/lib/portal/pending-diary";
import { latestPending, recordId, visiblePending } from "@/lib/portal/diary-merge";
import { mergeRecentChanges, type RecentItem } from "@/lib/portal/recents";

type Status = "loading" | "ready" | "error" | "offline";

/**
 * Recent items (last 30 days, newest first). Loaded once per add-food sheet so the sheet can open
 * on this tab only when there is something to show. Needs a connection.
 */
export function useRecents(online: boolean, open: boolean) {
  const [status, setStatus] = useState<Status>(online ? "loading" : "offline");
  const [base, setBase] = useState<{ items: RecentItem[]; revision: string }>({ items: [], revision: "" });
  const [retry, setRetry] = useState(0);

  const lastLoaded = useRef(0);
  const records = usePendingDiary();
  const owner = useOwnerId();
  const owned = useMemo(() => visiblePending(records, owner), [records, owner]);
  const changes = useMemo(() => latestPending(records, owner), [records, owner]);
  const revision = changes.filter((r) => r.settled).map((r) => r.operationId ?? recordId(r)).join(",");
  useEffect(() => {
    if (!online || !open || (revision === base.revision && Date.now() - lastLoaded.current < 30_000)) return;
    const ctrl = new AbortController();
    (async () => {
      if (!lastLoaded.current) setStatus("loading");
      try {
        const r = await fetch("/api/portal/foods/recent", { signal: ctrl.signal });
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { results: RecentItem[] };
        if (ctrl.signal.aborted) return;
        lastLoaded.current = Date.now();
        setBase({ items: j.results, revision });
        setStatus("ready");
      } catch (e) {
        if (!lastLoaded.current && (e as Error).name !== "AbortError") setStatus("error");
      }
    })();
    return () => ctrl.abort();
  }, [online, open, retry, revision, base.revision]);

  const visible = mergeRecentChanges(base.items, base.revision, owned, changes);
  return {
    status: visible.length ? ("ready" as const) : online ? status : ("offline" as const),
    items: visible,
    reload: () => setRetry((n) => n + 1),
  };
}

/** Recent tab of the add-food sheet. Picking a row opens the amount picker on the last amount. */
export default function RecentList({
  recents,
  onPick,
  rowFavorite,
}: {
  recents: ReturnType<typeof useRecents>;
  onPick: (recent: RecentItem) => void;
  rowFavorite: (item: CatalogItem) => RowFavorite;
}) {
  if (recents.status === "offline") {
    return (
      <p className="flex items-center gap-2 text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
        <WifiOff className="w-4 h-4 shrink-0" />
        Recent foods need a connection. You can still use Quick add offline.
      </p>
    );
  }
  if (recents.status === "loading") {
    return (
      <p className="flex items-center gap-2 text-sm text-stone-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading recent foods…
      </p>
    );
  }
  if (recents.status === "error") {
    return (
      <p className="text-sm text-red-700">
        Could not load recent foods.{" "}
        <button type="button" onClick={recents.reload} className="underline">
          Try again
        </button>
      </p>
    );
  }
  if (recents.items.length === 0) {
    return <p className="text-sm text-stone-600">Foods you log will show up here for 30 days.</p>;
  }
  return (
    <PickList
      label="Recent foods"
      rows={recents.items.map((r) => ({
        item: r.item,
        detail: `Last: ${formatEntryAmount(r.quantity, r.unit)}`,
      }))}
      onPick={(_item, i) => onPick(recents.items[i])}
      favorite={rowFavorite}
    />
  );
}
