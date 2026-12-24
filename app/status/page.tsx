import type { Metadata } from "next";
import { connection } from "next/server";
import { getPool } from "../../src/db";
import { regionName } from "../../src/regions";

export const metadata: Metadata = { title: "수집 현황" };

export default async function StatusPage() {
  await connection();
  const { rows } = await getPool().query<{
    sgg_cd: string; deal_ym: string; trade_count: number; cancelled_count: number; collected_at: Date;
  }>("SELECT * FROM collected_months ORDER BY sgg_cd, deal_ym DESC");

  return (
    <main>
      <h1>수집 현황</h1>
      {rows.length === 0 ? (
        <p>아직 수집된 데이터가 없습니다.</p>
      ) : (
        <table>
          <thead>
            <tr><th>지역</th><th>계약월</th><th>거래</th><th>해제</th><th>수집 시각</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.sgg_cd}-${r.deal_ym}`}>
                <td>{regionName(r.sgg_cd)}</td>
                <td>{r.deal_ym.slice(0, 4)}-{r.deal_ym.slice(4)}</td>
                <td>{r.trade_count}</td>
                <td>{r.cancelled_count}</td>
                <td>{r.collected_at.toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
