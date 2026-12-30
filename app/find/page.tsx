import type { Metadata } from "next";
import Link from "next/link";
import { getPool } from "../../src/db";
import { AREA_BANDS, parseFind, PERIODS, SORTS } from "../../src/find";
import { formatMonth } from "../../src/format";
import { findTrades, getLocations, hasLocations, listNeighborhoods } from "../../src/queries";
import { regionName } from "../../src/regions";
import { LinkPending } from "../link-pending";
import { FindMap } from "./find-map";
import { FoundItem } from "./found-item";
import { LastFind, RememberFind } from "./last-find";
import { DistrictJump, RegionFields } from "./region-fields";

export const metadata: Metadata = { title: "조건 검색" };

const PAGE_SIZE = 30;
const MAP_LIMIT = 500;

export default async function FindPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const { form, submitted, filter, error } = parseFind(params);
  const page = /^[1-9]\d{0,3}$/.test(String(params.page)) ? Number(params.page) : 1;
  const mappable = !!filter && (await hasLocations(getPool()));
  const showMap = mappable && params.view === "map";
  const [neighborhoods, found] = await Promise.all([
    listNeighborhoods(getPool()),
    filter && findTrades(getPool(), filter, showMap ? { page: 1, limit: MAP_LIMIT } : { page, limit: PAGE_SIZE }),
  ]);
  const complexes = showMap && found ? [...new Set(found.results.map((r) => r.aptSeq))] : [];
  const locations = showMap ? await getLocations(getPool(), complexes) : [];
  const unlocated = complexes.length - locations.length;
  // 시·도만 골랐거나 전체 지역일 때 더 좁힐 수 있는 시군구
  const districts = form.region.length > 2 ? [] : [...new Set(neighborhoods.map((n) => n.sggCd))].filter((code) => code.startsWith(form.region));
  const hasResults = !!found && found.results.length > 0;
  const [min, max] = [form.min && `${form.min}억`, form.max && `${form.max}억`];
  const conditions = [
    form.region ? [regionName(form.region.slice(0, 5)), form.region.slice(6)].filter(Boolean).join(" ") : "전체 지역",
    AREA_BANDS.find((b) => b.key === form.area)?.label ?? "모든 면적",
    min && max ? `${min}~${max}` : max ? `${max} 이하` : min ? `${min} 이상` : "금액 제한 없음",
    `최근 ${form.months}개월`,
    form.sort === "price" && "낮은 금액순",
  ].filter(Boolean);
  const viewHref = (view: Record<string, string>) => `/find?${new URLSearchParams({ ...form, ...view })}`;
  const pageHref = (next: number) => `/find?${new URLSearchParams({ ...form, page: String(next) })}`;

  return (
    <main className={showMap ? "wide" : undefined}>
      <h1>조건 검색</h1>
      <p className="muted">예산과 면적에 맞는 실제 거래가 어느 단지에서 있었는지 찾습니다.</p>

      {!submitted && <LastFind />}
      {hasResults && <RememberFind query={new URLSearchParams({ ...form }).toString()} label={conditions.join(" · ")} />}

      <details className="card find-form" key={JSON.stringify([form, page])} open={!hasResults}>
        <summary>
          <span>{submitted && !error ? conditions.join(" · ") : "조건 입력"}</span>
          <span className="change">조건 변경</span>
        </summary>
        <form className="filters" action="/find" autoComplete="off">
          {showMap && <input type="hidden" name="view" value="map" />}
          <RegionFields region={form.region} neighborhoods={neighborhoods} />
          <label className="full">전용면적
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
          {mappable && (
            <nav className="chips" aria-label="보기 방식" style={{ marginTop: 8 }}>
              <Link href={viewHref({})} aria-current={!showMap || undefined} scroll={false}>목록<LinkPending /></Link>
              <Link href={viewHref({ view: "map" })} aria-current={showMap || undefined} scroll={false}>지도<LinkPending /></Link>
            </nav>
          )}
          {showMap && (
            <>
              {found.totalCount > MAP_LIMIT && (
                <div className="notice muted">
                  {form.sort === "price" ? "금액이 낮은" : "최근 거래된"} {MAP_LIMIT}곳만 지도에 표시합니다.{" "}
                  {districts.length > 1 ? (
                    <>
                      지역을 고르면 더 자세히 볼 수 있습니다.
                      <DistrictJump options={districts.map((sggCd) => ({ sggCd, href: viewHref({ region: sggCd, view: "map" }) }))} />
                    </>
                  ) : "조건을 좁혀 보세요."}
                </div>
              )}
              {unlocated > 0 && <p className="notice muted">위치를 찾지 못해 지도에 표시하지 못한 단지가 {unlocated}곳 있습니다. 목록에서는 볼 수 있습니다.</p>}
              {locations.length > 0 && (
                <FindMap key={JSON.stringify(form)} results={found.results} locations={locations} budget={{ minAmount: filter!.minAmount, maxAmount: filter!.maxAmount }} />
              )}
            </>
          )}
          {!showMap && <ul className="results" aria-label="검색 결과" style={{ marginTop: 8 }}>
            {found.results.map((r) => <FoundItem key={`${r.aptSeq}:${r.area}`} result={r} budget={filter!} />)}
          </ul>}
        </>
      )}
      {found && !showMap && (page > 1 || found.totalCount > PAGE_SIZE) && (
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
