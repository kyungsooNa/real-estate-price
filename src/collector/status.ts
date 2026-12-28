import type pg from "pg";

interface MonthStatus {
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
