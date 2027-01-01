import { useEffect, useState } from 'react'
import { ArrowLeft, Printer } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { api, CURE, CURES, day, DEFENCES, fine, fix, GUARDS, MODELS, nice, num, ORDER, pct, type FullStudy } from '../api'
import { fragile, left, verdict, weak } from '../words'
import { Curves, Mark, signed } from '../parts/charts'
import { Loading } from '../parts/ui'

export default function Report() {
  const { id = '' } = useParams(), [p, setP] = useState<FullStudy | null>(null), [error, setError] = useState('')
  useEffect(() => { api.study(id).then((x) => { setP(x); document.title = `${x.name}, robustness report` }, (e: Error) => setError(e.message)) }, [id])
  if (error || (p && !p.result)) return <p className="alert">{error || 'The study is not finished.'} <Link to={`/studies/${id}`}>Back</Link></p>
  if (!p) return <Loading rows={6} />
  const r = p.result!, v = verdict(r), i = r.levels.indexOf(0.2), j = r.label_levels.indexOf(0.2), g = r.gain.noisy
  return (
    <div className="report"><div className="report-bar"><Link to={`/studies/${id}`} className="btn"><ArrowLeft size={17} />Back</Link><button type="button" className="btn main" onClick={() => window.print()}><Printer size={17} />Print or save as PDF</button></div>
      <article><header><span className="brand"><img src="/logo.svg" width={30} height={30} alt="" /><span>NoiseLab</span></span><span>{day(p.created)}</span></header><h1>{p.name}</h1><p className="lead">{v.title}. {v.text}</p>
        <section><h2>Setup</h2><p>Target “{nice(r.target)}”, {r.columns.length} inputs. {num(r.rows.train)} training rows, {num(r.rows.choose)} rows to choose, {num(r.rows.test)} test rows{r.by_time ? ', the newest ones' : ''}. Measure: {r.score}, where guessing gives {fix(r.base)}.</p></section>
        <section><h2>Noisy inputs</h2><Curves lines={ORDER.map((m) => ({ id: m, name: MODELS[m], pts: r.levels.map((x, k) => ({ x, y: r.inputs[m].plain.mix.kept[k] })) }))} limits={[0, 1.05]} height={300} xName="Share of disturbed values" yText={(q) => pct(q)} /><p>Share of skill without protection. {fragile(r)}</p></section>
        <section><h2>Protection: {r.score} with 20% noise</h2><div className="table-box"><table className="list"><thead><tr><th scope="col">Model</th>{GUARDS.map((q) => <th key={q} scope="col" className="r">{DEFENCES[q].name}</th>)}</tr></thead><tbody>{ORDER.map((m) => <tr key={m}><th scope="row"><Mark id={m} text={MODELS[m]} /></th>{GUARDS.map((q) => <td key={q} className={`r ${m === r.best.m && q === r.best.v ? 'strong picked' : ''}`}>{fix(r.inputs[m][q].mix.steps[i].score.mid)}</td>)}</tr>)}</tbody></table></div>{r.best.v !== 'plain' && <p>The recommended protection changes {r.score} by {signed(g.gain)} (95% range {signed(g.low)} to {signed(g.high)}).</p>}</section>
        <section><h2>20% wrong labels in the training</h2><div className="table-box"><table className="list"><thead><tr><th scope="col">{r.score}, and {r.loss} below</th>{CURE.map((q) => <th key={q} scope="col" className="r">{CURES[q]}</th>)}</tr></thead><tbody>{ORDER.map((m) => <tr key={m}><th scope="row"><Mark id={m} text={MODELS[m]} /></th>{CURE.map((q) => <td key={q} className="r">{fix(r.labels[m][q].flip!.steps[j].score.mid)}<small>{fine(r.labels[m][q].flip!.steps[j].loss)}</small></td>)}</tr>)}</tbody></table></div></section>
        <section><h2>Sensitive columns</h2><p>{weak(r)}</p><div className="table-box"><table className="list"><thead><tr><th scope="col">Column</th>{ORDER.map((m) => <th key={m} scope="col" className="r">{MODELS[m]}</th>)}</tr></thead><tbody>{r.columns.slice(0, 6).map((c) => <tr key={c.name}><th scope="row">{nice(c.name)}</th>{ORDER.map((m) => <td key={m} className="r">{pct(left(c.models[m]))}</td>)}</tr>)}</tbody></table></div><p className="muted">Share of skill that is lost when all values of this column are wrong.</p></section>
        <section><h2>Suspect labels</h2><p>{num(r.suspects.count)} of {num(r.suspects.rows)} training rows have a label that does not fit their values. They should be compared with their source.</p>{r.notes.length > 0 && <ul className="ticks">{r.notes.map((n) => <li key={n}>{n}</li>)}</ul>}</section></article></div>
  )
}
