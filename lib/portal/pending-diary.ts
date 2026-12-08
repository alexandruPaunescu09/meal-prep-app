"use client";

import { useSyncExternalStore } from "react";
import type { FoodLogEntry } from "@/lib/supabase/types";
import { newEntryId } from "./diary-draft";
import { recordId, type PendingDiaryRecord } from "./diary-merge";
import { getOwnerId } from "./owner";

const LEGACY = "portal:diary-pending:v1";
const PREFIX = "portal:diary-operation:";
const EMPTY: PendingDiaryRecord[] = [];
const listeners = new Set<() => void>();
// A fresh view may release a durable confirmation. Older views in this tab
// still need its result when rendering their own server snapshots.
const memory = new Map<string, PendingDiaryRecord>();
let snapshot: PendingDiaryRecord[] | undefined;

function legacy(): PendingDiaryRecord[] {
  try {
    const value = JSON.parse(localStorage.getItem(LEGACY) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function pendingDiarySnapshot() {
  if (snapshot) return snapshot;
  const records = new Map(memory);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(PREFIX)) records.set(key.slice(PREFIX.length), JSON.parse(localStorage.getItem(key)!));
    }
  } catch { /* memory still works when storage is disabled */ }
  snapshot = [...legacy(), ...[...records.values()].sort((a, b) =>
    (a.sequence ?? 0) - (b.sequence ?? 0) || (a.operationId ?? "").localeCompare(b.operationId ?? "")
  )];
  return snapshot;
}

function notify() {
  snapshot = undefined;
  listeners.forEach((listener) => listener());
}

function store(record: PendingDiaryRecord) {
  const id = record.operationId!;
  memory.set(id, record);
  try { localStorage.setItem(PREFIX + id, JSON.stringify(record)); } catch { /* memory only */ }
  notify();
}

function operation(id: string) {
  try {
    const raw = localStorage.getItem(PREFIX + id);
    if (raw) return JSON.parse(raw) as PendingDiaryRecord;
  } catch { /* memory only */ }
  return memory.get(id);
}

function onStorage(event: StorageEvent) {
  if (event.key === LEGACY || event.key === null) {
    if (!event.newValue) memory.clear();
    notify();
  } else if (event.key.startsWith(PREFIX)) {
    const id = event.key.slice(PREFIX.length);
    const record = JSON.parse(event.newValue ?? event.oldValue ?? "null") as PendingDiaryRecord | null;
    if (record && (event.newValue || record.settled)) memory.set(id, record);
    else memory.delete(id);
    notify();
  }
}

if (typeof window !== "undefined") window.addEventListener("storage", onStorage);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function usePendingDiary() {
  return useSyncExternalStore(subscribe, pendingDiarySnapshot, () => EMPTY);
}

export function clearPending() {
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
    for (const key of keys) localStorage.removeItem(key);
    // Also notify other tabs that their retained confirmations must be cleared.
    localStorage.setItem(LEGACY, "[]");
    localStorage.removeItem(LEGACY);
  } catch { /* memory only */ }
  memory.clear();
  notify();
}

export function putPending(record: PendingDiaryRecord) {
  const operationId = newEntryId();
  const clock = Math.round((performance.timeOrigin + performance.now()) * 1000);
  const sequence = pendingDiarySnapshot().reduce((n, r) => Math.max(n, (r.sequence ?? 0) + 1), clock);
  store({ ...record, owner: getOwnerId(), operationId, sequence });
  return { id: operationId, sequence };
}

export function discardPending(id: string) {
  memory.delete(id);
  try { localStorage.removeItem(PREFIX + id); } catch { /* memory only */ }
  notify();
}

export function settlePending(id: string, confirmedAt: number, entry?: FoodLogEntry) {
  const record = operation(id);
  if (!record || record.settled) return;
  const settled = { ...record, confirmedAt, settled: true, queued: false };
  store(settled.op === "upsert" && entry ? { ...settled, entry } : settled);
}

export function markQueued(id: string) {
  const record = operation(id);
  if (record && !record.settled) store({ ...record, queued: true });
}

// Called only after this tab receives an authoritative day read. Keep its
// confirmation in memory for back navigation and other older mounted views.
export function pruneSettled(date: string, readStartedAt: number, owner?: string) {
  for (const r of pendingDiarySnapshot()) {
    if (!r.operationId || !r.settled || (r.owner && r.owner !== owner)) continue;
    if ((r.op === "delete" ? r.date : r.entry.log_date) !== date || (r.confirmedAt ?? 0) >= readStartedAt) continue;
    memory.set(r.operationId, r);
    try { localStorage.removeItem(PREFIX + r.operationId); } catch { /* memory only */ }
  }
}

export function finishLegacyQueueItem(id: string, owner?: string, confirmedAt?: number, entry?: FoodLogEntry) {
  const current = legacy();
  const next = current.filter((r) => recordId(r) !== id || (r.owner && r.owner !== owner));
  if (next.length !== current.length) {
    const record = current.find((r) => recordId(r) === id && (!r.owner || r.owner === owner));
    if (record && confirmedAt !== undefined) {
      // A replay from the v1 queue has no operation ID. Retain its exact
      // confirmation for older readers, ordered before any v2 mutation.
      const settled = { ...record, owner, operationId: "legacy:" + (owner ?? "") + ":" + id,
        sequence: 0, queued: false, settled: true, confirmedAt };
      store(settled.op === "upsert" && entry ? { ...settled, entry } : settled);
    }
    localStorage.setItem(LEGACY, JSON.stringify(next));
    notify();
  }
}

export function isUnsynced(records: PendingDiaryRecord[], id: string) {
  return records.some((p) => recordId(p) === id && !p.settled && p.queued);
}
