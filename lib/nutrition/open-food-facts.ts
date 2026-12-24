import { NutritionSearchResult, NutritionData } from "@/lib/supabase/types";
import { computeNCS, isPer100, OFFProductFull } from "./confidence";
import { classifyByCategories } from "./classification";
import { SourceError, fetchWithRetry } from "./http";
import { SourceOutcome, createTtlCache, withSourceCache } from "./search-cache";

const OFF_PRODUCT_URL = "https://world.openfoodfacts.org/api/v2/product";
const OFF_USER_AGENT = "MealPrepApp/1.0 (meal-prep admin app)";

const OFF_FIELDS = [
  "product_name",
  "product_name_ro",
  "product_name_en",
  "generic_name",
  "brands",
  "code",
  "nutriments",
  "lang",
  "countries_tags",
  "nutrition_data_per",
  "completeness",
  "last_modified_t",
  "image_nutrition_url",
  "ingredients_text",
  "categories_tags",
].join(",");

const OFF_BARCODE_FIELDS = [
  OFF_FIELDS,
  "product_quantity",
  "product_quantity_unit",
  "quantity",
  "serving_size",
  "serving_quantity",
  "serving_quantity_unit",
].join(",");

interface OFFProductWithQuantity extends OFFProductFull {
  product_name_ro?: string;
  product_name_en?: string;
  generic_name?: string;
  product_quantity?: number | string;
  product_quantity_unit?: string;
  quantity?: string;
  serving_size?: string;
  serving_quantity?: number | string;
  serving_quantity_unit?: string;
}

export interface BarcodeLookup {
  result: NutritionSearchResult;
  packageSize: { quantity: number; unit: "g" | "ml" } | null;
  /** One serving in g/ml (and the label OFF prints for it), when OFF knows it. */
  serving: { size: number; label: string | null } | null;
  /** Unit the per-100 values refer to, or null when OFF gives no way to tell (never guessed). */
  unit: "g" | "ml" | null;
  perServingOnly: boolean;
}

const CORE_NUTRIENT_KEYS = [
  "energy-kcal_100g",
  "fat_100g",
  "carbohydrates_100g",
  "sugars_100g",
  "proteins_100g",
  "salt_100g",
] as const;

function extractNutrition(nutriments: Record<string, number>): NutritionData {
  return {
    calories: nutriments["energy-kcal_100g"] ?? null,
    protein: nutriments["proteins_100g"] ?? null,
    carbs: nutriments["carbohydrates_100g"] ?? null,
    fat: nutriments["fat_100g"] ?? null,
    fiber: nutriments["fiber_100g"] ?? null,
    sugar: nutriments["sugars_100g"] ?? null,
    sat_fat: nutriments["saturated-fat_100g"] ?? null,
    salt: nutriments["salt_100g"] ?? null,
    micronutrients: extractMicros(nutriments),
  };
}

// Open Food Facts reports every `*_100g` micronutrient in GRAMS (iron_100g 0.012 = 12 mg). Our keys
// carry their unit in the suffix, so convert: g -> mg is x1000, g -> ug is x1e6.
const MICRO_MAP: Record<string, { key: string; factor: number }> = {
  iron_100g: { key: "iron_mg", factor: 1e3 },
  calcium_100g: { key: "calcium_mg", factor: 1e3 },
  potassium_100g: { key: "potassium_mg", factor: 1e3 },
  magnesium_100g: { key: "magnesium_mg", factor: 1e3 },
  zinc_100g: { key: "zinc_mg", factor: 1e3 },
  "vitamin-a_100g": { key: "vitamin_a_ug", factor: 1e6 },
  "vitamin-c_100g": { key: "vitamin_c_mg", factor: 1e3 },
  "vitamin-d_100g": { key: "vitamin_d_ug", factor: 1e6 },
  "vitamin-e_100g": { key: "vitamin_e_mg", factor: 1e3 },
  "vitamin-k_100g": { key: "vitamin_k_ug", factor: 1e6 },
  phosphorus_100g: { key: "phosphorus_mg", factor: 1e3 },
  selenium_100g: { key: "selenium_ug", factor: 1e6 },
  folate_100g: { key: "folate_ug", factor: 1e6 },
};

export function extractMicros(n: Record<string, number>): Record<string, number> {
  const micros: Record<string, number> = {};
  for (const [offKey, { key, factor }] of Object.entries(MICRO_MAP)) {
    const val = Number(n[offKey]);
    if (Number.isFinite(val) && val > 0) {
      // Round away float noise from the multiplication (0.012 * 1000 = 12.000000000000002).
      micros[key] = Math.round(val * factor * 1e6) / 1e6;
    }
  }
  return micros;
}

function completeness(nutrition: NutritionData): number {
  let filled = 0;
  const macros = [
    nutrition.calories,
    nutrition.protein,
    nutrition.carbs,
    nutrition.fat,
  ];
  filled += macros.filter((v) => v !== null).length;
  filled += Object.keys(nutrition.micronutrients).length;
  return filled;
}

function countMissingCore(nutriments: Record<string, number>): number {
  let missing = 0;
  for (const key of CORE_NUTRIENT_KEYS) {
    if (nutriments[key] === undefined || nutriments[key] === null) missing++;
  }
  return missing;
}

/** Primary name, then the Romanian / English / generic names (OFF often fills only one). */
function productName(p: OFFProductFull & { product_name_ro?: string; product_name_en?: string; generic_name?: string }): string {
  for (const n of [p.product_name, p.product_name_ro, p.product_name_en, p.generic_name]) {
    if (n && n.trim()) return n.trim();
  }
  return "";
}

function mapProduct(p: OFFProductFull, nameFallback?: string): NutritionSearchResult {
  const nutrition = extractNutrition(p.nutriments ?? {});
  const ncs = computeNCS(p);
  const category = classifyByCategories(p.categories_tags ?? []);

  return {
    name: productName(p) || nameFallback || "",
    brand: p.brands || null,
    source: "openfoodfacts" as const,
    barcode: p.code || null,
    nutrition,
    completeness: completeness(nutrition),
    confidenceScore: Math.round(ncs * 100) / 100,
    category,
  };
}

// ---- Search (Search-a-licious) -------------------------------------------------------------------
// The legacy cgi/search.pl endpoint answered ~80% of requests with a fast 503, so search uses OFF's
// Search-a-licious API. Its field names differ from the product API: `countries` and `categories` instead of
// `*_tags` (renamed in late 2026: a filter on an unknown field is a 400, an unknown name in `fields` is
// silently ignored), and brands carry a language prefix ("xx:Zuzu").

const OFF_SEARCH_URL = "https://search.openfoodfacts.org/search";
const ROMANIA_TERM = 'countries:"en:romania"';
const MIN_RO_RESULTS = 3;
const SEARCH_PAGE_SIZE = 15;

const OFF_SEARCH_FIELDS = [
  "code",
  "product_name",
  "product_name_ro",
  "product_name_en",
  "generic_name",
  "brands",
  "nutriments",
  "nutrition_data_per",
  "lang",
  "countries",
  "completeness",
  "last_modified_t",
  "categories",
].join(",");

/**
 * Makes user input safe inside a Lucene-style query: every operator/special character becomes a
 * space and the bare boolean words are dropped, so input cannot add clauses, fields or phrases.
 */
export function sanitizeSearchQuery(input: string): string {
  return input
    .replace(/[+\-&|!(){}[\]^"~*?:\\/<>=]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(AND|OR|NOT|TO)$/.test(w))
    .join(" ");
}

interface SearchHit {
  code?: string;
  product_name?: string;
  product_name_ro?: string;
  product_name_en?: string;
  generic_name?: string;
  brands?: string[] | string;
  nutriments?: Record<string, number>;
  nutrition_data_per?: string;
  lang?: string;
  countries?: string[];
  completeness?: number;
  last_modified_t?: number;
  categories?: string[];
  product_quantity?: number | string;
  product_quantity_unit?: string;
  quantity?: string;
  serving_size?: string;
  serving_quantity?: number | string;
  serving_quantity_unit?: string;
}

/** Hit -> the OFFProductFull shape mapProduct / computeNCS already understand. */
export function hitToProduct(h: SearchHit): OFFProductWithQuantity {
  const nutriments: Record<string, number> = { ...(h.nutriments ?? {}) };
  // Some products only carry kJ; derive kcal so they are not rejected as missing a core nutrient.
  if (nutriments["energy-kcal_100g"] === undefined && Number.isFinite(nutriments["energy-kj_100g"])) {
    nutriments["energy-kcal_100g"] = Math.round((nutriments["energy-kj_100g"] / 4.184) * 10) / 10;
  }
  const { brands, countries, categories, ...same } = h;
  return {
    ...same,
    brands: [brands ?? []].flat().map((b) => b.replace(/^[a-z]{2}:/, "")).join(", ") || undefined,
    nutriments,
    countries_tags: countries,
    categories_tags: categories,
    searchIndex: true,
  };
}

function keepProduct(p: OFFProductFull): boolean {
  if (!productName(p) || !p.nutriments) return false;
  if (!isPer100(p.nutrition_data_per)) return false;
  if (countMissingCore(p.nutriments) > 2) return false;
  return true;
}

class QueryError extends SourceError {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function fetchHits(q: string): Promise<NutritionSearchResult[]> {
  const url =
    `${OFF_SEARCH_URL}?q=${encodeURIComponent(q)}` +
    `&page_size=${SEARCH_PAGE_SIZE}&fields=${OFF_SEARCH_FIELDS}`;
  const res = await fetchWithRetry(url, { headers: { "User-Agent": OFF_USER_AGENT } });
  if (!res.ok) throw new QueryError(`Open Food Facts search answered ${res.status}`, res.status);
  const data = await res.json();
  const hits: SearchHit[] = Array.isArray(data?.hits) ? data.hits : [];
  return hits.map(hitToProduct).filter(keepProduct).map((p) => mapProduct(p));
}

function mergeByBarcode(
  first: NutritionSearchResult[],
  second: NutritionSearchResult[]
): NutritionSearchResult[] {
  const seen = new Set(first.map((r) => r.barcode).filter(Boolean));
  return [...first, ...second.filter((r) => !r.barcode || !seen.has(r.barcode))];
}

/**
 * Romania first; when that yields fewer than 3 usable products, one more query without the country
 * term is merged in (de-duplicated by barcode). A failing fallback returns the Romania results flagged
 * `complete: false` (shown, never cached). So does a refused Romania filter (400: the index renamed the field),
 * with the global results. Throws SourceError when nothing could be searched.
 */
export async function searchOffUncached(query: string): Promise<SourceOutcome<NutritionSearchResult>> {
  const clean = sanitizeSearchQuery(query);
  if (!clean) return { results: [], complete: true };

  let ro: NutritionSearchResult[];
  try {
    ro = await fetchHits(`${clean} ${ROMANIA_TERM}`);
  } catch (e) {
    if (!(e instanceof QueryError) || e.status !== 400) throw e;
    console.error("OFF search refused the Romania filter; searching without it:", e.message);
    return { results: await fetchHits(clean), complete: false };
  }
  if (ro.length >= MIN_RO_RESULTS) return { results: ro, complete: true };

  try {
    const global = await fetchHits(clean);
    return { results: mergeByBarcode(ro, global), complete: true };
  } catch {
    return { results: ro, complete: false };
  }
}

export const offSearchCache = createTtlCache<NutritionSearchResult[]>();
export const searchOpenFoodFacts = withSourceCache("off", offSearchCache, searchOffUncached);

function toBaseUnit(
  value: number,
  rawUnit: string
): { quantity: number; unit: "g" | "ml" } | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const u = rawUnit.trim().toLowerCase();
  switch (u) {
    case "g":
      return { quantity: value, unit: "g" };
    case "kg":
      return { quantity: value * 1000, unit: "g" };
    case "ml":
      return { quantity: value, unit: "ml" };
    case "cl":
      return { quantity: value * 10, unit: "ml" };
    case "l":
      return { quantity: value * 1000, unit: "ml" };
    default:
      return null;
  }
}

function parsePackageSize(
  p: OFFProductWithQuantity
): { quantity: number; unit: "g" | "ml" } | null {
  const qty = Number(p.product_quantity);
  if (p.product_quantity !== undefined && p.product_quantity !== "" && p.product_quantity_unit) {
    const parsed = toBaseUnit(qty, p.product_quantity_unit);
    if (parsed) return parsed;
  }
  if (p.quantity) {
    const m = p.quantity.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)(?![a-z])/i);
    if (m) return toBaseUnit(parseFloat(m[1].replace(",", ".")), m[2]);
  }
  return null;
}

const MAX_SERVING = 2000;

/** One serving as g/ml. Prefers OFF's numeric `serving_quantity`, else parses the "30 g" label. */
export function parseServing(
  p: Pick<OFFProductWithQuantity, "serving_size" | "serving_quantity" | "serving_quantity_unit">
): { size: number; unit: "g" | "ml" | null; label: string | null } | null {
  const label = p.serving_size?.trim().slice(0, 60) || null;
  const qty = Number(p.serving_quantity);
  if (p.serving_quantity !== undefined && p.serving_quantity !== "" && qty > 0 && qty <= MAX_SERVING) {
    const unit = p.serving_quantity_unit?.trim().toLowerCase();
    return { size: qty, unit: unit === "ml" ? "ml" : unit === "g" ? "g" : null, label };
  }
  const m = label?.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)(?![a-z])/i);
  if (m) {
    const parsed = toBaseUnit(parseFloat(m[1].replace(",", ".")), m[2]);
    if (parsed && parsed.quantity <= MAX_SERVING) {
      return { size: parsed.quantity, unit: parsed.unit, label };
    }
  }
  return null;
}

const LIQUID_CATEGORY = /^en:(beverages?|drinks?|waters?|juices?|sodas?|milks?|plant-based-milks?|dairy-drinks?|beers?|wines?|spirits|liqueurs?|energy-drinks?|teas?-based-beverages?)$/;

/** Only foods that are never sold or labelled by volume: no sauces, oils, ice cream, soups or generic groups. */
const SOLID_CATEGORY = /^en:(breads|flours|breakfast-cereals|pastas|rices|biscuits-and-cakes|chocolates|confectioneries|salty-snacks|nuts|seeds|legumes|jams|honeys|cheeses|meats|meats-and-their-products|fishes-and-their-products)$/;

/**
 * The unit the per-100 values refer to, when the label basis itself does not say ("100ml"). Explicit package /
 * serving units win; otherwise liquid categories mean ml and always-solid ones g. With no evidence we return null
 * instead of assuming grams (a drink stored as grams would log the wrong amount), and the caller treats the
 * product as incomplete.
 */
export function inferUnit(
  packageUnit: "g" | "ml" | null | undefined,
  servingUnit: "g" | "ml" | null | undefined,
  categories: string[] | undefined
): "g" | "ml" | null {
  if (packageUnit) return packageUnit;
  if (servingUnit) return servingUnit;
  if ((categories ?? []).some((c) => LIQUID_CATEGORY.test(c))) return "ml";
  if ((categories ?? []).some((c) => SOLID_CATEGORY.test(c))) return "g";
  return null;
}

/** Thrown when Open Food Facts could not answer (rate limit, outage), as opposed to "no such product". */
export class OffUnavailableError extends Error {}

async function fetchOff(url: string, timeoutMs: number): Promise<Response> {
  try {
    return await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { "User-Agent": OFF_USER_AGENT } });
  } catch (e) {
    throw new OffUnavailableError(`Open Food Facts did not answer: ${e instanceof Error ? e.message : e}`);
  }
}

/** The product service, always up to date. Null = no such product. */
async function fetchProduct(code: string): Promise<OFFProductWithQuantity | null> {
  const res = await fetchOff(`${OFF_PRODUCT_URL}/${encodeURIComponent(code)}?fields=${OFF_BARCODE_FIELDS}`, 5000);
  if (res.status === 404) return null;
  if (!res.ok) throw new OffUnavailableError(`Open Food Facts answered ${res.status}`);
  const data = await res.json();
  return data.status === 1 && data.product ? data.product : null;
}

/**
 * The same product from the search index, for when the product service refuses: it allows 15 requests a minute per
 * IP address, and on Vercel we may share ours with other apps. The index can be days behind, so no hit means
 * "could not check", never "no such product".
 */
async function fetchProductFromIndex(code: string): Promise<OFFProductWithQuantity> {
  const gtin = code.length === 12 ? `0${code}` : code;
  const fields = `${OFF_SEARCH_FIELDS},product_quantity,product_quantity_unit,quantity,serving_size,serving_quantity,serving_quantity_unit`;
  const res = await fetchOff(`${OFF_SEARCH_URL}?q=${encodeURIComponent(`code:"${gtin}"`)}&page_size=1&fields=${fields}`, 4000);
  if (!res.ok) throw new OffUnavailableError(`Open Food Facts search answered ${res.status}`);
  const hits: SearchHit[] = (await res.json())?.hits ?? [];
  const hit = hits.find((h) => h.code === gtin);
  if (!hit) throw new OffUnavailableError("Open Food Facts search does not list this barcode");
  return hitToProduct(hit);
}

/** Null = no such product. Throws `OffUnavailableError` when neither service could answer. */
export async function lookupBarcode(code: string): Promise<BarcodeLookup | null> {
  let p: OFFProductWithQuantity | null;
  try {
    p = await fetchProduct(code);
  } catch (e) {
    if (!(e instanceof OffUnavailableError)) throw e;
    console.warn(`${e.message}; asking its search index`);
    p = await fetchProductFromIndex(code);
  }
  if (!p) return null;

  const result = mapProduct({ ...p, code });
  result.brand = p.brands?.split(",")[0]?.trim() || null;

  const perServingOnly = !isPer100(p.nutrition_data_per) || p.nutriments?.["energy-kcal_100g"] === undefined;

  const packageSize = parsePackageSize(p);
  const serving = parseServing(p);
  // Only "100ml" is evidence: OFF also files many older drinks as "100g".
  const unit = p.nutrition_data_per === "100ml" ? "ml" : inferUnit(packageSize?.unit, serving?.unit, p.categories_tags);
  const servingFits = serving && (!serving.unit || !unit || serving.unit === unit);
  return {
    result,
    packageSize,
    serving: servingFits ? { size: serving.size, label: serving.label } : null,
    unit,
    perServingOnly,
  };
}
