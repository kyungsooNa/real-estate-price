import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { collectDistricts } from "../src/collector/collect";
import { recentMonths } from "../src/collector/months";
import { listCollectedDistricts } from "../src/collector/status";
import { profileTrades } from "../src/collector/profile";
import { createPool } from "../src/db";
import { fetchMonth } from "../src/molit/client";
import { GYEONGGI_DISTRICTS, regionName, SEOUL_DISTRICTS } from "../src/regions";

const USAGE = `사용법: npm run collect -- [옵션]
  --sgg 11680      시군구 코드 (기본: 강남구)
  --seoul          서울 25개 구 수집 (지역 옵션은 하나만 사용)
  --gyeonggi       경기 47개 시·군·구 수집
  --collected      서울 전체와, 한 번이라도 수집한 다른 지역
  --months 3       이번 달 포함 최근 N개월 (기본: 3)
  --month 202401   특정 계약월 하나만
  --dry-run        DB에 쓰지 않고 응답만 검증
  --allow-empty    기존 거래가 있는 월을 0건으로 교체하는 것을 허용`;

async function main() {
  const { values } = parseArgs({
    options: {
      sgg: { type: "string" },
      seoul: { type: "boolean", default: false },
      gyeonggi: { type: "boolean", default: false },
      collected: { type: "boolean", default: false },
      months: { type: "string", default: "3" },
      month: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      "allow-empty": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) return console.log(USAGE);
  const { seoul, gyeonggi, collected } = values;
  if ([values.sgg !== undefined, seoul, gyeonggi, collected].filter(Boolean).length > 1) {
    throw new Error("--sgg, --seoul, --gyeonggi, --collected는 하나만 사용할 수 있습니다.");
  }
  if (collected && values["dry-run"]) throw new Error("--collected는 DB의 수집 기록을 쓰므로 --dry-run과 함께 사용할 수 없습니다.");
  const many = seoul || gyeonggi || collected;
  const sgg = values.sgg ?? "11680";
  if (!/^\d{5}$/.test(sgg)) throw new Error("--sgg는 숫자 5자리여야 합니다.");
  if (!/^[1-9]\d{0,2}$/.test(values.months)) throw new Error("--months는 1~999여야 합니다.");
  if (values.month && !/^\d{4}(0[1-9]|1[0-2])$/.test(values.month)) throw new Error("--month는 YYYYMM이어야 합니다.");
  const serviceKey = process.env.DATA_GO_KR_SERVICE_KEY;
  if (!serviceKey) throw new Error("DATA_GO_KR_SERVICE_KEY가 설정되지 않았습니다.");

  const months = values.month ? [values.month] : recentMonths(Number(values.months));
  const districts = seoul || collected ? Object.keys(SEOUL_DISTRICTS) : gyeonggi ? Object.keys(GYEONGGI_DISTRICTS) : [sgg];
  const fetchPage: typeof fetch = async (input, init) => {
    if (many) await delay(120);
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
    if (collected) districts.push(...(await listCollectedDistricts(pool)).filter((code) => !districts.includes(code)));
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
      if (many) {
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
