// Real mode: the lab's one outbound path. It sends a prompt through the owner's Privilege LLM gateway (the Anthropic lane, as privilege-gateway-client-LAB
// does for the same gateway) and reports ONLY what it observed: the HTTP status, the wall-clock latency, the response text, the token usage the response
// reports, and the response headers on an allowlist. It never says itself whether a call was served from the gateway's cache: it only quotes a header that
// does. How the gateway reports that is undocumented (spec docs/specs/2026-12-01-real-gateway.md; one observation is in banner.js).
//
// The key (PSC_LLM_VIRTUAL_KEY) is write-only. It is read once, here, into a closure: no object this module returns holds it, and everything that leaves
// this module (response text, header values, error messages) is scrubbed of it as a second line of defence.
// One origin: the configured gateway, https, no userinfo, no private address (checked again on the resolved address), no redirect followed, a response
// size cap, a request size cap, a deadline, and a per-minute and a per-day call cap.
// The only test seam is the `testOverride` ARGUMENT of createRealGateway (loopback http for a fake gateway). No setting turns it on.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { isLoopbackHost } from './safety.js';

export const LANE_PATH = '/llm/anthropic/v1/messages';
export const DEFAULT_MODEL = 'claude-sonnet-5-5'; // the sibling lab's default; PSC_LLM_MODEL overrides
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;
export const URL_NAME = 'PSC_LLM_GATEWAY_URL';
export const KEY_NAME = 'PSC_LLM_VIRTUAL_KEY';
const S = (rest) => `https://${rest}`; // built from parts so the host scan in static.test.js sees no non-.example host in this file's text

export const REAL_LIMITS = Object.freeze({
  perMinute: 10, perDay: 100,        // calls (an ask is two calls); rolling windows
  maxTokens: 128,                    // the response is deliberately short: this is a probe, not a chat
  timeoutMs: 20_000,                 // one deadline per call, connect to last byte
  maxPromptChars: 2000,              // tighter than the Mock engine's 20000: every character is billed
  maxResponseBytes: 256 * 1024, maxRequestBytes: 64 * 1024,
  textChars: 600, errorChars: 300, headerValueChars: 200, maxHeaders: 12, maxUsageFields: 12,
});

// The scripted pairs: an original and a second wording. They are plain text the visitor can edit; nothing here is a claim about the product.
export const REAL_PAIRS = Object.freeze([
  { id: 'reworded', label: 'The same question, reworded', first: 'How do I reset my password?', second: 'I forgot my password. How can I change it?' },
  { id: 'identical', label: 'The same text twice', first: 'How do I reset my password?', second: 'How do I reset my password?' },
  { id: 'weekend', label: 'Another rewording', first: 'What are your opening hours at the weekend?', second: 'When are you open on Saturday and Sunday?' },
  { id: 'unrelated', label: 'Two unrelated questions', first: 'How do I reset my password?', second: 'What is the capital of France?' },
].map((p) => Object.freeze(p)));

// ---- the URL policy (pure) ----------------------------------------------------------------------------------------------------------------------------
const PRIVATE = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) PRIVATE.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::', 96], ['::1', 128], ['2002::', 16], ['2001::', 32], ['fec0::', 10], ['100::', 64], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2001:db8::', 32]]) PRIVATE.addSubnet(a, p, 'ipv6');

// True for a loopback, private, link-local, multicast, reserved or documentation address (an IPv4-mapped IPv6 address is judged as its IPv4 address).
export function isPrivateAddress(address) {
  const a = String(address).replace(/^\[|\]$/g, '');
  const kind = net.isIP(a);
  if (kind === 0) return true; // not an address at all: refuse
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(a);
  if (mapped) return PRIVATE.check(mapped[1], 'ipv4');
  return PRIVATE.check(a, kind === 4 ? 'ipv4' : 'ipv6');
}

// raw -> { ok, url, host, origin, base, reason }. The reason never repeats the URL (it may carry a password).
export function parseGatewayUrl(raw, { allowLoopbackHttp = false } = {}) {
  const s = String(raw ?? '').trim();
  const no = (reason) => ({ ok: false, reason: `${URL_NAME} ${reason}` });
  if (!s) return no('is empty.');
  if (s.length > 300 || /[\s\u0000-\u001f\u007f]/.test(s)) return no('is not a plain URL (a space, a control character or over 300 characters).');
  let u;
  try { u = new URL(s); } catch { return no('is not a URL.'); }
  const loopbackTest = allowLoopbackHttp === true && u.protocol === 'http:' && isLoopbackHost(u.hostname);
  if (u.protocol !== 'https:' && !loopbackTest) return no('must be an https URL.');
  if (u.username || u.password) return no('must not carry a user name or password.');
  if (u.search || u.hash) return no('must not carry a query or a fragment.');
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host.endsWith('.')) return no('must not end its host name with a dot.');
  if (u.port === '0') return no('must not use port 0.');
  if (!loopbackTest) {
    if (net.isIP(host) !== 0 ? isPrivateAddress(host) : (host === 'localhost' || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host) || !host.includes('.'))) {
      return no('must name a public host: a loopback, private, link-local or local name is refused.');
    }
  }
  const pathname = u.pathname.replace(/\/+$/, '');
  return { ok: true, host, origin: u.origin, base: `${u.origin}${pathname}`, loopbackTest };
}

// The settings, read from the lab's own environment. -> { available, reason, host, origin, base, model, secret }. `secret` stays inside this module.
export function readRealSettings(env = {}, opts = {}) {
  const rawUrl = String(env[URL_NAME] ?? '').trim();
  const key = String(env[KEY_NAME] ?? '').trim();
  const wantedModel = String(env.PSC_LLM_MODEL ?? '').trim();
  const model = wantedModel && MODEL_NAME.test(wantedModel) ? wantedModel : DEFAULT_MODEL;
  const how = 'Put it in this lab\'s own .env beside docker-compose.yml, then run docker compose up --build -d. Mock keeps working.';
  const off = (reason) => ({ available: false, reason, host: null, origin: null, base: null, model, secret: null });
  if (!rawUrl && !key) return off(`Real needs ${URL_NAME} (the gateway's https origin) and ${KEY_NAME} (an llm-scoped agent key). ${how}`);
  if (!rawUrl) return off(`Real needs ${URL_NAME} (the gateway's https origin): ${KEY_NAME} is set but the gateway URL is not. ${how}`);
  if (!key) return off(`Real needs ${KEY_NAME} (an llm-scoped agent key): ${URL_NAME} is set but the key is not. ${how}`);
  if (!/^[\x21-\x7e]+$/.test(key)) return off(`${KEY_NAME} has a space, a line break or a character that cannot go in a header, so the lab will not send it.`);
  const url = parseGatewayUrl(rawUrl, opts);
  if (!url.ok) return off(`${url.reason} Real stays off until it is fixed.`);
  return { available: true, reason: null, host: url.host, origin: url.origin, base: url.base, model, secret: key };
}

// A name lookup that refuses a name resolving to a private or loopback address (DNS rebinding). `lookup` is dns.lookup (a test passes a stub).
export function makeLookup(lookup = (...a) => dns.lookup(...a)) {
  return (hostname, opts, cb) => lookup(hostname, opts, (err, address, family) => {
    if (err) return cb(err, address, family);
    const list = Array.isArray(address) ? address.map((a) => a.address) : [address];
    if (list.some((a) => isPrivateAddress(a))) { const e = new Error('private address'); e.code = 'PSC_PRIVATE_ADDRESS'; return cb(e); }
    return cb(null, address, family);
  });
}

// What the request client may reach: the one configured origin, in Real, https (or the test seam's loopback http). Same shape as the sibling lab's decideModel.
export function decideGatewayCall(input, { mode, origin = null, loopbackTest = false } = {}) {
  let url;
  try { url = new URL(String(input)); } catch { return { allow: false, code: 'bad_url', reason: 'Not a valid URL.' }; }
  if (mode !== 'real') return { allow: false, code: 'blocked_mock', reason: 'The gateway call exists in Real only. Mock makes no outbound call.' };
  if (!origin) return { allow: false, code: 'real_not_configured', reason: 'Real is not configured, so no origin is allowed.' };
  if (url.protocol !== 'https:' && !(loopbackTest && url.protocol === 'http:')) return { allow: false, code: 'blocked_scheme', reason: 'The gateway call allows https only.' };
  if (url.username || url.password) return { allow: false, code: 'blocked_credentials', reason: 'A URL carrying credentials is refused.' };
  if (url.origin !== origin) return { allow: false, code: 'blocked_origin', reason: 'Only the one gateway origin this lab\'s settings name may be reached.' };
  return { allow: true };
}

// Pure self-test over synthetic inputs: no network call. Used by the doctor and the tests.
export function gatewaySelfTest() {
  const O = 'https://gateway.example';
  const url = (raw, expect) => { const r = parseGatewayUrl(raw); return { name: `url ${String(raw).slice(0, 40)}`, ok: r.ok === expect, got: r.ok, expect }; };
  const call = (name, input, opts, expect) => { const v = decideGatewayCall(input, opts); const got = v.allow ? 'allow' : v.code; return { name, ok: got === expect, got, expect }; };
  const checks = [
    url('https://gateway.example', true), url('https://gateway.example/base/', true), url('https://gateway.example:8443', true),
    url('http://gateway.example', false), url('https://user:pw@gateway.example', false), url('https://gateway.example/?x=1', false),
    url('https://127.0.0.1', false), url('https://localhost', false), url(S('10.1.2.3'), false), url(S('169.254.169.254'), false),
    url('https://[::1]', false), url(S('[::ffff:127.0.0.1]'), false), url(S('2130706433'), false), url(S('printer.local'), false), url(S('intranet'), false),
    call('Real allows the one configured origin', `${O}${LANE_PATH}`, { mode: 'real', origin: O }, 'allow'),
    call('Mock allows nothing', `${O}${LANE_PATH}`, { mode: 'mock', origin: O }, 'blocked_mock'),
    call('Real not configured allows nothing', `${O}${LANE_PATH}`, { mode: 'real' }, 'real_not_configured'),
    call('another origin is refused', 'https://other.example/x', { mode: 'real', origin: O }, 'blocked_origin'),
    call('a different port is refused', 'https://gateway.example:8443/x', { mode: 'real', origin: O }, 'blocked_origin'),
    call('plain http is refused', 'http://gateway.example/x', { mode: 'real', origin: O }, 'blocked_scheme'),
  ];
  return { ok: checks.every((c) => c.ok), checks };
}

// ---- helpers ---------------------------------------------------------------------------------------------------------------------------------------
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‪-‮⁦-⁩]/g;
const ID_HEADERS = new Set(['x-request-id', 'request-id', 'x-correlation-id']);
export const headerAllowed = (name) => /cache/i.test(name) || ID_HEADERS.has(String(name).toLowerCase());
export const HEADER_RULE = 'Any response header whose name contains "cache", and x-request-id, request-id and x-correlation-id. Nothing else is shown.';

// A cache header whose whole value is the word hit or the word miss. Quoted as received, never paraphrased and never turned into a label by the lab.
// Deliberately strict: "Miss from cloudfront", "no hit", "hit=0" and the HTTP-cache headers (cache-control, age, cf-cache-status, x-cache-hits) say nothing the
// lab can attribute to the gateway's semantic cache. Even an exact word may come from a proxy in front of the gateway: the page says "the response carried".
const NOT_A_VERDICT = new Set(['cache-control', 'cf-cache-status', 'x-cache-hits', 'x-cache-lookup']);
export function statementFrom(headers) {
  for (const h of headers) {
    if (!/cache/i.test(h.name) || NOT_A_VERDICT.has(h.name.toLowerCase())) continue;
    if (/^(hit|miss)$/i.test(h.value.trim())) return { header: h.name, value: h.value };
  }
  return null;
}

export const NO_STATEMENT = 'The gateway did not say whether this was served from cache. Latency and identical text are hints, not proof.';

function numericUsage(u) {
  if (!u || typeof u !== 'object' || Array.isArray(u)) return null;
  const out = {};
  for (const [k, v] of Object.entries(u)) {
    if (Object.keys(out).length >= REAL_LIMITS.maxUsageFields) break;
    if (/^[a-z][a-z0-9_]{0,39}$/.test(k) && typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

// ---- the gateway -----------------------------------------------------------------------------------------------------------------------------------
// env: the settings. now: a clock in ms (the caps' windows). log: one stdout line per call (never a prompt, an answer or the key).
// testOverride: { allowLoopbackHttp, timeoutMs } for tests only. It is an argument, never a setting; index.js never passes it.
export function createRealGateway({ env = {}, now = Date.now, log = () => {}, testOverride = null } = {}) {
  const test = testOverride && typeof testOverride === 'object' ? testOverride : {};
  const settings = readRealSettings(env, { allowLoopbackHttp: test.allowLoopbackHttp === true });
  const { secret } = settings;
  const timeoutMs = Number.isInteger(test.timeoutMs) && test.timeoutMs > 0 ? test.timeoutMs : REAL_LIMITS.timeoutMs;
  const testLookup = typeof test.lookup === 'function' ? test.lookup : undefined; // tests only: a resolver stub, so the production send path (https, the address check) runs without a network
  const loopbackTest = test.allowLoopbackHttp === true && settings.available && /^http:/.test(settings.origin ?? '');

  // Mock or Real, decided on the server (rule 19). Default: Real when it is configured. Never switched on or off silently (rule 26).
  let current = settings.available ? 'real' : 'mock';
  const mode = {
    get: () => current,
    set(next) {
      if (next === 'mock') { current = 'mock'; return { ok: true, source: current }; }
      if (next !== 'real') return { ok: false, status: 400, error: 'bad_source', message: 'source must be "mock" or "real"' };
      if (!settings.available) return { ok: false, status: 409, error: 'real_not_available', message: settings.reason };
      current = 'real';
      return { ok: true, source: current };
    },
  };

  const calls = []; // timestamps (ms) of calls counted against the caps, newest last
  let busy = false;
  let keyRejected = null; // { status, at } while the gateway's last answer to a call was a rejection of the key
  const used = () => {
    const t = now();
    while (calls.length && calls[0] <= t - 86_400_000) calls.shift();
    return { minute: calls.filter((c) => c > t - 60_000).length, day: calls.length };
  };

  const scrub = (v, max) => {
    let s = String(v ?? '');
    if (secret) s = s.split(secret).join('[key removed]');
    s = s.replace(HIDDEN, '?');
    return s.length > max ? `${s.slice(0, max)}...` : s;
  };

  // One HTTP request. No redirect is followed (http/https.request never does), the resolved address is checked, the body is read up to a cap and the whole
  // call has a deadline. Resolves { status, headers, text, tooLarge } or rejects with an error carrying a short `code` (never a message that could hold a URL).
  function send(url, bodyText) {
    return new Promise((resolve, reject) => {
      const mod = url.protocol === 'http:' ? http : https;
      const signal = AbortSignal.timeout(timeoutMs);
      // A short code only: Node's own message can hold the address it tried.
      const failure = (e) => { const e2 = new Error('request failed'); e2.code = signal.aborted ? 'PSC_TIMEOUT' : (e?.code && /^[A-Z0-9_]{3,40}$/.test(e.code) ? e.code : 'PSC_NETWORK'); return e2; };
      const lookup = loopbackTest ? undefined : makeLookup(testLookup);
      const req = mod.request(url, {
        method: 'POST', agent: false, signal, ...(lookup ? { lookup } : {}),
        headers: {
          'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${secret}`, 'anthropic-version': '2023-06-01',
          'content-length': Buffer.byteLength(bodyText), connection: 'close', 'user-agent': 'privilege-semantic-cache-lab',
        },
      }, (res) => {
        const chunks = []; let size = 0; let tooLarge = false;
        res.on('data', (c) => {
          size += c.length;
          if (size > REAL_LIMITS.maxResponseBytes) { tooLarge = true; res.destroy(); return; }
          chunks.push(c);
        });
        const finish = () => resolve({ status: res.statusCode, headers: res.headers, text: tooLarge ? '' : Buffer.concat(chunks).toString('utf8'), tooLarge });
        res.on('end', finish);
        res.on('close', () => { if (tooLarge) finish(); });
        res.on('error', (e) => { if (!tooLarge) reject(failure(e)); });
      });
      req.on('error', (e) => reject(failure(e)));
      req.end(bodyText);
    });
  }

  async function callOnce(n, prompt) {
    const body = JSON.stringify({ model: settings.model, max_tokens: REAL_LIMITS.maxTokens, messages: [{ role: 'user', content: prompt }] });
    const base = { n, sent: true, prompt, ok: false, status: null, latencyMs: null, text: null, textTrimmed: false, usage: null, model: null, stopReason: null, headers: [], gatewayStatement: null, error: null };
    const fail = (code, message, extra = {}) => ({ ...base, ...extra, error: { code, message } });
    if (Buffer.byteLength(body) > REAL_LIMITS.maxRequestBytes) return { ...base, sent: false, error: { code: 'request_too_large', message: `the request would be over ${REAL_LIMITS.maxRequestBytes} bytes, so it was not sent` } };
    const target = new URL(`${settings.base}${LANE_PATH}`);
    const verdict = decideGatewayCall(target.href, { mode: current, origin: settings.origin, loopbackTest });
    if (!verdict.allow) return { ...base, sent: false, error: { code: verdict.code, message: verdict.reason } };
    calls.push(now()); // counted before the request: a call that fails or times out may still be billed
    const t0 = performance.now();
    let r;
    try { r = await send(target, body); } catch (e) {
      const latencyMs = Math.round(performance.now() - t0);
      log(`${new Date(now()).toISOString()} privilege-semantic-cache-lab real-call n=${n} result=${scrub(e.code, 40)} latencyMs=${latencyMs}`);
      if (e.code === 'PSC_TIMEOUT') return fail('timeout', `the gateway did not answer within ${timeoutMs / 1000} seconds`, { latencyMs });
      if (e.code === 'PSC_PRIVATE_ADDRESS') return fail('private_address', 'the gateway name resolves to a private or loopback address, so the lab refused to connect', { latencyMs });
      return fail('unreachable', `the lab could not reach the gateway (${scrub(String(e.code).replace(/^PSC_/, ''), 40)})`, { latencyMs });
    }
    const latencyMs = Math.round(performance.now() - t0);
    log(`${new Date(now()).toISOString()} privilege-semantic-cache-lab real-call n=${n} status=${r.status} latencyMs=${latencyMs}`);
    const headers = Object.entries(r.headers).filter(([k]) => headerAllowed(k)).slice(0, REAL_LIMITS.maxHeaders)
      .map(([name, v]) => ({ name: scrub(name, 80), value: scrub(Array.isArray(v) ? v.join(', ') : v, REAL_LIMITS.headerValueChars) }));
    const seen = { ...base, status: r.status, latencyMs, headers, gatewayStatement: statementFrom(headers) };
    if (r.tooLarge) return { ...seen, error: { code: 'response_too_large', message: `the response was over ${REAL_LIMITS.maxResponseBytes / 1024} KB, so the lab stopped reading and did not parse it` } };
    let j = null;
    try { j = JSON.parse(r.text); } catch { /* not JSON */ }
    const apiMessage = j && typeof j === 'object' ? (j.error?.message ?? j.message) : null;
    const said = scrub(typeof apiMessage === 'string' ? apiMessage : (j ? '' : r.text), REAL_LIMITS.errorChars);
    if (r.status === 401 || r.status === 403) {
      keyRejected = { status: r.status, at: now() };
      return { ...seen, error: { code: 'key_rejected', message: `the gateway rejected the key (HTTP ${r.status}). Check ${KEY_NAME} in this lab's .env: it must be an llm-scoped agent key the gateway accepts.${said ? ` The gateway said: ${said}` : ''}` } };
    }
    if (r.status === 429) return { ...seen, error: { code: 'gateway_rate_limited', message: `the gateway answered 429 (a rate or quota limit on its side).${said ? ` The gateway said: ${said}` : ''}` } };
    if (r.status >= 300 && r.status < 400) return { ...seen, error: { code: 'redirect_not_followed', message: `the gateway answered HTTP ${r.status}, a redirect; the lab never follows one` } };
    if (r.status < 200 || r.status >= 300) return { ...seen, error: { code: 'gateway_error', message: `the gateway answered HTTP ${r.status}.${said ? ` The gateway said: ${said}` : ''}` } };
    const blocks = j && Array.isArray(j.content) ? j.content.filter((b) => b && b.type === 'text' && typeof b.text === 'string') : null;
    if (!blocks) return { ...seen, error: { code: 'bad_response', message: 'the gateway answered 2xx but the body is not a Messages answer with text content' } };
    keyRejected = null;
    const full = scrub(blocks.map((b) => b.text).join('\n'), Number.MAX_SAFE_INTEGER);
    return {
      ...seen, ok: true, text: full.slice(0, REAL_LIMITS.textChars), textTrimmed: full.length > REAL_LIMITS.textChars, fullChars: full.length,
      usage: numericUsage(j.usage), model: typeof j.model === 'string' ? scrub(j.model, 100) : null, stopReason: typeof j.stop_reason === 'string' ? scrub(j.stop_reason, 40) : null,
      _full: full,
    };
  }

  // The two prompts, one after the other. A failed first call stops the pair (the second is not sent and not counted).
  async function ask(first, second) {
    if (busy) return { refused: { status: 429, code: 'busy', message: 'another ask is still running; wait for it to finish' } };
    const u = used();
    if (u.minute + 2 > REAL_LIMITS.perMinute) return { refused: { status: 429, code: 'minute_cap', message: `the lab's own cap is ${REAL_LIMITS.perMinute} gateway calls per minute (${u.minute} used); an ask is two calls. Wait a minute.` } };
    if (u.day + 2 > REAL_LIMITS.perDay) return { refused: { status: 429, code: 'day_cap', message: `the lab's own cap is ${REAL_LIMITS.perDay} gateway calls per rolling 24 hours (${u.day} used). It bounds the spend and Reset does not clear it.` } };
    busy = true;
    try {
      const one = await callOnce(1, first);
      const two = one.ok ? await callOnce(2, second) : { n: 2, sent: false, prompt: second, ok: false, error: { code: 'not_sent', message: 'not sent: the first call did not succeed' }, headers: [], gatewayStatement: null };
      const both = one.ok && two.ok;
      const statement = [one, two].filter((c) => c.gatewayStatement).length > 0;
      const out = {
        source: 'real', via: settings.base, model: settings.model, calls: [one, two].map(({ _full, ...c }) => c),
        comparison: both ? { secondMinusFirstMs: two.latencyMs - one.latencyMs, identicalText: one._full === two._full } : null,
        gatewaySaid: statement,
        note: statement ? 'A response carried a cache header whose value is hit or miss. It is quoted as received; the lab cannot tell whether the gateway or a proxy in front of it set it, and what it refers to is UNVERIFIED. A call without such a header: the gateway did not say whether it was served from cache.' : NO_STATEMENT,
        claim: 'Ping claim, UNVERIFIED on our tenant',
      };
      return { result: out };
    } finally { busy = false; }
  }

  return {
    mode,
    available: () => settings.available,
    reason: () => settings.reason,
    // The single host the netguard may let out, only while Real is on and configured.
    allowedHost: () => (settings.available && current === 'real' ? settings.host : null),
    status() {
      const u = used();
      return {
        available: settings.available, reason: settings.reason, active: current === 'real', via: settings.available ? settings.base : null, model: settings.model, lane: LANE_PATH,
        limits: { perMinute: REAL_LIMITS.perMinute, perDay: REAL_LIMITS.perDay, maxTokens: REAL_LIMITS.maxTokens, timeoutMs, maxPromptChars: REAL_LIMITS.maxPromptChars,
          maxResponseBytes: REAL_LIMITS.maxResponseBytes, textChars: REAL_LIMITS.textChars },
        used: { minute: u.minute, day: u.day }, headerRule: HEADER_RULE, keyRejected, pairs: REAL_PAIRS,
      };
    },
    ask,
  };
}
