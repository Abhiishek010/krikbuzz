import express from 'express'
import { createServer } from 'node:http'
import { openStore, fail, interval } from './store.js'
import { auth, field, limit } from './auth.js'
import { intelligence } from './ai.js'
import { notifications } from './push.js'
import { hub, cursor } from './hub.js'
import { market } from '../game.js'

export async function createApp(env = process.env) {
  const store = openStore(env.DB_PATH || 'data/live.sqlite')
  const app = express(),
    server = createServer(app)
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff')
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:",
    )
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store')
    next()
  })
  app.use(express.json({ limit: '8kb' }))
  app.get('/api/health', (req, res) =>
    res.set('X-Krikbuzz-Time', String(Date.now())).json({ status: 'ok' }),
  )
  const user = await auth(app, store, env)
  const io = await hub(server, store, env.REDIS_URL)
  const ai = intelligence(env)
  const notify = notifications(app, store, env)
  const board = () => io.publish({ type: 'leaderboard', leaderboard: store.board() })
  function step(force = false, outcome) {
    const ball = store.tick(force, outcome)
    if (!ball) return
    io.publish(ball)
    if (ball.overEnd || ball.inningsEnd) board()
    if (ball.wicket) notify(ball).catch(console.error)
    ai.describe(ball)
      .then((fields) => {
        if (!fields.commentary && !fields.highlights) return
        store.enrich(ball.seq, fields)
        io.publish({ type: 'commentary', seq: ball.seq, ...fields })
      })
      .catch(console.error)
    return ball
  }
  app.get('/api/matches', (req, res) => {
    const last = store.last()
    res.json({
      matches: [
        {
          id: 'demo',
          teams: ['IND', 'AUS'],
          status: 'live',
          seq: last.seq,
          innings: last.innings,
          over: last.over,
          score: last.score,
          nextPrediction: market(last),
          ai: ai.status(),
        },
      ],
    })
  })
  const api = express.Router()
  app.use('/api/matches/demo', api)
  api.get('/balls', (req, res) => {
    const since = cursor(req.query.since)
    if (since < 0) fail(400, 'Invalid cursor.')
    res.json({ balls: store.after(since) })
  })
  api.get('/snapshot', (req, res) =>
    res.json({ balls: store.round(), chat: store.chat(), leaderboard: store.board(), ai: ai.status() }),
  )
  api.get('/leaderboard', (req, res) => res.json({ leaderboard: store.board() }))
  api.get('/predictions', user, (req, res) => res.json({ predictions: store.picks(req.user.id) }))
  api.post('/predictions', user, (req, res) => {
    const prediction = store.pick(req.user.id, req.body || {})
    board()
    res.json({ prediction })
  })
  api.get('/chat', (req, res) => res.json({ messages: store.chat() }))
  api.post('/chat', user, async (req, res) => {
    const text = field(req.body?.text, 280)
    store.checkRate(req.user.id)
    limit('moderate:' + req.user.id, 20, 10000)
    if (!(await ai.moderate(text)))
      fail(422, 'Keep it friendly. Personal attacks and abuse are blocked.')
    const message = store.post(req.user, text)
    io.publish(message)
    res.json({ message })
  })
  api.post('/ask', async (req, res) => {
    limit('ask:' + req.ip, 40)
    const question = field(req.body?.question, 220),
      balls = store.round()
    res.json({ ...(await ai.ask(question, balls)), seq: balls.at(-1).seq })
  })
  const admin = (req, res, next) => {
    if (req.user.role !== 'admin') fail(403, 'Administrator access required.')
    next()
  }
  api.get('/admin', user, admin, (req, res) => {
    res.json({
      ...store.activity(),
      ...io.status(),
      ai: ai.status(),
      intervalMs: env.PAUSE === '1' ? null : interval,
    })
  })
  api.post('/simulate', user, admin, (req, res) => {
    res.json({ ball: step(true) })
  })
  app.get('/admin', (req, res) => res.sendFile('index.html', { root: 'dist' }))
  app.use(express.static('dist'))
  app.use((req, res) => res.status(404).json({ error: 'Not found.' }))
  app.use((e, req, res, next) => {
    if (!e.status) console.error(e)
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Server error.' })
  })
  const timer =
    env.PAUSE !== '1' &&
    setInterval(() => {
      try {
        step()
      } catch (e) {
        console.error(e)
      }
    }, 100)
  return {
    server,
    step,
    store,
    close() {
      clearInterval(timer)
      io.close()
      ai.close()
      server.close()
      store.db.close()
    },
  }
}
