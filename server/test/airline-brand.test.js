// The shared fictional airline is the default story. These tests fail on the old default (retail, Northwind Retail) and keep every
// retired name out of the airline run: stories, talk track, all scenarios' results, traces and observability, the API and shipped text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_VERTICAL, VERTICALS, castFor, verticalFrom } from '../src/cast.js';
import { validateConfig, castForVertical, publicConfig } from '../src/customer.js';
import { buildStories } from '../src/stories.js';
import { buildTalkTrack } from '../src/talkTrack.js';
import { SCENARIOS, describeScenarios, scenarioIds, runScenario } from '../src/scenarios.js';
import { buildDiagram } from '../src/diagramData.js';
import { startLab } from './helpers.js';
import { AIRLINE, findRetiredNames } from '../src/brand/airlineBrand.js';
import { eventsFor, buildRunRecord, scenarioRuns, spanMs } from '../src/runObs.js';
import { exchangesFor } from '../src/runTrace.js';

// Keep the lab's older non-airline leak checks as well as the shared retired-airline names.
const RETIRED = [/Meridian/i, /Skyline Air/i, /Northwind/i, /Fabrikam/i, /Contoso/i, /Harbor/i, /Vellum/i, /Tessera/i, /Larkspur/i, /orders-assistant/i, /order-support/i, /open order cases/i, /invoice/i];
const OTHER_BRANDS = ['Northwind Retail', 'Fabrikam Bank', 'Contoso Health'];
const leaks = (text) => [...RETIRED.filter((re) => re.test(text)).map(String), ...findRetiredNames(text)];
const root = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');

// Mutation evidence: this assertion fails against origin/main's old airline literal and against a missing loader override.
test('the default vertical is airlines and a fresh config shows the shared airline', () => {
  assert.equal(DEFAULT_VERTICAL, AIRLINE.vertical);
  const fresh = validateConfig({});
  assert.equal(fresh.config.vertical, 'airlines');
  assert.equal(fresh.config.cast.castBrand, AIRLINE.name);
  assert.equal(VERTICALS.airlines.cast.castBrand, AIRLINE.name);
  assert.equal(VERTICALS.airlines.label, 'Airlines');
});

test('an unknown or missing vertical falls back to the airline default and does not throw', () => {
  for (const bad of ['mining', '', undefined, null, 7, '__proto__']) assert.equal(verticalFrom(bad), AIRLINE.vertical, String(bad));
  assert.equal(castFor('mining').castBrand, AIRLINE.name);
  assert.equal(validateConfig({ vertical: 'mining' }).config.vertical, AIRLINE.vertical);
});

test('a saved config that says retail, health or finance keeps its own pack, and none of the shared airline leaks into it', () => {
  for (const id of ['retail', 'health', 'finance']) {
    const c = validateConfig({ vertical: id });
    assert.deepEqual(c.warnings, [], id);
    assert.equal(c.config.vertical, id);
    assert.equal(c.config.cast.castBrand, VERTICALS[id].cast.castBrand);
    const text = JSON.stringify([buildStories(c.config.cast), buildTalkTrack(c.config.cast)]);
    assert.ok(text.includes(VERTICALS[id].cast.castBrand), id);
    assert.ok(!text.includes(AIRLINE.name), id);
  }
  assert.deepEqual(OTHER_BRANDS.map((b) => Object.values(VERTICALS).some((v) => v.cast.castBrand === b)), [true, true, true]);
});

test('an explicit customer brand override still wins over the shared default', () => {
  const customer = validateConfig({ cast: { brand: 'Acme Air' } });
  assert.deepEqual(customer.warnings, []);
  assert.equal(customer.config.cast.castBrand, 'Acme Air');
  assert.ok(JSON.stringify(buildStories(customer.config.cast)).includes('Acme Air'));
});

test('the airline run carries none of the retired names: stories, talk track, all scenarios, traces and observability', async () => {
  const cast = castFor(DEFAULT_VERTICAL);
  const rendered = [buildStories(cast), buildTalkTrack(cast), describeScenarios(), buildDiagram(cast, 'semantic-cache')];
  assert.ok(JSON.stringify(rendered).includes(AIRLINE.name));
  assert.deepEqual(leaks(JSON.stringify(rendered)), []);
  const BASE = Date.parse('2026-12-06T00:00:00.000Z');
  const evidence = await Promise.all(scenarioIds().map(async (id) => {
    const sc = SCENARIOS.find((s) => s.id === id);
    const out = runScenario(id);
    const runs = scenarioRuns(sc, out);
    const events = eventsFor(runs, { baseMs: BASE, originMs: 0 });
    const run = { id: `brand-${id}`, startedAt: new Date(BASE).toISOString(), endedAt: new Date(BASE + spanMs(events, BASE)).toISOString(), events };
    return { out, events, record: await buildRunRecord(run, { clock: () => BASE }), trace: exchangesFor(runs) };
  }));
  assert.deepEqual(leaks(JSON.stringify(evidence)), [], 'every scenario result, event, trace and observability record');
});

test('the default API answers carry the shared airline and no retired name', async () => {
  const lab = await startLab();
  try {
    const story = (await lab.get('/api/story')).json;
    assert.equal(story.vertical, AIRLINE.vertical);
    assert.equal(story.cast.castBrand, AIRLINE.name);
    assert.deepEqual(story.verticals.map((v) => v.id), ['airlines', 'finance', 'health', 'retail']);
    const text = [story, (await lab.get('/api/scenarios')).json, (await lab.get('/api/info')).json, (await lab.get('/api/diagram')).json].map((j) => JSON.stringify(j)).join('\n');
    assert.deepEqual(leaks(text), []);
    assert.equal((await lab.get('/api/story?vertical=retail')).json.cast.castBrand, 'Northwind Retail');
    assert.equal((await lab.get('/api/story?vertical=nope')).status, 400, 'an unknown pack in the picker is still refused');
  } finally { await lab.close(); }
});

test('the shipped text names the airline default and no retired name', () => {
  const example = JSON.parse(read('customer.config.example.json'));
  assert.equal(example.vertical, AIRLINE.vertical);
  assert.equal(example.cast.brand, AIRLINE.name);
  assert.equal(validateConfig(example).warnings.length, 0, 'the example is a valid config');
  assert.equal(castForVertical(validateConfig(example), undefined).vertical, AIRLINE.vertical);
  assert.equal(publicConfig(validateConfig({})).verticals.length, 4);
  for (const f of ['README.md', 'docs/talk-track.md', 'customer.config.example.json']) {
    assert.deepEqual(leaks(read(f)), [], f);
    assert.match(read(f), /airlines/, f);
  }
  assert.deepEqual(leaks(read('content-pack.json')), [], 'the content pack (the build fills the default pack)');
  assert.deepEqual(leaks(read('server/src/scenarios.js')), [], 'scenario prompts');
});
