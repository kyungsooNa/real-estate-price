import { getPool } from "../../../src/db";
import { getCoverage } from "../../../src/queries";

/** 매일 한 번 수집하므로, 예약 실행이 늦어지는 것까지 감안해 이틀을 넘기면 멈춘 것으로 본다. */
const STALE_AFTER_MS = 48 * 60 * 60 * 1000;

/** 외부 모니터링용. DB 연결 실패나 수집 중단이면 503을 돌려준다. */
export async function GET() {
  try {
    const regions = (await getCoverage(getPool())).map(({ sggCd, collectedAt }) => ({
      sggCd,
      collectedAt,
      stale: Date.now() - collectedAt.getTime() > STALE_AFTER_MS,
    }));
    const ok = regions.length > 0 && regions.every((r) => !r.stale);
    return Response.json({ ok, regions }, { status: ok ? 200 : 503 });
  } catch (error) {
    console.error(error);
    return Response.json({ ok: false, error: "DB에 연결하지 못했습니다." }, { status: 503 });
  }
}
