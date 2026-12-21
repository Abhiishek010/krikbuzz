import { randomBytes, scrypt, createHash, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { fail } from './store.js'
const opaque = () => randomBytes(32).toString('hex')
const digest = (token) => createHash('sha256').update(token).digest('hex')
const derive = (password, salt) => promisify(scrypt)(password, salt, 64, { N: 32768, maxmem: 67108864 })
async function hash(password) {
  const salt = opaque()
  return salt + '.' + (await derive(password, salt)).toString('hex')
}
const attempts = new Map()
export function limit(key, max, ms = 60000) {
  const now = Date.now()
  if (attempts.size > 1000) for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k)
  if (!attempts.has(key) || attempts.get(key).until <= now)
    attempts.set(key, { until: now + ms, count: 0 })
  if (++attempts.get(key).count > max) fail(429, 'Too many attempts. Please try again later.')
}
export const field = (value, max) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    fail(400, 'Enter between 1 and ' + max + ' characters.')
  return value.trim()
}
export async function auth(app, { sql }, env) {
  const create = sql('INSERT OR IGNORE INTO users(email,name,hash,role) VALUES(?,?,?,?)')
  const byEmail = sql('SELECT * FROM users WHERE email=?')
  if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD?.length >= 12) {
    const email = env.ADMIN_EMAIL.toLowerCase()
    if (!byEmail.get(email)) create.run(email, 'Match admin', await hash(env.ADMIN_PASSWORD), 'admin')
    if (byEmail.get(email)?.role !== 'admin') throw Error('Admin email already belongs to a fan')
  }
  function session(res, row) {
    const token = opaque()
    const { id, email, name, role } = row
    sql('DELETE FROM sessions WHERE expires<=?').run(Date.now())
    sql('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), id, Date.now() + 604800000)
    res.json({ token, user: { id, email, name, role } })
  }
  app.post(['/api/auth/signup', '/api/auth/login'], async (req, res) => {
    limit('auth:' + req.ip, 35)
    const email = field(req.body?.email, 254).toLowerCase(),
      password = req.body.password
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 256
    )
      fail(400, 'Use a valid email and a password of 8–256 characters.')
    if (req.path.endsWith('signup')) {
      const name = field(req.body.name, 40)
      if (!create.run(email, name, await hash(password), 'fan').changes)
        fail(409, 'Email already registered.')
      return session(res, byEmail.get(email))
    }
    const row = byEmail.get(email)
    const [salt, key] = row?.hash.split('.') ?? [opaque()]
    const test = await derive(password, salt)
    if (!row || !timingSafeEqual(test, Buffer.from(key, 'hex')))
      fail(401, 'Incorrect email or password.')
    session(res, row)
  })
  function requireUser(req, res, next) {
    const token = req.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    req.digest = token && digest(token)
    req.user =
      token &&
      sql(
        'SELECT id,email,name,role FROM users JOIN sessions ON users.id=user WHERE digest=? AND expires>?',
      ).get(req.digest, Date.now())
    if (!req.user) fail(401, 'Sign in to continue.')
    next()
  }
  app.post('/api/auth/logout', requireUser, (req, res) => {
    sql('DELETE FROM sessions WHERE digest=?').run(req.digest)
    res.sendStatus(204)
  })
  return requireUser
}
