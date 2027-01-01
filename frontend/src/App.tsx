import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { api, type Study, type User } from './api'
import { SessionContext } from './session'
import Shell from './parts/Shell'
import SignIn from './pages/SignIn'
import Home from './pages/Home'
import Studies from './pages/Studies'
import NewStudy from './pages/NewStudy'
import StudyPage from './pages/Study'
import Report from './pages/Report'
import Checks from './pages/Checks'
import CheckPage from './pages/Check'
import Bench from './pages/Bench'
import Guide from './pages/Guide'
import Account from './pages/Account'

const TITLES: Record<string, string> = { '/login': 'Sign in', '/register': 'Create account', '/': 'Home', '/studies': 'Studies', '/new': 'New study', '/checks': 'Data checks', '/bench': 'Noise bench', '/guide': 'Guide', '/account': 'Account' }

/** After signing in, go back to the page the person wanted. */
function GoBack() {
  const from = (useLocation().state as { from?: string } | null)?.from
  return <Navigate to={from ?? '/'} replace />
}

export default function App() {
  const [user, setUser] = useState<User | null>(null), [ready, setReady] = useState(false), [offline, setOffline] = useState(''), [studies, setStudies] = useState<Study[]>([])
  const [notes, setNotes] = useState<{ id: number; text: string; bad: boolean }[]>([]), [dark, setDarkState] = useState(() => document.documentElement.dataset.theme === 'dark')
  const { pathname, search } = useLocation()
  const toast = useCallback((text: string, bad = false) => {
    const id = Date.now() + Math.random()
    setNotes((n) => [...n.slice(-2), { id, text, bad }])
    setTimeout(() => setNotes((n) => n.filter((x) => x.id !== id)), bad ? 7000 : 3200)
  }, [])
  const setDark = useCallback((on: boolean) => {
    document.documentElement.dataset.theme = on ? 'dark' : 'light'
    try { localStorage.setItem('noiselab-theme', on ? 'dark' : 'light') } catch { /* storage can be blocked */ }
    setDarkState(on)
  }, [])
  const refresh = useCallback(() => { api.studies().then(setStudies, () => undefined) }, [])
  useEffect(() => {
    api.me().then((r) => { setUser(r.user); setReady(true) }, (e: Error) => { setOffline(e.message); setReady(true) })
    const out = () => setUser(null)
    window.addEventListener('noiselab-signed-out', out)
    return () => window.removeEventListener('noiselab-signed-out', out)
  }, [])
  const id = user?.id
  useEffect(() => { if (id) refresh(); else setStudies([]) }, [id, refresh])
  const running = studies.some((p) => p.status === 'running')
  useEffect(() => { if (!running) return; const t = setInterval(refresh, 1500); return () => clearInterval(t) }, [running, refresh])
  useEffect(() => { window.scrollTo(0, 0); if (TITLES[pathname]) document.title = `${TITLES[pathname]} | NoiseLab` }, [pathname])
  const session = useMemo(() => ({ user, setUser, toast, dark, setDark, studies, refresh }), [user, toast, dark, setDark, studies, refresh])
  const gate = !ready ? <p className="opening" role="status"><img src="/logo.svg" width={54} height={54} alt="" />Opening NoiseLab</p> : user ? <Outlet /> : <Navigate to="/login" replace state={{ from: pathname + search }} />
  const signed = ready && user && !user.guest
  return (
    <SessionContext.Provider value={session}>
      {offline && <p className="alert" role="alert">{offline}</p>}
      <Routes>
        <Route path="/login" element={signed ? <GoBack /> : <SignIn key="in" mode="login" />} />
        <Route path="/register" element={signed ? <GoBack /> : <SignIn key="up" mode="register" />} />
        <Route element={gate}>
          <Route path="/studies/:id/report" element={<Report />} />
          <Route element={<Shell />}>
            <Route path="/" element={<Home />} /><Route path="/studies" element={<Studies />} /><Route path="/new" element={<NewStudy />} /><Route path="/studies/:id/:tab?" element={<StudyPage />} />
            <Route path="/checks" element={<Checks />} /><Route path="/checks/:id" element={<CheckPage />} /><Route path="/bench" element={<Bench />} /><Route path="/guide" element={<Guide />} /><Route path="/account" element={<Account />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <div className="toasts" aria-live="polite">{notes.map((n) => <p key={n.id} className={n.bad ? 'bad' : ''}>{n.text}</p>)}</div>
    </SessionContext.Provider>
  )
}
