// Everything the daily build looks for lives here, so it can be read and changed in one place.

export const SCHEMA = 1;
export const CT_API = 'https://clinicaltrials.gov/api/v2/studies';

// One file per cancer type. `cond` is sent as query.cond (ClinicalTrials.gov expands synonyms itself).
// `adv` is extra filter.advanced (Essie syntax), joined with AND to the interventional filter.
export const CANCER_TYPES = [
  { key: 'breast', label: 'Breast cancer', cond: 'breast cancer' },
  { key: 'lung', label: 'Lung cancer', cond: 'lung cancer' },
  { key: 'colorectal', label: 'Bowel (colorectal) cancer', cond: 'colorectal cancer' },
  { key: 'cervical', label: 'Cervical cancer', cond: 'cervical cancer' },
  { key: 'ovarian', label: 'Ovarian cancer', cond: 'ovarian cancer' },
  { key: 'prostate', label: 'Prostate cancer', cond: 'prostate cancer' },
  { key: 'headneck', label: 'Head and neck or mouth cancer', cond: 'head and neck cancer OR oral cancer' },
  { key: 'stomach', label: 'Stomach cancer', cond: 'stomach cancer' },
  { key: 'liver', label: 'Liver cancer', cond: 'liver cancer' },
  { key: 'pancreatic', label: 'Pancreatic cancer', cond: 'pancreatic cancer' },
  { key: 'biliary', label: 'Bile duct and gallbladder cancer', cond: 'cholangiocarcinoma OR bile duct cancer OR gallbladder cancer' },
  { key: 'leukaemia', label: 'Leukaemia', cond: 'leukemia' },
  { key: 'lymphoma', label: 'Lymphoma', cond: 'lymphoma' },
  { key: 'myeloma', label: 'Myeloma', cond: 'multiple myeloma' },
  { key: 'brain', label: 'Brain tumours', cond: 'brain tumor OR glioma OR glioblastoma' },
  { key: 'thyroid', label: 'Thyroid cancer', cond: 'thyroid cancer' },
  { key: 'kidney', label: 'Kidney cancer', cond: 'kidney cancer OR renal cell carcinoma' },
  { key: 'bladder', label: 'Bladder cancer', cond: 'bladder cancer OR urothelial carcinoma' },
  { key: 'melanoma', label: 'Melanoma and skin cancer', cond: 'melanoma OR skin cancer' },
  { key: 'sarcoma', label: 'Sarcoma', cond: 'sarcoma' },
  // Trials that accept children (lowest age 17 or under).
  { key: 'childhood', label: 'Childhood cancers', cond: 'cancer OR neoplasm OR tumor OR leukemia OR lymphoma', adv: 'AREA[MinimumAge]RANGE[MIN, 17 years]' },
];

// Countries we count sites for. Registry country names map to ISO codes.
export const COUNTRIES = {
  'India': 'IN', 'United Arab Emirates': 'AE', 'Saudi Arabia': 'SA', 'Bahrain': 'BH', 'Oman': 'OM', 'Qatar': 'QA', 'Kuwait': 'KW',
  'Egypt': 'EG', 'Bangladesh': 'BD', 'Philippines': 'PH', 'Spain': 'ES', 'France': 'FR', 'Germany': 'DE', 'Italy': 'IT',
  'Portugal': 'PT', 'Brazil': 'BR', 'United Kingdom': 'GB', 'United States': 'US',
  // Neighbours, so "nearby region" filters have something to show.
  'Pakistan': 'PK', 'Sri Lanka': 'LK', 'Nepal': 'NP', 'Jordan': 'JO', 'Lebanon': 'LB', 'Turkey (Türkiye)': 'TR', 'Turkey': 'TR',
  'Malaysia': 'MY', 'Singapore': 'SG', 'Thailand': 'TH', 'Canada': 'CA', 'Ireland': 'IE', 'Australia': 'AU',
};
// The countries people in the app most often come from: each gets a guaranteed share of every file,
// and a hospitals file of its own.
export const PRIORITY = ['IN', 'AE', 'SA', 'BH', 'OM', 'QA', 'KW', 'EG', 'BD', 'PH', 'ES', 'FR', 'DE', 'IT', 'PT', 'BR', 'GB', 'US'];

export const OPEN = ['RECRUITING', 'NOT_YET_RECRUITING'];
export const CLOSED = ['ACTIVE_NOT_RECRUITING', 'COMPLETED', 'TERMINATED', 'WITHDRAWN', 'SUSPENDED'];
export const STATUS_CODE = {
  RECRUITING: 'R', NOT_YET_RECRUITING: 'N', ACTIVE_NOT_RECRUITING: 'A', COMPLETED: 'C', TERMINATED: 'T', WITHDRAWN: 'W', SUSPENDED: 'S',
  ENROLLING_BY_INVITATION: 'I',
};

export const INTERVENTION_CODE = {
  DRUG: 'D', BIOLOGICAL: 'B', RADIATION: 'R', PROCEDURE: 'P', GENETIC: 'G', DEVICE: 'V', BEHAVIORAL: 'H',
  DIAGNOSTIC_TEST: 'X', DIETARY_SUPPLEMENT: 'S', COMBINATION_PRODUCT: 'C', OTHER: 'O',
};
// Immunotherapy flags only look at these intervention types (a PD-L1 test is not a PD-L1 medicine).
export const IO_TYPES = new Set(['DRUG', 'BIOLOGICAL', 'GENETIC', 'COMBINATION_PRODUCT', 'OTHER']);

/**
 * Immunotherapy families, matched against intervention names and other names (case insensitive).
 * The family codes are what the app filters on:
 *   cpi  immune checkpoint inhibitors (PD-1, PD-L1, CTLA-4, LAG-3)
 *   cart CAR T-cell therapy
 *   bite bispecific T-cell engagers
 *   vax  cancer treatment vaccines
 *   ov   oncolytic virus therapy
 *   til  tumour-infiltrating lymphocyte therapy
 *   cell other immune cell therapies (NK cells, TCR T cells, CIK)
 * Drug names are the international nonproprietary names of approved or late stage agents in each class.
 */
export const IO_KEYWORDS = {
  cpi: [
    'pembrolizumab', 'nivolumab', 'cemiplimab', 'dostarlimab', 'retifanlimab', 'toripalimab', 'tislelizumab', 'sintilimab',
    'camrelizumab', 'penpulimab', 'serplulimab', 'zimberelimab', 'prolgolimab', 'spartalizumab', 'cetrelimab', 'balstilimab',
    'atezolizumab', 'durvalumab', 'avelumab', 'sugemalimab', 'adebrelimab', 'envafolimab', 'cosibelimab', 'socazolimab', 'benmelstobart',
    'ipilimumab', 'tremelimumab', 'relatlimab', 'fianlimab', 'cadonilimab', 'ivonescimab', 'iparomlimab', 'tuvonralimab', 'ql1706',
    'volrustomig', 'rilvegostomig', 'botensilimab',
    'anti-pd-1', 'anti pd-1', 'anti-pd1', 'pd-1 inhibitor', 'pd-1 antibody', 'anti-pd-l1', 'anti pd-l1', 'pd-l1 inhibitor', 'pd-l1 antibody',
    'anti-ctla-4', 'ctla-4 inhibitor', 'anti-lag-3', 'lag-3 inhibitor', 'checkpoint inhibitor', 'keytruda', 'opdivo', 'tecentriq', 'imfinzi', 'yervoy',
  ],
  cart: [
    'car-t', 'car t', 'cart cell', 'cart-cell', 'chimeric antigen receptor', 'tisagenlecleucel', 'axicabtagene', 'lisocabtagene',
    'idecabtagene', 'ciltacabtagene', 'brexucabtagene', 'obecabtagene', 'relmacabtagene', 'equecabtagene', 'zevorcabtagene', 'anbalcabtagene',
  ],
  bite: [
    'blinatumomab', 'teclistamab', 'elranatamab', 'talquetamab', 'linvoseltamab', 'mosunetuzumab', 'glofitamab', 'epcoritamab',
    'odronextamab', 'tarlatamab', 'tebentafusp', 'xaluritamig', 'pasritamig', 'etentamig', 't cell engager', 't-cell engager', 'bite ',
    'bispecific t',
  ],
  vax: ['vaccine', 'sipuleucel', 'dendritic cell', 'mrna-4157', 'intismeran', 'autogene cevumeran', 'neoantigen'],
  ov: ['oncolytic', 'talimogene', 't-vec', 'vusolimogene', 'cretostimogene', 'nadofaragene', 'rp1 '],
  til: ['tumor infiltrating lymphocyte', 'tumor-infiltrating lymphocyte', 'tumour infiltrating lymphocyte', 'tumour-infiltrating lymphocyte', 'lifileucel', 'til therapy', ' til '],
  cell: ['nk cell', 'natural killer', 'tcr-t', 'tcr t cell', 't cell receptor', 't-cell receptor', 'cytokine-induced killer', 'cik cell', 'afamitresgene', 'gamma delta t'],
};

/**
 * Biomarkers mentioned in the title, conditions, keywords or intervention names.
 * Gene symbols match case sensitively as whole words; phrases match case insensitively.
 * PD-L1 counts only when used as a test result word (positive, high, expression, CPS, TPS), not as a drug target.
 */
// Vaccines that prevent infections are not cancer treatment vaccines.
export const VAX_EXCLUDE = /\b(hpv|papilloma|gardasil|cervarix|influenza|flu|covid|sars|zoster|shingrix|pneumococcal|hepatitis b|rsv|measles|tetanus)\b/i;

export const BIOMARKERS = {
  EGFR: [/\bEGFR\b/],
  ALK: [/\bALK\b/],
  HER2: [/\bHER-?2\b/i, /\bERBB2\b/],
  KRAS: [/\bKRAS\b/i],
  BRAF: [/\bBRAF\b/i],
  MSI: [/\bMSI(-H|-high)?\b/, /microsatellite instab/i, /mismatch repair/i, /\bdMMR\b/],
  TMB: [/\bTMB\b/, /tumou?r mutational burden/i],
  'PD-L1': [/PD-?L1\s*(\+|positive|negative|high|low|expressi|status|CPS|TPS|≥|>=|>)/i, /(CPS|TPS)\s*(≥|>=|>)/],
  BRCA: [/\bBRCA[12]?\b/i, /\bgBRCA/i],
  FGFR2: [/\bFGFR2\b/],
  IDH1: [/\bIDH1\b/, /\bIDH\b/],
  MDM2: [/\bMDM2\b/],
  NTRK: [/\bNTRK[123]?\b/, /\bTRK fusion/i],
  RET: [/\bRET\b(?!\w)/],
  ROS1: [/\bROS1\b/],
  MET: [/\bMET\b(?!\w)/, /\bc-MET\b/i, /MET exon 14/i],
};

// Size limits. The build shrinks the per type caps until everything fits the budget.
export const CAPS = { openPerType: 400, closedPerType: 60, quotaPerCountry: 40, newPerType: 8, facilitiesPerCountry: 150, trialsPerFacility: 15 };
export const BUDGET_BYTES = 6_000_000;
export const CLOSED_WINDOW_DAYS = 90;
export const NEW_WINDOW_DAYS = 7;
export const CHANGE_KEEP_DAYS = 7;
export const APPROVAL_WINDOW_DAYS = 90;
