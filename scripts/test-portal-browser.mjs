// Run with Node 24 and a Chromium executable. All app state lives in a temporary
// source snapshot, a fresh browser profile, and the in-memory Supabase fixture.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const app = "http://localhost:4098";
const supabase = "http://127.0.0.1:4099";
const cdp = "http://127.0.0.1:4097";
const userId = "11111111-1111-4111-8111-111111111111";
const clientId = "22222222-2222-4222-8222-222222222222";
const foodId = "33333333-3333-4333-8333-333333333333";
const appleId = "44444444-4444-4444-8444-444444444444";
const today = new Date().toISOString().slice(0, 10);
const user = {
  id: userId, aud: "authenticated", role: "authenticated",
  email: "fixture@example.test", created_at: new Date().toISOString(),
  app_metadata: {}, user_metadata: { password_set: true },
};
const expires = Math.floor(Date.now() / 1000) + 3600;
const jwtPart = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const token = [jwtPart({ alg: "HS256", typ: "JWT" }), jwtPart({ sub: userId, exp: expires }), "Zml4dHVyZQ"].join(".");
const cookie = "base64-" + jwtPart({ access_token: token, refresh_token: "fixture", expires_at: expires, expires_in: 3600, token_type: "bearer", user });
const rows = new Map();
const favorites = new Map();
const postControls = new Map();
let readCount = 0;
let favoriteRead;
let recentRead;
const profile = { id: userId, role: "customer", client_id: clientId, created_at: user.created_at, whats_new_seen: null };
const food = { id: foodId, name: "Fixture Oats", status: "active", unit: "g", brand: null,
  calories: 300, protein: 10, carbs: 55, fat: 4, fiber: 0, sugar: 0, sat_fat: 0, salt: 0,
  micronutrients: {}, serving_size: null, serving_label: null };
const apple = { ...food, id: appleId, name: "Fixture Apple" };
const stamp = () => new Date().toISOString();
rows.set(foodId, {
  ...food, source_kind: "food", food_id: foodId, client_id: clientId, log_date: today,
  meal_type: "breakfast", quantity: 75, quantity_unit: "g", calories: 225,
  updated_at: stamp(), created_at: stamp(),
});
rows.set(appleId, {
  ...rows.get(foodId), ...apple, food_id: appleId, quantity: 90, calories: 270,
});

async function jsonBody(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return JSON.parse(raw);
}

const fixture = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, supabase);
    const table = url.pathname.split("/").at(-1);
    const { method } = req;
    const eq = (key) => url.searchParams.get(key)?.replace(/^eq\./, "");
    const json = (v, status = 200) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": app,
        "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "*",
      });
      res.end(JSON.stringify(v));
    };
    if (method === "OPTIONS") return json({});
    if (url.pathname === "/auth/v1/user") return json(user);
    if (table === "profiles") return json([profile]);
    if (table === "clients") return json([{ id: clientId, name: "Fixture Customer", calorie_target: 2050 }]);
    if (table === "foods") {
      const filter = url.searchParams.get("id");
      return json([food, apple].filter((item) => !filter || filter.includes(item.id)));
    }
    if (table === "food_favorites") {
      if (method === "POST") {
        const body = await jsonBody(req);
        const row = Array.isArray(body) ? body[0] : body;
        favorites.set(row.food_id, row);
        return json({}, 201);
      }
      if (method === "DELETE") {
        favorites.delete(eq("food_id"));
        return json({});
      }
      const snapshot = [...favorites.values()];
      if (favoriteRead) {
        const hold = favoriteRead;
        favoriteRead = undefined;
        hold.started.resolve();
        await hold.release.promise;
      }
      return json(snapshot);
    }
    if (table === "food_log_entries") {
      if (method === "POST") {
        const body = await jsonBody(req);
        const row = Array.isArray(body) ? body[0] : body;
        assert(row.id && row.name, "expected a single synthetic diary row");
        const control = postControls.get(row.name);
        if (control?.status) return json({ message: "Synthetic rejected write", code: "42501" }, control.status);
        if (control?.beforeCommit) {
          control.started.resolve();
          await control.beforeCommit;
        }
        const saved = { ...row, created_at: rows.get(row.id)?.created_at ?? stamp(), updated_at: stamp() };
        rows.set(row.id, saved);
        if (control?.hold) await control.hold;
        return json(saved, 201);
      }
      if (method === "DELETE") {
        const id = eq("id");
        return json(rows.delete(id) ? [{ id }] : []);
      }
      const recent = url.searchParams.get("source_kind") === "neq.quick";
      if (!recent) readCount++;
      const snapshot = [...rows.values()].filter((row) =>
        (!eq("id") || row.id === eq("id")) &&
        (!eq("log_date") || recent || row.log_date === eq("log_date")) &&
        (!eq("meal_type") || row.meal_type === eq("meal_type")) &&
        (!recent || row.source_kind !== "quick")
      );
      if (recent && recentRead) {
        const hold = recentRead;
        recentRead = undefined;
        hold.started.resolve();
        await hold.release.promise;
      }
      return json(snapshot);
    }
    return json([]);
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
});

async function retry(fn, label, timeout = 20_000) {
  const end = Date.now() + timeout;
  let error;
  while (Date.now() < end) {
    try {
      const result = await fn();
      if (result) return result;
    } catch (caught) {
      error = caught;
    }
    await delay(100);
  }
  throw new Error(`Timed out: ${label}`, { cause: error });
}

async function tab() {
  const target = await fetch(cdp + "/json/new?about:blank", { method: "PUT", signal: AbortSignal.timeout(10_000) }).then((r) => r.json());
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await once(socket, "open", { signal: AbortSignal.timeout(10_000) });
  let sequence = 0;
  const browserErrors = [];
  const requests = new Map();
  socket.addEventListener("message", ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (method === "Runtime.exceptionThrown") browserErrors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (!requests.has(id)) return;
    const { resolve, reject, timer } = requests.get(id);
    clearTimeout(timer);
    requests.delete(id);
    if (error) reject(new Error(error.message));
    else resolve(result);
  });
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        requests.delete(id);
        reject(new Error(`Browser timed out sending ${method}`));
      }, 10_000);
      requests.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function run(fn, ...args) {
    const expression = `(${fn.toString()})(...${JSON.stringify(args)})`;
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
    return result.result.value;
  }
  await send("Network.enable");
  await send("Runtime.enable");
  await send("Network.setCookie", { name: "sb-127-auth-token", value: cookie, url: app });
  await send("Network.setCookie", { name: "tz", value: "UTC", url: app });
  await send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
  await send("Page.navigate", { url: app + "/portal" });
  return { send, run, socket, browserErrors };
}

function click(page, label, scope = "body") {
  return retry(() => page.run((wanted, scope) => {
    const button = [...document.querySelectorAll(`${scope} button, ${scope} [role="option"]`)].find((item) =>
      !item.disabled && item.getClientRects().length &&
      Object.keys(item).some((key) => key.startsWith("__reactProps$")) &&
      [item.getAttribute("aria-label"), item.textContent.trim(), ...[...item.querySelectorAll("span")].map((span) => span.textContent.trim())].includes(wanted)
    );
    if (!button) return false;
    button.click();
    return true;
  }, label, scope), `click "${label}"`);
}

function check(page, text, present = true) {
  return retry(() => page.run((text, present) => document.body.innerText.includes(text) === present, text, present),
    `${present ? "show" : "hide"} "${text}"`, 15_000);
}

function checkRecent(page, amount) {
  return retry(() => page.run((amount) =>
    document.querySelector('[role="tabpanel"]')?.innerText.includes(`Last: ${amount}g`), amount),
  `recent amount is ${amount}g`);
}

function enter(page, selector, text) {
  return retry(() => page.run((selector, text) => {
    const input = document.querySelector(selector);
    if (!input) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }, selector, text), `enter ${selector}`);
}

function expectRow(page, name, present = true) {
  return retry(() => page.run((name, present) =>
    [...document.querySelectorAll("main section button span")]
      .some((span) => span.textContent.trim() === name) === present, name, present),
  `${present ? "show" : "hide"} diary row "${name}"`);
}

async function quick(page, name, kcal) {
  await click(page, "Add food to Snacks", "main");
  await click(page, "Quick add", '[role="dialog"]');
  await enter(page, "#quick-name", name);
  await enter(page, "#quick-kcal", kcal);
  await click(page, "Add to diary", '[role="dialog"]');
}

async function submitEdit(page, name, kcal) {
  await enter(page, "#quick-name", name);
  await enter(page, "#quick-kcal", kcal);
  await click(page, "Save changes");
}

async function offline(page, enabled) {
  await page.send("Network.emulateNetworkConditions", {
    offline: enabled, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
  });
  await retry(() => page.run((enabled) => navigator.onLine === !enabled, enabled), "browser online status");
}

const temp = mkdtempSync(join(tmpdir(), "meal-portal-browser-"));
const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(temp, "app-source");
for (const path of ["app", "components", "lib", "public", "next.config.ts", "package.json", "postcss.config.mjs", "proxy.ts", "tsconfig.json"]) {
  cpSync(join(repo, path), join(source, path), { recursive: true });
}
symlinkSync(join(repo, "node_modules"), join(source, "node_modules"), "junction");
const fontMock = join(temp, "fonts.cjs");
writeFileSync(fontMock, "module.exports = new Proxy({}, {get: () => \"@font-face { font-family: 'Geist'; src: local('Arial'); font-weight: 100 900; }\"});");
const chromePath = process.env.PORTAL_TEST_CHROME ?? [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(existsSync);
assert(chromePath, "Set PORTAL_TEST_CHROME to a Chromium browser executable");
fixture.listen(4099, "127.0.0.1");
await once(fixture, "listening");
const nextLogs = [];
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "-p", "4098", "-H", "localhost"], {
  cwd: source,
  env: {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: supabase,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture",
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_FONT_GOOGLE_MOCKED_RESPONSES: fontMock,
  },
});
next.stdout.on("data", (chunk) => nextLogs.push(String(chunk)));
next.stderr.on("data", (chunk) => nextLogs.push(String(chunk)));
const chrome = spawn(chromePath, [
  "--headless", "--no-first-run", "--disable-background-networking", "--disable-extensions", "--disable-gpu", "--no-sandbox",
  "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--disable-background-timer-throttling",
  "--remote-debugging-port=4097", `--user-data-dir=${join(temp, "chrome")}`, "about:blank",
], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
const chromeLogs = [];
chrome.stderr.on("data", (chunk) => chromeLogs.push(String(chunk)));
chrome.on("exit", (code) => chromeLogs.push(`Chrome exited with ${code}`));
const tabs = [];
try {
  await retry(() => fetch(cdp + "/json/version", { signal: AbortSignal.timeout(1000) }).then((r) => r.ok), "Chrome DevTools");
  await retry(() => nextLogs.join("").includes("Ready in"), "Next development server", 45_000);
  const warm = ["/portal", "/portal/plans", "/portal/progress", "/portal/profile", "/manifest.webmanifest",
    "/api/portal/foods/recent", "/api/portal/foods/favorites", "/api/portal/foods/search?q=oats", "/api/portal/diary"];
  for (const path of warm) {
    const res = await fetch(app + path, {
      headers: { Cookie: `sb-127-auth-token=${cookie}; tz=UTC` },
      signal: AbortSignal.timeout(30_000),
    });
    assert(res.ok || res.status === 405, `warming ${path} got ${res.status}`);
    await res.arrayBuffer();
  }
  const a = await tab();
  tabs.push(a);
  await check(a, "Fixture Oats");
  const b = await tab();
  tabs.push(b);
  await check(b, "Fixture Oats");
  if (process.argv.includes("--smoke")) {
    console.log("PASS actual portal opens in two browser tabs with synthetic Supabase responses");
  } else {
    await delay(4_000); // Let initial route and service worker prefetches settle.
    await a.send("Page.bringToFront");
    await click(a, "Add food to Snacks");
    await retry(() => a.run(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim() === "Recent"),
      "cold picker defaults to populated Recent tab");
    await checkRecent(a, 75);
    await click(a, "Add Fixture Oats to favorites");
    await click(a, "Favorites");
    await retry(() => a.run(() => document.querySelector('[role="tabpanel"]')?.innerText.includes("Fixture Oats")), "favorite appears");
    await click(a, "Close");
    console.log("PASS populated recents selected on cold open and favoriting updates the picker");

    const searchTab = await tab();
    tabs.push(searchTab);
    await expectRow(searchTab, "Fixture Oats");
    const loadingRecents = { started: Promise.withResolvers(), release: Promise.withResolvers() };
    recentRead = loadingRecents;
    await click(searchTab, "Add food to Snacks");
    await enter(searchTab, 'input[type="search"]', "oats");
    await retry(() => Promise.race([loadingRecents.started.promise.then(() => true), delay(100).then(() => false)]), "slow recents begins");
    loadingRecents.release.resolve();
    await retry(() => searchTab.run(() => document.querySelector('[role="tabpanel"]')?.innerText.includes("Fixture Oats")), "search results arrive");
    assert(await searchTab.run(() => document.querySelector('input[type="search"]')?.value === "oats"), "late Recents preserves search input");
    await click(searchTab, "Close");
    console.log("PASS typing in Search survives a delayed first Recents response");

    const hold = Promise.withResolvers();
    postControls.set("Delayed diary save", { hold: hold.promise });
    await quick(a, "Delayed diary save", "121");
    await check(a, "Saving…");
    await b.send("Page.bringToFront");
    await expectRow(b, "Delayed diary save");
    const during = await tab();
    tabs.push(during);
    await expectRow(during, "Delayed diary save");
    await check(during, "Saving…");
    hold.resolve();
    await check(a, "Saving…", false);
    const beforeReload = readCount;
    await during.send("Page.reload");
    await retry(() => readCount > beforeReload, "fresh tab requested a post-confirmation baseline");
    await expectRow(during, "Delayed diary save");
    await expectRow(a, "Delayed diary save");
    await expectRow(b, "Delayed diary save");
    console.log("PASS delayed optimistic save survives a fresh read and remains visible across tabs");

    await click(a, "Delayed diary save", "main section");
    await click(b, "Delayed diary save", "main section");
    const older = Promise.withResolvers();
    const newer = Promise.withResolvers();
    postControls.set("First edit pending", { hold: older.promise });
    postControls.set("Second edit pending", { hold: newer.promise });
    await submitEdit(a, "First edit pending", "234");
    await retry(() => [...rows.values()].some((row) => row.name === "First edit pending"), "older edit committed");
    await submitEdit(b, "Second edit pending", "345");
    await expectRow(a, "Second edit pending");
    assert(![...rows.values()].some((row) => row.name === "Second edit pending"), "newer request waits for the older write");
    older.resolve();
    await retry(() => [...rows.values()].some((row) => row.name === "Second edit pending"), "newer edit committed");
    await expectRow(b, "Second edit pending");
    await check(b, "Saving…");
    newer.resolve();
    await check(b, "Saving…", false);
    await expectRow(a, "Second edit pending");
    console.log("PASS older response does not settle or overwrite a second tab's newer edit");

    await click(a, "Second edit pending", "main section");
    postControls.set("Edit rolls back", { status: 403 });
    await submitEdit(a, "Edit rolls back", "111");
    await check(a, "Synthetic rejected write");
    await expectRow(a, "Second edit pending");
    await expectRow(b, "Second edit pending");
    await click(a, "Second edit pending", "main section");
    await click(a, "Delete entry");
    await expectRow(a, "Second edit pending", false);
    await expectRow(b, "Second edit pending", false);
    await check(a, "Removed Second edit pending");
    await during.send("Page.reload");
    await expectRow(during, "Second edit pending", false);
    await expectRow(b, "Second edit pending", false);
    await click(a, "Undo");
    await expectRow(a, "Second edit pending");
    await expectRow(b, "Second edit pending");
    console.log("PASS rejected edit rolls back and delete/undo propagate across tabs");

    await offline(a, true);
    await quick(a, "Offline diary save", "256");
    await check(a, "Waiting to sync");
    await check(b, "Offline diary save");
    assert(![...rows.values()].some((row) => row.name === "Offline diary save"));
    await offline(a, false);
    await retry(() => [...rows.values()].some((row) => row.name === "Offline diary save"), "queued POST reached fixture");
    await check(a, "Waiting to sync", false);
    await check(b, "Waiting to sync", false);
    await check(a, "Offline diary save");
    await check(b, "Offline diary save");
    console.log("PASS offline save updates both tabs and settles after reconnect");

    await offline(a, true);
    await quick(a, "Rejected offline diary save", "257");
    await check(a, "Waiting to sync");
    await expectRow(b, "Rejected offline diary save");
    postControls.set("Rejected offline diary save", { status: 403 });
    await offline(a, false);
    await expectRow(a, "Rejected offline diary save", false);
    await expectRow(b, "Rejected offline diary save", false);
    console.log("PASS permanently rejected queued save rolls back across tabs");

    await click(a, "Fixture Oats", "main section");
    await enter(a, "#edit-amount", "105");
    await click(a, "Save changes");
    await check(a, "Saving…", false);
    await click(a, "Add food to Snacks");
    await checkRecent(a, 105);
    await click(a, "Close");
    await offline(a, true);
    await click(a, "Add food to Snacks");
    await click(a, "Fixture Oats", '[role="dialog"]');
    await enter(a, "#amount-input", "130");
    await click(a, "Add to diary");
    await check(a, "Waiting to sync");
    await click(a, "Add food to Snacks");
    await checkRecent(a, 130);
    const queued = { started: Promise.withResolvers(), release: Promise.withResolvers() };
    postControls.set("Fixture Oats", { started: queued.started, beforeCommit: queued.release.promise });
    await offline(a, false);
    await retry(() => Promise.race([queued.started.promise.then(() => true), delay(100).then(() => false)]), "queued catalog POST starts");
    await checkRecent(a, 130);
    queued.release.resolve();
    await check(a, "Waiting to sync", false);
    await checkRecent(a, 130);
    await click(a, "Close");
    console.log("PASS recents reflects a diary edit and keeps an offline quantity through reconnect");

    await retry(() => rows.get(foodId)?.quantity === 105, "server saved edited oats quantity");
    await click(a, "Fixture Oats", 'section[aria-label="Snacks"]');
    await click(a, "Delete entry");
    await check(a, "Removed Fixture Oats");
    await click(a, "Add food to Snacks");
    await checkRecent(a, 105);
    await click(a, "Close");
    console.log("PASS deleting a catalog row falls back to the prior quantity within the cache interval");

    await click(b, "Add food to Snacks");
    await click(b, "Add Fixture Apple to favorites");
    await retry(() => favorites.has(appleId), "second tab favorited apple");
    await click(b, "Close");
    const refresh = { started: Promise.withResolvers(), release: Promise.withResolvers() };
    favoriteRead = refresh;
    await a.run(() => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + 31_000;
    });
    await click(a, "Add food to Snacks");
    await retry(() => Promise.race([refresh.started.promise.then(() => true), delay(100).then(() => false)]), "favorite refresh starts");
    await click(a, "Favorites");
    await click(a, "Remove Fixture Oats from favorites");
    await retry(() => !favorites.has(foodId), "unfavorite reached server");
    refresh.release.resolve();
    await retry(() => a.run(() => {
      const panel = document.querySelector('[role="tabpanel"]');
      return panel?.innerText.includes("Fixture Apple") && !panel.innerText.includes("Fixture Oats");
    }), "favorite refresh retries after concurrent toggle");
    console.log("PASS favorite revalidation reconciles a second tab's change after a concurrent toggle");
  }
} catch (error) {
  for (const page of tabs) {
    console.error(await page.run(() => document.body.innerText.slice(-2200)).catch(() => ""));
    if (page.browserErrors.length) console.error(page.browserErrors.join("\n").slice(-5000));
  }
  console.error(nextLogs.join("").slice(-9000));
  console.error(chromeLogs.join("").slice(-3000));
  throw error;
} finally {
  for (const page of tabs) page.socket.close();
  await Promise.all([chrome, next].map(async (child) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const done = once(child, "exit", { signal: AbortSignal.timeout(8000) });
    child.kill();
    await done;
  }));
  fixture.closeAllConnections();
  fixture.close();
  const directory = relative(resolve(tmpdir()), resolve(temp));
  assert(/^meal-portal-browser-[A-Za-z0-9]+$/.test(directory), "only remove this run's dedicated directory");
  rmSync(join(source, "node_modules"), { force: true });
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
}
