import type pg from "pg";
import { recentMonths } from "./collector/months";

export interface Deal {
  dealDate: string;
  areaM2: number;
  amountManwon: number;
  floor: number | null;
}

export interface Complex {
  aptSeq: string;
  name: string;
  umdName: string;
  jibun: string | null;
  roadAddress: string | null;
  buildYear: number | null;
}

export interface ComplexSearchResult extends Complex {
  /** 해제 건을 뺀 가장 최근 거래 */
  latestDeal: Deal | null;
}

/** 최근 유효 계약일의 가격 범위와 기존 대표 거래의 상세 정보. */
export interface LatestDayDeal extends Deal {
  dayCount: number;
  minAmountManwon: number;
  maxAmountManwon: number;
}

export interface AreaSummary {
  areaM2: number;
  tradeCount: number;
  latestDeal: LatestDayDeal | null;
}

export interface TradeRow extends Deal {
  aptDong: string | null;
  dealingType: string | null;
  isCancelled: boolean;
  cancelledOn: string | null;
  registeredOn: string | null;
}

export interface Trend {
  areaM2: number;
  from: string;
  to: string;
  points: Deal[];
  /** 표본이 없으면 medianManwon은 null이다. 화면에는 기간과 tradeCount를 함께 표시한다. */
  recent: { months: 12; from: string; to: string; tradeCount: number; medianManwon: number | null };
  /** 조회 기간 중 아직 수집하지 않은 계약월. 비어 있지 않으면 결과가 불완전하다. */
  missingMonths: string[];
}

const COMPLEX_COLUMNS = `c.apt_seq AS "aptSeq", c.name, c.umd_nm AS "umdName", c.jibun,
  c.road_address AS "roadAddress", c.build_year AS "buildYear"`;
const DEAL_COLUMNS = `deal_date AS "dealDate", area_m2::float8 AS "areaM2", amount_manwon AS "amountManwon", floor`;
// trades.id는 재수집 때 바뀌므로, 같은 날 거래의 순서는 거래 내용으로 먼저 정한다.
const NEWEST_FIRST = "deal_date DESC, amount_manwon DESC, floor DESC NULLS LAST, area_m2, id";

/** 공백으로 나눈 모든 단어가 단지명·법정동·주소 어딘가에 있는 단지를 찾는다. */
export async function searchComplexes(pool: pg.Pool, query: string, limit: number): Promise<ComplexSearchResult[]> {
  const words = query.trim().split(/\s+/).map(escapeLike);
  const { rows } = await pool.query<ComplexSearchResult>(
    `SELECT ${COMPLEX_COLUMNS}, to_jsonb(latest) AS "latestDeal"
     FROM complexes c
     LEFT JOIN LATERAL (
       SELECT ${DEAL_COLUMNS} FROM active_trades t WHERE t.apt_seq = c.apt_seq ORDER BY ${NEWEST_FIRST} LIMIT 1
     ) latest ON true
     WHERE concat_ws(' ', c.umd_nm, c.name, replace(c.name, ' ', ''), c.jibun, c.road_address) ILIKE ALL ($1::text[])
       -- 정정으로 거래가 모두 사라진 단지는 보여줄 내용이 없다
       AND EXISTS (SELECT 1 FROM trades t WHERE t.apt_seq = c.apt_seq)
     ORDER BY replace(c.name, ' ', '') ILIKE $2 DESC, c.name, c.umd_nm, c.apt_seq
     LIMIT $3`,
    [words.map((w) => `%${w}%`), `${words.join("")}%`, limit],
  );
  return rows;
}

export async function getComplex(pool: pg.Pool, aptSeq: string): Promise<(Complex & { areas: AreaSummary[] }) | null> {
  const complex = await pool.query<Complex>(`SELECT ${COMPLEX_COLUMNS} FROM complexes c WHERE c.apt_seq = $1`, [aptSeq]);
  if (!complex.rows[0]) return null;
  const areas = await pool.query<AreaSummary>(
    `SELECT a.area_m2::float8 AS "areaM2", a.count AS "tradeCount", to_jsonb(latest) AS "latestDeal"
     FROM (
       SELECT area_m2, (count(*) FILTER (WHERE NOT is_cancelled))::int AS count,
              max(deal_date) FILTER (WHERE NOT is_cancelled) AS latest_date
       FROM trades WHERE apt_seq = $1 GROUP BY area_m2
     ) a
     LEFT JOIN LATERAL (
       SELECT ${DEAL_COLUMNS}, (count(*) OVER ())::int AS "dayCount",
              min(amount_manwon) OVER () AS "minAmountManwon", max(amount_manwon) OVER () AS "maxAmountManwon"
       FROM active_trades t
       WHERE t.apt_seq = $1 AND t.area_m2 = a.area_m2 AND t.deal_date = a.latest_date
       ORDER BY ${NEWEST_FIRST} LIMIT 1
     ) latest ON true
     ORDER BY a.area_m2`,
    [aptSeq],
  );
  return { ...complex.rows[0], areas: areas.rows };
}

/** 거래 내역. 해제 건도 isCancelled로 표시해 포함한다. */
export async function listTrades(
  pool: pg.Pool,
  aptSeq: string,
  { area, page, limit }: { area: string | null; page: number; limit: number },
): Promise<{ totalCount: number; trades: TradeRow[] }> {
  const where = "apt_seq = $1 AND ($2::numeric IS NULL OR area_m2 = $2)";
  const [total, trades] = await Promise.all([
    pool.query<{ count: number }>(`SELECT count(*)::int AS count FROM trades WHERE ${where}`, [aptSeq, area]),
    pool.query<TradeRow>(
      `SELECT ${DEAL_COLUMNS}, apt_dong AS "aptDong", dealing_type AS "dealingType", is_cancelled AS "isCancelled",
              cancelled_on AS "cancelledOn", registered_on AS "registeredOn"
       FROM trades WHERE ${where} ORDER BY ${NEWEST_FIRST} LIMIT $3 OFFSET $4`,
      [aptSeq, area, limit, (page - 1) * limit],
    ),
  ]);
  return { totalCount: total.rows[0]!.count, trades: trades.rows };
}

/** 한 전용면적의 개별 거래점(이번 달 포함 최근 months개월)과 최근 12개월 중위값. 해제 건은 제외한다. */
export async function getTrend(
  pool: pg.Pool,
  aptSeq: string,
  { area, months, now = new Date() }: { area: string; months: number; now?: Date },
): Promise<Trend> {
  const { from, to } = periodOf(months, now);
  const recentFrom = periodOf(12, now).from;

  const [points, recent, missing] = await Promise.all([
    pool.query<Deal>(
      `SELECT ${DEAL_COLUMNS} FROM active_trades
       WHERE apt_seq = $1 AND area_m2 = $2 AND deal_date BETWEEN $3 AND $4
       ORDER BY deal_date, amount_manwon, floor, id`,
      [aptSeq, area, from, to],
    ),
    pool.query<{ tradeCount: number; medianManwon: number | null }>(
      `SELECT count(*)::int AS "tradeCount",
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY amount_manwon))::int AS "medianManwon"
       FROM active_trades WHERE apt_seq = $1 AND area_m2 = $2 AND deal_date BETWEEN $3 AND $4`,
      [aptSeq, area, recentFrom, to],
    ),
    pool.query<{ ym: string }>(
      `SELECT ym FROM unnest($2::text[]) AS ym
       WHERE NOT EXISTS (
         SELECT 1 FROM collected_months m JOIN complexes c USING (sgg_cd) WHERE c.apt_seq = $1 AND m.deal_ym = ym)
       ORDER BY ym`,
      [aptSeq, recentMonths(Math.max(months, 12), now)],
    ),
  ]);
  return {
    areaM2: Number(area),
    from,
    to,
    points: points.rows,
    recent: { months: 12, from: recentFrom, to, ...recent.rows[0]! },
    missingMonths: missing.rows.map((r) => r.ym),
  };
}

export interface TradeFilter {
  sggCd: string | null;
  umdName: string | null;
  /** 전용면적 구간: minArea 이상, maxArea 미만 */
  minArea: number | null;
  maxArea: number | null;
  /** 금액 구간(만원): 양 끝 포함 */
  minAmount: number | null;
  maxAmount: number | null;
  months: number;
  sort: "recent" | "price";
}

export interface FoundArea extends Complex {
  areaM2: number;
  /** 조건에 맞는 가장 최근 거래 */
  deal: Deal;
  matchedCount: number;
  /** 금액과 관계없이 기간 안의 가장 최근 거래. deal보다 최신이면 지금은 예산을 벗어났을 수 있다. */
  latestDeal: Deal;
  tradeCount: number;
}

/** 조건에 맞는 거래가 있었던 단지를 전용면적별로 찾는다. 해제 건은 제외한다. */
export async function findTrades(
  pool: pg.Pool,
  filter: TradeFilter,
  { page, limit, now = new Date() }: { page: number; limit: number; now?: Date },
): Promise<{ totalCount: number; results: FoundArea[]; missingMonths: string[] }> {
  const { from, to } = periodOf(filter.months, now);
  const order = filter.sort === "price" ? "m.amount_manwon, m.deal_date DESC" : "m.deal_date DESC, m.amount_manwon";
  const deal = (alias: string) => `jsonb_build_object('dealDate', ${alias}.deal_date, 'areaM2', ${alias}.area_m2::float8,
    'amountManwon', ${alias}.amount_manwon, 'floor', ${alias}.floor)`;

  const [found, missing] = await Promise.all([
    pool.query<FoundArea & { totalCount: number }>(
      `WITH period AS (
         SELECT t.id, t.apt_seq, t.area_m2, t.deal_date, t.amount_manwon, t.floor
         FROM active_trades t JOIN complexes c USING (apt_seq)
         WHERE t.deal_date BETWEEN $1 AND $2
           AND ($3::text IS NULL OR c.sgg_cd = $3) AND ($4::text IS NULL OR c.umd_nm = $4)
           AND ($5::numeric IS NULL OR t.area_m2 >= $5) AND ($6::numeric IS NULL OR t.area_m2 < $6)
       ), latest AS (
         SELECT DISTINCT ON (apt_seq, area_m2) *, count(*) OVER (PARTITION BY apt_seq, area_m2) AS total
         FROM period ORDER BY apt_seq, area_m2, ${NEWEST_FIRST}
       ), matched AS (
         SELECT DISTINCT ON (apt_seq, area_m2) *, count(*) OVER (PARTITION BY apt_seq, area_m2) AS total
         FROM period
         WHERE ($7::int IS NULL OR amount_manwon >= $7) AND ($8::int IS NULL OR amount_manwon <= $8)
         ORDER BY apt_seq, area_m2, ${NEWEST_FIRST}
       )
       SELECT ${COMPLEX_COLUMNS}, m.area_m2::float8 AS "areaM2", ${deal("m")} AS deal, m.total::int AS "matchedCount",
              ${deal("l")} AS "latestDeal", l.total::int AS "tradeCount", (count(*) OVER ())::int AS "totalCount"
       FROM matched m JOIN latest l USING (apt_seq, area_m2) JOIN complexes c USING (apt_seq)
       ORDER BY ${order}, c.name, c.apt_seq, m.area_m2
       LIMIT $9 OFFSET $10`,
      [from, to, filter.sggCd, filter.umdName, filter.minArea, filter.maxArea, filter.minAmount, filter.maxAmount,
        limit, (page - 1) * limit],
    ),
    pool.query<{ ym: string }>(
      `SELECT DISTINCT ym
       FROM unnest($1::text[]) AS ym
       CROSS JOIN (SELECT DISTINCT sgg_cd FROM collected_months WHERE $2::text IS NULL OR sgg_cd = $2) s
       WHERE NOT EXISTS (SELECT 1 FROM collected_months m WHERE m.sgg_cd = s.sgg_cd AND m.deal_ym = ym)
       ORDER BY ym`,
      [recentMonths(filter.months, now), filter.sggCd],
    ),
  ]);
  return {
    totalCount: found.rows[0]?.totalCount ?? 0,
    results: found.rows.map(({ totalCount: _, ...row }) => row),
    missingMonths: missing.rows.map((r) => r.ym),
  };
}

/** 거래가 있는 법정동 목록 */
export async function listNeighborhoods(pool: pg.Pool): Promise<{ sggCd: string; umdName: string }[]> {
  const { rows } = await pool.query<{ sggCd: string; umdName: string }>(
    `SELECT DISTINCT sgg_cd AS "sggCd", umd_nm AS "umdName" FROM complexes c
     WHERE EXISTS (SELECT 1 FROM trades t WHERE t.apt_seq = c.apt_seq) ORDER BY 1, 2`,
  );
  return rows;
}

export interface WatchEvent {
  id: number;
  type: "new" | "cancelled" | "removed";
  dealDate: string;
  amountManwon: number;
  floor: number | null;
}

export interface WatchUpdate extends Complex {
  areaM2: number;
  latestDeal: Deal | null;
  unreadCount: number;
  /** 최신순 */
  events: WatchEvent[];
}

const MAX_EVENTS = 50;

/** 지금까지 기록된 마지막 변경의 id. 이 값까지 확인한 것으로 저장하면 이후 변경만 새 소식이 된다. */
export async function getEventCursor(pool: pg.Pool): Promise<number> {
  const { rows } = await pool.query<{ cursor: number }>(`SELECT coalesce(max(id), 0)::float8 AS cursor FROM trade_events`);
  return rows[0]!.cursor;
}

export async function getWatchUpdates(
  pool: pg.Pool, items: { aptSeq: string; area: number; seen: number }[], cursor: number, before: number | null,
): Promise<WatchUpdate[]> {
  const { rows } = await pool.query<WatchUpdate>(
    `SELECT ${COMPLEX_COLUMNS}, w.area::float8 AS "areaM2", to_jsonb(latest) AS "latestDeal", e.events,
       (SELECT count(*)::int FROM trade_events
        WHERE apt_seq = w."aptSeq" AND area_m2 = w.area AND id > w.seen AND id <= $2) AS "unreadCount"
     FROM jsonb_to_recordset($1::jsonb) AS w("aptSeq" text, area numeric, seen bigint)
     JOIN complexes c ON c.apt_seq = w."aptSeq"
     LEFT JOIN LATERAL (
       SELECT ${DEAL_COLUMNS} FROM active_trades t
       WHERE t.apt_seq = c.apt_seq AND t.area_m2 = w.area ORDER BY ${NEWEST_FIRST} LIMIT 1
     ) latest ON true
     CROSS JOIN LATERAL (
       SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id DESC), '[]') AS events
       FROM (
         SELECT id, type, deal_date AS "dealDate", amount_manwon AS "amountManwon", floor
         FROM trade_events WHERE apt_seq = c.apt_seq AND area_m2 = w.area AND id > w.seen AND id <= $2
           AND ($3::bigint IS NULL OR id < $3)
         ORDER BY id DESC LIMIT ${MAX_EVENTS}
       ) x
     ) e`,
    [JSON.stringify(items), cursor, before],
  );
  return rows;
}

export interface Coverage {
  sggCd: string;
  from: string;
  to: string;
  collectedAt: Date;
}

/** 지역별 수집 범위. 화면에서 어느 지역·기간을 찾을 수 있는지 알리는 데 쓴다. */
export async function getCoverage(pool: pg.Pool): Promise<Coverage[]> {
  const { rows } = await pool.query<Coverage>(
    `SELECT sgg_cd AS "sggCd", min(deal_ym) AS "from", max(deal_ym) AS "to", max(collected_at) AS "collectedAt"
     FROM collected_months GROUP BY sgg_cd ORDER BY sgg_cd`,
  );
  return rows;
}

/** 이번 달을 포함한 최근 months개 계약월의 첫날부터 오늘(한국 시간)까지 */
function periodOf(months: number, now: Date): { from: string; to: string } {
  const oldest = recentMonths(months, now).at(-1)!;
  return {
    from: `${oldest.slice(0, 4)}-${oldest.slice(4)}-01`,
    to: new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10),
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
