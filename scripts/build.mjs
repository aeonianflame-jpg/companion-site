#!/usr/bin/env node
// Daily build: fetch, transform, check, write. Usage:
//   node scripts/build.mjs --out out [--prev pages] [--fixtures test/fixtures/run] [--today 2026-11-30] [--only breast,lung]
// --prev is yesterday's published site (the gh-pages branch). Anything that fails today keeps yesterday's file.
import { mkdir, readFile, writeFile, cp, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SCHEMA, CT_API, CANCER_TYPES, PRIORITY, OPEN, CLOSED, CAPS, BUDGET_BYTES, CLOSED_WINDOW_DAYS, NEW_WINDOW_DAYS,
  CHANGE_KEEP_DAYS, APPROVAL_WINDOW_DAYS,
} from './config.mjs';
import { get } from './http.mjs';
import { compact, selectOpen, addFacilities, facilitiesFile, statusChanges, isoDay, daysAgo } from './transform.mjs';
import { parseFda, parseEma, FDA_URL, EMA_URL } from './approvals.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const OPEN_FIELDS = [
  'protocolSection.identificationModule.nctId', 'protocolSection.identificationModule.briefTitle',
  'protocolSection.statusModule.overallStatus', 'protocolSection.statusModule.lastUpdatePostDateStruct',
  'protocolSection.statusModule.studyFirstPostDateStruct', 'protocolSection.statusModule.startDateStruct',
  'protocolSection.conditionsModule.conditions', 'protocolSection.conditionsModule.keywords',
  'protocolSection.designModule.phases',
  'protocolSection.armsInterventionsModule.interventions.name', 'protocolSection.armsInterventionsModule.interventions.type',
  'protocolSection.armsInterventionsModule.interventions.otherNames',
  'protocolSection.eligibilityModule.minimumAge', 'protocolSection.eligibilityModule.maximumAge', 'protocolSection.eligibilityModule.sex',
  'protocolSection.contactsLocationsModule.locations.facility', 'protocolSection.contactsLocationsModule.locations.status',
  'protocolSection.contactsLocationsModule.locations.city', 'protocolSection.contactsLocationsModule.locations.country',
].join(',');
const CLOSED_FIELDS = [
  'protocolSection.identificationModule.nctId', 'protocolSection.identificationModule.briefTitle',
  'protocolSection.statusModule.overallStatus', 'protocolSection.statusModule.lastUpdatePostDateStruct',
  'protocolSection.conditionsModule.conditions', 'protocolSection.designModule.phases',
  'protocolSection.armsInterventionsModule.interventions.name', 'protocolSection.armsInterventionsModule.interventions.type',
  'protocolSection.armsInterventionsModule.interventions.otherNames',
  'protocolSection.contactsLocationsModule.locations.status', 'protocolSection.contactsLocationsModule.locations.country',
].join(',');

/** The query a person can open on ClinicalTrials.gov to see everything we summarise. */
export const registryLink = type =>
  `https://clinicaltrials.gov/search?cond=${encodeURIComponent(type.cond)}&aggFilters=status:not%20rec,studyType:int`;

// ---------- sources (live or recorded) ----------

export function liveSources() {
  return {
    async ctgov(type, kind, since) {
      const adv = ['AREA[StudyType]INTERVENTIONAL', type.adv, kind === 'closed' ? `AREA[LastUpdatePostDate]RANGE[${since}, MAX]` : null]
        .filter(Boolean).join(' AND ');
      const studies = []; let token; let total = null;
      const maxPages = kind === 'closed' ? 5 : 60;
      for (let page = 0; page < maxPages; page++) {
        const q = new URLSearchParams({
          format: 'json', 'query.cond': type.cond, 'filter.overallStatus': (kind === 'closed' ? CLOSED : OPEN).join(','),
          'filter.advanced': adv, fields: kind === 'closed' ? CLOSED_FIELDS : OPEN_FIELDS, pageSize: '200',
          sort: 'LastUpdatePostDate:desc',
        });
        if (page === 0) q.set('countTotal', 'true');
        if (token) q.set('pageToken', token);
        const j = await get(`${CT_API}?${q}`);
        if (page === 0) total = j.totalCount ?? null;
        studies.push(...(j.studies ?? []));
        token = j.nextPageToken;
        if (!token) break;
      }
      return { studies, total, complete: !token };
    },
    fda: () => get(FDA_URL, { type: 'text', gapMs: 2000 }),
    ema: () => get(EMA_URL, { timeoutMs: 120_000 }),
  };
}

/** Reads recorded responses: <dir>/<type>.open.json, <type>.closed.json, fda.html, ema.json. Missing files act as failures. */
export function fixtureSources(dir) {
  const read = async f => JSON.parse(await readFile(join(dir, f), 'utf8'));
  return {
    async ctgov(type, kind) {
      const f = `${type.key}.${kind}.json`;
      if (!existsSync(join(dir, f))) throw new Error(`no fixture ${f}`);
      const j = await read(f);
      return { studies: j.studies ?? [], total: j.totalCount ?? (j.studies ?? []).length, complete: true };
    },
    async fda() { if (!existsSync(join(dir, 'fda.html'))) throw new Error('no fda fixture'); return readFile(join(dir, 'fda.html'), 'utf8'); },
    async ema() { if (!existsSync(join(dir, 'ema.json'))) throw new Error('no ema fixture'); return read('ema.json'); },
  };
}

// ---------- helpers ----------

async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; }
}
async function writeJson(path, obj) {
  const text = JSON.stringify(obj);
  JSON.parse(text); // never publish something that does not read back
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
  return text.length;
}

// ---------- the build ----------

export async function build({ out, prev, sources, today = new Date(), only, caps = { ...CAPS }, budget = BUDGET_BYTES }) {
  const now = new Date(today);
  const todayIso = isoDay(now);
  const generatedAt = now.toISOString();
  const closedSince = daysAgo(now, CLOSED_WINDOW_DAYS);
  const newSince = daysAgo(now, NEW_WINDOW_DAYS);
  const prevData = prev ? join(prev, 'data') : null;
  const prevMeta = prevData ? await readJson(join(prevData, 'meta.json')) : null;
  const prevWhatsnew = prevData ? await readJson(join(prevData, 'whatsnew.json')) : null;
  const prevState = prev ? await readJson(join(prev, 'state', 'status.json')) : null;
  const types = only ? CANCER_TYPES.filter(t => only.includes(t.key)) : CANCER_TYPES;

  const results = {}; // key -> { ok, open, closed, totals, ... } or { ok:false, prevFile }
  const facilities = {};
  const nowState = {}; // id -> status code for every trial we saw today
  const typesOf = {}; // id -> Set(type keys)
  const titleOf = {};
  const sourceNotes = [];

  for (const type of types) {
    log('type', type.key);
    try {
      const open = await sources.ctgov(type, 'open', closedSince);
      const closed = await sources.ctgov(type, 'closed', closedSince);
      if (!open.complete) log(`  ${type.key}: open list hit the page limit, using what we have`);
      const openRecs = open.studies.map(s => compact(s)).filter(r => r.i && (r.s === 'R' || r.s === 'N'));
      const closedRecs = closed.studies.map(s => compact(s, { closed: true })).filter(r => r.i && 'ACTWS'.includes(r.s));
      const prevFile = prevData ? await readJson(join(prevData, 'trials', `${type.key}.json`)) : null;
      // Never publish an empty list over a good one: an empty answer for a common cancer is a fault, not news.
      if (openRecs.length === 0 && (prevFile?.open?.length ?? 0) > 0) throw new Error('empty open list today, keeping yesterday');
      for (const s of open.studies) addFacilities(facilities, s, type.key);
      for (const r of [...openRecs, ...closedRecs]) {
        nowState[r.i] = r.s; (typesOf[r.i] ??= new Set()).add(type.key); titleOf[r.i] = r.t;
      }
      results[type.key] = {
        ok: true, type, openRecs, closedRecs, registryOpen: open.total,
        newIds: new Set(openRecs.filter(r => r.fp && r.fp >= newSince).map(r => r.i)),
      };
      log(`  ${type.key}: ${openRecs.length} open, ${closedRecs.length} closed in ${CLOSED_WINDOW_DAYS} days`);
    } catch (e) {
      log(`  ${type.key}: FAILED ${e.message}`);
      results[type.key] = { ok: false, type, error: String(e.message ?? e) };
      sourceNotes.push(`${type.key}: ${e.message}`);
    }
  }

  // ---------- approvals ----------
  const approvalSince = daysAgo(now, APPROVAL_WINDOW_DAYS);
  const approvals = { ok: {}, items: [] };
  const keepPrev = src => (prevWhatsnew?.approvals?.items ?? []).filter(x => x.src === src && x.date >= approvalSince);
  for (const [src, fn, parse] of [['FDA', sources.fda, h => parseFda(h, approvalSince)], ['EMA', sources.ema, j => parseEma(j, approvalSince)]]) {
    try {
      const items = parse(await fn());
      approvals.ok[src] = true; approvals.items.push(...items);
      log(`approvals ${src}: ${items.length}`);
    } catch (e) {
      approvals.ok[src] = false; approvals.items.push(...keepPrev(src));
      sourceNotes.push(`${src}: ${e.message}`);
      log(`approvals ${src}: FAILED ${e.message}`);
    }
  }
  approvals.items.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  approvals.items = approvals.items.slice(0, 40);

  // ---------- status changes ----------
  // Trials of a type that failed today keep their old state, so tomorrow's comparison still works.
  const failedTypes = new Set(Object.values(results).filter(r => !r.ok).map(r => r.type.key));
  const mergedState = { ...nowState };
  if (prevState?.s && failedTypes.size) {
    for (const [id, s] of Object.entries(prevState.s)) {
      if (mergedState[id]) continue;
      if ((prevState.t?.[id] ?? '').split(',').some(k => failedTypes.has(k))) mergedState[id] = s;
    }
  }
  const { opened, closed: closedNow } = statusChanges(prevState?.s ?? null, nowState);
  const changes = [];
  for (const c of opened) changes.push({ i: c.i, t: titleOf[c.i], to: c.to, from: c.from, d: todayIso, k: [...typesOf[c.i]].sort() });
  for (const c of closedNow) changes.push({ i: c.i, t: titleOf[c.i], to: c.to, from: c.from, d: todayIso, k: [...typesOf[c.i]].sort() });
  // Keep the week's earlier changes so a person who looks once a week still sees them.
  const keepSince = daysAgo(now, CHANGE_KEEP_DAYS);
  const seen = new Set(changes.map(c => `${c.i}|${c.to}`));
  for (const c of prevWhatsnew?.changes ?? []) {
    if (c.d >= keepSince && !seen.has(`${c.i}|${c.to}`)) { changes.push(c); seen.add(`${c.i}|${c.to}`); }
  }
  changes.sort((a, b) => b.d.localeCompare(a.d) || a.i.localeCompare(b.i));

  // ---------- assemble, then fit the budget ----------
  let files; let total;
  for (let round = 0; round < 10; round++) {
    files = {};
    const typeSummaries = [];
    for (const type of types) {
      const r = results[type.key];
      const path = `data/trials/${type.key}.json`;
      if (!r.ok) {
        const old = prevData ? await readJson(join(prevData, 'trials', `${type.key}.json`)) : null;
        if (old) files[path] = old;
        const m = prevMeta?.types?.find(x => x.key === type.key);
        typeSummaries.push(m ? { ...m, stale: true } : { key: type.key, label: type.label, stale: true, open: 0, soon: 0, closed90: 0, shown: 0 });
        continue;
      }
      const openSel = selectOpen(r.openRecs, { cap: caps.openPerType, quota: caps.quotaPerCountry, newIds: r.newIds });
      const closedSel = r.closedRecs.slice(0, caps.closedPerType);
      const counts = {
        open: r.openRecs.filter(x => x.s === 'R').length, soon: r.openRecs.filter(x => x.s === 'N').length,
        closed90: r.closedRecs.length, registryOpen: r.registryOpen, shown: openSel.length, newCount: r.newIds.size,
      };
      files[path] = { schema: SCHEMA, key: type.key, label: type.label, generatedAt, registry: registryLink(type), counts, open: openSel, closed: closedSel };
      typeSummaries.push({ key: type.key, label: type.label, updatedAt: generatedAt, ...counts });
    }
    // Hospitals, one file per priority country.
    const hospitals = [];
    for (const cc of PRIORITY) {
      const path = `data/hospitals/${cc}.json`;
      if (!facilities[cc] && failedTypes.size && prevData) {
        const old = await readJson(join(prevData, 'hospitals', `${cc}.json`));
        if (old) { files[path] = old; hospitals.push({ cc, total: old.total, shown: old.shown, stale: true }); continue; }
      }
      const f = facilitiesFile(facilities[cc], { maxFacilities: caps.facilitiesPerCountry, maxTrials: caps.trialsPerFacility });
      files[path] = { schema: SCHEMA, cc, generatedAt, ...f };
      hospitals.push({ cc, total: f.total, shown: f.shown });
    }
    // What's new.
    const byType = {};
    for (const type of types) {
      const r = results[type.key];
      const ch = changes.filter(c => c.k?.includes(type.key));
      const fresh = r.ok
        ? r.openRecs.filter(x => r.newIds.has(x.i)).sort((a, b) => b.fp.localeCompare(a.fp) || a.i.localeCompare(b.i))
        : [];
      byType[type.key] = {
        newCount: r.ok ? r.newIds.size : (prevWhatsnew?.types?.[type.key]?.newCount ?? 0),
        newItems: r.ok
          ? fresh.slice(0, caps.newPerType).map(x => ({ i: x.i, t: x.t, ph: x.ph, s: x.s, fp: x.fp, io: x.io }))
          : (prevWhatsnew?.types?.[type.key]?.newItems ?? []),
        opened: ch.filter(c => c.to === 'R').map(c => c.i),
        closed: ch.filter(c => c.to !== 'R').map(c => c.i),
        stale: !r.ok || undefined,
      };
    }
    files['data/whatsnew.json'] = {
      schema: SCHEMA, generatedAt, windowDays: NEW_WINDOW_DAYS, changesSince: prevState?.generatedAt ?? null,
      types: byType, changes, approvals,
    };
    files['data/meta.json'] = {
      schema: SCHEMA, generatedAt,
      sources: [
        { id: 'ctgov', name: 'ClinicalTrials.gov, US National Library of Medicine', url: 'https://clinicaltrials.gov/data-api/api', ok: failedTypes.size === 0 },
        { id: 'fda', name: 'US FDA, Oncology (Cancer) and Hematologic Malignancies Approval Notifications', url: FDA_URL, ok: !!approvals.ok.FDA },
        { id: 'ema', name: 'European Medicines Agency, medicines data (JSON)', url: EMA_URL, ok: !!approvals.ok.EMA },
      ],
      notes: sourceNotes,
      types: typeSummaries, hospitals,
      caps: { ...caps },
    };
    const state = { generatedAt, s: mergedState, t: Object.fromEntries(Object.entries(typesOf).map(([id, ks]) => [id, [...ks].sort().join(',')])) };
    if (prevState?.t) for (const [id, ks] of Object.entries(prevState.t)) if (mergedState[id] && !state.t[id]) state.t[id] = ks;
    files['state/status.json'] = state;

    total = Object.entries(files).filter(([p]) => p.startsWith('data/')).reduce((n, [, v]) => n + JSON.stringify(v).length, 0);
    if (total <= budget) break;
    log(`size ${total} over budget ${budget}, shrinking`);
    caps.openPerType = Math.max(60, Math.floor(caps.openPerType * 0.85));
    caps.closedPerType = Math.max(20, Math.floor(caps.closedPerType * 0.85));
    caps.quotaPerCountry = Math.max(8, Math.floor(caps.quotaPerCountry * 0.85));
    caps.facilitiesPerCountry = Math.max(60, Math.floor(caps.facilitiesPerCountry * 0.85));
    caps.trialsPerFacility = Math.max(8, Math.floor(caps.trialsPerFacility * 0.85));
  }
  files['data/meta.json'].bytes = total;

  for (const [p, v] of Object.entries(files)) await writeJson(join(out, p), v);
  await cp(join(HERE, '..', 'site'), out, { recursive: true });
  log(`wrote ${Object.keys(files).length} files, data ${total} bytes`);
  return { files, total, failed: [...failedTypes], approvalsOk: approvals.ok };
}

// ---------- command line ----------

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const arg = name => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const out = arg('out') ?? 'out';
  const prev = arg('prev');
  const fixtures = arg('fixtures');
  const today = arg('today') ? new Date(`${arg('today')}T06:00:00Z`) : new Date();
  const only = arg('only')?.split(',');
  const sources = fixtures ? fixtureSources(fixtures) : liveSources();
  try {
    if (prev && !existsSync(prev)) throw new Error(`--prev ${prev} does not exist`);
    const r = await build({ out, prev: prev && (await stat(prev)).isDirectory() ? prev : undefined, sources, today, only });
    // Fail the job (so the owner gets an email) only when nothing at all came through.
    if (r.failed.length === (only?.length ?? CANCER_TYPES.length)) { console.error('Every cancer type failed.'); process.exit(2); }
  } catch (e) {
    console.error(e); process.exit(1);
  }
}
