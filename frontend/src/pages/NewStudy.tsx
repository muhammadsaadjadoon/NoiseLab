import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api, num, pct, type Dataset, type Sample, type Size } from '../api'
import { useSession } from '../session'
import { Card, Drop } from '../parts/ui'

const SIZES: [Size, string, string][] = [['quick', 'Quick', 'Learns from up to 3,000 rows, 3 draws of noise'], ['normal', 'Normal', 'Up to 6,000 rows, 5 draws of noise'], ['thorough', 'Thorough', 'Up to 12,000 rows, 10 draws of noise']]
const TASKS = { binary: 'Two outcomes, measured with AUC', classes: 'Several classes, measured with accuracy', number: 'A number, measured with R²' }

export default function NewStudy() {
  const { refresh } = useSession(), go = useNavigate(), [query] = useSearchParams(), asked = useRef(''), [samples, setSamples] = useState<Sample[]>([]), [d, setD] = useState<Dataset | null>(null), [busy, setBusy] = useState(''), [error, setError] = useState('')
  const [name, setName] = useState(''), [target, setTarget] = useState(''), [time, setTime] = useState(''), [leave, setLeave] = useState<string[]>([]), [size, setSize] = useState<Size>('quick')
  const open = useCallback(async (work: () => Promise<Dataset>, what: string, title: string) => { setBusy(what); setError(''); try { const x = await work(); setD(x); setName(title); setTarget(x.suggested.target ?? ''); setTime(x.suggested.time ?? ''); setLeave([]) } catch (e) { setError((e as Error).message) } finally { setBusy('') } }, [])
  const sample = useCallback((s: Sample) => open(() => api.sample(s.id), `Opening ${s.title.toLowerCase()}`, s.title), [open])
  useEffect(() => { api.samples().then((all) => { setSamples(all); const s = all.find((x) => x.id === query.get('sample')); if (s && asked.current !== s.id) { asked.current = s.id; sample(s) } }, () => undefined) }, [query, sample])
  const upload = (f: File) => open(() => api.upload(f), `Reading ${f.name}`, f.name.replace(/\.[^.]+$/, '').replaceAll(/[_-]+/g, ' '))
  if (!d) return (
    <>{error && <p className="alert" role="alert">{error}</p>}<div className="two"><Card title="Your table" text="One row for each case, and one column with what the model should predict."><Drop busy={busy} text="CSV, Excel or Parquet, up to 100 MB" onFile={upload} /><p className="muted">At least 600 rows. The file stays on this computer.</p></Card><Card title="Real examples"><ul className="examples">{samples.map((s) => <li key={s.id}><button type="button" disabled={!!busy} onClick={() => sample(s)}><span><strong>{s.about}</strong><small>{s.text} {num(s.rows)} rows. {s.source}.</small></span><ArrowRight size={18} /></button></li>)}</ul></Card></div></>
  )
  const col = d.columns.find((c) => c.name === target), inputs = d.columns.filter((c) => c.name !== target && c.name !== time)
  const start = async () => { setBusy('Checking your choices'); setError(''); try { const r = await api.create({ dataset_id: d.id, name: name.trim() || d.name, target, time: time || null, leave, size }); refresh(); go(`/studies/${r.id}`) } catch (e) { setError((e as Error).message); setBusy(''); window.scrollTo({ top: 0, behavior: 'smooth' }) } }
  return (
    <>{error && <p className="alert" role="alert">{error}</p>}<div className="toolbar"><p className="file-line"><strong>{d.name}</strong>{num(d.rows)} rows, {num(d.columns.length)} columns</p><button type="button" className="btn" onClick={() => setD(null)}><ArrowLeft size={17} />Other file</button></div>
      <div className="main-side"><div className="stack"><Card title="What should the model predict?"><div className="fields"><label className="field"><span>Target</span><select value={target} onChange={(e) => setTarget(e.target.value)}><option value="" disabled>Choose a column</option>{d.columns.filter((c) => c.task).map((c) => <option key={c.name}>{c.name}</option>)}</select>{col?.task && <small>{TASKS[col.task]}{col.values.length > 0 && `. ${col.values.slice(0, 4).map((v) => `${v.value} ${pct(v.share)}`).join(', ')}`}</small>}</label>
        <label className="field"><span>Order of time</span><select value={time} onChange={(e) => setTime(e.target.value)}><option value="">No time column</option>{d.columns.filter((c) => c.kind === 'date').map((c) => <option key={c.name}>{c.name}</option>)}</select><small>With time, the newest 25% of the rows are the test.</small></label></div></Card>
        <Card title="Inputs" text="Switch off columns that are only known after the outcome."><div className="chips">{inputs.map((c) => { const on = !leave.includes(c.name); return <button key={c.name} type="button" aria-pressed={on} onClick={() => setLeave(on ? [...leave, c.name] : leave.filter((x) => x !== c.name))}>{c.name}</button> })}</div></Card>
        <Card title="First rows" className="flush"><div className="table-box"><table className="list tight"><thead><tr>{d.columns.map((c) => <th key={c.name} scope="col">{c.name}</th>)}</tr></thead><tbody>{d.preview.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v ?? ''}</td>)}</tr>)}</tbody></table></div></Card></div>
        <Card title="Study" className="sticky"><label className="field"><span>Name</span><input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label><fieldset className="sizes"><legend>Length</legend>{SIZES.map(([k, s, t]) => <label key={k}><input type="radio" name="size" checked={size === k} onChange={() => setSize(k)} /><span><strong>{s}</strong><small>{t}</small></span></label>)}</fieldset><p className="muted">Four models, four protections, four kinds of noise, and wrong labels. A quick study takes about one or two minutes.</p><button type="button" className="btn main big" disabled={!!busy || !col?.task || leave.length >= inputs.length} onClick={start}>{busy || 'Start the study'}{!busy && <ArrowRight size={18} />}</button></Card></div></>
  )
}
