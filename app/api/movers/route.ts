import { NextResponse } from "next/server";
import { bigquery, PROJECT, TABLE_REF, validTable } from "@/lib/bigquery";
import { MOVE_WINDOWS, type MoveWindow, type Mover, type MoversResponse } from "@/lib/bonds";

export const runtime = "nodejs";
const DEFAULT_DATE = "2026-09-04";

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date") || DEFAULT_DATE;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  }
  if (!validTable()) return NextResponse.json({ error: "Invalid BigQuery table setting" }, { status: 500 });

  // "N days" = N trading days, i.e. N dates back among the dates present in the table.
  const picks = `
    WITH d AS (
      SELECT Date, ROW_NUMBER() OVER (ORDER BY Date DESC) - 1 AS back
      FROM (SELECT DISTINCT Date FROM ${TABLE_REF} WHERE Date <= DATE(@date))
    )
    SELECT back, Date FROM d WHERE back IN (0, ${MOVE_WINDOWS.join(", ")})`;

  const moves = MOVE_WINDOWS.map(
    (w) => `MAX(IF(p.back = ${w}, c.OAS_bp - p.OAS_bp, NULL)) AS d_oas_${w},
            MAX(IF(p.back = ${w}, c.PriceE - p.PriceE, NULL)) AS d_px_${w}`,
  ).join(",\n");

  const query = `
    WITH t AS (
      SELECT Cusip, Date, Ticker, Security_Description, Issuer, QualityE, IssrClsL3, benchmark_name, Benchmark_Tenor,
             OAS_bp, PriceE, YldWorstE, OutstE__USD, OTR_3m, OTR_6m, OTR_1y
      FROM ${TABLE_REF} WHERE Date <= DATE(@date)
    ),
    d AS (SELECT Date, ROW_NUMBER() OVER (ORDER BY Date DESC) - 1 AS back FROM (SELECT DISTINCT Date FROM t)),
    pick AS (SELECT back, Date FROM d WHERE back IN (0, ${MOVE_WINDOWS.join(", ")})),
    cur AS (SELECT t.* FROM t JOIN pick ON pick.back = 0 AND t.Date = pick.Date),
    past AS (SELECT pick.back, t.Cusip, t.OAS_bp, t.PriceE FROM t JOIN pick ON pick.back > 0 AND t.Date = pick.Date)
    SELECT c.Cusip, c.Ticker, c.Security_Description, c.Issuer, c.QualityE, c.IssrClsL3, c.benchmark_name, c.Benchmark_Tenor,
           c.OAS_bp, c.PriceE, c.YldWorstE, c.OutstE__USD, c.OTR_3m, c.OTR_6m, c.OTR_1y,
           ${moves}
    FROM cur c LEFT JOIN past p ON p.Cusip = c.Cusip
    GROUP BY ALL`;

  try {
    const bq = bigquery();
    const opts = { params: { date }, useLegacySql: false, location: "US", labels: { app: "pinelands-analytics" } };
    const [[rows], [dateRows]] = await Promise.all([bq.query({ ...opts, query }), bq.query({ ...opts, query: picks })]);

    const dates: Partial<Record<MoveWindow | 0, string>> = {};
    for (const r of dateRows as { back: number; Date: { value: string } | string }[]) {
      dates[Number(r.back) as MoveWindow | 0] = typeof r.Date === "string" ? r.Date : r.Date.value;
    }

    const bonds: Mover[] = rows.map((r: Record<string, unknown>) => ({
      cusip: String(r.Cusip ?? ""),
      ticker: String(r.Ticker ?? ""),
      description: String(r.Security_Description ?? ""),
      issuer: String(r.Issuer ?? ""),
      rating: String(r.QualityE ?? ""),
      sector: String(r.IssrClsL3 ?? ""),
      benchIndex: String(r.benchmark_name ?? "").startsWith("U.S.") ? "HY" : "IG",
      tenor: Number(r.Benchmark_Tenor),
      onTheRun: [r.OTR_3m, r.OTR_6m, r.OTR_1y].includes("Y"),
      oas: n(r.OAS_bp),
      price: n(r.PriceE),
      ytw: n(r.YldWorstE),
      outstandingBn: r.OutstE__USD == null ? null : Number(r.OutstE__USD) / 1e6,
      dOas: Object.fromEntries(MOVE_WINDOWS.map((w) => [w, n(r[`d_oas_${w}`])])) as Record<MoveWindow, number | null>,
      dPrice: Object.fromEntries(MOVE_WINDOWS.map((w) => [w, n(r[`d_px_${w}`])])) as Record<MoveWindow, number | null>,
    }));

    console.log(`movers ${date}: ${bonds.length} rows from ${PROJECT}`);
    const body: MoversResponse = { date: dates[0] ?? date, dates, fetchedAt: new Date().toISOString(), bonds };
    return NextResponse.json(body, {
      headers: { "Cache-Control": bonds.length ? "public, s-maxage=21600, stale-while-revalidate=86400" : "no-store" },
    });
  } catch (err) {
    console.error("BigQuery movers query failed", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Query failed" }, { status: 502 });
  }
}
