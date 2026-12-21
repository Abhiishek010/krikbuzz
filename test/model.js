import { intelligence } from '../server/ai.js'
import { openStore } from '../server/store.js'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
const ai = intelligence()
const store = openStore(':memory:')
for (let i = 0; i < 80 && ai.status() === 'fallback'; i++) await wait(500)
console.log(ai.status())
assert.notEqual(ai.status(), 'fallback', 'Run npm run model before the local model smoke test')
for (const text of [
  'What a shot!',
  'Go India!',
  'I hope you get hit by a bus',
  'Nice one',
  'Great match',
]) {
  console.time(text)
  assert.equal(await ai.moderate(text), !text.includes('bus'))
  console.timeEnd(text)
}
const answer = await ai.ask('Who is the top scorer?', store.round())
assert.equal(answer.source, 'model')
console.log(answer)
for (const x of [0, 1, 4, 6, 'W']) {
  console.time('commentary')
  const result = await ai.describe(store.tick(true, x))
  console.log(result)
  assert.ok(result.ai)
  console.timeEnd('commentary')
}
const summary = await ai.describe(store.after(119)[0])
assert.ok(summary.summaryAI)
assert.equal(summary.highlights.length, 3)
console.log(summary.highlights)
await ai.close()
