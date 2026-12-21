# Krikbuzz Live judging walkthrough

## A 90-second demo

1. Start at **Match Centre**. Point to the six delivery slots. A wide or no-ball adds an extra without consuming a legal slot. Both team totals, the chase equation and current run rate come from the stored ball record.
2. Open **Momentum** and choose a batter. Tap a line on the wagon wheel. Check the scorecard and commentary at that exact point. Move back a delivery and let the “behind” counter grow. Touch **Go live**.
3. Sign up as a fan. Pick a bucket before the next over. Start another window and show that both scores update together. An over usually takes around 15 seconds. Points appear after settlement. Try the same over twice through the API to demonstrate the 409 response.
4. Ask “Who’s the top scorer?” Compare the answer with the batting tables for both innings and note the delivery number. Then ask “Who will win tomorrow?” Show the refusal. For a wicket or boundary, jump directly to it in **Highlights**.
5. In a browser with offline emulation, disconnect for 10 seconds and reload the scorecard. Reconnect to see the missed-delivery recap. Finish with the load test on the same running service. Avoid publicly displaying secrets, session tokens or the browser storage panel.

## Demonstrate the admin role

Open `/admin` in a separate browser profile so the fan session stays independent. Sign in as the configured admin. Keep the fan’s Match Centre visible next to the panel. Choose **Simulate next ball** once. Read the sequence in the confirmation and locate the same delivery in the log with the **Admin** label. Show that the score changes for the fan and the next automatic delivery follows normally. The simulator chooses the outcome. The administrator cannot override a prediction result.

## How does a reconnecting fan catch up?

The ball log is the authority. Each row has one increasing integer sequence across every round of the demo. A transaction commits the delivery and any settlement before fan-out. A client starts with the latest round and reconnects with the last applied sequence. The hub reads rows strictly above that cursor in order, at most 128 per pass. It yields to other clients between pages and pauses when the send buffer builds up.

During replay the socket skips live broadcasts. New deliveries accumulate in the same durable log. The hub’s final short page and its transition to live mode run without yielding. A per-socket high-water mark drops duplicate sequence numbers, including delayed Redis messages. The client rejects gaps and reconnects from its last contiguous delivery. If the server has been reset behind a client's cursor it asks the client to reload the snapshot.

Code to show includes [hub.js](../server/hub.js), [store.js](../server/store.js) and [live.js](../client/live.js).

## How do you stop invented statistics?

The question endpoint snapshots the current round at a known sequence. Supported questions map to explicit calculations over those deliveries. Unrecognized entities, unsupported statistics and predictions are refused. The API computes every name, count, rate and score before inference. A small local Qwen model chooses a phrasing through a constrained decoding grammar. The server accepts an exact member of the verified answer set. A timeout or invalid generation uses the calculated fact.

Commentary follows the same pattern. A factual line ships immediately with the delivery. The worker generates a constrained alternative from the batter, bowler, outcome and simulated direction. An update keyed by the original sequence replaces the line. Three calculated innings highlights cover top batting, bowling and peak over. The model selects the lead highlight. The preloaded history uses deterministic copy. Live generation can fall back during startup, overload or provider failure.

Chat applies text rules and a language-model classification. The database checks the rolling limit again after inference inside the write transaction. The small classifier can miss unusual insults or block legitimate banter. In fallback mode only the rules apply. Public deployment would benefit from an evaluated multilingual classifier, reporting and moderation review.

Code to show includes [facts.js](../server/facts.js), [ai.js](../server/ai.js) and [local.js](../server/local.js).

## What stops a late or duplicate prediction?

The server calculates the eligible round, innings and over inside a SQLite write transaction. A primary key spans fan, round, innings and over. The first delivery closes the market even if illegal. Each settled over includes extras. Exact, adjacent and opposite buckets score 10, 3 and 0 respectively. A partial final over settles at the end of the innings. Future picks for an innings that ends early are void. The match automatically opens the next innings or round.

## What breaks first at 100,000 fans?

Start by separating delivery from interaction traffic. A 700-byte ball copied to 100,000 sockets is roughly 70 MB in one burst before TLS and protocol overhead. Delivering the burst within a second needs over 560 Mbit/s just for that payload. One process can run out of socket descriptors, memory or outbound bandwidth. Synchronous catch-up reads and slow consumers add event-loop delay. A chat surge can saturate model inference and SQLite writes earlier.

The two-hub option uses Redis pub/sub as a wake-up and distribution path. Both instances share a local SQLite WAL file. Only the first process to claim the next due tick in a write transaction appends it. Each hub checks the log for missed deliveries every 350 ms. This protects ball order through transient pub/sub gaps. Ephemeral chat and leaderboard broadcasts may need a reconnect for reconciliation.

For independent machines, move the log, sessions, predictions and settlements to PostgreSQL with a single writer per match and a transactional outbox. Partition WebSocket gateways by match and region. Use durable streams for recovery, pre-encoded payloads, shared hot replay buffers, bounded queues and staggered reconnects. Coalesce leaderboard refreshes. Give moderation, commentary and push separate worker pools. Measure the slowest subscriber, p99 receipt latency, queue depth, disconnects and replay lag under a synchronized reconnect storm. The local benchmark establishes no 100,000-client capacity claim.
## Local verification record

| Check | Observed result |
| --- | --- |
| Node 24.13.1 build and automated tests | Build passed. Four test groups passed, including a replay spanning more than 1,000 deliveries with a live write during catch-up. |
| 50 WebSocket clients with SQLite and local Qwen | 348 live client deliveries plus two replayed frames. Five sampled all-client acknowledgement bounds were 9, 10, 18, 18 and 19 ms in sorted order. |
| Isolated 50-client test using in-memory storage | Five bounds of 3, 5, 5, 7 and 8 ms. Two replayed frames. |
| Two independent hub instances with a real Redis broker | Cross-hub ball, leaderboard and chat messages arrived. The second hub skipped the duplicate tick. |
| Qwen smoke test | Benign chat accepted, test threat blocked, top scorer returned from seeded data, five model commentary generations and three ordered highlights passed. |
| Browser | Desktop and phone views checked. Signup, prediction lock, 3-point settlement, chat, question answering, shot replay and return to live verified. |
| Offline reload | After stopping an isolated server, the scorecard reopened at 117/4 in 14.3 overs with player figures intact. |

The timing harness queries the health endpoint after all clients have received a given delivery. Both timestamps come from the server clock. Earlier measurements that subtracted separate processes’ wall clocks were discarded after negative elapsed times exposed clock skew. These results are for loopback networking. Repeat the test on the final public URL before the event.

No public hosting was provisioned. The Docker configuration, hosted inference adapter, real push delivery and microphone recognition still need verification on their target platforms.
