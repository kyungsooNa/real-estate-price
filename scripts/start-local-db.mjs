import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

async function databaseReady(connectionString) {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 1500, query_timeout: 1500 });
  try {
    await client.connect();
    await client.query("SELECT 1");
    return true;
  } catch (error) {
    if (["28P01", "28000", "3D000"].includes(error.code)) {
      throw new Error("로컬 PostgreSQL의 DATABASE_URL에 지정한 사용자, 암호, DB 이름을 확인해 주세요.");
    }
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

async function startLocalDb() {
  const { DATABASE_URL, LOCALAPPDATA, ESTATE_LOCAL_DB_ROOT } = process.env;
  if (process.platform !== "win32" || !DATABASE_URL) return;

  let db;
  try {
    db = new URL(DATABASE_URL);
  } catch {
    throw new Error("DATABASE_URL 형식을 확인해 주세요.");
  }
  if (!["postgres:", "postgresql:"].includes(db.protocol)) return;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(db.hostname)) return;

  const port = Number(db.port || 5432);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("DATABASE_URL의 포트를 확인해 주세요.");
  const root = ESTATE_LOCAL_DB_ROOT || (LOCALAPPDATA && port === 55487 &&
    join(LOCALAPPDATA, "real-estate-price", "gangnam-pg16"));
  if (!root) return;

  const data = join(root, "data");
  const ctl = join(root, "runtime", "bin", "pg_ctl.exe");
  const log = join(root, "postgres.log");
  if (![join(data, "PG_VERSION"), ctl].every(existsSync)) {
    if (ESTATE_LOCAL_DB_ROOT) throw new Error("ESTATE_LOCAL_DB_ROOT에서 PostgreSQL 실행 파일과 기존 DB를 찾지 못했습니다.");
    return;
  }

  const listenHost = db.hostname === "[::1]" ? "::1" : "127.0.0.1";
  const run = (args, timeout = 3000) =>
    spawnSync(ctl, args, { windowsHide: true, stdio: "ignore", timeout }).status;
  if (await databaseReady(DATABASE_URL)) return;

  if (run(["status", "-D", data]) !== 0) {
    console.log("로컬 PostgreSQL을 시작합니다.");
    run(["start", "-D", data, "-l", log, "-o", `-h ${listenHost} -p ${port}`, "-w", "-t", "20"], 25_000);
  }

  const deadline = Date.now() + 5000;
  do {
    if (await databaseReady(DATABASE_URL)) {
      console.log("로컬 PostgreSQL이 준비됐습니다.");
      return;
    }
    await delay(250);
  } while (Date.now() < deadline);
  throw new Error(`로컬 PostgreSQL에 연결하지 못했습니다. 실행 기록을 확인해 주세요. ${log}`);
}

try {
  await startLocalDb();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
