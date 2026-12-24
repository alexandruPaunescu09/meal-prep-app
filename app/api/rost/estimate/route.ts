import { NextResponse } from "next/server";
import { ClaudeError } from "@/lib/ai/claude";
import { EstimateRequestSchema, estimateMeal } from "@/lib/rost/estimate";
import { requireOwner } from "@/lib/rost/require-owner";

/**
 * Rost asks for the calories and protein of a meal, from a photo or a sentence. Nothing is stored here:
 * the user checks the suggestion in Rost, and the entry then reaches the diary as a normal quick entry.
 */
export const maxDuration = 90;

// Rost's pages have another origin. The token in the header decides, not a cookie, so any origin may ask.
const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: HEADERS });

/** A stuck client must not run up a bill. Counted per server instance, which is enough for one person. */
const PER_HOUR = 40;
const asked: number[] = [];

export function OPTIONS() {
  return new Response(null, { status: 204, headers: HEADERS });
}

export async function POST(req: Request) {
  const owner = await requireOwner(req);
  if (!owner.ok) return json({ error: owner.status === 401 ? "unauthorized" : "forbidden" }, owner.status);
  const body = EstimateRequestSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return json({ error: "bad_request" }, 400);

  const now = Date.now();
  while (asked.length && now - asked[0] > 3_600_000) asked.shift();
  if (asked.length >= PER_HOUR) return json({ error: "too_many" }, 429);
  asked.push(now);

  try {
    const estimate = await estimateMeal(body.data);
    return estimate ? json({ estimate }) : json({ error: "no_food" }, 422);
  } catch (e) {
    if (e instanceof ClaudeError) return json({ error: "failed", message: e.message }, e.status);
    console.error("rost/estimate failed", e);
    return json({ error: "failed" }, 500);
  }
}
