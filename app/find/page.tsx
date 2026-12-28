import type { Metadata } from "next";
import Link from "next/link";
import { getPool } from "../../src/db";
import { AREA_BANDS, parseFind, PERIODS, SORTS } from "../../src/find";
import { formatAmount, formatDate, formatElapsed, formatFloor, formatMonth } from "../../src/format";
import { findTrades, listNeighborhoods } from "../../src/queries";
import { regionName } from "../../src/regions";
import { LinkPending } from "../link-pending";

export const metadata: Metadata = { title: "조건 검색" };

const PAGE_SIZE = 30;

export default async function FindPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const { form, submitted, filter, error } = parseFind(params);
  const page = /^[1-9]\d{0,3}$/.test(String(params.page)) ? Number(params.page) : 1;
  const [neighborhoods, found] = await Promise.all([
    listNeighborhoods(getPool()),
    filter && findTrades(getPool(), filter, { page, limit: PAGE_SIZE }),
  ]);
  const districts = [...new Set(neighborhoods.map((n) => n.sggCd))];
  const hasResults = !!found && found.results.length > 0;
  const [min, max] = [form.min && `${form.min}억`, form.max && `${form.max}억`];
  const conditions = [
    form.region.split(":")[1] ?? (form.region ? regionName(form.region) : "전체 지역"),
    AREA_BANDS.find((b) => b.key === form.area)?.label ?? "모든 면적",
    min && max ? `${min}~${max}` : max ? `${max} 이하` : min ? `${min} 이상` : "금액 제한 없음",
    `최근 ${form.months}개월`,
    form.sort === "price" && "낮은 금액순",
  ].filter(Boolean);
  const pageHref = (next: number) => `/find?${new URLSearchParams({ ...form, page: String(next) })}`;

  return (
    <main>
      <h1>조건 검색</h1>
      <p className="muted">예산과 면적에 맞는 실제 거래가 어느 단지에서 있었는지 찾습니다.</p>

      <details className="card find-form" key={JSON.stringify([form, page])} open={!hasResults}>
        <summary>
          <span>{submitted && !error ? conditions.join(" · ") : "조건 입력"}</span>
          <span className="change">조건 변경</span>
        </summary>
        <form className="filters" action="/find">
          <label>지역
            <select name="region" defaultValue={form.region}>
              <option value="">전체</option>
              {districts.map((sggCd) => (
                <optgroup key={sggCd} label={regionName(sggCd)}>
                  <option value={sggCd}>{regionName(sggCd)} 전체</option>
                  {neighborhoods.filter((n) => n.sggCd === sggCd).map((n) => (
                    <option key={n.umdName} value={`${sggCd}:${n.umdName}`}>{n.umdName}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label>전용면적
            <select name="area" defaultValue={form.area}>
              <option value="">전체</option>
              {AREA_BANDS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
            </select>
          </label>
          <label>최저 금액 (억원)
            <input name="min" type="number" inputMode="decimal" min={0} max={999} step="any" defaultValue={form.min} placeholder="제한 없음" />
          </label>
          <label>최고 금액 (억원)
            <input name="max" type="number" inputMode="decimal" min={0} max={999} step="any" defaultValue={form.max} placeholder="예: 15" />
          </label>
          <label>기간
            <select name="months" defaultValue={form.months}>
              {PERIODS.map((m) => <option key={m} value={m}>최근 {m}개월</option>)}
            </select>
          </label>
          <label>정렬
            <select name="sort" defaultValue={form.sort}>
              {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
          <button>검색</button>
        </form>
      </details>

      {submitted && error && <p className="notice" role="alert">{error}</p>}
      {found && found.missingMonths.length > 0 && (
        <p className="notice muted">
          이 기간 중 {found.missingMonths.length}개월은 아직 수집하지 않아 빠진 거래가 있을 수 있습니다. (
          {found.missingMonths.slice(0, 3).map(formatMonth).join(", ")}{found.missingMonths.length > 3 && " 등"})
        </p>
      )}
      {found && found.results.length === 0 && (
        <p className="notice">{page > 1 ? "더 이상 결과가 없습니다." : "조건에 맞는 거래가 없습니다. 금액이나 기간을 넓혀 보세요."}</p>
      )}
      {found && found.results.length > 0 && (
        <>
          <p className="muted" style={{ marginTop: 24 }}>
            조건에 맞는 거래가 있는 단지·면적 {found.totalCount.toLocaleString("ko-KR")}곳
          </p>
          <ul className="results" aria-label="검색 결과" style={{ marginTop: 8 }}>
            {found.results.map((r) => {
              const { minAmount, maxAmount } = filter!;
              const latest = r.latestDeal.amountManwon;
              const outside =
                maxAmount !== null && latest > maxAmount ? "초과" : minAmount !== null && latest < minAmount ? "미만" : null;
              return (
                <li key={`${r.aptSeq}:${r.area}`}>
                  <Link href={`/complexes/${encodeURIComponent(r.aptSeq)}?area=${r.area}`}>
                    <span>
                      <strong>{r.name}</strong>
                      <span className="muted">
                        {r.umdName} {r.jibun}{r.buildYear && ` · ${r.buildYear}년`}
                      </span>
                      <span className="muted">
                        {r.matchedCount === r.tradeCount ? `기간 내 거래 ${r.tradeCount}건` : `기간 내 ${r.tradeCount}건 중 ${r.matchedCount}건 충족`}
                      </span>
                      {outside && (
                        <span className="changed">
                          <span className="badge">예산 {outside}</span> 최근 거래는 {formatAmount(latest)} ({formatDate(r.latestDeal.dealDate)})
                        </span>
                      )}
                    </span>
                    <span className="price">
                      <strong>{formatAmount(r.deal.amountManwon)}</strong>
                      <span className="muted">{r.deal.areaM2}㎡ · {formatFloor(r.deal.floor)}</span>
                      <span className="muted">{formatDate(r.deal.dealDate)} ({formatElapsed(r.deal.dealDate)})</span>
                    </span>
                    <LinkPending />
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {found && (page > 1 || found.totalCount > PAGE_SIZE) && (
        <nav className="pager" aria-label="검색 결과 페이지">
          {page > 1 ? <Link href={pageHref(page - 1)}>이전</Link> : <span />}
          <span className="muted">
            {page}{found.totalCount > 0 && ` / ${Math.ceil(found.totalCount / PAGE_SIZE)}`}
          </span>
          {page * PAGE_SIZE < found.totalCount ? <Link href={pageHref(page + 1)}>다음</Link> : <span />}
        </nav>
      )}
    </main>
  );
}
