import { afterEach, describe, expect, it, vi } from "vitest";
import { OffUnavailableError, extractMicros, inferUnit, lookupBarcode } from "./open-food-facts";

describe("extractMicros", () => {
  it("converts OFF grams to our mg / ug keys (real Chocapic-shaped values)", () => {
    // OFF *_100g values are grams: iron 12 mg, vitamin D 3.4 ug, calcium 120 mg, folate 200 ug.
    const micros = extractMicros({
      iron_100g: 0.012,
      "vitamin-d_100g": 0.0000034,
      calcium_100g: 0.12,
      folate_100g: 0.0002,
      "vitamin-c_100g": 0.0285,
      "vitamin-a_100g": 0.0004,
      selenium_100g: 0.0000275,
    });
    expect(micros).toEqual({
      iron_mg: 12,
      vitamin_d_ug: 3.4,
      calcium_mg: 120,
      folate_ug: 200,
      vitamin_c_mg: 28.5,
      vitamin_a_ug: 400,
      selenium_ug: 27.5,
    });
  });

  it("skips zero, missing and non-numeric values", () => {
    expect(extractMicros({ iron_100g: 0, zinc_100g: Number.NaN, "vitamin-k_100g": undefined as unknown as number })).toEqual({});
  });
});

describe("inferUnit", () => {
  it("prefers explicit package, then serving units", () => {
    expect(inferUnit("ml", "g", ["en:beverages"])).toBe("ml");
    expect(inferUnit(null, "ml", [])).toBe("ml");
  });
  it("infers ml from liquid categories and refuses to guess otherwise", () => {
    expect(inferUnit(null, null, ["en:snacks", "en:sodas"])).toBe("ml");
    expect(inferUnit(null, null, undefined)).toBeNull();
  });
  it("infers g only from categories that are always solid", () => {
    expect(inferUnit(null, null, ["en:plant-based-foods", "en:flours", "en:wheat-flours"])).toBe("g");
    expect(inferUnit(null, null, ["en:spreads", "en:jams"])).toBe("g");
    // Sold and labelled either way: still no guess.
    for (const c of ["en:sauces", "en:ice-creams-and-sorbets", "en:vegetable-oils", "en:snacks"]) {
      expect(inferUnit(null, null, [c])).toBeNull();
    }
    expect(inferUnit(null, null, ["en:chocolates", "en:beverages"])).toBe("ml");
  });
});

/** Trimmed from the real answer for 5949084019025 (Auchan UHT milk). */
const MILK = {
  product_name: "Lapte UHT",
  brands: "Auchan",
  nutrition_data_per: "100ml",
  quantity: "1L",
  categories_tags: ["en:dairies", "en:milks"],
  nutriments: { "energy-kcal_100g": 62, proteins_100g: 3, carbohydrates_100g: 4.5, fat_100g: 3.5 },
};
const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const product = (p: object) => answer({ status: 1, product: p });

describe("lookupBarcode label basis", () => {
  afterEach(() => vi.unstubAllGlobals());
  const look = (p: object) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(product(p)));
    return lookupBarcode("5949084019025");
  };

  it("accepts values per 100 ml and logs the product in ml", async () => {
    const found = await look(MILK);
    expect(found).toMatchObject({ perServingOnly: false, unit: "ml", packageSize: { quantity: 1000, unit: "ml" } });
    expect(found?.result.nutrition).toMatchObject({ calories: 62, protein: 3, carbs: 4.5, fat: 3.5 });
  });

  it("trusts a per-100-ml label over a weight on the package, and drops a serving in grams", async () => {
    const mayo = { ...MILK, product_name: "Mayonnaise", quantity: "390 g", serving_size: "15 g", categories_tags: ["en:sauces"] };
    expect(await look(mayo)).toMatchObject({ unit: "ml", serving: null });
  });

  it("still flags values that are only per serving", async () => {
    expect((await look({ ...MILK, nutrition_data_per: "serving" }))?.perServingOnly).toBe(true);
  });
});

describe("lookupBarcode failures", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns null for 404 without asking again, but throws when both services refuse", async () => {
    const missing = vi.fn().mockResolvedValue({ ok: false, status: 404 });
    vi.stubGlobal("fetch", missing);
    expect(await lookupBarcode("5941234567890")).toBeNull();
    expect(missing).toHaveBeenCalledTimes(1);
    for (const status of [429, 500, 503]) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status }));
      await expect(lookupBarcode("5941234567890")).rejects.toBeInstanceOf(OffUnavailableError);
    }
  });

  /** The product service answers `first`; the search index answers `second`. */
  function services(first: () => Promise<Response>, second: () => Promise<Response>) {
    const f = vi.fn((url: string) => (new URL(url).host === "search.openfoodfacts.org" ? second() : first()));
    vi.stubGlobal("fetch", f);
    return f;
  }
  const hit = { code: "5949084019025", ...MILK, brands: ["xx:Auchan"], categories: MILK.categories_tags, categories_tags: undefined };

  it.each([
    ["429 (15 requests a minute per address)", async () => answer({}, 429)],
    ["503", async () => answer({}, 503)],
    ["no answer", async () => Promise.reject(new TypeError("fetch failed"))],
  ])("asks the search index when the product service gives %s", async (_name, refuse) => {
    const f = services(refuse, async () => answer({ hits: [hit] }));
    const found = await lookupBarcode("5949084019025");
    expect(found).toMatchObject({ perServingOnly: false, unit: "ml", result: { name: "Lapte UHT", brand: "Auchan", barcode: "5949084019025" } });
    expect(found?.result.nutrition.calories).toBe(62);
    expect(new URL(f.mock.calls[1][0]).searchParams.get("q")).toBe('code:"5949084019025"');
  });

  it("asks the index for a 12-digit code the way it stores it", async () => {
    const f = services(async () => answer({}, 429), async () => answer({ hits: [{ ...hit, code: "0012345678905" }] }));
    expect((await lookupBarcode("012345678905"))?.result.name).toBe("Lapte UHT");
    expect(new URL(f.mock.calls[1][0]).searchParams.get("q")).toBe('code:"0012345678905"');
  });

  it("does not call a product missing just because the index does not list it", async () => {
    services(async () => answer({}, 429), async () => answer({ hits: [] }));
    await expect(lookupBarcode("5941234567890")).rejects.toBeInstanceOf(OffUnavailableError);
    // Another product's record is never used.
    services(async () => answer({}, 429), async () => answer({ hits: [hit] }));
    await expect(lookupBarcode("5941234567890")).rejects.toBeInstanceOf(OffUnavailableError);
    services(async () => answer({}, 429), async () => Promise.reject(new TypeError("fetch failed")));
    await expect(lookupBarcode("5941234567890")).rejects.toBeInstanceOf(OffUnavailableError);
  });

  it("falls back to the Romanian / English / generic product name", async () => {
    const product = {
      product_name: "",
      product_name_ro: "Biscuiti",
      nutriments: { "energy-kcal_100g": 450, proteins_100g: 7, carbohydrates_100g: 68, fat_100g: 16 },
      quantity: "250 g",
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ status: 1, product }) }));
    const found = await lookupBarcode("5941234567890");
    expect(found?.result.name).toBe("Biscuiti");
    expect(found?.unit).toBe("g");
  });
});
