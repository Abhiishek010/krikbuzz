import WebSocket from 'ws'
import assert from 'node:assert/strict'
import { createApp } from '../server/app.js'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
const app = process.env.BASE_URL ? null : await createApp({ DB_PATH: ':memory:', AI_OFF: '1' })
if (app) {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
}
const base = process.env.BASE_URL || 'http://127.0.0.1:' + app.server.address().port
const matchId = process.env.MATCH_ID || 'demo'
const live = async () =>
  (await (await fetch(base + '/api/matches')).json()).matches.find((x) => x.id === matchId).seq
const start = await live()
const clients = []
const times = []
let liveDeliveries = 0
async function confirm(seq) {
  while (clients.some((client) => client.seq < seq)) await wait(2)
  // The last client has received this ball. Measure on the server's own clock
  // after the acknowledgement returns to the API, including the return trip.
  const res = await fetch(base + '/api/health', { cache: 'no-store' })
  const stamp = Number(res.headers.get('X-Krikbuzz-Time'))
  assert.ok(stamp && res.ok, 'Use a server with X-Krikbuzz-Time enabled')
  await res.json()
  const upperBound = stamp - clients[0].timestamps.get(seq)
  assert.ok(upperBound >= 0, 'Check backend clocks or proxy caching')
  times.push(upperBound)
}
const timeout = setTimeout(() => {
  console.error('Timed out waiting for all clients')
  process.exit(1)
}, 30000)
function connect(since) {
  const ws = new WebSocket(
    base.replace(/^http/, 'ws') +
      '/ws?matchId=' +
      encodeURIComponent(matchId) +
      '&directory=1&since=' +
      since,
  )
  const c = { ws, seq: since, ready: false, replayed: 0, timestamps: new Map() }
  ws.on('message', (raw) => {
    const b = JSON.parse(raw)
    if (b.type === 'ready') c.ready = true
    if (b.type !== 'ball') return
    assert.equal(b.matchId, matchId)
    assert.equal(b.seq, ++c.seq)
    c.timestamps.set(b.seq, b.time)
    if (c.ready) liveDeliveries++
    else c.replayed++
  })
  return c
}
try {
  for (let i = 0; i < 50; i++) clients.push(connect(start))
  while (!clients.every((c) => c.ready)) await wait(20)
  const baseline = await live()
  for (let i = 1; i <= 4; i++) await confirm(baseline + i)
  assert.ok(liveDeliveries >= 200)
  const c = clients.pop()
  c.ws.terminate()
  while ((await live()) < c.seq + 2) await wait(100)
  const back = connect(c.seq)
  clients.push(back)
  while (!back.ready) await wait(2)
  assert.ok(back.replayed >= 2)
  await confirm(c.seq + back.replayed + 1)
  times.sort((a, b) => a - b)
  console.log({
    matchId,
    clients: 50,
    liveDeliveries,
    allClientAckMs: times,
    worstUpperBoundMs: times.at(-1),
    replayed: back.replayed,
  })
  assert.ok(times.at(-1) < 1000, 'Delivery and acknowledgement exceeded one second')
} finally {
  clearTimeout(timeout)
  for (const c of clients) c.ws.terminate()
  app?.close()
}
