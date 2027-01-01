import { useMemo, useState } from 'react'
import { Shuffle } from 'lucide-react'
import { num, pct } from '../api'
import { copies, exam, make, vote } from '../toy'
import { Card } from '../parts/ui'

const G = 46, KS = [1, 3, 7, 15, 31, 61]
const Slider = ({ label, text, value, max, min = 0, onChange, note }: { label: string; text: string; value: number; max: number; min?: number; onChange: (v: number) => void; note: string }) => <label className="slider"><span>{label}<b>{text}</b></span><input type="range" min={min} max={max} value={value} aria-valuetext={text} aria-label={label} style={{ '--v': pct((value - min) / (max - min)) } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))} /><small>{note}</small></label>

export default function Bench() {
  const [wrong, setWrong] = useState(20), [shake, setShake] = useState(0), [k, setK] = useState(0), [more, setMore] = useState(false), [seed, setSeed] = useState(3)
  const dots = useMemo(() => make(260, wrong / 100, 0, seed), [wrong, seed]), known = useMemo(() => (more ? copies(dots, 2, 0.05, seed) : dots), [dots, more, seed]), map = useMemo(() => Array.from({ length: G * G }, (_, i) => vote(known, KS[k], ((i % G) + 0.5) / G, (Math.floor(i / G) + 0.5) / G)), [known, k]), mark = useMemo(() => exam(known, KS[k], shake / 100), [known, k, shake]), best = useMemo(() => KS.map((q) => exam(known, q, shake / 100)), [known, shake]), top = best.indexOf(Math.max(...best))
  return (
    <div className="main-side bench"><Card title="What the model believes" text="Each dot is a training case. The background is the decision of the model, the white line is the truth."><svg viewBox="0 0 460 460" className="bench-map" role="img" aria-label={`The model is right in ${pct(mark)} of new cases.`}><g shapeRendering="crispEdges">{map.map((v, i) => <rect key={i} x={(i % G) * 10} y={Math.floor(i / G) * 10} width={10} height={10} className={v > 0.5 ? 'yes' : 'no'} style={{ opacity: 0.16 + Math.abs(v - 0.5) * 0.9 }} />)}</g><path className="truth" d={Array.from({ length: 93 }, (_, i) => `${i ? 'L' : 'M'}${i * 5} ${(0.5 + 0.24 * Math.sin((i / 92) * 6.3)) * 460}`).join('')} />{dots.map((p, i) => <g key={i} className={`${p.c ? 'yes' : 'no'} ${p.wrong ? 'wrong' : ''}`}>{p.c ? <circle cx={p.x * 460} cy={p.y * 460} r={5} /> : <rect x={p.x * 460 - 4.5} y={p.y * 460 - 4.5} width={9} height={9} />}</g>)}</svg><p className="foot">Circles and squares are the two outcomes. A dark ring marks a wrong label.</p></Card>
      <div className="stack"><section className="card answer-card"><span className="soft-label">Right in new cases</span><strong className="score-big">{pct(mark, 1)}</strong><p className="muted">{k === top ? 'No other number of neighbours does better here.' : `With ${KS[top]} ${KS[top] === 1 ? 'neighbour' : 'neighbours'} it would be ${pct(best[top], 1)}.`}</p></section>
        <Card title="Add noise"><Slider label="Wrong labels" text={pct(wrong / 100)} value={wrong} max={45} onChange={setWrong} note="Share of training cases with the other outcome" /><Slider label="Inexact measuring" text={num(shake / 100, 2)} value={shake} max={15} onChange={setShake} note="Error in the position of new cases" /></Card>
        <Card title="Protect the model"><Slider label="Neighbours that vote" text={num(KS[k])} value={k} max={KS.length - 1} onChange={setK} note="More voters make it calmer. This is regularization." /><label className="check"><input type="checkbox" checked={more} onChange={(e) => setMore(e.target.checked)} /><span><strong>Noisy copies</strong><small>Two extra copies of every case, moved a little</small></span></label><button type="button" className="btn" onClick={() => setSeed(seed + 1)}><Shuffle size={17} />Other cases</button></Card></div></div>
  )
}
