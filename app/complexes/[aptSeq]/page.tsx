import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { formatAreaGroup, toAreaGroup } from "../../../src/area";
import { compareHref, pickArea } from "../../../src/compare";
import { getPool } from "../../../src/db";
import { AREA_BANDS } from "../../../src/find";
import { formatAmount, formatDate, formatDong, formatElapsed, formatFloor, formatLatestDayPrice, formatMonth } from "../../../src/format";
import { getComplex, getEventCursor, getExtremeDeals, getLocations, getTrend, getYearlyMedians, hasLocations, listTrades, type YearlyMedian } from "../../../src/queries";
import { districtName, findHref, placeName, trendHref } from "../../../src/regions";
import { ComplexName } from "../../complex-name";
import { AreaSelect } from "../../area-select";
import { LinkPending } from "../../link-pending";
import { RecordRecent } from "../../recent-complexes";
import { WatchButton } from "../../watch/watch-button";
import { LocationMap } from "./location-map";
import { TradeChart } from "./trade-chart";

const PAGE_SIZE = 20;
/** 면적이 이보다 많으면 버튼이 가격을 화면 아래로 밀어내므로 선택 상자로 바꾼다. */
const MAX_AREA_CHIPS = 4;
/** 면적이 이보다 많으면 면적별 표를 접어 둔다. */
const MAX_AREA_ROWS = 8;
const RANGES = [{ months: 12, label: "1년" }, { months: 36, label: "3년" }];

/** 1년을 다 담지 못했거나 수집하지 않은 달이 있는 해에 붙이는 설명 */
function yearNote({ fromMonth, toMonth, missingMonths }: YearlyMedian): string {
  const range = fromMonth === toMonth ? `${toMonth}월` : `${fromMonth}~${toMonth}월`;
  return [(fromMonth > 1 || toMonth < 12) && range, missingMonths > 0 && `${missingMonths}개월 미수집`].filter(Boolean).join(" · ");
}

interface Props {
  params: Promise<{ aptSeq: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const load = cache(async (aptSeq: string) => (await getComplex(getPool(), aptSeq)) ?? notFound());

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const complex = await load((await params).aptSeq);
  return { title: `${complex.name} (${placeName(complex)})` };
}

export default async function ComplexPage({ params, searchParams }: Props) {
  const complex = await load((await params).aptSeq);
  const query = await searchParams;

  const requestedArea = toAreaGroup(Number(query.area)); // 묶기 전 면적(84.9231)이 든 주소도 받는다
  const selected =
    complex.areas.find((a) => a.area === requestedArea) ?? pickArea(complex.areas, null); // 없거나 잘못된 면적
  if (!selected) notFound();
  const months = RANGES.find((r) => r.months === Number(query.months))?.months ?? 36;
  const page = /^[1-9]\d{0,4}$/.test(String(query.page)) ? Number(query.page) : 1;

  const { area } = selected;
  const band = AREA_BANDS.find((b) => area >= b.min && (b.max === null || area < b.max));
  const mixed = selected.exactAreas.length > 1;
  // 거래보다 먼저 읽어야 그 사이의 변경을 이미 본 것으로 치지 않는다.
  const cursor = await getEventCursor(getPool());
  const [trend, yearly, extremes, history, [location]] = await Promise.all([
    getTrend(getPool(), complex.aptSeq, { area, months }),
    getYearlyMedians(getPool(), complex.aptSeq, { area }),
    getExtremeDeals(getPool(), complex.aptSeq, { area }),
    listTrades(getPool(), complex.aptSeq, { area, page, limit: PAGE_SIZE }),
    hasLocations(getPool()).then((any) => (any ? getLocations(getPool(), [complex.aptSeq]) : [])),
  ]);
  const { latestDeal } = selected;
  const isDirect = latestDeal?.dealingType === "직거래";
  const groupedTypes = latestDeal && latestDeal.dayCount > 1 ? [
    latestDeal.directCount > 0 && `직거래 ${latestDeal.directCount}건`,
    latestDeal.brokeredCount > 0 && `중개거래 ${latestDeal.brokeredCount}건`,
  ].filter(Boolean).join(" · ") : "";
  const recentStart = trend.recent.from.slice(0, 7).replace("-", "");
  const medianIncomplete = trend.missingMonths.some((ym) => ym >= recentStart);
  const pageCount = Math.max(1, Math.ceil(history.totalCount / PAGE_SIZE));
  const href = (next: Record<string, string | number>) =>
    `/complexes/${encodeURIComponent(complex.aptSeq)}?${new URLSearchParams({ area: String(area), months: String(months), ...next })}`;

  return (
    <main className="wide">
      <RecordRecent aptSeq={complex.aptSeq} area={area} name={complex.name} place={placeName(complex)} />
      <h1><ComplexName name={complex.name} /></h1>
      <p className="muted">
        {placeName(complex)} {complex.jibun}
        {complex.roadAddress && ` · ${complex.roadAddress}`}
        {complex.buildYear && ` · ${complex.buildYear}년 건축`}
      </p>

      {complex.areas.length > MAX_AREA_CHIPS ? (
        <div className="area-picker">
          <span className="muted">전용면적 {complex.areas.length}종</span>
          <AreaSelect
            label="전용면적" value={area}
            options={complex.areas.map((a) => ({ area: a.area, count: a.tradeCount, href: href({ area: a.area }) }))}
          />
        </div>
      ) : (
        <nav className="chips" aria-label="전용면적">
          {complex.areas.map((a) => (
            <Link key={a.area} href={href({ area: a.area })} aria-current={a === selected || undefined} scroll={false}>
              {formatAreaGroup(a.area)} ({a.tradeCount})<LinkPending />
            </Link>
          ))}
        </nav>
      )}

      <div className="columns">
        <div>
          <section className="card stats" aria-label="가격 요약">
            <div>
              <p className="muted">최근 실거래 · 전용 {latestDeal?.dayCount === 1 ? `${latestDeal.areaM2}㎡` : formatAreaGroup(area)}</p>
              {latestDeal ? (
                <>
                  <p className="hero">{formatLatestDayPrice(latestDeal)}</p>
                  <p className="muted">
                    {formatDate(latestDeal.dealDate)} 계약 ({formatElapsed(latestDeal.dealDate)})
                    {latestDeal.dayCount === 1 && ` · ${formatFloor(latestDeal.floor)}`}
                    {latestDeal.dayCount === 1 && latestDeal.dealingType && !isDirect && ` · ${latestDeal.dealingType}`}
                  </p>
                  {latestDeal.dayCount > 1 ? (
                    groupedTypes && <p className="muted">{groupedTypes}</p>
                  ) : isDirect && (
                    <p className="muted"><span className="badge">직거래</span> 시장 가격과 다를 수 있습니다.</p>
                  )}
                </>
              ) : (
                <p className="hero">유효 거래 없음</p>
              )}
            </div>
            <div>
              <p className="muted">중위값</p>
              <p className="value">{trend.recent.medianManwon === null ? "–" : formatAmount(trend.recent.medianManwon)}</p>
              <p className="muted">최근 12개월 · {trend.recent.tradeCount}건</p>
            </div>
          </section>

          <p className="actions">
            <WatchButton key={`${complex.aptSeq}:${area}`} aptSeq={complex.aptSeq} area={area} cursor={cursor} />
            <Link href={compareHref([{ aptSeq: complex.aptSeq, area }])}>다른 단지와 비교하기</Link>
            <Link href={findHref(`${complex.sggCd}:${complex.umdName}`, band?.key)}>{complex.umdName} 비슷한 면적 보기</Link>
            <Link href={trendHref(complex.sggCd, band?.key)}>{districtName(complex.sggCd)} 시세 동향</Link>
          </p>

          {trend.missingMonths.length > 0 && (
            <p className="notice muted">
              아직 수집하지 않은 계약월이 {trend.missingMonths.length}개월 있어 {medianIncomplete ? "추이와 중위값이" : "추이가"}{" "}
              불완전할 수 있습니다. (
              {trend.missingMonths.slice(0, 3).map(formatMonth).join(", ")}
              {trend.missingMonths.length > 3 && " 등"})
            </p>
          )}

          <section className="card">
            <div className="section-head">
              <h2>실거래가 추이</h2>
              <nav className="chips" aria-label="조회 기간">
                {RANGES.map((r) => (
                  <Link key={r.months} href={href({ months: r.months })} aria-current={r.months === months || undefined} scroll={false}>
                    {r.label}<LinkPending />
                  </Link>
                ))}
              </nav>
            </div>
            <TradeChart key={`${area}-${months}`} trend={trend} />
            <p className="muted">신고 기한이 계약 후 30일이라, 최근 한 달의 거래는 더 늘어날 수 있습니다.</p>
          </section>

          {extremes && extremes.highest.amountManwon > extremes.lowest.amountManwon && (
            <section className="card">
              <h2>최고가와 최저가 거래</h2>
              <p className="muted">전용 {formatAreaGroup(area)} · 최근 36개월 (해제 제외)</p>
              <dl className="extremes">
                {([["최고가", extremes.highest], ["최저가", extremes.lowest]] as const).map(([label, deal]) => (
                  <div key={label}>
                    <dt className="muted">{label}</dt>
                    <dd>
                      <strong>{formatAmount(deal.amountManwon)}</strong>{deal.dealingType === "직거래" && <> <span className="badge">직거래</span></>}
                      <span className="muted">{[formatDate(deal.dealDate), formatFloor(deal.floor), mixed && `${deal.areaM2}㎡`].filter(Boolean).join(" · ")}</span>
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="muted">층·동·수리 상태가 달라 두 금액의 차이를 시세 변화로 보기 어렵습니다.</p>
            </section>
          )}

          <section className="card">
            <h2>연도별 중위값</h2>
            <p className="muted">전용 {formatAreaGroup(area)} · 최근 36개월</p>
            <table className="yearly">
              <thead>
                <tr><th>계약 연도</th><th>중위값</th><th>거래</th></tr>
              </thead>
              <tbody>
                {yearly.map((y) => (
                  <tr key={y.year}>
                    <td>{y.year}{yearNote(y) && <span className="muted note">{yearNote(y)}</span>}</td>
                    <td>{y.medianManwon === null ? "–" : formatAmount(y.medianManwon)}</td>
                    <td>{y.tradeCount}건</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted" style={{ marginTop: 8 }}>
              해마다 거래된 층과 동이 달라 차이를 그대로 상승률로 보기 어렵습니다. 거래가 적은 해는 한두 건에 크게 달라집니다.
            </p>
          </section>

          {complex.areas.length > 1 && (
            <section className="card">
              <h2>면적별 최근 실거래</h2>
              <details className="areas" open={complex.areas.length <= MAX_AREA_ROWS}>
                <summary>이 단지의 전용면적 {complex.areas.length}종</summary>
                <table>
                  <thead><tr><th>전용면적</th><th>최근 실거래</th><th>계약일</th></tr></thead>
                  <tbody>
                    {complex.areas.map((a) => (
                      <tr key={a.area}>
                        <td>
                          {a === selected ? <strong>{formatAreaGroup(a.area)}<span className="muted note">보는 중</span></strong>
                            : <Link href={href({ area: a.area })}>{formatAreaGroup(a.area)}<LinkPending /></Link>}
                        </td>
                        <td>{a.latestDeal ? formatLatestDayPrice(a.latestDeal) : "유효 거래 없음"}</td>
                        <td>{a.latestDeal && <>{formatDate(a.latestDeal.dealDate)}<span className="muted note">{formatElapsed(a.latestDeal.dealDate)}</span></>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </section>
          )}

          {location && <LocationMap name={complex.name} lng={location.lng} lat={location.lat} />}
        </div>

        <section className="card" id="trades">
          <h2>거래 내역</h2>
          <p className="muted">
            전용 {formatAreaGroup(area)} 전체 {history.totalCount}건 (해제 포함)
            {mixed && ` · ${selected.exactAreas.map((a) => `${a}㎡`).join(", ")}를 함께 봅니다.`}
          </p>
          {history.trades.some((t) => t.registeredOn || t.aptDong) && (
            <p className="muted">등기일과 동은 소유권 이전등기를 마친 거래에만 제공됩니다.</p>
          )}
          {history.trades.some((t) => t.sameCount > 1) && (
            <p className="muted">
              <strong>같은 내용</strong>은 계약일·금액·층 등이 모두 같은 거래입니다. 자료에 호수가 없어 서로 다른 집인지 중복 신고인지 알 수 없으며, 집계에는 모두 넣습니다.
            </p>
          )}
          <table className="trades">
            <thead>
              <tr><th>계약일</th><th>금액</th><th>층</th><th>거래 유형</th></tr>
            </thead>
            <tbody>
              {history.trades.map((t, i) => (
                <tr key={i} className={t.isCancelled ? "cancelled" : undefined}>
                  <td>
                    {formatDate(t.dealDate)}
                    {t.registeredOn && <span className="muted sub">등기 {formatDate(t.registeredOn).slice(2)}</span>}
                  </td>
                  <td>
                    {t.isCancelled ? (
                      <>
                        <s>{formatAmount(t.amountManwon)}</s>
                        <span className="badge">해제{t.cancelledOn && ` ${formatDate(t.cancelledOn)}`}</span>
                      </>
                    ) : (
                      formatAmount(t.amountManwon)
                    )}
                    {(mixed || t.aptDong) && (
                      <span className="muted sub">{[mixed && `${t.areaM2}㎡`, t.aptDong && formatDong(t.aptDong)].filter(Boolean).join(" · ")}</span>
                    )}
                    {t.sameCount > 1 && <span className="muted sub">같은 내용 {t.sameCount}건</span>}
                  </td>
                  <td>{t.floor ?? "–"}</td>
                  <td>{t.dealingType ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {pageCount > 1 && (
            <nav className="pager" aria-label="거래 내역 페이지">
              {page > 1 ? <Link href={`${href({ page: Math.min(page - 1, pageCount) })}#trades`}>이전</Link> : <span />}
              <span className="muted">{page} / {pageCount}</span>
              {page < pageCount ? <Link href={`${href({ page: page + 1 })}#trades`}>다음</Link> : <span />}
            </nav>
          )}
        </section>
      </div>
    </main>
  );
}
