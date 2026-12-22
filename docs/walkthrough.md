# Krikbuzz Live judging walkthrough

## A 90-second demo

Open two fixtures in separate tabs. Compare the score cards, current run rates and names on strike. Point out that switching fixtures changes the shareable URL. A fan who opens the same link can follow the same match and join its chat.

1. Start at **Match Centre**. Point to the six delivery slots. A wide or no-ball adds an extra without consuming a legal slot. Both team totals, the chase equation and current run rate come from the stored ball record.
2. Open **Momentum** and choose a batter. Tap a line on the wagon wheel. Check the scorecard and commentary at that exact point. Move back a delivery and let the “behind” counter grow. Touch **Go live**.
3. Sign up as a fan. Pick a bucket before the next over. Start another window and show that both scores update together. An over usually takes around 15 seconds. Points appear after settlement. Try the same over twice through the API to demonstrate the 409 response.
4. Ask “Who’s the top scorer?” Compare the answer with the batting tables for both innings and note the delivery number. Then ask “Who will win tomorrow?” Show the refusal. For a wicket or boundary, jump directly to it in **Highlights**.
5. In a browser with offline emulation, disconnect for 10 seconds and reload the scorecard. Reconnect to see the missed-delivery recap. Finish with the load test on the same running service. Avoid publicly displaying secrets, session tokens or the browser storage panel.

## Demonstrate the admin role

Choose **New match**, select two teams that have no existing fixture, and start the match. It appears on the fan’s open page through the optional score directory on the same WebSocket. Show that the new fixture begins with its own first ball, empty chat and leaderboard. Switching the teams in the form detects the existing pairing.

Open `/admin` in a separate browser profile so the fan session stays independent. Sign in as the configured admin. Keep the fan’s Match Centre visible next to the panel. Choose **Simulate next ball** once. Read the sequence in the confirmation and locate the same delivery in the log with the **Admin** label. Show that the score changes for the fan and the next automatic delivery follows normally. The simulator chooses the outcome. The administrator cannot override a prediction result.

## How does a reconnecting fan catch up?

The ball log is the authority. Each fixture has its own increasing integer sequence across rounds. The key is `(matchId, seq)`. A transaction commits the delivery and any settlement before fan-out. A client starts with the latest round and reconnects with the last applied sequence for that fixture. The hub reads rows strictly above that cursor in order, at most 128 per pass. It yields to other clients between pages and pauses when the send buffer builds up. The score strip uses separate `scores` frames. Those frames never move the replay cursor.

During replay the socket skips live broadcasts. New deliveries accumulate in the same durable log. The hub’s final short page and its transition to live mode run without yielding. A per-socket high-water mark drops duplicate sequence numbers, including delayed Redis messages. The client rejects gaps and reconnects from its last contiguous delivery. If the server has been reset behind a client's cursor it asks the client to reload the snapshot.

Code to show includes [hub.js](../server/hub.js), [store.js](../server/store.js) and [live.js](../client/live.js).

## How do you stop invented statistics?

The question endpoint snapshots the selected fixture’s current round at a known sequence. Supported questions map to explicit calculations over those deliveries. Try asking about New Zealand while watching England vs South Africa. The server refuses a team outside the fixture. The API computes every name, count, rate and score before inference. Local Qwen uses a constrained grammar to select a short style label. The server applies the selected introduction to the verified answer. A timeout or invalid generation uses the calculated fact.

Commentary follows the same pattern. A factual line ships immediately with the delivery. Using the outcome and simulated direction, the model selects a focus for the line. The server renders the chosen variant with the recorded players and ball facts. An update keyed by match ID and sequence replaces the line. Three calculated innings highlights cover top batting, bowling and peak over. The model selects the lead highlight. The preloaded history uses deterministic copy. Live generation can fall back during startup, overload or provider failure.

Chat applies text rules and a language-model classification. The database checks the rolling limit again after inference inside the write transaction. The small classifier can miss unusual insults or block legitimate banter. In fallback mode only the rules apply. Public deployment would benefit from an evaluated multilingual classifier, reporting and moderation review.

Code to show includes [facts.js](../server/facts.js), [ai.js](../server/ai.js) and [local.js](../server/local.js).

## What stops a late or duplicate prediction?

The server calculates the eligible round, innings and over inside a SQLite write transaction. A primary key spans match, fan, round, innings and over. The first delivery closes the market even if illegal. Each settled over includes extras. Exact, adjacent and opposite buckets score 10, 3 and 0 respectively. A partial final over settles at the end of the innings. Future picks for an innings that ends early are void. The match automatically opens the next innings or round.

## What breaks first at 100,000 fans?

Start by separating delivery from interaction traffic. A 700-byte ball copied to 100,000 sockets is roughly 70 MB in one burst before TLS and protocol overhead. Delivering the burst within a second needs over 560 Mbit/s just for that payload. One process can run out of socket descriptors, memory or outbound bandwidth. Synchronous catch-up reads and slow consumers add event-loop delay. A chat surge can saturate model inference and SQLite writes earlier.

The two-hub option uses Redis pub/sub as a wake-up and distribution path. Both instances share a local SQLite WAL file. Only the first process to claim the next due tick in a write transaction appends it. Each hub checks the log for missed deliveries every 350 ms. This protects ball order through transient pub/sub gaps. Ephemeral chat and leaderboard broadcasts may need a reconnect for reconciliation.

For independent machines, move the log, sessions, predictions and settlements to PostgreSQL with a single writer per match and a transactional outbox. Partition WebSocket gateways by match and region. Use durable streams for recovery, pre-encoded payloads, shared hot replay buffers, bounded queues and staggered reconnects. Coalesce leaderboard refreshes. Give moderation, commentary and push separate worker pools. Measure the slowest subscriber, p99 receipt latency, queue depth, disconnects and replay lag under a synchronized reconnect storm. The local benchmark establishes no 100,000-client capacity claim.
## Local verification record

| Check | Observed result |
| --- | --- |
| Node 24.13.1 build and automated tests | Build and seven test groups passed. Coverage includes a replay spanning more than 1,000 deliveries, migration, admin creation, match isolation and live score cards. |
| 200 simultaneous local clients with SQLite and local Qwen | 50 clients per fixture. Each group received 348 live client deliveries and replayed two missed balls. Across five samples per group, the largest acknowledgement bounds were 101 ms for demo, 38 ms for PAK vs NZ, 25 ms for ENG vs SA and 23 ms for SL vs BAN. |
| Two independent hubs with a real Redis broker | Cross-hub ball, leaderboard and chat messages arrived. The second hub skipped the duplicate tick and received a new pairing’s deliveries. |
| Qwen smoke test | Benign chat accepted, test threat blocked, top scorer returned from seeded data, five model commentary generations and three ordered highlights passed. |
| Browser | Switched between the four fixtures and checked the score strip on mobile and desktop. Admin creation was verified at API level. |

The timing harness queries the health endpoint after all clients have received a given delivery. Both timestamps come from the server clock. Earlier measurements that subtracted separate processes’ wall clocks were discarded after negative elapsed times exposed clock skew. These results are for loopback networking. Repeat the test on the final public URL before the event.

No public hosting was provisioned. The Docker configuration, hosted inference adapter, real push delivery and microphone recognition still need verification on their target platforms.
