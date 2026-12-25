type DocumentWithVT = Document & {
  startViewTransition?: (opts: { update: () => void; types?: string[] }) => {
    finished?: Promise<void>;
  };
};

/**
 * Progressive-enhancement directional transition for portal day switches.
 * Falls back immediately when View Transitions or reduced-motion apply.
 */
export function navigateDayWithTransition(direction: "day-forward" | "day-backward", update: () => void) {
  if (typeof document === "undefined" || typeof window === "undefined") {
    update();
    return;
  }
  const doc = document as DocumentWithVT;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (!doc.startViewTransition || reduced) {
    update();
    return;
  }
  try {
    doc.startViewTransition({ update, types: [direction] }).finished?.catch(() => {});
  } catch {
    update();
  }
}
