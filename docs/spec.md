# privilege-semantic-cache-LAB spec

**Status:** step 2 (web UI, presenter mode, talk track, content pack, Docker) built; Real mode added 2026-12-01 (see `docs/specs/2026-12-01-real-gateway.md`)   **Owner:** Curtis Muir (decides)   **Source:** two sources. The 2026-11-21 vendor release notes (the key settings) and the 2026-11-23 deck (the scope limits of the cache, a Ping claim UNVERIFIED on our tenant); expands "Lab 2" of the model-gateway labs spec. Everything the notes do not say is **UNVERIFIED (lab model)** and the lab shows that label.

## Goal
Show per-key semantic caching: a similar prompt is answered from the key's cache, and the Usage view shows Requests, From cache and Saved. The notes say each LLM key names its own embedding model and vector Redis, a match strictness and a TTL; that is all the release notes source. The 2026-11-23 deck adds scope limits (see "Not modelled").

## What is simulated
Everything. The encoder is a deterministic stand-in (hashed character n-grams, normalised, cosine), **not a real embedding model**: it measures shared text, not meaning. The model is the kit's provider stub; the vector Redis is an in-memory stand-in that can be switched off; time is the kit's lab clock. No network.

## Acceptance (one test and one `npm run doctor` check each)
1. Exact repeat: miss, then hit with score 1 and no model call.
2. A paraphrase above the strictness hits and shows its score.
3. An unrelated prompt misses.
4. The same pair flips between hit and miss when the strictness moves (score unchanged).
5. A repeat after the TTL misses: stored at lab time t, live until t + ttl, gone AT t + ttl.
6. Usage matches the calls: Requests per lookup, From cache per hit, Saved = the stored answer's output tokens per hit.
7. Two keys with different embedding models or different vector stores never share an answer.
8. A guard-blocked prompt is never looked up, sent, stored or counted; the same text later is a miss.
9. Vector store down: the named error `vector_store_unavailable` (503), no model call, no Usage.
Also: encoder determinism; a paraphrase scores above an unrelated prompt on a 16-triple table for every model id; a score equal to the strictness is a hit.

## API (all under `/api/`)
`GET /health` (demo-health/1), `GET /info` (source, realAvailable and the plain realReason, banner, UNVERIFIED list, `openQuestions`), `POST /mode` (mock; real, 409 with the reason while its settings are missing), `GET /real`, `POST /real/ask` (Real only), `GET /scenarios`, `POST /scenario/:id`, `GET|PUT /key` (embeddingModel, vectorRedis, strictness 0..1, ttlMs), `POST /run {prompt, guardBlocked?}`, `POST /clock/advance {ms}`, `GET /usage`, `POST /reset`.
Step 2 adds, all bounded and same-origin: `PUT /store {store, available}` (a vector store outage toggle), `PUT /provider {state}` (the mock model's state), `POST /similarity {a, b, embeddingModel?}` (read-only score of a pair: no lookup, no Usage, no clock), `GET /story`, `GET /diagram?name=`, `GET /run-observability`. State is per workspace (`X-Workspace`).

## Unhappy paths (each has a test)
Empty, blank, non-string, no-letters and over-20000-character prompts (`invalid_prompt`); strictness outside 0..1, TTL zero, negative, fractional or over a week, unknown model or store, unknown fields, prototype keys (`invalid_config`); body over 128 KB (413), non-JSON (415), bad JSON (400); store capped at 100 entries (oldest evicted); provider failure is a named result and stores nothing; foreign Host 421; cross-origin write 403; loopback bind only; netguard self-test, zero outbound attempts.

## UNVERIFIED (lab model, listed on the page)
How Saved is computed (the lab counts output tokens); the cache scope (the lab scopes per key, embedding model and store); guard order (the lab runs the guard first); Redis outage behaviour (the lab shows a named error and claims neither fail-open nor fail-closed); the similarity scale, TTL semantics (a hit does not extend a TTL), the entry cap.

## Not modelled: the deck's scope limits (Ping claim, UNVERIFIED on our tenant)
The 2026-11-23 deck says the semantic cache serves answers for equivalent English text only, and excludes tool calls, media and flagged prompts. The lab models none of these as a rule: no language rule (the stand-in encoder has no notion of language), no tool-call input, no media input. The only flagged-prompt path is the "guard blocks this prompt" box (scenario 8), the lab's own invention. No scenario is added for these four: the engine has no tool-call, media or language input, so a scenario would be invented behaviour. They are listed, as `DECK_SCOPE` in `server/src/banner.js`, on the Limits page (card `limits-deck-scope`), in `GET /api/info` as `deckScope`, in the talk track and in the content pack. Nothing is claimed as measured, and the lab claims neither fail-open nor fail-closed for a Redis outage.

## Open question (card, no result)
Is the cache scoped by key only, or also by user? **No cross-user leak scenario is built** until the owner confirms the scoping. `GET /api/info` carries the question in `openQuestions`.

## Web (step 2)
Pages: Semantic cache (the key form, the similarity view with a movable strictness line, the prompt box, the nine scenarios, clock, store and provider controls, then the verdict first, Usage, the trace and what the run left behind), Diagram (`semantic-cache`, loaded by name from diagram-studio data), Stories and talk track (nine stories as data with `{{cast}}` tokens and four vertical packs, default airlines), Limits (UNVERIFIED). The open question on the cache scope is a card with no result. The Mock or Real modal (shared `mode-modal`, replaces the old simulation banner) opens the page; Mock/Real toggle in the header, Real disabled with the plain reason.

## Real mode
See `docs/specs/2026-12-01-real-gateway.md`: Real goes through the owner's Privilege LLM gateway and shows only what it observed; it never labels a call hit or miss unless a gateway header says so. The Mock engine above is unchanged.

## Out of scope
Real embeddings or Redis; story mode; the shelf registry entry, proxy route, submodule pin and release (step 3, owner-gated); ports and repos (the port 7847 is PROVISIONAL, claimed provisionally and not registered).

## Verification
`npm test` on Node 26 (Air); `npm run doctor`; vendored kit pin test; history scan 0 and gitleaks clean; mutation checks on the six core rules.
