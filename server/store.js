import { DatabaseSync } from 'node:sqlite'
import { bucket, deliver, market, points } from '../game.js'
import { lines, highlights } from './facts.js'

export const interval = 2500
export const fail = (status, message) => {
  throw Object.assign(new Error(message), { status })
}
export function openStore(path) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT, hash TEXT, role TEXT);
    CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, user INTEGER REFERENCES users, expires INTEGER);
    CREATE TABLE IF NOT EXISTS balls(seq INTEGER PRIMARY KEY, round INTEGER, innings INTEGER, json TEXT);
    CREATE INDEX IF NOT EXISTS series ON balls(round,innings);
    CREATE TABLE IF NOT EXISTS picks(user INTEGER REFERENCES users, round INTEGER, innings INTEGER, over INTEGER,
      bucket TEXT, points INTEGER, actual TEXT, PRIMARY KEY(user,round,innings,over));
    CREATE INDEX IF NOT EXISTS settlement ON picks(round,innings,over);
    CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY, user INTEGER REFERENCES users, time INTEGER, text TEXT);
    CREATE INDEX IF NOT EXISTS throttle ON chat(user,time);
    CREATE INDEX IF NOT EXISTS recent_chat ON chat(time);
    CREATE TABLE IF NOT EXISTS subscriptions(endpoint TEXT PRIMARY KEY, json TEXT);
    CREATE TABLE IF NOT EXISTS config(key TEXT PRIMARY KEY, value TEXT);
  `)
  const statements = new Map()
  function sql(q) {
    if (!statements.has(q)) statements.set(q, db.prepare(q))
    return statements.get(q)
  }
  function write(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  const last = () =>
    JSON.parse(sql('SELECT json FROM balls ORDER BY seq DESC LIMIT 1').get()?.json ?? 'null')
  const after = (seq) =>
    sql('SELECT json FROM balls WHERE seq>? ORDER BY seq')
      .all(seq)
      .map((r) => JSON.parse(r.json))
  const round = (n = last().round) =>
    sql('SELECT json FROM balls WHERE round=? ORDER BY seq')
      .all(n)
      .map((r) => JSON.parse(r.json))
  function add(prev, outcome, time, manual = false) {
    const b = deliver(prev, outcome, time)
    if (manual) b.manual = true
    const choices = lines(b)
    b.commentary = choices[b.seq % choices.length]
    if (b.inningsEnd)
      b.highlights = highlights([...round(b.round).filter((x) => x.innings === b.innings), b])
    sql('INSERT INTO balls VALUES (?,?,?,?)').run(b.seq, b.round, b.innings, JSON.stringify(b))
    if (b.overEnd || b.inningsEnd) {
      const actual = bucket(b.overRuns)
      for (const guess of ['0-5', '6-10', '11+']) {
        sql(
          'UPDATE picks SET points=?,actual=? WHERE round=? AND innings=? AND over=? AND bucket=?',
        ).run(points(guess, actual), actual, b.round, b.innings, b.over, guess)
      }
      if (b.inningsEnd)
        sql('DELETE FROM picks WHERE round=? AND innings=? AND points IS NULL').run(b.round, b.innings)
    }
    return b
  }
  // Bootstrap a whole first innings and part of the chase from real deliveries.
  write(() => {
    if (last()) return
    const start = Date.now() - 192 * interval
    let seed = 71,
      b
    const outcomes = [0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 4, 4, 6]
    for (let i = 1; i <= 192; i++) {
      seed = (seed * 16807) % 2147483647
      const result = i % 17 === 0 ? 'W' : outcomes[seed % 15]
      b = add(b, result, start + i * interval)
    }
  })
  function tick(force = false, outcome) {
    return write(() => {
      const prev = last(),
        time = Date.now()
      if (!force && time - prev.time < interval) return
      return add(prev, outcome, time, force)
    })
  }
  function pick(user, { round, innings, over, bucket: guess }) {
    if (!['0-5', '6-10', '11+'].includes(guess) || !Number.isInteger(over) || ![1, 2].includes(innings))
      fail(400, 'Invalid prediction.')
    return write(() => {
      const m = market(last())
      if ((round != null && round !== m.round) || innings !== m.innings || over !== m.over)
        fail(409, 'Predictions have closed for that over.')
      if (
        !sql('INSERT OR IGNORE INTO picks VALUES (?,?,?,?,?,NULL,NULL)').run(
          user,
          m.round,
          innings,
          over,
          guess,
        ).changes
      )
        fail(409, 'You have already predicted this over.')
      return { ...m, bucket: guess, points: null }
    })
  }
  const board = () =>
    sql(`SELECT users.id, name, COALESCE(sum(points),0) points, count(points) played,
    sum(CASE WHEN points=10 THEN 1 ELSE 0 END) hits FROM picks JOIN users ON users.id=picks.user
    GROUP BY user ORDER BY points DESC,hits DESC, users.id LIMIT 100`).all()
  const picks = (id) =>
    sql(
      'SELECT round,innings,over,bucket,points,actual FROM picks WHERE user=? ORDER BY round DESC,innings DESC,over DESC LIMIT 30',
    ).all(id)
  const chat = () =>
    sql(
      'SELECT chat.id, name, time, text FROM chat JOIN users ON users.id=user ORDER BY chat.id DESC LIMIT 50',
    )
      .all()
      .reverse()
  function checkRate(id) {
    if (sql('SELECT count(*) n FROM chat WHERE user=? AND time>?').get(id, Date.now() - 10000).n >= 5)
      fail(429, 'Five messages per ten seconds. Try again shortly.')
  }
  function post(user, text) {
    return write(() => {
      checkRate(user.id)
      const time = Date.now()
      const { lastInsertRowid: id } = sql('INSERT INTO chat(user,time,text) VALUES(?,?,?)').run(
        user.id,
        time,
        text,
      )
      return { type: 'chat', id, time, name: user.name, text }
    })
  }
  function enrich(seq, fields) {
    sql('UPDATE balls SET json=json_patch(json,?) WHERE seq=?').run(JSON.stringify(fields), seq)
  }
  function activity() {
    const next = market(last())
    const counts = sql(
      'SELECT bucket, count(*) AS votes FROM picks WHERE round=? AND innings=? AND over=? GROUP BY bucket',
    ).all(next.round, next.innings, next.over)
    return {
      next,
      votes: Object.fromEntries(counts.map((row) => [row.bucket, row.votes])),
      messages: sql('SELECT count(*) AS n FROM chat WHERE time>?').get(Date.now() - 60000).n,
    }
  }
  return {
    db,
    sql,
    write,
    last,
    after,
    round,
    tick,
    pick,
    picks,
    board,
    chat,
    checkRate,
    post,
    enrich,
    activity,
  }
}
