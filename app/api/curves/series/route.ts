import { NextResponse } from "next/server";
import { bigquery } from "@/lib/bigquery";
import { CDS_TABLE_OK, curveDaily } from "@/lib/cds";
import { CURVE_WINDOWS, type CurvePoint, type CurveSeriesResponse, type CurveWindow } from "@/lib/curves";

export const runtime = "nodejs";
const INTERVAL: Record<CurveWindow, string> = { "6m": "6 MONTH", "1y": "1 YEAR", "2y": "2 YEAR" };
const MAX_NAMES = 60;
const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const dateStr = (v: unknown) => (v && typeof v === "object" && "value" in v ? String((v as { value: string }).value) : String(v ?? ""));

export async function GET(req: Request) {
  const url = new URL(req.url);
  const date = url.searchParams.get("date") || "2026-09-04";
  const window = (url.searchParams.get("window") || "2y") as CurveWindow;
  const reds = (url.searchParams.get("reds") || "").split(",").filter(Boolean);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !CURVE_WINDOWS.includes(window)) {
    return NextResponse.json({ error: "Bad date or window" }, { status: 400 });
  }
  if (!reds.length || reds.length > MAX_NAMES || !reds.every((r) => /^[A-Za-z0-9]{1,12}$/.test(r))) {
    return NextResponse.json({ error: `reds must be 1–${MAX_NAMES} RED codes` }, { status: 400 });
  }
  if (!CDS_TABLE_OK) return NextResponse.json({ error: "Invalid BigQuery table setting" }, { status: 500 });

  const query = `${curveDaily(`RedCode IN UNNEST(@reds) AND Date <= DATE(@date) AND Date > DATE_SUB(DATE(@date), INTERVAL ${INTERVAL[window]})`)}
    SELECT RedCode, Date, slope, u5, u2, s5, s2, Coupon FROM c ORDER BY RedCode, Date`;
  try {
    const [rows] = await bigquery().query({ query, params: { date, reds }, useLegacySql: false, location: "US", labels: { app: "pinelands-analytics" } });
    const series: Record<string, CurvePoint[]> = {};
    for (const r of rows as Record<string, unknown>[]) {
      (series[String(r.RedCode)] ||= []).push({
        date: dateStr(r.Date),
        slope: Number(r.slope),
        u5: Number(r.u5),
        u2: Number(r.u2),
        s5: n(r.s5),
        s2: n(r.s2),
        coupon: Math.round(Number(r.Coupon) * 1e4),
      });
    }
    const body: CurveSeriesResponse = { window, series };
    return NextResponse.json(body, {
      headers: { "Cache-Control": rows.length ? "public, s-maxage=21600, stale-while-revalidate=86400" : "no-store" },
    });
  } catch (err) {
    console.error("BigQuery curves series query failed", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Query failed" }, { status: 502 });
  }
}
