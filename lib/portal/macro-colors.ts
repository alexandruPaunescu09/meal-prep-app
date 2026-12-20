/** One colour per macro, shared by the day summary and the meal detail sheet. */
export const MACRO_BG = {
  protein: "bg-rose-600",
  carbs: "bg-amber-500",
  fat: "bg-sky-500",
} as const;

/** Soft track (unfilled) colour per macro. */
export const MACRO_TRACK = {
  protein: "bg-rose-100",
  carbs: "bg-amber-100",
  fat: "bg-sky-100",
} as const;

/** Text colour per macro. */
export const MACRO_TEXT = {
  protein: "text-rose-700",
  carbs: "text-amber-700",
  fat: "text-sky-700",
} as const;
