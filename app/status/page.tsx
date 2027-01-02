import type { Metadata } from "next";
import Link from "next/link";
import {
  getCollectionStatus, hasEmptyMonths, needsCheck, summarizeStatus, type MonthStatus, type RegionStatus,
} from "../../src/collector/status";
import { getPool } from "../../src/db";
import { formatMonth } from "../../src/format";
import { groupDistricts, regionName, regionsLabel } from "../../src/regions";
import { LinkPending } from "../link-pending";

export const metadata: Metadata = { title: "수집 현황" };

const kst = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium", timeStyle: "medium", hour12: false, timeZone: "Asia/Seoul",
});

const day = (date: Date) => date.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" });
/** ['202612', '202611', '202610'] → '2026.12, 2026.11 등 3개월' */
const listMonths = (months: string[]) =>
  `${months.slice(0, 2).map(formatMonth).join(", ")}${months.length > 2 ? ` 등 ${months.length}개월` : ""}`;

export default async function StatusPage({ searchParams }: { searchParams: Promise<{ sgg?: string | string[] }> }) {
  const { sgg } = await searchParams;
  const rows = await getCollectionStatus(getPool());
  const regions = summarizeStatus(rows);
  const selected = regions.length === 1 ? regions[0] : regions.find((r) => r.sggCd === sgg);

  if (regions.length === 0) {
    return (
      <main>
        <h1>수집 현황</h1>
        <p>아직 수집 기록이 없습니다.</p>
      </main>
    );
  }
  if (selected) {
    const selectedRows = rows.filter((r) => r.sggCd === selected.sggCd);
    return (
      <main>
        {regions.length > 1 && <p style={{ marginBottom: 12 }}><Link href="/status">← 전체 지역</Link></p>}
        <h1>{regionName(selected.sggCd)} 수집 현황</h1>
        <Problems region={selected} />
        {selectedRows.length > 0
          ? <MonthTable rows={selectedRows} />
          : <p>아직 수집하지 않은 지역입니다. 매일 자동 수집이나 최근 3개월 수집을 할 때마다 빠진 달을 조금씩 채웁니다.</p>}
      </main>
    );
  }
  const toCheck = regions.filter(needsCheck);
  const healthy = regions.filter((r) => !needsCheck(r));
  const groups = groupDistricts(healthy.map((r) => r.sggCd)).map(({ province }) => healthy.filter((r) => r.sggCd.startsWith(province)));
  return (
    <main>
      <h1>수집 현황</h1>
      <p className="muted">지역을 누르면 월별 건수와 수집 시각을 볼 수 있습니다.</p>
      {toCheck.length > 0 && (
        <section style={{ marginTop: 24 }}>
          <h2>확인이 필요한 지역 {toCheck.length}곳</h2>
          <RegionList label="확인이 필요한 지역" regions={toCheck} />
        </section>
      )}
      {groups.length > 0 && (
        <section style={{ marginTop: 24 }}>
          <h2>정상 수집 {healthy.length}곳</h2>
          {groups.map((group) => {
            const label = regionsLabel(group.map((r) => r.sggCd));
            const oldest = group.map((r) => r.lastSuccessAt!).reduce((a, b) => (b < a ? b : a));
            return (
              <details key={label} className="status-group" open={groups.length === 1}>
                <summary>
                  <strong>{label}</strong>{" "}
                  <span className="muted">{total(group).toLocaleString("ko-KR")}건 · {day(oldest)} 갱신</span>
                </summary>
                <RegionList label={label} regions={group} />
              </details>
            );
          })}
        </section>
      )}
    </main>
  );
}

const total = (regions: RegionStatus[]) => regions.reduce((sum, r) => sum + r.tradeCount, 0);

function RegionList({ label, regions }: { label: string; regions: RegionStatus[] }) {
  return (
    <ul className="results" aria-label={label}>
      {regions.map((r) => (
        <li key={r.sggCd}>
          <Link href={`/status?sgg=${r.sggCd}`}>
            <span>
              <strong>{regionName(r.sggCd)}</strong>
              <span className="muted">
                {r.from && r.to
                  ? `${formatMonth(r.from)}~${formatMonth(r.to)} · ${r.collectedMonths}개월 · ${r.tradeCount.toLocaleString("ko-KR")}건`
                  : "수집에 성공한 달 없음"}
              </span>
              <Problems region={r} />
            </span>
            <span className="muted nowrap">{r.lastSuccessAt && `${day(r.lastSuccessAt)} 갱신`}</span>
            <LinkPending />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Problems({ region }: { region: RegionStatus }) {
  return (
    <>
      {region.failedMonths.length > 0 && <strong className="problem">최근 시도 실패: {listMonths(region.failedMonths)}</strong>}
      {region.missingMonths.length > 0 && <strong className="problem">빠진 달: {listMonths(region.missingMonths)}</strong>}
      {hasEmptyMonths(region) && <strong className="problem">거래가 0건인 달: {listMonths(region.emptyMonths)}</strong>}
    </>
  );
}

function MonthTable({ rows }: { rows: MonthStatus[] }) {
  return (
    <table className="months">
      <caption className="muted">거래·해제 건수는 마지막 성공 기준이며, 완료 시각은 한국 시간입니다.</caption>
      <thead>
        <tr><th>계약월</th><th>거래</th><th>해제</th><th>마지막 성공</th><th>최근 시도 결과</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.dealYm}>
            <td>{formatMonth(r.dealYm)}</td>
            <td>{r.tradeCount ?? "–"}</td>
            <td>{r.cancelledCount ?? "–"}</td>
            <td>{r.lastSuccessAt
              ? <time dateTime={r.lastSuccessAt.toISOString()}>{kst.format(r.lastSuccessAt)}</time>
              : "성공 기록 없음"}</td>
            <td>
              {r.latestResult === "failed" ? <strong>실패</strong> : r.latestResult === "success" ? "성공" : "시도 기록 없음"}
              {r.finishedAt && <div className="muted"><time dateTime={r.finishedAt.toISOString()}>{kst.format(r.finishedAt)}</time></div>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
