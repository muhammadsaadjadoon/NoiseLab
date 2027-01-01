import { useCallback, useEffect, useState } from 'react'
import { Activity, ArrowLeft, AudioWaveform, Bell, BookOpen, ChevronsUpDown, CircleAlert, CircleCheck, Columns3, Compass, FileCheck2, FolderOpen, House, Joystick, LogOut, Menu, Moon, PanelLeft, Plus, ScanSearch, Search, ShieldCheck, Sparkles, Sun, Tags, UserRound, type LucideIcon } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ago, api, nice, type Notice } from '../api'
import { useSession } from '../session'
import Find from './Find'
import { Avatar, useOutside } from './ui'

const PAGES: [string, string, LucideIcon][] = [['/', 'Home', House], ['/studies', 'Studies', FolderOpen], ['/checks', 'Data checks', FileCheck2], ['/bench', 'Noise bench', Joystick], ['/guide', 'Guide', BookOpen], ['/account', 'Account', UserRound]]
export const SECTIONS: [string, string, LucideIcon][] = [['', 'Summary', Sparkles], ['inputs', 'Noisy inputs', AudioWaveform], ['labels', 'Wrong labels', Tags], ['columns', 'Sensitive columns', Columns3], ['protection', 'Protection', ShieldCheck], ['advisor', 'Advisor', Compass], ['suspects', 'Suspect labels', ScanSearch], ['check', 'Check new data', FileCheck2]]

export default function Shell() {
  const { user, setUser, toast, dark, setDark, studies } = useSession(), go = useNavigate(), { pathname } = useLocation()
  const [small, setSmall] = useState(() => { try { return localStorage.getItem('noiselab-side') === 'small' } catch { return false } }), [drawer, setDrawer] = useState(false), [find, setFind] = useState(false), [seenPath, setSeenPath] = useState(pathname)
  const [me, setMe] = useState(false), [bell, setBell] = useState(false), [pick, setPick] = useState(false), [notes, setNotes] = useState<Notice[]>([])
  if (seenPath !== pathname) { setSeenPath(pathname); setDrawer(false); setMe(false); setBell(false); setPick(false) }
  const meRef = useOutside(me, useCallback(() => setMe(false), [])), bellRef = useOutside(bell, useCallback(() => setBell(false), [])), pickRef = useOutside(pick, useCallback(() => setPick(false), []))
  const load = useCallback(() => { api.notices().then(setNotes, () => undefined) }, [])
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t) }, [load, pathname, studies])
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setFind(true) } }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) }, [])
  const fold = () => { setSmall(!small); try { localStorage.setItem('noiselab-side', small ? 'wide' : 'small') } catch { /* storage can be blocked */ } }
  const leave = async () => { try { await api.logout() } catch { /* the cookie is gone either way */ } setUser(null); go('/login') }
  const [, part = '', id = '', sub = ''] = pathname.split('/'), open = part === 'studies' && id ? studies.find((s) => s.id === id) : undefined, fresh = notes.filter((n) => !n.seen).length, busy = studies.filter((s) => s.status === 'running')
  const showBell = () => { setBell(!bell); if (!bell && fresh) { api.seen().then(() => setTimeout(load, 1500), () => toast('Could not update the notifications.', true)) } }
  const title = open ? SECTIONS.find(([k]) => k === (open.status === 'done' ? sub : ''))?.[1] : part === 'new' ? 'New study' : part === 'checks' && id ? `Check ${id}` : PAGES.find(([p]) => p === `/${part}`)?.[1] ?? 'Page', badge = open?.summary?.suspects
  return (
    <div className={`app ${small ? 'small' : ''} ${drawer ? 'drawer' : ''}`}>
      <a href="#main" className="skip">Skip to content</a>
      <aside className="side" aria-label="Sidebar">
        <div className="side-top"><Link to="/" className="brand"><img src="/logo.svg" width={38} height={38} alt="" /><span>NoiseLab</span></Link><button type="button" className="icon fold" aria-label={small ? 'Open the sidebar' : 'Fold the sidebar'} onClick={fold}><PanelLeft size={19} /></button></div>
        {open ? <div className="inside" key="study">
          <Link to="/studies" className="back" title="All studies"><ArrowLeft size={18} /><span>All studies</span></Link>
          <div ref={pickRef} className="switch"><button type="button" aria-expanded={pick} aria-label={`Open study: ${open.name}`} title={open.name} onClick={() => setPick(!pick)}><i>{open.name[0]?.toUpperCase()}</i><span><strong>{open.name}</strong><small>predicts {nice(open.target)}</small></span><ChevronsUpDown size={16} /></button>{pick && <div className="menu wide">{studies.map((s) => <Link key={s.id} to={`/studies/${s.id}${s.status === 'done' && sub ? `/${sub}` : ''}`} aria-current={s.id === id ? 'true' : undefined}>{s.name}</Link>)}</div>}</div>
          <nav aria-label="Study pages">{open.status === 'done' ? SECTIONS.map(([k, t, I]) => <NavLink key={k} to={`/studies/${id}${k ? `/${k}` : ''}`} end title={t}><I size={20} strokeWidth={1.9} /><span>{t}</span>{k === 'suspects' && badge ? <b>{badge}</b> : null}</NavLink>) : <NavLink to={`/studies/${id}`} end title="Progress"><Activity size={20} /><span>{open.status === 'running' ? `Running, ${open.progress}%` : 'Not finished'}</span></NavLink>}</nav>
          <nav className="mini-nav" aria-label="Main">{PAGES.filter(([p]) => p !== '/studies').map(([p, t, I]) => <Link key={p} to={p} aria-label={t} title={t}><I size={19} strokeWidth={1.9} /></Link>)}</nav></div>
          : <div className="inside" key="main"><Link to="/new" className="btn main create" title="New study"><Plus size={20} /><span>New study</span></Link><nav aria-label="Main">{PAGES.map(([p, t, I]) => <NavLink key={p} to={p} end={p === '/'} title={t}><I size={20} strokeWidth={1.9} /><span>{t}</span></NavLink>)}</nav>
            {studies.length > 0 && <div className="recent"><p>Recent studies</p>{studies.slice(0, 4).map((s) => <Link key={s.id} to={`/studies/${s.id}`} title={s.name}><i className={s.status} />{s.name}{s.status === 'running' && <small>{s.progress}%</small>}</Link>)}</div>}</div>}
        {open && busy.filter((s) => s.id !== id).map((s) => <Link key={s.id} to={`/studies/${s.id}`} className="busy"><span>{s.name}<small>{s.progress}%</small></span><progress max={100} value={s.progress} aria-label={`Progress of ${s.name}`} /></Link>)}
        <div ref={meRef} className="me"><button type="button" aria-expanded={me} aria-label="Account menu" onClick={() => setMe(!me)}><Avatar user={user!} size={38} /><span><strong>{user!.name}</strong><small>{user!.guest ? 'Guest, kept for 7 days' : user!.role || user!.email}</small></span></button>
          {me && <div className="menu up">{user!.guest && <Link to="/register" className="btn main">Keep my work</Link>}<Link to="/account"><UserRound size={17} />Account</Link><button type="button" onClick={leave}><LogOut size={17} />Sign out</button></div>}</div>
      </aside>
      <button type="button" className="shade" aria-label="Close the menu" tabIndex={-1} onClick={() => setDrawer(false)} />
      <div className="stage">
        <header className="top"><button type="button" className="icon burger" aria-label="Open the menu" onClick={() => setDrawer(true)}><Menu size={22} /></button><h1>{title}</h1>
          <button type="button" className="search" onClick={() => setFind(true)}><Search size={18} /><span>Search</span><kbd>Ctrl K</kbd></button><button type="button" className="icon round" aria-label={dark ? 'Use light colours' : 'Use dark colours'} onClick={() => setDark(!dark)}>{dark ? <Sun size={20} /> : <Moon size={20} />}</button>
          <div ref={bellRef} className="bell"><button type="button" className="icon round" aria-label={fresh ? `Notifications, ${fresh} new` : 'Notifications'} aria-expanded={bell} onClick={showBell}><Bell size={20} />{fresh > 0 && <b>{fresh > 9 ? '9+' : fresh}</b>}</button>
            {bell && <div className="menu notices"><h2>Notifications</h2>{notes.length ? notes.slice(0, 8).map((n) => <Link key={n.id} to={`/studies/${n.study_id}`} className={`${n.kind} ${n.seen ? '' : 'new'}`}>{n.kind === 'done' ? <CircleCheck size={19} /> : <CircleAlert size={19} />}<span><strong>{n.study}</strong>{n.text}<small>{ago(n.created)}</small></span></Link>) : <p>Finished studies appear here.</p>}</div>}</div></header>
        <main id="main" key={part + id}><Outlet /></main>
      </div>
      {find && <Find onClose={() => setFind(false)} />}
    </div>
  )
}
