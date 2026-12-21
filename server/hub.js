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
    channel = 'krikbuzz:demo'
  let publisher,
    subscriber,
    watermark = store.last().seq
  function send(ws, json, seq) {
    if (ws.readyState !== 1 || (seq && ws.seq >= seq)) return
    if (ws.bufferedAmount > 4 * 1024 * 1024) return ws.terminate()
    ws.send(json)
    if (seq) ws.seq = seq
  }
  function broadcast(event) {
    const json = JSON.stringify(event)
    for (const ws of sockets.clients)
      if (!ws.replaying) send(ws, json, event.type === 'ball' ? event.seq : null)
  }
  function recover() {
    for (const b of store.after(watermark)) {
      broadcast(b)
      watermark = b.seq
    }
  }
  function receive(event) {
    if (event.type === 'ball') {
      if (event.seq <= watermark) return
      if (event.seq !== watermark + 1) return recover()
      watermark = event.seq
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
  const resync = url && setInterval(recover, 350)
  const page = store.sql('SELECT seq,json FROM balls WHERE seq>? ORDER BY seq LIMIT 128')
  function replay(ws) {
    if (ws.readyState !== 1) return
    // While replaying, new deliveries accumulate in SQLite, never in an unbounded socket queue.
    if (ws.bufferedAmount > 512 * 1024) return setTimeout(replay, 20, ws)
    const rows = page.all(ws.seq)
    for (const row of rows) send(ws, row.json, row.seq)
    if (rows.length === 128) return setImmediate(replay, ws)
    // No yield between the final short read and joining live broadcasts.
    ws.replaying = false
    send(
      ws,
      JSON.stringify({ type: 'ready', latest: ws.seq, chat: store.chat(), leaderboard: store.board() }),
    )
  }
  server.on('upgrade', (req, socket, head) => {
    if (!URL.canParse(req.url, 'http://localhost')) return socket.destroy()
    const path = new URL(req.url, 'http://localhost')
    const since = cursor(path.searchParams.get('since') ?? '0')
    if (path.pathname !== '/ws' || path.searchParams.get('matchId') !== 'demo' || since < 0)
      return socket.destroy()
    sockets.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => ws.terminate())
      ws.on('pong', () => {
        ws.alive = true
      })
      ws.alive = true
      ws.seq = since
      ws.replaying = true
      if (since > store.last().seq) {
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
    status: () => ({
      connections: sockets.clients.size,
      broker: !url
        ? 'Single hub'
        : publisher.isReady && subscriber.isReady
          ? 'Redis connected'
          : 'Redis reconnecting',
    }),
    close() {
      clearInterval(heartbeat)
      clearInterval(resync)
      for (const ws of sockets.clients) ws.terminate()
      sockets.close()
      subscriber?.destroy()
      publisher?.destroy()
    },
  }
}
