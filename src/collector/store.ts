import type pg from "pg";
import type { Trade } from "../molit/parse";

export interface ReplaceResult {
  previousCount: number | null;
  count: number;
  cancelled: number;
}

/** 한 구·한 달의 거래를 트랜잭션 하나로 통째로 교체한다. 실패하면 기존 데이터가 그대로 남는다. */
export async function replaceMonth(
  pool: pg.Pool,
  sggCd: string,
  dealYm: string,
  trades: Trade[],
  { allowEmpty = false } = {},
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

    const cancelled = trades.filter((t) => t.isCancelled).length;
    await client.query(
      `INSERT INTO collected_months VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (sgg_cd, deal_ym) DO UPDATE SET
         trade_count = excluded.trade_count,
         cancelled_count = excluded.cancelled_count,
         collected_at = excluded.collected_at`,
      [sggCd, dealYm, trades.length, cancelled],
    );

    // 과거 월을 나중에 수집해도 최신 단지명·주소를 덮어쓰지 않는다.
    const complexes = [...new Map(trades.map((t) => [t.aptSeq, t])).values()];
    await client.query(
      `INSERT INTO complexes (apt_seq, sgg_cd, umd_nm, jibun, road_address, name, build_year, latest_deal_ym)
       SELECT "aptSeq", $2, "umdName", jibun, "roadAddress", "aptName", "buildYear", $3
       FROM jsonb_to_recordset($1::jsonb) AS t(
         "aptSeq" text, "umdName" text, jibun text, "roadAddress" text, "aptName" text, "buildYear" integer)
       ON CONFLICT (apt_seq) DO UPDATE SET
         umd_nm = excluded.umd_nm, jibun = excluded.jibun, road_address = excluded.road_address,
         name = excluded.name, build_year = excluded.build_year, latest_deal_ym = excluded.latest_deal_ym
       WHERE complexes.latest_deal_ym <= excluded.latest_deal_ym`,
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
    await client.query("COMMIT");
    return { previousCount, count: trades.length, cancelled };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
