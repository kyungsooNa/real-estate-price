import type pg from "pg";
import { AREA_GROUP_SQL, inRegionSql } from "./area";
import { AREA_GAP_M2 } from "./compare";
import { recentMonths } from "./collector/months";
import { REGION_NAMES } from "./regions";

export interface Deal {
  dealDate: string;
  areaM2: number;
  amountManwon: number;
  floor: number | null;
}

export interface Complex {
  aptSeq: string;
  name: string;
  sggCd: string;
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
  dealingType: string | null;
  dayCount: number;
  minAmountManwon: number;
  maxAmountManwon: number;
  directCount: number;
  brokeredCount: number;
}

export interface AreaSummary {
  /** 면적 묶음 (src/area.ts) */
  area: number;
  /** 묶음에 들어 있는 실제 전용면적, 작은 순 */
  exactAreas: number[];
  tradeCount: number;
  latestDeal: LatestDayDeal | null;
}

export interface TradeRow extends Deal {
  aptDong: string | null;
  dealingType: string | null;
  isCancelled: boolean;
  cancelledOn: string | null;
  registeredOn: string | null;
  /** 화면에 보이는 내용이 모두 같은 거래의 수(자신 포함). 자료에 호수가 없어 별개 거래인지 알 수 없다. */
  sameCount: number;
}

export interface Trend {
  area: number;
  from: string;
  to: string;
  points: Deal[];
  /** 표본이 없으면 medianManwon은 null이다. 화면에는 기간과 tradeCount를 함께 표시한다. */
  recent: { months: 12; from: string; to: string; tradeCount: number; medianManwon: number | null };
  /** 조회 기간 중 아직 수집하지 않은 계약월. 비어 있지 않으면 결과가 불완전하다. */
  missingMonths: string[];
}

const COMPLEX_COLUMNS = `c.apt_seq AS "aptSeq", c.name, c.sgg_cd AS "sggCd", c.umd_nm AS "umdName", c.jibun,
  c.road_address AS "roadAddress", c.build_year AS "buildYear"`;
const DEAL_COLUMNS = `deal_date AS "dealDate", area_m2::float8 AS "areaM2", amount_manwon AS "amountManwon", floor`;
// trades.id는 재수집 때 바뀌므로, 같은 날 거래의 순서는 거래 내용으로 먼저 정한다.
const NEWEST_FIRST = "deal_date DESC, amount_manwon DESC, floor DESC NULLS LAST, area_m2, id";

/** 공백으로 나눈 모든 단어가 단지명·구·법정동·주소 어딘가에 있는 단지를 찾는다. */
export async function searchComplexes(pool: pg.Pool, query: string, limit: number): Promise<ComplexSearchResult[]> {
  const words = query.trim().split(/\s+/).map(escapeLike);
  const { rows } = await pool.query<ComplexSearchResult>(
    `SELECT ${COMPLEX_COLUMNS}, to_jsonb(latest) AS "latestDeal"
     FROM complexes c
     LEFT JOIN LATERAL (
       SELECT ${DEAL_COLUMNS} FROM active_trades t WHERE t.apt_seq = c.apt_seq ORDER BY ${NEWEST_FIRST} LIMIT 1
     ) latest ON true
     WHERE concat_ws(' ', $4::jsonb ->> c.sgg_cd, c.umd_nm, c.name, replace(c.name, ' ', ''), c.jibun, c.road_address) ILIKE ALL ($1::text[])
       -- 정정으로 거래가 모두 사라진 단지는 보여줄 내용이 없다
       AND EXISTS (SELECT 1 FROM trades t WHERE t.apt_seq = c.apt_seq)
     ORDER BY replace(c.name, ' ', '') ILIKE $2 DESC,
       -- '강남'처럼 구 이름과 겹치는 말은 단지명에 들어 있는 곳을 구 전체보다 먼저 보여준다
       replace(c.name, ' ', '') ILIKE '%' || $2 DESC, c.name, c.umd_nm, c.apt_seq
     LIMIT $3`,
    [words.map((w) => `%${w}%`), `${words.join("")}%`, limit, JSON.stringify(REGION_NAMES)],
  );
  return rows;
}

/** 해제되지 않은 거래를 계약일 최신순으로 단지 정보와 함께 준다. */
export async function listRecentDeals(pool: pg.Pool, limit: number): Promise<ComplexSearchResult[]> {
  const { rows } = await pool.query<ComplexSearchResult>(
    `SELECT ${COMPLEX_COLUMNS}, to_jsonb(d) AS "latestDeal"
     FROM (
       SELECT row_number() OVER () AS position, t.* FROM (
         SELECT apt_seq, ${DEAL_COLUMNS} FROM active_trades ORDER BY ${NEWEST_FIRST} LIMIT $1
       ) t
     ) d JOIN complexes c USING (apt_seq)
     ORDER BY d.position`,
    [limit],
  );
  return rows;
}

export async function getComplex(pool: pg.Pool, aptSeq: string): Promise<(Complex & { areas: AreaSummary[] }) | null> {
  const complex = await pool.query<Complex>(`SELECT ${COMPLEX_COLUMNS} FROM complexes c WHERE c.apt_seq = $1`, [aptSeq]);
  if (!complex.rows[0]) return null;
  const areas = await pool.query<AreaSummary>(
    `SELECT a.area::int, a."exactAreas", a.count AS "tradeCount", to_jsonb(latest) AS "latestDeal"
     FROM (
       SELECT ${AREA_GROUP_SQL} AS area, array_agg(DISTINCT area_m2::float8 ORDER BY area_m2::float8) AS "exactAreas",
              (count(*) FILTER (WHERE NOT is_cancelled))::int AS count,
              max(deal_date) FILTER (WHERE NOT is_cancelled) AS latest_date
       FROM trades WHERE apt_seq = $1 GROUP BY 1
     ) a
     LEFT JOIN LATERAL (
       SELECT ${DEAL_COLUMNS}, dealing_type AS "dealingType", (count(*) OVER ())::int AS "dayCount",
              min(amount_manwon) OVER () AS "minAmountManwon", max(amount_manwon) OVER () AS "maxAmountManwon",
              (count(*) FILTER (WHERE dealing_type = '직거래') OVER ())::int AS "directCount",
              (count(*) FILTER (WHERE dealing_type = '중개거래') OVER ())::int AS "brokeredCount"
       FROM active_trades t
       WHERE t.apt_seq = $1 AND ${AREA_GROUP_SQL} = a.area AND t.deal_date = a.latest_date
       ORDER BY ${NEWEST_FIRST} LIMIT 1
     ) latest ON true
     ORDER BY a.area`,
    [aptSeq],
  );
  return { ...complex.rows[0], areas: areas.rows };
}

/** 거래 내역. 해제 건도 isCancelled로 표시해 포함한다. */
export async function listTrades(
  pool: pg.Pool,
  aptSeq: string,
  { area, page, limit }: { area: number | null; page: number; limit: number },
): Promise<{ totalCount: number; trades: TradeRow[] }> {
  const where = `apt_seq = $1 AND ($2::int IS NULL OR ${AREA_GROUP_SQL} = $2)`;
  const [total, trades] = await Promise.all([
    pool.query<{ count: number }>(`SELECT count(*)::int AS count FROM trades WHERE ${where}`, [aptSeq, area]),
    pool.query<TradeRow>(
      `SELECT ${DEAL_COLUMNS}, apt_dong AS "aptDong", dealing_type AS "dealingType", is_cancelled AS "isCancelled",
              cancelled_on AS "cancelledOn", registered_on AS "registeredOn",
              (count(*) OVER (PARTITION BY deal_date, area_m2, amount_manwon, floor, apt_dong, dealing_type,
                                           is_cancelled, cancelled_on, registered_on))::int AS "sameCount"
       FROM trades WHERE ${where} ORDER BY ${NEWEST_FIRST} LIMIT $3 OFFSET $4`,
      [aptSeq, area, limit, (page - 1) * limit],
    ),
  ]);
  return { totalCount: total.rows[0]!.count, trades: trades.rows };
}

/** 한 면적 묶음의 개별 거래점(이번 달 포함 최근 months개월)과 최근 12개월 중위값. 해제 건은 제외한다. */
export async function getTrend(
  pool: pg.Pool,
  aptSeq: string,
  { area, months, now = new Date() }: { area: number; months: number; now?: Date },
): Promise<Trend> {
  const { from, to } = periodOf(months, now);
  const recentFrom = periodOf(12, now).from;

  const [points, recent, missing] = await Promise.all([
    pool.query<Deal>(
      `SELECT ${DEAL_COLUMNS} FROM active_trades
       WHERE apt_seq = $1 AND ${AREA_GROUP_SQL} = $2 AND deal_date BETWEEN $3 AND $4
       ORDER BY deal_date, amount_manwon, floor, id`,
      [aptSeq, area, from, to],
    ),
    pool.query<{ tradeCount: number; medianManwon: number | null }>(
      `SELECT count(*)::int AS "tradeCount",
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY amount_manwon))::int AS "medianManwon"
       FROM active_trades WHERE apt_seq = $1 AND ${AREA_GROUP_SQL} = $2 AND deal_date BETWEEN $3 AND $4`,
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
    area,
    from,
    to,
    points: points.rows,
    recent: { months: 12, from: recentFrom, to, ...recent.rows[0]! },
    missingMonths: missing.rows.map((r) => r.ym),
  };
}

export interface YearlyMedian {
  year: number;
  /** 최근 36개월에 들어오는 달. 첫해와 올해는 1년이 안 될 수 있다. */
  fromMonth: number;
  toMonth: number;
  tradeCount: number;
  medianManwon: number | null;
  /** 이 중 아직 수집하지 않은 달의 수 */
  missingMonths: number;
}

/** 최근 36개월을 계약 연도로 나눈 중위값과 표본 수, 오래된 해부터. 해제 건은 제외한다. */
export async function getYearlyMedians(
  pool: pg.Pool,
  aptSeq: string,
  { area, now = new Date() }: { area: number; now?: Date },
): Promise<YearlyMedian[]> {
  const { rows } = await pool.query<YearlyMedian>(
    `WITH years AS (
       SELECT left(ym, 4)::int AS year, min(right(ym, 2))::int AS from_month, max(right(ym, 2))::int AS to_month,
              (count(*) FILTER (WHERE NOT EXISTS (
                SELECT 1 FROM collected_months m JOIN complexes c USING (sgg_cd)
                WHERE c.apt_seq = $1 AND m.deal_ym = ym)))::int AS missing
       FROM unnest($3::text[]) AS ym GROUP BY 1
     ), medians AS (
       SELECT extract(year FROM deal_date)::int AS year, count(*)::int AS count,
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY amount_manwon))::int AS median
       FROM active_trades
       WHERE apt_seq = $1 AND ${AREA_GROUP_SQL} = $2 AND deal_date BETWEEN $4 AND $5 GROUP BY 1
     )
     SELECT y.year, y.from_month AS "fromMonth", y.to_month AS "toMonth", coalesce(m.count, 0) AS "tradeCount",
            m.median AS "medianManwon", y.missing AS "missingMonths"
     FROM years y LEFT JOIN medians m USING (year) ORDER BY y.year`,
    [aptSeq, area, recentMonths(36, now), periodOf(36, now).from, periodOf(36, now).to],
  );
  return rows;
}

export interface ExtremeDeal extends Deal {
  dealingType: string | null;
}

/** 최근 36개월에서 가장 비싼 거래와 가장 싼 거래. 금액이 같으면 나중 거래다. 해제 건은 제외한다. */
export async function getExtremeDeals(
  pool: pg.Pool,
  aptSeq: string,
  { area, now = new Date() }: { area: number; now?: Date },
): Promise<{ highest: ExtremeDeal; lowest: ExtremeDeal } | null> {
  const { from, to } = periodOf(36, now);
  const pick = (direction: "ASC" | "DESC") => pool.query<ExtremeDeal>(
    `SELECT ${DEAL_COLUMNS}, dealing_type AS "dealingType" FROM active_trades
     WHERE apt_seq = $1 AND ${AREA_GROUP_SQL} = $2 AND deal_date BETWEEN $3 AND $4
     ORDER BY amount_manwon ${direction}, ${NEWEST_FIRST} LIMIT 1`,
    [aptSeq, area, from, to],
  );
  const [high, low] = await Promise.all([pick("DESC"), pick("ASC")]);
  return high.rows[0] && low.rows[0] ? { highest: high.rows[0], lowest: low.rows[0] } : null;
}

export interface TradeFilter {
  /** 시군구 코드 다섯 자리, 또는 시·도 전체를 뜻하는 앞 두 자리 */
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
  /** 면적 묶음 */
  area: number;
  /** 조건에 맞는 가장 최근 거래 */
  deal: Deal;
  matchedCount: number;
  /** 금액과 관계없이 기간 안의 가장 최근 거래. deal보다 최신이면 지금은 예산을 벗어났을 수 있다. */
  latestDeal: Deal;
  tradeCount: number;
}

/** 조건에 맞는 거래가 있었던 단지를 면적 묶음별로 찾는다. 해제 건은 제외한다. */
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
         SELECT t.id, t.apt_seq, ${AREA_GROUP_SQL} AS area, t.area_m2, t.deal_date, t.amount_manwon, t.floor
         FROM active_trades t JOIN complexes c USING (apt_seq)
         WHERE t.deal_date BETWEEN $1 AND $2
           AND ($3::text IS NULL OR ${inRegionSql("c.sgg_cd", "$3")}) AND ($4::text IS NULL OR c.umd_nm = $4)
           AND ($5::numeric IS NULL OR t.area_m2 >= $5) AND ($6::numeric IS NULL OR t.area_m2 < $6)
       ), latest AS (
         SELECT DISTINCT ON (apt_seq, area) *, count(*) OVER (PARTITION BY apt_seq, area) AS total
         FROM period ORDER BY apt_seq, area, ${NEWEST_FIRST}
       ), matched AS (
         SELECT DISTINCT ON (apt_seq, area) *, count(*) OVER (PARTITION BY apt_seq, area) AS total
         FROM period
         WHERE ($7::int IS NULL OR amount_manwon >= $7) AND ($8::int IS NULL OR amount_manwon <= $8)
         ORDER BY apt_seq, area, ${NEWEST_FIRST}
       ), m AS (
         -- 보여줄 만큼만 먼저 고르고, 화면에 쓸 값은 그만큼만 만든다.
         SELECT m.*, row_number() OVER (ORDER BY ${order}, c.name, c.apt_seq, m.area) AS position, count(*) OVER () AS found
         FROM matched m JOIN complexes c USING (apt_seq)
         ORDER BY position LIMIT $9 OFFSET $10
       )
       SELECT ${COMPLEX_COLUMNS}, m.area::int, ${deal("m")} AS deal, m.total::int AS "matchedCount",
              ${deal("l")} AS "latestDeal", l.total::int AS "tradeCount", m.found::int AS "totalCount"
       FROM m JOIN latest l USING (apt_seq, area) JOIN complexes c USING (apt_seq)
       ORDER BY m.position`,
      [from, to, filter.sggCd, filter.umdName, filter.minArea, filter.maxArea, filter.minAmount, filter.maxAmount,
        limit, (page - 1) * limit],
    ),
    pool.query<{ ym: string }>(
      `SELECT DISTINCT ym
       FROM unnest($1::text[]) AS ym
       CROSS JOIN (SELECT DISTINCT sgg_cd FROM collected_months WHERE $2::text IS NULL OR ${inRegionSql("sgg_cd", "$2")}) s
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

export interface Location {
  aptSeq: string;
  lng: number;
  lat: number;
}

/** 저장된 단지 위치. 좌표를 찾지 못한 단지는 빠진다. */
export async function getLocations(pool: pg.Pool, aptSeqs: string[]): Promise<Location[]> {
  const { rows } = await pool.query<Location>(
    `SELECT apt_seq AS "aptSeq", lng, lat FROM complex_locations
     WHERE apt_seq = ANY ($1::text[]) ORDER BY array_position($1::text[], apt_seq)`,
    [aptSeqs],
  );
  return rows;
}

/** 좌표를 저장하기 전에는 지도를 권하지 않기 위해 확인한다. 테이블이 아직 없는 DB에서도 화면이 열려야 한다. */
export async function hasLocations(pool: pg.Pool): Promise<boolean> {
  const { rows } = await pool.query<{ exists: boolean }>("SELECT to_regclass('complex_locations') IS NOT NULL AS exists");
  if (!rows[0]!.exists) return false;
  return (await pool.query("SELECT 1 FROM complex_locations LIMIT 1")).rows.length > 0;
}

export interface SimilarArea extends Complex {
  /** 면적 묶음 */
  area: number;
  latestDeal: Deal;
}

/**
 * 같은 법정동에서 최근 12개월에 비슷한 면적이 거래된 단지. 단지마다 가장 가까운 면적의 최근 거래 하나를 고르고,
 * 기준 금액과 가까운 순으로 준다. 기준 금액이 없으면 최근 거래순이다.
 */
export async function findSimilar(
  pool: pg.Pool,
  { aptSeq, area, amountManwon, exclude, limit, now = new Date() }: {
    aptSeq: string; area: number; amountManwon: number | null; exclude: string[]; limit: number; now?: Date;
  },
): Promise<SimilarArea[]> {
  const { from, to } = periodOf(12, now);
  const { rows } = await pool.query<SimilarArea>(
    `SELECT ${COMPLEX_COLUMNS}, d.area::int,
            jsonb_build_object('dealDate', d.deal_date, 'areaM2', d.area_m2::float8, 'amountManwon', d.amount_manwon, 'floor', d.floor) AS "latestDeal"
     FROM (
       SELECT DISTINCT ON (apt_seq) apt_seq, ${AREA_GROUP_SQL} AS area, area_m2, deal_date, amount_manwon, floor
       FROM active_trades
       WHERE apt_seq IN (
           SELECT o.apt_seq FROM complexes o JOIN complexes base USING (sgg_cd, umd_nm)
           WHERE base.apt_seq = $1 AND o.apt_seq <> ALL ($2::text[]))
         AND abs(${AREA_GROUP_SQL} - $3::int) <= ${AREA_GAP_M2} AND deal_date BETWEEN $5 AND $6
       ORDER BY apt_seq, abs(${AREA_GROUP_SQL} - $3::int), ${NEWEST_FIRST}
     ) d JOIN complexes c USING (apt_seq)
     ORDER BY abs(d.amount_manwon - $4::int) NULLS LAST, d.deal_date DESC, c.name, c.apt_seq
     LIMIT $7`,
    [aptSeq, [aptSeq, ...exclude], area, amountManwon, from, to, limit],
  );
  return rows;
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
  areaM2: number;
  amountManwon: number;
  floor: number | null;
}

export interface WatchUpdate extends Complex {
  /** 면적 묶음 */
  area: number;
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
    `SELECT ${COMPLEX_COLUMNS}, w.area, to_jsonb(latest) AS "latestDeal", e.events,
       (SELECT count(*)::int FROM trade_events
        WHERE apt_seq = w."aptSeq" AND ${AREA_GROUP_SQL} = w.area AND id > w.seen AND id <= $2) AS "unreadCount"
     FROM jsonb_to_recordset($1::jsonb) AS w("aptSeq" text, area int, seen bigint)
     JOIN complexes c ON c.apt_seq = w."aptSeq"
     LEFT JOIN LATERAL (
       SELECT ${DEAL_COLUMNS} FROM active_trades t
       WHERE t.apt_seq = c.apt_seq AND ${AREA_GROUP_SQL} = w.area ORDER BY ${NEWEST_FIRST} LIMIT 1
     ) latest ON true
     CROSS JOIN LATERAL (
       SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id DESC), '[]') AS events
       FROM (
         SELECT id, type, deal_date AS "dealDate", area_m2::float8 AS "areaM2", amount_manwon AS "amountManwon", floor
         FROM trade_events WHERE apt_seq = c.apt_seq AND ${AREA_GROUP_SQL} = w.area AND id > w.seen AND id <= $2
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
