import { useCallback, useEffect, useRef, useState } from 'react'
import { Ellipsis, FileText, Square, TriangleAlert } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, fix, KINDS, MODELS, num, ORDER, type Cell, type FullStudy } from '../api'
import { useSession } from '../session'
import { Curves } from '../parts/charts'
import { Card, Dialog, Empty, Loading, useOutside } from '../parts/ui'
import { SECTIONS } from '../parts/Shell'
import SummaryPage from './Summary'
import Inputs from './Inputs'
import Labels from './Labels'
import Columns from './Columns'
import Protection from './Protection'
import Advisor from './Advisor'
import Suspects from './Suspects'
import CheckData from './CheckData'

export default function StudyPage() {
  const { id = '', tab = '' } = useParams(), { toast, refresh } = useSession(), go = useNavigate(), [s, setS] = useState<FullStudy | null>(null), [error, setError] = useState(''), [menu, setMenu] = useState(false), [ask, setAsk] = useState<'' | 'rename' | 'delete'>(''), [name, setName] = useState('')
  const box = useOutside(menu, useCallback(() => setMenu(false), [])), load = useCallback(() => api.study(id).then(setS, (e: Error) => setError(e.message)), [id])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (s) document.title = `${tab ? `${SECTIONS.find(([k]) => k === tab)?.[1]}, ` : ''}${s.name} | NoiseLab` }, [s, tab])
  const ended = useCallback(() => { load(); refresh() }, [load, refresh])
  if (error) return <Card><Empty icon={<FileText size={26} />} title="This study cannot be opened" text={error}><Link to="/studies" className="btn main">All studies</Link></Empty></Card>
  if (!s) return <Loading rows={5} />
  const run = async (work: () => Promise<unknown>, after?: () => void) => { try { await work(); after?.() } catch (e) { toast((e as Error).message, true) } }, again = () => run(() => api.rerun(id), () => { setMenu(false); ended() }), r = s.result
  const actions = <div className="row">{r && <Link to={`/studies/${id}/report`} className="btn"><FileText size={17} />Report</Link>}<div ref={box} className="bell"><button type="button" className="btn square" aria-label="More actions" aria-expanded={menu} onClick={() => setMenu(!menu)}><Ellipsis size={19} /></button>{menu && <div className="menu"><button type="button" onClick={() => { setName(s.name); setAsk('rename'); setMenu(false) }}>Rename</button>{r && <><a href={`/api/studies/${id}/protected_model.py`} download>Download Python script</a><a href={`/api/studies/${id}/measurements.csv`} download>Download all measurements</a></>}<a href={`/api/studies/${id}/data.csv`} download>Download the table</a>{s.status !== 'running' && <button type="button" onClick={again}>Run again</button>}<button type="button" className="bad-text" onClick={() => { setAsk('delete'); setMenu(false) }}>Delete</button></div>}</div></div>
  return (
    <>{s.status === 'running' ? <Live key={s.id} study={s} onEnd={ended} /> : s.status === 'failed' ? <Card title={s.name} aside={actions}><Empty icon={<TriangleAlert size={26} />} title="This study has no result" text={s.step}><button type="button" className="btn main" onClick={again}>Run again</button></Empty></Card>
      : r && (tab === 'inputs' ? <Inputs r={r} /> : tab === 'labels' ? <Labels r={r} /> : tab === 'columns' ? <Columns r={r} /> : tab === 'protection' ? <Protection r={r} /> : tab === 'advisor' ? <Advisor r={r} /> : tab === 'suspects' ? <Suspects r={r} id={id} /> : tab === 'check' ? <CheckData study={s} onChange={ended} /> : <SummaryPage r={r} id={id} actions={actions} />)}
      {ask === 'rename' && <Dialog title="Rename study" onClose={() => setAsk('')}><form onSubmit={(e) => { e.preventDefault(); run(() => api.rename(id, name), () => { setAsk(''); ended() }) }}><label className="field"><span>Name</span><input value={name} maxLength={120} required onChange={(e) => setName(e.target.value)} /></label><button className="btn main">Save</button></form></Dialog>}
      {ask === 'delete' && <Dialog title="Delete this study?" onClose={() => setAsk('')}><p>All measurements, the protected model, and {num(s.used)} checked rows will be gone. This cannot be undone.</p><div className="row"><button type="button" className="btn danger" onClick={() => run(() => api.deleteStudy(id), () => { refresh(); go('/studies'); toast('Study deleted.') })}>Delete</button><button type="button" className="btn" onClick={() => setAsk('')}>Keep it</button></div></Dialog>}</>
  )
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
function Live({ study, onEnd }: { study: FullStudy; onEnd: () => void }) {
  const { toast } = useSession(), [cells, setCells] = useState<Cell[]>([]), [now, setNow] = useState({ progress: study.progress, step: study.step }), [stopping, setStopping] = useState(false), count = useRef(0)
  useEffect(() => {
    let on = true, t = 0
    const look = async () => { try { const v = await api.live(study.id, count.current); if (!on) return; if (v.cells.length) { count.current += v.cells.length; setCells((a) => [...a, ...v.cells]) } setNow({ progress: v.progress, step: v.step }); if (v.status !== 'running') { onEnd(); return } } catch { /* try again */ } if (on) t = window.setTimeout(look, 800) }
    look()
    return () => { on = false; clearTimeout(t) }
  }, [study.id, onEnd])
  const lines = (part: Cell['part'], kind: string) => ORDER.map((m) => { const c = cells.filter((q) => q.part === part && q.m === m && q.v === 'plain' && (q.kind === kind || q.level === 0)), ls = [...new Set(c.map((q) => q.level))].sort((a, b) => a - b); return { id: m, name: MODELS[m], pts: ls.map((x) => ({ x, y: mean(c.filter((q) => q.level === x).map((q) => q.score)) })) } }).filter((l) => l.pts.length > 1)
  const a = lines('inputs', 'mix'), b = lines('labels', 'flip'), wait = (text: string) => <p className="waiting">{text}</p>
  return <div className="stack"><Card title="The study is running" text={now.step} aside={<button type="button" className="btn" disabled={stopping} onClick={() => { setStopping(true); api.stop(study.id).catch((e: Error) => { toast(e.message, true); setStopping(false) }) }}><Square size={15} />{stopping ? 'Stopping' : 'Stop'}</button>}><progress max={100} value={now.progress} aria-label="Progress" /><p className="muted">{num(cells.length)} measurements so far. You can leave this page.</p></Card><div className="two"><Card title="Noisy inputs" text={KINDS.mix.name}>{a.length ? <Curves lines={a} height={330} xName="Noise in the inputs" yText={fix} /> : wait('The models are in training.')}</Card><Card title="Wrong labels">{b.length ? <Curves lines={b} height={330} xName="Wrong labels in the training" yText={fix} /> : wait('This comes after the noisy inputs.')}</Card></div></div>
}
