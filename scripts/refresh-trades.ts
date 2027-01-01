import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** 최근 3개월과 함께 다시 받는 지난 달(지역×달)의 수. 72개 지역의 나머지 33개월을 한 달 안에 한 바퀴 돈다. */
const OLDER_PER_RUN = 100;

type Months = 3 | 36;
/** collected: 서울 전체와 한 번이라도 수집한 다른 지역, gyeonggi: 경기 최초 적재 */
type Target = "collected" | "gyeonggi";
type RunCommand = (command: string) => boolean;

function runCommand(command: string): boolean {
  return spawnSync(command, { shell: true, stdio: "inherit" }).status === 0;
}

const LABELS: Record<Target, string> = { collected: "서울과 이미 수집한 지역의", gyeonggi: "경기 47개 시·군·구의" };

export function refreshTrades(
  months: Months, run: RunCommand = runCommand, allowMissingParcels = false, target: Target = "collected",
): boolean {
  if (!run("node --env-file-if-exists=.env scripts/start-local-db.mjs")) {
    console.error("로컬 DB를 시작하지 못했습니다. 위 오류를 확인해 주세요.");
    return false;
  }

  if (!run("npm run -s db:migrate")) {
    console.error("DB 준비에 실패했습니다. 위 오류와 DATABASE_URL을 확인해 주세요.");
    return false;
  }

  console.log(`${LABELS[target]} 최근 ${months}개월 실거래를 수집합니다.`);
  const older = target === "collected" && months === 3 ? ` --older ${OLDER_PER_RUN}` : "";
  const collected = run(`npm run -s collect -- --${target} --months ${months}${older}`);
  if (!collected) console.error("수집 실패 항목이 있습니다. 저장된 거래로 지도 좌표 갱신을 계속합니다.");

  console.log("지도 좌표를 갱신합니다.");
  const parcelCommand = "npm run -s parcels -- --incremental";
  const located = run(allowMissingParcels ? parcelCommand + " --if-present" : parcelCommand);
  if (!located) console.error("지도 좌표 갱신에 실패했습니다. 위 오류와 연속지적도 파일을 확인해 주세요.");
  return collected && located;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const months = process.argv[2] ?? "3";
  const target = process.argv[3] ?? "collected";
  if (months !== "3" && months !== "36") {
    console.error("수집 기간은 3개월 또는 36개월만 지정할 수 있습니다.");
    process.exitCode = 1;
  } else if (target !== "collected" && target !== "gyeonggi") {
    console.error("수집 지역은 collected 또는 gyeonggi만 지정할 수 있습니다.");
    process.exitCode = 1;
  } else if (!refreshTrades(months === "3" ? 3 : 36, undefined, false, target)) {
    process.exitCode = 1;
  }
}
