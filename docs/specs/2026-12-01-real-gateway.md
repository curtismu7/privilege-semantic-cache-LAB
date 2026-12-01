# Real mode through the Privilege LLM gateway: spec

**Status:** built (browser check and review: see the PR)   **Owner:** Curtis Muir (decides)   **Tier:** 1 (a lab; nothing is deployed; the owner runs Real)

## Goal
Until now the lab was Mock only (`POST /api/mode {"source":"real"}` answered 409). Real now sends real prompts through the owner's Privilege LLM gateway (an llm-scoped agent key on a route with the semantic cache turned on) and shows only what the gateway actually did. The Mock engine (hit and miss, score, Similarity card) stays the lab's own model and is labelled that way beside any Real result.

## Settings (the lab's own `.env` beside `docker-compose.yml`; names as in privilege-gateway-client-LAB)
- `PSC_LLM_GATEWAY_URL`: the gateway origin, https (an optional path prefix is kept, as in the sibling lab). The request goes to `<url>/llm/anthropic/v1/messages` (the Anthropic lane the sibling lab uses for the same gateway: the Messages request shape, the key as a bearer token, `anthropic-version`).
- `PSC_LLM_VIRTUAL_KEY`: an llm-scoped agent key. **Write-only**: never returned, logged, traced, echoed in an error or shown.
- `PSC_LLM_MODEL` (optional): the model id the route accepts; default `claude-sonnet-5-5` (the sibling lab's default).

## What Real does
One panel on the Cache page, **Ask through the gateway**: pick a scripted pair (an original and a paraphrase) or type two prompts. The lab sends them one after the other (`max_tokens` 128, one request each, 20 s deadline, no redirects). For each call it shows only what it observed: HTTP status, wall-clock latency (ms), the response text (trimmed to 600 characters), the token usage the response reports, and the response headers from an allowlist (any header whose name contains `cache`, plus `x-request-id`, `request-id`, `x-correlation-id`), values quoted verbatim. Beside the pair it shows the second call's latency minus the first (a number) and whether the two texts are identical. Nothing else.

## Honest wording (the cache behaviour of the gateway is NOT known to us)
Beyond one sentence in the 2026-11-21 release notes, what the lab says about the cache is its own model, UNVERIFIED. So:
- A call is never labelled hit or miss by the lab. Only if a cache header the gateway sent carries the word `hit` or `miss` (and not both) does the page say "the gateway sent `<name>: <value>`", quoted verbatim, as the gateway's own words.
- Otherwise it says: "The gateway did not say whether this was served from cache. Latency and identical text are hints, not proof."
- Every product claim reads "Ping claim, UNVERIFIED on our tenant". The Mock engine's HIT/MISS chip, score and Similarity card say "Mock engine: the lab's own model" and are never drawn as Real (UI standard 15 and 17).

## Acceptance criteria (each one a test or a recorded browser check)
1. Real is available only when both settings are set, the key has no space or line break, and the URL is https, has no userinfo, query or fragment, and names no loopback, private, link-local or `.local` host. `GET /api/info` carries `realAvailable` and the plain `realReason` (null when available); `POST /api/mode {"source":"real"}` answers 409 with that reason when unavailable (a different reason for each missing or bad setting) and 200 when available; `{"source":"mock"}` switches back; both directions reload the page's data. `live` is not a mode (400). The default mode is Real when configured, else Mock (rule 19).
2. `POST /api/real/ask {first, second}` is refused 409 in Mock, 400 for a bad prompt (the lab's existing rules plus Real's own cap of 2000 characters), 429 over a cap. In Real with a fake gateway it returns, per call: status, latencyMs, trimmed text, usage, allowlisted headers; plus `secondMinusFirstMs` and `identicalText`.
3. With a cache-ish header carrying `hit` or `miss` the response quotes it; without one it carries the "did not say" sentence and no hit/miss word anywhere in the result object.
4. 401 or 403 from the gateway: the message names the rejection ("the gateway rejected the key (HTTP 401)"), the key never appears, Real stays on (rule 26), a banner stays on the page until a call succeeds, and the second prompt is not sent. 429: "the gateway answered 429". Timeout, unreachable, bad JSON, a body over 256 KB (not parsed, status and headers still shown) and a response text over 600 characters (trimmed, said so) each give a named result.
5. The sentinel key never appears in any API response body or header, stdout line, stderr line, trace or run record, even when the fake gateway echoes the Authorization header into its body and headers (output is redacted as a second line of defence).
6. Outbound: the netguard keeps refusing every non-loopback route in Mock and in Real except the one configured gateway host, and that only while Real is on and configured (`guard.allowWhile`); the request client refuses any URL that is not the configured origin, never follows a redirect (a 3xx is reported, not followed), checks the resolved address is not private (DNS rebinding), caps the response at 256 KB and the request at 64 KB.
7. Caps: 10 calls per minute and 100 per day (rolling windows, counted per call before it is sent, one ask at a time), refused with 429 and a message that names the cap. The counters and caps are shown on the page and in `GET /api/real`.
8. The test seam: `createApp({ gatewayTestOverride })` (a function argument, never a setting) lets the tests point at a loopback fake gateway over http. No environment variable turns it on; production validation still refuses http and loopback (test).
9. Existing tests stay green; the doctor passes and still makes zero outbound attempts; docs, the Limits page, the talk track and the content pack say Real exists, what it shows, what it does not show, and its caps.

## Unhappy paths
Settings missing or half set (409, reason names the missing name); key rejected after start (banner, Real stays); gateway slow (20 s deadline, named); gateway down (named, code only); gateway answers HTML or non-JSON; redirect (3xx: reported as an answer that was not followed); hostile prompt (empty, no letters, over the cap, control characters shown as escapes); two asks at once (the second gets 429); cap reached (named cap, counters shown); Reset leaves the mode and the counters alone (the counters bound spend, so a Reset cannot clear them).

## Out of scope
Streaming; tool calls; any claim that a call was or was not served from cache; the cross-user scoping question (stays an open-question card); calling the live gateway from an agent session (the owner runs Real); the shelf registry, proxy route and submodule pin.

## Protected / must not break
Loopback bind, Host check, same-origin JSON writes, the netguard in Mock, vendored files untouched (pins), the Mock engine and its nine scenarios, the no-purple/theme-token/13px rules.

## Verification plan
`npm test` (before and after counts in the PR), `npm run doctor`, the attribution and forbidden-strings checks, a browser pass at 1600 and 375 px in dark and light against a throwaway fake gateway (Mock, Real, a 401 state, a long prompt, the empty state), an independent review of the diff. Nothing is deployed; the owner puts the key in `.env` and restarts the container.
