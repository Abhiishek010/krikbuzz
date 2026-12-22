import { WebSocketServer } from 'ws'
import { randomUUID } from 'node:crypto'

export function cursor(value = '0') {
  return typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value))
    ? Number(value)
    : -1
}

export async function hub(server, store, url) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false })
  const instance = randomUUID(),
    channel = 'krikbuzz:matches'
  let publisher, subscriber
  const watermarks = new Map(store.list().map((m) => [m.id, m.last().seq]))
  // Keep the directory optional. A normal match subscriber never receives other scores.
  function card({ matchId, teams, team, score, seq }) {
    return {
      id: matchId,
      teams,
      team,
      seq,
      score: { runs: score.runs, wickets: score.wickets, overs: score.overs, runRate: score.runRate },
    }
  }
  const directory = new Map(store.list().map((m) => [m.id, card(m.last())]))
  let directoryTimer
  function updateDirectory(ball) {
    directory.set(ball.matchId, card(ball))
    // Simulators often tick together. Serialize a single small frame per burst.
    directoryTimer ??= setTimeout(() => {
      directoryTimer = undefined
      const json = JSON.stringify({ type: 'scores', matches: [...directory.values()] })
      for (const ws of sockets.clients) if (ws.directory && !ws.replaying) send(ws, json)
    }, 80)
  }
  function send(ws, json, seq) {
    if (ws.readyState !== 1 || (seq && ws.seq >= seq)) return
    if (ws.bufferedAmount > 4 * 1024 * 1024) return ws.terminate()
    ws.send(json)
    if (seq) ws.seq = seq
  }
  function broadcast(event) {
    if (event.type === 'ball') updateDirectory(event)
    const json = JSON.stringify(event)
    for (const ws of sockets.clients)
      if (ws.match.id === event.matchId && !ws.replaying)
        send(ws, json, event.type === 'ball' ? event.seq : null)
  }
  function recover(match) {
    for (const b of match.after(watermarks.get(match.id) ?? 0)) {
      broadcast(b)
      watermarks.set(match.id, b.seq)
    }
  }
  function receive(event) {
    if (event.type === 'ball') {
      const watermark = watermarks.get(event.matchId) ?? 0
      if (event.seq <= watermark) return
      if (event.seq !== watermark + 1) {
        const match = store.match(event.matchId)
        if (match) recover(match)
        return
      }
      watermarks.set(event.matchId, event.seq)
    }
    broadcast(event)
  }
  function publish(event) {
    receive(event)
    if (publisher?.isReady)
      publisher.publish(channel, JSON.stringify({ instance, event })).catch(console.error)
  }
  if (url) {
    const { createClient } = await import('redis')
    publisher = createClient({ url })
    subscriber = publisher.duplicate()
    for (const client of [publisher, subscriber]) {
      client.on('error', (e) => console.warn(e.message))
      await client.connect()
    }
    await subscriber.subscribe(channel, (data) => {
      const msg = JSON.parse(data)
      if (msg.instance !== instance) receive(msg.event)
    })
  }
  const resync = url && setInterval(() => store.list().forEach(recover), 350)
  const page = store.sql('SELECT seq,json FROM balls WHERE matchId=? AND seq>? ORDER BY seq LIMIT 128')
  function replay(ws) {
    if (ws.readyState !== 1) return
    // While replaying, new deliveries accumulate in SQLite, never in an unbounded socket queue.
    if (ws.bufferedAmount > 512 * 1024) return setTimeout(replay, 20, ws)
    const rows = page.all(ws.match.id, ws.seq)
    for (const row of rows) send(ws, row.json, row.seq)
    if (rows.length === 128) return setImmediate(replay, ws)
    // No yield between the final short read and joining live broadcasts.
    ws.replaying = false
    send(
      ws,
      JSON.stringify({
        type: 'ready',
        matchId: ws.match.id,
        latest: ws.seq,
        matches: ws.directory ? [...directory.values()] : undefined,
        chat: ws.match.chat(),
        leaderboard: ws.match.board(),
      }),
    )
  }
  server.on('upgrade', (req, socket, head) => {
    if (!URL.canParse(req.url, 'http://localhost')) return socket.destroy()
    const path = new URL(req.url, 'http://localhost')
    const since = cursor(path.searchParams.get('since') ?? '0')
    const match = store.match(path.searchParams.get('matchId'))
    if (path.pathname !== '/ws' || !match || since < 0) return socket.destroy()
    sockets.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => ws.terminate())
      ws.on('pong', () => {
        ws.alive = true
      })
      ws.alive = true
      ws.match = match
      ws.directory = path.searchParams.get('directory') === '1'
      ws.seq = since
      ws.replaying = true
      if (since > match.last().seq) {
        send(ws, JSON.stringify({ type: 'reset' }))
        return ws.close(1000, 'Cursor ahead of log')
      }
      replay(ws)
    })
  })
  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!ws.alive) ws.terminate()
      else {
        ws.alive = false
        ws.ping()
      }
    }
  }, 15000)
  return {
    publish,
    status: (id) => ({
      connections: Array.from(sockets.clients).filter((ws) => ws.match.id === id).length,
      broker: !url
        ? 'Single hub'
        : publisher.isReady && subscriber.isReady
          ? 'Redis connected'
          : 'Redis reconnecting',
    }),
    close() {
      clearInterval(heartbeat)
      clearInterval(resync)
      clearTimeout(directoryTimer)
      for (const ws of sockets.clients) ws.terminate()
      sockets.close()
      subscriber?.destroy()
      publisher?.destroy()
    },
  }
}
