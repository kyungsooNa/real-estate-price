import Link from "next/link";
import { getPool } from "../../src/db";
import { formatMonth } from "../../src/format";
import { BASE_WEEKS, changePeriod, DEFAULT_WEEKS, getPairChanges, summarizeChanges } from "../../src/price-change";
import { regionName, trendHref } from "../../src/regions";
import { getMonthlyVolume } from "../../src/volume";
import { LinkPending } from "../link-pending";
import { Change } from "./change";

/** 홈에 두는 시·도별 요약. 거래량은 신고 기한이 지나 더 늘지 않는 가장 최근 달만 쓴다. */
export async function TrendSummary({ provinces }: { provinces: string[] }) {
  const period = changePeriod(DEFAULT_WEEKS);
  const rows = await Promise.all(provinces.map(async (province) => {
    const [pairs, volumes] = await Promise.all([getPairChanges(getPool(), province, period), getMonthlyVolume(getPool(), province)]);
    return { province, summary: summarizeChanges(pairs), volume: volumes.findLast((v) => v.state === "complete") };
  }));
  return (
    <section style={{ marginTop: 32 }}>
      <div className="section-head">
        <h2>시세 동향</h2>
        <Link href="/trend">구·동별로 보기<LinkPending /></Link>
      </div>
      <p className="muted">같은 단지·면적끼리 비교한 최근 {DEFAULT_WEEKS}주 변동률입니다. (직전 {BASE_WEEKS}주 대비)</p>
      <ul className="trend-summary">
        {rows.map(({ province, summary, volume }) => (
          <li key={province}>
            <Link href={trendHref(province)}>
              <span>{regionName(province)}</span>
              <span className="change-hero"><Change summary={summary} /></span>
              {volume && <span className="muted">{formatMonth(volume.month)} 거래량 {volume.tradeCount.toLocaleString("ko-KR")}건</span>}
              <LinkPending />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
