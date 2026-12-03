# privilege-semantic-cache-LAB

**Tier: Demo.** A standalone lab that shows per-key semantic caching in a Privilege-style AI Gateway: a similar prompt is answered from the key's cache, and the Usage view shows Requests, From cache and Saved.

**Status: step 2 of 3 (web UI, presenter mode, talk track, content pack, Docker), plus Real mode through the Privilege AI Gateway (spec `docs/specs/2026-12-01-real-gateway.md`).** The Demo Shelf registry entry, the proxy route and the submodule pin exist (see below); a release that names this lab's latest changes is the owner's step.

## Simulated, and not
- **Simulated (the Mock engine, in Mock and in Real):** the gateway, the embedding model, the vector Redis, the LLM provider, the guard and time. All of it runs in this process with no network call. Real adds one thing that is not simulated: the Ask panel's calls to your own gateway (below). The encoder is a deterministic stand-in (hashed character n-grams, cosine similarity) and is **not a real embedding model**: a paraphrase scores high here only when it reuses words. The Mock or Real modal that opens the page says so (once per browser session).
- **Sourced, two sources.** The 2026-11-21 release notes (the key settings): each LLM key names its own embedding model and vector Redis, a match strictness and a TTL, and the Usage view shows Requests, From cache and Saved. The 2026-11-23 deck (the scope limits, below).
- **Not modelled: the deck's scope limits (Ping claim, UNVERIFIED on our tenant).** The 2026-11-23 deck says the semantic cache serves answers for equivalent English text only, and excludes tool calls, media and flagged prompts. The lab models none of these as a rule: it has no language rule (its stand-in encoder has no notion of language), no tool-call input and no media input. Its only flagged-prompt path is the "guard blocks this prompt" box (scenario 8), which is the lab's own invention, not a model of how the product flags a prompt. Nothing here was measured or checked on a tenant; the deck is Ping's, not a public document, and none of its text is in this repo.
- **UNVERIFIED (this lab's own model):** how Saved is computed, whether the cache is scoped by key only or also by user, whether the guard runs before or after the lookup, and what a Redis outage does. The per-user scope is shown as an open-question card with no result, never a scenario.

## Mock and Real
**Mock** is the default and needs nothing: the header toggle shows Mock pressed, `GET /api/info` reports `source: mock`, and nothing leaves this machine (the netguard refuses every non-loopback route).

**Real** goes through your Privilege AI Gateway. It is available only when this lab's own `.env` (beside `docker-compose.yml`; see `.env.example`) sets both `PSC_LLM_GATEWAY_URL` (the gateway's https origin) and `PSC_LLM_VIRTUAL_KEY` (an llm-scoped agent key for a route with the semantic cache on; optional `PSC_LLM_MODEL`). Then `GET /api/info` shows `realAvailable: true`, Real is the default mode (rule 19), and the Cache page gets an **Ask through the gateway** panel. With a setting missing or bad (not https, a user name in the URL, a loopback or private address, a space in the key) Real stays off: the toggle is disabled with the plain reason and `POST /api/mode {"source":"real"}` answers 409 with it. Real never turns itself off (rule 26): if the gateway later rejects the key, the page says so and stays in Real.

The panel sends two prompts (a scripted pair or your own) one after the other to `<gateway>/llm/anthropic/v1/messages` (the Anthropic lane privilege-gateway-client-LAB uses for the same gateway) and shows **only what it observed** for each call: the HTTP status, the wall-clock time, the response text (trimmed to 600 characters), the token usage if the response reports it, and the response headers on an allowlist (any header whose name contains `cache`, plus `x-request-id`, `request-id`, `x-correlation-id`), quoted as sent. Then the second call's time minus the first (a number) and whether the two texts are identical.

**What we observed once (2026-12-03, our lab tenant, a stand-in encoder of our own, not Ping's).** Responses carried `x-llmgw-cache: hit`, `miss` or `bypass`, and a hit also `x-llmgw-cache-similarity`. A repeated question and a reworded one were hits; two different countries were not. **The wrong answer can come back:** a request to move money one way between two accounts, then the same request the other way round, was a hit (0.9928) and got the first answer, so treat such a cache as for informational questions, not actions. One run, one embedding model, strictness 0.95; not a Ping statement.

**What Real does NOT show.** The release notes do not say how the Privilege gateway reports a semantic cache hit (Ping claim, UNVERIFIED on our tenant). So the lab never labels a call hit or miss itself. If a cache header the gateway sent says hit or miss, the page quotes it verbatim as the gateway's own words; otherwise it says the gateway did not say whether this was served from cache, and that latency and identical text are hints, not proof. The Mock engine's HIT and MISS, score, Usage and Similarity card stay the lab's own model (labelled MOCK ENGINE beside any Real result); the gateway's strictness, TTL, embedding model and scoping are not shown.

**Caps (spend and safety).** 10 gateway calls per minute and 100 per rolling 24 hours (an ask is two calls; counters on the page; Reset does not clear them), prompts of at most 2000 characters, answers limited to 128 tokens, a 20 second deadline per call, at most 256 KB read from a response, one ask at a time. One origin only: https, never a private or loopback address (checked again on the resolved address), no redirect followed. The key is write-only: never returned, logged, traced or shown, and scrubbed from anything the gateway echoes. Nothing in the repo or an agent session ever holds the key or calls the live gateway; the owner runs Real.

To try Real: put the two settings in `.env`, save the key in Bitwarden, run `docker compose up --build -d`, and check that `GET /api/info` shows `realAvailable: true`.

## Run
```sh
npm ci
npm run build      # builds web/dist, which the server serves
npm start          # http://127.0.0.1:7847/  (loopback only; the API is under /api)
npm test           # server (node --test test/*.test.js), web (vitest), scripts (node --test scripts/*.test.mjs)
npm run doctor     # one check per scenario, kit pin, stories and diagram, netguard, an HTTP pass through the API
npm run reset      # resets a running lab: the default workspace, or node scripts/reset.mjs [base-url] [workspace]
./scripts/run.sh   # install if needed, build if needed, doctor, start
```
Docker (OrbStack): `HOST_PORT=7847 docker compose up --build -d`, published on `127.0.0.1` only, non-root, read-only, `restart: unless-stopped`, healthcheck on `/api/health`. For branding, copy `customer.config.example.json` to `customer.config.json` beside the compose file and uncomment the volume in `docker-compose.yml` (the container's root file system is read-only); host-run reads it from the repo root.
Node 26. Heavy work on the Air: `air-test . -- npm test` (git add new files first). The tests need no web build.

## Pages
- **Semantic cache**: the key form (embedding model, vector store, strictness slider 0 to 1, TTL; the server's 400 is shown as it words it), the similarity view (one pair against the strictness line: move the slider and the same score flips between HIT and MISS), a prompt box (with a "the guard blocks this prompt" box), the nine scenarios, the lab controls (advance the clock, switch a vector store off, set the mock model's state), then the verdict first (HIT with its score and the entry it matched, or MISS, BLOCKED or a named ERROR), Usage (Requests, From cache, Saved, the unit labelled UNVERIFIED), the trace of every hop (shared `GatewayTrace`) and what the run left behind (below). The open-question card on the cache scope sits under the result.
- **Diagram**: `semantic-cache`, loaded by name from diagram-studio data: movable boxes, Simulate, Prev/Next, speed, and Reset (also restores the box positions).
- **Stories and talk track**: nine stories as data with `{{cast}}` tokens and four vertical packs (airlines, the default, with AirGuard Airlines; retail, health, finance), filled for the vertical picked in the header; each opens its scenario. The talk track is `docs/talk-track.md`, one source for the page, the header dialog and presenter mode (`P`).
- **Limits (UNVERIFIED)**: what Real shows, does not show and its caps, what the release notes say, the deck's scope limits (a Ping claim, not modelled) and what is the lab's own model; the stand-in encoder is named as such.

## API
`GET /api/health`, `/api/info`, `/api/real`, `/api/scenarios`, `/api/key`, `/api/usage`, `/api/story`, `/api/diagram?name=`, `/api/run-observability`; `POST /api/real/ask` (Real only), `/api/scenario/:id`, `/api/run`, `/api/clock/advance`, `/api/similarity`, `/api/mode`, `/api/reset`; `PUT /api/key`, `/api/store`, `/api/provider`. Step 2 added `PUT /api/store` (outage toggle), `PUT /api/provider` (mock model state) and `POST /api/similarity` (read-only score of a pair). Every write is same-origin JSON and bounded.

## Port
**Port 7847** was claimed as PROVISIONAL and is now in the Demo Shelf registry, which also routes `/privilege-semantic-cache-lab/`; the catalog id in `docs/shelf-entry.json` is still a placeholder. Set `PORT` (7800-7999) to move it.

## Workspaces and branding
Each browser tab sends `X-Workspace` (default `default`); the key, its cache, the lab clock, the last run and the run log are per workspace (at most 20; the least recently used is forgotten), and Reset clears one. When the cap forgets a tab's workspace (or the server restarts), the server marks the rebuilt workspace (`X-Workspace-Fresh: 1`) and the page says so in a banner and shows the defaults. `customer.config.json` (git-ignored; see `customer.config.example.json`) sets the lab's name, tagline, vertical and the five cast words; a bad field falls back to its default with a warning.

## Scenarios
`GET /api/scenarios`; run one with `POST /api/scenario/:id`: exact-repeat-hits, paraphrase-hits-with-score, unrelated-misses, strictness-flips-the-pair, ttl-expiry-misses, usage-matches-calls, two-keys-never-share, guard-blocked-not-cached, store-outage-named-error. Each carries a hand-written expected result, and the UI shows whether the run equals it. The cross-user case is deliberately not a scenario.

## Observability (rule 27)
Every run, live or a scenario, leaves two things. **On the lab's standard output (`docker logs`)** one line per decision: `<iso time> privilege-semantic-cache-lab decision step=<step> actor=<actor> result=passed|stopped|unclear run=<id>`, never a prompt or an answer. **In the page**, under the result, the shared "what this run left behind" panel lists the same decisions in time order across the six layers; every row is tagged **simulated** (the lab's mock computed it) and a layer with nothing says **not logged** (Person, Authorize and Agent gateway have nothing here). Agent is the calling app, Privilege is the lab's model of the AI Gateway (guard, lookup, store), Resource server is the mock model. The lab reads no log, so it claims nothing about what any product logged; whether and where the real gateway logs a cache hit or miss is UNVERIFIED. Where such logs could stream (a log collector to a SIEM) is named in the panel's "where these logs live" block. Time is when the lab computed it: the run's start plus the lab clock's offsets.

## Layout
`server/src/` (`encoder.js` stand-in encoder, `cache.js` per-key cache and vector store stand-ins, `path.js` the request path, `scenarios.js`, `session.js`, `app.js`, `checks.js` doctor, `runObs.js` and `runTrace.js` for the panels, `workspaces.js`, stories and customer config), `web/` (React + Vite), `docs/`. Vendored byte for byte and pinned by tests: `server/src/model-gateway-sim/`, `server/src/health.js`, `gatewayTrace.js`, `runObservability.js`, `web/src/{top-menu,floating-dialog,diagram-kit,gateway-trace,run-observability,talk-track}/`, `web/src/components/JsonPane.*` and `web/src/standalone-ui.css`. Never hand-edit; change the shared component first, then re-vendor and re-pin. The diagram data `server/diagrams/semantic-cache.json` is a byte copy of the diagram-studio data, pinned by `server/diagrams/diagrams.sha256`, which names the source commit.

`server/src/realGateway.js` (the one outbound path), `server/test/real.test.js` and `web/src/test/real.test.jsx` hold Real; its tests use a loopback fake gateway through a test-only argument.

MIT licensed.
