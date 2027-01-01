import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from '../App'
import { fix, GUARDS, ORDER, type Cell, type FullStudy, type Result, type Study, type User } from '../api'
import { copies, exam, make } from '../toy'
import { at, cost, fragile, rank, tolerance, verdict, weak } from '../words'

const r = JSON.parse(readFileSync('src/test/study.json', 'utf8')) as Result, { m, v } = r.best, i20 = r.levels.indexOf(0.2)
const user: User = { id: 1, name: 'Saad Jadoon', email: 's@example.com', role: '', avatar: null, guest: false, key: null, since: '2027-01-01T00:00:00Z' }
const mid = (p: Result, a: typeof m, b: typeof v, i: number) => p.inputs[a][b].mix.steps[i].score.mid
const study = { id: 's1', name: 'Deposits', file: 'deposits.parquet', status: 'done', progress: 100, step: 'Finished', target: r.target, used: 0, created: '2027-01-01T10:00:00Z',
  summary: { target: r.target, task: r.task, score: r.score, base: r.base, best: r.best, clean: mid(r, m, v, 0), plain_clean: mid(r, m, 'plain', 0), at20: mid(r, m, v, i20), plain_at20: mid(r, m, 'plain', i20), kept: Object.fromEntries(ORDER.map((k) => [k, r.inputs[k].plain.mix.kept])), kept_best: r.inputs[m][v].mix.kept, levels: r.levels, weak: r.columns[0].name, suspects: r.suspects.count, rows: r.rows.train, gain: r.gain } } as unknown as Study
const full = { ...study, setup: { target: r.target, time: null, leave: [], size: 'quick' }, result: r } as unknown as FullStudy
const cells = [0, 0.05, 0.1].map((level) => ({ part: 'inputs', m: 'linear', v: 'plain', kind: 'mix', level, rep: 0, score: 0.8 - level, loss: 0.3 })) as unknown as Cell[]
const check = { id: 3, study_id: 's1', study: 'Deposits', source: 'example', name: 'Test rows', rows: 500, info: { guard: { state: 'careful', left: 0.85, expected: 0.74, clean: 0.8, columns: [{ name: 'age', kind: 'number', missing: 0.2, usual_missing: 0, strange: 0, moved: 0, gaps: 0.2, odd: 0, cost: 0.05, drifted: false, example: null }] }, score: 'AUC', real: 0.73, plain: 0.7, known: 500, counts: { no: 450, yes: 50 } }, created: '2027-01-01T10:00:00Z' }
let me: User | null, sent: [string, string, unknown][], running: boolean

beforeEach(() => {
  me = user; sent = []; running = false
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} }); window.scrollTo = () => undefined
  vi.stubGlobal('fetch', async (url: string, o: RequestInit = {}) => {
    const method = o.method ?? 'GET', body = typeof o.body === 'string' ? JSON.parse(o.body) : undefined, reply = (x: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(x), { status })
    if (method !== 'GET') { sent.push([method, url, body]); expect((o.headers as Record<string, string>)['X-NoiseLab']).toBe('1') }
    if (url === '/api/me') return reply({ user: me })
    if (url === '/api/auth/login') return reply({ detail: 'Email or password is not correct.' }, 401)
    if (url === '/api/auth/guest') { me = { ...user, guest: true }; return reply({ user: me }) }
    if (url.startsWith('/api/notices')) return method === 'POST' ? reply(null, 204) : reply([])
    if (url === '/api/samples') return reply([{ id: 'deposits', title: 'Deposits', about: 'Will the customer open a deposit?', text: 'Calls.', rows: 16000, source: 'Real' }])
    if (url === '/api/datasets/sample/deposits') return reply({ id: 'd1', name: 'deposits.parquet', rows: 16000, columns: [{ name: 'age', kind: 'number', unique: 70, missing: 0, values: [], task: 'number' }, { name: 'subscribed', kind: 'text', unique: 2, missing: 0, values: [['no', 14000], ['yes', 2000]], task: 'binary' }], preview: [['41', 'no']], suggested: { target: 'subscribed', time: null } }, 201)
    if (url === '/api/studies') return method === 'POST' ? reply({ ...study, status: 'running' }, 201) : reply([running ? { ...study, status: 'running', progress: 40, summary: null } : study])
    if (url === '/api/studies/s1') return reply(running ? { ...full, status: 'running', progress: 40, result: null } : full)
    if (url.startsWith('/api/studies/s1/live')) return reply({ status: 'running', progress: 40, step: 'Disturbing the inputs', cells: cells.slice(Number(url.split('=')[1])) })
    if (url === '/api/studies/s1/stop') return reply(null, 204)
    if (url === '/api/studies/s1/form') return reply([{ name: 'age', kind: 'number', value: 41, options: [] }])
    if (url === '/api/studies/s1/one') return reply({ prediction: 'no', chance_of_yes: 0.12 })
    if (url === '/api/studies/s1/example') return reply(check, 201)
    if (url === '/api/overview') return reply({ studies: [study], checks: [check] })
    if (url.startsWith('/api/checks/3')) return reply({ ...check, target: 'subscribed', columns: ['prediction', 'age'], rows_shown: [['no', 41]] })
    if (url.startsWith('/api/checks')) return reply([check])
    return reply({ detail: 'Not found' }, 404)
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)

test('values between two measured levels lie on the line', () => {
  expect(at([0, 0.1, 0.2], [1, 0.8, 0.4], 0)).toBe(1); expect(at([0, 0.1, 0.2], [1, 0.8, 0.4], 0.15)).toBeCloseTo(0.6); expect(at([0, 0.1, 0.2], [1, 0.8, 0.4], 0.9)).toBe(0.4)
  const curve = (kept: number[]) => ({ steps: [], kept, area: 0, half: null })
  expect(tolerance([0, 0.1, 0.2], curve([1, 0.95, 0.85]))).toBeCloseTo(0.15); expect(tolerance([0, 0.1, 0.2], curve([1, 0.98, 0.97]))).toBeNull()
})

test('the words follow from the numbers', () => {
  const g = (low: number, high: number) => ({ ...r, gain: { ...r.gain, noisy: { gain: 0.01, low, high } } }) as Result
  expect(verdict(g(0.005, 0.02)).text).toContain('more than luck'); expect(verdict(g(-0.01, 0.02)).text).toContain('could be luck')
  expect(cost({ ...r, gain: { ...r.gain, clean: { gain: -0.01, low: -0.02, high: -0.001 } } } as Result)).toBe('On clean data it costs 0.010.')
  expect(verdict({ ...r, best: { m, v: 'plain' } }).title).toContain('no protection needed')
  expect(fragile(r)).toMatch(/^(Without protection, t|T)he /); expect(weak(r)).toContain(r.columns[0].name.replaceAll('_', ' '))
})

test('the advisor ranks all sixteen combinations', () => {
  const o = rank(r, 'mix', 0.2); expect(o).toHaveLength(16)
  expect(o[0].score).toBe(Math.max(...ORDER.flatMap((a) => GUARDS.map((b) => mid(r, a, b, i20)))))
})

test('on the bench, noise hurts and voting protects', () => {
  const mean = (wrong: number, k: number) => [1, 2, 3, 4, 5].reduce((a, s) => a + exam(make(260, wrong, 0, s), k, 0), 0) / 5
  expect(mean(0, 1)).toBeGreaterThan(0.92); expect(mean(0.25, 1)).toBeLessThan(mean(0, 1) - 0.1); expect(mean(0.25, 15)).toBeGreaterThan(mean(0.25, 1) + 0.08)
  const d = make(50, 0.2, 0, 1); expect(copies(d, 2, 0.05, 1)).toHaveLength(150); expect(make(50, 0.2, 0, 1)).toEqual(d)
})

test('signed out people see the sign-in form, and a wrong password says so', async () => {
  me = null; open('/')
  await userEvent.type(await screen.findByLabelText('Email'), 'a@example.com'); await userEvent.type(screen.getByLabelText('Password'), 'wrong'); await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect((await screen.findByRole('alert')).textContent).toContain('not correct')
  await userEvent.click(screen.getByRole('button', { name: 'Continue as a guest' })); await screen.findByText('Best protection')
})

test('every side tab opens its page', async () => {
  open('/studies/s1'); await screen.findByText('What the protection is')
  for (const [tab, text] of [['Noisy inputs', 'Who stays strong?'], ['Wrong labels', 'Three ways to live with it'], ['Sensitive columns', 'Skill that is lost when one column is wrong'], ['Protection', 'Is the gain real?'], ['Advisor', 'What do you expect?'], ['Suspect labels', 'Look at these rows first'], ['Check new data', 'Check first, then predict']]) { await userEvent.click(screen.getAllByRole('link', { name: new RegExp(`^${tab}`) }).find((e) => e.closest('nav'))!); await screen.findByText(text) }
  await userEvent.click(screen.getByRole('link', { name: 'All studies' })); await screen.findByRole('heading', { level: 1, name: 'Studies' })
  const main = screen.getByRole('navigation', { name: 'Main' })
  for (const t of ['Data checks', 'Noise bench', 'Guide', 'Account', 'Home']) { await userEvent.click(within(main).getByRole('link', { name: t })); await screen.findByRole('heading', { level: 1, name: t }) }
})

test('the noise slider changes the numbers', async () => {
  open('/studies/s1'); const s = await screen.findByLabelText(/^Noise in/); fireEvent.change(s, { target: { value: '50' } })
  const last = r.levels.length - 1; expect((await screen.findAllByText(fix(mid(r, m, v, last)))).length).toBeGreaterThan(0); expect(screen.getAllByText(fix(mid(r, m, 'plain', last))).length).toBeGreaterThan(0)
})

test('a new study sends the setup', async () => {
  open('/new'); await userEvent.click(await screen.findByRole('button', { name: /Will the customer/ })); await userEvent.click(await screen.findByLabelText(/Normal/)); await userEvent.click(screen.getByRole('button', { name: 'Start the study' }))
  await waitFor(() => expect(sent.at(-1)).toEqual(['POST', '/api/studies', { dataset_id: 'd1', name: 'Deposits', target: 'subscribed', time: null, leave: [], size: 'normal' }]))
})

test('a running study shows its progress and can be stopped', async () => {
  running = true; open('/studies/s1'); await screen.findByText('The study is running'); await screen.findByText(/3 measurements so far/)
  await userEvent.click(screen.getByRole('button', { name: 'Stop' })); await waitFor(() => expect(sent.at(-1)![1]).toBe('/api/studies/s1/stop'))
})

test('test rows can be disturbed and checked, and one row predicted', async () => {
  open('/studies/s1/check'); await userEvent.click(await screen.findByRole('tab', { name: 'One row' })); await userEvent.click(await screen.findByRole('button', { name: 'Predict' })); await waitFor(() => expect(sent.at(-1)).toEqual(['POST', '/api/studies/s1/one', { values: { age: 41 } }]))
  await userEvent.click(screen.getByRole('tab', { name: 'Try it with noise' })); await userEvent.click(screen.getByRole('button', { name: /^Check 500/ })); await screen.findByText('Column by column'); expect(sent.at(-1)![1]).toBe('/api/studies/s1/example')
})
