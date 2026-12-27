# Krikbuzz Live architecture

Krikbuzz Live serves a React match centre, an Express API and a WebSocket hub from one Node.js process. SQLite holds the delivery history. Each fixture runs its own continuous T20 simulation, including the permanent `demo` fixture. Fans can rewind a match while their browser continues receiving live deliveries.

[Setup and API contract](README.md) · [Judging walkthrough](docs/walkthrough.md)

## Runtime and data flow

```mermaid
flowchart LR
  Fan["React client"] <-->|HTTP| API["Express API"]
  Fan <-->|WebSocket| Hub["Match hub"]
  Clock["Simulator"] --> Game["Scoring engine"]
  API -->|Admin delivery| Game
  Game -->|Commit ball and settle picks| DB[(SQLite)]
  API <-->|Queries and writes| DB
  DB -->|Ordered replay| Hub
  Game -->|After commit| Hub
  Game -->|After commit| AI["Commentary worker or hosted model"]
  AI -->|Validated update| DB
  AI -->|Commentary event| Hub
  Game -->|Wicket| Push["Web Push"]
  Hub <-->|Optional| Redis["Redis pub/sub"]
  Redis <-->|Optional| Other["Second hub"]
  Other -->|Recovery reads| DB
```

The diagram shows the logical flow. [server/app.js](server/app.js) coordinates the clock, HTTP handlers and event publication. [game.js](game.js) calculates cricket state. [server/store.js](server/store.js) owns transactions and prepares match-specific queries.

### From a simulated delivery to the screen

1. The simulator checks each fixture for a due delivery, targeting one every 2.5 seconds. Inside a SQLite write transaction, it rereads the latest ball and checks the interval again. Two processes sharing the same database cannot both claim the same automatic tick.
2. The scoring engine assigns the next sequence number. Wides and no-balls add an extra without advancing the legal ball count. Overs use groups of six legal balls. Run rate uses runs multiplied by six and divided by legal balls.
3. The store inserts the delivery, the resulting score and a factual commentary line. If the over or innings ends, it settles eligible predictions in the same transaction.
4. After commit, the server publishes the ball to live subscribers. It schedules commentary enrichment and wicket notifications separately. A slow model or push service does not delay the ball frame.
5. The second-listed team bats first. The home team chases one more than the first innings total. Each innings ends at ten wickets, 120 legal balls or a successful chase. The next round starts automatically. Sequence numbers continue across rounds.

## Reconnection and replay

[client/live.js](client/live.js) keeps the latest round for each fixture in local storage. A first visit loads a snapshot. On connection, the browser sends its last contiguous sequence to [server/hub.js](server/hub.js).

For example, a fan disconnects after ball 420. Balls 421 through 424 arrive while the fan is offline.

```mermaid
sequenceDiagram
  participant C as Browser
  participant H as WebSocket hub
  participant D as SQLite
  C->>H: /ws?matchId=demo&since=420
  H->>D: Read demo rows with seq greater than 420
  D-->>H: 421, 422, 423, 424
  H-->>C: Four ordered ball frames
  H-->>C: ready with latest 424, chat and standings
  H-->>C: Live ball 425
```

- While replaying, the socket skips live broadcasts. The hub reads at most 128 rows per page in sequence order. Balls committed during replay remain available in the log. The hub joins the live stream after the final short read without yielding the event loop.
- The browser ignores duplicate balls and reconnects on a gap. A cursor ahead of the database triggers a reset and a fresh snapshot. HTTP clients can use `GET /api/matches/demo/balls?since=420`.
- Only ball frames advance the cursor. Optional `directory=1` subscribers receive a compact score strip for other fixtures. Commentary updates identify the original match and sequence. Chat and standings refresh on reconnect through the ready frame.
- Heartbeats detect disconnected peers. The hub pauses replay for slow readers and terminates sockets whose buffered output exceeds 4 MiB. A reconnect resumes from the last applied delivery.

## Data model and integrity

| Tables | Key or invariant |
| --- | --- |
| `fixtures`, `balls` | Fixture ID selects the teams. The primary key `(matchId, seq)` identifies one delivery. Round and innings scope the scorecard. |
| `users`, `sessions` | Email is unique. Users have server-side roles. Sessions store token digests and expiry times. |
| `picks` | The key `(matchId, user, round, innings, over)` permits one entry per fan per over. |
| `chat` | Each accepted message stores its match, user, timestamp and text. The rolling limit applies across fixtures. |
| `subscriptions`, `config` | A browser endpoint can follow several fixtures. The database stores the Web Push signing configuration. |

**Predictions.** The server computes the next eligible over inside the write transaction. Its first delivery locks the market, including a wide or no-ball. Totals include extras. The buckets are `0-5`, `6-10` and `11+`. Exact, adjacent and opposite predictions earn 10, 3 and 0 points. A partial final over settles when the innings ends. Unplayed future picks for that innings are removed. The leaderboard aggregates points across rounds of the same fixture.

**Authentication and chat.** [server/auth.js](server/auth.js) hashes passwords with salted scrypt and issues random bearer tokens with seven-day sessions. Public registration creates fans. The API checks the stored role for fixture creation, admin metrics and manual simulation. The chat endpoint checks the five-message limit over ten seconds before moderation and again inside the write transaction. Rejected abuse returns HTTP 422. Rate-limited posts return HTTP 429.

## AI grounding and failure handling

[server/facts.js](server/facts.js) computes supported answers from recorded deliveries. [server/ai.js](server/ai.js) accepts only choices from a server-defined list. The hosted adapter uses a chat completions endpoint. The optional local model runs in a [worker thread](server/local.js).

| Feature | How it works |
| --- | --- |
| Ask the match | The API snapshots one round and returns the sequence used. The server computes the fact, including which side bowled or the score at a completed over. The model selects phrasing. Unsupported questions receive a refusal. |
| Commentary | The first ball frame contains a deterministic line. Hosted inference selects an ordering of verified styles per outcome, cached for 30 minutes per hub. Each delivery supplies its own players and shot data. The local model selects a style per delivery. |
| Innings summary | The server calculates batting, bowling and peak-over highlights. The model can choose which of the three leads the summary. |
| Moderation | Rules reject recognized abuse. The model classifies remaining messages. If inference is unavailable, only the rules apply. |

Hosted background requests are paced across fixtures. On HTTP 429, the hub respects the provider's retry delay and increases its own cooldown after repeated failures. Existing styles can still be reused. Uncached outcomes retain factual fallback text. The admin panel reports successful requests, reuse and throttling. A hosted configuration alone does not prove successful inference. Check `aiSource` on recent balls and `source` on answers.

## Deployment and scaling

The [Dockerfile](Dockerfile) runs [server/container.js](server/container.js) to prepare the mounted SQLite files before dropping privileges. The standard database path is `/app/data/live.sqlite`. Mount persistent storage at `/app/data` so the database and its write-ahead log survive deployments. The [service worker](public/sw.js) caches the application shell. Previously visited scorecards use the browser's saved round while offline.

The optional [two-hub setup](compose.yaml) shares one local SQLite volume and a Redis broker. Redis carries events on `krikbuzz:matches`. Each hub tracks the highest delivered sequence per fixture and checks SQLite every 350 ms for missing balls. A reconnect refreshes chat and standings after lost transient events.

### What changes at 100,000 fans?

A 700-byte ball sent to 100,000 subscribers produces about 70 MB per delivery before network overhead. Sending that burst within one second needs at least 560 Mbit/s. Socket memory, outbound bandwidth, synchronous replay reads and synchronized reconnects are likely bottlenecks. Chat spikes can exhaust inference quotas independently.

For that workload, partition WebSocket gateways by region and fixture, move durable state to a shared database such as PostgreSQL, and keep a single ordered writer per fixture. Use a transactional outbox for publication, shared replay buffers for recent balls, bounded queues and separate worker pools for AI and notifications. These are proposed scaling steps. The current two-hub design assumes a single host with local storage.

## Verification

| Command | What it checks |
| --- | --- |
| `npm test` | Scoring, roles, prediction settlement, replay, isolation, migration, grounded answers and mocked provider failures |
| `npm run load` | 50 WebSocket clients and reconnect replay. Set `BASE_URL` for a deployed service. The acknowledgement measurement includes an HTTP return trip. |
| `npm run test:cluster` | Cross-hub delivery with a dedicated Redis broker |
| `npm run check:ai` | Local model smoke test after downloading the model |
| `npm run check:volume -- record <URL>` then `npm run check:volume -- verify <URL>` | Compare the database-backed push key fingerprint and demo sequence across a restart |
