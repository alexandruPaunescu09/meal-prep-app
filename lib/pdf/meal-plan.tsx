import React from "react";
import {
  Document,
  Page,
  Text,
  View,
  StyleSheet,
} from "@react-pdf/renderer";
import { NUTRITION_DISCLAIMER } from "@/lib/nutrition/disclaimer";
import { calculateWeek, resolveTargets } from "@/lib/calculations/meal-plan";
import { calculateRecipe } from "@/lib/calculations/recipe";
import { nutritionGrams } from "@/lib/calculations/piece-weight";
import { seasonedWithText, splitLines } from "@/lib/recipes/seasonings";
import { percentSplit } from "@/lib/portal/progress-stats";
import {
  addDays,
  formatDecimal,
  formatQuantity,
  formatShortDate,
  formatWeekRange,
  WEEKDAYS_LONG,
} from "@/lib/format";
import type { Client, MealPlan } from "@/lib/supabase/types";

// ------------------------------------------------------------------ text

const PDF_CHAR_MAP: Record<string, string> = {
  ă: "a", Ă: "A", â: "a", Â: "A", î: "i", Î: "I",
  ș: "s", Ș: "S", ş: "s", Ş: "S", ț: "t", Ț: "T", ţ: "t", Ţ: "T",
  "≥": ">=", "≤": "<=", "→": "->", "×": "x",
};

/** The built-in Helvetica is WinAnsi only: swap the characters it cannot draw. */
export function pdfSafeText(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[ăĂâÂîÎșȘşŞțȚţŢ≥≤→×]/g, (ch) => PDF_CHAR_MAP[ch] ?? ch);
}

// ------------------------------------------------------------------ data
// PRIVACY: this data ends up in a customer's PDF. Never add prices, costs,
// markup, admin recipe notes or cooking instructions.

export interface PDFNutrition {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  sat_fat: number;
  salt: number;
}

export interface PDFTargets {
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: { min: number; max: number } | null;
}

export interface PDFMealEntry {
  kind: "recipe" | "ingredient";
  title: string;
  quantityLabel: string;
  customerDescription?: string | null;
  ingredients?: { name: string; quantityLabel: string }[];
  /** "Seasoned with: a, b" (names only), null without seasonings. */
  seasonedWith?: string | null;
  nutrition: PDFNutrition;
}

export interface PDFDayData {
  label: string;
  dateLabel: string;
  meals: { mealType: string; entries: PDFMealEntry[] }[];
  totals: PDFNutrition;
}

export interface MealPlanPDFData {
  planName: string;
  clientName: string | null;
  weekStart: string;
  weekRangeLabel: string;
  activeDaysCount: number;
  averageDaily: PDFNutrition;
  targets: PDFTargets;
  days: PDFDayData[];
}

type PDFPlanInput = Pick<
  MealPlan,
  "name" | "week_start" | "calorie_target" | "protein_per_kg" | "fat_per_kg"
> & {
  client?: Pick<Client, "name" | "weight_kg" | "target_weight_kg"> | null;
};

type PDFEntryInput = Parameters<typeof calculateWeek>[0][number];

const MEALS = [
  { type: "breakfast", label: "Breakfast" },
  { type: "lunch", label: "Lunch" },
  { type: "dinner", label: "Dinner" },
  { type: "snack", label: "Snack" },
] as const;

/** Copies only the eight nutrition numbers (day totals also carry cost fields). */
function pickNutrition(n: PDFNutrition, multiplier = 1): PDFNutrition {
  return {
    calories: n.calories * multiplier,
    protein: n.protein * multiplier,
    carbs: n.carbs * multiplier,
    fat: n.fat * multiplier,
    fiber: n.fiber * multiplier,
    sugar: n.sugar * multiplier,
    sat_fat: n.sat_fat * multiplier,
    salt: n.salt * multiplier,
  };
}

function buildEntry(entry: PDFEntryInput): PDFMealEntry {
  const recipe = entry.recipe;
  if (recipe) {
    const items = recipe.recipe_ingredients.filter((ri) => ri.ingredient);
    const calc = calculateRecipe(
      items.map((ri) => ({ ingredient: ri.ingredient!, quantity: ri.quantity })),
      recipe.portions
    );
    const recipePortions = Math.max(recipe.portions, 1);
    return {
      kind: "recipe",
      title: recipe.name,
      quantityLabel:
        entry.portions === 1 ? "1 portion" : `x${formatDecimal(entry.portions)} portions`,
      customerDescription: recipe.customer_description?.trim() || null,
      // Seasonings are listed by name only, but still count towards nutrition above.
      ingredients: splitLines(items).main.map((ri) => ({
        name: ri.ingredient!.name,
        quantityLabel: `${formatQuantity((ri.quantity * entry.portions) / recipePortions)} ${ri.ingredient!.unit ?? "g"}`,
      })),
      seasonedWith: seasonedWithText(items),
      nutrition: pickNutrition(calc.perPortion, entry.portions),
    };
  }

  const ing = entry.ingredient;
  const qty = (entry.quantity ?? 0) * entry.portions;
  const factor = nutritionGrams(ing ?? {}, qty) / 100;
  return {
    kind: "ingredient",
    title: ing?.name ?? "Unknown",
    quantityLabel: `${formatQuantity(qty)} ${ing?.unit ?? "g"}`,
    nutrition: {
      calories: (ing?.calories ?? 0) * factor,
      protein: (ing?.protein ?? 0) * factor,
      carbs: (ing?.carbs ?? 0) * factor,
      fat: (ing?.fat ?? 0) * factor,
      fiber: (ing?.fiber ?? 0) * factor,
      sugar: (ing?.sugar ?? 0) * factor,
      sat_fat: (ing?.sat_fat ?? 0) * factor,
      salt: (ing?.salt ?? 0) * factor,
    },
  };
}

export function buildMealPlanPDFData(
  plan: PDFPlanInput,
  entries: PDFEntryInput[]
): MealPlanPDFData {
  const week = calculateWeek(entries, 1);
  const targets = resolveTargets(plan, plan.client);

  const days: PDFDayData[] = WEEKDAYS_LONG.map((label, index) => {
    const day = index + 1;
    const dayEntries = entries.filter((e) => e.day_of_week === day);
    return {
      label,
      dateLabel: formatShortDate(addDays(plan.week_start, index)),
      meals: MEALS.map((meal) => ({
        mealType: meal.label,
        entries: dayEntries.filter((e) => e.meal_type === meal.type).map(buildEntry),
      })),
      totals: pickNutrition(week.days[day]),
    };
  });

  return {
    planName: plan.name,
    clientName: plan.client?.name ?? null,
    weekStart: plan.week_start,
    weekRangeLabel: formatWeekRange(plan.week_start),
    activeDaysCount: days.filter((d) => d.meals.some((m) => m.entries.length > 0)).length,
    averageDaily: pickNutrition(week.averageDaily),
    targets: {
      calories: targets.calories,
      protein: targets.protein,
      carbs: targets.carbs,
      fat: targets.fat,
      fiber: targets.fiber,
    },
    days,
  };
}

// ------------------------------------------------------------------ layout

const COLOR = {
  brand: "#047857",
  ink: "#1C1917",
  body: "#57534E",
  muted: "#78716C",
  border: "#E7E5E4",
  hairline: "#F5F5F4",
  canvas: "#FAF9F6",
  protein: "#BE123C",
  carbs: "#B45309",
  fat: "#0369A1",
};

const MEAL_DOT: Record<string, string> = {
  Breakfast: "#F59E0B",
  Lunch: "#047857",
  Dinner: "#0EA5E9",
  Snack: "#E11D48",
};

const bold = "Helvetica-Bold";

const styles = StyleSheet.create({
  page: {
    paddingTop: 32,
    paddingBottom: 48,
    paddingHorizontal: 32,
    fontFamily: "Helvetica",
    fontSize: 9,
    color: COLOR.ink,
    backgroundColor: "#FFFFFF",
  },

  banner: {
    backgroundColor: COLOR.brand,
    borderRadius: 10,
    paddingVertical: 15,
    paddingHorizontal: 18,
    marginBottom: 12,
  },
  eyebrow: { fontSize: 7, fontFamily: bold, color: "#A7F3D0", letterSpacing: 1 },
  planTitle: { fontSize: 17, fontFamily: bold, color: "#FFFFFF", marginTop: 3 },
  bannerMeta: { fontSize: 9, color: "#ECFDF5", marginTop: 4 },

  kpiSection: { marginBottom: 14 },
  kpiRow: { flexDirection: "row", gap: 8 },
  kpiCard: {
    flex: 1,
    backgroundColor: COLOR.canvas,
    borderWidth: 1,
    borderColor: COLOR.border,
    borderRadius: 8,
    padding: 9,
  },
  kpiLabel: { fontSize: 6.5, fontFamily: bold, color: COLOR.muted },
  kpiValue: { fontSize: 12, fontFamily: bold, marginTop: 3 },
  kpiNote: { fontSize: 7, color: COLOR.muted, marginTop: 2 },
  splitBar: {
    flexDirection: "row",
    height: 5,
    borderRadius: 3,
    overflow: "hidden",
    marginTop: 7,
  },
  splitLegend: { fontSize: 7, color: COLOR.body, marginTop: 3 },

  daySection: { marginBottom: 12 },
  dayHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: COLOR.canvas,
    borderWidth: 1,
    borderColor: COLOR.border,
    borderRadius: 7,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 4,
  },
  dayLabel: { fontSize: 10.5, fontFamily: bold, color: COLOR.ink },
  dayDate: { fontSize: 8, fontFamily: "Helvetica", color: COLOR.muted },
  dayTotals: { flexDirection: "row", alignItems: "center", gap: 6 },
  dayKcal: { fontSize: 8.5, fontFamily: bold },
  deviation: {
    fontSize: 7,
    fontFamily: bold,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  dayMacro: { fontSize: 7.5, fontFamily: bold },

  entryRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: COLOR.hairline,
    paddingVertical: 5,
    paddingHorizontal: 6,
  },
  slot: {
    width: 68,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 4,
    paddingTop: 2,
  },
  slotDot: { width: 5, height: 5, borderRadius: 2.5, marginTop: 1 },
  slotLabel: { fontSize: 7, fontFamily: bold, color: COLOR.body },
  entryBody: { flex: 1 },
  titleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
  },
  entryTitle: { flex: 1, fontSize: 9, fontFamily: bold, color: COLOR.ink },
  quantityPill: {
    fontSize: 7.5,
    fontFamily: bold,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  description: { fontSize: 7.5, color: COLOR.body, marginTop: 2 },
  ingredientLine: { fontSize: 7, color: COLOR.muted, marginTop: 2 },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 4,
    marginTop: 3,
  },
  pill: { fontSize: 7, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
  secondary: { fontSize: 6.5, color: COLOR.muted },

  footer: {
    position: "absolute",
    bottom: 18,
    left: 32,
    right: 32,
    borderTopWidth: 1,
    borderTopColor: COLOR.border,
    paddingTop: 5,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  disclaimer: { flex: 1, paddingRight: 12, fontSize: 6.5, color: COLOR.muted },
  pageNumber: { fontSize: 7, color: COLOR.muted },
});

const round = (n: number) => Math.round(n);

function targetNote(target: number | null, unit: string, fallback: string): string {
  return target != null && target > 0 ? `Target: ${round(target)} ${unit}` : fallback;
}

function Kpi({ label, value, color, note }: {
  label: string;
  value: string;
  color: string;
  note: string;
}) {
  return (
    <View style={styles.kpiCard}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={[styles.kpiValue, { color }]}>{pdfSafeText(value)}</Text>
      <Text style={styles.kpiNote}>{pdfSafeText(note)}</Text>
    </View>
  );
}

function Summary({ data }: { data: MealPlanPDFData }) {
  const { averageDaily: avg, targets } = data;
  const energy = [avg.protein * 4, avg.carbs * 4, avg.fat * 9];
  const hasSplit = energy[0] + energy[1] + energy[2] > 0;
  const [p, c, f] = percentSplit(energy);
  const fiberRange = targets.fiber
    ? ` (${round(targets.fiber.min)}-${round(targets.fiber.max)} g)`
    : "";

  return (
    <View style={styles.kpiSection}>
      <View style={styles.kpiRow}>
        <Kpi
          label="AVG DAILY ENERGY"
          value={`${round(avg.calories)} kcal`}
          color={COLOR.brand}
          note={targetNote(targets.calories, "kcal", "Daily average")}
        />
        <Kpi
          label="AVG PROTEIN"
          value={`${round(avg.protein)} g`}
          color={COLOR.protein}
          note={targetNote(targets.protein, "g", "Per day")}
        />
        <Kpi
          label="AVG CARBS"
          value={`${round(avg.carbs)} g`}
          color={COLOR.carbs}
          note={targetNote(targets.carbs, "g", "Per day")}
        />
        <Kpi
          label="AVG FAT & FIBER"
          value={`${round(avg.fat)} g fat`}
          color={COLOR.fat}
          note={`Fiber: ${round(avg.fiber)} g${fiberRange}`}
        />
      </View>
      {hasSplit && (
        <View>
          <View style={styles.splitBar}>
            <View style={{ flex: energy[0], backgroundColor: "#E11D48" }} />
            <View style={{ flex: energy[1], backgroundColor: "#F59E0B" }} />
            <View style={{ flex: energy[2], backgroundColor: "#0EA5E9" }} />
          </View>
          <Text style={styles.splitLegend}>
            {`Protein ${p}%  ·  Carbs ${c}%  ·  Fat ${f}%`}
          </Text>
        </View>
      )}
    </View>
  );
}

function DeviationPill({ calories, target }: { calories: number; target: number }) {
  const diff = calories - target;
  const ratio = Math.abs(diff) / target;
  const onTarget = ratio <= 0.1;
  const colors = onTarget
    ? { backgroundColor: "#DCFCE7", color: "#166534" }
    : ratio <= 0.2
      ? { backgroundColor: "#FEF3C7", color: "#92400E" }
      : { backgroundColor: "#FEE2E2", color: "#991B1B" };
  const label = onTarget ? "On target" : `${diff > 0 ? "+" : "-"}${round(Math.abs(diff))} kcal`;
  return <Text style={[styles.deviation, colors]}>{label}</Text>;
}

function EntryRow({ entry, mealType, showSlot }: {
  entry: PDFMealEntry;
  mealType: string;
  showSlot: boolean;
}) {
  const n = entry.nutrition;
  const pills = [
    { text: `${round(n.calories)} kcal`, bg: "#ECFDF5", color: "#065F46" },
    { text: `P ${formatDecimal(n.protein, 1)}g`, bg: "#FFE4E6", color: COLOR.protein },
    { text: `C ${formatDecimal(n.carbs, 1)}g`, bg: "#FEF3C7", color: COLOR.carbs },
    { text: `F ${formatDecimal(n.fat, 1)}g`, bg: "#E0F2FE", color: COLOR.fat },
    { text: `Fiber ${formatDecimal(n.fiber, 1)}g`, bg: COLOR.hairline, color: COLOR.body },
  ];
  const quantityColors =
    entry.kind === "recipe"
      ? { backgroundColor: "#ECFDF5", color: COLOR.brand }
      : { backgroundColor: COLOR.hairline, color: COLOR.body };

  return (
    <View style={styles.entryRow} wrap={false}>
      <View style={styles.slot}>
        {showSlot && (
          <>
            <View style={[styles.slotDot, { backgroundColor: MEAL_DOT[mealType] ?? COLOR.muted }]} />
            <Text style={styles.slotLabel}>{pdfSafeText(mealType.toUpperCase())}</Text>
          </>
        )}
      </View>
      <View style={styles.entryBody}>
        <View style={styles.titleRow}>
          <Text style={styles.entryTitle}>{pdfSafeText(entry.title)}</Text>
          <Text style={[styles.quantityPill, quantityColors]}>
            {pdfSafeText(entry.quantityLabel)}
          </Text>
        </View>
        {entry.customerDescription ? (
          <Text style={styles.description}>{pdfSafeText(entry.customerDescription)}</Text>
        ) : null}
        {entry.ingredients && entry.ingredients.length > 0 ? (
          <Text style={styles.ingredientLine}>
            {pdfSafeText(
              `Ingredients: ${entry.ingredients.map((i) => `${i.name} ${i.quantityLabel}`).join(", ")}`
            )}
          </Text>
        ) : null}
        {entry.seasonedWith ? (
          <Text style={styles.ingredientLine}>{pdfSafeText(entry.seasonedWith)}</Text>
        ) : null}
        <View style={styles.pillRow}>
          {pills.map((pill) => (
            <Text key={pill.text} style={[styles.pill, { backgroundColor: pill.bg, color: pill.color }]}>
              {pill.text}
            </Text>
          ))}
          <Text style={styles.secondary}>
            {`Sugar ${formatDecimal(n.sugar, 1)}g · Sat fat ${formatDecimal(n.sat_fat, 1)}g · Salt ${formatDecimal(n.salt, 2)}g`}
          </Text>
        </View>
      </View>
    </View>
  );
}

function DaySection({ day, target }: { day: PDFDayData; target: number | null }) {
  const t = day.totals;
  const rows = day.meals.flatMap((meal) =>
    meal.entries.map((entry, index) => (
      <EntryRow
        key={`${meal.mealType}-${index}`}
        entry={entry}
        mealType={meal.mealType}
        showSlot={index === 0}
      />
    ))
  );
  return (
    <View style={styles.daySection}>
      {/* Keep the day header on the same page as its first entry. */}
      <View wrap={false}>
        <View style={styles.dayHeader}>
          <Text style={styles.dayLabel}>
            {pdfSafeText(day.label)}
            <Text style={styles.dayDate}>{pdfSafeText(`  ${day.dateLabel}`)}</Text>
          </Text>
          <View style={styles.dayTotals}>
            <Text style={styles.dayKcal}>{`${round(t.calories)} kcal`}</Text>
            {target != null && target > 0 ? (
              <DeviationPill calories={t.calories} target={target} />
            ) : null}
            <Text style={[styles.dayMacro, { color: COLOR.protein }]}>{`P ${round(t.protein)}g`}</Text>
            <Text style={[styles.dayMacro, { color: COLOR.carbs }]}>{`C ${round(t.carbs)}g`}</Text>
            <Text style={[styles.dayMacro, { color: COLOR.fat }]}>{`F ${round(t.fat)}g`}</Text>
            <Text style={[styles.dayMacro, { color: COLOR.body }]}>{`Fi ${round(t.fiber)}g`}</Text>
          </View>
        </View>
        {rows[0]}
      </View>
      {rows.slice(1)}
    </View>
  );
}

export function MealPlanDocument({ data }: { data: MealPlanPDFData }) {
  const planned = `${data.activeDaysCount} planned ${data.activeDaysCount === 1 ? "day" : "days"}`;
  const meta = [`Week of ${data.weekRangeLabel}`, data.clientName, planned]
    .filter(Boolean)
    .join(" · ");

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.banner}>
          <Text style={styles.eyebrow}>MEAL PREP · WEEKLY NUTRITION PLAN</Text>
          <Text style={styles.planTitle}>{pdfSafeText(data.planName)}</Text>
          <Text style={styles.bannerMeta}>{pdfSafeText(meta)}</Text>
        </View>

        <Summary data={data} />

        {data.days
          .filter((day) => day.meals.some((m) => m.entries.length > 0))
          .map((day) => (
            <DaySection key={day.label} day={day} target={data.targets.calories} />
          ))}

        <View style={styles.footer} fixed>
          <Text style={styles.disclaimer}>{pdfSafeText(NUTRITION_DISCLAIMER)}</Text>
          <Text
            style={styles.pageNumber}
            render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
          />
        </View>
      </Page>
    </Document>
  );
}
