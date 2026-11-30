// New official approvals in oncology, from the agencies' own published listings.
// We keep only the agency's own short headline or names, the date and the link. No article text is copied.
import { typesFor } from './transform.mjs';

export const FDA_URL = 'https://www.fda.gov/drugs/resources-information-approved-drugs/oncology-cancer-hematologic-malignancies-approval-notifications';
export const EMA_URL = 'https://www.ema.europa.eu/en/documents/report/medicines-output-medicines_json-report_en.json';

const decode = s => s
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;|&lsquo;/g, "'")
  .replace(/&ndash;|&mdash;|[\u2013\u2014]/g, ', ')
  .replace(/\s+/g, ' ').trim();

/**
 * FDA "Oncology (Cancer)/Hematologic Malignancies Approval Notifications" table rows:
 * <tr><td><a href="...">Headline</a></td><td>Description</td><td>MM/DD/YYYY</td></tr>
 * Returns [{ src, kind, name, date, url, types }] newer than `since` (YYYY-MM-DD).
 */
export function parseFda(html, since) {
  const out = [];
  for (const row of html.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const a = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(row);
    const d = /(\d{1,2})\/(\d{1,2})\/(\d{4})\s*<\/td>/.exec(row);
    if (!a || !d) continue;
    const date = `${d[3]}-${d[1].padStart(2, '0')}-${d[2].padStart(2, '0')}`;
    if (date < since) continue;
    const url = a[1].startsWith('http') ? a[1] : `https://www.fda.gov${a[1]}`;
    if (!/^https:\/\/www\.fda\.gov\//.test(url)) continue;
    const name = decode(a[2]);
    if (!name) continue;
    out.push({ src: 'FDA', kind: 'fda', name, date, url, types: typesFor(name) });
  }
  return dedupe(out);
}

const dmy = s => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s ?? ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const ONC = /neoplasm|carcinoma|lymphoma|leuk|myeloma|melanoma|sarcoma|glioma|tumou?r|myelodysplastic|myelofibrosis|blastoma|mesothelioma/i;

/**
 * EMA medicines file: new oncology medicines that were authorised in the EU, or got a positive CHMP opinion,
 * since `since`. Generics and biosimilars are left out so the list is about new medicines.
 */
export function parseEma(json, since) {
  const rows = Array.isArray(json) ? json : json?.data;
  if (!Array.isArray(rows)) throw new Error('EMA file has no data array');
  const out = [];
  for (const r of rows) {
    if (r.category !== 'Human' || r.generic === 'Yes' || r.biosimilar === 'Yes') continue;
    const area = r.therapeutic_area_mesh ?? '';
    const atc = r.atc_code_human ?? '';
    if (!(atc.startsWith('L01') || atc.startsWith('L02') || ONC.test(area))) continue;
    const substance = (r.international_non_proprietary_name_common_name || r.active_substance || '').trim();
    const what = area.split(';').map(s => s.trim()).filter(Boolean).slice(0, 3).join(', ');
    const name = [r.name_of_medicine, substance && substance.toLowerCase() !== (r.name_of_medicine ?? '').toLowerCase() ? `(${substance})` : '']
      .filter(Boolean).join(' ');
    const url = r.medicine_url;
    if (!url || !/^https:\/\/www\.ema\.europa\.eu\//.test(url)) continue;
    const auth = dmy(r.marketing_authorisation_date) || dmy(r.european_commission_decision_date);
    const opinion = dmy(r.opinion_adopted_date);
    if (r.medicine_status === 'Authorised' && auth && auth >= since) {
      out.push({ src: 'EMA', kind: 'ema-authorised', name, what, date: auth, url, types: typesFor(area) });
    } else if (r.medicine_status === 'Opinion' && r.opinion_status === 'Positive' && opinion && opinion >= since) {
      out.push({ src: 'EMA', kind: 'ema-opinion', name, what, date: opinion, url, types: typesFor(area) });
    }
  }
  return dedupe(out);
}

function dedupe(list) {
  const seen = new Set();
  return list.filter(x => { const k = `${x.src}|${x.url}|${x.kind}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
}
