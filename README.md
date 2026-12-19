# Pinelands Analytics — Bond relative value

A single-page Next.js app that plots on-the-run 5, 10 and 30-year benchmark bonds on a four-quadrant chart:

- **x axis:** z-score against the benchmark index over the chosen window (3m, 6m or 1y), capped at −3 to 3
- **y axis:** the bond's own spread percentile over the same window, 0 to 100
- **colour:** sector (17 Bloomberg L3 sectors folded into 8 colour groups)
- **hover:** full description, issuer, sector, rating, OAS vs benchmark, 1m change, price, yield, duration, size, CUSIP
- **filters:** sector, grade (investment grade picks Aaa–Baa and the 10y; high yield picks Ba and below and the 5y), rating bucket, benchmark tenor (5y, 10y, 30y), z-score and percentile ranges, ticker/issuer search; sortable table below

Data comes live from BigQuery (`equity-alpha.Source_Tables.Universal_NOCOLLT`) through a server route, so no credentials reach the browser.

## How it fits together

```
browser ──► /api/bonds?date=YYYY-MM-DD ──► BigQuery (read-only service account)
   │              (cached 6h at Vercel's edge)
   └─ components/BondChart.tsx  — ECharts scatter, filters, table (all client-side)
```

| File | What it does |
|---|---|
| `app/api/bonds/route.ts` | Parameterised query for one date; on-the-run bonds only; returns JSON |
| `components/BondChart.tsx` | Chart, filters, quadrant counts, table |
| `lib/bonds.ts` | Types, sector colour groups, rating buckets, labels |

## Setup

### 1. Read-only service account (one time, in Google Cloud)

Run in Cloud Shell or anywhere `gcloud` is signed in as a project owner:

```bash
PROJECT=equity-alpha
SA=pinelands-analytics-reader@$PROJECT.iam.gserviceaccount.com

gcloud iam service-accounts create pinelands-analytics-reader --project $PROJECT \
  --display-name "Pinelands Analytics web app (read-only)"

# Can run query jobs in the project…
gcloud projects add-iam-policy-binding $PROJECT \
  --member serviceAccount:$SA --role roles/bigquery.jobUser

# …and read only the datasets the app needs.
bq add-iam-policy-binding --member serviceAccount:$SA \
  --role roles/bigquery.dataViewer $PROJECT:Source_Tables
bq add-iam-policy-binding --member serviceAccount:$SA \
  --role roles/bigquery.dataViewer $PROJECT:Snapshots

# Key for Vercel
gcloud iam service-accounts keys create key.json --iam-account $SA
```

If key creation is refused, the organization has the `iam.disableServiceAccountKeyCreation` policy on (common for new orgs). Either allow keys for this project, or switch to Workload Identity Federation with Vercel's OIDC tokens.

Delete `key.json` from your machine once it's in Vercel.

### 2. Vercel

1. Import this repo in Vercel (framework: Next.js, defaults are fine).
2. Add environment variables (Production and Preview):
   - `GCP_SERVICE_ACCOUNT_KEY` — the entire contents of `key.json`
   - `BQ_PROJECT` — `equity-alpha`
   - `BQ_DATASET` / `BQ_TABLE` — optional; defaults to `Source_Tables` / `Universal_NOCOLLT`. Set them to `Snapshots` / `Universal_NOCOLLT_20260904` to read the frozen snapshot.
3. Deploy.

### Local development

```bash
cp .env.example .env.local   # paste the key JSON on one line
npm install
npm run dev
```

## Data notes

- The pipeline stopped receiving new data in late Aug 2026; the last good market date is **2026-09-04** (the page's default). 2026-09-07 was Labor Day and repeats 9/4's values.
- A snapshot of the pipeline output as of that date is in `equity-alpha.Snapshots` (`Universal_NOCOLLT_20260904`, `Universal_1stLIEN_20260904`, `Universal_2ndLIEN_20260904`), outside the nightly rebuild.
- Each query scans roughly 0.75 GB (the table is clustered by ticker, not partitioned by date), so about half a cent per uncached load on on-demand pricing.
- Quadrant labels assume `z_*` measures the bond's spread against its benchmark index and `OAS_percentile_CUSIP_*` measures the bond's own outright spread history.
