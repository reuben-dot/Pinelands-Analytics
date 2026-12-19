import { BigQuery } from "@google-cloud/bigquery";
import { getVercelOidcToken } from "@vercel/functions/oidc";
import { ExternalAccountClient } from "google-auth-library";
import { NextResponse } from "next/server";
import type { Bond, BondsResponse } from "@/lib/bonds";

export const runtime = "nodejs";

const PROJECT = process.env.BQ_PROJECT || "equity-alpha";
const DATASET = process.env.BQ_DATASET || "Source_Tables";
const TABLE = process.env.BQ_TABLE || "Universal_NOCOLLT";
const DEFAULT_DATE = "2026-09-04";
const IDENT = /^[A-Za-z0-9_-]+$/;

let client: BigQuery | null = null;

// Keyless sign-in: Vercel issues a short-lived OIDC token for this deployment, Google's
// Workload Identity Federation swaps it for access as the read-only service account.
// (The organization blocks service account keys, so no key is stored anywhere.)
function bigquery(): BigQuery {
  if (client) return client;
  const projectNumber = process.env.GCP_PROJECT_NUMBER;
  const pool = process.env.GCP_WORKLOAD_IDENTITY_POOL_ID;
  const provider = process.env.GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID;
  const serviceAccount = process.env.GCP_SERVICE_ACCOUNT_EMAIL;
  if (!projectNumber || !pool || !provider || !serviceAccount) {
    throw new Error(
      "Missing GCP_PROJECT_NUMBER, GCP_WORKLOAD_IDENTITY_POOL_ID, GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID or GCP_SERVICE_ACCOUNT_EMAIL",
    );
  }
  const authClient = ExternalAccountClient.fromJSON({
    type: "external_account",
    audience: `//iam.googleapis.com/projects/${projectNumber}/locations/global/workloadIdentityPools/${pool}/providers/${provider}`,
    subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    token_url: "https://sts.googleapis.com/v1/token",
    service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${serviceAccount}:generateAccessToken`,
    subject_token_supplier: { getSubjectToken: getVercelOidcToken },
  });
  if (!authClient) throw new Error("Could not build Google credentials from the Vercel OIDC token");
  client = new BigQuery({ projectId: PROJECT, authClient });
  return client;
}

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const pct = (v: unknown): number | null => (v === null || v === undefined ? null : Math.round(Number(v) * 100));

export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date") || DEFAULT_DATE;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  }
  if (![PROJECT, DATASET, TABLE].every((s) => IDENT.test(s))) {
    return NextResponse.json({ error: "Invalid BigQuery table setting" }, { status: 500 });
  }

  // Only on-the-run bonds for at least one window; the client filters per window.
  const query = `
    SELECT Ticker, Security_Description, Issuer, QualityE, IssrClsL3, benchmark_name, Benchmark_Tenor,
           OAS_bp, benchmark_oas_bp, PriceE, YldWorstE, DurWrsMod, OutstE__USD, OAS_diff_CUSIP_1m,
           z_3m, z_6m, z_1y, OAS_percentile_CUSIP_3m, OAS_percentile_CUSIP_6m, OAS_percentile_CUSIP_1y,
           OTR_3m, OTR_6m, OTR_1y, Cusip
    FROM \`${PROJECT}.${DATASET}.${TABLE}\`
    WHERE Date = DATE(@date) AND 'Y' IN (OTR_3m, OTR_6m, OTR_1y)`;

  try {
    const [rows] = await bigquery().query({
      query,
      params: { date },
      useLegacySql: false,
      location: "US",
      labels: { app: "pinelands-analytics" },
    });

    const bonds: Bond[] = rows.map((r: Record<string, unknown>) => ({
      ticker: String(r.Ticker ?? ""),
      description: String(r.Security_Description ?? ""),
      issuer: String(r.Issuer ?? ""),
      rating: String(r.QualityE ?? ""),
      sector: String(r.IssrClsL3 ?? ""),
      benchIndex: String(r.benchmark_name ?? "").startsWith("U.S.") ? "HY" : "IG",
      tenor: Number(r.Benchmark_Tenor),
      oas: n(r.OAS_bp),
      benchOas: n(r.benchmark_oas_bp),
      price: n(r.PriceE),
      ytw: n(r.YldWorstE),
      duration: n(r.DurWrsMod),
      outstandingBn: r.OutstE__USD == null ? null : Number(r.OutstE__USD) / 1e6,
      oasChange1m: n(r.OAS_diff_CUSIP_1m),
      z: { "3m": n(r.z_3m), "6m": n(r.z_6m), "1y": n(r.z_1y) },
      pct: { "3m": pct(r.OAS_percentile_CUSIP_3m), "6m": pct(r.OAS_percentile_CUSIP_6m), "1y": pct(r.OAS_percentile_CUSIP_1y) },
      otr: { "3m": String(r.OTR_3m ?? "-"), "6m": String(r.OTR_6m ?? "-"), "1y": String(r.OTR_1y ?? "-") },
      cusip: String(r.Cusip ?? ""),
    }));

    console.log(`bonds ${date}: ${bonds.length} rows from ${PROJECT}.${DATASET}.${TABLE}`);
    const body: BondsResponse = { date, fetchedAt: new Date().toISOString(), bonds };
    return NextResponse.json(body, {
      // Data changes at most once a day; let Vercel's CDN serve repeats — but never cache an empty answer.
      headers: {
        "Cache-Control": bonds.length ? "public, s-maxage=21600, stale-while-revalidate=86400" : "no-store",
        "X-Row-Count": String(bonds.length),
      },
    });
  } catch (err) {
    console.error("BigQuery query failed", err);
    const message = err instanceof Error ? err.message : "Query failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
