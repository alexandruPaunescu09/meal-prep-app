import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildQuickInput, optimisticEntry, quickSnapshot } from "./diary-draft";
import { mergeLogEntries } from "./diary-merge";

vi.mock("./owner", () => ({
  getOwnerId: () => "alice", setOwnerId: vi.fn(), subscribeOwner: vi.fn(),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { getSession: async () => ({ data: { session: { user: { id: "alice" } } } }) } }),
}));

const date = "2026-12-08";
const input = buildQuickInput({
  id: "snack", logDate: date, mealType: "snack", name: "Yogurt",
  calories: 120, protein: 0, carbs: 0, fat: 0,
});
const snack = optimisticEntry(input, quickSnapshot(input), "local");
const up = (calories = 120) => ({ op: "upsert" as const, entry: { ...snack, calories }, settled: false });

async function tab() {
  vi.resetModules();
  return import("./pending-diary");
}

beforeEach(() => {
  // Real Storage has enumerable data keys and non-enumerable methods.
  const data = Object.create({
    get length() { return Object.keys(this).length; },
    key(i: number) { return Object.keys(this)[i]; },
    getItem(this: Record<string, string>, k: string) { return this[k] ?? null; },
    setItem(this: Record<string, string>, k: string, v: string) { this[k] = v; },
    removeItem(this: Record<string, string>, k: string) { delete this[k]; },
  });
  vi.stubGlobal("localStorage", data);
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("navigator", { onLine: true });
});

afterEach(() => vi.unstubAllGlobals());

it.each(["upsert", "delete"] as const)("a fresh tab cannot evict a confirmed %s from a stale diary", async (kind) => {
  const a = await tab();
  const operation = a.putPending(kind === "upsert" ? up() : { op: "delete", id: snack.id, date, settled: false });
  a.settlePending(operation.id, 100, kind === "upsert" ? snack : undefined);
  const b = await tab();
  b.pruneSettled(date, 200, "alice");
  const stale = kind === "upsert" ? [] : [snack];
  const fresh = kind === "upsert" ? [snack] : [];
  expect(mergeLogEntries(stale, a.pendingDiarySnapshot(), date, "alice", 90)).toEqual(fresh);
  expect(mergeLogEntries(fresh, b.pendingDiarySnapshot(), date, "alice", 200)).toEqual(fresh);
});

it.each(["confirm", "reject"] as const)("an older %s cannot settle or roll back the next edit", async (outcome) => {
  const a = await tab();
  const first = a.putPending(up());
  const b = await tab();
  const next = b.putPending(up(200));
  if (outcome === "confirm") a.settlePending(first.id, 100, snack);
  else a.discardPending(first.id);
  const observer = await tab();
  expect(mergeLogEntries([], observer.pendingDiarySnapshot(), date, "alice")[0].calories).toBe(200);
  expect(observer.pendingDiarySnapshot().find((r) => r.operationId === next.id)?.settled).toBe(false);
  b.discardPending(next.id);
  const reopened = await tab();
  expect(mergeLogEntries([], reopened.pendingDiarySnapshot(), date, "alice")).toEqual(outcome === "confirm" ? [snack] : []);
});

it("retains an offline write across tabs and retry, then applies the actual replay response", async () => {
  const a = await tab();
  const queue = await import("./write-queue");
  vi.stubGlobal("navigator", { onLine: false });
  const op = a.putPending(up());
  await queue.submitDiary({ kind: "diary-upsert", payload: input }, op);
  const b = await tab();
  const replay = await import("./write-queue");
  b.pruneSettled(date, 200, "alice");
  expect(b.pendingDiarySnapshot()[0]).toMatchObject({ queued: true, settled: false });
  vi.stubGlobal("navigator", { onLine: true });
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ entry: { ...snack, calories: 121 }, confirmedAt: 300 }));
  vi.stubGlobal("fetch", fetch);
  expect(await replay.flushQueue()).toMatchObject({ remaining: 1 });
  expect(b.pendingDiarySnapshot()[0].settled).toBe(false);
  expect(await replay.flushQueue()).toMatchObject({ remaining: 0 });
  expect(b.pendingDiarySnapshot()[0]).toMatchObject({ operationId: op.id, settled: true, queued: false, entry: { calories: 121 } });
});

it("opening a second tab during a direct POST does not confirm the write", async () => {
  const a = await tab();
  const queue = await import("./write-queue");
  let reply!: (r: Response) => void;
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => { reply = resolve; }));
  const op = a.putPending(up());
  const saving = queue.submitDiary({ kind: "diary-upsert", payload: input }, op);
  const b = await tab();
  b.pruneSettled(date, 200, "alice");
  expect(b.pendingDiarySnapshot()[0].settled).toBe(false);
  reply(Response.json({ entry: snack, confirmedAt: 300 }));
  await saving;
  expect(a.pendingDiarySnapshot()[0]).toMatchObject({ settled: true, confirmedAt: 300 });
});

it("a permanent offline replay rejection rolls back only that operation", async () => {
  const store = await tab();
  const queue = await import("./write-queue");
  const original = store.putPending(up());
  store.settlePending(original.id, 100, snack);
  const edit = store.putPending(up(200));
  vi.stubGlobal("navigator", { onLine: false });
  await queue.submitDiary({ kind: "diary-upsert", payload: { ...input, calories: 200 } }, edit);
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "Rejected" }, { status: 403 })));
  expect(await queue.flushQueue()).toMatchObject({ flushed: 0, remaining: 0 });
  const reader = await tab();
  expect(mergeLogEntries([], reader.pendingDiarySnapshot(), date, "alice")).toEqual([snack]);
});

it("replays a pre-upgrade queue item and preserves its confirmation for a stale view", async () => {
  const store = await tab();
  localStorage.setItem("portal:diary-pending:v1", JSON.stringify([{ ...up(), owner: "alice", queued: true }]));
  localStorage.setItem("portal:write-queue:v1", JSON.stringify([{
    kind: "diary-upsert", owner: "alice", id: "original-queue-id", payload: input,
  }]));
  const queue = await import("./write-queue");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ entry: snack, confirmedAt: 100 })));
  expect(await queue.flushQueue()).toMatchObject({ flushed: 1, remaining: 0 });
  expect(mergeLogEntries([], store.pendingDiarySnapshot(), date, "alice", 50)).toEqual([snack]);
  expect(store.pendingDiarySnapshot()[0]).toMatchObject({ settled: true, queued: false });
});
