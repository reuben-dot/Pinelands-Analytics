import { NextResponse } from "next/server";
import { bigquery, PROJECT, validTable } from "@/lib/bigquery";
import type { BasisName, BasisResponse } from "@/lib/basis";

export const runtime = "nodejs";
const DEFAULT_DATE = "2026-09-04";
const DATASET = process.env.BQ_DATASET || "Source_Tables";
const BASIS_TABLE = `\`${PROJECT}.${DATASET}.${process.env.BQ_BASIS_TABLE || "Universal_Basis"}\``;

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const s = (v: unknown) => String(v ?? "");
const dateStr = (v: unknown) => (v && typeof v === "object" && "value" in v ? String((v as { value: string }).value) : s(v));

export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date") || DEFAULT_DATE;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  if (!validTable() || !/^[A-Za-z0-9_-]+$/.test(process.env.BQ_BASIS_TABLE || "Universal_Basis")) {
    return NextResponse.json({ error: "Invalid BigQuery table setting" }, { status: 500 });
  }

  // Paired names on the as-of date, plus each name's basis mean / std over 6m, 1y and 2y ending that date.
  const win = (iv: string) => `Date > DATE_SUB(DATE(@date), INTERVAL ${iv})`;
  const stat = (k: string, iv: string) =>
    `AVG(IF(${win(iv)}, basis, NULL)) AS mean_${k}, STDDEV_SAMP(IF(${win(iv)}, basis, NULL)) AS std_${k}, COUNTIF(${win(iv)}) AS n_${k}`;

  const query = `
    WITH p AS (
      SELECT * FROM ${BASIS_TABLE}
      WHERE pair_status = 'PAIRED' AND basis IS NOT NULL
        AND Date <= DATE(@date) AND Date > DATE_SUB(DATE(@date), INTERVAL 2 YEAR)
    ),
    asof AS (SELECT MAX(Date) AS d FROM p),
    stats AS (
      SELECT red_code, ${stat("6m", "6 MONTH")}, ${stat("1y", "1 YEAR")}, ${stat("2y", "2 YEAR")}
      FROM p GROUP BY red_code
    )
    SELECT c.Date, c.index_family, c.red_code, c.grid_company_name, c.cds_ticker, c.cds_av_rating, c.cds_sector, c.cds_tier,
           c.cds_depth_5y, c.basis, c.cds_conv_spread_bp, c.bond_oas_bp, c.cdx_index_ticker, c.cdx_index_spread_bp,
           c.bond_index_oas_bp, c.bond_ticker, c.bond_cusip, c.bond_security_desc, c.bond_issuer, c.bond_quality,
           c.bond_sector_l3, c.bond_maturity_yrs, c.bond_price, c.bond_coupon, c.bond_outstanding_usd, st.* EXCEPT (red_code)
    FROM p c JOIN asof ON c.Date = asof.d JOIN stats st USING (red_code)`;

  try {
    const [rows] = await bigquery().query({
      query,
      params: { date },
      useLegacySql: false,
      location: "US",
      labels: { app: "pinelands-analytics" },
    });
    const names: BasisName[] = rows.map((r: Record<string, unknown>) => ({
      date: dateStr(r.Date),
      family: s(r.index_family) === "HY" ? "HY" : "IG",
      redCode: s(r.red_code),
      company: s(r.grid_company_name),
      cdsTicker: s(r.cds_ticker),
      cdsRating: s(r.cds_av_rating),
      cdsSector: s(r.cds_sector),
      cdsTier: s(r.cds_tier),
      cdsDepth: n(r.cds_depth_5y),
      basis: Number(r.basis),
      cds: Number(r.cds_conv_spread_bp),
      bondOas: Number(r.bond_oas_bp),
      cdxIndex: s(r.cdx_index_ticker),
      cdxSpread: n(r.cdx_index_spread_bp),
      bondIndexOas: n(r.bond_index_oas_bp),
      bondTicker: s(r.bond_ticker),
      bondCusip: s(r.bond_cusip),
      bondDesc: s(r.bond_security_desc),
      bondIssuer: s(r.bond_issuer),
      bondRating: s(r.bond_quality),
      bondSector: s(r.bond_sector_l3),
      bondMaturityYrs: n(r.bond_maturity_yrs),
      bondPrice: n(r.bond_price),
      bondCoupon: n(r.bond_coupon),
      bondOutstandingBn: r.bond_outstanding_usd == null ? null : Number(r.bond_outstanding_usd) / 1e6,
      stats: {
        "6m": { mean: n(r.mean_6m), std: n(r.std_6m), n: Number(r.n_6m) },
        "1y": { mean: n(r.mean_1y), std: n(r.std_1y), n: Number(r.n_1y) },
        "2y": { mean: n(r.mean_2y), std: n(r.std_2y), n: Number(r.n_2y) },
      },
    }));
    console.log(`basis ${date}: ${names.length} paired names`);
    const body: BasisResponse = { date: names[0]?.date ?? date, fetchedAt: new Date().toISOString(), names };
    return NextResponse.json(body, {
      headers: { "Cache-Control": names.length ? "public, s-maxage=21600, stale-while-revalidate=86400" : "no-store" },
    });
  } catch (err) {
    console.error("BigQuery basis query failed", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Query failed" }, { status: 502 });
  }
}
