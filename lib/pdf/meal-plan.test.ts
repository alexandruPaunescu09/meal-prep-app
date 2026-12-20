// Pure tests (text + data builder). The renderer is mocked; the real PDF render
// is covered by meal-plan.render.test.ts.
import { describe, expect, it, vi } from "vitest";
import { buildMealPlanPDFData, pdfSafeText } from "./meal-plan";
import { mockEntries, mockPlan } from "./meal-plan.fixtures";

vi.mock("@react-pdf/renderer", () => ({
  Document: () => null,
  Page: () => null,
  Text: () => null,
  View: () => null,
  StyleSheet: { create: <T>(styles: T) => styles },
}));

describe("pdfSafeText", () => {
  it("replaces every Romanian diacritic, upper and lower case", () => {
    expect(pdfSafeText("ăĂâÂîÎșȘşŞțȚţŢ")).toBe("aAaAiIsSsStTtT");
  });

  it("handles decomposed (NFD) input", () => {
    expect(pdfSafeText("Ștefan țelină".normalize("NFD"))).toBe("Stefan telina");
  });

  it("replaces symbols Helvetica cannot draw", () => {
    expect(pdfSafeText("≥ ≤ → ×")).toBe(">= <= -> x");
  });

  it("leaves ASCII and – — · untouched", () => {
    const text = "Plan 1: 19–25 Oct — 2 days · 100%";
    expect(pdfSafeText(text)).toBe(text);
  });
});

describe("buildMealPlanPDFData", () => {
  const data = buildMealPlanPDFData(mockPlan, mockEntries);

  it("labels a direct buc ingredient in pieces and counts its grams", () => {
    const entry = data.days[1].meals[0].entries[0];
    expect(entry.kind).toBe("ingredient");
    expect(entry.title).toBe("Oua M");
    expect(entry.quantityLabel).toBe("2 buc");
    expect(entry.nutrition.calories).toBeCloseTo(157.3, 5);
  });

  it("scales recipe ingredients and nutrition to the planned portions", () => {
    const entry = data.days[0].meals[1].entries[0];
    expect(entry.kind).toBe("recipe");
    expect(entry.quantityLabel).toBe("1 portion");
    expect(entry.ingredients).toEqual([{ name: "Piept de pui", quantityLabel: "150 g" }]);
    // 150 g chicken (180 kcal) + 2 g weighed paprika (2.4 kcal).
    expect(entry.nutrition.calories).toBeCloseTo(182.4, 5);
  });

  it("lists seasonings by name only, never as ingredients or 0 g lines", () => {
    const entry = data.days[0].meals[1].entries[0];
    expect(entry.seasonedWith).toBe("Seasoned with: Boia dulce, Sare de mare");
    const listed = entry.ingredients!.map((i) => `${i.name} ${i.quantityLabel}`);
    expect(listed.join()).not.toMatch(/Boia|Sare|^0 /);
    expect(data.days[1].meals[0].entries[0].seasonedWith).toBeUndefined();
  });

  it("fills the week summary and targets", () => {
    expect(data.clientName).toBe("Ștefan Popescu");
    expect(data.weekRangeLabel).toBe("19–25 Oct 2026");
    expect(data.days).toHaveLength(7);
    expect(data.days[0].dateLabel).toBe("Mon 19 Oct");
    expect(data.activeDaysCount).toBe(2);
    expect(data.averageDaily.calories).toBeCloseTo((182.4 + 157.3) / 2, 5);
    // Per-kg macros use the goal weight (65 kg), not the current 70 kg.
    expect(data.targets.protein).toBe(130);
    expect(data.targets.fat).toBe(65);
  });

  it("never carries prices, costs, admin notes or steps", () => {
    const json = JSON.stringify(data);
    for (const secret of [
      "27.99",
      "12.49",
      "0.045",
      "cost",
      "lei",
      "unpriced",
      "SECRET_ADMIN_NOTE",
      "SECRET_STEP_1",
    ]) {
      expect(json).not.toContain(secret);
    }
    expect(json).toContain("Fresh grilled bowl");
  });
});
