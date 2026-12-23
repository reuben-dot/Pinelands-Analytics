// CDS curves app: 5y minus 2y upfront (points) against 5y upfront (points), from CDS_Data_CLEAN
// (the cleaned Markit CDS file that feeds Universal_Basis). Senior unsecured (SNRFOR), USD.

export const CURVE_WINDOWS = ["6m", "1y", "2y"] as const;
export type CurveWindow = (typeof CURVE_WINDOWS)[number];
export const CURVE_MIN_OBS: Record<CurveWindow, number> = { "6m": 60, "1y": 120, "2y": 250 };

// Markit sectors folded into 7 colours.
export const CDS_GROUPS = [
  { key: "fin", name: "Financials", color: "--s1", sectors: ["Financials"] },
  { key: "cons", name: "Consumer", color: "--s2", sectors: ["Consumer Services", "Consumer Goods"] },
  { key: "tech", name: "Tech & telecom", color: "--s3", sectors: ["Technology", "Telecommunications Services"] },
  { key: "ind", name: "Industrials", color: "--s4", sectors: ["Industrials"] },
  { key: "hc", name: "Healthcare", color: "--s5", sectors: ["Healthcare"] },
  { key: "en", name: "Energy & utilities", color: "--s6", sectors: ["Energy", "Utilities", "Oil & Gas"] },
  { key: "mat", name: "Basic materials", color: "--s7", sectors: ["Basic Materials"] },
];
const SECTOR_TO_GROUP: Record<string, string> = {};
CDS_GROUPS.forEach((g) => g.sectors.forEach((s) => (SECTOR_TO_GROUP[s] = g.key)));
export const cdsGroupOf = (sector: string) => SECTOR_TO_GROUP[sector] ?? "ind";

// Markit spread-implied ratings.
export const CDS_RATINGS = [
  { key: "aa", name: "AAA–AA", grade: "IG" as const },
  { key: "a", name: "A", grade: "IG" as const },
  { key: "bbb", name: "BBB", grade: "IG" as const },
  { key: "bb", name: "BB", grade: "HY" as const },
  { key: "b", name: "B", grade: "HY" as const },
  { key: "ccc", name: "CCC & below", grade: "HY" as const },
];
export function cdsRatingBucket(r: string): string {
  const s = (r || "").toUpperCase();
  if (s === "AAA" || s === "AA") return "aa";
  if (s === "A") return "a";
  if (s === "BBB") return "bbb";
  if (s === "BB") return "bb";
  if (s === "B") return "b";
  return "ccc";
}

export interface CurveStats {
  mean: number | null;
  std: number | null;
  n: number;
}

export interface CurveName {
  date: string;
  redCode: string;
  family: "IG" | "HY"; // CDX index membership
  ticker: string;
  name: string;
  sector: string;
  rating: string;
  country: string;
  coupon: number; // bp, 100 or 500
  u5: number; // 5y points upfront
  u2: number;
  slope: number; // u5 − u2, points
  s5: number | null; // 5y conventional spread, bp
  s2: number | null;
  depth: number | null;
  stats: Record<CurveWindow, CurveStats>;
}

export interface CurvesResponse {
  date: string;
  fetchedAt: string;
  names: CurveName[];
}

export interface CurvePoint {
  date: string;
  slope: number;
  u5: number;
  u2: number;
  s5: number | null;
  s2: number | null;
  coupon: number;
}

export interface CurveSeriesResponse {
  window: CurveWindow;
  series: Record<string, CurvePoint[]>;
}

export const curveZ = (n: CurveName, w: CurveWindow): number | null => {
  const s = n.stats[w];
  if (s.mean == null || s.std == null || !s.std || s.n < CURVE_MIN_OBS[w]) return null;
  return (n.slope - s.mean) / s.std;
};
