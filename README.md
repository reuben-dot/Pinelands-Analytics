# Pinelands Analytics

Corporate bond analysis on the equity-alpha BigQuery data (`Source_Tables.Universal_NOCOLLT`), behind a site password.

| Page | What it shows |
|---|---|
| `/` | Landing page linking the analyses |
| `/relative-value` | Four-quadrant scatter of on-the-run benchmark bonds: z-score vs benchmark (x) against own spread percentile (y), over 3m / 6m / 1y |
| `/movers` | Top movers over 5, 10, 20 or 60 trading days, both directions: spread change (bp) for investment grade, price change (points) for high yield |
| `/basis` | Bond–CDS basis for CDX IG/HY names (`Universal_Basis`): names 2σ+ from their 6m / 1y / 2y norm, a range chart of every name against its normal band, and a basis history chart per issuer showing the 5y benchmark bond paired on each date |
| `/curves` | CDS curves from `CDS_Data_CLEAN` (senior USD), CDX IG and HY constituents only (membership from `Universal_Basis` on the as-of date): 5y points upfront (x) against 5y − 2y points upfront (y), then each name's 5y − 2y history, most dislocated vs its own 6m / 1y / 2y history first. Filters: index (CDX IG / HY), rating (Markit implied), running coupon, sector, min 5y spread |

Both analyses share the same filters: sector, grade (investment grade picks Aaa–Baa and the 10y; high yield picks Ba and below and the 5y), rating bucket, benchmark tenor (5y, 10y, 30y), ticker/issuer search, and the as-of date. "Clear all filters" resets them.

## Relative value page

- **x axis:** z-score against the benchmark index over the chosen window (3m, 6m or 1y), capped at −3 to 3
- **y axis:** the bond's own spread percentile over the same window, 0 to 100
- **colour:** sector (17 Bloomberg L3 sectors folded into 8 colour groups)
- **hover:** full description, issuer, sector, rating, OAS vs benchmark, 1m change, price, yield, duration, size, CUSIP
- **filters:** sector, grade (investment grade picks Aaa–Baa and the 10y; high yield picks Ba and below and the 5y), rating bucket, benchmark tenor (5y, 10y, 30y), z-score and percentile ranges, ticker/issuer search; sortable table below

Data comes live from BigQuery (`equity-alpha.Source_Tables.Universal_NOCOLLT`) through a server route, so no credentials reach the browser.

## How it fits together

```
browser ──► /api/bonds or /api/movers ?date=YYYY-MM-DD ──► BigQuery (read-only service account, keyless via Vercel OIDC)
   │              (cached 6h at Vercel's edge)
   └─ components/BondChart.tsx  — ECharts scatter, filters, table (all client-side)
```

| File | What it does |
|---|---|
| `lib/bigquery.ts` | Keyless BigQuery client (Vercel OIDC → Workload Identity Federation) and table settings |
| `app/api/bonds/route.ts` | Relative value: parameterised query for one date; on-the-run bonds only |
| `app/api/movers/route.ts` | Top movers: each bond's OAS and price now vs 5/10/20/60 trading days back (dates present in the table) |
| `components/Movers.tsx` | Movers filters, summary figures and the two ranked tables |
| `lib/basis.ts` | Basis types, norm windows, minimum history per window, z-score |
| `app/api/basis/route.ts` | Paired names on the as-of date with basis mean / std / count over 6m, 1y, 2y |
| `app/api/basis/series/route.ts` | Daily basis history (with the paired bond each day) for up to 60 names |
| `components/Basis.tsx` | Basis filters, highlights, range chart and per-issuer small multiples |
| `lib/cds.ts`, `lib/curves.ts` | CDS table settings, daily 2y/5y query, curves types and z-score |
| `app/api/curves/route.ts`, `app/api/curves/series/route.ts` | Curve snapshot with slope stats; slope history for up to 60 names |
| `components/Curves.tsx` | Curves filters, scatter and per-name slope history |
| `middleware.ts` | Site password on every page and API route |
| `components/BondChart.tsx` | Chart, filters, quadrant counts, table |
| `lib/bonds.ts` | Types, sector colour groups, rating buckets, labels |

## Setup

The app signs in to Google **without a key**: Vercel gives each deployment a short-lived OIDC token, and Google's Workload Identity Federation exchanges it for access as a read-only service account. (The organization blocks service account keys, and this is the safer setup anyway.)

### 1. Read-only service account (done)

`pinelands-analytics-reader@equity-alpha.iam.gserviceaccount.com` exists and has **BigQuery Data Viewer** on `Source_Tables` and `Snapshots`. It also needs to run query jobs:

```bash
gcloud projects add-iam-policy-binding equity-alpha \
  --member serviceAccount:pinelands-analytics-reader@equity-alpha.iam.gserviceaccount.com \
  --role roles/bigquery.jobUser --condition None
```

### 2. Turn on OIDC in Vercel

Vercel → the pinelands-analytics project → **Settings → Security → Secure backend access with OIDC federation** → enable, issuer mode **Team**. Note your **team slug** (the part after vercel.com/ in your dashboard URL).

### 3. Trust Vercel in Google Cloud (Cloud Shell)

```bash
PROJECT=equity-alpha
TEAM=<your-vercel-team-slug>
PROJECT_NUMBER=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
SA=pinelands-analytics-reader@$PROJECT.iam.gserviceaccount.com

gcloud iam workload-identity-pools create vercel --project $PROJECT \
  --location global --display-name "Vercel"

gcloud iam workload-identity-pools providers create-oidc vercel --project $PROJECT \
  --location global --workload-identity-pool vercel \
  --issuer-uri "https://oidc.vercel.com/$TEAM" \
  --allowed-audiences "https://vercel.com/$TEAM" \
  --attribute-mapping "google.subject=assertion.sub,attribute.project=assertion.project" \
  --attribute-condition "assertion.project == 'pinelands-analytics'"

# Only this Vercel project may act as the reader account
gcloud iam service-accounts add-iam-policy-binding $SA --project $PROJECT \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/vercel/attribute.project/pinelands-analytics"

echo "GCP_PROJECT_NUMBER=$PROJECT_NUMBER"
```

### 4. Vercel environment variables

Project → Settings → Environment Variables (Production and Preview):

| Name | Value |
|---|---|
| `GCP_PROJECT_NUMBER` | printed by the last command above |
| `GCP_SERVICE_ACCOUNT_EMAIL` | `pinelands-analytics-reader@equity-alpha.iam.gserviceaccount.com` |
| `GCP_WORKLOAD_IDENTITY_POOL_ID` | `vercel` |
| `GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID` | `vercel` |
| `BQ_PROJECT` | `equity-alpha` |
| `BQ_DATASET` / `BQ_TABLE` | optional; default `Source_Tables` / `Universal_NOCOLLT`. Use `Snapshots` / `Universal_NOCOLLT_20260904` for the frozen snapshot. |

Then redeploy.

### 5. Site password

Every page and `/api` route asks for a username and password (`middleware.ts`). Set both in Vercel → Settings → Environment Variables, then redeploy:

| Name | Value |
|---|---|
| `SITE_USERNAME` | a username of your choice |
| `SITE_PASSWORD` | a long random password |

If either is missing the site refuses everyone. The data comes from licensed Bloomberg/Markit feeds, so keep the site behind this (or a proper sign-in) at all times.

### Local development

```bash
npm install
npx vercel link && npx vercel env pull .env.local   # brings down the OIDC token and settings
npm run dev
```

## Data notes

- The pipeline stopped receiving new data in late Aug 2026; the last good market date is **2026-09-04** (the page's default). 2026-09-07 was Labor Day and repeats 9/4's values.
- Snapshots of the pipeline output as of that date are in `equity-alpha.Snapshots`, outside the nightly rebuild: `Universal_NOCOLLT_20260904`, `Universal_1stLIEN_20260904`, `Universal_2ndLIEN_20260904`, `Universal_Basis_20260904`, `CDS_Data_CLEAN_20260904`, `Universal_CDX_Issuers_20260904`. Set `BQ_DATASET=Snapshots` with `BQ_TABLE` / `BQ_BASIS_TABLE` to read them.
- Basis = 5y CDS conventional spread − OAS of the paired ~5y benchmark bond. The paired bond rolls over time (most names used 2–4 bonds over two years), which shows as dotted lines on the issuer charts. On 2026-09-07 (Labor Day) Markit published CDS but the bond leg is a copy of 9/4, so that day's basis is unreliable.
- Each query scans roughly 0.75 GB (the table is clustered by ticker, not partitioned by date), so about half a cent per uncached load on on-demand pricing.
- Quadrant labels assume `z_*` measures the bond's spread against its benchmark index and `OAS_percentile_CUSIP_*` measures the bond's own outright spread history.
