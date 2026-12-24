import { parseArgs } from "node:util";
import { collectMonths } from "../src/collector/collect";
import { recentMonths } from "../src/collector/months";
import { createPool } from "../src/db";
import { fetchMonth } from "../src/molit/client";

const USAGE = `사용법: npm run collect -- [옵션]
  --sgg 11680      시군구 코드 (기본: 강남구)
  --months 3       이번 달 포함 최근 N개월 (기본: 3)
  --month 202401   특정 계약월 하나만
  --dry-run        DB에 쓰지 않고 응답만 검증
  --allow-empty    기존 거래가 있는 월을 0건으로 교체하는 것을 허용`;

async function main() {
  const { values } = parseArgs({
    options: {
      sgg: { type: "string", default: "11680" },
      months: { type: "string", default: "3" },
      month: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      "allow-empty": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) return console.log(USAGE);
  if (!/^\d{5}$/.test(values.sgg)) throw new Error("--sgg는 숫자 5자리여야 합니다.");
  if (!/^[1-9]\d{0,2}$/.test(values.months)) throw new Error("--months는 1~999여야 합니다.");
  if (values.month && !/^\d{4}(0[1-9]|1[0-2])$/.test(values.month)) throw new Error("--month는 YYYYMM이어야 합니다.");
  const serviceKey = process.env.DATA_GO_KR_SERVICE_KEY;
  if (!serviceKey) throw new Error("DATA_GO_KR_SERVICE_KEY가 설정되지 않았습니다.");

  const months = values.month ? [values.month] : recentMonths(Number(values.months));

  if (values["dry-run"]) {
    for (const month of months) {
      const trades = await fetchMonth(values.sgg, month, { serviceKey });
      const count = (test: (t: (typeof trades)[number]) => boolean) => trades.filter(test).length;
      console.log(month, {
        거래: trades.length,
        단지: new Set(trades.map((t) => t.aptSeq)).size,
        해제: count((t) => t.isCancelled),
        일련번호없음: count((t) => t.aptSeq.startsWith("no-seq-")),
        해석못한해제일: count((t) => !!t.raw.cdealDay && !t.cancelledOn),
        해석못한등기일: count((t) => !!t.raw.rgstDate && !t.registeredOn),
      });
      if (trades[0]) console.log("첫 거래 원문:", trades[0].raw);
    }
    return;
  }

  const pool = createPool();
  try {
    const summary = await collectMonths(pool, values.sgg, months, {
      serviceKey,
      allowEmpty: values["allow-empty"],
      log: console.log,
    });
    console.log(`완료: 성공 ${summary.succeeded.length}, 실패 ${summary.failed.length}, 건너뜀 ${summary.skipped.length}`);
    if (summary.failed.length) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
