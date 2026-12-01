// The 2026-11-23 deck's scope limits for the semantic cache (English text only; no tool calls, media or flagged prompts): a Ping claim, UNVERIFIED on our tenant,
// not modelled. These tests fail on the wording from before (release notes as the only source) and pin that no scenario or leak case was invented for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BANNER, DECK_SCOPE, UNVERIFIED } from '../src/banner.js';
import { runChecks } from '../src/checks.js';
import { SCENARIOS } from '../src/scenarios.js';
import { createApp, startHttpServer } from '../src/app.js';
import { validateConfig } from '../src/customer.js';

const read = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const EXCLUSIONS = [/English/, /tool calls/i, /media/i, /flagged prompts/i];

test('the banner (the source line) names both sources: the 2026-11-21 release notes and the 2026-11-23 deck', () => {
  assert.match(BANNER, /2026-11-21 release notes/);
  assert.match(BANNER, /2026-11-23 deck/);
  assert.match(BANNER, /UNVERIFIED on our tenant/);
});

test('DECK_SCOPE lists the four limits, each dated, each saying what the lab does about it, and none claims a measurement or an outage behaviour', () => {
  assert.equal(DECK_SCOPE.length, 4);
  DECK_SCOPE.forEach((line, i) => {
    assert.match(line, /2026-11-23 deck/, line);
    assert.match(line, EXCLUSIONS[i], line);
    assert.match(line, /Not modelled|lab's invention/, line);
    assert.doesNotMatch(line, /measured|fail-open|fail-closed/i, line);
  });
  assert.ok(UNVERIFIED.some((l) => /2026-11-23 deck/.test(l) && /UNVERIFIED on our tenant/.test(l)), 'the UNVERIFIED list names the deck scope limits');
});

test('GET /api/info carries deckScope', async () => {
  const { server, url } = await startHttpServer({ port: 0, host: '127.0.0.1', app: createApp({ env: {}, customer: validateConfig({}), log: () => {} }) });
  try {
    const j = await (await fetch(`${url.replace(/\/$/, '')}/api/info`)).json();
    assert.deepEqual(j.deckScope, [...DECK_SCOPE]);
  } finally { await new Promise((r) => server.close(r)); }
});

test('the doctor banner check requires both sources', () => {
  assert.equal(runChecks({}).find((c) => c.id === 'banner').level, 'pass');
});

test('no scenario was added for the deck scope limits and none is a cross-user case: the nine stay', () => {
  assert.equal(SCENARIOS.length, 9);
  assert.ok(!SCENARIOS.some((s) => /english|language|tool-call|media|flagged|user|principal|leak/i.test(s.id)));
});

test('README, spec, talk track, CLAUDE.md and safety list the exclusions as a deck claim, UNVERIFIED, not modelled', () => {
  for (const f of ['README.md', 'docs/spec.md', 'docs/talk-track.md', 'docs/safety.md', 'CLAUDE.md']) {
    const t = read(f);
    assert.match(t, /2026-11-23/, f);
    for (const re of EXCLUSIONS) assert.match(t, re, `${f} ${re}`);
    assert.match(t, /UNVERIFIED/, f);
  }
  for (const f of ['README.md', 'docs/spec.md', 'docs/talk-track.md']) assert.match(read(f), /not model/i, f);
});

test('the content pack carries the deck scope limits as a glossary term used by the Limits card', () => {
  const pack = JSON.parse(read('content-pack.json'));
  const term = pack.glossary.find((g) => g.id === 'deck-scope-limits');
  assert.ok(term);
  for (const re of [...EXCLUSIONS, /UNVERIFIED on our tenant/, /2026-11-23/]) assert.match(term.definition, re);
  assert.ok(pack.cards.find((c) => c.id === 'concept-limits').terms.includes('deck-scope-limits'));
});
