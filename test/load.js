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
const live = async () => (await (await fetch(base + '/api/matches')).json()).matches[0].seq
const start = await live(),
  clients = [],
  times = []
const timeout = setTimeout(() => {
  console.error('Timed out waiting for all clients')
  process.exit(1)
}, 30000)
function connect(since) {
  const ws = new WebSocket(base.replace(/^http/, 'ws') + '/ws?matchId=demo&since=' + since)
  const c = { ws, seq: since, ready: false, replayed: 0 }
  ws.on('message', (raw) => {
    const b = JSON.parse(raw)
    if (b.type === 'ready') c.ready = true
    if (b.type !== 'ball') return
    assert.equal(b.seq, ++c.seq)
    if (c.ready) times.push(Date.now() - b.time)
    else c.replayed++
  })
  return c
}
try {
  for (let i = 0; i < 50; i++) clients.push(connect(start))
  while (!clients.every((c) => c.ready)) await wait(20)
  const baseline = await live()
  while (clients.some((c) => c.seq < baseline + 4)) await wait(20)
  assert.ok(times.length >= 200)
  const c = clients.pop()
  c.ws.terminate()
  while ((await live()) < c.seq + 2) await wait(100)
  const back = connect(c.seq)
  clients.push(back)
  while (!back.ready || back.seq <= c.seq + back.replayed) await wait(20)
  assert.ok(back.replayed >= 2)
  times.sort((a, b) => a - b)
  console.log({
    clients: 50,
    liveDeliveries: times.length,
    minMs: times[0],
    p95: times[Math.floor(times.length * 0.95)],
    maxMs: times.at(-1),
    replayed: back.replayed,
  })
  // Separate Node processes may round the Windows wall clock differently.
  // Keep the raw minimum visible, including sub-tick negative samples.
  assert.ok(times[0] >= -5, 'Clock skew exceeds 5 ms. Synchronize client and server clocks.')
  assert.ok(times.at(-1) < 1000, 'End-to-end delivery exceeded one second')
} finally {
  clearTimeout(timeout)
  for (const c of clients) c.ws.terminate()
  app?.close()
}
