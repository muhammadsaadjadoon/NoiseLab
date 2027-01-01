import { useId, useState } from 'react'
import { MODELS, num, ORDER, pct, type ModelId } from '../api'
import { at, left } from '../words'
import { useWidth } from './ui'

export function ticks(a: number, b: number, n = 4): number[] {
  const raw = (b - a || Math.abs(a) || 1) / n, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw)!
  const out = []; for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + s * 1e-9; v += s) out.push(Number(v.toPrecision(12)))
  return out
}
const SHAPES: Record<string, string> = { a: 'M-5 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0', b: 'M-4.6-4.600h9.200v9.200h-9.200z', c: 'M0-5.800 5.600 4.300h-11.200z', d: 'M0-6.400 6 0 0 6.400-6 0z' }
/** Every model has its own colour and its own shape, so nobody needs to tell colours apart. */
export const STYLE: Record<string, string> = { linear: 'a', forest: 'b', boost: 'c', net: 'd', plain: 'a', regular: 'b', augment: 'c', clean: 'c', both: 'd' }
export const Mark = ({ id, text }: { id: string; text: string }) => <span className={`key k-${id}`}><svg viewBox="-8 -8 16 16" width={15} height={15} aria-hidden><path d={SHAPES[STYLE[id]]} /></svg>{text}</span>

export interface Line { id: string; name: string; pts: { x: number; y: number; low?: number; high?: number }[] }
/** Curves over noise, with names at their ends and a reader that follows the pointer. */
export function Curves({ lines, height = 380, xName, yText, limits, floor, now }: { lines: Line[]; height?: number; xName: string; yText: (v: number) => string; limits?: [number, number]; floor?: { y: number; text: string }; now?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>(720), clip = useId(), [hit, setHit] = useState<number | null>(null), wide = w > 540, L = 58, R = wide ? 148 : 16, T = 16, B = 48, all = lines.flatMap((l) => l.pts.flatMap((p) => [p.low ?? p.y, p.high ?? p.y])), xs = [...new Set(lines.flatMap((l) => l.pts.map((p) => p.x)))].sort((a, b) => a - b), x1 = xs[xs.length - 1]
  const [lo, hi] = limits ?? [Math.min(...all, floor?.y ?? Infinity), Math.max(...all)], pad = limits ? 0 : (hi - lo) * 0.05, a = lo - pad, b = hi + pad, x = (v: number) => L + (v / x1) * (w - L - R), y = (v: number) => T + (1 - (v - a) / (b - a || 1)) * (height - T - B), inside = (v: number) => Math.min(height - B, Math.max(T, y(v)))
  const ends = lines.map((l) => ({ ...l, y: inside(l.pts[l.pts.length - 1].y) })).sort((p, q) => p.y - q.y)
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 19)
  if (ends.length) ends[ends.length - 1].y = Math.min(ends[ends.length - 1].y, height - B)
  for (let i = ends.length - 2; i >= 0; i--) ends[i].y = Math.min(ends[i].y, ends[i + 1].y - 19)
  const move = (e: React.PointerEvent<SVGSVGElement>) => { const q = ((e.clientX - e.currentTarget.getBoundingClientRect().left - L) / (w - L - R)) * x1; setHit(xs.reduce((p, c) => (Math.abs(c - q) < Math.abs(p - q) ? c : p))) }, pt = (l: Line, v: number) => l.pts.find((p) => p.x === v)
  return (
    <div ref={ref} className="plot"><svg width={w} height={height} role="img" aria-label={`${xName}. ${lines.map((l) => `${l.name}: ${l.pts.map((p) => `${yText(p.y)} at ${pct(p.x)}`).join(', ')}`).join('. ')}`} onPointerMove={move} onPointerLeave={() => setHit(null)}>
      <clipPath id={clip}><rect x={L - 8} y={T - 8} width={Math.max(0, w - L - R + 16)} height={height - T - B + 16} /></clipPath>
      {ticks(a, b).map((v) => <g key={v}><line x1={L} x2={w - R} y1={y(v)} y2={y(v)} className="rule" /><text x={L - 11} y={y(v) + 4} textAnchor="end">{yText(v)}</text></g>)}{xs.map((v) => (wide || v !== 0.05) && <text key={v} x={x(v)} y={height - B + 22} textAnchor="middle">{pct(v)}</text>)}<text x={(L + w - R) / 2} y={height - 5} textAnchor="middle" className="axis">{xName}</text>
      {floor && floor.y >= a && floor.y <= b && <g><line x1={L} x2={w - R} y1={y(floor.y)} y2={y(floor.y)} className="floor" /><text x={L + 6} y={y(floor.y) - 7} className="axis">{floor.text}</text></g>}{now !== undefined && <line x1={x(now)} x2={x(now)} y1={T} y2={height - B} className="now-line" />}
      <g clipPath={`url(#${clip})`}>{lines.map((l) => l.pts.some((p) => p.low !== undefined) && <path key={l.id} className={`band k-${l.id}`} d={`${l.pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.x)} ${y(p.high ?? p.y)}`).join('')}${[...l.pts].reverse().map((p) => `L${x(p.x)} ${y(p.low ?? p.y)}`).join('')}Z`} />)}{lines.map((l) => <path key={l.id} className={`line k-${l.id}`} d={l.pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.x)} ${y(p.y)}`).join('')} />)}{lines.map((l) => l.pts.map((p) => <path key={l.id + p.x} className={`shape k-${l.id}`} d={SHAPES[STYLE[l.id]]} transform={`translate(${x(p.x)} ${y(p.y)})`} />))}</g>
      {wide && ends.map((e) => <text key={e.id} x={w - R + 16} y={e.y + 5} className="name">{e.name}</text>)}{hit !== null && <line x1={x(hit)} x2={x(hit)} y1={T} y2={height - B} className="cursor" />}</svg>
      {!wide && <div className="keys">{lines.map((l) => <Mark key={l.id} id={l.id} text={l.name} />)}</div>}
      {hit !== null && <div className={`tip ${x(hit) > w * 0.55 ? 'left' : ''}`} style={{ left: x(hit), top: T + 70 }}><b>{pct(hit)}</b>{[...lines].sort((p, q) => (pt(q, hit)?.y ?? 0) - (pt(p, hit)?.y ?? 0)).map((l) => { const p = pt(l, hit); return p && <span key={l.id}><Mark id={l.id} text={l.name} /><em>{yText(p.y)}</em></span> })}</div>}</div>
  )
}

const rough = (i: number) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1 }
/** A clean signal that gets rougher with the noise. */
export function Wave({ level, height = 120, shift = 0 }: { level: number; height?: number; shift?: number }) {
  const n = 220, f = (i: number) => Math.sin((i + shift) / 11) * 0.5 + Math.sin((i + shift) / 27) * 0.34, y = (v: number) => height / 2 - v * (height / 2 - 6), path = (q: (i: number) => number) => Array.from({ length: n }, (_, i) => `${i ? 'L' : 'M'}${((i / (n - 1)) * 1000).toFixed(1)} ${y(Math.max(-1, Math.min(1, q(i)))).toFixed(1)}`).join('')
  return <svg className="wave" viewBox={`0 0 1000 ${height}`} preserveAspectRatio="none" height={height} aria-hidden><path d={path((i) => f(i) + rough(i + shift) * level * 1.7)} className="rough" /><path d={path(f)} className="pure" /></svg>
}

/** How much skill every model has left at one level of noise. */
export function Left({ levels, kept, level, best, name }: { levels: number[]; kept: Record<ModelId, number[]>; level: number; best?: number[]; name?: string }) {
  const rows: [string, string, number][] = ORDER.map((m) => [m, MODELS[m], at(levels, kept[m], level)])
  if (best && name) rows.push(['best', name, at(levels, best, level)])
  return <ul className="left">{rows.map(([id, text, v]) => <li key={id} className={`k-${id} ${v <= 0 ? 'lost' : ''}`}><span>{id === 'best' ? text : <Mark id={id} text={text} />}</span><div role="img" aria-label={`${text} keeps ${pct(Math.max(0, v))} of its skill`}><i style={{ width: pct(left(v), 1) }} /></div><b>{v <= 0 ? 'none' : pct(v)}</b></li>)}</ul>
}

export function Spark({ levels, kept, best }: { levels: number[]; kept: Record<ModelId, number[]>; best: number[] }) {
  const p = (v: number[]) => v.map((q, i) => `${i ? 'L' : 'M'}${4 + (levels[i] / levels[levels.length - 1]) * 100} ${42 - left(q) * 36}`).join('')
  return <svg className="spark" viewBox="0 0 108 46" aria-hidden>{ORDER.map((m) => <path key={m} d={p(kept[m])} className={`line k-${m}`} />)}<path d={p(best)} className="line strong-line" /></svg>
}

/** A gain with its 95% range around zero. */
export function Range({ g, most }: { g: { gain: number; low: number; high: number }; most: number }) {
  const x = (v: number) => pct(Math.min(1, Math.max(0, 0.5 + v / most / 2)), 2), tone = g.low > 0 ? 'up' : g.high < 0 ? 'down' : ''
  return <div className={`range-bar ${tone}`} role="img" aria-label={`${num(g.gain, 3)}, from ${num(g.low, 3)} to ${num(g.high, 3)}`}><s /><i style={{ left: x(g.low), right: `calc(100% - ${x(g.high)})` }} /><b style={{ left: x(g.gain) }} /></div>
}

export const signed = (v: number) => `${v < 0 ? '−' : '+'}${num(Math.abs(v), 3)}`
