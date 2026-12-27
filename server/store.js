import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { bucket, deliver, market, points, teams, fixtures } from '../game.js'
import { lines, highlights } from './facts.js'

export const interval = 2500
export const fail = (status, message) => {
  throw Object.assign(new Error(message), { status })
}
export function openStore(path) {
  let db
  try {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true })
      if (statSync(path, { throwIfNoEntry: false })?.isDirectory())
        throw Error('DB_PATH points to a directory. Use a filename such as /app/data/live.sqlite.')
    }
    db = new DatabaseSync(path)
  } catch (cause) {
    throw Error(
      'SQLite startup failed. Check DB_PATH and write permissions on the database and its parent directory.',
      { cause },
    )
  }
  db.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT, hash TEXT, role TEXT);
    CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, user INTEGER REFERENCES users, expires INTEGER);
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
  const stores = new Map()
  function match(id) {
    if (stores.has(id)) return stores.get(id)
    const row = sql('SELECT * FROM fixtures WHERE id=?').get(id)
    if (!row) return null
    const item = matchStore({ id, teams: [row.home, row.away] }, sql, write)
    stores.set(id, item)
    return item
  }
  const list = () =>
    sql('SELECT id FROM fixtures ORDER BY rowid')
      .all()
      .map((row) => match(row.id))
  function insert(fixture, size, seed) {
    const {
      id,
      teams: [home, away],
    } = fixture
    sql('INSERT INTO fixtures VALUES (?,?,?)').run(id, home, away)
    const item = matchStore(fixture, sql, write)
    item.seed(size, seed)
    return item
  }
  function create(sides) {
    if (
      !Array.isArray(sides) ||
      sides.length !== 2 ||
      sides.some((code) => typeof code !== 'string' || !Object.hasOwn(teams, code)) ||
      sides[0] === sides[1]
    )
      fail(400, 'Select two different teams.')
    const id = sides.join('-').toLowerCase()
    const item = write(() => {
      if (
        sql('SELECT id FROM fixtures WHERE (home=? AND away=?) OR (home=? AND away=?)').get(
          ...sides,
          sides[1],
          sides[0],
        )
      )
        fail(409, 'This pairing is already live.')
      return insert({ id, teams: sides }, 1, Math.floor(Math.random() * 2147483646) + 1)
    })
    stores.set(id, item)
    return item
  }
  write(() => {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='fixtures'").get()) {
      const legacy = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='balls'").get()
      if (legacy)
        db.exec(`
        ALTER TABLE balls RENAME TO old_balls;
        ALTER TABLE picks RENAME TO old_picks;
        ALTER TABLE chat RENAME TO old_chat;
        ALTER TABLE subscriptions RENAME TO old_subscriptions;
      `)
      db.exec(`
        CREATE TABLE fixtures(id TEXT PRIMARY KEY, home TEXT NOT NULL, away TEXT NOT NULL);
        CREATE TABLE balls(matchId TEXT REFERENCES fixtures, seq INTEGER, round INTEGER, innings INTEGER, json TEXT, PRIMARY KEY(matchId,seq));
        CREATE TABLE picks(matchId TEXT REFERENCES fixtures, user INTEGER REFERENCES users, round INTEGER, innings INTEGER, over INTEGER,
          bucket TEXT, points INTEGER, actual TEXT, PRIMARY KEY(matchId,user,round,innings,over));
        CREATE TABLE chat(id INTEGER PRIMARY KEY, matchId TEXT REFERENCES fixtures, user INTEGER REFERENCES users, time INTEGER, text TEXT);
        CREATE TABLE subscriptions(matchId TEXT REFERENCES fixtures, endpoint TEXT, json TEXT, PRIMARY KEY(matchId,endpoint));
      `)
      if (legacy)
        db.exec(`
        INSERT INTO fixtures VALUES ('demo','IND','AUS');
        INSERT INTO balls SELECT 'demo',seq,round,innings,json_set(json,'$.teams',json_array('IND','AUS')) FROM old_balls;
        INSERT INTO picks SELECT 'demo',user,round,innings,over,bucket,points,actual FROM old_picks;
        INSERT INTO chat SELECT id,'demo',user,time,text FROM old_chat;
        INSERT INTO subscriptions SELECT 'demo',endpoint,json FROM old_subscriptions;
        DROP TABLE old_balls;
        DROP TABLE old_picks;
        DROP TABLE old_chat;
        DROP TABLE old_subscriptions;
      `)
      db.exec(`
        CREATE INDEX series ON balls(matchId,round,innings);
        CREATE INDEX settlement ON picks(matchId,round,innings,over);
        CREATE INDEX chat_history ON chat(matchId,id);
        CREATE INDEX throttle ON chat(user,time);
        CREATE INDEX recent_chat ON chat(matchId,time);
      `)
    }
    fixtures.forEach((fixture, i) => {
      const existing = match(fixture.id)
      const size = [192, 44, 85, 154][i],
        seed = 71 + i * 213
      if (!existing) insert(fixture, size, seed)
      else if (!existing.last()) existing.seed(size, seed)
    })
  })
  return { db, sql, write, match, list, create, ...match('demo') }
}

function matchStore(fixture, sql, write) {
  const { id } = fixture
  const last = () =>
    JSON.parse(
      sql('SELECT json FROM balls WHERE matchId=? ORDER BY seq DESC LIMIT 1').get(id)?.json ?? 'null',
    )
  const after = (seq) =>
    sql('SELECT json FROM balls WHERE matchId=? AND seq>? ORDER BY seq')
      .all(id, seq)
      .map((r) => JSON.parse(r.json))
  const round = (n = last().round) =>
    sql('SELECT json FROM balls WHERE matchId=? AND round=? ORDER BY seq')
      .all(id, n)
      .map((r) => JSON.parse(r.json))
  function add(prev, outcome, time, manual = false) {
    const b = deliver(prev, outcome, time, fixture)
    if (manual) b.manual = true
    const choices = lines(b)
    b.commentary = choices[b.seq % choices.length]
    if (b.inningsEnd)
      b.highlights = highlights([...round(b.round).filter((x) => x.innings === b.innings), b])
    sql('INSERT INTO balls VALUES (?,?,?,?,?)').run(id, b.seq, b.round, b.innings, JSON.stringify(b))
    if (b.overEnd || b.inningsEnd) {
      const actual = bucket(b.overRuns)
      for (const guess of ['0-5', '6-10', '11+']) {
        sql(
          'UPDATE picks SET points=?,actual=? WHERE matchId=? AND round=? AND innings=? AND over=? AND bucket=?',
        ).run(points(guess, actual), actual, id, b.round, b.innings, b.over, guess)
      }
      if (b.inningsEnd)
        sql('DELETE FROM picks WHERE matchId=? AND round=? AND innings=? AND points IS NULL').run(
          id,
          b.round,
          b.innings,
        )
    }
    return b
  }
  function seed(size, seed) {
    const start = Date.now() - size * interval
    let b
    const outcomes = [0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 4, 4, 6]
    for (let i = 1; i <= size; i++) {
      seed = (seed * 16807) % 2147483647
      const result = i % 17 === 0 ? 'W' : outcomes[seed % 15]
      b = add(b, result, start + i * interval)
    }
  }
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
        !sql('INSERT OR IGNORE INTO picks VALUES (?,?,?,?,?,?,NULL,NULL)').run(
          id,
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
    WHERE matchId=? GROUP BY user ORDER BY points DESC,hits DESC, users.id LIMIT 100`).all(id)
  const picks = (user) =>
    sql(
      'SELECT round,innings,over,bucket,points,actual FROM picks WHERE matchId=? AND user=? ORDER BY round DESC,innings DESC,over DESC LIMIT 30',
    )
      .all(id, user)
      .map((row) => ({ ...row, team: fixture.teams[2 - row.innings] }))
  const chat = () =>
    sql(
      'SELECT chat.id, name, time, text FROM chat JOIN users ON users.id=user WHERE matchId=? ORDER BY chat.id DESC LIMIT 50',
    )
      .all(id)
      .reverse()
  function checkRate(id) {
    if (sql('SELECT count(*) n FROM chat WHERE user=? AND time>?').get(id, Date.now() - 10000).n >= 5)
      fail(429, 'Five messages per ten seconds. Try again shortly.')
  }
  function post(user, text) {
    return write(() => {
      checkRate(user.id)
      const time = Date.now()
      const { lastInsertRowid } = sql('INSERT INTO chat(matchId,user,time,text) VALUES(?,?,?,?)').run(
        id,
        user.id,
        time,
        text,
      )
      return { type: 'chat', id: lastInsertRowid, time, name: user.name, text }
    })
  }
  function enrich(seq, fields) {
    sql('UPDATE balls SET json=json_patch(json,?) WHERE matchId=? AND seq=?').run(
      JSON.stringify(fields),
      id,
      seq,
    )
  }
  function activity() {
    const next = market(last())
    const counts = sql(
      'SELECT bucket, count(*) AS votes FROM picks WHERE matchId=? AND round=? AND innings=? AND over=? GROUP BY bucket',
    ).all(id, next.round, next.innings, next.over)
    return {
      next,
      votes: Object.fromEntries(counts.map((row) => [row.bucket, row.votes])),
      messages: sql('SELECT count(*) AS n FROM chat WHERE matchId=? AND time>?').get(
        id,
        Date.now() - 60000,
      ).n,
    }
  }
  return {
    id,
    fixture,
    seed,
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
