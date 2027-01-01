import { useState, type FormEvent } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { api, pct, type User } from '../api'
import { useSession } from '../session'
import { Wave } from '../parts/charts'

export default function SignIn({ mode }: { mode: 'login' | 'register' }) {
  const { user, setUser } = useSession(), go = useNavigate(), state = useLocation().state as { from?: string } | null, [noise, setNoise] = useState(0.18)
  const [f, setF] = useState({ name: '', email: '', password: '' }), [error, setError] = useState(''), [busy, setBusy] = useState(false), [see, setSee] = useState(false), up = mode === 'register', keep = up && user?.guest
  const set = (n: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [n]: e.target.value })
  const run = async (work: () => Promise<{ user: User }>) => { setBusy(true); setError(''); try { const r = await work(); setUser(r.user); go(state?.from ?? '/', { replace: true }) } catch (e) { setError((e as Error).message); setBusy(false) } }
  const send = (e: FormEvent) => { e.preventDefault(); run(() => (up ? api.register(f) : api.login(f))) }
  return (
    <main className="signin"><div className="signin-card">
      <div className="signin-wave"><Wave level={noise} height={150} /><label><span>Noise <b>{pct(noise)}</b></span><input type="range" min={0} max={50} value={Math.round(noise * 100)} aria-label="Noise of the picture in percent" style={{ '--v': pct(noise * 2) } as React.CSSProperties} onChange={(e) => setNoise(Number(e.target.value) / 100)} /></label></div>
      <form onSubmit={send}><span className="brand"><img src="/logo.svg" width={42} height={42} alt="" /><span>NoiseLab</span></span><h1>{keep ? 'Keep your work' : up ? 'Create your account' : 'Welcome back'}</h1><p className="muted">{keep ? 'Your studies move into the new account.' : up ? 'It stays on this computer. No email is sent.' : 'See how much dirt your model can take, and make it stronger.'}</p>
        {up && <label className="field"><span>Name</span><input value={f.name} onChange={set('name')} autoComplete="name" required maxLength={80} /></label>}
        <label className="field"><span>Email</span><input type="email" value={f.email} onChange={set('email')} autoComplete="email" required /></label>
        <div className="field"><label htmlFor="pw">Password</label><span className="with-icon"><input id="pw" type={see ? 'text' : 'password'} value={f.password} onChange={set('password')} autoComplete={up ? 'new-password' : 'current-password'} required minLength={up ? 8 : 1} /><button type="button" className="icon" aria-label={see ? 'Hide password' : 'Show password'} onClick={() => setSee(!see)}>{see ? <EyeOff size={18} /> : <Eye size={18} />}</button></span>{up && <small>At least 8 characters</small>}</div>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="row"><button className="btn main big" disabled={busy}>{up ? 'Create account' : 'Sign in'}</button>{!user && <button type="button" className="btn big" disabled={busy} onClick={() => run(api.guest)}>Continue as a guest</button>}</div>
        <p className="muted">{up ? <>You have an account? <Link to="/login" state={state}>Sign in</Link></> : <>New here? <Link to="/register" state={state}>Create an account</Link></>}</p></form></div>
      <small>© 2027 Muhammad Saad Jadoon. All rights reserved.</small></main>
  )
}
