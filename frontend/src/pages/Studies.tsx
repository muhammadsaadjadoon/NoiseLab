import { useEffect, useState } from 'react'
import { FolderOpen, Plus, Search } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { ago, DEFENCES, fix, MODELS, nice, num, ORDER, type Study } from '../api'
import { useSession } from '../session'
import { Mark, Spark } from '../parts/charts'
import { Card, Empty } from '../parts/ui'

export function StudyTable({ list }: { list: Study[] }) {
  const go = useNavigate()
  return (
    <div className="table-box"><table className="list"><thead><tr><th scope="col">Study</th><th scope="col">Skill left, 0 to 50% noise</th><th scope="col">Recommended</th><th scope="col" className="r">Clean</th><th scope="col" className="r">20% noise</th><th scope="col" className="r">Protected</th></tr></thead>
      <tbody>{list.map((p) => { const s = p.summary; return <tr key={p.id} className="go" onClick={() => go(`/studies/${p.id}`)}><th scope="row"><Link to={`/studies/${p.id}`} onClick={(e) => e.stopPropagation()}>{p.name}</Link><small>predicts {nice(p.target)}, {ago(p.created)}</small></th>
        {p.status === 'done' && s ? <><td><Spark levels={s.levels} kept={s.kept} best={s.kept_best} /></td><td>{MODELS[s.best.m]}<small>{DEFENCES[s.best.v].name}</small></td><td className="r">{fix(s.plain_clean)}<small>{s.score}</small></td><td className="r">{fix(s.plain_at20)}</td><td className="r strong">{fix(s.at20)}</td></> : <td colSpan={5}>{p.status === 'running' ? <div className="running-row"><progress max={100} value={p.progress} aria-label="Progress" /><small>{p.step}</small></div> : <span className="bad-text">{p.step}</span>}</td>}</tr> })}</tbody></table></div>
  )
}

export default function Studies() {
  const { studies, refresh } = useSession(), [q, setQ] = useState(''), found = studies.filter((p) => `${p.name} ${p.target}`.toLowerCase().includes(q.toLowerCase()))
  useEffect(refresh, [refresh])
  if (!studies.length) return <Card><Empty icon={<FolderOpen size={28} />} title="No studies yet" text="A study needs a table and a column to predict."><Link to="/new" className="btn main">Start the first study</Link></Empty></Card>
  return <><div className="toolbar"><label className="find-in"><Search size={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a study" aria-label="Find a study" /></label><div className="keys">{ORDER.map((m) => <Mark key={m} id={m} text={MODELS[m]} />)}</div><Link to="/new" className="btn main"><Plus size={18} />New study</Link></div><Card className="flush">{found.length ? <StudyTable list={found} /> : <Empty icon={<Search size={26} />} title="No study has this name" text="Try another word." />}</Card><p className="muted">{num(found.length)} of {num(studies.length)} studies. The thick line in each picture is the recommended model with its protection.</p></>
}
