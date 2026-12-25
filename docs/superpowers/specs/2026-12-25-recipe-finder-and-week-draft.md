# EPIC: Recipe finder and week draft — new recipes, less repetition, faster plans

**Date:** 2026-12-25
**Status:** Draft, waiting for approval. Nothing is built.

## Problem

- **Plans get repetitive.** The recipe catalog grows only when the admin happens to find a recipe and imports it. Nothing helps to look for one.
- **Every plan is filled by hand.** Each day and meal slot is picked from an alphabetical list (`SlotPicker` in `app/(authenticated)/meal-plans/[id]/meal-plan-grid.tsx`), with no hint of calories, cost, or when the client last had that meal.

The idea came from a video of the consumer app NeatEat, which asks a few questions and builds a week of meals. We take two parts of it and keep both for the admin:

1. **Phase 1, recipe finder (built first).** The admin says what is missing ("dinner, about 600 kcal, 40 g protein, no chicken"). Claude searches the web, the existing import reads each page, and the admin sees suggestions with calories, protein and cost from our own catalog.
2. **Phase 2, week draft.** One button fills the empty slots of a plan from our own recipes, near the client's targets, without recent repeats.

## Story tracker

Update this table as stories land, with the branch or PR and the date.

| ID | Story | Size | Depends on | Status |
|---|---|---|---|---|
| **Phase 1** | **Recipe finder** | | | |
| RF-0 | Live test: search quality, cost, time | S | — | Not started |
| RF-1 | Search library + route | M | RF-0 | Not started |
| RF-2 | "Find recipes" tab with checked suggestions | M | RF-1 | Not started |
| RF-3 | Variety hints from recent plans | S | RF-2 | Not started |
| RF-4 | "Not for us" (never suggest again) | S | RF-2 | Not started |
| **Phase 2** | **Week draft** | | | |
| WD-1 | Meal types on recipes | S–M | — | Not started |
| WD-2 | Allergy note on the plan + "never use" list | M | — | Not started |
| WD-3 | Draft engine (pure) | M | WD-1, WD-2 | Not started |
| WD-4 | "Draft this week" screen + atomic save | M | WD-3 | Not started |

Phase 1 is useful without Phase 2. RF-0 to RF-2 are the smallest useful release.

## Product decisions

Defaults. The user can still change any of them.

| Topic | Decision |
|---|---|
| Who | Admin only. Customers see nothing new. |
| Real recipes only | The finder returns pages that exist. Claude never invents a recipe, and never supplies calories, protein or prices. |
| Where numbers come from | Our ingredients and prices, through the existing import. The site's own calories are a labelled fallback. |
| Approval | Nothing is saved until the admin reviews and approves, exactly as in the import today. |
| How many | Up to 8 pages checked per search. The best 5 are shown first, the rest under "Show more". |
| Languages | Romanian and international sites, both by default. |
| Allergies | Few and mild today, so no allergen system: show the client's note on the plan, plus a "never use" ingredient list per client that also covers dislikes. |
| Week draft | Ordinary calculations, no AI. Same input gives the same draft. It only fills empty slots. |
| New recipes in a draft | At most 2 never-served recipes per week by default, so untested meals do not take over a paying customer's week. |

## Current state (verified on `main` at `59092f8`)

**What the finder can reuse**
- `POST /api/recipes/import/parse` accepts `{url}`, writes nothing, and returns a full draft: matched lines, portions, steps, `duplicateOf`. The finder calls it once per suggestion, so no second parser is needed.
- `fetchPage()` already guards against private addresses, redirects, large pages and slow sites. Found links go through it unchanged.
- `initReviewLines`, `lineQuantity`, `lineProblem` (`lib/recipes/import/draft.ts`) and `calculateRecipe` already turn a draft into cost and nutrition in the browser. `/recipes/import` already loads the ingredient catalog.
- `findDuplicateRecipe` and `normalizeSourceKey` detect recipes we already have.
- `check_rate_limit` (service role only) can cap searches with no migration. `lib/rate-limit-key.ts` has `hashKey`.

**What needs care**
- **`callStructured` (`lib/ai/claude.ts`) joins ALL text blocks before parsing JSON.** With web search, Claude can write text around a search, and the docs say to read the JSON from the LAST text block. Joined text would be reported as "malformed".
- `callStructured` has no `tools` option and does not handle the `pause_turn` stop reason, which a long search turn can return.
- `createClaudeClient` uses a 100 s timeout and one retry. A retried search could outlive the route's 120 s limit.
- In `import-client.tsx`, the code that fills the review state from a parse response is inline in `parse()`. It must become a function the finder can call too.
- Recipes have no meal type (dropped in `20250518000000_drop_recipe_category.sql`).
- `clients.allergies`, `restrictions` and `preferences` are free text. The meal-plan grid shows none of them.

**Claude web search (docs read on 2026-12-25)**
- `web_search_20260318` is available on Haiku 5.5 and Sonnet 5.6. The types exist in our SDK version (0.135.0).
- Price: $10 per 1,000 searches plus tokens. A failed search is not billed. Results count as input tokens.
- `max_uses` caps the searches in a turn, `blocked_domains` skips sites, `user_location.country` localises.
- It works with structured output, but the JSON then has no citations, so we show the source link ourselves.
- Search errors arrive inside a normal 200 response (`web_search_tool_result_error`).
- An organisation admin can switch web search off in the Claude Console. The request then fails with a 400.

---

# Phase 1: Recipe finder

## How it works

1. The admin opens **Recipes → Find new recipes** and fills a short form.
2. `POST /api/recipes/find`: Claude searches the web and returns up to 10 links, each with a title and a one-line reason.
3. The browser sends each link to the existing parse route, 3 at a time and 8 at most. Cards fill in as pages finish.
4. The app works out calories, protein, cost and new ingredients per card, then ranks them.
5. **Review** opens the normal import review with that draft already loaded. There is no second parse.

Splitting search from checking keeps each request well inside the 120 s limit, shows results early, and means one bad site costs one card, not the search.

## The form

| Field | Default | Notes |
|---|---|---|
| Meal | Dinner | Breakfast, lunch, dinner, snack |
| Calories per portion | empty | A target, e.g. 600 |
| Protein per portion | empty | A minimum, e.g. 40 g |
| Avoid | empty | Free words as chips, e.g. "chicken", "mushrooms" |
| Anything else | empty | Max 200 characters, e.g. "good for reheating", "air fryer" |
| Sites | Both | Romanian, international, both |

## What a card shows

- Name, site, link to the source, Claude's one-line reason.
- Calories and protein per portion, and **protein at the target calories**. The import can already scale a recipe, so 900 kcal is not a problem in itself; too little protein for its calories is.
- Cost per portion through `formatCost` ("≥ 9,40 lei · 2 without a price").
- "8 of 10 ingredients in your catalog · 2 new: tahini, bulgur".
- Badges: "Already in your recipes", "Contains chicken" (an avoided word), "Portions not stated", "Partly estimated".
- Actions: **Review**, **Not for us** (RF-4).

When some main ingredients are not matched or have no nutrition, our calories would be too low. The card then shows the site's own figure as "Site says 540 kcal", or "Not enough data". It never shows a partial total as if it were complete.

## Stories

### RF-0: Live test (S)

A throwaway script, not merged. It needs an Anthropic API key, so it runs where one is available. **It spends real money: agree the budget first (about $3 is enough).**

- 6 realistic requests (Romanian and English, breakfast to dinner, high protein, one very narrow) on `claude-haiku-5-5` and `claude-sonnet-5-6`.
- Record per request: links returned, how many our parser reads, how many fit the request, searches used, tokens, cost, seconds.
- Confirm that `user_location.country = "RO"` is accepted. The API answers 400 for unsupported countries. If refused, leave it out.

**Acceptance**
- [ ] Results table added to this spec, and the default model chosen from it.
- [ ] **Go / no-go:** at least 3 usable suggestions in 5 of the 6 requests. Otherwise stop and rethink before building RF-1.

### RF-1: Search library + route (M)

**`lib/ai/claude.ts`**
- `callStructured` gains optional `tools`, `maxRetries` and `timeoutMs`.
- With tools it parses the last text block only, and resumes `pause_turn` by sending the assistant message back unchanged, at most 3 times.
- Without tools nothing changes for receipts and recipe import (existing tests stay green).
- It returns the search result links and the search count to the caller.

**`lib/recipes/find/`** (server-only except the pure files)
- `wish.ts` (pure): zod schema for the form, with limits.
- `prompt.ts` (pure): builds the request. The rules it states: real pages with one full recipe each, no list or category pages, no videos, different dishes from each other, none of the avoided words.
- `candidates.ts` (pure): keeps a link only when it
  - is http(s) and **appears in the actual search results**, so an invented link is dropped
  - is not on a blocked site
  - is not a repeat, or a recipe we already have by link (`normalizeSourceKey`)
- `sites.ts`: blocked sites. Start with those the 2026-10-30 research found refusing our fetcher (budgetbytes, allrecipes, simplyrecipes, seriouseats, cookieandkate, skinnytaste) plus YouTube, TikTok, Instagram, Facebook and Pinterest.

**`POST /api/recipes/find`** (`requireAdmin()`, `maxDuration` 120)
- Body: the form. Response: `{ candidates: { url, title, site, reason }[], searches, model }`.
- Tool: `web_search_20260318`, `max_uses: 4`, `allowed_callers: ["direct"]`. Direct calls keep the search results in the response, which the link check needs, and make `max_uses` hold across a resumed turn.
- Limit: 20 searches per admin per 24 h through `check_rate_limit` (bucket `recipe-find`, hashed user id), counted before the call. Over the limit: 429 with a friendly message.
- Model: env `RECIPE_FINDER_MODEL`, default from RF-0.
- Writes nothing except the rate-limit hit. Logs searches, tokens and duration, never the form text.

**Privacy.** Search words leave our systems. The route sends only the form and recipe names. It never sends client names, notes, allergies or weights.

**Untrusted text.** Web pages can contain instructions aimed at the model. The model here has no tool except search, its output is limited to links and short text, the text is rendered as plain text, and links are opened only through `fetchPage()`.

**Acceptance**
- [ ] Non-admin gets 401/403. Invalid form 400. Limit reached 429.
- [ ] A link that was not in the search results never reaches the browser (unit test).
- [ ] Text before the final JSON does not break parsing (unit test). A paused turn resumes, and gives up after 3.
- [ ] Web search disabled in the Console, a search error, and zero results each give their own clear message.
- [ ] Receipt import and recipe import tests unchanged and green.

### RF-2: "Find recipes" tab (M)

- New tab on `/recipes/import`, in its own component `find-recipes.tsx` (`import-client.tsx` is already 1,191 lines). A **Find new recipes** button on the Recipes page opens `/recipes/import?find=1`.
- Extract `openDraft(response)` from `parse()`. URL import and the finder both use it.
- `lib/recipes/find/evaluate.ts` (pure): draft + catalog + form → the card's numbers, badges and rank. Rank order: usable data, then protein at the target calories, then calories close to the target, then fewer new ingredients, then cost. Recipes we already have and recipes with an avoided word go last, never hidden.
- Avoided words are checked in code against ingredient names (lowercase, no diacritics), not left to the model. This is a text check: "chicken" does not find "pui". The form says so, and Claude is asked to avoid both languages.
- Results stay in `sessionStorage` per admin (24 h, size-capped, cleared on sign-out, same pattern as `lib/recipes/import/session.ts`). After saving one recipe the admin can come back to the others, and the saved one is marked "Added".
- A page that cannot be read becomes a small grey row ("Couldn't read this page") with its link.
- Closing the tab or starting a new search aborts the checks still running.

**Acceptance**
- [ ] Search → cards appear one by one → Review → Approve saves through `save_imported_recipe`, with source link and aliases.
- [ ] Review opens at once, with no second parse request.
- [ ] A recipe with an unmatched main ingredient never shows a complete-looking calorie total (unit test).
- [ ] 900 kcal with 60 g protein ranks above 600 kcal with 20 g when the request is 600 kcal and 40 g (unit test).
- [ ] An import review in progress is never overwritten by the finder.
- [ ] Works at 375 px and with the keyboard. Progress is announced ("4 of 8 checked").

### RF-3: Variety hints (S)

- `getRecentVariety()` in `lib/data/`: meals planned in the last 4 weeks across all plans → times planned per recipe and per main ingredient in the `protein` category.
- Above the form: "Last 4 weeks: chicken breast in 14 meals, beef in 6". One tap adds an ingredient to Avoid. Nothing is added by itself.
- The route adds our existing recipe names (max 200, most recently planned first) to the request, so Claude looks for different dishes.

**Acceptance**
- [ ] Counts match a hand-counted fixture (unit test). No plans → no hint row.
- [ ] Only recipe names are sent, no client data (unit test on the built request).

### RF-4: "Not for us" (S)

Without this, the same suggestions come back every week.

- Migration: `recipe_find_dismissals` (`source_key` TEXT PRIMARY KEY from `normalizeSourceKey`, `url`, `title`, `created_at`). RLS: admin ALL, nobody else.
- "Not for us" hides the card, with Undo in the toast. The route drops dismissed links.
- pgTAP: admin allowed, customer and anon denied.

**Acceptance**
- [ ] A dismissed link does not return in a later search. Undo restores it.

## Cost per search (estimate, to be replaced by RF-0)

Assumes 4 searches, 150,000 input and 2,000 output tokens for the search step (a guess), and 8 pages checked at the import epic's estimate of $0.002 each.

| | Haiku 5.5 | Sonnet 5.6 |
|---|---|---|
| 4 web searches | $0.04 | $0.04 |
| Search tokens | $0.016 | $0.32 |
| 8 pages checked (always `RECIPE_PARSER_MODEL`, Haiku) | $0.016 | $0.016 |
| **Total** | **about $0.07** | **about $0.38** |

At 5 searches a week that is about $1.50 a month on Haiku, or $8 on Sonnet. Haiku costs five times more per token when a single prompt passes 100,000 tokens, so RF-0 must check the prompt size. The limit of 20 a day caps a bad day at roughly $1.50 on Haiku.

## Risks

| Risk | Answer |
|---|---|
| Few Romanian results, or poor ones | RF-0 decides before anything is built. A preferred-sites list is the fallback. |
| Sites block our fetcher | Blocked list, grey row, and the existing paste and screenshot import. |
| Wrong ingredient match gives wrong calories | "Partly estimated" badge, and the normal review before saving. |
| Copyright | Same rule as the import: ingredient facts, steps in own words, source link kept, no photos copied. |
| Suggestions look good on paper, taste bad | Nothing in software fixes this. Cook it once before selling it. Phase 2 limits never-served recipes. |

---

# Phase 2: Week draft

Less detailed on purpose. Review it again when Phase 1 is in use.

### WD-1: Meal types on recipes (S–M)

- `recipes.meal_types meal_type[] NOT NULL DEFAULT '{}'`. Empty means "not set", and the draft skips it.
- `save_recipe` writes it. **Same trap as RI-0b and SE-0:** a caller that does not send it would wipe it. Update all three callers (`recipe-form.tsx`, the clone in `recipes-client.tsx`, `buildSavePayload`) and the types, so `tsc` catches a missed one.
- Chips in the recipe form and the import review. A recipe from the finder starts with the meal that was searched for.
- Recipes list: filter "No meal type" and a bulk way to set it, because the existing recipes need it once.

### WD-2: Allergy note + "never use" list (M)

- The meal-plan screen shows the client's allergies and restrictions at the top. This part is small and can ship on its own at any time.
- `client_avoided_ingredients` (`client_id`, `ingredient_id`, PK on both, both CASCADE). RLS: admin ALL, no customer access. pgTAP.
- Picker on the client form, multi-select, because "chicken" is several ingredients in the catalog.
- `SlotPicker` marks conflicting recipes and ingredients ("Contains Ciuperci") and asks before adding one. Existing entries that conflict get a badge.
- The list matches catalog ingredients only. It does not read "may contain" labels, so it is a helper and not an allergy guarantee. The client form says so.

### WD-3: Draft engine (M)

Pure `lib/planning/draft-week.ts`, unit-tested, no AI, no database.

**In:** empty slots, recipes with nutrition, cost, meal types and rating, the client's targets (`resolveTargets`) and "never use" list, recent history, what other clients have that week, options.

**Must hold**
- Only empty slots. Only recipes with that meal type. Nothing on the "never use" list.
- Never the same recipe twice in one day.
- At most 2 never-served recipes per week (option).

**Tries for**
- Daily calories and protein near the target. The admin says which meals the plan covers, because a plan with only lunch and dinner must not aim for the full day.
- Portions between 0.5 and 2, in steps of 0.25.
- No recipe this client had in the last 3 weeks. A different main protein from the day before.
- Recipes other clients already have in the same cook batch (Mon–Tue, Wed–Thu, Fri–Sat), so there is less to cook.
- Better-rated recipes. Fewer of those rated under 3 by two or more reviews.
- An optional food cost limit for the week. Recipes with missing prices count as "at least" and are marked.

**Out:** entries, totals per day, and plain reasons for what it could not do ("Only 2 breakfasts available, so they repeat"). A "Try another" click changes a seed. The same seed gives the same draft.

### WD-4: "Draft this week" screen (M)

- Button on the meal-plan page → options (meals covered, days Mon–Sat by default, cost limit, new recipes allowed) → preview by day with calories, protein and cost against targets.
- **Swap** on any meal offers the next 5 best. Remove leaves the slot empty.
- Nothing is saved until **Add to plan**. A new RPC `add_plan_entries(p_plan_id, p_entries)` (house pattern: `SECURITY INVOKER`, `is_admin()`, revoked from PUBLIC) inserts all of them or none, and skips a slot filled in the meantime.
- When recipes run short: "Find 3 more breakfasts" opens the finder with the form filled in. This is where the two phases meet.

---

## Suggested order

1. RF-0, then decide.
2. RF-1 → RF-2: first release.
3. RF-3 and RF-4, in either order.
4. The allergy note part of WD-2, whenever convenient.
5. Phase 2: WD-1 and WD-2 together, then WD-3, then WD-4.

Every story: update `CLAUDE.md` (changelog, routes, env vars) and the tracker above, test migrations on the local database first, and run lint, `tsc`, unit and pgTAP tests.

## Not included

- Customers choosing between meals. Worth doing later, on top of WD-3's "next best" list.
- Tracking what is in the pantry, supermarket prices or offers, kitchen appliances, household size.
- Recipe photos.
- Automatic weekly searches. First see how often the button gets used.

## Open questions

1. **Steps in Romanian?** Today the import keeps the language of the source, so an English recipe gets English steps. Default: leave it.
2. **Preferred sites?** If there are 5–10 sites the user already trusts, the finder could try those first. Default: none.
3. **Budget for RF-0:** is about $3 on the Claude API account fine?
