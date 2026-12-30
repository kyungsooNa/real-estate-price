import Link from "next/link";
import { getPool } from "../src/db";
import { parseFind } from "../src/find";
import { formatMonth } from "../src/format";
import { isValidSearchQuery } from "../src/http";
import { findTrades, getCoverage, getLocations, hasLocations, listNeighborhoods, listRecentDeals, searchComplexes } from "../src/queries";
import { findHref, matchRegions, regionName, regionsLabel, trendHref } from "../src/regions";
import { ComplexList } from "./complex-list";
import { FindMap } from "./find/find-map";
import { LinkPending } from "./link-pending";
import { NeighborhoodPicker } from "./neighborhood-picker";
import { RecentComplexes } from "./recent-complexes";
import { WatchNotice } from "./watch/watch-provider";

const LIMIT = 50;
const RECENT_LIMIT = 5;
const HOME_MAP_LIMIT = 80;
const HOME_MAP_PARAMS = { region: "11", months: "3", view: "map" };

async function getHomeMap() {
  const { filter } = parseFind(HOME_MAP_PARAMS);
  const pool = getPool();
  if (!filter || !(await hasLocations(pool))) return null;
  const { results } = await findTrades(pool, filter, { page: 1, limit: HOME_MAP_LIMIT });
  if (!results.length) return null;
  const locations = await getLocations(pool, [...new Set(results.map(({ aptSeq }) => aptSeq))]);
  if (!locations.length) return null;
  const mapped = new Set(locations.map(({ aptSeq }) => aptSeq));
  return {
    results: results.filter(({ aptSeq }) => mapped.has(aptSeq)),
    locations,
    budget: { minAmount: filter.minAmount, maxAmount: filter.maxAmount },
  };
}

export default async function Home({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { q } = await searchParams;
  const query = (Array.isArray(q) ? q[0] : q)?.trim() ?? "";
  const valid = isValidSearchQuery(query);
  const [coverage, results, recent, neighborhoods, homeMap] = await Promise.all([
    getCoverage(getPool()),
    valid ? searchComplexes(getPool(), query, LIMIT) : [],
    query ? [] : listRecentDeals(getPool(), RECENT_LIMIT),
    !query || valid ? listNeighborhoods(getPool()) : [],
    query ? null : getHomeMap(),
  ]);

  const regions = valid ? matchRegions(query, neighborhoods) : [];
  // 같은 이름의 동이 여러 구에 있으면 어느 구를 찾는지 알 수 없으므로 동향은 권하지 않는다.
  const districts = [...new Set(regions.map((r) => r.region.slice(0, 5)))];
  const trendRegions = districts.length <= 3 ? districts : [];
  const samePeriod = coverage.every((c) => c.from === coverage[0]!.from && c.to === coverage[0]!.to);
  // 갱신이 늦은 지역이 가려지지 않게 가장 오래된 날짜를 쓴다.
  const oldestUpdate = coverage.map((c) => c.collectedAt).sort((a, b) => a.getTime() - b.getTime())[0];

  return (
    <main>
      <h1>어느 단지가 궁금하세요?</h1>
      <form className="search" action="/" role="search">
        <input
          type="search" name="q" defaultValue={query} key={query} required minLength={2} maxLength={50}
          placeholder="단지명, 구·동, 주소" aria-label="단지 검색" autoComplete="off"
        />
        <button>검색</button>
      </form>
      {coverage.length === 0 ? (
        <p className="muted">아직 수집된 거래가 없습니다.</p>
      ) : (
        <p className="muted">
          {regionsLabel(coverage.map((c) => c.sggCd))} 매매 ·{" "}
          {samePeriod ? `${formatMonth(coverage[0]!.from)}~${formatMonth(coverage[0]!.to)} 계약` : "수집 기간은 지역마다 다름"} ·{" "}
          <Link href="/status" className="nowrap">
            {oldestUpdate!.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })} 갱신
          </Link>
        </p>
      )}

      {query && !valid && <p className="notice">검색어를 2~50자로 입력해 주세요.</p>}
      {regions.length > 0 && (
        <section style={{ marginTop: 24 }}>
          <h2>지역으로 보기</h2>
          <p className="muted">최근 12개월 동안 거래된 단지를 최근 거래순으로 봅니다.</p>
          <nav className="chips" aria-label="검색어와 같은 지역" style={{ marginTop: 8 }}>
            {regions.map((r) => <Link key={r.region} href={findHref(r.region)}>{r.label}<LinkPending /></Link>)}
            {trendRegions.map((r) => <Link key={`trend-${r}`} href={trendHref(r)}>{regionName(r)} 시세 동향<LinkPending /></Link>)}
          </nav>
        </section>
      )}
      {valid && results.length === 0 && (
        <p className="notice">‘{query}’에 맞는 단지가 없습니다. 단지명 일부나 동 이름으로 찾아보세요.</p>
      )}
      {results.length > 0 && <ComplexList label="검색 결과" items={results} compareQuery={query} />}
      {results.length === LIMIT && <p className="muted">앞의 {LIMIT}개만 표시했습니다. 검색어를 더 자세히 입력해 보세요.</p>}

      {!query && <WatchNotice />}
      {homeMap && (
        <section className="home-map" aria-labelledby="home-map-title">
          <div className="section-head">
            <h2 id="home-map-title">서울 실거래 지도</h2>
            <Link href={`/find?${new URLSearchParams(HOME_MAP_PARAMS)}`}>조건 검색 지도에서 더 보기<LinkPending /></Link>
          </div>
          <p className="muted">최근 3개월에 계약된 단지·면적 중 최신 {homeMap.results.length}건입니다.</p>
          <FindMap {...homeMap} preview />
        </section>
      )}
      {!query && coverage.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <div className="section-head">
            <h2>시세 동향</h2>
            <Link href="/trend">지역별 변동률 보기<LinkPending /></Link>
          </div>
          <p className="muted">같은 단지·면적끼리 비교해 구와 동이 얼마나 오르내렸는지 봅니다.</p>
        </section>
      )}
      {!query && <RecentComplexes />}

      {recent.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <h2>최근 계약된 거래</h2>
          <p className="muted">계약일이 가장 최근인 순서이며, 해제된 거래는 뺐습니다.</p>
          <ComplexList label="최근 계약된 거래" items={recent} />
        </section>
      )}
      {!query && neighborhoods.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <h2>동네별로 보기</h2>
          <p className="muted">최근 12개월 동안 거래된 단지를 봅니다.</p>
          <NeighborhoodPicker neighborhoods={neighborhoods} />
        </section>
      )}
    </main>
  );
}
