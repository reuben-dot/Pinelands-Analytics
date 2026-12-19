// Types and settings for the bond–CDS basis app (Source_Tables.Universal_Basis).
// basis = CDS conventional spread − bond OAS (bp). Negative basis: bond trades wide to CDS.

export const BASIS_WINDOWS = ["6m", "1y", "2y"] as const;
export type BasisWindow = (typeof BASIS_WINDOWS)[number];

// Minimum paired observations for a window's mean/std to count.
export const MIN_OBS: Record<BasisWindow, number> = { "6m": 60, "1y": 120, "2y": 250 };

export interface BasisStats {
  mean: number | null;
  std: number | null;
  n: number;
}

export interface BasisName {
  date: string;
  family: "IG" | "HY";
  redCode: string;
  company: string;
  cdsTicker: string;
  cdsRating: string;
  cdsSector: string;
  cdsTier: string;
  cdsDepth: number | null;
  basis: number;
  cds: number;
  bondOas: number;
  cdxIndex: string;
  cdxSpread: number | null;
  bondIndexOas: number | null;
  bondTicker: string;
  bondCusip: string;
  bondDesc: string;
  bondIssuer: string;
  bondRating: string;
  bondSector: string;
  bondMaturityYrs: number | null;
  bondPrice: number | null;
  bondCoupon: number | null;
  bondOutstandingBn: number | null;
  stats: Record<BasisWindow, BasisStats>;
}

export interface BasisResponse {
  date: string;
  fetchedAt: string;
  names: BasisName[];
}

export interface BasisPoint {
  date: string;
  basis: number;
  cds: number;
  bondOas: number;
  bondCusip: string;
  bondDesc: string;
  bondPrice: number | null;
  bondMaturityYrs: number | null;
  cdxSpread: number | null;
  bondIndexOas: number | null;
}

export interface BasisSeriesResponse {
  window: BasisWindow;
  series: Record<string, BasisPoint[]>; // by red code
}

export const zScore = (n: BasisName, w: BasisWindow): number | null => {
  const s = n.stats[w];
  if (s.mean == null || s.std == null || !s.std || s.n < MIN_OBS[w]) return null;
  return (n.basis - s.mean) / s.std;
};
