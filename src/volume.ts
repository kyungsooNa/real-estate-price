import type pg from "pg";
import { ALL_AREAS, inRegionSql, type AreaRange } from "./area";
import { recentMonths } from "./collector/months";

export interface MonthlyVolume {
  /** YYYYMM */
  month: string;
  tradeCount: number;
  /** open: 신고 기한이 남아 더 늘어날 수 있음, missing: 아직 수집하지 않은 시군구가 있음 */
  state: "complete" | "open" | "missing";
}

/** 그달 마지막 날 계약의 신고 기한(30일)이 지났는지, 한국 시간 기준 */
function isOpen(month: string, now: Date): boolean {
  const deadline = Date.UTC(Number(month.slice(0, 4)), Number(month.slice(4)), 30); // 다음 달 0일 + 30일
  const today = Math.floor((now.getTime() + 9 * 60 * 60 * 1000) / 86_400_000) * 86_400_000;
  return today <= deadline;
}

/** 이번 달을 포함한 최근 12개월의 계약월별 거래량, 오래된 달부터. region은 시·도(11) 또는 시군구(11680) 코드. 해제 건은 제외한다. */
export async function getMonthlyVolume(
  pool: pg.Pool, region: string, area: AreaRange = ALL_AREAS, now = new Date(),
): Promise<MonthlyVolume[]> {
  const { rows } = await pool.query<{ month: string; tradeCount: number; missing: boolean }>(
    `WITH districts AS (SELECT DISTINCT sgg_cd FROM collected_months WHERE ${inRegionSql("sgg_cd", "$1")})
     SELECT ym AS month, coalesce(t.count, 0)::int AS "tradeCount",
            EXISTS (SELECT 1 FROM districts d WHERE NOT EXISTS (
              SELECT 1 FROM collected_months m WHERE m.sgg_cd = d.sgg_cd AND m.deal_ym = ym)) AS missing
     FROM unnest($2::text[]) AS ym
     LEFT JOIN (
       SELECT deal_ym, count(*) AS count FROM active_trades
       WHERE sgg_cd IN (SELECT sgg_cd FROM districts) AND deal_date >= to_date(($2::text[])[1], 'YYYYMM') AND deal_ym = ANY ($2::text[])
         AND ($3::numeric IS NULL OR area_m2 >= $3) AND ($4::numeric IS NULL OR area_m2 < $4)
       GROUP BY 1
     ) t ON t.deal_ym = ym
     ORDER BY ym`,
    [region, recentMonths(12, now).sort(), area.min, area.max],
  );
  return rows.map(({ month, tradeCount, missing }) => ({
    month, tradeCount, state: missing ? "missing" : isOpen(month, now) ? "open" : "complete",
  }));
}
