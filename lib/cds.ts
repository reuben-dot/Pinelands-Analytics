import { PROJECT } from "@/lib/bigquery";

const DATASET = process.env.BQ_DATASET || "Source_Tables";
const CDS = process.env.BQ_CDS_TABLE || "CDS_Data_CLEAN";
const BASIS = process.env.BQ_BASIS_TABLE || "Universal_Basis";
export const CDS_TABLE_OK = [CDS, DATASET, BASIS].every((t) => /^[A-Za-z0-9_-]+$/.test(t));
export const BASIS_TABLE_REF = `\`${PROJECT}.${DATASET}.${BASIS}\``;
export const CDS_TABLE_REF = `\`${PROJECT}.${DATASET}.${CDS}\``;

// One row per name per day with both the 2y and 5y legs, in points upfront and bp.
export const curveDaily = (where: string) => `
  WITH d AS (
    SELECT Date, RedCode, ANY_VALUE(Ticker) AS Ticker, ANY_VALUE(ShortName) AS ShortName, ANY_VALUE(Sector) AS Sector,
           ANY_VALUE(ImpliedRating) AS ImpliedRating, ANY_VALUE(Country) AS Country, ANY_VALUE(RunningCoupon) AS Coupon,
           MAX(IF(Tenor = '5Y', Upfront, NULL)) * 100 AS u5, MAX(IF(Tenor = '2Y', Upfront, NULL)) * 100 AS u2,
           MAX(IF(Tenor = '5Y', ConvSpread, NULL)) * 1e4 AS s5, MAX(IF(Tenor = '2Y', ConvSpread, NULL)) * 1e4 AS s2,
           MAX(IF(Tenor = '5Y', CompositeDepth5Y, NULL)) AS depth
    FROM ${CDS_TABLE_REF}
    WHERE Tier = 'SNRFOR' AND Currency = 'USD' AND Tenor IN ('2Y', '5Y') AND ${where}
    GROUP BY Date, RedCode
  ),
  c AS (SELECT *, u5 - u2 AS slope FROM d WHERE u5 IS NOT NULL AND u2 IS NOT NULL)`;
