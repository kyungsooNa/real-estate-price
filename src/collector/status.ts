import type pg from "pg";
import { GYEONGGI_DISTRICTS } from "../regions";
import { HISTORY_MONTHS, recentMonths } from "./months";

export interface MonthStatus {
  sggCd: string;
  dealYm: string;
  tradeCount: number | null;
  cancelledCount: number | null;
  lastSuccessAt: Date | null;
  latestResult: "success" | "failed" | null;
  finishedAt: Date | null;
}

export async function getCollectionStatus(pool: pg.Pool): Promise<MonthStatus[]> {
  const { rows } = await pool.query<MonthStatus>(`
    WITH latest AS (
      SELECT DISTINCT ON (sgg_cd, deal_ym) sgg_cd, deal_ym, status, finished_at,
        max(finished_at) FILTER (WHERE status = 'success') OVER (PARTITION BY sgg_cd, deal_ym) AS success_at
      FROM collection_runs
      ORDER BY sgg_cd, deal_ym, finished_at DESC, id DESC
    )
    SELECT sgg_cd AS "sggCd", deal_ym AS "dealYm",
           m.trade_count AS "tradeCount", m.cancelled_count AS "cancelledCount",
           greatest(m.collected_at, latest.success_at) AS "lastSuccessAt",
           latest.status AS "latestResult", latest.finished_at AS "finishedAt"
    FROM collected_months m FULL JOIN latest USING (sgg_cd, deal_ym)
    ORDER BY sgg_cd, deal_ym DESC
  `);
  return rows;
}

export interface RegionStatus {
  sggCd: string;
  /** 한 번이라도 수집에 성공한 계약월의 범위와 개수. 성공한 달이 없으면 null */
  from: string | null;
  to: string | null;
  collectedMonths: number;
  tradeCount: number;
  /** 최근 36개월(더 일찍부터 수집했으면 그 첫 달)부터 전체 지역의 가장 최근 달 사이에서 아직 수집하지 못한 달. 최신순 */
  missingMonths: string[];
  /** 마지막 시도가 실패한 달. 최신순 */
  failedMonths: string[];
  /** 수집은 됐지만 거래가 0건인 달. 최신순 */
  emptyMonths: string[];
  lastSuccessAt: Date | null;
}

/** 거래가 드문 군이나 막 시작한 달도 0건일 수 있어, 이만큼 쌓여야 확인할 일로 본다. */
const EMPTY_LIMIT = 3;
export const hasEmptyMonths = (r: RegionStatus) => r.emptyMonths.length >= EMPTY_LIMIT;
export const needsCheck = (r: RegionStatus) => r.failedMonths.length > 0 || r.missingMonths.length > 0 || hasEmptyMonths(r);

/** 경기는 한꺼번에 수집하므로, 한 곳이라도 수집했으면 나머지도 수집 대상으로 본다. 중간에 끊겨 시작도 못 한 지역을 찾기 위해서다. */
const withAllGyeonggi = (codes: string[]) =>
  [...new Set([...codes, ...(codes.some((code) => code in GYEONGGI_DISTRICTS) ? Object.keys(GYEONGGI_DISTRICTS) : [])])].sort();

/** 월별 현황을 구별로 줄인다. 확인이 필요한 구를 앞에, 그 안에서는 구 코드 순서로 둔다. */
export function summarizeStatus(rows: MonthStatus[], now = new Date()): RegionStatus[] {
  const collected = rows.filter((r) => r.tradeCount !== null);
  const newest = collected.map((r) => r.dealYm).sort().at(-1);
  const historyStart = recentMonths(HISTORY_MONTHS, now).at(-1)!;
  const regions = withAllGyeonggi(rows.map((r) => r.sggCd)).map((sggCd) => {
    const own = collected.filter((r) => r.sggCd === sggCd);
    const months = own.map((r) => r.dealYm).sort();
    const from = months[0] ?? null;
    return {
      sggCd,
      from,
      to: months.at(-1) ?? null,
      collectedMonths: months.length,
      tradeCount: own.reduce((sum, r) => sum + r.tradeCount!, 0),
      missingMonths: newest
        ? monthsBetween(from && from < historyStart ? from : historyStart, newest).filter((ym) => !months.includes(ym)).reverse()
        : [],
      failedMonths: rows.filter((r) => r.sggCd === sggCd && r.latestResult === "failed").map((r) => r.dealYm).sort().reverse(),
      emptyMonths: own.filter((r) => r.tradeCount === 0).map((r) => r.dealYm).sort().reverse(),
      lastSuccessAt: own.map((r) => r.lastSuccessAt).reduce((a, b) => (!a || (b && b > a) ? b : a), null),
    };
  });
  return [...regions.filter(needsCheck), ...regions.filter((r) => !needsCheck(r))];
}

function monthsBetween(from: string, to: string): string[] {
  const index = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(4)) - 1;
  return Array.from({ length: index(to) - index(from) + 1 }, (_, i) => {
    const n = index(from) + i;
    return `${Math.floor(n / 12)}${String((n % 12) + 1).padStart(2, "0")}`;
  });
}

/** 한 번이라도 수집에 성공한 시군구. 경기는 한 곳이라도 있으면 전체를 돌려준다. */
export async function listCollectedDistricts(pool: pg.Pool): Promise<string[]> {
  const { rows } = await pool.query<{ code: string }>("SELECT DISTINCT sgg_cd AS code FROM collected_months ORDER BY sgg_cd");
  return withAllGyeonggi(rows.map((r) => r.code));
}

/**
 * districts의 months 중 빠진 달을 먼저, 그다음 20일 넘게 갱신하지 않은 달을 오래된 것부터 limit개까지.
 * 계약 몇 달 뒤에 해제되거나 정정되는 거래가 있어, 지난 달도 조금씩 다시 받아야 한다.
 * 계속 실패하는 달이 매번 자리를 차지하지 않도록, 실패한 빠진 달은 사흘 뒤에 다시 시도한다.
 */
export async function listStaleMonths(
  pool: pg.Pool, districts: string[], months: string[], limit: number,
): Promise<Map<string, string[]>> {
  const { rows } = await pool.query<{ code: string; ym: string }>(
    `SELECT code, ym
     FROM unnest($1::text[]) AS code CROSS JOIN unnest($2::text[]) AS ym
     LEFT JOIN collected_months m ON m.sgg_cd = code AND m.deal_ym = ym
     WHERE m.collected_at < now() - interval '20 days'
        OR (m.collected_at IS NULL AND NOT EXISTS (
          SELECT FROM collection_runs r
          WHERE r.sgg_cd = code AND r.deal_ym = ym AND r.finished_at > now() - interval '3 days'))
     ORDER BY m.collected_at NULLS FIRST, ym DESC, code LIMIT $3`,
    [districts, months, limit],
  );
  const stale = new Map<string, string[]>();
  for (const { code, ym } of rows) stale.set(code, [...(stale.get(code) ?? []), ym]);
  return stale;
}
