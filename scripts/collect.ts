import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { collectDistricts } from "../src/collector/collect";
import { recentMonths } from "../src/collector/months";
import { profileTrades } from "../src/collector/profile";
import { createPool } from "../src/db";
import { fetchMonth } from "../src/molit/client";
import { regionName, SEOUL_DISTRICTS } from "../src/regions";

const USAGE = `사용법: npm run collect -- [옵션]
  --sgg 11680      시군구 코드 (기본: 강남구)
  --seoul          서울 25개 구 수집 (--sgg와 함께 사용할 수 없음)
  --months 3       이번 달 포함 최근 N개월 (기본: 3)
  --month 202401   특정 계약월 하나만
  --dry-run        DB에 쓰지 않고 응답만 검증
  --allow-empty    기존 거래가 있는 월을 0건으로 교체하는 것을 허용`;

async function main() {
  const { values } = parseArgs({
    options: {
      sgg: { type: "string" },
      seoul: { type: "boolean", default: false },
      months: { type: "string", default: "3" },
      month: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      "allow-empty": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) return console.log(USAGE);
  if (values.seoul && values.sgg !== undefined) throw new Error("--seoul과 --sgg는 함께 사용할 수 없습니다.");
  const sgg = values.sgg ?? "11680";
  if (!/^\d{5}$/.test(sgg)) throw new Error("--sgg는 숫자 5자리여야 합니다.");
  if (!/^[1-9]\d{0,2}$/.test(values.months)) throw new Error("--months는 1~999여야 합니다.");
  if (values.month && !/^\d{4}(0[1-9]|1[0-2])$/.test(values.month)) throw new Error("--month는 YYYYMM이어야 합니다.");
  const serviceKey = process.env.DATA_GO_KR_SERVICE_KEY;
  if (!serviceKey) throw new Error("DATA_GO_KR_SERVICE_KEY가 설정되지 않았습니다.");

  const months = values.month ? [values.month] : recentMonths(Number(values.months));
  const districts = values.seoul ? Object.keys(SEOUL_DISTRICTS) : [sgg];
  const fetchPage: typeof fetch = async (input, init) => {
    if (values.seoul) await delay(120);
    return fetch(input, init);
  };

  if (values["dry-run"]) {
    for (const district of districts) {
      for (const month of months) {
        const trades = await fetchMonth(district, month, { serviceKey, fetch: fetchPage });
        console.log(`[${district} ${month}] 응답 검증 통과\n${profileTrades(trades)}`);
      }
    }
    return;
  }

  const pool = createPool();
  try {
    const summaries = await collectDistricts(pool, districts, months, {
      serviceKey,
      fetch: fetchPage,
      allowEmpty: values["allow-empty"],
      log: console.log,
    });
    let succeeded = 0, failed = 0, skipped = 0;
    for (const [district, summary] of summaries) {
      succeeded += summary.succeeded.length;
      failed += summary.failed.length;
      skipped += summary.skipped.length;
      if (values.seoul) {
        console.log(`${regionName(district)}: 성공 ${summary.succeeded.length}, 실패 ${summary.failed.length}, 건너뜀 ${summary.skipped.length}`);
      }
    }
    console.log(`완료: 성공 ${succeeded}, 실패 ${failed}, 건너뜀 ${skipped}`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
