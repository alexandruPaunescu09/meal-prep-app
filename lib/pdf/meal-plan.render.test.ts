// Real PDF render. Skipped, with a warning, only while @react-pdf/renderer is not
// actually installed (its folder has no package.json).
import { existsSync } from "node:fs";
import path from "node:path";
import React from "react";
import { describe, expect, it } from "vitest";

const installed = existsSync(
  path.resolve(__dirname, "../../node_modules/@react-pdf/renderer/package.json")
);

if (!installed) {
  console.warn(
    "SKIPPED meal plan PDF render test: @react-pdf/renderer is not installed (run npm install)."
  );
}

describe("MealPlanDocument", () => {
  it.skipIf(!installed)("renders a PDF", async () => {
    const { renderToBuffer } = await import("@react-pdf/renderer");
    const { MealPlanDocument, buildMealPlanPDFData } = await import("./meal-plan");
    const { mockEntries, mockPlan } = await import("./meal-plan.fixtures");
    const data = buildMealPlanPDFData(mockPlan, mockEntries);

    const buf = await renderToBuffer(
      React.createElement(MealPlanDocument, { data }) as Parameters<typeof renderToBuffer>[0]
    );

    expect(buf.byteLength).toBeGreaterThan(1000);
    expect(buf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  }, 30_000);
});
