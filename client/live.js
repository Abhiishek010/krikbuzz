import { useEffect, useState } from 'react'
import { fixtures } from '../game'
export const matchId = new URLSearchParams(location.search).get('match') || 'demo'
const encodedId = encodeURIComponent(matchId)
const cacheKey = 'match:' + matchId
export const matchHref = (id = matchId, admin = false) =>
  (admin ? '/admin' : '/') + (id === 'demo' ? '' : '?match=' + encodeURIComponent(id))
export function saved(key, def) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? def
  } catch {
    return def
  }
}
export function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}
export async function api(path, body, method = body ? 'POST' : 'GET') {
  const token = saved('session')?.token
  const response = await fetch(path.startsWith('/') ? path : '/api/matches/' + encodedId + '/' + path, {
    method,
    signal: AbortSignal.timeout(8000),
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body && JSON.stringify(body),
  })
  if (response.status === 204) return {}
  const data = await response.json()
  if (
    response.status === 401 &&
    token &&
    token === saved('session')?.token &&
    path !== '/api/auth/login'
  )
    window.dispatchEvent(new Event('expired'))
  if (!response.ok)
    throw Object.assign(Error(data.error || 'Could not reach the match.'), { status: response.status })
  return data
}
export function useLive(notice) {
  const [matches, setMatches] = useState(() => saved('fixtures', fixtures))
  const [balls, setBalls] = useState(() => saved(cacheKey, []))
  const [chat, setChat] = useState([]),
    [board, setBoard] = useState([]),
    [status, setStatus] = useState('Connecting')
  useEffect(() => {
    let current = balls,
      ws,
      retry,
      stopped = false,
      delay = 500,
      last = current.at(-1)?.seq || 0
    const commit = () => {
      setBalls(current)
      save(cacheKey, current)
    }
    async function connect() {
      clearTimeout(retry)
      if (stopped) return
      if (!last) {
        try {
          const data = await api('snapshot')
          if (stopped) return
          current = data.balls
          last = current.at(-1).seq
          commit()
          setChat(data.chat)
          setBoard(data.leaderboard)
        } catch (e) {
          if (e.status === 404) return setStatus('Not found')
          return reconnect()
        }
      }
      let missed = 0,
        wickets = 0,
        added = 0,
        ready = false
      ws = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') +
          location.host +
          '/ws?matchId=' +
          encodedId +
          '&directory=1&since=' +
          last,
      )
      let watchdog = setTimeout(() => {
        if (!ready) ws.close()
      }, 12000)
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data)
        if (msg.matches) {
          save('fixtures', msg.matches)
          setMatches(msg.matches)
        }
        if (msg.type === 'scores') return
        clearTimeout(watchdog)
        if (msg.type === 'reset') {
          last = 0
          current = []
          save(cacheKey, [])
          return
        }
        watchdog = setTimeout(() => ws.close(), 12000)
        if (msg.type === 'ready') {
          ready = true
          commit()
          setStatus('Live')
          delay = 500
          setBoard(msg.leaderboard)
          setChat(msg.chat)
          if (missed > 1)
            notice('Caught up · ' + missed + ' deliveries, ' + added + ' runs, ' + wickets + ' wickets')
        } else if (msg.type === 'ball') {
          if (msg.seq <= last) return
          if (msg.seq !== last + 1) {
            ws.close()
            return
          }
          last = msg.seq
          if (current.at(-1)?.round !== msg.round) current = []
          current = [...current, msg]
          if (!ready) {
            missed++
            wickets += Number(msg.wicket)
            added += msg.runs
          } else commit()
        } else if (msg.type === 'commentary') {
          const { type, ...fields } = msg
          current = current.map((b) => (b.seq === msg.seq ? { ...b, ...fields } : b))
          commit()
        } else if (msg.type === 'chat')
          setChat((rows) => [...rows.filter((x) => x.id !== msg.id), msg].slice(-50))
        else if (msg.type === 'leaderboard') setBoard(msg.leaderboard)
      }
      ws.onclose = () => {
        clearTimeout(watchdog)
        reconnect()
      }
    }
    function reconnect() {
      if (stopped) return
      setStatus(navigator.onLine ? 'Reconnecting' : 'Offline')
      retry = setTimeout(connect, delay)
      delay = Math.min(5000, delay * 1.5)
    }
    function offline() {
      setStatus('Offline')
      ws?.close()
    }
    function online() {
      if (ws?.readyState === 3) {
        delay = 500
        connect()
      }
    }
    addEventListener('offline', offline)
    addEventListener('online', online)
    connect()
    return () => {
      stopped = true
      ws?.close()
      clearTimeout(retry)
      removeEventListener('offline', offline)
      removeEventListener('online', online)
    }
  }, [])
  return { balls, chat, board, status, matches }
}
async function subscribed(sub) {
  return !!sub && (await api('/api/push/status', { endpoint: sub.endpoint })).matches.includes(matchId)
}
export async function pushEnabled() {
  const reg = await navigator.serviceWorker?.ready
  return subscribed(await reg?.pushManager?.getSubscription())
}
export async function togglePush() {
  if (!('PushManager' in window) || !navigator.serviceWorker)
    throw Error('Wicket alerts need a push-enabled browser and HTTPS or localhost.')
  const reg = await navigator.serviceWorker.ready
  const existing = await reg.pushManager.getSubscription()
  if (await subscribed(existing)) {
    const { matches } = await api('/api/push', { endpoint: existing.endpoint, matchId }, 'DELETE')
    if (!matches.length) await existing.unsubscribe()
    return false
  }
  if ((await Notification.requestPermission()) !== 'granted')
    throw Error('Allow notifications in your browser to get wicket alerts.')
  const { key } = await api('/api/push/key')
  const sub =
    existing || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
  try {
    await api('/api/push', { ...sub.toJSON(), matchId })
  } catch (e) {
    if (!existing) await sub.unsubscribe()
    throw e
  }
  return true
}
