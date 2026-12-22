import { useEffect, useRef, useState } from 'react'
import {
  CircleHelp,
  Send,
  MessagesSquare,
  Sparkles,
  Mic,
  LockKeyhole,
  Check,
  ArrowUp,
  X,
} from 'lucide-react'
import { api } from './live'
import { market, buckets, teams } from '../game'

export function Modal({ children, title, icon, close }) {
  const ref = useRef()
  useEffect(() => {
    ref.current.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <section>
        <div className="modalHead">
          <h2>
            {icon}
            {title}
          </h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  )
}
export function Auth({ close, success }) {
  const [signup, setSignup] = useState(false)
  return (
    <Modal
      title={signup ? 'Create an account' : 'Sign in'}
      close={close}
      icon={<img width="34" alt="" src="/mark.svg" />}
    >
      <p>Make predictions, earn points and join fan chat.</p>
      <LoginForm key={String(signup)} signup={signup} success={success} />
      <button className="link" onClick={() => setSignup(!signup)}>
        {signup ? 'Already a fan? Sign in' : 'New to Krikbuzz? Create account'}
      </button>
    </Modal>
  )
}
export function LoginForm({ signup = false, success }) {
  const [error, setError] = useState(''),
    [loading, setLoading] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setLoading(true)
    try {
      success(
        await api(
          '/api/auth/' + (signup ? 'signup' : 'login'),
          Object.fromEntries(new FormData(e.target)),
        ),
      )
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }
  return (
    <form className="auth" onSubmit={submit}>
      {signup && (
        <label>
          Display name
          <input name="name" required maxLength={40} autoComplete="nickname" />
        </label>
      )}
      <label>
        Email
        <input type="email" name="email" required autoComplete="email" />
      </label>
      <label>
        Password
        <input
          type="password"
          name="password"
          placeholder="At least 8 characters"
          minLength={8}
          maxLength={256}
          required
          autoComplete={signup ? 'new-password' : 'current-password'}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={loading}>
        {loading ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
      </button>
    </form>
  )
}
export function Predict({ ball, user, login, notice, picks, refresh, online, open }) {
  const m = market(ball)
  const saved = picks.find((x) => x.round === m.round && x.innings === m.innings && x.over === m.over)
  const [choice, choose] = useState(''),
    [pending, setPending] = useState(false)
  const key = [m.round, m.innings, m.over].join('-')
  useEffect(() => choose(''), [key])
  async function submit() {
    if (!user) return login()
    setPending(true)
    try {
      await api('predictions', { ...m, bucket: choice })
      await refresh()
      notice('Prediction locked for over ' + m.over)
    } catch (e) {
      notice(e.message)
    } finally {
      setPending(false)
    }
  }
  return (
    <section className="card predict" id="predict">
      <img src="/target.webp" alt="" />
      <h2>
        Predict the over{' '}
        <button aria-label="How scoring works" onClick={() => open('rules')}>
          <CircleHelp size={16} />
        </button>
      </h2>
      <p>
        How many runs will {m.team} score
        <br /> in <b>over {m.over}</b>?
      </p>
      <div className="choices">
        {buckets.map((x) => (
          <button
            key={x}
            aria-pressed={(saved?.bucket || choice) === x}
            disabled={!!saved || pending || !online}
            onClick={() => choose(x)}
          >
            {x.replace('-', '–')} <span>runs</span>
          </button>
        ))}
      </div>
      <button
        className={'primary ' + (saved ? 'locked' : '')}
        disabled={!!saved || pending || !online || (!choice && !!user)}
        onClick={submit}
      >
        {saved ? (
          <>
            <Check />
            Prediction locked
          </>
        ) : pending ? (
          'Locking…'
        ) : !online ? (
          'Waiting for live play'
        ) : user ? (
          <>
            <LockKeyhole />
            Lock prediction
          </>
        ) : (
          'Sign in to predict'
        )}
      </button>
    </section>
  )
}
export function Chat({ user, login, messages, online, ball }) {
  const [text, setText] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const list = useRef()
  useEffect(() => {
    list.current.scrollTop = list.current.scrollHeight
  }, [messages])
  async function send(e) {
    e.preventDefault()
    if (!user) return login()
    if (!text.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await api('chat', { text })
      setText('')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="card chat" id="chat">
      <h2>
        <MessagesSquare />
        Fan chat{' '}
        <span className="online">
          <i />
          {online ? 'Live' : 'Paused'}
        </span>
      </h2>
      <div className="messages" role="log" ref={list}>
        {!messages.length && (
          <div className="welcome">
            <div className="avatar">
              <img src="/mark.svg" alt="" />
            </div>
            <div>
              <b>Match desk</b>
              <small> Match bot</small>
              <p>
                {ball.target
                  ? teams[ball.team] + ' are chasing ' + ball.target + '. Can they get there?'
                  : teams[ball.team] + ' are batting first. What’s your call for the total?'}
              </p>
            </div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id}>
            <div className={'avatar a' + (m.name.charCodeAt(0) % 4)}>{m.name[0].toUpperCase()}</div>
            <div>
              <b>{m.name}</b>
              <small>
                {new Date(m.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </small>
              <p>{m.text}</p>
            </div>
          </div>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <form className="composer" onSubmit={send}>
        <input
          aria-label="Chat message"
          placeholder={user ? 'Send a message…' : 'Sign in to chat…'}
          value={text}
          maxLength={280}
          onChange={(e) => setText(e.target.value)}
          readOnly={!user || busy}
          onClick={() => {
            if (!user) login()
          }}
        />
        <button aria-label="Send message" disabled={busy || !online}>
          <Send size={18} />
        </button>
      </form>
    </section>
  )
}
export function Board({ rows, user, open, picks }) {
  return (
    <div className="board">
      <p>
        10 points for an exact prediction, 3 for a neighbouring bucket. Points carry across rounds of
        this fixture.
      </p>
      {!rows.length && <p className="empty">No predictions yet. Make the first call!</p>}
      {rows.map((r, i) => (
        <div className="rank" key={r.id}>
          <b>{i + 1}</b>
          <span>
            {r.name}
            {r.id === user?.id ? ' (you)' : ''}
          </span>
          <small>{r.hits} exact</small>
          <b>{r.points} pts</b>
        </div>
      ))}
      {picks.length > 0 && (
        <>
          <h3>Your latest predictions</h3>
          {picks.slice(0, 6).map((p) => (
            <div key={JSON.stringify(p)} className="rank">
              <span>
                {p.team} · Over {p.over} · {p.bucket}
              </span>
              <b>{p.points === null ? 'Pending' : '+' + p.points + ' pts'}</b>
            </div>
          ))}
        </>
      )}
    </div>
  )
}
export function Ask({ close }) {
  const [text, setText] = useState(''),
    [rows, setRows] = useState([]),
    [busy, setBusy] = useState(false),
    [listening, setListening] = useState(false)
  const log = useRef(),
    recognizer = useRef()
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
  useEffect(() => () => recognizer.current?.abort(), [])
  useEffect(() => {
    log.current.scrollTop = log.current.scrollHeight
  }, [rows, busy])
  function speak() {
    if (listening) return recognizer.current?.stop()
    const r = (recognizer.current = new Speech())
    r.lang = 'en-IN'
    r.onresult = (e) => setText(e.results[0][0].transcript)
    r.onerror = () =>
      setRows((old) => [...old, { answer: 'Voice input is unavailable. Type your question below.' }])
    r.onend = () => setListening(false)
    r.start()
    setListening(true)
  }
  async function ask(question) {
    if (!question.trim() || busy) return
    setText('')
    setBusy(true)
    try {
      const result = await api('ask', { question })
      setRows((r) => [...r, { question, ...result }])
    } catch (e) {
      setRows((r) => [...r, { question, answer: e.message }])
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal close={close} title="Ask the match" icon={<Sparkles />}>
      <p>Answers come from the live scorecard and recorded deliveries.</p>
      <div className="questions" ref={log} role="log">
        {rows.map((r, i) => (
          <div key={i}>
            <b>{r.question}</b>
            <p>{r.answer}</p>
            {r.seq && <small>Through delivery #{r.seq}</small>}
          </div>
        ))}
        {busy && <p>Checking the match…</p>}
      </div>
      <div className="prompts">
        {['Who’s the top scorer?', 'How many sixes?', 'Current run rate?', 'Who’s on strike?'].map(
          (x) => (
            <button key={x} disabled={busy} onClick={() => ask(x)}>
              {x}
            </button>
          ),
        )}
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          ask(text)
        }}
      >
        <input
          aria-label="Question"
          placeholder={listening ? 'Listening…' : 'Ask a question…'}
          maxLength={220}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {Speech && (
          <button type="button" aria-pressed={listening} aria-label="Voice input" onClick={speak}>
            <Mic size={18} />
          </button>
        )}
        <button aria-label="Ask" disabled={busy}>
          <ArrowUp />
        </button>
      </form>
    </Modal>
  )
}
