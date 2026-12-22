import { useEffect, useRef, useState } from 'react'
import { Plus, ChevronLeft, ChevronRight } from 'lucide-react'
import { teams, flags, venues } from '../game'
import { api, matchHref, matchId } from './live'
import { Modal } from './social'
import './fixtures.css'

export function MatchStrip({ ball, matches, status }) {
  const stale = status !== 'Live'
  const list = useRef()
  const [edges, setEdges] = useState([false, false])
  const current = matches.find((m) => m.id === matchId)
  const title = current?.teams.join(' vs ')
  useEffect(() => {
    if (title) document.title = title + ' · Krikbuzz Live'
    const el = list.current
    function measure() {
      setEdges([el.scrollLeft > 2, el.scrollLeft + el.clientWidth < el.scrollWidth - 2])
    }
    const active = el.querySelector('[aria-current]')
    if (active) el.scrollLeft = active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    el.addEventListener('scroll', measure)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [title, matches.length])
  const move = (direction) =>
    list.current.scrollBy({
      left: direction * list.current.firstElementChild.offsetWidth,
      behavior: 'smooth',
    })
  return (
    <nav aria-label="Live matches" className="fixture-strip">
      <div className="fixture-list" ref={list}>
        {matches.map((m) => {
          const active = m.id === matchId
          const { score, team } = active && ball ? ball : m
          return (
            <a
              key={m.id}
              className="fixture"
              aria-current={active ? 'page' : undefined}
              href={matchHref(m.id)}
            >
              <span className="fixture-pair">
                {m.teams.map((code, i) => (
                  <span key={code}>
                    {i === 1 && <small>vs</small>}
                    <img src={'/' + flags[code] + '.svg'} alt="" />
                    {code}
                  </span>
                ))}
                <i className={stale ? 'stale' : ''}>{stale ? (score ? 'Saved' : '…') : 'Live'}</i>
              </span>
              {score ? (
                <span className="fixture-total">
                  <b>
                    {team} {score.runs}/{score.wickets}
                  </b>{' '}
                  ({score.overs}) <span>CRR {score.runRate}</span>
                </span>
              ) : (
                <span className="fixture-total">{stale ? 'Score unavailable' : 'Loading score…'}</span>
              )}
            </a>
          )
        })}
      </div>
      {edges[0] && (
        <button className="strip-prev" aria-label="Previous matches" onClick={() => move(-1)}>
          <ChevronLeft size={16} />
        </button>
      )}
      {edges[1] && (
        <button className="strip-next" aria-label="More matches" onClick={() => move(1)}>
          <ChevronRight size={16} />
        </button>
      )}
    </nav>
  )
}

export function MatchControls({ matches, online }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="fixture-controls">
      <select
        aria-label="Manage match"
        value={matchId}
        onChange={(e) => location.assign(matchHref(e.target.value, true))}
      >
        {matches.map((m) => (
          <option key={m.id} value={m.id}>
            {m.teams.map((t) => teams[t]).join(' vs ')}
          </option>
        ))}
      </select>
      <button className="primary" disabled={!online} onClick={() => setOpen(true)}>
        <Plus size={17} />
        New match
      </button>
      {open && <NewMatch matches={matches} close={() => setOpen(false)} />}
    </div>
  )
}

function NewMatch({ matches, close }) {
  const [home, setHome] = useState('IND'),
    [away, setAway] = useState('PAK')
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const existing = matches.find((m) => m.teams.includes(home) && m.teams.includes(away))
  async function create(e) {
    e.preventDefault()
    if (existing || busy || home === away) return
    setBusy(true)
    try {
      const { match } = await api('/api/matches', { teams: [home, away] })
      location.assign(matchHref(match.id, true))
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  return (
    <Modal title="New match" icon={<Plus />} close={close}>
      <form className="new-fixture" onSubmit={create}>
        <p>This simulated T20 starts immediately and repeats after each chase.</p>
        {[
          [home, setHome, 'Home team · chases'],
          [away, setAway, 'Away team · bats first'],
        ].map(([code, set, label]) => (
          <label key={label}>
            {label}
            <select
              value={code}
              onChange={(e) => {
                set(e.target.value)
                setError('')
              }}
            >
              {Object.entries(teams).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ))}
        <p>{venues[home]}</p>
        {home === away ? (
          <p role="alert">Choose two different teams.</p>
        ) : existing ? (
          <p role="status">
            Already live. <a href={matchHref(existing.id, true)}>Manage this match</a>
          </p>
        ) : null}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy || !!existing || home === away}>
          {busy ? 'Starting…' : 'Start match'}
        </button>
      </form>
    </Modal>
  )
}
