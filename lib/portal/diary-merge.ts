import type { CatalogItem, FoodLogEntry } from "@/lib/supabase/types";

/** A diary write the customer made that the server's data may not reflect yet. */
type Operation = { operationId?: string; sequence?: number; catalogItem?: CatalogItem };
export type PendingDiaryRecord = Operation & (
  | { op: "upsert"; entry: FoodLogEntry; settled: boolean; confirmedAt?: number; queued?: boolean; owner?: string }
  | { op: "delete"; id: string; date?: string; settled: boolean; confirmedAt?: number; queued?: boolean; owner?: string });

export const recordId = (r: PendingDiaryRecord) => r.op === "delete" ? r.id : r.entry.id;

/**
 * Records the given user may see: their own, plus legacy ones written before owner tracking
 * (no `owner`). Another user's records stay in storage but are never displayed.
 */
export function visiblePending(pending: PendingDiaryRecord[], owner: string | undefined): PendingDiaryRecord[] {
  return pending.filter((p) => !p.owner || p.owner === owner);
}

export function latestPending(records: PendingDiaryRecord[], owner?: string) {
  const latest = new Map<string, PendingDiaryRecord>();
  for (const r of visiblePending(records, owner)) {
    latest.delete(recordId(r));
    latest.set(recordId(r), r);
  }
  return [...latest.values()];
}

/**
 * The day's log entries as the customer should see them: server rows, minus pending deletes,
 * overridden by pending upserts, plus pending upserts for this date that are not on the server.
 */
export function mergeLogEntries(
  server: FoodLogEntry[],
  pending: PendingDiaryRecord[],
  date: string,
  owner?: string,
  readStartedAt = 0
): FoodLogEntry[] {
  pending = latestPending(pending, owner).filter((r) =>
    !r.settled || (r.confirmedAt ?? 0) >= readStartedAt
  );
  if (pending.length === 0) return server;
  const deleted = new Set<string>();
  const upserts = new Map<string, FoodLogEntry>();
  // Records are in write order: the last one for an id wins.
  for (const p of pending) {
    if (p.op === "delete") {
      deleted.add(p.id);
      upserts.delete(p.id);
    } else {
      deleted.delete(p.entry.id);
      upserts.set(p.entry.id, p.entry);
    }
  }
  const out: FoodLogEntry[] = [];
  const seen = new Set<string>();
  for (const e of server) {
    if (deleted.has(e.id)) continue;
    seen.add(e.id);
    out.push(upserts.get(e.id) ?? e);
  }
  for (const [id, entry] of upserts) {
    if (!seen.has(id) && entry.log_date === date) out.push(entry);
  }
  return out;
}
