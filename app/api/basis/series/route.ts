import { NextResponse } from "next/server";
import { bigquery, PROJECT, validTable } from "@/lib/bigquery";
import { BASIS_WINDOWS, type BasisPoint, type BasisSeriesResponse, type BasisWindow } from "@/lib/basis";

export const runtime = "nodejs";
const DATASET = process.env.BQ_DATASET || "Source_Tables";
const BASIS_TABLE = `\`${PROJECT}.${DATASET}.${process.env.BQ_BASIS_TABLE || "Universal_Basis"}\``;
const INTERVAL: Record<BasisWindow, string> = { "6m": "6 MONTH", "1y": "1 YEAR", "2y": "2 YEAR" };
const MAX_NAMES = 60;

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const dateStr = (v: unknown) => (v && typeof v === "object" && "value" in v ? String((v as { value: string }).value) : String(v ?? ""));

// Daily paired history for a set of names (by RED code) over the chosen window.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const date = url.searchParams.get("date") || "2026-09-04";
  const window = (url.searchParams.get("window") || "1y") as BasisWindow;
  const reds = (url.searchParams.get("reds") || "").split(",").filter(Boolean);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !BASIS_WINDOWS.includes(window)) {
    return NextResponse.json({ error: "Bad date or window" }, { status: 400 });
  }
  if (!reds.length || reds.length > MAX_NAMES || !reds.every((r) => /^[A-Za-z0-9]{1,12}$/.test(r))) {
    return NextResponse.json({ error: `reds must be 1–${MAX_NAMES} RED codes` }, { status: 400 });
  }
  if (!validTable()) return NextResponse.json({ error: "Invalid BigQuery table setting" }, { status: 500 });

  const query = `
    SELECT red_code, Date, basis, cds_conv_spread_bp, bond_oas_bp, bond_cusip, bond_security_desc, bond_price,
           bond_maturity_yrs, cdx_index_spread_bp, bond_index_oas_bp
    FROM ${BASIS_TABLE}
    WHERE pair_status = 'PAIRED' AND basis IS NOT NULL AND red_code IN UNNEST(@reds)
      AND Date <= DATE(@date) AND Date > DATE_SUB(DATE(@date), INTERVAL ${INTERVAL[window]})
    ORDER BY red_code, Date`;

  try {
    const [rows] = await bigquery().query({
      query,
      params: { date, reds },
      useLegacySql: false,
      location: "US",
      labels: { app: "pinelands-analytics" },
    });
    const series: Record<string, BasisPoint[]> = {};
    for (const r of rows as Record<string, unknown>[]) {
      const key = String(r.red_code);
      (series[key] ||= []).push({
        date: dateStr(r.Date),
        basis: Number(r.basis),
        cds: Number(r.cds_conv_spread_bp),
        bondOas: Number(r.bond_oas_bp),
        bondCusip: String(r.bond_cusip ?? ""),
        bondDesc: String(r.bond_security_desc ?? ""),
        bondPrice: n(r.bond_price),
        bondMaturityYrs: n(r.bond_maturity_yrs),
        cdxSpread: n(r.cdx_index_spread_bp),
        bondIndexOas: n(r.bond_index_oas_bp),
      });
    }
    const body: BasisSeriesResponse = { window, series };
    return NextResponse.json(body, {
      headers: { "Cache-Control": rows.length ? "public, s-maxage=21600, stale-while-revalidate=86400" : "no-store" },
    });
  } catch (err) {
    console.error("BigQuery basis series query failed", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Query failed" }, { status: 502 });
  }
}
