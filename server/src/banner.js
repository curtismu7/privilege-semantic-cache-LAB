import { HEADER_RULE, REAL_LIMITS } from './realGateway.js';

// The simulation banner: what is simulated, and what is and is not sourced. Shown on every page later (rule 2) and returned by /api/info.
export const BANNER = 'SIMULATED. Semantic caching runs in this app on a lab clock: no gateway, no embedding model, no Redis, no LLM provider and no network call. '
  + 'The encoder is a stand-in (hashed character n-grams): it is NOT a real embedding model and measures shared text, not meaning. '
  + 'Two sources only. The 2026-11-21 release notes: each LLM key names its own embedding model and vector Redis, sets a match strictness and a TTL, and the Usage view shows Requests, From cache and Saved. '
  + 'The 2026-11-23 deck (a Ping claim, UNVERIFIED on our tenant): the scope limits of the semantic cache, which this lab does not model. '
  + 'Everything else is UNVERIFIED: this lab\'s own model.';

// Listed on purpose so nobody reads them as product behaviour.
export const UNVERIFIED = Object.freeze([
  'How Saved is computed: the lab counts the stored answer\'s output tokens (the product may count tokens, cost or something else).',
  'Cache scope: the lab scopes entries per key (and embedding model and store). Whether the product scopes by key only or also by user is not confirmed.',
  'Guard order: the lab runs the guard before the cache lookup. Whether the product runs it before or after is not confirmed.',
  'Redis outage behaviour: the lab shows a named error and makes no model call. Whether the product serves from the model or refuses is not confirmed; the lab claims neither.',
  'Scope limits of the cache (language, tool calls, media, flagged prompts): from the 2026-11-23 deck, a Ping claim that is UNVERIFIED on our tenant. The lab models none of them as a rule (see the scope-limits card on the Limits page).',
  'How the Privilege gateway reports a semantic cache hit is not documented in the 2026-11-21 release notes. We observed one way once (the Real mode card on the Limits page); we do not know that it holds on another tenant or build. Real mode therefore never labels a call hit or miss; it quotes a cache header only when the gateway sent one that says so (Ping claim, UNVERIFIED on our tenant).',
  'The similarity scale, the strictness values, the TTL semantics (a hit does not extend a TTL in the lab) and the entry cap are the lab\'s own.',
]);

// An open question, not a result. Deliberately no scenario and no outcome behind it (owner, 2026-11-24: not built until the scoping is confirmed).
export const OPEN_QUESTIONS = Object.freeze([
  Object.freeze({
    id: 'cache-scope-per-user',
    title: 'Is the cache scoped by key only, or also by user?',
    question: 'If two different users (principals) call the same LLM key, can the second be served an answer that was cached for the first? The 2026-11-21 release notes do not say.',
    status: 'open',
    result: null,
    note: 'No scenario and no result is shown for this: it needs the owner to confirm how the product scopes the cache.',
  }),
]);

export const RELEASE_NOTES_DATE = '2026-11-21';
export const DECK_DATE = '2026-11-23';

// The scope limits the 2026-11-23 deck gives for the semantic cache. A Ping claim, UNVERIFIED on our tenant, never measured here. The deck is not in
// this repo and none of its text is copied: these lines are the lab's own paraphrase. Each says what the lab does about it (nothing is modelled as a rule).
export const DECK_SCOPE = Object.freeze([
  `Language: the ${DECK_DATE} deck says the cache serves answers for equivalent English text only. Not modelled: the lab applies no language rule, and its stand-in encoder (hashed character groups) has no notion of language.`,
  `Tool calls: the ${DECK_DATE} deck says tool calls are excluded from the cache. Not modelled: the lab's prompt box takes plain text and has no tool-call input.`,
  `Media: the ${DECK_DATE} deck says media is excluded from the cache. Not modelled: the lab has no image, audio or file input.`,
  `Flagged prompts: the ${DECK_DATE} deck says flagged prompts are excluded from the cache. The lab's closest stand-in is its own "guard blocks this prompt" box (scenario 8); that is the lab's invention, not a model of how the product flags a prompt.`,
]);

// The Limits page: exactly what the release notes say (the sourced claims; the deck's scope limits are DECK_SCOPE), and this lab's own model. The one place these are written.
export const SOURCED = Object.freeze([
  `Each LLM key can reuse earlier answers for semantically similar prompts (${RELEASE_NOTES_DATE} release notes).`,
  'Each key names its own embedding model and its own vector Redis.',
  'Each key sets a match strictness and a TTL.',
  'The Usage view shows Requests, From cache and Saved.',
]);

export const LAB_MODEL = Object.freeze([
  'The encoder is a stand-in: it hashes character n-grams into a 256-number vector and compares two vectors with cosine similarity. It is NOT a real embedding model: it measures shared text, not meaning, so a paraphrase scores high only when it reuses words. The four lab embedding ids are four different encoders (a different n-gram size or seed), so their vectors never agree by accident.',
  'A key keeps one list of earlier prompts and answers per vector store stand-in. A lookup compares the new prompt only with entries made by the same key with the same embedding model in the same store. A score equal to the strictness is a hit.',
  'The nearest live entry decides. A hit returns its stored answer, makes no model call and does not extend its TTL. A miss calls the lab\'s mock provider and stores the answer, live from the end of the call until stored time plus TTL (gone AT that time).',
  'Saved is the stored answer\'s output tokens, counted in lab-model tokens, for every hit. Requests counts every lookup that reached the cache.',
  'The guard decision comes from the caller (the "guard blocks this prompt" box). A blocked prompt is never looked up, sent, stored or counted.',
  'The vector store stand-in is an in-memory list capped at 100 entries (the oldest goes first). It can be switched off to show an outage: the run then ends in the named error vector_store_unavailable (HTTP 503 in the API), with no model call and no Usage.',
  'All time is the lab clock. The Advance control moves it; nothing waits or sleeps.',
]);

// Real mode (spec docs/specs/2026-12-01-real-gateway.md): what it shows, what it does not, and its caps. The one place these are written; the Limits page, the README and the talk track say the same.
export const REAL_MODE = Object.freeze({
  claim: 'Ping claim, UNVERIFIED on our tenant',
  // One run on one tenant, with an encoder of our own. Not a Ping statement and not something this lab re-checks.
  observed: Object.freeze([
    'Observed on 2026-12-03 on our lab tenant, with a stand-in encoder of our own (not Ping\'s): responses carried the header x-llmgw-cache with the value hit, miss or bypass, and a hit also carried x-llmgw-cache-similarity.',
    'A repeated question and a reworded one were hits (similarity 1.0000 and 0.9766). Two different countries were not.',
    'The wrong answer can come back: a request to move money one way between two accounts, then the same request the other way round, was a hit (0.9928), so the second got the first answer. Treat such a cache as for informational questions, not for actions.',
    'This was one run with one embedding model at match strictness 0.95. Other models, strictness values and gateway builds can behave differently.',
  ]),
  shows: Object.freeze([
    'The HTTP status of each call, and the wall-clock time the lab measured for it (milliseconds).',
    `The response text, trimmed to ${REAL_LIMITS.textChars} characters, and the token usage only if the response reports it (the numbers it sent, as it sent them).`,
    `The response headers on an allowlist, quoted as the gateway sent them. ${HEADER_RULE}`,
    'The second call\'s latency minus the first (a number), and whether the two response texts are identical (an observation).',
    'If a cache header the gateway sent says hit or miss: that header, quoted verbatim, as the gateway\'s own words.',
  ]),
  doesNotShow: Object.freeze([
    'Whether a call was served from the gateway\'s cache. Unless the gateway\'s own header says so, the lab says "the gateway did not say whether this was served from cache"; latency and identical text are hints, not proof.',
    'The gateway\'s strictness. A similarity appears only if the gateway sends it in a cache header, quoted as sent. The score, the strictness line, HIT and MISS, Usage and Saved on the Cache page are the Mock engine\'s: the lab\'s own model, with a stand-in encoder that is not a real embedding model.',
    'Which embedding model, vector Redis, strictness or TTL the gateway\'s route uses, and whether the cache is scoped by key only or also by user (an open question).',
    'Anything the deck\'s scope limits say (English text only; no tool calls, media or flagged prompts): they are a Ping claim, UNVERIFIED on our tenant, and Real does not test them.',
  ]),
  caps: Object.freeze([
    `At most ${REAL_LIMITS.perMinute} gateway calls per minute and ${REAL_LIMITS.perDay} per rolling 24 hours (an ask is two calls). The counters are on the Cache page; a Reset does not clear them.`,
    `A Real prompt is at most ${REAL_LIMITS.maxPromptChars} characters, each answer is limited to ${REAL_LIMITS.maxTokens} tokens, each call has a ${REAL_LIMITS.timeoutMs / 1000} second deadline and the lab reads at most ${REAL_LIMITS.maxResponseBytes / 1024} KB of a response.`,
    'One gateway origin only (https, never a private or loopback address), no redirect is followed, and the key is write-only: it is never returned, logged, traced or shown.',
  ]),
});
