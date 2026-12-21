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
  app.post('/api/push', (req, res) => {
    limit('push:' + req.ip, 10)
    const { endpoint, keys } = req.body || {}
    if (
      !/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\//.test(
        endpoint,
      ) ||
      !keys?.auth ||
      !keys?.p256dh
    )
      fail(400, 'Unsupported push service.')
    store
      .sql('INSERT OR REPLACE INTO subscriptions VALUES(?,?)')
      .run(endpoint, JSON.stringify({ endpoint, keys }))
    res.sendStatus(204)
  })
  app.delete('/api/push', (req, res) => {
    store.sql('DELETE FROM subscriptions WHERE endpoint=?').run(req.body.endpoint)
    res.sendStatus(204)
  })
  return async (b) => {
    const message = JSON.stringify({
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
    for (const { json, endpoint } of store.sql('SELECT * FROM subscriptions').all()) {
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
