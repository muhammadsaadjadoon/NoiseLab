import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Code, Copy, FlaskConical, PencilLine, Upload } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { api, DEFENCES, fine, KINDS, low, nice, num, pct, type Check, type Field, type FullStudy, type Kind } from '../api'
import { THE } from '../words'
import { useSession } from '../session'
import { Card, Drop, Loading } from '../parts/ui'
import { CheckTable } from './Checks'

const WAYS = [['file', 'File', Upload], ['example', 'Try it with noise', FlaskConical], ['form', 'One row', PencilLine], ['api', 'Program', Code]] as const
export default function CheckData({ study, onChange }: { study: FullStudy; onChange: () => void }) {
  const { toast } = useSession(), go = useNavigate(), r = study.result!, [way, setWay] = useState<(typeof WAYS)[number][0]>('file'), [busy, setBusy] = useState(''), [list, setList] = useState<Check[] | null>(null), [kind, setKind] = useState<Kind>('missing'), [level, setLevel] = useState(0.2)
  const load = useCallback(() => { api.checks(study.id).then(setList, () => undefined) }, [study.id])
  useEffect(load, [load])
  const send = async (work: () => Promise<Check>, what: string) => { setBusy(what); try { const b = await work(); onChange(); go(`/checks/${b.id}`) } catch (e) { toast((e as Error).message, true); setBusy('') } }
  return (
    <div className="stack"><Card title="Check first, then predict" text={`New rows are compared with the training data, column by column. Then ${THE[r.best.m]} scores them (${low(DEFENCES[r.best.v].name)}).`}><div className="tabs" role="tablist" aria-label="Way">{WAYS.map(([v, s, I]) => <button key={v} type="button" role="tab" aria-selected={way === v} onClick={() => setWay(v)}><I size={18} />{s}</button>)}</div>
      {way === 'file' ? <Drop small busy={busy} text={`The same columns as the training table. If “${r.target}” is filled in, the real quality is measured, too.`} onFile={(f) => send(() => api.send(study.id, f), `Checking ${f.name}`)} />
        : way === 'example' ? <div className="ask"><p>Take the next 500 test rows and disturb them. You see what the check notices, what it expects, and what really happens.</p><div className="fields"><label className="field"><span>Kind of noise</span><select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>{r.kinds.map((k) => <option key={k} value={k}>{KINDS[k].name}</option>)}</select></label><label className="slider"><span>Noise<b>{pct(level)}</b></span><input type="range" min={0} max={60} value={Math.round(level * 100)} aria-label="Noise in percent" style={{ '--v': pct(level / 0.6) } as React.CSSProperties} onChange={(e) => setLevel(Number(e.target.value) / 100)} /></label></div><button type="button" className="btn main" disabled={!!busy} onClick={() => send(() => api.example(study.id, kind, level), 'Checking')}>{busy || 'Check 500 rows'}</button></div>
          : way === 'form' ? <OneRow study={study} /> : <ApiHelp study={study} />}</Card><Card title="Checks of this study" className="flush">{list ? <CheckTable list={list} /> : <Loading />}</Card></div>
  )
}

function OneRow({ study }: { study: FullStudy }) {
  const { toast } = useSession(), [fields, setFields] = useState<Field[] | null>(null), [v, setV] = useState<Record<string, string>>({}), [out, setOut] = useState<Record<string, string | number> | null>(null)
  useEffect(() => { api.form(study.id).then((f) => { setFields(f); setV(Object.fromEntries(f.map((x) => [x.name, String(x.value)]))) }, (e: Error) => toast(e.message, true)) }, [study.id, toast])
  const send = async (e: FormEvent) => { e.preventDefault(); try { setOut(await api.one(study.id, Object.fromEntries(fields!.map((f) => [f.name, v[f.name] === '' ? null : f.kind === 'number' ? Number(v[f.name]) : v[f.name]])))) } catch (x) { toast((x as Error).message, true) } }
  if (!fields) return <Loading />
  return <form onSubmit={send} className="one"><div className="fields three-fields">{fields.map((f) => <label key={f.name} className="field"><span>{nice(f.name)}</span>{f.kind === 'number' ? <input type="number" step="any" value={v[f.name]} onChange={(e) => setV({ ...v, [f.name]: e.target.value })} /> : <><input list={`o-${f.name}`} value={v[f.name]} onChange={(e) => setV({ ...v, [f.name]: e.target.value })} /><datalist id={`o-${f.name}`}>{f.options.map((o) => <option key={o} value={o} />)}</datalist></>}</label>)}</div><div className="answer" role="status">{out ? <><span>{nice(study.target)}</span><strong>{typeof out.prediction === 'number' ? fine(out.prediction) : out.prediction}</strong><dl>{Object.entries(out).filter(([k]) => k !== 'prediction').map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{pct(x as number, 1)}</dd></div>)}</dl></> : <p className="muted">Empty a field or type nonsense, and see how little the prediction moves. Nothing is stored.</p>}<button className="btn main">Predict</button></div></form>
}

function ApiHelp({ study }: { study: FullStudy }) {
  const { toast } = useSession(), code = `import requests\n\nr = requests.post(\n    "${location.origin}/api/v1/studies/${study.id}/check",\n    headers={"Authorization": "Bearer YOUR_KEY"},\n    json={"rows": [{"column": "value"}]},\n).json()\nprint(r["state"], r["skill_left"])  # good, careful or stop\nprint(r["results"])`
  return <div className="ask"><p>Other programs send rows, and get a verdict about the data together with the predictions. Up to {num(5000)} rows in one call.</p><pre tabIndex={0}>{code}</pre><div className="row"><button type="button" className="btn main" onClick={() => { navigator.clipboard?.writeText(code).then(() => toast('Copied.'), () => toast('Copying is blocked. Select the text instead.', true)) }}><Copy size={17} />Copy</button><Link to="/account?tab=api" className="btn">Get a key</Link><a href={`/api/studies/${study.id}/protected_model.py`} className="btn" download>Train it without NoiseLab</a></div></div>
}
