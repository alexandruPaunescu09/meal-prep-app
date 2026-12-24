/**
 * QR codes without a library, for the Rost connection code. The same encoder as in Rost
 * (web/src/lib/qr.ts): bytes, versions 1 to 20, correction levels L and M.
 */

const PER_BLOCK = { L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28], M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26] };
const BLOCKS = { L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8], M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16] };
type Level = "L" | "M";
const LEVEL_BITS: Record<Level, number> = { L: 1, M: 0 };
const MOST = 20;

/** Modules that carry data, before error correction. */
function rawModules(v: number): number {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; }
  return n;
}
const dataBytes = (v: number, l: Level) => (rawModules(v) >> 3) - PER_BLOCK[l][v - 1] * BLOCKS[l][v - 1];
const size = (v: number) => 17 + 4 * v;
function alignments(v: number): number[] {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, step = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2;
  return [6, ...Array.from({ length: n - 1 }, (_, i) => size(v) - 7 - (n - 2 - i) * step)];
}

/* Arithmetic in GF(256), for Reed-Solomon */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function correction(data: Uint8Array, n: number): Uint8Array {
  let gen = [1];
  for (let i = 0; i < n; i++) { const next = Array<number>(gen.length + 1).fill(0); gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]); }); gen = next; }
  const rest = new Uint8Array(data.length + n);
  rest.set(data);
  for (let i = 0; i < data.length; i++) { const f = rest[i]; if (f) gen.forEach((g, j) => { rest[i + j] ^= mul(g, f); }); }
  return rest.slice(data.length);
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

const bch = (value: number, shift: number, poly: number) => { let r = value; for (let i = 0; i < shift; i++) r = (r << 1) ^ ((r >> (shift - 1)) * poly); return (value << shift) | r; };
const formatBits = (l: Level, mask: number) => bch((LEVEL_BITS[l] << 3) | mask, 10, 0x537) ^ 0x5412;

type Grid = Int8Array[];
/** Everything that is not data. -1 marks where data goes. */
function frame(v: number): Grid {
  const n = size(v), g: Grid = Array.from({ length: n }, () => new Int8Array(n).fill(-1));
  const put = (x: number, y: number, on: boolean) => { if (x >= 0 && y >= 0 && x < n && y < n) g[y][x] = on ? 1 : 0; };
  for (let i = 0; i < n; i++) { put(6, i, i % 2 === 0); put(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); put(cx + dx, cy + dy, d !== 2 && d !== 4); }
  const a = alignments(v), last = a.length - 1;
  a.forEach((y, i) => a.forEach((x, j) => { if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) put(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  if (v >= 7) { const bits = bch(v, 12, 0x1f25); for (let i = 0; i < 18; i++) { const on = ((bits >> i) & 1) === 1, p = n - 11 + (i % 3), q = Math.floor(i / 3); put(p, q, on); put(q, p, on); } }
  for (const [x, y] of formatPlaces(n).flat()) put(x, y, false);
  put(8, n - 8, true);
  return g;
}
/** Both copies of the format, lowest bit first. */
const formatPlaces = (n: number): [number, number][][] => [
  [...Array.from({ length: 6 }, (_, i): [number, number] => [8, i]), [8, 7], [8, 8], [7, 8], ...Array.from({ length: 6 }, (_, i): [number, number] => [5 - i, 8])],
  [...Array.from({ length: 8 }, (_, i): [number, number] => [n - 1 - i, 8]), ...Array.from({ length: 7 }, (_, i): [number, number] => [8, n - 7 + i])],
];
/** The order in which data fills the free modules: pairs of columns, up and down. */
function* path(g: Grid): Generator<[number, number]> {
  const n = g.length;
  for (let right = n - 1, up = true; right >= 1; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { const x = right - j, y = up ? n - 1 - i : i; if (g[y][x] === -1) yield [x, y]; }
  }
}

/** Splits data into its blocks. The later ones are one byte longer. */
function blocks(v: number, l: Level): { data: number; ecc: number }[] {
  const n = BLOCKS[l][v - 1], ecc = PER_BLOCK[l][v - 1], total = rawModules(v) >> 3, short = n - (total % n);
  return Array.from({ length: n }, (_, i) => ({ data: Math.floor(total / n) - ecc + (i < short ? 0 : 1), ecc }));
}

export function encode(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const fits = (l: Level) => { for (let v = 1; v <= MOST; v++) if (bytes.length + (v < 10 ? 2 : 3) <= dataBytes(v, l)) return v; return 0; };
  // More correction as long as the code does not get too dense for a phone camera.
  const m = fits("M"), level: Level = m && m <= 12 ? "M" : "L", v = level === "M" ? m : fits("L");
  if (!v) throw new Error("too long for a QR code");
  const bits: number[] = [], add = (value: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  add(4, 4); add(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) add(b, 8);
  const room = dataBytes(v, level) * 8;
  add(0, Math.min(4, room - bits.length)); add(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) add(pad, 8);
  const data = Uint8Array.from({ length: room / 8 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(""), 2));
  let at = 0;
  const parts = blocks(v, level).map((b) => { const d = data.slice(at, (at += b.data)); return { d, e: correction(d, b.ecc) }; });
  const out: number[] = [], longest = Math.max(...parts.map((p) => p.d.length));
  for (let i = 0; i < longest; i++) for (const p of parts) if (i < p.d.length) out.push(p.d[i]);
  for (let i = 0; i < parts[0].e.length; i++) for (const p of parts) out.push(p.e[i]);
  const free = frame(v), places = [...path(free)];
  let best: boolean[][] = [], least = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const g = free.map((r) => Array.from(r, (c) => c === 1));
    places.forEach(([x, y], i) => { g[y][x] = (((out[i >> 3] ?? 0) >> (7 - (i & 7))) & 1) === 1 !== MASKS[mask](x, y); });
    const f = formatBits(level, mask);
    for (const copy of formatPlaces(g.length)) copy.forEach(([x, y], i) => { g[y][x] = ((f >> i) & 1) === 1; });
    const p = penalty(g);
    if (p < least) { least = p; best = g; }
  }
  return best;
}

/** How hard a pattern is to read: long runs, solid squares, false corners, and too much of one colour. */
function penalty(g: boolean[][]): number {
  const n = g.length;
  let p = 0, dark = 0;
  for (const turn of [false, true]) for (let y = 0; y < n; y++) {
    let run = 0, row = "";
    for (let x = 0; x < n; x++) { const c = turn ? g[x][y] : g[y][x], before = x ? (turn ? g[x - 1][y] : g[y][x - 1]) : !c; run = c === before ? run + 1 : 1; if (run === 5) p += 3; else if (run > 5) p++; row += c ? "1" : "0"; if (!turn && c) dark++; }
    for (let i = row.indexOf("1011101"); i >= 0; i = row.indexOf("1011101", i + 1)) if (row.slice(Math.max(0, i - 4), i) === "0000" || row.slice(i + 7, i + 11) === "0000") p += 40;
  }
  for (let y = 1; y < n; y++) for (let x = 1; x < n; x++) if (g[y][x] === g[y - 1][x] && g[y][x] === g[y][x - 1] && g[y][x] === g[y - 1][x - 1]) p += 3;
  return p + Math.floor(Math.abs(dark / (n * n) - 0.5) * 20) * 10;
}
