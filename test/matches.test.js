import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import WebSocket from 'ws'
import { createApp } from '../server/app.js'
import { openStore } from '../server/store.js'
import { deliver, fixtures } from '../game.js'
import { refusal, answers } from '../server/facts.js'
import { databasePath } from '../server/database-path.js'

test('Railway DB_PATH strips pasted whitespace and reopens the same database', async () => {
  assert.equal(databasePath({ DB_PATH: '\t/app/data/live.sqlite' }), '/app/data/live.sqlite')
  assert.equal(databasePath({ DB_PATH: '  ' }), 'data/live.sqlite')
  assert.equal(databasePath({ DB_PATH: ':memory:' }), ':memory:')
  assert.throws(() => databasePath({ DB_PATH: '/app/\tdata/live.sqlite' }), /DB_PATH/)
  const path = 'tmp/' + randomUUID() + '/match data/live.sqlite'
  const app = await createApp({ DB_PATH: '\t' + path + ' \r\n', PAUSE: '1', AI_OFF: '1' })
  const ball = app.store.tick(true, 4)
  app.close()
  const reopened = openStore(path)
  assert.deepEqual(reopened.last(), ball)
  reopened.db.close()
})

test('SQLite creates nested parents, reopens saved data and rejects a directory as DB_PATH', () => {
  const dir = 'tmp/' + randomUUID() + '/data'
  const path = dir + '/live.sqlite'
  const first = openStore(path)
  const ball = first.tick(true, 4)
  first.db.close()
  const reopened = openStore(path)
  assert.deepEqual(reopened.last(), ball)
  reopened.db.close()
  assert.throws(
    () => openStore(dir),
    (error) => /DB_PATH points to a directory/.test(error.cause.message),
  )
})

test('legacy demo records survive upgrade, new fixtures survive restart', () => {
  mkdirSync('tmp', { recursive: true })
  const path = 'tmp/' + randomUUID() + '.sqlite'
  const db = new DatabaseSync(path)
  db.exec(`
 CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,name TEXT,hash TEXT,role TEXT);
 INSERT INTO users VALUES(1,'fan@test.in','Fan','','fan');
 CREATE TABLE balls(seq INTEGER PRIMARY KEY, round INTEGER, innings INTEGER, json TEXT);
 CREATE TABLE picks(user INTEGER,round INTEGER,innings INTEGER,over INTEGER,bucket TEXT,points INTEGER,actual TEXT);
 INSERT INTO picks VALUES(1,1,1,1,'0-5',10,'0-5');
 CREATE TABLE chat(id INTEGER PRIMARY KEY,user INTEGER,time INTEGER,text TEXT);
 INSERT INTO chat VALUES(1,1,1000,'Go team');
 CREATE TABLE subscriptions(endpoint TEXT PRIMARY KEY,json TEXT);
 INSERT INTO subscriptions VALUES('ep','{}');`)
  const b = deliver(null, 4)
  delete b.teams
  db.prepare('INSERT INTO balls VALUES(1,1,1,?)').run(JSON.stringify(b))
  db.close()
  const first = openStore(path)
  assert.deepEqual(first.last().teams, ['IND', 'AUS'])
  assert.equal(first.last().score.runs, 4)
  assert.equal(first.picks(1)[0].team, 'AUS')
  assert.equal(first.board()[0].points, 10)
  assert.equal(first.chat()[0].text, 'Go team')
  assert.equal(first.sql('select matchId from subscriptions').get().matchId, 'demo')
  assert.deepEqual(first.match('eng-sa').chat(), [])
  first.create(['IND', 'PAK']).tick(true, 4)
  first.db.close()
  const second = openStore(path)
  assert.equal(second.match('ind-pak').last().seq, 2)
  assert.equal(second.tick(true, 2).seq, 2)
  assert.equal(second.list().length, 5)
  second.db.close()
})

test('each lineup chases, loops and answers about its own teams', () => {
  for (const fixture of fixtures) {
    const [home, away] = fixture.teams
    const balls = []
    for (let i = 0; i < 10; i++) balls.push(deliver(balls.at(-1), 'W', Date.now(), fixture))
    assert.equal(balls[0].team, away)
    const chase = deliver(balls.at(-1), 1, Date.now(), fixture)
    assert.equal(chase.team, home)
    balls.push(chase)
    for (const code of fixture.teams) {
      assert.ok(answers('What is the score of ' + code + '?', balls).length, code)
      assert.ok(answers('What is the run rate of ' + code + '?', balls).length, code)
    }
    const restart = deliver(chase, 0, Date.now(), fixture)
    assert.equal(restart.team, away)
    assert.equal(restart.round, 2)
    assert.equal(restart.seq, 12)
  }
})

test(
  'admin creation, match isolation, replay and independent settlement',
  { timeout: 15000 },
  async (t) => {
    const admin = { email: 'admin@test.in', password: 'test-password' }
    const app = await createApp({
      DB_PATH: ':memory:',
      AI_OFF: '1',
      PAUSE: '1',
      ADMIN_EMAIL: admin.email,
      ADMIN_PASSWORD: admin.password,
    })
    t.after(() => app.close())
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const host = '127.0.0.1:' + app.server.address().port
    async function call(path, body, token, status = 200, method = body ? 'POST' : 'GET') {
      const res = await fetch('http://' + host + '/api/' + path, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: body ? JSON.stringify(body) : undefined,
      })
      assert.equal(res.status, status, path)
      if (status !== 204) return res.json()
    }
    const list = (await call('matches')).matches
    assert.deepEqual(
      list.map((x) => x.id),
      fixtures.map((f) => f.id),
    )
    await call('matches/missing/snapshot', null, null, 404)
    const auth = (await call('auth/login', admin)).token
    const fan = (
      await call('auth/signup', { email: 'fan@test.in', password: admin.password, name: 'Another fan' })
    ).token
    const pair = { teams: ['IND', 'PAK'] }
    const directory = new WebSocket(
      'ws://' + host + '/ws?matchId=demo&directory=1&since=' + list[0].seq,
    )
    const frames = []
    directory.on('message', (data) => frames.push(JSON.parse(data)))
    await once(directory, 'message')
    assert.equal(frames[0].type, 'ready')
    assert.equal(frames[0].matches.length, 4)
    await call('matches', pair, null, 401)
    await call('matches', pair, fan, 403)
    for (const teams of [['SL', 'SL'], ['XX', 'NZ'], ['ENG']])
      await call('matches', { teams }, auth, 400)
    const a = (await call('matches', pair, auth, 201)).match
    await call('matches', { teams: ['PAK', 'IND'] }, auth, 409)
    const b = (await call('matches', { teams: ['ENG', 'NZ'] }, auth, 201)).match
    assert.equal(a.seq, 1)
    assert.equal(b.seq, 1)
    const first = 'matches/' + a.id + '/',
      second = 'matches/' + b.id + '/'
    const ws = new WebSocket('ws://' + host + '/ws?matchId=' + a.id + '&since=0')
    const received = []
    ws.on('message', (data) => received.push(JSON.parse(data)))
    const waitFor = async (type) => {
      while (received.at(-1)?.type !== type) await once(ws, 'message')
    }
    await waitFor('ready')
    assert.deepEqual(
      received.map((x) => x.type),
      ['ball', 'ready'],
    )
    const { ball } = await call(second + 'simulate', {}, auth)
    while (!frames.some((frame) => frame.matches?.some((x) => x.id === b.id && x.seq === 2)))
      await once(directory, 'message')
    const newCard = frames.at(-1).matches.find((x) => x.id === b.id)
    assert.equal(newCard.score.runRate, ball.score.runRate)
    assert.equal(newCard.team, 'NZ')
    assert.equal(newCard.score.runs, ball.score.runs)
    await call(second + 'chat', { text: 'Come on NZ' }, fan)
    const pick = { innings: 1, over: 2, bucket: '0-5' }
    await call(second + 'predictions', pick, fan)
    assert.deepEqual((await call(first + 'chat')).messages, [])
    assert.deepEqual((await call(first + 'leaderboard')).leaderboard, [])
    await call(first + 'chat', { text: 'Come on Pakistan' }, fan)
    await call(first + 'predictions', pick, fan)
    await call(first + 'predictions', pick, fan, 409)
    assert.equal((await call(first + 'admin', null, auth)).connections, 1)
    assert.equal((await call(second + 'admin', null, auth)).connections, 0)
    assert.equal((await call(first + 'ask', { question: 'What is the score of NZ?' })).answer, refusal)
    assert.notEqual(
      (await call(first + 'ask', { question: 'What is the score of Pakistan?' })).answer,
      refusal,
    )
    for (let i = 0; i < 11; i++) app.step(true, 0, app.store.match(a.id))
    await waitFor('leaderboard')
    assert.equal((await call(first + 'leaderboard')).leaderboard[0].points, 10)
    assert.equal((await call(second + 'leaderboard')).leaderboard[0].points, 0)
    assert.equal((await call(second + 'predictions', null, fan)).predictions[0].points, null)
    assert.equal((await call(second + 'balls?since=1')).balls.length, 1)
    await call(first + 'chat', { text: 'Great over' }, fan)
    while (received.at(-1)?.text !== 'Great over') await once(ws, 'message')
    assert.ok(received.every((x) => x.matchId === a.id))
    assert.deepEqual(
      received.filter((x) => x.type === 'ball').map((x) => x.seq),
      Array.from({ length: 12 }, (_, i) => i + 1),
    )
    ws.terminate()
    assert.ok(frames.every((frame) => frame.type === 'ready' || frame.type === 'scores'))
    directory.terminate()
    const endpoint = 'https://fcm.googleapis.com/test'
    for (const matchId of [a.id, b.id])
      await call('push', { endpoint, keys: { auth: 'test', p256dh: 'test' }, matchId }, null, 204)
    assert.equal((await call('push/status', { endpoint })).matches.length, 2)
    assert.deepEqual((await call('push', { endpoint, matchId: a.id }, null, 200, 'DELETE')).matches, [
      b.id,
    ])
  },
)
