import { describe, expect, it } from "vitest";
import { makeRostCode } from "./rost-code";

describe("makeRostCode", () => {
  it("packs the address and public key into one line that survives copy and paste", () => {
    const code = makeRostCode("https://abcd.supabase.co", "eyJhbGciOiJIUzI1NiJ9.e30.x_y-z");
    expect(code).toMatch(/^rost1\.[A-Za-z0-9_-]+$/);
    const json = atob(code.slice(6).replaceAll("-", "+").replaceAll("_", "/"));
    expect(JSON.parse(json)).toEqual({ u: "https://abcd.supabase.co", k: "eyJhbGciOiJIUzI1NiJ9.e30.x_y-z" });
  });
  it("can say where this app is", () => {
    const code = makeRostCode("https://abcd.supabase.co", "key", "https://app.example");
    expect(JSON.parse(atob(code.slice(6).replaceAll("-", "+").replaceAll("_", "/")))).toEqual({ u: "https://abcd.supabase.co", k: "key", a: "https://app.example" });
  });
});
