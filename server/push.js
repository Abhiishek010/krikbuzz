import * as webPush from 'web-push'
import { fail } from './store.js'
import { limit } from './auth.js'

export function notifications(app, store, env) {
  const keys = store.write(() => {
    const saved = store.sql("SELECT value FROM config WHERE key='vapid'").get()
    if (saved) return JSON.parse(saved.value)
    const keys = webPush.generateVAPIDKeys()
    store.sql("INSERT INTO config VALUES('vapid',?)").run(JSON.stringify(keys))
    return keys
  })
  const vapidDetails = { ...keys, subject: env.VAPID_SUBJECT || 'mailto:admin@example.org' }
  app.get('/api/push/key', (req, res) => res.json({ key: keys.publicKey }))
  const subscriptions = (endpoint) =>
    store
      .sql('SELECT matchId FROM subscriptions WHERE endpoint=?')
      .all(endpoint)
      .map((row) => row.matchId)
  app.post('/api/push/status', (req, res) => {
    if (typeof req.body?.endpoint !== 'string') fail(400, 'Missing endpoint.')
    res.json({ matches: subscriptions(req.body.endpoint) })
  })
  app.post('/api/push', (req, res) => {
    limit('push:' + req.ip, 30)
    const { endpoint, keys, matchId = 'demo' } = req.body || {}
    if (typeof matchId !== 'string' || !store.match(matchId)) fail(404, 'Match not found.')
    if (
      !/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\//.test(
        endpoint,
      ) ||
      !keys?.auth ||
      !keys?.p256dh
    )
      fail(400, 'Unsupported push service.')
    store
      .sql('INSERT OR REPLACE INTO subscriptions VALUES(?,?,?)')
      .run(matchId, endpoint, JSON.stringify({ endpoint, keys }))
    res.sendStatus(204)
  })
  app.delete('/api/push', (req, res) => {
    const { endpoint, matchId = 'demo' } = req.body || {}
    if (typeof endpoint !== 'string' || typeof matchId !== 'string') fail(400, 'Missing subscription.')
    store.sql('DELETE FROM subscriptions WHERE matchId=? AND endpoint=?').run(matchId, endpoint)
    res.json({ matches: subscriptions(endpoint) })
  })
  return async (b) => {
    const message = JSON.stringify({
      matchId: b.matchId,
      body:
        b.batter +
        ' is out! ' +
        b.team +
        ' ' +
        b.score.runs +
        '/' +
        b.score.wickets +
        ' (' +
        b.score.overs +
        ')',
    })
    for (const { json, endpoint } of store
      .sql('SELECT * FROM subscriptions WHERE matchId=?')
      .all(b.matchId)) {
      try {
        await webPush.sendNotification(JSON.parse(json), message, {
          vapidDetails,
          TTL: 30,
          timeout: 5000,
        })
      } catch (e) {
        if ([404, 410].includes(e.statusCode))
          store.sql('DELETE FROM subscriptions WHERE endpoint=?').run(endpoint)
      }
    }
  }
}
