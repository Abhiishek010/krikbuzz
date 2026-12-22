import { createApp } from '../server/app.js'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import WebSocket from 'ws'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
mkdirSync('tmp', { recursive: true })
const env = {
  REDIS_URL: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  DB_PATH: 'tmp/' + randomUUID() + '.sqlite',
  PAUSE: '1',
  AI_OFF: '1',
}
const deadline = setTimeout(() => {
  console.error('Two-node test timed out')
  process.exit(1)
}, 15000)
const hosts = []
try {
  for (let i = 0; i < 2; i++) {
    const app = await createApp(env)
    hosts.push(app)
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
  }
  const [a, b] = hosts
  const ws = new WebSocket('ws://127.0.0.1:' + b.server.address().port + '/ws?matchId=demo&since=192')
  const next = async () => JSON.parse((await once(ws, 'message'))[0])
  assert.equal((await next()).type, 'ready')
  const delivery = next()
  const sent = a.step(true)
  assert.deepEqual(await delivery, sent)
  assert.equal(b.step(), undefined)
  // A leaderboard update has no polling fallback. It must arrive through Redis.
  const board = next()
  const url = 'http://127.0.0.1:' + a.server.address().port
  const post = (path, body, token) =>
    fetch(url + '/api/' + path, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + token },
    })
  const { token } = await (
    await post('auth/signup', {
      email: 'test@example.invalid',
      name: 'Cluster test',
      password: 'test-password',
    })
  ).json()
  const pick = await post('matches/demo/predictions', { innings: 2, over: 14, bucket: '0-5' }, token)
  assert.equal(pick.status, 200)
  assert.equal((await board).leaderboard[0].name, 'Cluster test')
  const chat = next()
  await post('matches/demo/chat', { text: 'Hello from node A' }, token)
  assert.equal((await chat).text, 'Hello from node A')
  const extra = a.store.create(['SL', 'SA'])
  assert.deepEqual(b.store.match(extra.id).fixture, extra.fixture)
  const live = new WebSocket('ws://127.0.0.1:' + b.server.address().port + '/ws?matchId=sl-sa&since=1')
  assert.equal(JSON.parse((await once(live, 'message'))[0]).type, 'ready')
  const pending = once(live, 'message')
  a.step(true, 1)
  const other = a.step(true, 6, extra)
  assert.deepEqual(JSON.parse((await pending)[0]), other)
  live.terminate()
  console.log(
    'Two hubs passed. Ball, leaderboard and chat reached node B. Shared clock skipped duplicate tick.',
  )
} finally {
  clearTimeout(deadline)
  hosts.forEach((app) => app.close())
}
