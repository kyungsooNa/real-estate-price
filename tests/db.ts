import type pg from "pg";
import { createPool } from "../src/db";
import { migrate } from "../src/migrate";

/** 테스트 파일마다 격리된 임시 스키마를 만든다. */
export function createTestDb() {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error("TEST_DATABASE_URL이 필요합니다. README를 참고하세요.");
  const schema = `test_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scoped = new URL(base);
  scoped.searchParams.set("options", `-c search_path=${schema}`);

  const admin = createPool(base);
  let pool: pg.Pool | undefined;
  return {
    url: scoped.href,
    async setup() {
      await admin.query(`CREATE SCHEMA ${schema}`);
      pool = createPool(scoped.href);
      await migrate(pool);
      return pool;
    },
    async teardown() {
      await pool?.end();
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
    },
  };
}
