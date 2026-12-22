import { createRoot } from 'react-dom/client'
import { useState, useEffect, useRef } from 'react'
import {
  Bell,
  BellRing,
  Moon,
  Sun,
  Trophy,
  Sparkles,
  Radio,
  UserRound,
  ArrowRight,
  MessagesSquare,
  Target,
  WifiOff,
  ShieldCheck,
} from 'lucide-react'
import { api, useLive, togglePush, saved, save, matchHref, pushEnabled } from './live'
import { Hero, Match } from './match'
import { Predict, Chat, Modal, Auth, Ask, Board } from './social'
import './styles.css'
import { Admin } from './admin'
import { MatchStrip } from './fixtures'

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(console.warn)
function App() {
  const [toast, setToast] = useState(''),
    timer = useRef()
  function notice(message) {
    clearTimeout(timer.current)
    setToast(message)
    timer.current = setTimeout(() => setToast(''), 4800)
  }
  const { balls, chat, board, status, matches } = useLive(notice)
  const [dark, theme] = useState(() => saved('dark', false)),
    [modal, open] = useState(''),
    [tab, setTab] = useState('Commentary')
  const [session, setSession] = useState(() => saved('session')),
    [picks, setPicks] = useState([]),
    [alerts, setAlerts] = useState(false)
  const [seq, rewind] = useState(null),
    [mobile, show] = useState('Match')
  const user = session?.user,
    ball = balls.at(-1)
  const paused = seq !== null && seq >= balls[0]?.seq && seq <= ball?.seq
  const shown = paused ? balls.filter((b) => b.seq <= seq) : balls
  const login = () => open('auth'),
    close = () => open('')
  function identify(s) {
    save('session', s)
    setSession(s)
    setPicks([])
    close()
  }
  const refresh = () =>
    api('predictions')
      .then((r) => {
        if (user?.id !== saved('session')?.user?.id) return
        const settled = r.predictions.find(
          (x) =>
            x.points !== null &&
            picks.some(
              (y) =>
                y.points === null &&
                y.round === x.round &&
                y.innings === x.innings &&
                y.over === x.over,
            ),
        )
        if (settled)
          notice(
            'Over ' + settled.over + ' · ' + settled.actual + ' runs · +' + settled.points + ' points',
          )
        setPicks(r.predictions)
      })
      .catch((e) => notice(e.message))
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    save('dark', dark)
  }, [dark])
  useEffect(() => {
    function expired() {
      identify(null)
      notice('Session expired. Sign in again.')
    }
    function changed(event) {
      if (event.key !== 'session') return
      setSession(saved('session'))
      setPicks([])
      close()
    }
    addEventListener('expired', expired)
    addEventListener('storage', changed)
    pushEnabled()
      .then(setAlerts)
      .catch(() => {})
    return () => {
      removeEventListener('expired', expired)
      removeEventListener('storage', changed)
    }
  }, [])
  useEffect(() => {
    if (user) refresh()
  }, [user, board])
  const controls = [
    ['Match Centre', Radio, ''],
    ['Leaderboard', Trophy, 'board'],
    ['Ask the match', Sparkles, 'ask'],
  ]
  function home() {
    close()
    rewind(null)
    show('Match')
    setTab('Commentary')
    window.scrollTo(0, 0)
  }
  return (
    <>
      <header>
        <div className="wrap head">
          <button className="brand" onClick={home}>
            <img src="/mark.svg" alt="" />
            Krikbuzz<em>Live</em>
          </button>
          <nav className="mainnav" aria-label="Main">
            {controls.map(([label, Icon, key]) => (
              <button
                key={label}
                aria-label={label}
                onClick={key ? () => open(key) : home}
                aria-current={!key ? 'page' : undefined}
              >
                <Icon />
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="tools">
            {user?.role === 'admin' && (
              <a
                className="icon admin-entry"
                href={matchHref(undefined, true)}
                aria-label="Admin panel"
                title="Admin panel"
              >
                <ShieldCheck />
              </a>
            )}
            <button
              className="icon theme"
              aria-label={dark ? 'Light theme' : 'Dark theme'}
              onClick={() => theme(!dark)}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
            <button className="icon" aria-label="Wicket alerts" onClick={() => open('alerts')}>
              {alerts ? <BellRing /> : <Bell />}
            </button>
            <button className="primary login" onClick={() => open(user ? 'profile' : 'auth')}>
              <UserRound size={16} />
              <span>{user ? user.name : 'Sign in'}</span>
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <MatchStrip ball={ball} matches={matches} status={status} />
        {ball ? (
          <>
            <Hero
              all={balls}
              balls={shown}
              status={status}
              rewind={rewind}
              paused={paused}
              notice={notice}
            />
            <div className="grid" data-mobile={mobile}>
              <Match
                balls={shown}
                tab={tab}
                setTab={setTab}
                rewind={(s) => {
                  rewind(s)
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              />
              <aside>
                <Predict
                  ball={ball}
                  user={user}
                  picks={picks}
                  refresh={refresh}
                  online={status === 'Live'}
                  login={login}
                  notice={notice}
                  open={open}
                />
                <Chat
                  user={user}
                  login={login}
                  messages={chat}
                  online={status === 'Live'}
                  ball={ball}
                />
                <button className="card boardLink" onClick={() => open('board')}>
                  <Trophy />
                  Leaderboard
                  <ArrowRight />
                </button>
              </aside>
            </div>
          </>
        ) : (
          <section className="loading" role="status">
            {status === 'Not found' ? (
              <span>
                Match not found. <a href="/">Open the demo match</a>
              </span>
            ) : status === 'Connecting' ? (
              <>
                <Radio />
                Loading the live score…
              </>
            ) : (
              <>
                <WifiOff />
                Connecting to the match…<button onClick={() => location.reload()}>Try again</button>
              </>
            )}
          </section>
        )}
        <footer>
          Krikbuzz Live · Simulated T20 match
          {(!user || user.role === 'admin') && (
            <>
              {' '}
              · <a href={matchHref(undefined, true)}>{user ? 'Admin panel' : 'Admin sign in'}</a>
            </>
          )}
        </footer>
      </main>
      <nav className="mobileNav" aria-label="Mobile navigation">
        {[
          ['Match', Radio],
          ['Predict', Target],
          ['Chat', MessagesSquare],
          ['Ranks', Trophy],
          ['Ask', Sparkles],
        ].map(([label, Icon]) => (
          <button
            key={label}
            aria-pressed={mobile === label}
            onClick={() => {
              if (label === 'Ask' || label === 'Ranks') open(label === 'Ask' ? 'ask' : 'board')
              else {
                show(label)
                window.scrollTo(0, 0)
              }
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
      </nav>
      {modal === 'auth' && (
        <Auth
          close={close}
          success={(s) => {
            identify(s)
            notice('Signed in as ' + s.user.name)
          }}
        />
      )}
      {modal === 'ask' && <Ask close={close} />}
      {modal === 'board' && (
        <Modal title="Leaderboard" close={close} icon={<Trophy />}>
          <Board rows={board} picks={picks} user={user} />
        </Modal>
      )}
      {modal === 'rules' && (
        <Modal title="Predict the over" close={close} icon={<Target />}>
          <p>
            Pick the runs range for the next over. One call per fan, locked as soon as you submit.
            Entries close at the first delivery, including a wide or no-ball.
          </p>
          <p>
            All runs count, including extras. The exact range earns 10 points, the neighbouring range
            earns 3, and the furthest earns 0. An innings ending early settles that over and cancels
            future picks for that innings.
          </p>
        </Modal>
      )}
      {modal === 'profile' && user && (
        <Modal title={user.name} close={close} icon={<UserRound />}>
          <p>
            {user.email} · {user.role}
          </p>
          {user.role === 'admin' && (
            <a className="primary admin-entry" href={matchHref(undefined, true)}>
              <ShieldCheck />
              Open admin panel
            </a>
          )}
          <Board rows={board.filter((r) => r.id === user.id)} user={user} picks={picks} />
          <button
            className="link"
            onClick={async () => {
              try {
                await api('/api/auth/logout', {})
              } finally {
                identify(null)
              }
            }}
          >
            Sign out
          </button>
        </Modal>
      )}
      {modal === 'alerts' && (
        <Modal title="Wicket alerts" close={close} icon={<BellRing />}>
          <p>
            Get a push notification on this device whenever a wicket falls in{' '}
            {ball?.teams.join(' vs ') || 'this match'}.
          </p>
          <button
            className="primary"
            onClick={async () => {
              close()
              try {
                const value = await togglePush()
                setAlerts(value)
                notice('Wicket alerts ' + (value ? 'on' : 'off'))
              } catch (e) {
                notice(e.message)
              }
            }}
          >
            {alerts ? 'Turn alerts off' : 'Enable alerts'}
          </button>
        </Modal>
      )}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')).render(
  location.pathname.replace(/\/$/, '') === '/admin' ? <Admin /> : <App />,
)
