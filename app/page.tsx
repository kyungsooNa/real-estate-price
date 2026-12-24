import { connection } from "next/server";
import { createPool } from "../src/db";

let pool: ReturnType<typeof createPool> | undefined;

// 1단계에서는 수집 현황만 보여준다. 단지 검색은 2~3단계에서 추가한다.
export default async function Home() {
  await connection();
  pool ??= createPool();
  const { rows } = await pool.query<{
    sgg_cd: string; deal_ym: string; trade_count: number; cancelled_count: number; collected_at: Date;
  }>("SELECT * FROM collected_months ORDER BY sgg_cd, deal_ym DESC");

  return (
    <main>
      <h1>아파트 실거래가 수집 현황</h1>
      {rows.length === 0 ? (
        <p>아직 수집된 데이터가 없습니다.</p>
      ) : (
        <table cellPadding={6}>
          <thead>
            <tr><th>지역</th><th>계약월</th><th>거래</th><th>해제</th><th>수집 시각</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.sgg_cd}-${r.deal_ym}`}>
                <td>{r.sgg_cd}</td>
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
