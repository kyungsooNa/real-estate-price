import type pg from "pg";
import { inRegionSql, type AreaRange } from "./area";
import { recentMonths } from "./collector/months";

/** 거래가 이보다 적으면 금액을 내지 않는다. */
export const MIN_TRADES = 10;

export interface RegionPrice {
  /** 시군구 코드 또는 동 이름. 지역 전체는 null */
  key: string | null;
  tradeCount: number;
  /** 표본이 부족하면 null */
  medianManwon: number | null;
}

/**
 * 이번 달 포함 최근 12개월의 중위 거래가. 시·도면 시군구별, 시군구면 동별로 비싼 곳부터, 표본 부족은 마지막에 둔다.
 * 면적이 섞이면 어느 크기가 많이 팔렸는지에 따라 금액이 달라지므로 면적대를 반드시 받는다. 해제 건은 제외한다.
 */
export async function getRegionPrices(
  pool: pg.Pool, region: string, area: AreaRange, now = new Date(),
): Promise<{ total: RegionPrice; rows: RegionPrice[] }> {
  const { rows } = await pool.query<RegionPrice>(
    `WITH deals AS (
       SELECT CASE WHEN length($1) = 2 THEN c.sgg_cd ELSE c.umd_nm END AS key, t.amount_manwon
       FROM active_trades t JOIN complexes c USING (apt_seq)
       WHERE ${inRegionSql("t.sgg_cd", "$1")} AND t.deal_date >= to_date(($2::text[])[1], 'YYYYMM') AND t.deal_ym = ANY ($2::text[])
         AND ($3::numeric IS NULL OR t.area_m2 >= $3) AND ($4::numeric IS NULL OR t.area_m2 < $4)
     ), prices AS (
       SELECT key, count(*)::int AS trades, round(percentile_cont(0.5) WITHIN GROUP (ORDER BY amount_manwon))::int AS median
       FROM deals GROUP BY GROUPING SETS ((key), ())
     )
     SELECT key, trades AS "tradeCount", CASE WHEN trades >= $5 THEN median END AS "medianManwon"
     FROM prices ORDER BY 3 DESC NULLS LAST, trades DESC, key`,
    [region, recentMonths(12, now).sort(), area.min, area.max, MIN_TRADES],
  );
  return { total: rows.find((r) => r.key === null)!, rows: rows.filter((r) => r.key !== null) };
}
