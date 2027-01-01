/** A small world with two outcomes for the noise bench: points in a square, and neighbours that vote. */
export interface Dot { x: number; y: number; c: 0 | 1; wrong: boolean }
export const dice = (seed: number) => { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 } }
const bell = (d: () => number) => Math.sqrt(-2 * Math.log(d() || 1e-9)) * Math.cos(2 * Math.PI * d())
/** The rule that a model should find: a wave through the square. */
export const truth = (x: number, y: number): 0 | 1 => (y > 0.5 + 0.24 * Math.sin(x * 6.3) ? 1 : 0)

export function make(n: number, wrong: number, shake: number, seed: number): Dot[] {
  const d = dice(seed)
  return Array.from({ length: n }, () => {
    const x = d(), y = d(), c = truth(x, y), flip = d() < wrong, a = bell(d), b = bell(d)
    return { x: Math.min(1, Math.max(0, x + a * shake)), y: Math.min(1, Math.max(0, y + b * shake)), c: (flip ? 1 - c : c) as 0 | 1, wrong: flip }
  })
}
/** Chance of outcome 1 at one place: the share among the k nearest points. */
export function vote(dots: Dot[], k: number, x: number, y: number): number {
  const near = new Array<number>(k).fill(Infinity), who = new Array<number>(k).fill(0)
  for (const p of dots) {
    const q = (p.x - x) ** 2 + (p.y - y) ** 2
    if (q >= near[k - 1]) continue
    let i = k - 1
    while (i > 0 && near[i - 1] > q) { near[i] = near[i - 1]; who[i] = who[i - 1]; i-- }
    near[i] = q; who[i] = p.c
  }
  return who.reduce((a, b) => a + b, 0) / k
}
/** Extra copies of every point, moved a little, with the same label. */
export function copies(dots: Dot[], times: number, shake: number, seed: number): Dot[] {
  const d = dice(seed + 77)
  return [...dots, ...Array.from({ length: times }, () => dots.map((p) => ({ ...p, x: p.x + bell(d) * shake, y: p.y + bell(d) * shake }))).flat()]
}
/** Share of right answers on new points, whose position is measured with an error. */
export function exam(dots: Dot[], k: number, shake: number): number {
  const d = dice(4242); let right = 0; const n = 500
  for (let i = 0; i < n; i++) { const x = d(), y = d(), a = bell(d), b = bell(d); if ((vote(dots, k, x + a * shake, y + b * shake) > 0.5 ? 1 : 0) === truth(x, y)) right++ }
  return right / n
}
