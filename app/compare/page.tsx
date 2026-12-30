import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { formatAreaGroup } from "../../src/area";
import { compareCautions, compareHref, comparePeriodStats, MAX_COMPARE, parseItems, pickArea, type CompareItem } from "../../src/compare";
import { getPool } from "../../src/db";
import { formatAmount, formatDate, formatElapsed, formatFloor, formatLatestDayPrice, formatMonth } from "../../src/format";
import { isValidSearchQuery } from "../../src/http";
import { findSimilar, getComplex, getTrend, searchComplexes } from "../../src/queries";
import { placeName } from "../../src/regions";
import { AreaSelect } from "../area-select";
import { ComplexName } from "../complex-name";
import { LinkPending } from "../link-pending";
import { WatchPicks } from "./watch-picks";

/** 제목과 본문이 같은 단지를 두 번 조회하지 않게 한다. */
const loadComplex = cache((aptSeq: string) => getComplex(getPool(), aptSeq));

const SEARCH_LIMIT = 20;
const SIMILAR_LIMIT = 5;

async function loadEntry({ aptSeq, area }: CompareItem, now: Date) {
  const complex = await loadComplex(aptSeq);
  const selected = complex && pickArea(complex.areas, area);
  if (!selected) return null;
  const trend = await getTrend(getPool(), aptSeq, { area: selected.area, months: 12, now });
  return {
    ...complex, area: selected.area, latestDeal: selected.latestDeal,
    stats: comparePeriodStats(trend.recent, trend.missingMonths.length),
    missingMonths: trend.missingMonths,
  };
}

interface Props {
  searchParams: Promise<{ item?: string | string[]; q?: string | string[] }>;
}

/** 탭과 즐겨찾기에서 어느 단지를 비교했는지 구분되게 한다. */
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const aptSeqs = new Set(parseItems((await searchParams).item).map((i) => i.aptSeq));
  const names = (await Promise.all([...aptSeqs].map(loadComplex))).flatMap((c) => c?.name ?? []);
  return { title: names.length > 0 ? `${names.join(", ")} 비교` : "단지 비교" };
}

export default async function ComparePage({ searchParams }: Props) {
  const params = await searchParams;
  const requested = parseItems(params.item);
  const query = [params.q].flat()[0]?.trim() ?? "";
  const valid = isValidSearchQuery(query);
  const search = valid ? { q: query } : undefined;

  const now = new Date();
  const [loaded, results] = await Promise.all([
    Promise.all(requested.map((item) => loadEntry(item, now))),
    valid ? searchComplexes(getPool(), query, SEARCH_LIMIT) : [],
  ]);
  const entries = loaded.filter((e) => e !== null);
  // 면적을 보정한 실제 선택값. 링크는 모두 이 값으로 만든다.
  const items: CompareItem[] = entries.map((e) => ({ aptSeq: e.aptSeq, area: e.area }));
  const cautions = compareCautions(entries);
  const full = entries.length >= MAX_COMPARE;
  const base = entries[0];
  const similar = !base || full || query ? [] : await findSimilar(getPool(), {
    aptSeq: base.aptSeq, area: base.area, amountManwon: base.latestDeal?.amountManwon ?? null,
    exclude: items.map((i) => i.aptSeq), limit: SIMILAR_LIMIT,
  });

  return (
    <main>
      <h1>단지 비교</h1>
      <p className="muted">비슷한 면적의 최근 실거래를 {MAX_COMPARE}곳까지 나란히 봅니다. 주소를 저장하거나 공유하면 그대로 다시 열립니다.</p>
      {entries.length < requested.length && <p className="notice">찾을 수 없는 단지는 비교에서 뺐습니다.</p>}

      {entries.length > 0 && (
        <section className="card" aria-label="비교 결과">
          <table className="compare">
            <thead>
              <tr>
                <td />
                {entries.map((e, i) => (
                  <th key={i} scope="col">
                    <Link href={`/complexes/${encodeURIComponent(e.aptSeq)}?area=${e.area}`}><ComplexName name={e.name} /></Link>
                    <span className="muted">{placeName(e)}{e.buildYear && ` · ${e.buildYear}년`}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">전용 면적</th>
                {entries.map((e, i) => (
                  <td key={i}>
                    <AreaSelect
                      compact
                      label={`${e.name} 전용면적`} value={e.area}
                      options={e.areas.map((a) => ({
                        area: a.area,
                        count: a.tradeCount,
                        href: compareHref(items.map((item, j) => (j === i ? { ...item, area: a.area } : item)), search),
                      }))}
                    />
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">최근 실거래</th>
                {entries.map((e, i) => (
                  <td key={i}>
                    <strong>{e.latestDeal ? formatLatestDayPrice(e.latestDeal) : "유효 거래 없음"}</strong>
                    {e.latestDeal?.dayCount === 1 && <span className="muted">{e.latestDeal.areaM2}㎡</span>}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">계약일</th>
                {entries.map((e, i) => (
                  <td key={i}>
                    {e.latestDeal ? (
                      <>
                        <strong>{formatElapsed(e.latestDeal.dealDate)}</strong>
                        <span className="muted">{formatDate(e.latestDeal.dealDate)}</span>
                      </>
                    ) : "–"}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">층</th>
                {entries.map((e, i) => (
                  <td key={i}>
                    {e.latestDeal && e.latestDeal.dayCount > 1
                      ? <Link href={`/complexes/${encodeURIComponent(e.aptSeq)}?area=${e.area}#trades`}>거래별 층 보기</Link>
                      : e.latestDeal ? formatFloor(e.latestDeal.floor) : "–"}
                  </td>
                ))}
              </tr>
              {entries.some((e) => e.missingMonths.length > 0) && (
                <tr>
                  <th scope="row">수집 기간</th>
                  {entries.map((e, i) => (
                    <td key={i}>
                      {e.stats.coverage}
                      {e.missingMonths.length > 0 && (
                        <details>
                          <summary>미수집 월</summary>
                          {e.missingMonths.map(formatMonth).join(", ")}
                        </details>
                      )}
                    </td>
                  ))}
                </tr>
              )}
              <tr>
                <th scope="row">12개월 중위값</th>
                {entries.map((e, i) => (
                  <td key={i}>
                    {e.stats.median}
                    {e.stats.trades !== e.stats.median && <span className="muted">{e.stats.trades}</span>}
                  </td>
                ))}
              </tr>
              <tr>
                <td />
                {entries.map((e, i) => (
                  <td key={i}>
                    <Link href={compareHref(items.filter((_, j) => j !== i), search)} aria-label={`${e.name} 비교에서 빼기`}>빼기</Link>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </section>
      )}
      {cautions.map((c) => <p className="notice" key={c}>{c}</p>)}

      {full ? (
        <p className="muted" style={{ marginTop: 16 }}>{MAX_COMPARE}곳을 모두 골랐습니다. 다른 단지를 보려면 하나를 빼 주세요.</p>
      ) : (
        <section style={{ marginTop: 24 }}>
          <h2>{entries.length === 0 ? "첫 단지 고르기" : "비교할 단지 추가"}</h2>
          <form className="search" action="/compare" role="search">
            {items.map((i) => <input key={i.aptSeq + i.area} type="hidden" name="item" value={`${i.aptSeq}:${i.area}`} />)}
            <input
              type="search" name="q" defaultValue={query} key={query} required minLength={2} maxLength={50}
              placeholder="단지명, 구·동, 주소" aria-label="비교할 단지 검색" autoComplete="off"
            />
            <button>검색</button>
          </form>
          {query && !valid && <p className="notice">검색어를 2~50자로 입력해 주세요.</p>}
          {valid && results.length === 0 && <p className="notice">‘{query}’에 맞는 단지가 없습니다.</p>}
          {results.length > 0 && (
            <ul className="results" aria-label="검색 결과">
              {results.map((c) => {
                const added = items.some((i) => i.aptSeq === c.aptSeq);
                const text = (
                  <span>
                    <strong><ComplexName name={c.name} /></strong>
                    <span className="muted">{placeName(c)} {c.jibun}{c.buildYear && ` · ${c.buildYear}년`}</span>
                  </span>
                );
                return (
                  <li key={c.aptSeq}>
                    {added ? (
                      <div className="row">{text}<span className="muted">선택됨</span></div>
                    ) : (
                      // 첫 단지와 같은 면적을 요청하면 없을 때 가장 비슷한 면적이 선택된다
                      <Link href={compareHref([...items, { aptSeq: c.aptSeq, area: items[0]?.area ?? null }], search)}>
                        {text}<span className="price">추가</span><LinkPending />
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {results.length === SEARCH_LIMIT && <p className="muted">앞의 {SEARCH_LIMIT}개만 표시했습니다. 검색어를 더 자세히 입력해 보세요.</p>}
          {!query && <WatchPicks items={items} />}
          {base && !query && (
            <section style={{ marginTop: 24 }}>
              <h3>{placeName(base)}의 비슷한 면적</h3>
              {similar.length === 0 ? (
                <p className="muted">최근 12개월 동안 거래된 비슷한 면적의 단지가 더 없습니다. 이름으로 찾아보세요.</p>
              ) : (
                <>
                  <p className="muted">
                    최근 12개월 안에 거래된 단지입니다.
                    {base.latestDeal && ` ${base.name}의 최근 실거래와 금액이 가까운 순서입니다.`}
                  </p>
                  <ul className="results" aria-label="비슷한 면적의 단지" style={{ marginTop: 8 }}>
                    {similar.map((c) => (
                      <li key={c.aptSeq}>
                        <Link href={compareHref([...items, { aptSeq: c.aptSeq, area: c.area }])} aria-label={`${c.name} ${formatAreaGroup(c.area)} 비교에 추가`}>
                          <span>
                            <strong><ComplexName name={c.name} /></strong>
                            <span className="muted">{c.jibun}{c.buildYear && ` · ${c.buildYear}년`}</span>
                            <span className="add">+ 비교에 추가</span>
                          </span>
                          <span className="price">
                            <strong>{formatAmount(c.latestDeal.amountManwon)}</strong>
                            <span className="muted">{c.latestDeal.areaM2}㎡ · {formatFloor(c.latestDeal.floor)}</span>
                            <span className="muted">{formatDate(c.latestDeal.dealDate)} ({formatElapsed(c.latestDeal.dealDate)})</span>
                          </span>
                          <LinkPending />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
        </section>
      )}
    </main>
  );
}
