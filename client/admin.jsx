import { useState, useEffect } from 'react'
import {
  ArrowLeft,
  ShieldCheck,
  Activity,
  Radio,
  LogOut,
  Sparkles,
  Send,
  Target,
  Users,
  MessagesSquare,
  History,
  Moon,
  Sun,
  Server,
} from 'lucide-react'
import { api, save, saved, useLive, matchHref } from './live'
import { MatchControls } from './fixtures'
import { LoginForm } from './social'
import { market, buckets, situation, teams, flags } from '../game'
import './admin.css'

const modelNames = { local: 'Local model', hosted: 'Hosted model', fallback: 'Rules only' }

function AdminMatch({ metrics, unavailable, denied }) {
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const { balls, status, matches } = useLive(setMessage)
  const ball = balls.at(-1)
  const online = status === 'Live' && !unavailable
  const next = ball && market(ball)
  const inSync = next && ['round', 'innings', 'over'].every((key) => next[key] === metrics.next[key])
  const count = Object.values(metrics.votes).reduce((n, v) => n + v, 0)
  async function simulate() {
    if (!online || sending) return
    setSending(true)
    setMessage('')
    try {
      const { ball } = await api('simulate', {})
      setMessage('Sent #' + ball.seq + ' · ' + ball.commentary)
    } catch (e) {
      if (e.status === 403) denied()
      else setMessage(e.status ? e.message : 'Delivery unconfirmed. Check the log before trying again.')
    } finally {
      setSending(false)
    }
  }
  return (
    <>
      <div className="ops-heading">
        <h1>Match control</h1>
        <span className={'ops-status ' + (online ? 'connected' : '')}>
          <i />
          {unavailable ? 'Status unavailable' : status}
        </span>
      </div>
      <MatchControls matches={matches} online={online} />
      {unavailable && (
        <p role="alert">Unable to refresh admin data. Controls are disabled while reconnecting.</p>
      )}
      <div className="ops-grid">
        <div className="ops-column">
          <section className="card">
            <div className="ops-score">
              <div>
                <Radio size={18} /> {ball?.teams.join(' vs ')} · T20 INTERNATIONAL
              </div>
              {ball ? (
                <>
                  <h2>
                    <img src={'/' + flags[ball.team] + '.svg'} alt={teams[ball.team]} />
                    {ball.team} {ball.score.runs}/{ball.score.wickets}{' '}
                    <small>({ball.score.overs})</small>
                  </h2>
                  <strong>{situation(ball)}</strong>
                </>
              ) : (
                <p>Loading score…</p>
              )}
            </div>
            <div className="ops-action">
              <div>
                <h2>Ball simulator</h2>
                <p>
                  {metrics.intervalMs
                    ? 'Automatic delivery every ' + metrics.intervalMs / 1000 + ' seconds.'
                    : 'Automatic delivery disabled on server.'}
                </p>
              </div>
              <button className="primary" disabled={!online || sending || !ball} onClick={simulate}>
                <Send size={16} />
                {sending ? 'Sending…' : 'Simulate next ball'}
              </button>
            </div>
            <p className="ops-feedback" role="status">
              {message || 'Send one random delivery now. The automatic match continues.'}
            </p>
          </section>
          <section className="card ops-log">
            <h2>
              <History />
              Recent deliveries
            </h2>
            {balls.length === 0 && <p>Waiting for the feed…</p>}
            {balls
              .slice(-6)
              .reverse()
              .map((b) => (
                <div key={b.seq} className="ops-row">
                  <span>#{b.seq}</span>
                  <span className={'dot d' + b.outcome}>{b.outcome}</span>
                  <div>
                    <b>
                      {b.team} · {b.over - 1}.{b.ball}
                    </b>
                    <p>{b.commentary}</p>
                  </div>
                  <small className={b.manual ? 'by-admin' : ''}>{b.manual ? 'Admin' : 'Auto'}</small>
                </div>
              ))}
          </section>
        </div>
        <div className="ops-column">
          <section className="card ops-metrics">
            <h2>
              <Activity />
              Live activity
            </h2>
            <dl>
              <div>
                <dt>
                  <Users />
                  Match viewers on this hub
                </dt>
                <dd>{metrics.connections}</dd>
              </div>
              <div>
                <dt>
                  <MessagesSquare />
                  Chat messages · 60s
                </dt>
                <dd>{metrics.messages}</dd>
              </div>
              <div>
                <dt>
                  <Sparkles />
                  AI mode
                </dt>
                <dd>{modelNames[metrics.ai]}</dd>
              </div>
              {metrics.ai === 'hosted' && metrics.aiMetrics && (
                <>
                  <div>
                    <dt>AI requests succeeded · hub</dt>
                    <dd>
                      {metrics.aiMetrics.succeeded}/{metrics.aiMetrics.requests}
                    </dd>
                  </div>
                  <div>
                    <dt>Reused AI styles · hub</dt>
                    <dd>{metrics.aiMetrics.cacheHits}</dd>
                  </div>
                  <div>
                    <dt>Rate limits · hub</dt>
                    <dd>{metrics.aiMetrics.limited}</dd>
                  </div>
                  {metrics.aiMetrics.backoffSeconds > 0 && (
                    <div role="status">
                      <dt>{metrics.aiMetrics.limitType || 'Provider quota'}</dt>
                      <dd>Retry in {metrics.aiMetrics.backoffSeconds}s</dd>
                    </div>
                  )}
                  {metrics.aiMetrics.lastError && (
                    <div>
                      <dt>Last AI error</dt>
                      <dd>{metrics.aiMetrics.lastError}</dd>
                    </div>
                  )}
                </>
              )}
              <div>
                <dt>
                  <Server />
                  WebSockets
                </dt>
                <dd>{metrics.broker}</dd>
              </div>
            </dl>
          </section>
          <section className="card ops-votes">
            <h2>
              <Target />
              Next-over predictions
            </h2>
            {inSync ? (
              <>
                <p>
                  {teams[next.team]} · Over {next.over} · {count} {count === 1 ? 'pick' : 'picks'}
                </p>
                {buckets.map((bucket) => {
                  const votes = metrics.votes[bucket] || 0
                  return (
                    <div key={bucket}>
                      <b>{bucket} runs</b>
                      <span>{votes}</span>
                      <progress aria-label={bucket + ' runs'} max={count || 1} value={votes} />
                    </div>
                  )
                })}
                <p>
                  {count ? 'Picks close with the first delivery.' : 'No predictions for this over yet.'}
                </p>
              </>
            ) : (
              <p>Updating the next over…</p>
            )}
          </section>
        </div>
      </div>
    </>
  )
}

export function Admin() {
  const [dark, theme] = useState(() => saved('dark', false))
  const [session, setSession] = useState(() => saved('session'))
  const [metrics, setMetrics] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const admin = session?.user?.role === 'admin'
  function reset() {
    save('session', null)
    setSession(null)
    setMetrics(null)
    setError('')
  }
  async function logout() {
    setBusy(true)
    try {
      await api('/api/auth/logout', {})
      reset()
    } catch (e) {
      if (e.status !== 401) setError('Could not sign out. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }
  function login(result) {
    if (result.user.role !== 'admin')
      throw Error('Administrator access required. Use a match admin account.')
    save('session', result)
    setSession(result)
    setError('')
  }
  useEffect(() => {
    document.title = 'Match control · Krikbuzz Live'
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    save('dark', dark)
  }, [dark])
  useEffect(() => {
    let disposed = false,
      timer
    function expired() {
      reset()
      setError('Session expired. Sign in again.')
    }
    function changed(e) {
      if (e.key === 'session') {
        setMetrics(null)
        setSession(saved('session'))
        setError('')
      }
    }
    async function update() {
      try {
        const snapshot = await api('admin')
        if (disposed) return
        setMetrics(snapshot)
        setError('')
      } catch (e) {
        if (disposed || e.status === 401) return
        if (e.status === 403) {
          reset()
          setError('Administrator access required.')
          return
        }
        if (e.status === 404) {
          setError('Match not found.')
          return
        }
        setError('Could not refresh match activity. Retrying…')
      }
      if (!disposed) timer = setTimeout(update, 2500)
    }
    addEventListener('expired', expired)
    addEventListener('storage', changed)
    if (admin) update()
    return () => {
      disposed = true
      clearTimeout(timer)
      removeEventListener('expired', expired)
      removeEventListener('storage', changed)
    }
  }, [session])
  return (
    <div className="ops">
      <header>
        <div className="wrap head">
          <a className="brand" href={matchHref()}>
            <img src="/mark.svg" alt="" />
            Krikbuzz<em>Live</em>
          </a>
          <div className="tools">
            <button
              className="icon"
              aria-label={dark ? 'Light theme' : 'Dark theme'}
              onClick={() => theme(!dark)}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
            {session && (
              <button className="ops-logout" disabled={busy} onClick={logout}>
                <LogOut size={17} />
                Sign out
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="wrap">
        <a href={matchHref()} className="ops-back">
          <ArrowLeft size={16} />
          Match Centre
        </a>
        {!admin ? (
          <section className="ops-auth card">
            <div className="ops-badge">
              <ShieldCheck />
            </div>
            <h1>Admin sign in</h1>
            <p>
              {session
                ? 'You’re signed in as a fan. Use an admin account to manage the simulator.'
                : 'Sign in with your match admin account to manage live matches.'}
            </p>
            {error && <p role="alert">{error}</p>}
            <LoginForm success={login} />
          </section>
        ) : !metrics ? (
          <p role="status">
            {error || 'Verifying admin access…'} {error && <a href="/admin">Open demo controls</a>}
          </p>
        ) : (
          <AdminMatch metrics={metrics} unavailable={!!error} denied={reset} />
        )}
      </main>
    </div>
  )
}
