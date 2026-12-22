import { useState } from 'react'
import {
  History,
  Share2,
  Radio,
  ChartNoAxesColumn,
  Table2,
  ChevronDown,
  Sparkles,
  Rewind,
  ChevronLeft,
  ChevronRight,
  Zap,
} from 'lucide-react'
import {
  rate,
  teams,
  opponent,
  situation,
  figures,
  overs,
  short,
  shotFor,
  flags,
  venues,
} from '../game.js'

const runLabel = (n) => n + (n === 1 ? ' run' : ' runs')
function Dot({ ball }) {
  const val = ball?.outcome
  return (
    <span
      className={'dot d' + val}
      aria-label={
        ball
          ? val === 'W'
            ? 'Wicket'
            : val === 'Wd'
              ? 'Wide'
              : val === 'Nb'
                ? 'No ball'
                : runLabel(val)
          : 'Upcoming ball'
      }
    >
      {val ?? ''}
    </span>
  )
}
function Wagon({ inn, rewind }) {
  const [selected, filter] = useState('All batters')
  const players = [...new Set(inn.map((b) => b.batter))]
  const active = players.includes(selected) ? selected : 'All batters'
  const shots = inn
    .filter((b) => b.legal && b.runs && (active === 'All batters' || b.batter === active))
    .map((b) => (b.shot ? b : { ...b, shot: shotFor(b.seq, b.runs) }))
  const color = (n) => (n === 6 ? '#ac8aff' : n === 4 ? '#6cdeff' : '#ffd170')
  return (
    <div className="wagon">
      <h2>
        {inn[0].team} · Shot map{' '}
        <label className="select">
          <select value={active} aria-label="Filter by batter" onChange={(e) => filter(e.target.value)}>
            {['All batters', ...players].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <ChevronDown size={15} />
        </label>
      </h2>
      <div className="pitch">
        <svg viewBox="-118 -118 236 236" role="group" aria-label="Simulated wagon wheel">
          <circle r="113" fill="#0d443c" />
          <circle r="105" fill="#166353" />
          <circle r="86" fill="#1a7059" />
          <circle r="66" fill="#16715d" />
          <circle r="49" stroke="#9ad6ba" strokeDasharray="2 4" strokeWidth=".7" fill="none" />
          <rect x="-6" y="-15" width="12" height="30" rx="1" fill="#d8bd8d" />
          <path d="M-8 -11H8M-8 11H8" stroke="white" strokeWidth=".8" />
          {shots.map((b) => {
            const angle = (b.shot.angle * Math.PI) / 180,
              x = Math.sin(angle) * b.shot.distance * 105,
              y = -Math.cos(angle) * b.shot.distance * 105
            const jump = () => rewind(b.seq)
            return (
              <g
                key={b.seq}
                role="button"
                tabIndex="0"
                aria-label={
                  'Replay ' +
                  b.batter +
                  ', ' +
                  runLabel(b.runs) +
                  ' ' +
                  b.shot.sector +
                  ' at ' +
                  (b.over - 1) +
                  '.' +
                  b.ball
                }
                onClick={jump}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    jump()
                  }
                }}
              >
                <title>
                  {short(b.batter)} · {runLabel(b.runs)} · {b.over - 1}.{b.ball}
                </title>
                <line
                  x1="0"
                  y1="11"
                  x2={x}
                  y2={y}
                  stroke={color(b.runs)}
                  strokeWidth="1.2"
                  opacity=".85"
                />
                <circle cx={x} cy={y} r="3" fill={color(b.runs)} />
              </g>
            )
          })}
        </svg>
        <div>
          <b>{runLabel(shots.reduce((n, b) => n + b.runs, 0))} off the bat</b>
          {[1, 4, 6].map((n) => (
            <span key={n}>
              <i style={{ background: color(n) }} />
              {n === 1 ? '1–3 runs' : n === 4 ? 'Fours' : 'Sixes'}
              <b>{shots.filter((b) => (n === 1 ? b.runs < 4 : b.runs === n)).length}</b>
            </span>
          ))}
          <p>
            {shots.length
              ? 'Select a shot to replay it. Directions are simulated.'
              : 'Scoring shots will appear here.'}
          </p>
        </div>
      </div>
    </div>
  )
}
export function Hero({ all, balls, status, rewind, notice, paused }) {
  const b = balls.at(-1),
    other = b.innings === 2 ? balls.find((x) => x.inningsEnd && x.innings === 1) : null
  const current = balls.filter((x) => x.innings === b.innings && x.over === b.over)
  const display = paused ? 'Replay' : status
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: 'Krikbuzz Live', url: location.href })
      else {
        await navigator.clipboard.writeText(location.href)
        notice('Match link copied')
      }
    } catch (e) {
      if (e.name !== 'AbortError') notice('Copy the match URL from the address bar.')
    }
  }
  function team(code, score) {
    return (
      <div className="team">
        <img src={'/' + flags[code] + '.svg'} alt={teams[code]} />
        <b>{code}</b>
        {score ? (
          <div className="total">
            {score.runs}/{score.wickets} <span>({score.overs})</span>
          </div>
        ) : (
          <span className="yet">Yet to bat</span>
        )}
      </div>
    )
  }
  return (
    <section className="hero" aria-label="Live scoreboard">
      <div className="heroMain">
        <div className="meta">
          <span className={'live ' + display}>
            <i />
            {display}
          </span>
          <b>T20I</b>
          <span className="venue">{venues[b.teams[0]]}</span>
          <button className="share" onClick={share} aria-label="Share match">
            <Share2 size={17} />
          </button>
        </div>
        <h1 className="scores">
          {team(b.team, b.score)}
          <small>vs</small>
          {team(opponent(b.team, b.teams), other?.score)}
        </h1>
        <div className="context">
          <strong>{situation(b)}</strong>
          <div className="rates">
            CRR <b>{b.score.runRate}</b>
            {b.target && !b.inningsEnd ? (
              <>
                <span />
                RRR <b>{rate(b.target - b.score.runs, 120 - b.score.legalBalls)}</b>
              </>
            ) : null}
          </div>
        </div>
        <span role="status" className="sr">
          {b.team} {b.score.runs} for {b.score.wickets} after {b.score.overs} overs. {b.commentary}
        </span>
      </div>
      <div className="overbar">
        <b>This over</b>
        <div className="dots">
          {current.map((x) => (
            <Dot key={x.seq} ball={x} />
          ))}
          {Array.from({ length: 6 - current.filter((x) => x.legal).length }, (_, i) => (
            <Dot key={'p' + i} />
          ))}
        </div>
        <span className="overRuns">
          {b.overRuns} {b.overRuns === 1 ? 'run' : 'runs'}
        </span>
        <button
          aria-label={paused ? 'Go live' : 'Rewind'}
          className="rewind"
          onClick={() => rewind(paused ? null : b.seq)}
        >
          {paused ? <Radio /> : <History />}
          <span>{paused ? 'Go live' : 'Rewind'}</span>
        </button>
      </div>
      {paused && (
        <div className="scrub">
          <button
            aria-label="Previous ball"
            disabled={balls.length === 1}
            onClick={() => rewind(b.seq - 1)}
          >
            <ChevronLeft />
          </button>
          <input
            aria-label="Replay delivery"
            type="range"
            min={all[0].seq}
            max={all.at(-1).seq}
            value={b.seq}
            onChange={(e) => rewind(+e.target.value)}
          />
          <button
            aria-label="Next ball"
            disabled={b.seq === all.at(-1).seq}
            onClick={() => rewind(b.seq + 1)}
          >
            <ChevronRight />
          </button>
          <span>{all.length - balls.length} behind</span>
        </div>
      )}
    </section>
  )
}
function Bat() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="currentColor">
      <path d="M18.5 2a1.5 1.5 0 0 1 2 2l-5 5 1 1a2 2 0 0 1 0 3L8 21a2 2 0 0 1-3 0l-3-3a2 2 0 0 1 0-3l8-8a2 2 0 0 1 3 0l.5.5z" />
      <circle cx="19" cy="19" r="3" />
    </svg>
  )
}
function Crease({ inn, b }) {
  const { batting, bowling } = figures(inn)
  const p = bowling.find((x) => x.name === b.bowler)
  return b.inningsEnd ? null : (
    <div className="crease">
      {b.pair.map((name, i) => {
        const a = batting.find((x) => x.name === name)
        return (
          <div key={name}>
            <span>
              {i === 0 && <Bat />}
              {name}
            </span>
            <b>
              {a?.runs || 0}
              {i === 0 ? '*' : ''} <small>({a?.balls || 0})</small>
            </b>
          </div>
        )
      })}
      <div>
        <span>
          <i />
          {p.name}
        </span>
        <b>
          {p.wickets}-{p.runs} <small>({overs(p.balls)})</small>
        </b>
      </div>
    </div>
  )
}
function Feed({ balls, rewind }) {
  const [filter, setFilter] = useState('All balls'),
    [limit, setLimit] = useState(15)
  const rows = balls
    .filter((x) => filter === 'All balls' || (filter === 'Wickets' ? x.wicket : x.runs >= 4))
    .reverse()
  const b = balls.at(-1)
  return (
    <>
      <Crease inn={balls.filter((x) => x.innings === b.innings)} b={b} />
      <div className="feedHead">
        <h2>Ball by ball</h2>
        <label className="select">
          <select aria-label="Filter balls" value={filter} onChange={(e) => setFilter(e.target.value)}>
            {['All balls', 'Boundaries', 'Wickets'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <ChevronDown size={15} />
        </label>
      </div>
      {!rows.length && <p className="empty">No {filter.toLowerCase()} in this match yet.</p>}
      {rows.slice(0, limit).map((x) => (
        <article className="delivery" key={x.seq}>
          <button
            className="number"
            title="Replay this ball"
            onClick={() => {
              rewind(x.seq)
              window.scrollTo({ top: 0, behavior: 'smooth' })
            }}
          >
            {x.over - 1}.{x.ball}
          </button>
          <Dot ball={x} />
          <div>
            <b>
              {x.bowler} to {x.batter}
            </b>
            <p>{x.commentary}</p>
          </div>
          <span className="running">
            {x.team} {x.score.runs}/{x.score.wickets}
          </span>
        </article>
      ))}
      {limit < rows.length && (
        <button className="more" onClick={() => setLimit(limit + 15)}>
          Earlier deliveries <ChevronDown size={16} />
        </button>
      )}
    </>
  )
}
function Card({ inn }) {
  const b = inn.at(-1),
    { batting, bowling } = figures(inn)
  return (
    <div className="innings">
      <h2>
        {teams[b.team]}{' '}
        <span>
          {b.score.runs}/{b.score.wickets} ({b.score.overs})
        </span>
      </h2>
      <table>
        <thead>
          <tr>
            <th>Batting</th>
            <th>R</th>
            <th>B</th>
            <th>4s</th>
            <th>6s</th>
            <th>SR</th>
          </tr>
        </thead>
        <tbody>
          {batting.map((a) => (
            <tr key={a.name}>
              <td>
                {a.name}
                {!a.out ? ' *' : ''}
              </td>
              <td>{a.runs}</td>
              <td>{a.balls}</td>
              <td>{a.fours}</td>
              <td>{a.sixes}</td>
              <td>{a.balls ? ((100 * a.runs) / a.balls).toFixed(1) : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Extras {b.score.extras} · {b.score.runRate} runs per over
      </p>
      <table>
        <thead>
          <tr>
            <th>Bowling</th>
            <th>O</th>
            <th>R</th>
            <th>W</th>
            <th>Dots</th>
            <th>Econ</th>
          </tr>
        </thead>
        <tbody>
          {bowling.map((p) => (
            <tr key={p.name}>
              <td>{p.name}</td>
              <td>{overs(p.balls)}</td>
              <td>{p.runs}</td>
              <td>{p.wickets}</td>
              <td>{p.dots}</td>
              <td>{rate(p.runs, p.balls)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function Momentum({ inn, rewind }) {
  const rows = Object.values(Object.fromEntries(inn.map((x) => [x.over, x])))
  const max = Math.max(12, ...rows.map((x) => x.overRuns))
  return (
    <div className="innings">
      <Wagon inn={inn} rewind={rewind} />
      <h2>{teams[inn[0].team]} · Runs by over</h2>
      <div className="bars">
        {rows.map((b) => (
          <button key={b.seq} title={'Replay over ' + b.over} onClick={() => rewind(b.seq)}>
            <b>{b.overRuns}</b>
            <i
              style={{ height: Math.max(2, (b.overRuns / max) * 120) }}
              className={inn.some((x) => x.over === b.over && x.wicket) ? 'lost' : ''}
            />
            {b.over}
          </button>
        ))}
      </div>
      <p>Red bars mark wickets. Choose an over to replay it.</p>
    </div>
  )
}
export function Match({ balls, rewind, tab, setTab }) {
  const innings = [2, 1].map((n) => balls.filter((x) => x.innings === n)).filter((xs) => xs.length)
  return (
    <section className="card match">
      <nav className="tabs" aria-label="Match views">
        {[
          ['Commentary', Radio],
          ['Scorecard', Table2],
          ['Momentum', ChartNoAxesColumn],
          ['Highlights', Zap],
        ].map(([label, Icon]) => (
          <button key={label} aria-pressed={label === tab} onClick={() => setTab(label)}>
            <Icon size={18} />
            {label}
          </button>
        ))}
      </nav>
      {tab === 'Commentary' ? (
        <Feed balls={balls} rewind={rewind} />
      ) : (
        innings.map((inn) => {
          const b = inn.at(-1)
          if (tab === 'Scorecard') return <Card key={b.innings} inn={inn} />
          if (tab === 'Momentum') return <Momentum key={b.innings} inn={inn} rewind={rewind} />
          return (
            <div className="innings" key={b.innings}>
              <h2>
                {teams[b.team]} · {b.inningsEnd ? 'Innings summary' : 'Key moments'}
              </h2>
              {b.highlights?.map((h) => (
                <p key={h} className="highlight">
                  <Sparkles size={16} />
                  {h}
                </p>
              ))}
              {inn
                .filter((x) => x.wicket || x.runs === 6 || x.runs === 4)
                .reverse()
                .slice(0, 6)
                .map((x) => (
                  <button key={x.seq} onClick={() => rewind(x.seq)} className="moment">
                    <Dot ball={x} />
                    {x.over - 1}.{x.ball} · {x.commentary}
                    <Rewind size={16} />
                  </button>
                ))}
              {!inn.some((x) => x.wicket || x.runs >= 4) && (
                <p>Boundaries and wickets will appear here.</p>
              )}
            </div>
          )
        })
      )}
    </section>
  )
}
