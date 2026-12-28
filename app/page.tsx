import Link from "next/link";
import { getPool } from "../src/db";
import { formatMonth } from "../src/format";
import { isValidSearchQuery } from "../src/http";
import { getCoverage, listNeighborhoods, listRecentDeals, searchComplexes } from "../src/queries";
import { regionName } from "../src/regions";
import { ComplexList } from "./complex-list";
import { LinkPending } from "./link-pending";
import { WatchNotice } from "./watch/watch-provider";

const LIMIT = 50;
const RECENT_LIMIT = 10;

export default async function Home({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { q } = await searchParams;
  const query = (Array.isArray(q) ? q[0] : q)?.trim() ?? "";
  const valid = isValidSearchQuery(query);
  const [coverage, results, recent, neighborhoods] = await Promise.all([
    getCoverage(getPool()),
    valid ? searchComplexes(getPool(), query, LIMIT) : [],
    query ? [] : listRecentDeals(getPool(), RECENT_LIMIT),
    query ? [] : listNeighborhoods(getPool()),
  ]);

  return (
    <main>
      <h1>어느 단지가 궁금하세요?</h1>
      <form className="search" action="/" role="search">
        <input
          type="search" name="q" defaultValue={query} key={query} required minLength={2} maxLength={50}
          placeholder="단지명, 동, 주소" aria-label="단지 검색" autoComplete="off"
        />
        <button>검색</button>
      </form>
      {coverage.length === 0 ? (
        <p className="muted">아직 수집된 거래가 없습니다.</p>
      ) : (
        coverage.map((c) => (
          <p className="muted" key={c.sggCd}>
            {regionName(c.sggCd)} 매매 · {formatMonth(c.from)}~{formatMonth(c.to)} 계약 ·{" "}
            <Link href="/status" className="nowrap">
              {c.collectedAt.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })} 갱신
            </Link>
          </p>
        ))
      )}

      {query && !valid && <p className="notice">검색어를 2~50자로 입력해 주세요.</p>}
      {valid && results.length === 0 && (
        <p className="notice">‘{query}’에 맞는 단지가 없습니다. 단지명 일부나 동 이름으로 찾아보세요.</p>
      )}
      {results.length > 0 && <ComplexList label="검색 결과" items={results} compareQuery={query} />}
      {results.length === LIMIT && <p className="muted">앞의 {LIMIT}개만 표시했습니다. 검색어를 더 자세히 입력해 보세요.</p>}

      {!query && <WatchNotice />}

      {recent.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <h2>최근 계약된 거래</h2>
          <p className="muted">계약일이 가장 최근인 순서이며, 해제된 거래는 뺐습니다.</p>
          <ComplexList label="최근 계약된 거래" items={recent} />
        </section>
      )}
      {neighborhoods.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <h2>동네별로 보기</h2>
          <p className="muted">최근 12개월 동안 거래된 단지를 봅니다.</p>
          <nav className="chips" aria-label="동네">
            {neighborhoods.map((n) => (
              <Link
                key={`${n.sggCd}:${n.umdName}`}
                href={`/find?${new URLSearchParams({ region: `${n.sggCd}:${n.umdName}`, area: "", months: "12" })}`}
              >
                {n.umdName}<LinkPending />
              </Link>
            ))}
          </nav>
        </section>
      )}
    </main>
  );
}
