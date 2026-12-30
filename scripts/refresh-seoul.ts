import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

type Months = 3 | 36;
type RunCommand = (command: string) => boolean;

function runCommand(command: string): boolean {
  return spawnSync(command, { shell: true, stdio: "inherit" }).status === 0;
}

export function refreshSeoul(months: Months, run: RunCommand = runCommand, allowMissingParcels = false): boolean {
  if (!run("node --env-file-if-exists=.env scripts/start-local-db.mjs")) {
    console.error("로컬 DB를 시작하지 못했습니다. 위 오류를 확인해 주세요.");
    return false;
  }

  if (!run("npm run -s db:migrate")) {
    console.error("DB 준비에 실패했습니다. 위 오류와 DATABASE_URL을 확인해 주세요.");
    return false;
  }

  console.log(`서울 25개 구 최근 ${months}개월 실거래를 수집합니다.`);
  const collected = run(`npm run -s collect -- --seoul --months ${months}`);
  if (!collected) console.error("수집 실패 항목이 있습니다. 저장된 거래로 지도 좌표 갱신을 계속합니다.");

  console.log("지도 좌표를 갱신합니다.");
  const parcelCommand = "npm run -s parcels -- --incremental";
  const located = run(allowMissingParcels ? parcelCommand + " --if-present" : parcelCommand);
  if (!located) console.error("지도 좌표 갱신에 실패했습니다. 위 오류와 연속지적도 파일을 확인해 주세요.");
  return collected && located;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const months = process.argv[2] ?? "3";
  if (months !== "3" && months !== "36") {
    console.error("수집 기간은 3개월 또는 36개월만 지정할 수 있습니다.");
    process.exitCode = 1;
  } else if (!refreshSeoul(months === "3" ? 3 : 36)) {
    process.exitCode = 1;
  }
}
