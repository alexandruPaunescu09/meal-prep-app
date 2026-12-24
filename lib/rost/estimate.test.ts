import { describe, expect, it } from "vitest";
import { EstimateRequestSchema, imageType, toEstimate } from "./estimate";

const meal = (over: Partial<Parameters<typeof toEstimate>[0]> = {}) => ({
  is_food: true,
  name: "Chicken with rice",
  items: [
    { name: "Chicken", grams: 150, calories: 247.6, protein: 46.2 },
    { name: "Rice", grams: 180, calories: 234, protein: 4.9 },
  ],
  certainty: "medium" as const,
  unsure_about: "How much oil was used",
  ...over,
});

describe("toEstimate", () => {
  it("adds the totals up itself", () => {
    expect(toEstimate(meal())).toMatchObject({ name: "Chicken with rice", kcal: 482, protein: 51, certainty: "medium" });
  });
  it("answers nothing when there is no food", () => {
    expect(toEstimate(meal({ is_food: false }))).toBeNull();
    expect(toEstimate(meal({ items: [] }))).toBeNull();
  });
  it("keeps impossible numbers out", () => {
    const e = toEstimate(meal({ name: " ", items: [{ name: "Soup", grams: -5, calories: 1e9, protein: Number.NaN }] }))!;
    expect(e).toMatchObject({ name: "Soup", kcal: 4000, protein: 0, items: [{ grams: 0 }] });
  });
});

describe("request", () => {
  it("needs a photo or a sentence", () => {
    expect(EstimateRequestSchema.safeParse({}).success).toBe(false);
    expect(EstimateRequestSchema.safeParse({ text: "  " }).success).toBe(false);
    expect(EstimateRequestSchema.parse({ text: " two eggs " })).toEqual({ text: "two eggs", language: "en" });
    expect(EstimateRequestSchema.safeParse({ image: "data:image/png;base64,xx" }).success).toBe(false);
  });
  it("tells the kind of photo from its first bytes", () => {
    expect(["/9j/4AAQ", "iVBORw0KGgoAAA", "UklGRiQAAABXRUJQ", "R0lGODlh"].map(imageType)).toEqual(["image/jpeg", "image/png", "image/webp", null]);
  });
});
