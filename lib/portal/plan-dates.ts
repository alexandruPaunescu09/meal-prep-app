import { createClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { CACHE_TAGS } from "@/lib/data/tags";
import { addDaysLocal } from "./entry-helpers";

/** Plan and grid edits both invalidate the mealPlans tag. */
export function getPlanDates(clientId: string, accessToken: string) {
  async function load(): Promise<string[]> {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      accessToken: async () => accessToken,
      global: { fetch: (url, init) => fetch(url, { ...init, cache: "no-store" }) },
    });
    const dates = new Set<string>();
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await db.from("meal_plan_entries")
        .select("day_of_week, plan:meal_plans!inner(week_start, client_id)")
        .eq("plan.client_id", clientId)
        .order("id")
        .range(from, from + pageSize - 1)
        .returns<{ day_of_week: number; plan: { week_start: string } }[]>();
      if (error) throw error;
      for (const row of data) dates.add(addDaysLocal(row.plan.week_start, row.day_of_week - 1));
      if (data.length < pageSize) return [...dates];
    }
  }
  return unstable_cache(load, ["portal-plan-dates", clientId], {
    tags: [CACHE_TAGS.mealPlans], revalidate: 300,
  })();
}
