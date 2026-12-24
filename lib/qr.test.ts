import { describe, expect, it } from "vitest";
import { encode } from "./qr";

const corner = (g: boolean[][], x: number, y: number) => g.slice(y, y + 7).map((r) => r.slice(x, x + 7).map(Number).join("")).join("/");

describe("QR codes", () => {
  it("have their three corner squares and grow with the text", () => {
    for (const [text, size] of [["Rost", 21], ["x".repeat(300), 61]] as const) {
      const g = encode(text);
      expect(g).toHaveLength(size);
      for (const [x, y] of [[0, 0], [size - 7, 0], [0, size - 7]]) expect(corner(g, x, y)).toBe("1111111/1000001/1011101/1011101/1011101/1000001/1111111");
    }
  });
  it("refuse text that would not fit", () => expect(() => encode("x".repeat(900))).toThrow());
});
