import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { recentMonths } from "../src/collector/months";

const RESULT_FILE = "dry-run-result.txt";

/** 명령은 모두 이 파일에 고정된 문자열이다. 윈도우의 npm.cmd를 실행하려면 shell이 필요하다. */
function run(command: string): boolean {
  return spawnSync(command, { shell: true, stdio: "inherit" }).status === 0;
}

function validate() {
  const months = ["202401", recentMonths(2)[1]!];
  let report = "";
  for (const month of months) {
    console.log(`\n${month} 확인 중...`);
    const result = spawnSync(`npm run -s collect -- --month ${month} --dry-run`, { shell: true, encoding: "utf8" });
    const output = `${result.stdout}${result.stderr}`.trim();
    console.log(output);
    report += `===== ${month} =====\n${output}\n\n`;
  }
  writeFileSync(RESULT_FILE, report);
  console.log(`\n결과를 ${RESULT_FILE}에 저장했습니다. 이 파일의 내용을 그대로 붙여 주세요. 인증키는 들어 있지 않습니다.`);
}

function collect(months: number) {
  if (!run("npm run -s db:migrate")) {
    console.log("\n완료하지 못했습니다. 위의 오류와 .env의 DATABASE_URL을 확인해 주세요.");
    return;
  }
  if (!run(`npm run -s collect -- --seoul --months ${months}`)) {
    console.log("\n실거래 수집에 실패한 항목이 있습니다. 위의 오류를 확인해 주세요.");
  }
  if (!run("npm run -s parcels -- --incremental --if-present")) {
    console.log("\n지도 좌표를 갱신하지 못했습니다. 위의 오류와 연속지적도 파일을 확인해 주세요.");
  }
}

console.log(`
아파트 실거래가

  1. 실데이터 검증 (DB 없이 가능)
  2. 서울 25개 구 최근 3개월 수집 및 지도 좌표 갱신 (DB 필요)
  3. 서울 25개 구 최근 36개월 수집 및 지도 좌표 갱신 (DB 필요, 최초 1회)
  4. 웹 실행: http://localhost:3000 (DB 필요, 끝내려면 Ctrl+C)
  5. 면적 분포 확인 (DB 필요, 읽기만 함)
  6. 지도 좌표 점검 (data 폴더의 연속지적도와 DB 필요, 저장하지 않음)
  0. 종료
`);
const prompt = createInterface({ input: process.stdin, output: process.stdout });
const choice = (await prompt.question("번호를 입력하세요 [1]: ")).trim() || "1";
prompt.close();

if (choice === "1") validate();
else if (choice === "2") collect(3);
else if (choice === "3") collect(36);
else if (choice === "4") run("npm run -s dev");
else if (choice === "5") run("npm run -s areas");
else if (choice === "6") run("npm run -s parcels -- --dry-run");
else if (choice !== "0") console.log("0~6 중에서 골라 주세요.");
