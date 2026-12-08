"use client";

import { useCallback, useEffect, useMemo } from "react";
import type { CatalogItem, FoodLogEntry } from "@/lib/supabase/types";
import type { DiaryEntryInput } from "@/lib/validations/schemas";
import { useToast } from "@/components/ui/toast";
import { mergeLogEntries, latestPending } from "@/lib/portal/diary-merge";
import { optimisticEntry, type SnapshotLike } from "@/lib/portal/diary-draft";
import { useOwnerId } from "@/lib/portal/owner";
import { deleteDiaryEntry, saveDiaryEntry } from "@/lib/portal/save-diary";
import {
  isUnsynced,
  discardPending,
  pruneSettled,
  putPending,
  usePendingDiary,
} from "@/lib/portal/pending-diary";

/**
 * The day's diary entries with the customer's own unsynced changes applied on top of the server
 * data, plus optimistic save/remove. Failed writes roll back with a toast; offline writes stay
 * visible (and flagged) until the queue flushes.
 */
export function useDiaryLog(logEntries: FoodLogEntry[], selectedDate: string, readStartedAt: number) {
  const toast = useToast();
  const owner = useOwnerId();
  const allPending = usePendingDiary();
  // Another user's leftover records stay in storage but are never shown.
  const pending = useMemo(() => latestPending(allPending, owner), [allPending, owner]);

  const entries = useMemo(
    () => mergeLogEntries(logEntries, allPending, selectedDate, owner, readStartedAt),
    [logEntries, allPending, selectedDate, owner, readStartedAt]
  );

  // Fresh server data is on screen: settled records have done their job.
  useEffect(() => {
    pruneSettled(selectedDate, readStartedAt, owner);
  }, [logEntries, selectedDate, readStartedAt, owner]);

  const save = useCallback(
    async (input: DiaryEntryInput, snapshot: SnapshotLike, catalogItem?: CatalogItem): Promise<boolean> => {
      const operation = putPending({
        op: "upsert", catalogItem,
        entry: optimisticEntry(input, snapshot, "local"),
        settled: false,
      });
      try {
        await saveDiaryEntry(input, operation);
        return true;
      } catch (e) {
        discardPending(operation.id);
        toast.error(e instanceof Error ? e.message : "Could not save entry");
        return false;
      }
    },
    [toast]
  );

  const remove = useCallback(
    async (entry: FoodLogEntry): Promise<boolean> => {
      const operation = putPending({ op: "delete", id: entry.id, date: entry.log_date, settled: false });
      try {
        await deleteDiaryEntry(entry.id, operation);
        return true;
      } catch (e) {
        discardPending(operation.id);
        toast.error(e instanceof Error ? e.message : "Could not delete entry");
        return false;
      }
    },
    [toast]
  );

  const unsynced = useCallback((id: string) => isUnsynced(pending, id), [pending]);

  const isSaving = (id: string) => pending.some((p) => p.op === "upsert" && p.entry.id === id && !p.queued && !p.settled);
  return { entries, save, remove, unsynced, isSaving };
}
