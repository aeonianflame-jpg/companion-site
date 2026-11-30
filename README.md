# companion-site

Free daily data for the cancer patient and family companion app. A GitHub Action runs once a day, builds small JSON files from official sources, and publishes them to the `gh-pages` branch (GitHub Pages). No servers, no keys, no paid services.

Nothing here is medical advice. Listings are made automatically and are not reviewed by a doctor. Only a person's own oncologist can say whether a trial or medicine fits them.

## Sources

| Data | Source | How |
| --- | --- | --- |
| Open, opening soon and recently closed trials | [ClinicalTrials.gov API v2](https://clinicaltrials.gov/data-api/api) (US National Library of Medicine) | `/api/v2/studies` with `query.cond`, `filter.overallStatus`, `filter.advanced` (interventional only; closed ones updated in the last 90 days), `fields=` to keep payloads small, `pageSize=200`, `pageToken` paging, one request about every 1.3 s |
| FDA oncology approvals | [FDA Oncology (Cancer)/Hematologic Malignancies Approval Notifications](https://www.fda.gov/drugs/resources-information-approved-drugs/oncology-cancer-hematologic-malignancies-approval-notifications) | the page's table; only the FDA headline, date and link are kept |
| EU authorisations and CHMP positive opinions | [EMA medicines JSON](https://www.ema.europa.eu/en/about-us/about-website/download-website-data-json-data-format) | `medicines-output-medicines_json-report_en.json`; oncology (ATC L01/L02 or cancer MeSH area), no generics or biosimilars. Source: EMA |

Left out on purpose: WHO ICTRP (its web service needs an agreement and is not currently available) and CTRI India (no machine readable access). The app links people to CTRI search instead.

## Files (on gh-pages)

- `data/meta.json`: schema version, time, source status, counts per cancer type
- `data/whatsnew.json`: new trials in the last 7 days per type, trials that opened or closed (kept for 7 days), approvals from the last 90 days
- `data/trials/<type>.json`: open and recently closed trials for one cancer type
- `data/hospitals/<country>.json`: places with open trial sites, per priority country
- `state/status.json`: yesterday's statuses, used to spot changes

Field meanings are documented in `scripts/transform.mjs`. Cancer types, countries, the immunotherapy keyword list and the biomarker patterns are in `scripts/config.mjs`.

## Safety rules in the build

- Retries with backoff, timeouts, `Retry-After` respected.
- A cancer type that fails, or returns an empty list when yesterday had trials, keeps yesterday's file and is marked `stale`.
- A source that fails keeps its last items. Every file is parsed back before it is written.
- Caps shrink until all `data/` files fit in about 1.5 MB. The branch is replaced by one commit each day, so history does not grow.

## Run locally

```
npm test                       # unit and two day build tests on recorded data
node scripts/build.mjs --out out [--prev path/to/old/site]
```

## Set up (once)

1. Create the public repository and push `main`.
2. Actions run on the schedule, or start one from the Actions tab (`workflow_dispatch`).
3. After the first run, Settings, Pages: deploy from branch `gh-pages`, folder `/`.
