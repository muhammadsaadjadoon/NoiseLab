export type ModelId = 'linear' | 'forest' | 'boost' | 'net'
export type Defence = 'plain' | 'regular' | 'augment' | 'both'
export type Cure = 'plain' | 'regular' | 'clean'
export type Kind = 'mix' | 'missing' | 'swap' | 'blur'
export type LabelKind = 'flip' | 'hide'
export type Task = 'binary' | 'classes' | 'number'
export type Verdict = 'good' | 'careful' | 'stop'
export type Values = Record<string, number | string | null>
export interface User { id: number; name: string; email: string | null; role: string; avatar: string | null; guest: boolean; key: string | null; since: string }
export interface Cell { part: 'inputs' | 'labels'; m: ModelId; v: string; kind: Kind | LabelKind; level: number; score: number }
export interface Curve { steps: { score: { mid: number; low: number; high: number }; loss: number }[]; kept: number[]; area: number; half: number | null }
export interface Gain { gain: number; low: number; high: number }
export interface ColumnDamage { name: string; models: Record<ModelId, number>; best: number; swap: number[]; missing: number[] }
export interface Suspect { row: number; given: string | number; likely: string | number; sure: number | null; values: Values }
export interface Result {
  target: string; task: Task; classes: string[]; score: string; loss: string; base: number; time: string | null; by_time: boolean; rows: { train: number; choose: number; test: number; all: number }; repeats: number; label_repeats: number
  levels: number[]; label_levels: number[]; kinds: Kind[]; label_kinds: LabelKind[]; brakes: Record<ModelId, { usual: string; chosen: string; steady: string }>
  inputs: Record<ModelId, Record<Defence, Record<Kind, Curve>>>; labels: Record<ModelId, Record<Cure, Partial<Record<LabelKind, Curve>>>>; finding: Partial<Record<LabelKind, { level: number; flagged: number | null; right: number | null; caught: number | null }[]>>
  columns: ColumnDamage[]; damage_levels: number[]; best: { m: ModelId; v: Defence }; unprotected: ModelId; gain: { clean: Gain; noisy: Gain }; suspects: { count: number; rows: number; listed: Suspect[] }; notes: string[]
}
export interface Summary { target: string; task: Task; score: string; base: number; best: { m: ModelId; v: Defence }; clean: number; plain_clean: number; at20: number; plain_at20: number; kept: Record<ModelId, number[]>; kept_best: number[]; levels: number[]; weak: string | null; suspects: number; rows: number; gain: Gain }
export interface Study { id: string; name: string; file: string; status: 'running' | 'done' | 'failed'; progress: number; step: string; summary: Summary | null; target: string; used: number; created: string }
export type Size = 'quick' | 'normal' | 'thorough'
export interface Setup { target: string; time: string | null; leave: string[]; size: Size }
export interface FullStudy extends Study { setup: Setup; result: Result | null }
export interface Column { name: string; kind: 'date' | 'text' | 'number'; unique: number; missing: number; values: { value: string; count: number; share: number }[]; task: Task | null }
export interface Dataset { id: string; name: string; rows: number; columns: Column[]; preview: (string | null)[][]; suggested: { target: string | null; time: string | null } }
export interface Sample { id: string; title: string; about: string; text: string; rows: number; source: string }
export interface GuardColumn { name: string; kind: 'number' | 'text'; missing: number; strange: number; moved: number; example: string | null; usual_missing: number; gaps: number; odd: number; cost: number; drifted: boolean }
export interface Guard { columns: GuardColumn[]; left: number; expected: number; clean: number; state: Verdict }
export interface Check { id: number; study_id: string; study: string; source: 'file' | 'example' | 'api'; name: string; rows: number; info: { guard: Guard; score: string; real?: number; plain?: number; known?: number; mean?: number; low?: number; high?: number; counts?: Record<string, number> }; created: string }
export interface FullCheck extends Check { target: string; columns: string[]; rows_shown: (string | number | null)[][] }
export interface Notice { id: number; study_id: string | null; study: string | null; kind: 'done' | 'failed'; text: string; seen: boolean; created: string }
export interface Field { name: string; kind: 'number' | 'text'; value: string | number; options: string[] }

export class ApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let r: Response
  const form = body instanceof FormData
  try {
    r = await fetch(path, { method, credentials: 'same-origin', headers: { 'X-NoiseLab': '1', ...(body && !form ? { 'Content-Type': 'application/json' } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined })
  } catch { throw new ApiError('NoiseLab is not answering. Check that the program is still running.', 0) }
  if (r.status === 204) return undefined as T
  const data = await r.json().catch(() => null)
  if (!r.ok) {
    if (r.status === 401 && !path.startsWith('/api/auth')) window.dispatchEvent(new Event('noiselab-signed-out'))
    const d = data?.detail
    throw new ApiError(typeof d === 'string' ? d : Array.isArray(d) ? String(d[0]?.msg ?? '').replace(/^Value error, /, '') || 'Check your entries.' : 'Something went wrong. Try again.', r.status)
  }
  return data as T
}
const file = (f: File) => { const d = new FormData(); d.append('file', f); return d }

export const api = {
  me: () => call<{ user: User | null }>('/api/me'),
  register: (b: { name: string; email: string; password: string }) => call<{ user: User }>('/api/auth/register', 'POST', b),
  login: (b: { email: string; password: string }) => call<{ user: User }>('/api/auth/login', 'POST', b),
  guest: () => call<{ user: User }>('/api/auth/guest', 'POST'),
  logout: () => call<void>('/api/auth/logout', 'POST'),
  profile: (b: { name?: string; role?: string; avatar?: string }) => call<{ user: User }>('/api/me', 'PATCH', b),
  password: (b: { current: string; new: string }) => call<void>('/api/me/password', 'POST', b),
  remove: (password: string) => call<void>('/api/me/delete', 'POST', { password }),
  key: () => call<{ key: string; user: User }>('/api/me/key', 'POST'),
  dropKey: () => call<{ user: User }>('/api/me/key', 'DELETE'),
  samples: () => call<Sample[]>('/api/samples'),
  sample: (id: string) => call<Dataset>(`/api/datasets/sample/${id}`, 'POST'),
  upload: (f: File) => call<Dataset>('/api/datasets', 'POST', file(f)),
  studies: () => call<Study[]>('/api/studies'),
  study: (id: string) => call<FullStudy>(`/api/studies/${id}`),
  live: (id: string, after: number) => call<{ status: Study['status']; progress: number; step: string; cells: Cell[] }>(`/api/studies/${id}/live?after=${after}`),
  create: (b: Setup & { dataset_id: string; name: string }) => call<Study>('/api/studies', 'POST', b),
  rename: (id: string, name: string) => call<Study>(`/api/studies/${id}`, 'PATCH', { name }),
  stop: (id: string) => call<void>(`/api/studies/${id}/stop`, 'POST'),
  rerun: (id: string) => call<Study>(`/api/studies/${id}/rerun`, 'POST'),
  deleteStudy: (id: string) => call<void>(`/api/studies/${id}`, 'DELETE'),
  overview: () => call<{ studies: Study[]; checks: Check[] }>('/api/overview'),
  notices: () => call<Notice[]>('/api/notices'),
  seen: () => call<void>('/api/notices/seen', 'POST'),
  checks: (study = '') => call<Check[]>(`/api/checks${study ? `?study=${study}` : ''}`),
  check: (id: number, skip = 0) => call<FullCheck>(`/api/checks/${id}?skip=${skip}&take=20`),
  deleteCheck: (id: number) => call<void>(`/api/checks/${id}`, 'DELETE'),
  send: (id: string, f: File) => call<Check>(`/api/studies/${id}/check`, 'POST', file(f)),
  example: (id: string, kind: Kind, level: number) => call<Check>(`/api/studies/${id}/example`, 'POST', { kind, level }),
  form: (id: string) => call<Field[]>(`/api/studies/${id}/form`),
  one: (id: string, values: Values) => call<Record<string, string | number>>(`/api/studies/${id}/one`, 'POST', { values }),
}

export const ORDER: ModelId[] = ['linear', 'forest', 'boost', 'net']
export const MODELS: Record<ModelId, string> = { linear: 'Linear model', forest: 'Random forest', boost: 'Boosted trees', net: 'Neural network' }
export const GUARDS: Defence[] = ['plain', 'regular', 'augment', 'both']
export const DEFENCES: Record<Defence, { name: string; what: string }> = {
  plain: { name: 'No protection', what: 'The usual settings, trained on the data as they are.' },
  regular: { name: 'Regularization', what: 'A brake that stops the model from trusting small details.' },
  augment: { name: 'Noisy copies', what: 'The training data are added twice more, with 15% and 35% noise.' },
  both: { name: 'Both', what: 'The brake and the noisy copies together.' },
}
export const CURE: Cure[] = ['plain', 'regular', 'clean']
export const CURES: Record<Cure, string> = { plain: 'No protection', regular: 'Regularization', clean: 'Suspect labels removed' }
export const KINDS: Record<Kind, { name: string; short: string; what: string }> = {
  mix: { name: 'All kinds together', short: 'All kinds', what: 'Every value is hit with this chance. It gets lost, comes from another row, or is inexact.' },
  missing: { name: 'Missing values', short: 'Missing', what: 'This share of the values is lost.' },
  swap: { name: 'Values of another row', short: 'Swapped', what: 'This share of the values belongs to another row. They look perfectly normal.' },
  blur: { name: 'Inexact values', short: 'Inexact', what: 'Every number gets a random error of this size, compared with its usual spread. This share of the texts has a typo.' },
}
export const LABEL_KINDS: Record<LabelKind, { name: string; what: string }> = { flip: { name: 'Wrong labels', what: 'This share of the training rows has a wrong label.' }, hide: { name: 'Overlooked cases', what: 'This share of the cases with the event is recorded as if nothing had happened.' } }
export const STATES: Record<Verdict, { name: string; what: string }> = { good: { name: 'Nothing unusual', what: 'The data look like the training data, or the differences hardly matter. Wrong values that look normal cannot be seen.' }, careful: { name: 'Use with care', what: 'The data have gaps or strange values that will cost some quality.' }, stop: { name: 'Repair first', what: 'The data have so many gaps or strange values that the predictions are not worth much.' } }
export const num = (v: number, d = 0) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
export const pct = (v: number, d = 0) => `${num(v * 100, d)}%`
export const fix = (v: number) => num(v, 3)
/** A loss or a value with a sensible number of digits for its size. */
export const fine = (v: number) => num(v, Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 100 ? 1 : Math.abs(v) >= 10 ? 2 : 3)
export const show = (v: number | string | null | undefined) => (v === null || v === undefined || v === '' ? '' : typeof v === 'string' ? v : v.toLocaleString('en-US', { maximumFractionDigits: 4, useGrouping: Math.abs(v) >= 10000 }))
export const day = (s: string) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
export function ago(s: string) {
  const m = (Date.now() - new Date(s).getTime()) / 60000
  return m < 1 ? 'just now' : m < 60 ? `${Math.floor(m)} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : day(s)
}
/** A name inside a sentence. */
export const low = (s: string) => s[0].toLowerCase() + s.slice(1)
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`
export const nice = (s: string) => s.replaceAll('_', ' ')
export const list = (v: string[]) => (v.length < 2 ? v.join('') : `${v.slice(0, -1).join(', ')} and ${v[v.length - 1]}`)
