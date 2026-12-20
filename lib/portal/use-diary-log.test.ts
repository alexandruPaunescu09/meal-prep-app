import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { buildQuickInput, optimisticEntry, quickSnapshot } from "./diary-draft";
import { useDiaryLog } from "./use-diary-log";

vi.mock("@/lib/portal/owner", () => ({ useOwnerId: () => "alice" }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({}) }));
vi.mock("@/lib/portal/save-diary", () => ({}));
vi.mock("@/lib/portal/pending-diary", () => ({
  usePendingDiary: () => [
    { owner: "alice", op: "upsert", entry: snack, settled: false },
    { owner: "bob", op: "upsert", entry: { ...snack, id: "other" }, settled: false },
  ],
}));

const date = "2026-12-08";
const input = buildQuickInput({
  id: "snack", logDate: date, mealType: "snack", name: "Yogurt",
  calories: 120, protein: 0, carbs: 0, fat: 0,
});
const snack = optimisticEntry(input, quickSnapshot(input), "local");

it("renders only the signed-in customer's pending food before the server returns a row", () => {
  const serverRows: typeof snack[] = [];
  function Diary() {
    const { entries } = useDiaryLog(serverRows, date, 0);
    return entries.map((entry) => entry.id + "/" + entry.calories).join(",");
  }
  expect(renderToStaticMarkup(createElement(Diary))).toBe("snack/120");
});
