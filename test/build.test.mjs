import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAge, phase, immunoFamilies, biomarkers, siteCounts, compact, statusChanges, selectOpen, typesFor } from '../scripts/transform.mjs';
import { parseFda, parseEma } from '../scripts/approvals.mjs';
import { build, fixtureSources } from '../scripts/build.mjs';
import { makeFixtures } from './make-fixtures.mjs';

const FX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const ONLY = ['breast', 'lung', 'biliary'];
const readJ = async p => JSON.parse(await readFile(p, 'utf8'));

test('ages and phases', () => {
  assert.equal(parseAge('18 Years'), 18);
  assert.equal(parseAge('6 Months'), 0.5);
  assert.equal(parseAge('N/A'), null);
  assert.equal(parseAge(undefined), null);
  assert.equal(phase(['PHASE1', 'PHASE2']), '1/2');
  assert.equal(phase(['EARLY_PHASE1']), '0');
  assert.equal(phase(['NA']), '');
  assert.equal(phase(undefined), '');
});

test('immunotherapy families', () => {
  assert.deepEqual(immunoFamilies([{ type: 'BIOLOGICAL', name: 'Pembrolizumab' }]), ['cpi']);
  assert.deepEqual(immunoFamilies([{ type: 'DRUG', name: 'X', otherNames: ['KEYTRUDA'] }]), ['cpi']);
  assert.deepEqual(immunoFamilies([{ type: 'GENETIC', name: 'HER2 CAR-T cells' }]), ['cart']);
  assert.deepEqual(immunoFamilies([{ type: 'BIOLOGICAL', name: 'Glofitamab' }]), ['bite']);
  assert.deepEqual(immunoFamilies([{ type: 'BIOLOGICAL', name: 'Lifileucel' }]), ['til']);
  assert.deepEqual(immunoFamilies([{ type: 'BIOLOGICAL', name: 'Talimogene laherparepvec' }]), ['ov']);
  // A PD-L1 test is not an immunotherapy, and an HPV vaccine is not a cancer treatment vaccine.
  assert.deepEqual(immunoFamilies([{ type: 'DIAGNOSTIC_TEST', name: 'PD-L1 checkpoint inhibitor eligibility test' }]), []);
  assert.deepEqual(immunoFamilies([{ type: 'BIOLOGICAL', name: '9-valent HPV vaccine' }]), []);
  assert.deepEqual(immunoFamilies([{ type: 'DRUG', name: 'Paclitaxel' }]), []);
});

test('biomarkers are words, not parts of words', () => {
  assert.deepEqual(biomarkers(['EGFR-mutant NSCLC']), ['EGFR']);
  assert.deepEqual(biomarkers(['HER2-positive breast cancer']), ['HER2']);
  assert.deepEqual(biomarkers(['Metastatic disease, METHOD study, retinal']), []);
  assert.deepEqual(biomarkers(['MET exon 14 skipping']), ['MET']);
  assert.deepEqual(biomarkers(['Anti-PD-L1 antibody durvalumab']), []);
  assert.deepEqual(biomarkers(['PD-L1 positive (CPS ≥ 10)']), ['PD-L1']);
  assert.deepEqual(biomarkers(['MSI-H colorectal cancer']), ['MSI']);
  assert.deepEqual(biomarkers(['BRCA1 Mutation']), ['BRCA']);
});

test('site counts use each location status', () => {
  const { k, g } = siteCounts([
    { country: 'India', status: 'RECRUITING' }, { country: 'India', status: 'NOT_YET_RECRUITING' },
    { country: 'India', status: 'COMPLETED' }, { country: 'China', status: 'RECRUITING' }, { country: 'United Arab Emirates' },
  ]);
  assert.deepEqual(k.IN, [1, 1, 3]);
  assert.deepEqual(k.AE, [0, 0, 1]);
  assert.equal(k.CN, undefined);
  assert.deepEqual(g, [2, 1, 5, 2]);
});

test('real recorded closed list transforms', async () => {
  const j = await readJ(join(FX, 'ct_closed_breast.json'));
  const recs = j.studies.map(s => compact(s, { closed: true }));
  assert.equal(recs.length, 4);
  assert.equal(recs[0].i, 'NCT05827081');
  assert.equal(recs[0].s, 'A');
  assert.ok(recs[1].bm.includes('HER2'));
  for (const r of recs) assert.match(r.u, /^\d{4}-\d{2}-\d{2}$/);
});

test('status changes: opened and closed only, nothing guessed', () => {
  const r = statusChanges({ a: 'N', b: 'R', c: 'R', d: 'R' }, { a: 'R', b: 'S', c: 'R', e: 'R' });
  assert.deepEqual(r.opened.map(x => x.i), ['a']);
  assert.deepEqual(r.closed.map(x => x.i), ['b']);
  assert.deepEqual(statusChanges(null, { a: 'R' }), { opened: [], closed: [] });
});

test('selection keeps every priority country and new trials', () => {
  const recs = [];
  for (let i = 0; i < 100; i++) recs.push({ i: `NCT0${i}`, u: `2026-11-${String(10 + (i % 18)).padStart(2, '0')}`, k: { US: [1, 0, 1] } });
  recs.push({ i: 'NCTBH', u: '2020-01-01', k: { BH: [1, 0, 1] } });
  recs.push({ i: 'NCTNEW', u: '2020-01-01', k: {} });
  const sel = selectOpen(recs, { cap: 20, quota: 5, newIds: new Set(['NCTNEW']) });
  assert.ok(sel.some(r => r.i === 'NCTBH'));
  assert.ok(sel.some(r => r.i === 'NCTNEW'));
  assert.ok(sel.length <= 22);
});

test('FDA table parser on the recorded page', async () => {
  const html = await readFile(join(FX, 'fda_onc.html'), 'utf8');
  const items = parseFda(html, '2026-09-01');
  assert.ok(items.length >= 10, `got ${items.length}`);
  const first = items[0];
  assert.equal(first.date, '2026-11-24');
  assert.match(first.name, /^FDA approves bezuclastinib/);
  assert.match(first.url, /^https:\/\/www\.fda\.gov\/drugs\/cancer-approvals\//);
  assert.ok(first.types.includes('sarcoma'));
  for (const x of items) assert.doesNotMatch(x.name, /[\u2013\u2014]/);
});

test('EMA parser keeps new oncology medicines only', async () => {
  const j = await readJ(join(FX, 'ema_medicines.json'));
  const items = parseEma(j, '2026-08-01');
  const names = items.map(x => x.name);
  assert.ok(names.some(n => n.startsWith('Zybrivo')), names.join('; '));
  assert.ok(!names.some(n => n.startsWith('Pebrilzo')), 'biosimilar left out');
  assert.ok(!names.some(n => n.startsWith('Ruxolitinib')), 'generics left out');
  assert.ok(!names.some(n => n.startsWith('Yartemlea')), 'negative opinion left out');
  assert.equal(items.find(x => x.name.startsWith('Rasonque')).kind, 'ema-authorised');
  assert.equal(items.find(x => x.name.startsWith('Zybrivo')).kind, 'ema-opinion');
});

test('cancer type words', () => {
  assert.deepEqual(typesFor('Carcinoma, Non-Small-Cell Lung'), ['lung']);
  assert.ok(typesFor('advanced gastrointestinal stromal tumors').includes('sarcoma'));
});

test('two day build: files, changes, partial failure, budget', async () => {
  await makeFixtures();
  const tmp = await mkdtemp(join(tmpdir(), 'cs-'));
  const day1 = join(tmp, 'day1'); const day2 = join(tmp, 'day2');
  const r1 = await build({ out: day1, sources: fixtureSources(join(FX, 'run1')), today: new Date('2026-11-29T06:00:00Z'), only: ONLY });
  assert.deepEqual(r1.failed, []);
  const b1 = await readJ(join(day1, 'data/trials/breast.json'));
  assert.equal(b1.schema, 1);
  assert.equal(b1.open.length, 5);
  assert.equal(b1.counts.soon, 1);
  assert.ok(b1.closed.length >= 4);
  const w1 = await readJ(join(day1, 'data/whatsnew.json'));
  assert.equal(w1.types.breast.newCount, 2);
  assert.deepEqual(w1.changes, []);
  assert.equal(w1.approvals.ok.EMA, true);
  const emaCount = w1.approvals.items.filter(x => x.src === 'EMA').length;
  assert.ok(emaCount > 0);
  const hIN = await readJ(join(day1, 'data/hospitals/IN.json'));
  assert.ok(hIN.items.some(x => x.f === 'Test Cancer Centre' && x.n === 3));

  // Day 2: one trial opened, one closed, EMA unreachable, lung fails.
  const src2 = fixtureSources(join(FX, 'run2'));
  const failingLung = { ...src2, ctgov: (t, k, s) => (t.key === 'lung' ? Promise.reject(new Error('timeout')) : src2.ctgov(t, k, s)) };
  const r2 = await build({ out: day2, prev: day1, sources: failingLung, today: new Date('2026-11-30T06:00:00Z'), only: ONLY });
  assert.deepEqual(r2.failed, ['lung']);
  const w2 = await readJ(join(day2, 'data/whatsnew.json'));
  const ch = Object.fromEntries(w2.changes.map(c => [c.i, c.to]));
  assert.equal(ch.NCT99000002, 'R');
  assert.equal(ch.NCT99000003, 'S');
  assert.deepEqual(w2.types.breast.opened, ['NCT99000002']);
  assert.deepEqual(w2.types.breast.closed, ['NCT99000003']);
  assert.equal(w2.approvals.ok.EMA, false);
  assert.equal(w2.approvals.items.filter(x => x.src === 'EMA').length, emaCount, 'yesterday EMA items kept');
  // Lung failed today: yesterday's file is kept, not emptied.
  const lungOld = await readJ(join(day1, 'data/trials/lung.json'));
  const lungNew = await readJ(join(day2, 'data/trials/lung.json'));
  assert.deepEqual(lungNew, lungOld);
  const meta = await readJ(join(day2, 'data/meta.json'));
  assert.equal(meta.types.find(t => t.key === 'lung').stale, true);
  assert.ok(meta.bytes < 1_500_000);
  // Day 3 with an empty open list for breast keeps yesterday's breast file.
  const day3 = join(tmp, 'day3');
  const empty = { ...src2, ctgov: (t, k, s) => (t.key === 'breast' && k === 'open' ? Promise.resolve({ studies: [], total: 0, complete: true }) : src2.ctgov(t, k, s)) };
  const r3 = await build({ out: day3, prev: day2, sources: empty, today: new Date('2026-12-01T06:00:00Z'), only: ONLY });
  assert.ok(r3.failed.includes('breast'));
  assert.deepEqual(await readJ(join(day3, 'data/trials/breast.json')), await readJ(join(day2, 'data/trials/breast.json')));
  // Changes from day 2 are still listed on day 3 (kept for a week).
  const w3 = await readJ(join(day3, 'data/whatsnew.json'));
  assert.ok(w3.changes.some(c => c.i === 'NCT99000002'));
  // Budget: a tiny budget forces the caps down and still writes valid files.
  const r4 = await build({ out: join(tmp, 'tiny'), sources: fixtureSources(join(FX, 'run1')), today: new Date('2026-11-29T06:00:00Z'), only: ONLY, budget: 9000 });
  assert.ok(r4.total > 0);
  assert.ok((await readdir(join(tmp, 'tiny', 'data', 'trials'))).length === 3);
  await rm(tmp, { recursive: true, force: true });
});

test('no dashes in anything we publish', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'cs-'));
  await build({ out: tmp, sources: fixtureSources(join(FX, 'run1')), today: new Date('2026-11-29T06:00:00Z'), only: ONLY });
  const w = await readFile(join(tmp, 'data/whatsnew.json'), 'utf8');
  assert.doesNotMatch(w, /[\u2013\u2014]/);
  await rm(tmp, { recursive: true, force: true });
});
