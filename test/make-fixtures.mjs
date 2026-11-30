// Builds two days of recorded inputs for tests and for the app's QA build.
// Real records: trimmed copies of ClinicalTrials.gov API v2 responses recorded on 2026-11-30
// (NCT06422143, NCT07105748, NCT07291947, NCT07640048, and the closed breast list in ct_closed_breast.json).
// Records whose title starts with "[Test record]" are made up to exercise filters; their ids start NCT99.
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FX = join(HERE, 'fixtures');

const st = (overall, { start = '2025-01-01', first = '2025-01-01', update = '2026-11-01' } = {}) => ({
  overallStatus: overall, startDateStruct: { date: start, type: 'ACTUAL' }, studyFirstPostDateStruct: { date: first, type: 'ACTUAL' },
  lastUpdatePostDateStruct: { date: update, type: 'ACTUAL' },
});
const loc = (facility, city, country, status) => ({ facility, city, country, status });
const study = (id, title, status, extra = {}) => ({
  protocolSection: {
    identificationModule: { nctId: id, briefTitle: title },
    statusModule: status,
    conditionsModule: { conditions: extra.conditions ?? [], keywords: extra.keywords },
    designModule: { phases: extra.phases },
    armsInterventionsModule: { interventions: extra.interventions ?? [] },
    eligibilityModule: { sex: extra.sex ?? 'ALL', minimumAge: extra.min ?? '18 Years', maximumAge: extra.max },
    contactsLocationsModule: { locations: extra.locations ?? [] },
  },
});

// Real: NCT06422143 (lung), locations trimmed to the countries the app cares about.
const lungReal = study('NCT06422143', 'Pembrolizumab With or Without Maintenance Sacituzumab Tirumotecan (Sac-TMT; MK-2870) in Metastatic Squamous Non-small Cell Lung Cancer (NSCLC) [MK-2870-023]',
  st('RECRUITING', { start: '2024-06-10', first: '2024-05-20', update: '2026-11-27' }), {
    conditions: ['Non-small Cell Lung Cancer', 'NSCLC'], phases: ['PHASE3'],
    interventions: [
      { type: 'BIOLOGICAL', name: 'Pembrolizumab', otherNames: ['KEYTRUDA®', 'MK-3475', 'SCH 900475'] },
      { type: 'BIOLOGICAL', name: 'sac-TMT', otherNames: ['MK-2870', 'Sacituzumab tirumotecan'] },
      { type: 'DRUG', name: 'Carboplatin' }, { type: 'DRUG', name: 'Paclitaxel' }, { type: 'DRUG', name: 'Nab-paclitaxel' },
    ],
    locations: [
      loc('CARTI Cancer Center ( Site 0006)', 'Little Rock', 'United States', 'RECRUITING'),
      loc('Sharp Memorial Hospital ( Site 9544)', 'San Diego', 'United States', 'RECRUITING'),
      loc('Mid Florida Hematology and Oncology Center ( Site 0109)', 'Orange City', 'United States', 'COMPLETED'),
      loc('Hospital do Cancer de Pernambuco ( Site 0312)', 'Recife', 'Brazil', 'RECRUITING'),
      loc('Hospital Paulistano ( Site 0307)', 'São Paulo', 'Brazil', 'ACTIVE_NOT_RECRUITING'),
      loc('Clinique Clairval ( Site 0904)', 'Marseille', 'France', 'RECRUITING'),
      loc('Hôpital Saint-Louis ( Site 0906)', 'Paris', 'France', 'COMPLETED'),
      loc('Kliniken Essen-Mitte, Evangelische Huyssens-Stiftung ( Site 1001)', 'Essen', 'Germany', 'RECRUITING'),
      loc('Fondazione IRCCS Istituto Nazionale dei Tumori-Struttura Complessa Oncologia Medica 1 ( Site 1404)', 'Milan', 'Italy', 'RECRUITING'),
      loc('Hospital Universitari Vall d\'Hebron-Departamento de Oncologia- VHIO ( Site 1700)', 'Barcelona', 'Spain', 'RECRUITING'),
      loc('Cleveland Clinic Abu Dhabi ( Site 2650)', 'Abu Dhabi', 'United Arab Emirates', 'COMPLETED'),
      loc('Burjeel Medical City ( Site 2600)', 'Abu Dhabi', 'United Arab Emirates', 'COMPLETED'),
      loc('St Bartholomew\'s Hospital ( Site 1901)', 'London', 'United Kingdom', 'RECRUITING'),
      loc('Beijing Cancer Hospital ( Site 2411)', 'Beijing', 'China', 'ACTIVE_NOT_RECRUITING'),
      loc('Asan Medical Center ( Site 2105)', 'Seoul', 'South Korea', 'RECRUITING'),
    ],
  });

// Real: three cholangiocarcinoma trials (bile duct), as returned on 2026-11-30.
const biliaryReal = [
  study('NCT07105748', 'HAIC Combined With Camrelizumab Plus Rivoceranib for Advanced Mixed Hepatocellular-cholangiocarcinoma (HCC-CCA)',
    st('RECRUITING', { start: '2025-08-15', first: '2025-08-06', update: '2025-08-17' }), {
      conditions: ['Mixed Hepatocellular-cholangiocarcinoma'], phases: ['PHASE2'],
      interventions: [{ type: 'DRUG', name: 'Camrelizumab' }, { type: 'DRUG', name: 'Rivoceranib (Apatinib)' }, { type: 'PROCEDURE', name: 'HAIC' }],
      locations: [loc('Zhongshan Hospital, Fudan University', 'Shanghai', 'China', 'RECRUITING')],
    }),
  study('NCT07640048', 'Adjuvant Therapy for High-Risk Intrahepatic Cholangiocarcinoma: A Real-World Study',
    st('RECRUITING', { start: '2025-05-04', first: '2026-06-10', update: '2026-06-10' }), {
      conditions: ['Intrahepatic Cholangiocarcinoma (Icc)'],
      interventions: [{ type: 'DRUG', name: 'Adebrelimab' }, { type: 'DRUG', name: 'Gemcitabine' }, { type: 'DRUG', name: 'Cisplatin' }, { type: 'DRUG', name: 'S-1' }, { type: 'DRUG', name: 'Apatinib' }],
      locations: [loc('Peking Union Medical College Hospital (PUMCH)', 'Beijing', 'China', 'RECRUITING')],
    }),
  study('NCT07291947', 'PULSAR Combined With Immunotherapy and Chemotherapy',
    st('RECRUITING', { start: '2025-11-04', first: '2025-12-18', update: '2025-12-18' }), {
      conditions: ['Cholangiocarcinoma'], phases: ['PHASE1', 'PHASE2'], max: '75 Years',
      interventions: [{ type: 'DRUG', name: 'Iparomlimab and Tuvonralimab Injection (QL1706)', otherNames: ['chemotherapy'] }, { type: 'RADIATION', name: 'PULSAR' }],
      locations: [loc('West China Hospital', 'Chengdu', 'China', 'RECRUITING')],
    }),
];

// Made up, clearly marked, to cover the app's filters (country, region, immunotherapy, biomarkers, phases, soon, new).
function testBreast(day) {
  const d2 = day === 2;
  return [
    study('NCT99000001', '[Test record] A tablet medicine for HER2-positive breast cancer that has spread',
      st('RECRUITING', { first: '2026-11-27', update: '2026-11-28' }), {
        conditions: ['HER2-positive Breast Cancer', 'Metastatic Breast Cancer'], phases: ['PHASE2'], sex: 'FEMALE',
        interventions: [{ type: 'DRUG', name: 'Test medicine A' }, { type: 'DRUG', name: 'Trastuzumab' }],
        locations: [
          loc('Test Cancer Centre', 'Kochi', 'India', 'RECRUITING'), loc('Test Oncology Hospital', 'Mumbai', 'India', 'NOT_YET_RECRUITING'),
          loc('Test Medical City', 'Manama', 'Bahrain', 'RECRUITING'), loc('Test University Hospital', 'Riyadh', 'Saudi Arabia', 'RECRUITING'),
        ],
      }),
    study('NCT99000002', '[Test record] Pembrolizumab with chemotherapy before surgery for triple negative breast cancer, PD-L1 positive',
      st(d2 ? 'RECRUITING' : 'NOT_YET_RECRUITING', { first: '2026-10-02', update: d2 ? '2026-11-30' : '2026-11-20' }), {
        conditions: ['Triple Negative Breast Cancer'], phases: ['PHASE3'], sex: 'FEMALE',
        interventions: [{ type: 'BIOLOGICAL', name: 'Pembrolizumab' }, { type: 'DRUG', name: 'Paclitaxel' }, { type: 'PROCEDURE', name: 'Surgery' }],
        locations: [
          loc('Test Cancer Centre', 'Kochi', 'India', d2 ? 'RECRUITING' : 'NOT_YET_RECRUITING'),
          loc('Test Hospital Dubai', 'Dubai', 'United Arab Emirates', d2 ? 'RECRUITING' : 'NOT_YET_RECRUITING'),
          loc('Test Klinikum', 'Berlin', 'Germany', d2 ? 'RECRUITING' : 'NOT_YET_RECRUITING'),
        ],
      }),
    study('NCT99000003', '[Test record] CAR T cells for HER2 breast cancer that came back',
      st(d2 ? 'SUSPENDED' : 'RECRUITING', { first: '2025-03-01', update: d2 ? '2026-11-30' : '2026-11-10' }), {
        conditions: ['Breast Cancer'], phases: ['PHASE1'],
        interventions: [{ type: 'GENETIC', name: 'HER2 CAR-T cells' }],
        locations: [loc('Test Cancer Centre', 'Kochi', 'India', d2 ? 'SUSPENDED' : 'RECRUITING'), loc('Test Hospital', 'Cairo', 'Egypt', d2 ? 'SUSPENDED' : 'RECRUITING')],
      }),
    study('NCT99000004', '[Test record] Exercise and diet support during treatment for early breast cancer',
      st('RECRUITING', { first: '2024-02-01', update: '2026-09-01' }), {
        conditions: ['Breast Cancer'], phases: ['NA'],
        interventions: [{ type: 'BEHAVIORAL', name: 'Exercise programme' }, { type: 'DIETARY_SUPPLEMENT', name: 'Vitamin D' }],
        locations: [loc('Test General Hospital', 'London', 'United Kingdom', 'RECRUITING'), loc('Test Hospital', 'Madrid', 'Spain', 'RECRUITING'), loc('Test Hospital Manila', 'Manila', 'Philippines', 'RECRUITING')],
      }),
    study('NCT99000005', '[Test record] A vaccine treatment for BRCA related breast cancer, with a PD-1 medicine',
      st('RECRUITING', { first: '2026-11-25', update: '2026-11-26' }), {
        conditions: ['Breast Cancer', 'BRCA1 Mutation'], phases: ['PHASE1', 'PHASE2'], max: '70 Years',
        interventions: [{ type: 'BIOLOGICAL', name: 'Personal cancer vaccine' }, { type: 'BIOLOGICAL', name: 'Nivolumab' }],
        locations: [loc('Test Institut', 'Paris', 'France', 'RECRUITING'), loc('Test Centre', 'Toronto', 'Canada', 'RECRUITING'), loc('Test Hospital', 'Lisbon', 'Portugal', 'RECRUITING')],
      }),
  ];
}

const dump = (dir, name, studies) => writeFile(join(dir, name), JSON.stringify({ totalCount: studies.length, studies }));

export async function makeFixtures() {
  const closedBreast = JSON.parse(await readFile(join(FX, 'ct_closed_breast.json'), 'utf8'));
  const fda = join(FX, 'fda_onc.html');
  const ema = join(FX, 'ema_medicines.json');
  for (const day of [1, 2]) {
    const dir = join(FX, `run${day}`);
    await mkdir(dir, { recursive: true });
    const breastOpen = testBreast(day).filter(s => ['RECRUITING', 'NOT_YET_RECRUITING'].includes(s.protocolSection.statusModule.overallStatus));
    const breastClosedExtra = testBreast(day).filter(s => !['RECRUITING', 'NOT_YET_RECRUITING'].includes(s.protocolSection.statusModule.overallStatus));
    await dump(dir, 'breast.open.json', breastOpen);
    await dump(dir, 'breast.closed.json', [...breastClosedExtra, ...closedBreast.studies]);
    await dump(dir, 'lung.open.json', [lungReal]);
    await dump(dir, 'lung.closed.json', []);
    await dump(dir, 'biliary.open.json', biliaryReal);
    await dump(dir, 'biliary.closed.json', []);
    await copyFile(fda, join(dir, 'fda.html'));
    if (day === 1) await copyFile(ema, join(dir, 'ema.json'));
    // Day 2 has no EMA file, to prove a failed source keeps yesterday's items.
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await makeFixtures();
