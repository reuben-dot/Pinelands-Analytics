import { NextResponse } from "next/server";
import { bigquery } from "@/lib/bigquery";
import { BASIS_TABLE_REF, CDS_TABLE_OK, curveDaily } from "@/lib/cds";
import type { CurveName, CurvesResponse } from "@/lib/curves";

export const runtime = "nodejs";
const DEFAULT_DATE = "2026-09-04";
const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const s = (v: unknown) => String(v ?? "");
const dateStr = (v: unknown) => (v && typeof v === "object" && "value" in v ? String((v as { value: string }).value) : s(v));

export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date") || DEFAULT_DATE;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  if (!CDS_TABLE_OK) return NextResponse.json({ error: "Invalid BigQuery table setting" }, { status: 500 });

  const win = (iv: string) => `Date > DATE_SUB(DATE(@date), INTERVAL ${iv})`;
  const stat = (k: string, iv: string) =>
    `AVG(IF(${win(iv)}, slope, NULL)) AS mean_${k}, STDDEV_SAMP(IF(${win(iv)}, slope, NULL)) AS std_${k}, COUNTIF(${win(iv)}) AS n_${k}`;
  const query = `${curveDaily("Date <= DATE(@date) AND Date > DATE_SUB(DATE(@date), INTERVAL 2 YEAR)")},
    asof AS (SELECT MAX(Date) AS dd FROM c),
    -- CDX IG / HY constituents on the as-of date (same membership as the basis screen)
    mem AS (
      SELECT red_code AS RedCode, ANY_VALUE(index_family) AS family FROM ${BASIS_TABLE_REF}
      WHERE Date = (SELECT MAX(Date) FROM ${BASIS_TABLE_REF} WHERE Date <= DATE(@date) AND Date > DATE_SUB(DATE(@date), INTERVAL 14 DAY))
      GROUP BY red_code
    ),
    st AS (SELECT RedCode, ${stat("6m", "6 MONTH")}, ${stat("1y", "1 YEAR")}, ${stat("2y", "2 YEAR")} FROM c WHERE RedCode IN (SELECT RedCode FROM mem) GROUP BY RedCode)
    SELECT x.*, mem.family, st.* EXCEPT (RedCode) FROM c x JOIN asof ON x.Date = asof.dd JOIN mem USING (RedCode) JOIN st USING (RedCode)`;

  try {
    const [rows] = await bigquery().query({ query, params: { date }, useLegacySql: false, location: "US", labels: { app: "pinelands-analytics" } });
    const names: CurveName[] = rows.map((r: Record<string, unknown>) => ({
      date: dateStr(r.Date),
      redCode: s(r.RedCode),
      family: s(r.family) === "HY" ? "HY" : "IG",
      ticker: s(r.Ticker),
      name: s(r.ShortName),
      sector: s(r.Sector),
      rating: s(r.ImpliedRating),
      country: s(r.Country),
      coupon: Math.round(Number(r.Coupon) * 1e4),
      u5: Number(r.u5),
      u2: Number(r.u2),
      slope: Number(r.slope),
      s5: n(r.s5),
      s2: n(r.s2),
      depth: n(r.depth),
      stats: {
        "6m": { mean: n(r.mean_6m), std: n(r.std_6m), n: Number(r.n_6m) },
        "1y": { mean: n(r.mean_1y), std: n(r.std_1y), n: Number(r.n_1y) },
        "2y": { mean: n(r.mean_2y), std: n(r.std_2y), n: Number(r.n_2y) },
      },
    }));
    console.log(`curves ${date}: ${names.length} names`);
    const body: CurvesResponse = { date: names[0]?.date ?? date, fetchedAt: new Date().toISOString(), names };
    return NextResponse.json(body, {
      headers: { "Cache-Control": names.length ? "public, s-maxage=21600, stale-while-revalidate=86400" : "no-store" },
    });
  } catch (err) {
    console.error("BigQuery curves query failed", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Query failed" }, { status: 502 });
  }
}
