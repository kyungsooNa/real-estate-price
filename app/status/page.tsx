import type { Metadata } from "next";
import { connection } from "next/server";
import { getCollectionStatus } from "../../src/collector/status";
import { getPool } from "../../src/db";
import { formatMonth } from "../../src/format";
import { regionName } from "../../src/regions";

export const metadata: Metadata = { title: "수집 현황" };

const kst = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium", timeStyle: "medium", hour12: false, timeZone: "Asia/Seoul",
});

export default async function StatusPage() {
  await connection();
  const rows = await getCollectionStatus(getPool());

  return (
    <main>
      <h1>수집 현황</h1>
      {rows.length === 0 ? (
        <p>아직 수집 기록이 없습니다.</p>
      ) : (
        <table>
          <caption className="muted">거래·해제 건수는 마지막 성공 기준이며, 완료 시각은 한국 시간입니다.</caption>
          <thead>
            <tr><th>지역</th><th>계약월</th><th>거래</th><th>해제</th><th>마지막 성공</th><th>최근 시도 결과</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.sggCd}-${r.dealYm}`}>
                <td>{regionName(r.sggCd)}</td>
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
      )}
    </main>
  );
}
