import { beforeEach, describe, expect, it, vi } from "vitest";

const guard = vi.hoisted(() => ({ answer: { ok: true, userId: "u" } as { ok: boolean; status?: number; userId?: string } }));
const model = vi.hoisted(() => ({ answer: vi.fn() }));
vi.mock("@/lib/rost/require-owner", () => ({ requireOwner: async () => guard.answer }));
vi.mock("@/lib/rost/estimate", async (load) => ({ ...(await load<typeof import("./estimate")>()), estimateMeal: model.answer }));

import { ClaudeError } from "@/lib/ai/claude";
import { OPTIONS, POST } from "@/app/api/rost/estimate/route";

const ask = (body: unknown) => POST(new Request("https://app.example/api/rost/estimate", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
const eggs = { name: "Two eggs", kcal: 155, protein: 13, items: [], certainty: "high", unsure: "" };

beforeEach(() => {
  guard.answer = { ok: true, userId: "u" };
  model.answer.mockReset().mockResolvedValue(eggs);
});

describe("POST /api/rost/estimate", () => {
  it("answers Rost, which lives on another origin", async () => {
    expect(OPTIONS().headers.get("Access-Control-Allow-Origin")).toBe("*");
    const r = await ask({ text: "two eggs", language: "ro" });
    expect([r.status, r.headers.get("Access-Control-Allow-Origin"), await r.json()]).toEqual([200, "*", { estimate: eggs }]);
    expect(model.answer).toHaveBeenCalledWith({ text: "two eggs", language: "ro" });
  });
  it("costs nothing for anyone but the owner", async () => {
    for (const status of [401, 403]) {
      guard.answer = { ok: false, status };
      expect((await ask({ text: "two eggs" })).status).toBe(status);
    }
    expect(model.answer).not.toHaveBeenCalled();
  });
  it("says what went wrong", async () => {
    expect([(await ask("not json")).status, (await ask({})).status]).toEqual([400, 400]);
    model.answer.mockResolvedValueOnce(null);
    expect((await ask({ text: "a chair" })).status).toBe(422);
    model.answer.mockRejectedValueOnce(new ClaudeError("This took too long", 504));
    const slow = await ask({ text: "x" });
    expect([slow.status, await slow.json()]).toEqual([504, { error: "failed", message: "This took too long" }]);
  });
  it("stops after 40 in an hour", async () => {
    let r = await ask({ text: "x" });
    for (let i = 0; i < 45 && r.status === 200; i++) r = await ask({ text: "x" });
    expect(r.status).toBe(429);
    expect(model.answer.mock.calls.length).toBeLessThanOrEqual(40);
  });
});
