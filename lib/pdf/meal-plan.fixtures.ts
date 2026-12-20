// Shared fixture for the meal-plan PDF tests. The private values (prices, admin
// notes, steps) are there so the tests can prove they never reach the PDF data.
import type { buildMealPlanPDFData } from "./meal-plan";

type Args = Parameters<typeof buildMealPlanPDFData>;

export const mockPlan = {
  name: "Plan Ștefan",
  week_start: "2026-10-19",
  markup_multiplier: 2.5,
  calorie_target: 2000,
  protein_per_kg: 2,
  fat_per_kg: 1,
  client: { name: "Ștefan Popescu", weight_kg: 70, target_weight_kg: 65 },
} as unknown as Args[0];

const chicken = {
  id: "i1",
  name: "Piept de pui",
  unit: "g",
  piece_weight_g: null,
  package_price: 27.99,
  price_per_unit: 0.02799,
  calories: 120,
  protein: 22,
  carbs: 0,
  fat: 3,
  fiber: 0,
  sugar: 0,
  sat_fat: 1,
  salt: 0.2,
  micronutrients: {},
};

const eggs = {
  id: "i2",
  name: "Oua M",
  unit: "buc",
  piece_weight_g: 55,
  package_price: 12.49,
  price_per_unit: 1.249,
  calories: 143,
  protein: 12.6,
  carbs: 0.7,
  fat: 9.5,
  fiber: 0,
  sugar: 0.4,
  sat_fat: 3.1,
  salt: 0.36,
  micronutrients: {},
};

const paprika = {
  ...chicken,
  id: "i3",
  name: "Boia dulce",
  package_price: 4.5,
  price_per_unit: 0.045,
};

const salt = { ...chicken, id: "i4", name: "Sare de mare", calories: 0, protein: 0, fat: 0, sat_fat: 0, salt: 100 };

export const mockEntries = [
  {
    id: "e1",
    day_of_week: 1,
    meal_type: "lunch",
    portions: 1,
    quantity: null,
    recipe: {
      id: "r1",
      name: "Bowl cu pui",
      portions: 2,
      customer_description: "Fresh grilled bowl",
      notes: "SECRET_ADMIN_NOTE",
      instructions: ["SECRET_STEP_1"],
      recipe_ingredients: [
        { ingredient: chicken, quantity: 300, role: "main", to_taste: false },
        { ingredient: salt, quantity: 0, role: "seasoning", to_taste: true },
        { ingredient: paprika, quantity: 4, role: "seasoning", to_taste: false },
      ],
    },
  },
  {
    id: "e2",
    day_of_week: 2,
    meal_type: "breakfast",
    portions: 1,
    quantity: 2,
    ingredient: eggs,
  },
] as unknown as Args[1];
