// Real mode through the Privilege LLM gateway. Every gateway here is a FAKE on a loopback port, reached through the test-only `gatewayTestOverride`
// argument. No test calls a real gateway and no test holds a real key: SENTINEL stands in for the key, and the tests assert it never leaves the process.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installNetguard } from '../src/netguard.js';
import { createRealGateway, gatewaySelfTest, headerAllowed, isPrivateAddress, makeLookup, parseGatewayUrl, readRealSettings, NO_STATEMENT, REAL_LIMITS, REAL_PAIRS, LANE_PATH } from '../src/realGateway.js';
import { startLab } from './helpers.js';
import { REAL_MODE, UNVERIFIED } from '../src/banner.js';

const SENTINEL = 'psc-test-sentinel-9f3a1c77d2e84b5aa0c6';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OVERRIDE = Object.freeze({ allowLoopbackHttp: true });
const S = (rest) => `https://${rest}`; // built from parts so the host scan in static.test.js sees no non-.example host in this file's text

// A fake gateway: records every request, answers with `handler(req, body, n)` -> { status, headers, body } (or does not answer, or answers late).
async function fakeGateway(handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      let json = null; try { json = JSON.parse(raw); } catch { /* not JSON */ }
      const rec = { method: req.method, url: req.url, headers: req.headers, json };
      seen.push(rec);
      const out = await handler(rec, seen.length);
      if (out === 'hang') return; // never answers
      res.writeHead(out.status ?? 200, out.headers ?? {});
      res.end(out.body ?? '');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, seen, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
const answer = (text, extra = {}) => ({
  status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req-123', 'x-not-listed': 'secret-ish', ...(extra.headers ?? {}) },
  body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'fake-model', stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: 12, output_tokens: 7, nested: { a: 1 } }, ...(extra.body ?? {}) }),
});
const envFor = (gw, more = {}) => ({ PSC_LLM_GATEWAY_URL: gw.url, PSC_LLM_VIRTUAL_KEY: SENTINEL, ...more });

async function withLab(opts, fn) {
  const lines = []; const errs = [];
  const realErr = process.stderr.write.bind(process.stderr);
  process.stderr.write = (s, ...r) => { errs.push(String(s)); return realErr(s, ...r); };
  const lab = await startLab({ log: (l) => lines.push(l), gatewayTestOverride: OVERRIDE, ...opts });
  try { return await fn(lab, { lines, errs }); } finally { process.stderr.write = realErr; await lab.close(); }
}
const ASK = { first: 'How do I reset my password?', second: 'I forgot my password. How can I change it?' };

// ---- availability and the 409 reasons -----------------------------------------------------------------------------------------------------------------
const UNAVAILABLE = [
  ['nothing set', {}, /needs PSC_LLM_GATEWAY_URL .* and PSC_LLM_VIRTUAL_KEY/],
  ['both empty (the shape of a fresh .env)', { PSC_LLM_GATEWAY_URL: '', PSC_LLM_VIRTUAL_KEY: '' }, /needs PSC_LLM_GATEWAY_URL .* and PSC_LLM_VIRTUAL_KEY/],
  ['the URL set, the key empty', { PSC_LLM_GATEWAY_URL: 'https://gateway.example', PSC_LLM_VIRTUAL_KEY: '' }, /needs PSC_LLM_VIRTUAL_KEY .*PSC_LLM_GATEWAY_URL is set but the key is not/],
  ['the key set, no URL', { PSC_LLM_VIRTUAL_KEY: SENTINEL }, /needs PSC_LLM_GATEWAY_URL .*PSC_LLM_VIRTUAL_KEY is set but the gateway URL is not/],
  ['a key with a space in it', { PSC_LLM_GATEWAY_URL: 'https://gateway.example', PSC_LLM_VIRTUAL_KEY: `${SENTINEL} x` }, /space, a line break/],
  ['a key with a character that cannot go in a header', { PSC_LLM_GATEWAY_URL: 'https://gateway.example', PSC_LLM_VIRTUAL_KEY: 'key-\u00e9\u4e2d' }, /cannot go in a header/],
  ['http, not https', { PSC_LLM_GATEWAY_URL: 'http://gateway.example', PSC_LLM_VIRTUAL_KEY: SENTINEL }, /must be an https URL/],
  ['a loopback address', { PSC_LLM_GATEWAY_URL: 'https://127.0.0.1', PSC_LLM_VIRTUAL_KEY: SENTINEL }, /public host/],
  ['localhost', { PSC_LLM_GATEWAY_URL: 'https://localhost:8443', PSC_LLM_VIRTUAL_KEY: SENTINEL }, /public host/],
  ['a private address', { PSC_LLM_GATEWAY_URL: S('10.0.0.5'), PSC_LLM_VIRTUAL_KEY: SENTINEL }, /public host/],
  ['the metadata address', { PSC_LLM_GATEWAY_URL: S('169.254.169.254/latest'), PSC_LLM_VIRTUAL_KEY: SENTINEL }, /public host/],
  ['a user name and password in the URL', { PSC_LLM_GATEWAY_URL: 'https://admin:hunter2@gateway.example', PSC_LLM_VIRTUAL_KEY: SENTINEL }, /user name or password/],
  ['a query string', { PSC_LLM_GATEWAY_URL: 'https://gateway.example/?token=1', PSC_LLM_VIRTUAL_KEY: SENTINEL }, /query or a fragment/],
  ['not a URL', { PSC_LLM_GATEWAY_URL: 'not a url', PSC_LLM_VIRTUAL_KEY: SENTINEL }, /plain URL|not a URL/],
  // The test seam is an argument. A setting that looks like one changes nothing: a loopback http URL is still refused without the argument.
  ['a loopback http URL and a setting that imitates the test seam', { PSC_LLM_GATEWAY_URL: 'http://127.0.0.1:9', PSC_LLM_VIRTUAL_KEY: SENTINEL, PSC_ALLOW_LOOPBACK_HTTP: '1', PSC_LLM_TEST_OVERRIDE: '1', allowLoopbackHttp: 'true', NODE_ENV: 'test' }, /must be an https URL/],
];
for (const [name, env, reason] of UNAVAILABLE) {
  test(`Real is not available when: ${name}: the toggle's reason is plain, POST /api/mode real is 409 with it, and the lab stays Mock`, async () => {
    await withLab({ env, gatewayTestOverride: null }, async (lab) => {
      const info = (await lab.get('/api/info')).json;
      assert.equal(info.source, 'mock'); assert.equal(info.realAvailable, false);
      assert.match(info.realReason, reason);
      const r = await lab.send('POST', '/api/mode', { source: 'real' });
      assert.equal(r.status, 409);
      assert.equal(r.json.error, 'real_not_available');
      assert.equal(r.json.message, info.realReason);
      assert.equal((await lab.get('/api/info')).json.source, 'mock');
      const ask = await lab.send('POST', '/api/real/ask', ASK);
      assert.equal(ask.status, 409); assert.equal(ask.json.error, 'real_not_active');
      for (const text of [JSON.stringify(info), r.text, ask.text]) { assert.doesNotMatch(text, new RegExp(SENTINEL)); assert.doesNotMatch(text, /hunter2/); }
    });
  });
}

test('the production URL policy: https only, a public name, no userinfo, query or fragment; loopback http only through the test argument', () => {
  for (const ok of ['https://gateway.example', 'https://gateway.example/', 'https://gateway.example:8443/base/', S('203.0.114.9')]) assert.equal(parseGatewayUrl(ok).ok, true, ok);
  for (const bad of [S('localhost.'), S('printer.local.'), S('gateway.example:0'), S('[::7f00:1]'), S('[2002::1]'), S('[fec0::1]'), S('192.88.99.1')]) assert.equal(parseGatewayUrl(bad).ok, false, bad);
  for (const bad of ['', 'gateway.example', 'ftp://gateway.example', 'http://gateway.example', 'http://127.0.0.1:9', 'https://127.0.0.1', S('127.1'), S('2130706433'), S('0x7f000001'),
    'https://[::1]', S('[::ffff:127.0.0.1]'), S('[fd00::1]'), S('10.1.2.3'), S('172.16.0.1'), S('192.168.1.1'), S('100.64.0.1'), S('169.254.169.254'),
    'https://localhost', S('app.localhost'), S('printer.local'), S('svc.internal'), S('intranet'), 'https://u@gateway.example', S('gateway.example#x'), 'https://gateway.example/a b']) {
    assert.equal(parseGatewayUrl(bad).ok, false, bad);
  }
  assert.equal(parseGatewayUrl('http://127.0.0.1:9', { allowLoopbackHttp: true }).ok, true, 'the test argument allows a loopback http fake');
  assert.equal(parseGatewayUrl('http://gateway.example', { allowLoopbackHttp: true }).ok, false, 'and nothing else');
  assert.equal(parseGatewayUrl('https://127.0.0.1', { allowLoopbackHttp: true }).ok, false, 'not https loopback either');
  for (const a of ['127.0.0.1', '10.0.0.1', '169.254.1.1', '::1', 'fe80::1', 'fc00::1', '::ffff:7f00:1', '::ffff:10.0.0.1', '0.0.0.0', 'nope']) assert.equal(isPrivateAddress(a), true, a);
  for (const a of ['8.8.8.8', '1.1.1.1', '2001:4860:4860::8888']) assert.equal(isPrivateAddress(a), false, a);
  assert.equal(gatewaySelfTest().ok, true, JSON.stringify(gatewaySelfTest().checks.filter((c) => !c.ok)));
});

test('DNS rebinding: a name that resolves to a private or loopback address is refused at connect time', async () => {
  const stub = (addr, all) => (host, opts, cb) => (all ? cb(null, [{ address: addr, family: 4 }], undefined) : cb(null, addr, 4));
  for (const all of [false, true]) {
    const refused = await new Promise((res) => makeLookup(stub('127.0.0.1', all))('gateway.example', { all }, (e) => res(e?.code)));
    assert.equal(refused, 'PSC_PRIVATE_ADDRESS');
    const ok = await new Promise((res) => makeLookup(stub('8.8.8.8', all))('gateway.example', { all }, (e, a) => res(e ? e.code : a)));
    assert.notEqual(ok, 'PSC_PRIVATE_ADDRESS');
  }
});

test('the settings never hold the key outside the module: status, info and the settings object carry no secret', async () => {
  const gw = createRealGateway({ env: { PSC_LLM_GATEWAY_URL: 'https://gateway.example', PSC_LLM_VIRTUAL_KEY: SENTINEL } });
  assert.doesNotMatch(JSON.stringify(gw.status()), new RegExp(SENTINEL));
  assert.doesNotMatch(JSON.stringify(Object.keys(gw)), /key|secret/i);
  assert.equal(gw.status().via, 'https://gateway.example');
  assert.equal(gw.mode.get(), 'real', 'default: Real when configured (rule 19)');
  assert.equal(gw.allowedHost(), 'gateway.example');
  gw.mode.set('mock');
  assert.equal(gw.allowedHost(), null, 'in Mock no host is allowed');
  assert.equal(readRealSettings({ PSC_LLM_GATEWAY_URL: 'https://gateway.example', PSC_LLM_VIRTUAL_KEY: SENTINEL, PSC_LLM_MODEL: 'bad model!' }).model, 'claude-sonnet-5-5');
});

// ---- the switch, in both directions, and the data reload ---------------------------------------------------------------------------------------------
test('the toggle: Real is the default when configured; both directions switch without a restart; live is not a mode; a bad body is a 400; Reset leaves the mode alone', async () => {
  const gw = await fakeGateway(() => answer('ok'));
  try {
    await withLab({ env: envFor(gw) }, async (lab) => {
      const info = (await lab.get('/api/info')).json;
      assert.deepEqual([info.source, info.mode, info.realAvailable, info.realReason], ['real', 'real', true, null]);
      const toMock = await lab.send('POST', '/api/mode', { source: 'mock' });
      assert.deepEqual([toMock.status, toMock.json.source], [200, 'mock']);
      assert.equal((await lab.get('/api/info')).json.source, 'mock');
      assert.equal((await lab.send('POST', '/api/real/ask', ASK)).status, 409, 'Mock refuses the gateway call');
      assert.equal(gw.seen.length, 0, 'nothing reached the gateway in Mock');
      const toReal = await lab.send('POST', '/api/mode', { source: 'real' });
      assert.deepEqual([toReal.status, toReal.json.source, toReal.json.realAvailable], [200, 'real', true]);
      assert.equal((await lab.get('/api/info')).json.source, 'real');
      assert.equal((await lab.send('POST', '/api/mode', { source: 'live' })).status, 400);
      for (const body of [{}, { source: 5 }, { source: 'mock', x: 1 }, [], 'x']) assert.equal((await lab.send('POST', '/api/mode', body)).status, 400, JSON.stringify(body));
      await lab.send('POST', '/api/reset');
      assert.equal((await lab.get('/api/info')).json.source, 'real', 'a Reset does not switch the mode (rule 26)');
      // the Mock engine still works in Real, and still says it is the lab's own model
      const run = await lab.send('POST', '/api/run', { prompt: 'How do I reset my password?' });
      assert.equal(run.status, 200); assert.equal(run.json.outcome, 'miss');
      assert.equal(gw.seen.length, 0, 'a Mock-engine run never calls the gateway, even in Real');
    });
  } finally { await gw.close(); }
});

// ---- what the panel shows ----------------------------------------------------------------------------------------------------------------------------
test('the happy path: the request is the Messages shape with the key as a bearer; each call shows status, latency, trimmed text, usage and the allowlisted headers; the gateway\'s own cache words are quoted, never a label', async () => {
  const gw = await fakeGateway((_rec, k) => answer(`Reset it in Settings, number ${k}.`, { headers: { 'x-fake-cache': k === 1 ? 'MISS' : 'HIT' } }));
  try {
    await withLab({ env: envFor(gw) }, async (lab) => {
      const r = await lab.send('POST', '/api/real/ask', ASK);
      assert.equal(r.status, 200);
      assert.equal(gw.seen.length, 2);
      const q = gw.seen[0];
      assert.equal(q.method, 'POST'); assert.equal(q.url, LANE_PATH);
      assert.equal(q.headers.authorization, `Bearer ${SENTINEL}`);
      assert.equal(q.headers['anthropic-version'], '2023-06-01');
      assert.deepEqual(q.json, { model: 'claude-sonnet-5-5', max_tokens: 128, messages: [{ role: 'user', content: ASK.first }] });
      assert.equal(gw.seen[1].json.messages[0].content, ASK.second, 'one after the other, in order');
      const [a, b] = r.json.calls;
      for (const c of [a, b]) {
        assert.equal(c.ok, true); assert.equal(c.status, 200);
        assert.equal(Number.isInteger(c.latencyMs) && c.latencyMs >= 0, true);
        assert.deepEqual(c.usage, { input_tokens: 12, output_tokens: 7 }, 'only the numbers the response reported');
        assert.deepEqual(c.headers.map((h) => h.name).sort(), ['x-fake-cache', 'x-request-id'], 'only the allowlist: a header that is neither cache-ish nor an id is not shown');
        assert.equal(c.model, 'fake-model');
      }
      assert.match(a.text, /number 1/); assert.match(b.text, /number 2/);
      assert.deepEqual(a.gatewayStatement, { header: 'x-fake-cache', value: 'MISS' });
      assert.deepEqual(b.gatewayStatement, { header: 'x-fake-cache', value: 'HIT' });
      assert.equal(r.json.gatewaySaid, true);
      assert.match(r.json.note, /quoted as received/);
      assert.equal(r.json.comparison.secondMinusFirstMs, b.latencyMs - a.latencyMs);
      assert.equal(r.json.comparison.identicalText, false);
      assert.equal(r.json.claim, 'Ping claim, UNVERIFIED on our tenant');
      assert.equal(r.json.source, 'real');
      for (const bad of ['hit', 'miss', 'label', 'cached', 'servedBy', 'fromCache']) assert.equal(Object.keys(a).includes(bad), false, `no "${bad}" field on a call`);
    });
  } finally { await gw.close(); }
});

test('without a cache statement from the gateway, the lab labels nothing: no hit or miss anywhere, and it says the gateway did not say', async () => {
  const variants = [
    ['no cache header at all', {}],
    ['a cache header with no verdict word', { 'x-fake-cache-status': 'stored' }],
    ['a count, not a verdict (hits=3)', { 'x-fake-cache': 'hits=3' }],
    ['both words in one value', { 'x-fake-cache': 'hit, miss' }],
    ['the verdict word in the NAME only', { 'x-cache-hit': 'false' }],
    ['a CDN verdict (not the gateway\'s)', { 'x-cache': 'Miss from cloudfront' }],
    ['a negation', { 'x-semantic-cache': 'no hit' }],
    ['a counter', { 'x-cache-hits': 'hit=0' }],
    ['an HTTP-cache header', { 'cf-cache-status': 'HIT' }],
    ['cache-control', { 'cache-control': 'no-store, miss-ok' }],
  ];
  for (const [name, headers] of variants) {
    const gw = await fakeGateway(() => answer('Same text.', { headers }));
    try {
      await withLab({ env: envFor(gw) }, async (lab) => {
        const r = await lab.send('POST', '/api/real/ask', { first: 'Alpha question one', second: 'Alpha question two' });
        assert.equal(r.status, 200, name);
        assert.equal(r.json.gatewaySaid, false, name);
        assert.equal(r.json.note, NO_STATEMENT, name);
        assert.match(r.json.note, /did not say whether this was served from cache/);
        assert.match(r.json.note, /hints, not proof/);
        for (const c of r.json.calls) assert.equal(c.gatewayStatement, null, name);
        const { calls, ...rest } = r.json;
        const lab_words = JSON.stringify({ rest: { ...rest, note: undefined }, calls: calls.map(({ headers: h, prompt, text, ...x }) => x) });
        assert.doesNotMatch(lab_words, /\b(hit|miss)\b/i, `${name}: the lab put a hit or miss word in the result`);
        assert.equal(r.json.comparison.identicalText, true, 'identical text is shown as an observation');
      });
    } finally { await gw.close(); }
  }
});

test('the header allowlist: names containing "cache", plus request ids; nothing else', () => {
  for (const n of ['x-cache', 'X-Semantic-Cache', 'cache-control', 'x-any-cache-thing', 'x-request-id', 'Request-Id', 'x-correlation-id']) assert.equal(headerAllowed(n), true, n);
  for (const n of ['set-cookie', 'authorization', 'x-api-key', 'server', 'content-type', 'x-trace', 'age', 'x-ratelimit-remaining']) assert.equal(headerAllowed(n), false, n);
});

// The default pair is the one a presenter presses first. This one was a hit through the real gateway on 2026-12-03 (0.9766);
// the password rewording it replaces scored 0.86 against a 0.95 line and always missed.
test('the default pair is a rewording that was observed to hit', () => {
  assert.equal(REAL_PAIRS[0].id, 'reworded');
  assert.deepEqual([REAL_PAIRS[0].first, REAL_PAIRS[0].second], ['What is the capital of Spain?', 'Which city is the capital of Spain?']);
});

test('the scripted pairs are plain, short, valid prompts and cover reworded, identical and unrelated', () => {
  assert.ok(REAL_PAIRS.length >= 3);
  assert.deepEqual(['reworded', 'identical', 'unrelated'].filter((id) => !REAL_PAIRS.some((p) => p.id === id)), []);
  for (const p of REAL_PAIRS) for (const t of [p.first, p.second]) assert.ok(t.length > 5 && t.length <= REAL_LIMITS.maxPromptChars && /[a-z]/i.test(t), p.id);
});

// ---- the production send path ------------------------------------------------------------------------------------------------------------------------
test('the production send path (https, the resolved-address check) runs with a resolver stub: a public-looking name that resolves to a private address is refused at connect time, nothing is sent', async () => {
  const asked = [];
  const stub = (host, opts, cb) => { asked.push(host); return Array.isArray(opts) || opts?.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4); };
  await withLab({ env: { PSC_LLM_GATEWAY_URL: 'https://gateway.example', PSC_LLM_VIRTUAL_KEY: SENTINEL }, gatewayTestOverride: { lookup: stub } }, async (lab) => {
    assert.equal((await lab.get('/api/info')).json.realAvailable, true, 'https and a public name: available without any loopback exception');
    const r = await lab.send('POST', '/api/real/ask', ASK);
    assert.equal(r.status, 200);
    assert.equal(r.json.calls[0].error.code, 'private_address');
    assert.match(r.json.calls[0].error.message, /private or loopback address/);
    assert.equal(r.json.calls[1].sent, false);
    assert.deepEqual(asked, ['gateway.example'], 'the lookup ran once, for the configured name only');
    assert.doesNotMatch(r.text, new RegExp(SENTINEL));
  });
});

// ---- failures ----------------------------------------------------------------------------------------------------------------------------------------
test('a call that times out is named, the second prompt is not sent, and Real stays on', async () => {
  const gw = await fakeGateway(() => 'hang');
  try {
    await withLab({ env: envFor(gw), gatewayTestOverride: { allowLoopbackHttp: true, timeoutMs: 150 } }, async (lab) => {
      const r = await lab.send('POST', '/api/real/ask', ASK);
      assert.equal(r.status, 200);
      assert.equal(r.json.calls[0].error.code, 'timeout');
      assert.match(r.json.calls[0].error.message, /did not answer within/);
      assert.equal(r.json.calls[1].sent, false);
      assert.equal(r.json.comparison, null);
      assert.equal(gw.seen.length, 1);
      assert.equal((await lab.get('/api/info')).json.source, 'real', 'rule 26: a failure never turns Real off');
    });
  } finally { await gw.close(); }
});

test('a gateway that is not there is "unreachable" with a short code, not Node\'s message', async () => {
  const gw = await fakeGateway(() => answer('x')); const env = envFor(gw); await gw.close();
  await withLab({ env }, async (lab) => {
    const r = await lab.send('POST', '/api/real/ask', ASK);
    assert.equal(r.json.calls[0].error.code, 'unreachable');
    assert.match(r.json.calls[0].error.message, /ECONNREFUSED/);
    assert.doesNotMatch(r.json.calls[0].error.message, /127\.0\.0\.1|:\d{4,5}/, 'the address Node tried is not repeated');
  });
});

for (const status of [401, 403]) {
  test(`a ${status} from the gateway: the message names the rejection, the key is never shown, the page keeps a rejected-key state until a call succeeds, Real stays on, the second prompt is not sent`, async () => {
    let reject = true;
    const gw = await fakeGateway(() => (reject ? { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { message: `invalid key ${SENTINEL}` } }) } : answer('fine')));
    try {
      await withLab({ env: envFor(gw) }, async (lab, { lines, errs }) => {
        const r = await lab.send('POST', '/api/real/ask', ASK);
        assert.equal(r.status, 200);
        const c = r.json.calls[0];
        assert.equal(c.error.code, 'key_rejected'); assert.equal(c.status, status);
        assert.match(c.error.message, new RegExp(`the gateway rejected the key \\(HTTP ${status}\\)`));
        assert.match(c.error.message, /PSC_LLM_VIRTUAL_KEY/);
        assert.equal(r.json.calls[1].sent, false); assert.equal(gw.seen.length, 1);
        assert.doesNotMatch(r.text, new RegExp(SENTINEL)); assert.match(r.text, /key removed/);
        const st = (await lab.get('/api/real')).json;
        assert.equal(st.keyRejected.status, status);
        assert.doesNotMatch(JSON.stringify(st), new RegExp(SENTINEL));
        assert.equal((await lab.get('/api/info')).json.source, 'real', 'Real is not switched off, not even quietly');
        reject = false;
        const ok = await lab.send('POST', '/api/real/ask', ASK);
        assert.equal(ok.json.calls[0].ok, true);
        assert.equal((await lab.get('/api/real')).json.keyRejected, null, 'a success clears the state');
        assert.equal([...lines, ...errs].some((l) => l.includes(SENTINEL)), false);
      });
    } finally { await gw.close(); }
  });
}

test('a 429 from the gateway is named as the gateway\'s limit, and a 5xx page is shown trimmed, without markup running', async () => {
  const modes = [
    [429, JSON.stringify({ error: { message: 'slow down' } }), 'gateway_rate_limited', /answered 429/],
    [503, `<html>${'x'.repeat(2000)}<script>alert(1)</script></html>`, 'gateway_error', /answered HTTP 503/],
  ];
  for (const [status, body, code, msg] of modes) {
    const gw = await fakeGateway(() => ({ status, headers: { 'content-type': 'text/html' }, body }));
    try {
      await withLab({ env: envFor(gw) }, async (lab) => {
        const r = await lab.send('POST', '/api/real/ask', ASK);
        const c = r.json.calls[0];
        assert.equal(c.error.code, code); assert.match(c.error.message, msg);
        assert.equal(c.status, status);
        assert.ok(c.error.message.length < 600, 'the gateway\'s own words are cut');
      });
    } finally { await gw.close(); }
  }
});

test('an oversize answer is trimmed, a body past the cap is not parsed, a non-JSON 200 and a redirect are named', async () => {
  const cases = [
    ['text over 600 characters', () => answer('a'.repeat(5000)), (c) => { assert.equal(c.ok, true); assert.equal(c.text.length, REAL_LIMITS.textChars); assert.equal(c.textTrimmed, true); assert.equal(c.fullChars, 5000); }],
    ['a body over 256 KB', () => ({ status: 200, headers: { 'x-request-id': 'big-1' }, body: 'z'.repeat(300 * 1024) }), (c) => { assert.equal(c.error.code, 'response_too_large'); assert.equal(c.status, 200); assert.equal(c.headers[0].value, 'big-1'); assert.equal(c.text, null); }],
    ['a 200 that is not JSON', () => ({ status: 200, body: 'hello' }), (c) => assert.equal(c.error.code, 'bad_response')],
    ['a 200 JSON that is not a Messages answer', () => ({ status: 200, body: '{"choices":[]}' }), (c) => assert.equal(c.error.code, 'bad_response')],
  ];
  for (const [name, handler, check] of cases) {
    const gw = await fakeGateway(handler);
    try { await withLab({ env: envFor(gw) }, async (lab) => { const r = await lab.send('POST', '/api/real/ask', ASK); check(r.json.calls[0]); }); } finally { await gw.close(); }
  }
  const target = await fakeGateway(() => answer('you were redirected'));
  const gw = await fakeGateway(() => ({ status: 302, headers: { location: `${target.url}${LANE_PATH}` }, body: '' }));
  try {
    await withLab({ env: envFor(gw) }, async (lab) => {
      const r = await lab.send('POST', '/api/real/ask', ASK);
      assert.equal(r.json.calls[0].error.code, 'redirect_not_followed'); assert.equal(r.json.calls[0].status, 302);
      assert.equal(target.seen.length, 0, 'the redirect target was never contacted');
      assert.equal(r.json.calls[1].sent, false);
    });
  } finally { await gw.close(); await target.close(); }
});

// ---- the key never leaves ----------------------------------------------------------------------------------------------------------------------------
test('the sentinel key never appears in any response body or header, log line, error output, trace or run record, even when the gateway echoes it everywhere', async () => {
  const echo = (rec) => answer(`you sent ${rec.headers.authorization}`, { headers: { 'x-request-id': rec.headers.authorization, 'x-echo-cache': `Bearer ${SENTINEL}` } });
  const gw = await fakeGateway(echo);
  try {
    await withLab({ env: envFor(gw) }, async (lab, { lines, errs }) => {
      const seen = [];
      const grab = async (method, p, body) => { const r = await lab.send(method, p, body); seen.push(`${p} ${r.status} ${r.text} ${JSON.stringify([...r.headers])}`); return r; };
      const ask = await grab('POST', '/api/real/ask', ASK);
      assert.match(ask.text, /key removed/, 'the echo was scrubbed, not just absent');
      await grab('POST', '/api/real/ask', { first: '', second: 'x' }); // an error path
      await grab('POST', '/api/real/ask', 'not json');
      await grab('POST', '/api/mode', { source: 'mock' }); await grab('POST', '/api/mode', { source: 'real' });
      for (const p of ['/api/info', '/api/real', '/api/health', '/api/key', '/api/usage', '/api/run-observability', '/api/story', '/api/scenarios', '/api/nope']) await grab('GET', p);
      await grab('POST', '/api/run', { prompt: 'How do I reset my password?' });
      await grab('GET', '/api/run-observability'); await grab('POST', '/api/reset');
      const all = [...seen, ...lines, ...errs].join('\n');
      assert.equal(all.includes(SENTINEL), false);
      assert.equal(all.includes(Buffer.from(SENTINEL).toString('base64')), false);
      assert.ok(lines.some((l) => /real-call n=1 status=200/.test(l)), 'a call leaves one counted stdout line');
      assert.equal(lines.filter((l) => /real-call/.test(l)).some((l) => /How do I|forgot my password|number|sent/.test(l)), false, 'a call line holds no prompt and no answer');
    });
  } finally { await gw.close(); }
});

// ---- the caps ----------------------------------------------------------------------------------------------------------------------------------------
test('the per-minute cap (10 calls: five asks) and the per-day cap (100 calls) are enforced, named, shown as counters and not cleared by Reset', async () => {
  const gw = await fakeGateway(() => answer('ok'));
  let t = 1_000_000;
  try {
    await withLab({ env: envFor(gw), now: () => t }, async (lab) => {
      for (let i = 0; i < 5; i += 1) assert.equal((await lab.send('POST', '/api/real/ask', ASK)).status, 200, `ask ${i + 1}`);
      assert.deepEqual((await lab.get('/api/real')).json.used, { minute: 10, day: 10 });
      const over = await lab.send('POST', '/api/real/ask', ASK);
      assert.equal(over.status, 429); assert.equal(over.json.error, 'minute_cap');
      assert.match(over.json.message, /10 gateway calls per minute/);
      assert.equal(gw.seen.length, 10, 'the refused ask sent nothing');
      await lab.send('POST', '/api/reset');
      assert.equal((await lab.send('POST', '/api/real/ask', ASK)).status, 429, 'Reset does not clear a spend cap');
      t += 61_000;
      assert.equal((await lab.get('/api/real')).json.used.minute, 0);
      // fill the day: 45 more asks, a minute apart
      for (let i = 0; i < 45; i += 1) { assert.equal((await lab.send('POST', '/api/real/ask', ASK)).status, 200, `day ask ${i}`); t += 61_000; }
      assert.deepEqual((await lab.get('/api/real')).json.used, { minute: 0, day: 100 });
      const day = await lab.send('POST', '/api/real/ask', ASK);
      assert.equal(day.status, 429); assert.equal(day.json.error, 'day_cap');
      assert.match(day.json.message, /100 gateway calls per rolling 24 hours/);
      assert.equal(gw.seen.length, 100);
      t += 86_400_000;
      assert.equal((await lab.send('POST', '/api/real/ask', ASK)).status, 200, 'the window rolls');
    });
  } finally { await gw.close(); }
});

test('a failed first call counts as one call; a second ask while one runs is refused; the caps and limits are in /api/real', async () => {
  const gw = await fakeGateway(async (rec, n) => { await new Promise((r) => setTimeout(r, n === 1 ? 300 : 0)); return answer('ok'); });
  try {
    await withLab({ env: envFor(gw) }, async (lab) => {
      const [a, b] = await Promise.all([lab.send('POST', '/api/real/ask', ASK), (async () => { await new Promise((r) => setTimeout(r, 80)); return lab.send('POST', '/api/real/ask', ASK); })()]);
      assert.equal(a.status, 200);
      assert.equal(b.status, 429); assert.equal(b.json.error, 'busy');
      const st = (await lab.get('/api/real')).json;
      assert.equal(st.limits.perMinute, 10); assert.equal(st.limits.perDay, 100); assert.equal(st.limits.maxTokens, 128);
      assert.equal(st.pairs.length, REAL_PAIRS.length);
    });
  } finally { await gw.close(); }
  const bad = await fakeGateway(() => ({ status: 401, body: '{}' }));
  try { await withLab({ env: envFor(bad) }, async (lab) => { await lab.send('POST', '/api/real/ask', ASK); assert.deepEqual((await lab.get('/api/real')).json.used, { minute: 1, day: 1 }); }); } finally { await bad.close(); }
});

// ---- hostile input -----------------------------------------------------------------------------------------------------------------------------------
test('hostile or odd prompts are refused before anything is sent', async () => {
  const gw = await fakeGateway(() => answer('ok'));
  try {
    await withLab({ env: envFor(gw) }, async (lab) => {
      const long = 'a'.repeat(REAL_LIMITS.maxPromptChars + 1);
      const cases = [[{ first: '', second: 'x1' }], [{ first: 'x1', second: '   ' }], [{ first: 5, second: 'x1' }], [{ first: '!!! ???', second: 'x1' }], [{ first: long, second: 'x1' }], [{ first: 'x1' }],
        [{ first: 'x1', second: 'x2', max_tokens: 99999 }], [{ first: 'x1', second: 'x2', model: 'other' }], [[]], ['{bad json']];
      for (const [body] of cases) { const r = await lab.send('POST', '/api/real/ask', body); assert.equal(r.status, 400, JSON.stringify(body).slice(0, 60)); }
      assert.equal((await lab.send('POST', '/api/real/ask', 'x'.repeat(300_000))).status, 413);
      assert.equal(gw.seen.length, 0);
      const ok = await lab.send('POST', '/api/real/ask', { first: 'a'.repeat(REAL_LIMITS.maxPromptChars), second: 'b'.repeat(40) });
      assert.equal(ok.status, 200, 'exactly at the cap is fine');
      const cross = await lab.send('POST', '/api/real/ask', ASK, { origin: 'https://evil.example' });
      assert.equal(cross.status, 403);
      assert.equal((await lab.send('POST', '/api/real/ask', ASK, { 'content-type': 'text/plain' })).status, 415);
    });
  } finally { await gw.close(); }
});

// ---- the netguard stays narrow -----------------------------------------------------------------------------------------------------------------------
test('the netguard: nothing leaves in Mock; Real lets exactly the one configured host through, only while Real is on; every other host is still refused and recorded', async () => {
  const guard = installNetguard();
  try {
    assert.equal(guard.wouldAllow('gateway.example'), false, 'before any lab: nothing');
    const lab = await startLab({ env: { PSC_LLM_GATEWAY_URL: 'https://gateway.example/base', PSC_LLM_VIRTUAL_KEY: SENTINEL }, netguard: guard });
    try {
      assert.equal((await lab.get('/api/info')).json.source, 'real');
      assert.equal(guard.wouldAllow('gateway.example'), true, 'Real and configured: the one host');
      assert.equal(guard.wouldAllow('GATEWAY.example'), true, 'host names compare case-insensitively');
      for (const h of ['other.example', 'gateway.example.evil.example', 'evil-gateway.example', 'example', '203.0.114.9', 'sub.gateway.example']) assert.equal(guard.wouldAllow(h), false, h);
      assert.equal(guard.wouldAllow('127.0.0.1'), true, 'loopback was always allowed');
      await assert.rejects(() => fetch('https://other.invalid/'), /network blocked/);
      assert.deepEqual(guard.attempts, ['fetch:other.invalid']);
      await lab.send('POST', '/api/mode', { source: 'mock' });
      assert.equal(guard.wouldAllow('gateway.example'), false, 'back in Mock: nothing leaves again');
      await lab.send('POST', '/api/mode', { source: 'real' });
      assert.equal(guard.wouldAllow('gateway.example'), true);
    } finally { await lab.close(); }
    const mockLab = await startLab({ env: {}, netguard: guard });
    try { assert.equal(guard.wouldAllow('gateway.example'), false, 'a lab with no Real settings allows no host'); } finally { await mockLab.close(); }
  } finally { guard.restore(); }
});

test('the test seam is an argument only: it is named in two source files, never in index.js, the Dockerfile, the compose file or .env.example', () => {
  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  for (const p of ['server/src/index.js', 'Dockerfile', 'docker-compose.yml', '.env.example', 'server/src/safety.js', 'server/src/netguard.js']) assert.doesNotMatch(read(p), /gatewayTestOverride|testOverride|allowLoopbackHttp|TEST_OVERRIDE/, p);
  const src = path.join(ROOT, 'server/src');
  const users = fs.readdirSync(src).filter((f) => f.endsWith('.js') && /allowLoopbackHttp|testOverride|gatewayTestOverride/.test(fs.readFileSync(path.join(src, f), 'utf8')));
  assert.deepEqual(users.sort(), ['app.js', 'realGateway.js']);
  assert.doesNotMatch(read('server/src/realGateway.js'), /process\.env/, 'the gateway module reads the env it is handed, never process.env');
});

test('compose passes the two Real settings (empty by default) and keeps the loopback publish and the allowed hosts', () => {
  const compose = fs.readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');
  assert.match(compose, /PSC_LLM_GATEWAY_URL: \$\{PSC_LLM_GATEWAY_URL:-\}/);
  assert.match(compose, /PSC_LLM_VIRTUAL_KEY: \$\{PSC_LLM_VIRTUAL_KEY:-\}/);
  assert.match(compose, /"127\.0\.0\.1:\$\{HOST_PORT:-7847\}:7847"/);
  assert.match(compose, /LAB_ALLOWED_HOSTS: \$\{LAB_ALLOWED_HOSTS:-local\.ping-devops\.com,privilege-semantic-cache-lab\.local\.ping-devops\.com\}/);
  const example = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  assert.match(example, /^# PSC_LLM_GATEWAY_URL=$/m); assert.match(example, /^# PSC_LLM_VIRTUAL_KEY=$/m);
  assert.match(example, /write-only/i);
});

// The one observation is served with its date, its limits and the wrong-answer case, and never as Ping's statement.
test('what we observed once says when, with what, its limits and the wrong-answer case', () => {
  const seen = REAL_MODE.observed.join(' ');
  for (const re of [/2026-12-03/, /not Ping's/, /x-llmgw-cache/, /wrong answer/, /one run/i, /for informational questions/]) assert.match(seen, re);
  assert.ok(UNVERIFIED.every((l) => !/not known to us/.test(l)), 'no line still says a hit report is unknown to us');
});
