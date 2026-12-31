import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const localAppData = process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");
const logDir = join(localAppData, "ApartmentPrice");
mkdirSync(logDir, { recursive: true });
const log = openSync(join(logDir, "daily-collection.log"), "w");
const record = (message) => { writeSync(log, `[${new Date().toISOString()}] ${message}\n`); };
let exitCode = 1;

try {
  record("서울과 이미 수집한 지역의 예약 수집을 시작합니다.");
  loadEnvFile(join(root, ".env"));
  const db = URL.parse(process.env.DATABASE_URL ?? "");
  if (!db || !["postgres:", "postgresql:"].includes(db.protocol) ||
      !["127.0.0.1", "localhost", "[::1]"].includes(db.hostname)) {
    throw new Error("예약 수집에는 로컬 PostgreSQL DATABASE_URL이 필요합니다.");
  }

  process.env.PATH = `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}`;
  const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/refresh-trades.ts", "3"], {
    cwd: root,
    windowsHide: true,
    stdio: ["ignore", log, log],
  });
  if (result.error) throw result.error;
  exitCode = result.status ?? 1;
} catch (error) {
  record(`오류: ${error.message}`);
} finally {
  record(exitCode === 0 ? "예약 수집 및 지도 좌표 갱신 완료" : `예약 수집 실패 (종료 코드 ${exitCode})`);
  closeSync(log);
}
process.exitCode = exitCode;
