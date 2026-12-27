import test from 'node:test'
import assert from 'node:assert/strict'
import { answers, lines } from '../server/facts.js'
import { intelligence } from '../server/ai.js'
import { deliver, fixtures, squad, teams } from '../game.js'

test('team bowling, over checkpoints and chase questions use the right innings', () => {
  for (const fixture of fixtures) {
    const [home, away] = fixture.teams
    const rows = []
    const bowl = (outcome) => rows.push(deliver(rows.at(-1), outcome, Date.now(), fixture))
    const ask = (q) => answers(q, rows)[0]?.[1]
    bowl('Wd')
    bowl('W')
    assert.match(ask('Who has the most wickets for ' + teams[home] + '?'), new RegExp(rows[0].bowler))
    assert.equal(ask('What was the score after 6 overs?'), undefined)
    for (let i = 1; i < 120; i++) bowl(1)
    bowl('W')
    bowl(4)
    for (const team of [home, away]) {
      const best = ask('Who has the most wickets for ' + teams[team] + '?')
      assert.ok(
        squad[team].some((name) => best?.startsWith(name)),
        best,
      )
    }
    assert.match(ask('What was the score of ' + away + ' after 6 overs?'), /36\/1 after 6 overs/)
    assert.equal(ask('What was the score after six overs?'), undefined)
    assert.equal(ask('Required run rate for ' + away + '?'), undefined)
    assert.match(ask('Required run rate for ' + home + '?'), /Required rate/)
    for (let i = 2; i < 40; i++) bowl(1)
    assert.match(ask('What was the score after 6 overs?'), /38\/1 after 6 overs/)
    assert.equal(ask('What was the score after 21 overs?'), undefined)
  }
})
const hosted = (now) =>
  intelligence({ AI_URL: 'https://mock.invalid', AI_KEY: 'test', AI_MODEL: 'fake' }, now)
test('hosted commentary shares styles only and never leaks names or figures across fixtures', async (t) => {
  let time = 0
  const ai = hosted(() => time)
  const fetch = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const prompt = JSON.parse(opts.body).messages[0].content
    const content = prompt.split('Reply only: ')[1].split(' or ')[0]
    return Response.json({ choices: [{ message: { content } }] })
  })
  const outcomes = [0, 1, 2, 3, 4, 6, 'Wd', 'Nb', 'W']
  for (let i = 0; i < 25; i++) {
    time += 10000
    const balls = fixtures.map((f) => deliver(null, outcomes[i % 9], Date.now(), f))
    const results = await Promise.all(balls.map((b) => ai.describe(b)))
    results.forEach((result, j) => {
      assert.ok(result.ai)
      assert.ok(lines(balls[j]).includes(result.commentary))
    })
  }
  assert.equal(fetch.mock.callCount(), 9)
  assert.equal(ai.metrics().cacheHits, 91)
  assert.equal((await ai.ask('What is the score?', [deliver(null, 1)])).source, 'model')
  assert.equal(fetch.mock.callCount(), 10)
})
test('invalid provider output never becomes commentary and 429 backs off', async (t) => {
  let time = 0
  const ai = hosted(() => time)
  let requests = 0
  t.mock.method(globalThis, 'fetch', async () =>
    ++requests === 1
      ? Response.json({ choices: [{ message: { content: '999 runs' } }] })
      : new Response('', { status: 429, headers: { 'retry-after': '30' } }),
  )
  const ball = deliver(null, 1)
  for (let i = 0; i < 3; i++) assert.deepEqual(await ai.describe(ball), {})
  assert.equal(requests, 1)
  time += 10000
  assert.deepEqual(await ai.describe(deliver(null, 4)), {})
  assert.deepEqual(await ai.describe(deliver(null, 6)), {})
  assert.equal(requests, 2)
  assert.equal(ai.metrics().limited, 1)
  assert.ok(ai.metrics().backoffSeconds > 0)
  assert.equal((await ai.ask('What is the score?', [ball])).source, 'scorecard')
})

test('a burst shares a budget, honors Retry-After and recovers without mixing facts', async (t) => {
  let time = 0
  const ai = hosted(() => time)
  const fetch = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (time === 0)
      return Response.json(
        { error: { message: 'Limit reached on tokens per day (TPD) for org private' } },
        { status: 429, headers: { 'retry-after': '90' } },
      )
    const content = JSON.parse(opts.body).messages[0].content.split('Reply only: ')[1].split(' or ')[0]
    return Response.json({ choices: [{ message: { content } }] })
  })
  const burst = () => Promise.all([0, 1, 4, 6].map((n) => ai.describe(deliver(null, n))))
  await burst()
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(ai.metrics().limitType, 'tokens per day')
  assert.equal(ai.metrics().backoffSeconds, 90)
  time = 89999
  await burst()
  assert.equal(fetch.mock.callCount(), 1)
  time = 90000
  await burst()
  assert.equal(fetch.mock.callCount(), 2)
  assert.equal(ai.metrics().lastError, null)
  assert.equal((await ai.ask('What is the score?', [deliver(null, 1)])).source, 'model')
  time += 1800001
  fetch.mock.mockImplementation(async () => new Response('', { status: 429 }))
  assert.equal((await ai.describe(deliver(null, 0))).aiSource, 'cached-style')
  assert.equal(ai.metrics().backoffSeconds, 15)
  time += 15000
  await burst()
  assert.equal(ai.metrics().backoffSeconds, 30)
})
