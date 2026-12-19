// Shared types and reference data for the bond relative-value chart.

export type Window = "3m" | "6m" | "1y";
export const WINDOWS: Window[] = ["3m", "6m", "1y"];

export interface Bond {
  ticker: string;
  description: string;
  issuer: string;
  rating: string; // Moody's-style code from QualityE, e.g. "BAA2"
  sector: string; // IssrClsL3, e.g. "CONSUMER_CYCLICAL"
  benchIndex: "IG" | "HY";
  tenor: number; // 5, 10 or 30
  oas: number | null;
  benchOas: number | null;
  price: number | null;
  ytw: number | null;
  duration: number | null;
  outstandingBn: number | null;
  oasChange1m: number | null;
  z: Record<Window, number | null>;
  pct: Record<Window, number | null>; // 0–100
  otr: Record<Window, string>; // "Y" = on the run for that window
  cusip: string;
}

export interface BondsResponse {
  date: string;
  fetchedAt: string;
  bonds: Bond[];
}

export interface SectorGroup {
  key: string;
  name: string;
  color: string; // CSS custom property holding the colour
  sectors: string[];
}

// 17 detailed sectors folded into 8 colours so points stay distinguishable.
export const GROUPS: SectorGroup[] = [
  { key: "fin", name: "Banks & finance", color: "--s1", sectors: ["BANKING", "BROKERAGE_ASSETMANAGERS_EXCHANGES", "FINANCE_COMPANIES", "FINANCIAL_OTHER"] },
  { key: "cons", name: "Consumer", color: "--s2", sectors: ["CONSUMER_CYCLICAL", "CONSUMER_NON_CYCLICAL"] },
  { key: "tech", name: "Tech & comms", color: "--s3", sectors: ["TECHNOLOGY", "COMMUNICATIONS"] },
  { key: "ind", name: "Industrials", color: "--s4", sectors: ["CAPITAL_GOODS", "TRANSPORTATION", "INDUSTRIAL_OTHER"] },
  { key: "reit", name: "REITs", color: "--s5", sectors: ["REITS"] },
  { key: "en", name: "Energy & utilities", color: "--s6", sectors: ["ENERGY", "NATURAL_GAS", "UTILITY_OTHER"] },
  { key: "ins", name: "Insurance", color: "--s7", sectors: ["INSURANCE"] },
  { key: "mat", name: "Materials", color: "--s8", sectors: ["BASIC_INDUSTRY"] },
];

const SECTOR_TO_GROUP: Record<string, string> = {};
GROUPS.forEach((g) => g.sectors.forEach((s) => (SECTOR_TO_GROUP[s] = g.key)));
export const groupOf = (sector: string) => SECTOR_TO_GROUP[sector] ?? "ind";

export type Grade = "IG" | "HY";
export const RATINGS: { key: string; name: string; grade: Grade }[] = [
  { key: "aa", name: "Aaa–Aa", grade: "IG" },
  { key: "a", name: "A", grade: "IG" },
  { key: "baa", name: "Baa", grade: "IG" },
  { key: "ba", name: "Ba", grade: "HY" },
  { key: "b", name: "B", grade: "HY" },
  { key: "caa", name: "Caa & below", grade: "HY" },
];
// Starting tenor when a grade is picked: IG trades around the 10y, HY around the 5y.
export const GRADE_TENOR: Record<Grade, number> = { IG: 10, HY: 5 };

export function ratingBucket(r: string): string {
  const s = (r || "").toUpperCase();
  if (/^AA/.test(s)) return "aa";
  if (/^A\d/.test(s)) return "a";
  if (/^BAA/.test(s)) return "baa";
  if (/^BA\d/.test(s)) return "ba";
  if (/^B\d/.test(s)) return "b";
  return "caa";
}

export const ratingLabel = (r: string) => (r ? r[0] + r.slice(1).toLowerCase() : "NR");

export function sectorLabel(s: string): string {
  if (s === "REITS") return "REITs";
  if (s === "BROKERAGE_ASSETMANAGERS_EXCHANGES") return "Brokerage, asset managers & exchanges";
  return (s || "")
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase())
    .replace("non cyclical", "non-cyclical");
}

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ---- Top movers ----
export const MOVE_WINDOWS = [5, 10, 20, 60] as const;
export type MoveWindow = (typeof MOVE_WINDOWS)[number];

export interface Mover {
  cusip: string;
  ticker: string;
  description: string;
  issuer: string;
  rating: string;
  sector: string;
  benchIndex: "IG" | "HY";
  tenor: number;
  onTheRun: boolean;
  oas: number | null;
  price: number | null;
  ytw: number | null;
  outstandingBn: number | null;
  dOas: Record<MoveWindow, number | null>; // bp, positive = widened
  dPrice: Record<MoveWindow, number | null>; // points, positive = price up
}

export interface MoversResponse {
  date: string;
  dates: Partial<Record<MoveWindow | 0, string>>; // the actual dates compared, by trading days back
  fetchedAt: string;
  bonds: Mover[];
}
