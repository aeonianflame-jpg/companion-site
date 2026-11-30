// Pure functions that turn ClinicalTrials.gov API v2 records into small, plain records for the app.
// No network here, so every rule can be tested on recorded fixtures.
import {
  COUNTRIES, PRIORITY, STATUS_CODE, INTERVENTION_CODE, IO_TYPES, IO_KEYWORDS, VAX_EXCLUDE, BIOMARKERS, OPEN,
} from './config.mjs';

// The app never shows long or short dashes, so registry text swaps them for a comma.
const nodash = s => (s || '').replace(/\s*[\u2013\u2014]\s*/g, ', ');
const clip = (raw, n) => { const s = nodash(raw); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };
export const isoDay = d => d.toISOString().slice(0, 10);
export const daysAgo = (today, n) => isoDay(new Date(today.getTime() - n * 86400000));

/** "18 Years" -> 18, "6 Months" -> 0.5, "N/A" or missing -> null */
export function parseAge(s) {
  if (!s) return null;
  const m = /^(\d+(?:\.\d+)?)\s*(Year|Month|Week|Day|Hour|Minute)/i.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  const per = { year: 1, month: 1 / 12, week: 1 / 52, day: 1 / 365, hour: 1 / 8760, minute: 1 / 525600 }[m[2].toLowerCase()];
  return Math.round(n * per * 10) / 10;
}

/** ["PHASE1","PHASE2"] -> "1/2"; EARLY_PHASE1 -> "0"; NA or none -> "" */
export function phase(phases) {
  const out = [];
  for (const p of phases ?? []) {
    if (p === 'EARLY_PHASE1') out.push('0');
    else { const m = /^PHASE(\d)$/.exec(p); if (m) out.push(m[1]); }
  }
  return [...new Set(out)].sort().join('/');
}

const ivText = iv => ` ${[iv.name, ...(iv.otherNames ?? [])].join(' ').toLowerCase()} `;

/** Immunotherapy family codes found in the interventions (see IO_KEYWORDS in config.mjs). */
export function immunoFamilies(interventions) {
  const fam = new Set();
  for (const iv of interventions ?? []) {
    if (iv.type && !IO_TYPES.has(iv.type)) continue;
    const text = ivText(iv);
    for (const [code, words] of Object.entries(IO_KEYWORDS)) {
      if (!words.some(w => text.includes(w))) continue;
      if (code === 'vax' && VAX_EXCLUDE.test(text)) continue;
      fam.add(code);
    }
  }
  return [...fam].sort();
}

/** Biomarker names mentioned in the given texts. */
export function biomarkers(texts) {
  const text = texts.filter(Boolean).join(' \n ');
  return Object.entries(BIOMARKERS).filter(([, res]) => res.some(re => re.test(text))).map(([k]) => k);
}

/**
 * Sites per tracked country, using each location's own status.
 * Returns { k: { IN: [open, soon, total] }, g: [open, soon, total, countries with an open or soon site] }.
 * A location with no status is counted in the total only.
 */
export function siteCounts(locations) {
  const k = {}; const all = new Set(); const g = [0, 0, 0, 0];
  for (const l of locations ?? []) {
    const o = l.status === 'RECRUITING' ? 1 : 0;
    const s = l.status === 'NOT_YET_RECRUITING' ? 1 : 0;
    if (l.country && o + s > 0) all.add(l.country);
    g[0] += o; g[1] += s; g[2] += 1;
    const cc = COUNTRIES[l.country];
    if (!cc) continue;
    const row = (k[cc] ??= [0, 0, 0]);
    row[0] += o; row[1] += s; row[2] += 1;
  }
  g[3] = all.size;
  return { k, g };
}

const age = el => [parseAge(el?.minimumAge), parseAge(el?.maximumAge)];
const sex = s => (s === 'FEMALE' ? 'F' : s === 'MALE' ? 'M' : 'A');

/** One study, as the app stores it. Short keys keep the daily files small. */
export function compact(study, { closed = false } = {}) {
  const p = study.protocolSection ?? {};
  const id = p.identificationModule?.nctId;
  const st = p.statusModule ?? {};
  const ivs = p.armsInterventionsModule?.interventions ?? [];
  const conds = p.conditionsModule?.conditions ?? [];
  const title = p.identificationModule?.briefTitle ?? '';
  const { k, g } = siteCounts(p.contactsLocationsModule?.locations);
  const rec = {
    i: id,
    t: clip(title, 180),
    ph: phase(p.designModule?.phases),
    s: STATUS_CODE[st.overallStatus] ?? '?',
    u: st.lastUpdatePostDateStruct?.date ?? '',
    io: immunoFamilies(ivs),
    bm: biomarkers([title, ...conds, ...(p.conditionsModule?.keywords ?? []), ...ivs.map(iv => iv.name)]),
    k,
  };
  if (closed) return rec;
  return Object.assign(rec, {
    sd: st.startDateStruct?.date ?? '',
    fp: st.studyFirstPostDateStruct?.date ?? '',
    c: conds.slice(0, 4).map(c => clip(c, 80)),
    iv: dedupeIv(ivs).slice(0, 6).map(iv => [clip(iv.name, 80), INTERVENTION_CODE[iv.type] ?? 'O']),
    a: age(p.eligibilityModule),
    sx: sex(p.eligibilityModule?.sex),
    g,
  });
}

function dedupeIv(ivs) {
  const seen = new Set();
  return ivs.filter(iv => { const key = (iv.name ?? '').toLowerCase(); if (!key || seen.has(key)) return false; seen.add(key); return true; });
}

/**
 * Picks which open trials go into the file. Not a ranking: it only makes sure every priority country
 * and every new trial is represented, then fills up with the most recently updated records.
 */
export function selectOpen(records, { cap, quota, newIds = new Set() }) {
  const byUpdate = [...records].sort((a, b) => (b.u || '').localeCompare(a.u || '') || a.i.localeCompare(b.i));
  const pick = new Map();
  for (const r of byUpdate) if (newIds.has(r.i)) pick.set(r.i, r);
  for (const cc of PRIORITY) {
    let n = 0;
    for (const r of byUpdate) {
      if (n >= quota) break;
      const row = r.k[cc];
      if (row && row[0] + row[1] > 0) { pick.set(r.i, r); n++; }
    }
  }
  for (const r of byUpdate) { if (pick.size >= cap) break; pick.set(r.i, r); }
  return [...pick.values()].sort((a, b) => (b.u || '').localeCompare(a.u || '') || a.i.localeCompare(b.i));
}

/**
 * Hospitals with open sites, per priority country: { IN: Map(facilityKey -> { f, c, t: Map(id -> [id, type, open]) }) }.
 * Call once per study per cancer type.
 */
export function addFacilities(acc, study, typeKey) {
  const p = study.protocolSection ?? {};
  const id = p.identificationModule?.nctId;
  for (const l of p.contactsLocationsModule?.locations ?? []) {
    if (!OPEN.includes(l.status)) continue;
    const cc = COUNTRIES[l.country];
    if (!cc || !PRIORITY.includes(cc) || !l.facility) continue;
    const name = l.facility.replace(/\s*\(\s*Site[^)]*\)\s*$/i, '').trim();
    const key = `${name.toLowerCase()}|${(l.city ?? '').toLowerCase()}`;
    const country = (acc[cc] ??= new Map());
    const fac = country.get(key) ?? { f: clip(name, 120), c: l.city ?? '', t: new Map() };
    const prev = fac.t.get(id);
    const types = new Set(prev ? prev[1].split(',') : []); types.add(typeKey);
    fac.t.set(id, [id, [...types].sort().join(','), l.status === 'RECRUITING' ? 1 : 2]);
    country.set(key, fac);
  }
}

/** Facilities file for one country: capped, then sorted by city and name (never ranked). */
export function facilitiesFile(map, { maxFacilities, maxTrials }) {
  const list = [...(map ?? new Map()).values()];
  // Keep the places with the most open trials when we must cut, then show them in plain alphabetical order.
  const kept = list.sort((a, b) => b.t.size - a.t.size || a.f.localeCompare(b.f)).slice(0, maxFacilities);
  return {
    total: list.length,
    shown: kept.length,
    items: kept
      .map(x => ({ f: x.f, c: x.c, n: x.t.size, t: [...x.t.values()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, maxTrials) }))
      .sort((a, b) => a.c.localeCompare(b.c) || a.f.localeCompare(b.f)),
  };
}

/**
 * Status changes since the last run.
 * prev: { id: statusCode } from yesterday. now: { id: statusCode } for today.
 * Opened: was N (not yet recruiting), now R. Closed: was R or N, now a closed code.
 * A trial missing today is ignored (it may simply have left the search), so nothing is guessed.
 */
export function statusChanges(prev, now) {
  const opened = []; const closed = [];
  if (!prev) return { opened, closed };
  for (const [id, s] of Object.entries(now)) {
    const was = prev[id];
    if (!was || was === s) continue;
    if (was === 'N' && s === 'R') opened.push({ i: id, from: was, to: s });
    else if ((was === 'R' || was === 'N') && 'ACTWS'.includes(s)) closed.push({ i: id, from: was, to: s });
  }
  return { opened, closed };
}

/** Which of our cancer types a free text (approval title, therapeutic area) is about. */
const TYPE_WORDS = {
  breast: /breast/i, lung: /lung|nsclc|sclc|mesothelioma/i, colorectal: /colorectal|colon|rectal|bowel/i, cervical: /cervi/i,
  ovarian: /ovar|fallopian|peritoneal/i, prostate: /prostat/i, headneck: /head and neck|oral|nasophar|oropharyn|laryn|salivary|squamous cell carcinoma of the head/i,
  stomach: /stomach|gastric|gastroesophageal|oesophag|esophag/i, liver: /hepatocellular|liver/i, pancreatic: /pancrea/i,
  biliary: /biliary|bile duct|cholangio|gallbladder/i, leukaemia: /leuk|myelodysplastic|myelofibrosis|polycythemia/i,
  lymphoma: /lymphoma/i, myeloma: /myeloma/i, brain: /glioma|glioblastoma|brain|astrocytoma|medulloblastoma/i, thyroid: /thyroid/i,
  kidney: /renal|kidney/i, bladder: /bladder|urothelial/i, melanoma: /melanoma|skin|merkel|basal cell/i,
  sarcoma: /sarcoma|gastrointestinal stromal|gist|tenosynovial|giant cell tumou?r/i, childhood: /pediatric|paediatric|children|neuroblastoma/i,
};
export const typesFor = text => Object.entries(TYPE_WORDS).filter(([, re]) => re.test(text ?? '')).map(([k]) => k);
