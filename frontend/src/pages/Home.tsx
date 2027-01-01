import { useEffect, useState } from 'react'
import { ArrowRight, Columns3, Database, Plus, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api, DEFENCES, fix, low, MODELS, nice, num, pct, type Check, type Sample, type Study } from '../api'
import { useSession } from '../session'
import { Left, Wave } from '../parts/charts'
import { Card, Empty, Loading } from '../parts/ui'
import { CheckTable } from './Checks'
import { StudyTable } from './Studies'

export default function Home() {
  const { user, studies } = useSession(), [d, setD] = useState<{ studies: Study[]; checks: Check[] } | null>(null), [samples, setSamples] = useState<Sample[]>([]), [error, setError] = useState(''), [noise, setNoise] = useState(0.2), [which, setWhich] = useState('')
  useEffect(() => { api.overview().then(setD, (e: Error) => setError(e.message)) }, [studies])
  useEffect(() => { api.samples().then(setSamples, () => undefined) }, [])
  if (error) return <p className="alert" role="alert">{error}</p>
  if (!d) return <Loading rows={4} />
  if (!d.studies.length) return (
    <><section className="hero"><div><h2>{user!.guest ? 'Real data are never clean' : `Real data are never clean, ${user!.name.split(' ')[0]}`}</h2><p>Values get lost, land in the wrong row, or are inexact. Labels are wrong. NoiseLab adds this dirt on purpose, measures the damage, and builds a model that can take it.</p><Link to="/new" className="btn main big"><Plus size={19} />Use my own table</Link></div><Wave level={0.28} height={170} /></section>
      <div className="three">{samples.map((s) => <Link key={s.id} to={`/new?sample=${s.id}`} className="card starter"><h2>{s.about}</h2><p>{s.text}</p><small>{num(s.rows)} rows. {s.source}.</small><strong>Open {s.title.toLowerCase()}<ArrowRight size={17} /></strong></Link>)}</div>
      <div className="three plain-three"><div><Database size={22} /><h3>Measure</h3><p>Four models, four kinds of noise in the inputs, wrong labels in the training.</p></div><div><Columns3 size={22} /><h3>Find the weak spot</h3><p>Every column is disturbed alone. You see which ones must be right.</p></div><div><ShieldCheck size={22} /><h3>Protect</h3><p>Regularization and noisy copies, tested on rows that nobody has seen.</p></div></div></>
  )
  const ready = d.studies.filter((s) => s.summary), p = ready.find((x) => x.id === which) ?? ready[0], s = p?.summary
  return (
    <>{s ? <section className="card dial"><div className="dial-head"><div><h2>{p.name}</h2><p className="muted">How much skill is left when the inputs get noisy</p></div><div className="row">{ready.length > 1 && <select aria-label="Study" value={p.id} onChange={(e) => setWhich(e.target.value)}>{ready.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}<Link to={`/studies/${p.id}`} className="btn">Open<ArrowRight size={17} /></Link></div></div>
      <div className="dial-body"><div><Wave level={noise} height={140} /><label className="slider"><span>Noise<b>{pct(noise)}</b></span><input type="range" min={0} max={50} value={Math.round(noise * 100)} aria-label="Noise in percent" style={{ '--v': pct(noise * 2) } as React.CSSProperties} onChange={(e) => setNoise(Number(e.target.value) / 100)} /></label></div><Left levels={s.levels} kept={s.kept} level={noise} best={s.best.v === 'plain' ? undefined : s.kept_best} name={`${MODELS[s.best.m]}, protected`} /></div></section>
      : <Card><Empty icon={<Database size={26} />} title="The first study is running" text="Its result appears here. Open it to watch the measurements.">{d.studies[0] && <Link to={`/studies/${d.studies[0].id}`} className="btn main">Open the study</Link>}</Empty></Card>}
      {s && <div className="three"><Link to={`/studies/${p.id}/protection`} className="card fact"><ShieldCheck size={22} /><p>Best protection</p><strong>{DEFENCES[s.best.v].name}</strong><small>{s.score} at 20% noise: {fix(s.plain_at20)} before, {fix(s.at20)} now</small></Link><Link to={`/studies/${p.id}/columns`} className="card fact"><Columns3 size={22} /><p>Most sensitive column</p><strong>{nice(s.weak ?? 'none')}</strong><small>Look after it first</small></Link><Link to={`/studies/${p.id}/suspects`} className="card fact"><Database size={22} /><p>Suspect labels</p><strong>{num(s.suspects)}</strong><small>of {num(s.rows)} training rows, for {low(nice(s.target))}</small></Link></div>}
      <Card title="Studies" aside={<Link to="/studies" className="more">See all</Link>} className="flush"><StudyTable list={d.studies.slice(0, 5)} /></Card>{d.checks.length > 0 && <Card title="Data checks" aside={<Link to="/checks" className="more">See all</Link>} className="flush"><CheckTable list={d.checks} study /></Card>}</>
  )
}
