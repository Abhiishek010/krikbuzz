import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'

// The VAPID public key is generated once and saved in the same SQLite database
// as users, matches and picks. A fresh database gets a different key.
const [action, url] = process.argv.slice(2)
assert.ok(
  ['record', 'verify'].includes(action) && url,
  'Use node test/volume.js record|verify https://your-app',
)
const base = new URL(url).origin
const hash = (s) => createHash('sha256').update(s).digest('hex')
const file = 'tmp/volume-' + hash(base).slice(0, 16) + '.json'
async function get(path) {
  const response = await fetch(base + '/api/' + path, { signal: AbortSignal.timeout(10000) })
  assert.ok(response.ok, 'HTTP ' + response.status + ' on ' + path)
  return response.json()
}
const { key } = await get('push/key')
assert.ok(typeof key === 'string' && key.length > 40, 'Missing public push key')
const { matches } = await get('matches')
const seq = matches.find((m) => m.id === 'demo')?.seq
assert.ok(Number.isSafeInteger(seq), 'Demo unavailable')
const fingerprint = hash(key)
if (action === 'record') {
  mkdirSync('tmp', { recursive: true })
  writeFileSync(file, JSON.stringify({ seq, fingerprint }))
  console.log(
    'Baseline recorded for',
    base,
    'at demo sequence',
    seq,
    'Run verify after the next deployment.',
  )
} else {
  const previous = JSON.parse(readFileSync(file, 'utf8'))
  assert.ok(
    previous.fingerprint === fingerprint,
    'Database identity changed. Check the volume, DB_PATH and any intentional VAPID key rotation.',
  )
  assert.ok(seq >= previous.seq, 'Demo sequence went backwards. Check your database and backups.')
  console.log('Database fingerprint matches. Demo sequence', previous.seq, '->', seq)
  console.log('This checks persistence only if the service actually restarted between runs.')
}
