import { DEFENCES, fix, GUARDS, low, MODELS, nice, ORDER, pct, type Curve, type Defence, type Kind, type ModelId, type Result } from './api'

/** The height of a curve between two measured levels. */
export function at(levels: number[], v: number[], x: number): number {
  if (x <= levels[0]) return v[0]
  const i = levels.findIndex((l) => l >= x)
  return i < 0 ? v[v.length - 1] : v[i - 1] + ((v[i] - v[i - 1]) * (x - levels[i - 1])) / (levels[i] - levels[i - 1])
}
export const scores = (c: Curve) => c.steps.map((s) => s.score.mid)
export const left = (v: number) => Math.min(1, Math.max(0, v))

/** Names for use inside a sentence. */
export const THE: Record<ModelId, string> = { linear: 'the linear model', forest: 'the random forest', boost: 'the boosted model', net: 'the neural network' }
export const cap = (t: string) => t[0].toUpperCase() + t.slice(1)

/** What the study found, in one sentence and one explanation. */
export function verdict(r: Result): { title: string; text: string; good: boolean } {
  const { m, v } = r.best, i = r.levels.indexOf(0.2), a = r.inputs[m].plain.mix.steps[i].score.mid, b = r.inputs[m][v].mix.steps[i].score.mid, g = r.gain.noisy, name = MODELS[m]
  if (v === 'plain') return { good: true, title: `${name}, no protection needed`, text: `With 20% noise, its ${r.score} is ${fix(a)} instead of ${fix(r.inputs[m].plain.mix.steps[0].score.mid)}. Neither regularization nor noisy copies did better on the rows that choose.` }
  const way = low(DEFENCES[v].name) === 'both' ? 'regularization and noisy copies' : low(DEFENCES[v].name), sure = g.low > 0
  return { good: sure, title: `${name}, protected by ${way}`, text: `With 20% noise, ${r.score} is ${fix(b)} instead of ${fix(a)} without protection. ${sure ? 'This is more than luck.' : 'The difference could be luck.'} ${cost(r)}` }
}

/** What the protection costs on clean data. */
export function cost(r: Result): string {
  const g = r.gain.clean
  return g.low > 0 ? `On clean data it is better, too (${fix(g.gain)} more).` : g.high < 0 ? `On clean data it costs ${fix(-g.gain)}.` : 'On clean data it makes no clear difference.'
}

/** Models that fall below guessing under noise, and those that stay strong. */
export function fragile(r: Result): string {
  const k = (m: ModelId) => at(r.levels, r.inputs[m].plain.mix.kept, 0.2), s = [...ORDER].sort((a, b) => k(a) - k(b)), worst = s[0], best = s[s.length - 1]
  return k(worst) <= 0 ? `${cap(THE[worst])} is worse than guessing with 20% noise, while ${THE[best]} keeps ${pct(k(best))} of its skill.` : `Without protection, ${THE[worst]} keeps ${pct(k(worst))} of its skill at 20% noise, and ${THE[best]} ${pct(k(best))}.`
}

export function weak(r: Result): string {
  const c = r.columns[0], d = c.models[r.best.m]
  return d <= 0.01 ? 'No single column is important enough to hurt the model alone.' : `When only “${nice(c.name)}” is wrong, ${THE[r.best.m]} loses ${pct(Math.min(1, d))} of its skill without protection${r.best.v === 'plain' ? '' : `, and ${pct(left(c.best))} with it`}.`
}

export interface Option { m: ModelId; v: Defence; score: number; clean: number; kept: number }
/** All models with all protections, for the noise that a person expects. */
export function rank(r: Result, kind: Kind, level: number): Option[] {
  return ORDER.flatMap((m) => GUARDS.map((v) => { const c = r.inputs[m][v][kind], s = scores(c); return { m, v, score: at(r.levels, s, level), clean: s[0], kept: at(r.levels, c.kept, level) } })).sort((a, b) => b.score - a.score)
}

/** Where wrong labels begin to cost at least a tenth of the skill. */
export function tolerance(levels: number[], c: Curve): number | null {
  const i = c.kept.findIndex((k, j) => j > 0 && k < 0.9 * c.kept[0])
  if (i < 0) return null
  const a = c.kept[i - 1], b = c.kept[i], goal = 0.9 * c.kept[0]
  return levels[i - 1] + ((a - goal) / (a - b)) * (levels[i] - levels[i - 1])
}
