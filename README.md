# Krikbuzz Live

A phone-first cricket match centre with four simultaneous simulated T20 fixtures. The match cards show the batting side, total, overs and current run rate. Open a card to follow that match, make predictions or join its chat. Select any delivery, over or scoring shot to rewind the scorecard. The cards keep tracking live play. Return with **Go live**.

| Match | ID | Open locally |
| --- | --- | --- |
| India vs Australia | `demo` | [Mumbai](http://127.0.0.1:3000/) |
| Pakistan vs New Zealand | `pak-nz` | [Lahore](http://127.0.0.1:3000/?match=pak-nz) |
| England vs South Africa | `eng-sa` | [London](http://127.0.0.1:3000/?match=eng-sa) |
| Sri Lanka vs Bangladesh | `sl-ban` | [Colombo](http://127.0.0.1:3000/?match=sl-ban) |

[Architecture](ARCHITECTURE.md) · [Judging walkthrough](docs/walkthrough.md) · [Artwork and prompts](docs/artwork.md)

## Run locally

Use Node 24 with npm. The current workspace already has the packages and the local model.

```sh
npm ci --ignore-scripts
npm run model
npm run dev
```

Open [127.0.0.1:3000](http://127.0.0.1:3000). The dev command builds once and starts the API, WebSocket hub and web client on one port. Run `npm run build` after changing client files and restart the process after backend changes. Production uses `npm run build` followed by `npm start`.

- The first model download needs about 491 MB. The native runtime also downloads hardware-specific binaries during npm installation. The download script checks the pinned Qwen2.5 0.5B Instruct GGUF SHA-256 before installation. The server logs **Qwen ready** once the CPU worker starts. Allow for the native runtime's memory use when choosing a host.
- Users, hashed sessions, deliveries, predictions, chat, VAPID keys and push subscriptions live in `data/live.sqlite`. Keep the directory persistent and out of version control. Node 24 may report that its built-in SQLite API is experimental.
- The model weights and local database are ignored by Git. A fresh clone needs the model step or a configured provider. Without either, the score keeps moving with deterministic commentary, rule-based moderation and database answers. Check `matches[0].ai` on `GET /api/matches` for `local`, `hosted` or `fallback`.
- A fresh database starts with 192 synthetic deliveries for `demo` and 44, 85 and 154 for the other three fixtures. Each simulator appends roughly every 2.5 seconds. Sequence numbers are independent per fixture and continue across innings, restarts and rounds. The API retains the complete history.
- Before upgrading a single-match installation, stop all old servers and back up the SQLite database with its WAL. Startup moves existing deliveries, picks, chat and wicket subscriptions into `demo` in one transaction. Users and sessions remain shared. Run the same version on every hub.

## Accounts and configuration

Sign up in the app with an email, display name and password of at least eight characters. Every public signup gets the fan role. Passwords use salted scrypt. Opaque random bearer tokens expire after seven days. Only token digests are stored server-side. The browser stores a token locally. Use a trusted device and sign out after a demo.

Copy `.env.example` to `.env` for optional overrides. Never commit the file.

| Setting | Use |
| --- | --- |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Bootstrap a new admin before first login with an unused email and a password of at least 12 characters. Existing accounts are never promoted or reset on startup. |
| `DB_PATH`, `PORT`, `HOST` | Defaults are `data/live.sqlite`, 3000 and loopback. Set `HOST=0.0.0.0` behind a production proxy. |
| `MODEL_PATH` | Local model file. Default comes from `npm run model`. |
| `AI_BACKGROUND_RPM` | Maximum paced commentary and summary requests per minute per process (default 6, range 1–60). Interactive chat and questions share the provider quota but can run between background calls. |
| `AI_URL`, `AI_MODEL`, `AI_KEY` | Optional OpenAI-compatible full chat completions endpoint, model ID and key. Takes precedence over local inference. Only enable if permitted to send questions, chat text and match facts to that provider. |
| `REDIS_URL` | Optional dedicated Redis broker for multiple processes sharing the same SQLite file on one machine. |
| `VAPID_SUBJECT` | Set a real contact mailto URI before enabling production push. |

## Admin panel

Use **Manage match** to switch fixtures or open `/admin?match=eng-sa` directly. Choose **New match**, pick two different teams and press **Start match**. The away side bats first, the home side chases, and the pairing repeats automatically. The first delivery is stored immediately. The new fixture appears on connected fans’ score strips. Existing pairings are unique in either order. Fixture creation persists across restarts. There is no delete control.

Open [Admin sign in](http://127.0.0.1:3000/admin) or use the link in the Match Centre footer when signed out. An admin who signs in on the main page can also choose the shield in the header or **Open admin panel** in the profile. The panel uses the same session as the fan site. Set the two admin variables in your private `.env` before starting a fresh installation. Public registration always creates a fan.

**Simulate next ball** sends one random delivery through the same database transaction, WebSocket, prediction settlement, push and commentary flow used by the automatic simulator. The log marks manually triggered deliveries as **Admin**. The clock continues running. The panel does not offer a pause, score override or choice of outcome.

The panel shows the current score, the last six deliveries of this round, sockets on the serving hub (including the admin tab), accepted chat messages over the past minute, AI mode, Redis connection state and aggregate predictions for the next open over. Counts refresh every 2.5 seconds. The API verifies the role from the database for every protected request. No credentials are built into the client.

## API contract

All JSON requests use `Content-Type: application/json`. Authenticated requests include `Authorization: Bearer <token>`. Routes starting with `…` below expand to `/api/matches/:id`. Use the returned fixture ID for every request and keep a separate reconnect cursor per match.

| Method and route | Inputs and response |
| --- | --- |
| GET /api/health | `{"status":"ok"}` |
| POST /api/auth/signup | `{email,password,name}` returns `{token,user}` |
| POST /api/auth/login | `{email,password}` returns `{token,user}` |
| POST /api/auth/logout | Revokes the current bearer token |
| GET /api/matches | `{matches}` including the latest sequence, score, innings, over and nextPrediction |
| POST /api/matches | Admin token and `{"teams":["IND","PAK"]}` return 201 and `{match}`. Invalid teams return 400 and a repeated pairing returns 409. |
| GET …/snapshot | Current round, last 50 chat messages, leaderboard and AI status |
| GET …/balls?since=192 | `{balls}` strictly after the supplied sequence in ascending order. Omitted cursor starts at zero. |
| WS /ws?matchId=demo&since=192 | One JSON frame per delivery with type `ball`, integer `seq`, millisecond `time`, `score` and delivery details. Separate `ready`, `commentary`, `leaderboard` and `chat` frames. |
| POST …/predictions | Fan token and `{innings,over,bucket}`. Use one-based numbers from `nextPrediction`. Optional `round` guards against stale submissions. Buckets are `0-5`, `6-10`, `11+`. |
| GET …/predictions | Authenticated fan's latest predictions and settlements |
| GET …/leaderboard | `{leaderboard}` sorted by points, exact hits, then user ID. Top 100 across rounds of this fixture. |
| POST …/chat | Token and `{text}`. Returns 422 for abuse and 429 after five accepted messages from one account across all fixtures in the last ten seconds. |
| GET …/chat | `{messages}` with the latest 50 messages |
| POST …/ask | `{question}` returns `{answer,seq,source}`. Read-only and public. |
| GET …/admin | Admin token only. Returns live service status, activity and next-over prediction counts. |
| POST …/simulate | Admin token only. Appends one random delivery with `manual: true` and restarts the normal interval. |

Over 1 ball 1 is displayed as 0.1. Wides and no-balls cost a single extra without advancing the legal count. A wicket is a legal dismissal in this simplified simulator. There are no byes, free hits, combined no-ball and bat runs, or run-outs. A chase ends on the winning run. The simulator ends each innings at 120 legal balls or 10 wickets if still in progress.

## Verification

If the provider sends HTTP 429, check the admin panel for the quota category and cooldown. The app waits at least the provider's requested delay, increasing its own delay on repeated throttling. The next eligible request tests recovery. Previously approved style orders remain usable during cooldown. New outcomes may use deterministic lines. The rate-limit count is cumulative since startup. Check the provider dashboard for organization-wide daily limits before adding more hubs.

The web client adds `&directory=1` to the match WebSocket. This adds a compact match list to `ready` and enables batched `scores` frames. Only `ball` frames advance the selected fixture’s cursor. The load test uses the same option. Set `MATCH_ID` to test any fixture, with `demo` as the default.

```sh
npm test
npm run check:ai
npm run load
```

The first suite covers cricket scoring, role enforcement, replay during ongoing writes, duplicate predictions, settlement, abuse, throttling and grounded answers. The AI smoke test requires the downloaded local model. The standalone load test starts an isolated in-memory server. These PowerShell commands test the running instance including inference.

```powershell
$env:BASE_URL = 'http://127.0.0.1:3000'
npm run load
Remove-Item Env:BASE_URL
```

For an authorized deployed endpoint use its HTTPS origin. The test checks continuous sequence order on 50 sockets, disconnects one fan for two balls and verifies replay before the next live delivery. After all 50 receive each sampled ball, the test requests the uncached health endpoint and compares its `X-Krikbuzz-Time` header with the delivery timestamp. Both timestamps come from the server. This includes the return request, so it gives an upper bound on delivery to the slowest client. It excludes browser rendering and fails at 1,000 ms. Keep clocks synchronized across backend hosts if you change the single-host deployment.

## Deployment

The Docker startup command is `node server/container.js`. Leave the Railway start command override empty to use it. The initializer runs after mounting the volume. When started as root it adjusts ownership only for the standard SQLite path and its sidecar files under `/app/data`, then drops privileges before loading the server. A custom database path needs its own writable parent. Never mount a directory at `/app/data/live.sqlite`.

For Railway, back up any current SQLite data before changing mounts. Attach a writable persistent volume to the application at `/app/data` and set `DB_PATH=/app/data/live.sqlite`. A new empty mount does not migrate old records. Check your volume permissions if deploying the Docker image as the `node` user.

To check that a database survives a deployment, run the first command before a restart and the second after it on the same computer, replacing the URL. Keep the baseline in the ignored `tmp` directory until the check completes.

```sh
npm run check:volume -- record https://your-app.example
npm run check:volume -- verify https://your-app.example
```

The check compares the SQLite-backed public push key fingerprint and the demo sequence. An intentional key rotation also changes the fingerprint. This is a continuity check, not a backup.

Hosted commentary caches a model-selected style order per outcome for 30 minutes per server. Each delivery renders its own player names and facts. The `aiSource` field distinguishes local inference, newly selected hosted styles, shared requests and cached styles. Admin metrics show provider calls, style reuse and rate limits since startup. Questions and chat bypass the style cache. During provider backoff the app can use scorecard answers, rule-based moderation and deterministic commentary.

Use an always-running Node service or the included Dockerfile, with WebSocket upgrades on `/ws`, HTTPS, a persistent writable `/app/data` volume and a health check on `/api/health`. The model must be present in that volume or configured through the hosted adapter. The application needs a long-lived process for simulation. Sleeping services interrupt the match.

For a local two-hub deployment with Docker Compose, use available ports 3000 and 3001. Both services mount a shared named volume.

```sh
docker compose build
docker compose run --rm --no-deps first npm run model
docker compose up
```

Open both ports and post a chat on one. To run the automated two-hub integration test separately, set `REDIS_URL` to a dedicated, reachable test broker and run `npm run test:cluster`. The test uses a temporary shared database. Use a separate broker because hubs in this project share the `krikbuzz:matches` channel.

A public deployment still needs a hosting destination, TLS and storage. For a public event, configure proxy-aware rate limiting, monitor inference capacity and storage growth, and retain the SQLite WAL with the database during backups. Avoid sharing a WAL database across hosts over network storage.

## Browser features

Each visited fixture has its own offline scorecard. Enable the bell separately for each matchup you want to follow. A wicket notification opens that match directly.

The service worker caches the shell. The client stores the latest round locally so the scorecard, highlights and shot map can be read after a successful visit. Wicket notifications are opt-in via the bell. Web Push requires a compatible push service and HTTPS or localhost. Voice input uses the browser's speech recognition API with English (India). Where supported, the microphone fills an editable question before submission. Browser speech services may use a network connection. Typed questions work independently.
