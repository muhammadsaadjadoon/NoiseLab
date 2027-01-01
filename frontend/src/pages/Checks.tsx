import { useEffect, useState } from 'react'
import { CircleAlert, CircleCheck, FileCheck2, OctagonX } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { ago, api, fix, num, pct, STATES, type Check, type Verdict } from '../api'
import { useSession } from '../session'
import { Card, Empty, Loading } from '../parts/ui'

const ICON = { good: CircleCheck, careful: CircleAlert, stop: OctagonX }
export const State = ({ s }: { s: Verdict }) => { const I = ICON[s]; return <span className={`state ${s}`}><I size={16} />{STATES[s].name}</span> }

export function CheckTable({ list, study = false }: { list: Check[]; study?: boolean }) {
  const go = useNavigate()
  if (!list.length) return <Empty icon={<FileCheck2 size={26} />} title="No checks yet" text="New rows that were checked appear here." />
  return <div className="table-box"><table className="list"><thead><tr><th scope="col">Data</th><th scope="col">Verdict</th><th scope="col" className="r">Rows</th><th scope="col" className="r">Skill left</th><th scope="col" className="r">Expected</th><th scope="col" className="r">Real</th></tr></thead><tbody>{list.map((b) => <tr key={b.id} className="go" onClick={() => go(`/checks/${b.id}`)}><th scope="row"><Link to={`/checks/${b.id}`} onClick={(e) => e.stopPropagation()}>{b.name}</Link><small>{study && `${b.study}, `}{ago(b.created)}</small></th><td><State s={b.info.guard.state} /></td><td className="r">{num(b.rows)}</td><td className="r">{pct(b.info.guard.left)}</td><td className="r">{fix(b.info.guard.expected)}<small>{b.info.score}</small></td><td className="r strong">{b.info.real === undefined ? <span className="muted">not known</span> : fix(b.info.real)}</td></tr>)}</tbody></table></div>
}

export default function Checks() {
  const { studies } = useSession(), [study, setStudy] = useState(''), [list, setList] = useState<Check[] | null>(null), [error, setError] = useState(''), ready = studies.filter((s) => s.status === 'done')
  useEffect(() => { api.checks(study).then(setList, (e: Error) => setError(e.message)) }, [study])
  return <><div className="toolbar"><span className="muted grow">New rows, compared with the data that the model has learned from.</span>{ready.length > 1 && <select aria-label="Study" value={study} onChange={(e) => { setList(null); setStudy(e.target.value) }}><option value="">All studies</option>{ready.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}{ready[0] && <Link to={`/studies/${study || ready[0].id}/check`} className="btn main">Check new data</Link>}</div>{error && <p className="alert" role="alert">{error}</p>}<Card className="flush">{list ? <CheckTable list={list} study /> : <Loading rows={4} />}</Card></>
}
