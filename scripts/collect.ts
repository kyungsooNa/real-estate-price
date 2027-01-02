import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { collectDistricts } from "../src/collector/collect";
import { HISTORY_MONTHS, recentMonths } from "../src/collector/months";
import { listCollectedDistricts, listStaleMonths } from "../src/collector/status";
import { profileTrades } from "../src/collector/profile";
import { createPool } from "../src/db";
import { fetchMonth } from "../src/molit/client";
import { GYEONGGI_DISTRICTS, regionName, SEOUL_DISTRICTS } from "../src/regions";

const USAGE = `사용법: npm run collect -- [옵션]
  --sgg 11680      시군구 코드 (기본: 강남구)
  --seoul          서울 25개 구 수집 (지역 옵션은 하나만 사용)
  --gyeonggi       경기 47개 시·군·구 수집
  --collected      서울 전체와, 한 번이라도 수집한 다른 지역 (경기는 한 곳이라도 수집했으면 전체)
  --months 3       이번 달 포함 최근 N개월 (기본: 3)
  --older 100      --collected와 함께: 그 앞 36개월까지에서 빠졌거나 오래 갱신하지 않은 달을 N개까지 더 수집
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
      older: { type: "string", default: "0" },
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
  if (!/^\d{1,4}$/.test(values.older)) throw new Error("--older는 0~9999여야 합니다.");
  const older = Number(values.older);
  if (older > 0 && (!collected || values.month)) throw new Error("--older는 --collected와 --months에만 함께 사용할 수 있습니다.");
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
    const stale = older > 0 ? await listStaleMonths(pool, districts, recentMonths(HISTORY_MONTHS).slice(months.length), older) : null;
    const staleCount = [...(stale?.values() ?? [])].flat().length;
    if (staleCount > 0) console.log(`빠진 달을 채우고 늦은 해제와 정정을 반영하려고 지난 달 ${staleCount}건(지역×달)도 수집합니다.`);
    const summaries = await collectDistricts(pool, districts, (code) => [...months, ...(stale?.get(code) ?? [])], {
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
