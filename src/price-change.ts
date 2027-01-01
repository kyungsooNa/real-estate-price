import type pg from "pg";
import { ALL_AREAS, AREA_GROUP_SQL, inRegionSql, type AreaRange } from "./area";

/** 최근 몇 주를 볼지 */
export const CHANGE_WEEKS = [1, 4, 12];
// 최근 4주는 신고가 덜 들어와 실제 데이터(2027-01-01, 서울 84㎡)에서 방향을 말할 수 있는 구가 없었다.
export const DEFAULT_WEEKS = 12;
/** 비교 기준: 최근 기간 바로 앞의 12주 */
export const BASE_WEEKS = 12;
/** 비교한 단지·면적이 이보다 적으면 수치를 내지 않는다. */
export const MIN_PAIRS = 10;

/** 한 단지·면적의 최근 중위값이 바로 앞 기간의 중위값보다 얼마나 다른지 */
export interface PairChange {
  sggCd: string;
  umdName: string;
  /** 0.012 = 1.2% 오름 */
  change: number;
  tradeCount: number;
}

export interface ChangeSummary {
  pairs: number;
  tradeCount: number;
  /** 변동률의 중위값. 비교한 곳이 적으면 null */
  change: number | null;
  /** 약 95% 신뢰구간이 0을 벗어나 방향을 말할 수 있는지 */
  clear: boolean;
}

export function summarizeChanges(rows: Pick<PairChange, "change" | "tradeCount">[]): ChangeSummary {
  const n = rows.length;
  const tradeCount = rows.reduce((sum, r) => sum + r.tradeCount, 0);
  if (n < MIN_PAIRS) return { pairs: n, tradeCount, change: null, clear: false };
  const sorted = rows.map((r) => r.change).sort((a, b) => a - b);
  const change = (sorted[Math.floor((n - 1) / 2)]! + sorted[Math.ceil((n - 1) / 2)]!) / 2;
  // 중위값의 신뢰구간은 분포를 가정하지 않고 순위로 구한다.
  const low = sorted[Math.max(0, Math.floor(n / 2 - 0.98 * Math.sqrt(n)) - 1)]!;
  const high = sorted[Math.min(n - 1, Math.ceil(n / 2 + 0.98 * Math.sqrt(n)))]!;
  return { pairs: n, tradeCount, change, clear: low > 0 || high < 0 };
}

export interface ChangeRow extends ChangeSummary {
  key: string;
}

/** 지역별로 묶어 오른 곳, 오차 범위 안, 내린 곳, 표본 부족 순으로 놓는다. 오차 범위 안에서는 순위를 매기지 않고 이름순으로 둔다. */
export function groupChanges(rows: PairChange[], keyOf: (row: PairChange) => string, nameOf = (key: string) => key): ChangeRow[] {
  const rank = (row: ChangeRow) => (row.change === null ? -Infinity : row.clear ? row.change : 0);
  return [...Map.groupBy(rows, keyOf)]
    .map(([key, group]) => ({ key, ...summarizeChanges(group) }))
    .sort((a, b) => rank(b) - rank(a) || nameOf(a.key).localeCompare(nameOf(b.key), "ko-KR"));
}

/** 0.0123 → '+1.2%' */
export function formatChange(change: number): string {
  const percent = Math.round(Math.abs(change) * 1000) / 10;
  return `${percent === 0 ? "" : change > 0 ? "+" : "−"}${percent.toFixed(1)}%`;
}

export interface ChangePeriod {
  baseFrom: string;
  /** 최근 기간의 첫날. 비교 기준은 이 전날까지다. */
  from: string;
  to: string;
}

/** 한국 시간 오늘까지의 최근 weeks주와 그 앞 12주 */
export function changePeriod(weeks: number, now = new Date()): ChangePeriod {
  const today = now.getTime() + 9 * 60 * 60 * 1000;
  const daysAgo = (days: number) => new Date(today - days * 86_400_000).toISOString().slice(0, 10);
  return { baseFrom: daysAgo((weeks + BASE_WEEKS) * 7 - 1), from: daysAgo(weeks * 7 - 1), to: daysAgo(0) };
}

/**
 * 두 기간에 모두 거래된 단지·면적만 비교한다. 지역 평균끼리 비교하면 어느 단지가 팔렸는지에 따라 수치가 바뀐다.
 * region은 시·도(11) 또는 시군구(11680) 코드. 해제 건은 제외한다.
 */
export async function getPairChanges(
  pool: pg.Pool, region: string, { baseFrom, from, to }: ChangePeriod, area: AreaRange = ALL_AREAS,
): Promise<PairChange[]> {
  const { rows } = await pool.query<PairChange>(
    `WITH pairs AS (
       SELECT t.apt_seq,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY t.amount_manwon) FILTER (WHERE t.deal_date >= $2) AS recent,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY t.amount_manwon) FILTER (WHERE t.deal_date < $2) AS base,
              (count(*) FILTER (WHERE t.deal_date >= $2))::int AS trades
       FROM active_trades t
       WHERE t.deal_date BETWEEN $1 AND $3 AND ${inRegionSql("t.sgg_cd", "$4")}
         AND ($5::numeric IS NULL OR t.area_m2 >= $5) AND ($6::numeric IS NULL OR t.area_m2 < $6)
       GROUP BY t.apt_seq, ${AREA_GROUP_SQL}
     )
     SELECT c.sgg_cd AS "sggCd", c.umd_nm AS "umdName", p.recent / p.base - 1 AS change, p.trades AS "tradeCount"
     FROM pairs p JOIN complexes c USING (apt_seq) WHERE p.recent IS NOT NULL AND p.base IS NOT NULL`,
    [baseFrom, from, to, region, area.min, area.max],
  );
  return rows;
}

/** 비교 기간에 걸친 달 중 아직 수집하지 않은 시군구가 있는 달 */
export async function getMissingMonths(pool: pg.Pool, region: string, { baseFrom, to }: ChangePeriod): Promise<string[]> {
  const { rows } = await pool.query<{ ym: string }>(
    `SELECT DISTINCT ym
     FROM (SELECT to_char(d, 'YYYYMM') AS ym
           FROM generate_series(date_trunc('month', $1::date), $2::date, interval '1 month') AS d) months
     CROSS JOIN (SELECT DISTINCT sgg_cd FROM collected_months WHERE ${inRegionSql("sgg_cd", "$3")}) s
     WHERE NOT EXISTS (SELECT 1 FROM collected_months m WHERE m.sgg_cd = s.sgg_cd AND m.deal_ym = ym)
     ORDER BY ym`,
    [baseFrom, to, region],
  );
  return rows.map((r) => r.ym);
}
