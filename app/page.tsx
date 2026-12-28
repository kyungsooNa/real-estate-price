import Link from "next/link";
import { compareHref } from "../src/compare";
import { getPool } from "../src/db";
import { formatAmount, formatDate, formatFloor, formatMonth } from "../src/format";
import { isValidSearchQuery } from "../src/http";
import { getCoverage, searchComplexes } from "../src/queries";
import { regionName } from "../src/regions";

const LIMIT = 50;

export default async function Home({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { q } = await searchParams;
  const query = (Array.isArray(q) ? q[0] : q)?.trim() ?? "";
  const valid = isValidSearchQuery(query);
  const [coverage, results] = await Promise.all([
    getCoverage(getPool()),
    valid ? searchComplexes(getPool(), query, LIMIT) : [],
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
      {results.length > 0 && (
        <ul className="results home-results" aria-label="검색 결과">
          {results.map((c) => (
            <li key={c.aptSeq}>
              <Link
                href={`/complexes/${encodeURIComponent(c.aptSeq)}${c.latestDeal ? `?area=${c.latestDeal.areaM2}` : ""}`}
              >
                <span>
                  <strong>{c.name}</strong>
                  <span className="muted">
                    {c.umdName} {c.jibun}
                    {c.buildYear && ` · ${c.buildYear}년`}
                  </span>
                </span>
                <span className="price">
                  {c.latestDeal ? (
                    <>
                      <strong>{formatAmount(c.latestDeal.amountManwon)}</strong>
                      <span className="muted">
                        {c.latestDeal.areaM2}㎡ · {formatFloor(c.latestDeal.floor)}
                      </span>
                      <span className="muted">{formatDate(c.latestDeal.dealDate)}</span>
                    </>
                  ) : (
                    <span className="muted">유효 거래 없음</span>
                  )}
                </span>
              </Link>
              <Link
                className="compare-start"
                aria-label={`${c.name} ${c.umdName} 비교 시작`}
                href={compareHref([{ aptSeq: c.aptSeq, area: c.latestDeal?.areaM2 ?? null }], { q: query })}
              >
                비교 시작
              </Link>
            </li>
          ))}
        </ul>
      )}
      {results.length === LIMIT && <p className="muted">앞의 {LIMIT}개만 표시했습니다. 검색어를 더 자세히 입력해 보세요.</p>}
    </main>
  );
}
