import type pg from "pg";
import type { Trade } from "../molit/parse";
import { diffTrades, type TradeSnapshot } from "./diff";

export interface ReplaceResult {
  previousCount: number | null;
  count: number;
  cancelled: number;
  /** 이전 수집과 달라져 기록한 변경 수 */
  events: number;
}

/** 한 구·한 달의 거래를 트랜잭션 하나로 통째로 교체한다. 실패하면 기존 데이터가 그대로 남는다. */
export async function replaceMonth(
  pool: pg.Pool,
  sggCd: string,
  dealYm: string,
  trades: Trade[],
  { allowEmpty = false, runStartedAt }: { allowEmpty?: boolean; runStartedAt?: Date } = {},
): Promise<ReplaceResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const previous = await client.query<{ trade_count: number }>(
      "SELECT trade_count FROM collected_months WHERE sgg_cd = $1 AND deal_ym = $2 FOR UPDATE",
      [sggCd, dealYm],
    );
    const previousCount = previous.rows[0]?.trade_count ?? null;
    if (previousCount && trades.length === 0 && !allowEmpty) {
      throw new Error(`기존 ${previousCount}건이 있는데 0건이 응답되어 교체하지 않았습니다. 실제로 0건이면 --allow-empty를 쓰세요.`);
    }

    // 처음 수집하는 과거 달은 새 소식이 아니다. 이미 수집한 달보다 뒤의 달(월이 바뀐 직후)만 처음부터 새 거래로 본다.
    const { rows: [tracking] } = await client.query<{ tracked: boolean }>(
      `SELECT $3::boolean OR coalesce(max(deal_ym) < $2, false) AS tracked FROM collected_months WHERE sgg_cd = $1`,
      [sggCd, dealYm, previousCount !== null],
    );
    const before = await client.query<TradeSnapshot>(
      `SELECT apt_seq AS "aptSeq", deal_date AS "dealDate", area_m2 AS "areaM2", amount_manwon AS "amountManwon",
              floor, is_cancelled AS "isCancelled"
       FROM trades WHERE sgg_cd = $1 AND deal_ym = $2`,
      [sggCd, dealYm],
    );
    const events = tracking!.tracked ? diffTrades(before.rows, trades) : [];

    const cancelled = trades.filter((t) => t.isCancelled).length;
    await client.query(
      `INSERT INTO collected_months VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (sgg_cd, deal_ym) DO UPDATE SET
         trade_count = excluded.trade_count,
         cancelled_count = excluded.cancelled_count,
         collected_at = excluded.collected_at`,
      [sggCd, dealYm, trades.length, cancelled],
    );

    // 양쪽 구에서 같은 일련번호가 오면 일련번호의 구와 일치하는 응답을 우선한다.
    // 같은 구에서는 과거 월을 나중에 수집해도 최신 단지명·주소를 덮어쓰지 않는다.
    const complexes = [...new Map(trades.map((t) => [t.aptSeq, t])).values()];
    await client.query(
      `INSERT INTO complexes (apt_seq, sgg_cd, umd_nm, jibun, road_address, name, build_year, latest_deal_ym)
       SELECT "aptSeq", $2, "umdName", jibun, "roadAddress", "aptName", "buildYear", $3
       FROM jsonb_to_recordset($1::jsonb) AS t(
         "aptSeq" text, "umdName" text, jibun text, "roadAddress" text, "aptName" text, "buildYear" integer)
       ON CONFLICT (apt_seq) DO UPDATE SET
         sgg_cd = CASE WHEN excluded.apt_seq LIKE excluded.sgg_cd || '-%' THEN excluded.sgg_cd ELSE complexes.sgg_cd END,
         umd_nm = excluded.umd_nm, jibun = excluded.jibun, road_address = excluded.road_address,
         name = excluded.name, build_year = excluded.build_year, latest_deal_ym = excluded.latest_deal_ym
       WHERE (complexes.sgg_cd <> excluded.sgg_cd AND excluded.apt_seq LIKE excluded.sgg_cd || '-%')
          OR (complexes.latest_deal_ym <= excluded.latest_deal_ym
              AND (complexes.sgg_cd = excluded.sgg_cd OR complexes.apt_seq NOT LIKE complexes.sgg_cd || '-%'))`,
      [JSON.stringify(complexes), sggCd, dealYm],
    );

    await client.query("DELETE FROM trades WHERE sgg_cd = $1 AND deal_ym = $2", [sggCd, dealYm]);
    await client.query(
      `INSERT INTO trades (sgg_cd, deal_ym, apt_seq, deal_date, area_m2, amount_manwon, floor, apt_dong,
                           dealing_type, is_cancelled, cancelled_on, registered_on, raw)
       SELECT $2, $3, "aptSeq", "dealDate", "areaM2", "amountManwon", floor, "aptDong",
              "dealingType", "isCancelled", "cancelledOn", "registeredOn", raw
       FROM jsonb_to_recordset($1::jsonb) AS t(
         "aptSeq" text, "dealDate" date, "areaM2" numeric, "amountManwon" integer, floor integer, "aptDong" text,
         "dealingType" text, "isCancelled" boolean, "cancelledOn" date, "registeredOn" date, raw jsonb)`,
      [JSON.stringify(trades), sggCd, dealYm],
    );
    await client.query(
      `INSERT INTO trade_events (apt_seq, area_m2, type, deal_date, amount_manwon, floor)
       SELECT "aptSeq", "areaM2", type, "dealDate", "amountManwon", floor
       FROM jsonb_to_recordset($1::jsonb) AS t(
         "aptSeq" text, "areaM2" numeric, type text, "dealDate" date, "amountManwon" integer, floor integer)`,
      [JSON.stringify(events)],
    );
    if (runStartedAt) {
      await client.query(
        `INSERT INTO collection_runs (sgg_cd, deal_ym, status, previous_count, trade_count, started_at, finished_at)
         VALUES ($1, $2, 'success', $3, $4, $5, clock_timestamp())`,
        [sggCd, dealYm, previousCount, trades.length, runStartedAt],
      );
    }
    await client.query("COMMIT");
    return { previousCount, count: trades.length, cancelled, events: events.length };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
