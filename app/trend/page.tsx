import type { Metadata } from "next";
import Link from "next/link";
import { getPool } from "../../src/db";
import { AREA_BANDS } from "../../src/find";
import { formatAmount, formatDate, formatMonth } from "../../src/format";
import {
  BASE_WEEKS, CHANGE_WEEKS, changePeriod, DEFAULT_WEEKS, getMissingMonths, getPairChanges, groupChanges, MIN_PAIRS,
  summarizeChanges, type ChangeSummary,
} from "../../src/price-change";
import { getCoverage } from "../../src/queries";
import { getRegionPrices, MIN_TRADES, type RegionPrice } from "../../src/region-price";
import { districtName, findHref, groupDistricts, regionName } from "../../src/regions";
import { getMonthlyVolume } from "../../src/volume";
import { LinkPending } from "../link-pending";
import { BandSelect } from "./band-select";
import { Change } from "./change";
import { VolumeChart } from "./volume-chart";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** 주소의 지역, 기간, 면적대. 수집하지 않은 지역이면 첫 시·도로 둔다. */
async function readParams(searchParams: Props["searchParams"]) {
  const params = await searchParams;
  const provinces = groupDistricts((await getCoverage(getPool())).map((c) => c.sggCd));
  const region = [...provinces.map((p) => p.province), ...provinces.flatMap((p) => p.districts)]
    .find((code) => code === params.region) ?? provinces[0]?.province;
  return { provinces, region, weeks: CHANGE_WEEKS.find((w) => String(w) === params.weeks) ?? DEFAULT_WEEKS, band: AREA_BANDS.find((b) => b.key === params.area), sort: params.sort === "price" ? "price" : "" };
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { region, band } = await readParams(searchParams);
  return { title: region ? `${[regionName(region), band?.label].filter(Boolean).join(" ")} 시세 동향` : "시세 동향" };
}

export default async function TrendPage({ searchParams }: Props) {
  const { provinces, region, weeks, band, sort } = await readParams(searchParams);
  if (!region) {
    return (
      <main>
        <h1>시세 동향</h1>
        <p className="notice">아직 수집한 거래가 없습니다.</p>
      </main>
    );
  }
  const period = changePeriod(weeks);
  const [pairs, missingMonths, volumes, prices] = await Promise.all([
    getPairChanges(getPool(), region, period, band), getMissingMonths(getPool(), region, period),
    getMonthlyVolume(getPool(), region, band), band ? getRegionPrices(getPool(), region, band) : null,
  ]);
  const byPrice = !!prices && sort === "price";
  const isDistrict = region.length > 2;
  const total = summarizeChanges(pairs);
  const changes = groupChanges(pairs, isDistrict ? (p) => p.umdName : (p) => p.sggCd, isDistrict ? undefined : districtName);
  const priceOf = new Map(prices?.rows.map((p) => [p.key!, p]));
  const changeOf = new Map(changes.map((c) => [c.key, c]));
  // 1년 안에 거래가 있었지만 변동률을 비교할 거래가 없는 곳도 표에 남긴다.
  const priceRows = [...priceOf.keys()].map((key) => changeOf.get(key) ?? { key, ...summarizeChanges([]) });
  const rows = byPrice ? priceRows : [...changes, ...priceRows.filter((row) => !changeOf.has(row.key))];
  const unclear = weeks < DEFAULT_WEEKS && !changes.some((row) => row.clear);
  const unit = isDistrict ? "동" : region === "11" ? "구" : "시·군·구";
  const href = (next: { region?: string; weeks?: number; area?: string; sort?: string }) => `/trend?${new URLSearchParams({
    region: next.region ?? region, weeks: String(next.weeks ?? weeks), area: next.area ?? band?.key ?? "", sort: next.sort ?? sort,
  })}`;

  const rowLink = (key: string) => (
    <Link href={isDistrict ? findHref(`${region}:${key}`, band?.key) : href({ region: key })}>
      {isDistrict ? key : districtName(key)}
    </Link>
  );
  const notCollected = volumes.filter((v) => v.state === "missing").map((v) => formatMonth(v.month));

  return (
    <main>
      <h1>시세 동향</h1>
      <p className="muted">같은 단지·같은 면적의 거래끼리 비교해 지역 가격이 얼마나 움직였는지 봅니다.</p>
      {provinces.length > 1 && (
        <nav className="chips" aria-label="시·도">
          {provinces.map((p) => (
            <Link key={p.province} href={href({ region: p.province })} aria-current={region.startsWith(p.province) || undefined}>{p.label}<LinkPending /></Link>
          ))}
        </nav>
      )}
      <nav className="chips" aria-label="기간">
        {CHANGE_WEEKS.map((w) => (
          <Link key={w} href={href({ weeks: w })} aria-current={w === weeks || undefined} scroll={false}>최근 {w}주<LinkPending /></Link>
        ))}
      </nav>
      <BandSelect
        value={band?.key ?? ""}
        options={[{ key: "", label: "모든 면적" }, ...AREA_BANDS].map(({ key, label }) => ({ key, label, href: href({ area: key }) }))}
      />
      {!band && <p className="muted">면적을 고르면 {unit}별 중위 거래가도 볼 수 있습니다.</p>}
      {missingMonths.length > 0 && (
        <p className="notice">아직 수집하지 않은 달이 있어 수치가 불완전할 수 있습니다. ({missingMonths.map(formatMonth).join(", ")})</p>
      )}

      <section className="card" aria-label="지역 전체 변동률">
        {isDistrict && <p><Link href={href({ region: region.slice(0, 2) })}>← {regionName(region.slice(0, 2))}</Link></p>}
        <h2>{regionName(region)}{band && <span className="nowrap"> · {band.label}</span>}</h2>
        <p className="change-hero"><Change summary={total} /></p>
        <p className="muted">
          {formatDate(period.from)}~{formatDate(period.to)} 계약, 직전 {BASE_WEEKS}주 대비 · <span className="nowrap">단지·면적 {total.pairs.toLocaleString("ko-KR")}곳 비교</span>
        </p>
      </section>

      <section className="card">
        <h2>월별 거래량</h2>
        <p className="muted">{regionName(region)} · {band?.label ?? "모든 면적"} · 최근 12개월 계약</p>
        <VolumeChart volumes={volumes} />
      </section>

      <section className="card">
        <h2>{unit}별 변동률{prices && "과 중위 거래가"}</h2>
        {prices && (
          <p className="muted">
            변동률은 최근 {weeks}주, 중위 거래가는 최근 12개월 계약 기준입니다.
            {notCollected.length > 0 && ` 중위 거래가에서 수집하지 않은 달 ${notCollected.length}개월은 빠졌습니다.`}
          </p>
        )}
        {unclear && (
          <p className="muted">
            최근 {weeks}주에는 거래가 적어 방향을 말할 수 있는 {unit}{isDistrict ? "이" : "가"} 없습니다.{" "}
            <Link href={href({ weeks: DEFAULT_WEEKS })} scroll={false}>최근 {DEFAULT_WEEKS}주로 보기</Link>
          </p>
        )}
        {prices && rows.length > 1 && (
          <nav className="chips" aria-label="정렬">
            <Link href={href({ sort: "" })} aria-current={!byPrice || undefined} scroll={false}>변동률 순<LinkPending /></Link>
            <Link href={href({ sort: "price" })} aria-current={byPrice || undefined} scroll={false}>비싼 순<LinkPending /></Link>
          </nav>
        )}
        {rows.length === 0 ? <p className="muted">이 기간에 비교할 수 있는 거래가 없습니다.</p> : (
          <table className="changes">
            <thead><tr><th>{unit}</th><th>변동률</th>{prices && <th>중위 거래가</th>}</tr></thead>
            <tbody>
              {prices && (
                <tr>
                  <td><strong>{regionName(region)}</strong></td>
                  <ChangeCell summary={total} /><PriceCell price={prices.total} />
                </tr>
              )}
              {rows.map((row) => (
                <tr key={row.key}>
                  <td>{rowLink(row.key)}</td>
                  <ChangeCell summary={row} />{prices && <PriceCell price={priceOf.get(row.key)} />}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>이렇게 계산합니다</h2>
        <ul className="muted explain">
          <li>최근 {weeks}주와 그 앞 {BASE_WEEKS}주에 모두 거래된 단지·면적만 골라 중위값의 차이를 구하고, 그 변동률들의 가운데 값을 보여줍니다.</li>
          <li>비교한 곳이 {MIN_PAIRS}곳보다 적으면 <strong>표본 부족</strong>으로 둡니다.</li>
          <li><strong>오차 범위 안</strong>은 층이나 동 차이만으로도 나올 수 있는 크기라 올랐다거나 내렸다고 보기 어렵다는 뜻입니다.</li>
          {band && <li>중위 거래가는 그 지역에서 실제로 팔린 금액들의 가운데 값입니다. 거래가 {MIN_TRADES}건보다 적으면 <strong>표본 부족</strong>으로 두고, 어느 단지가 팔렸는지에 따라 달라지므로 변동률 계산에는 쓰지 않습니다.</li>}
          <li>신고 기한이 계약 후 30일이라 최근 거래는 일부만 들어와 있습니다. 짧은 기간일수록 나중에 수치가 바뀔 수 있습니다.</li>
        </ul>
      </section>
    </main>
  );
}

const ChangeCell = ({ summary }: { summary: ChangeSummary }) => (
  <td>
    <Change summary={summary} />
    <span className="muted sub">{summary.pairs.toLocaleString("ko-KR")}곳 비교</span>
  </td>
);

const PriceCell = ({ price }: { price: RegionPrice | undefined }) => (
  <td>
    {price?.medianManwon ? formatAmount(price.medianManwon) : <span className="muted">표본 부족</span>}
    <span className="muted sub">{(price?.tradeCount ?? 0).toLocaleString("ko-KR")}건</span>
  </td>
);
