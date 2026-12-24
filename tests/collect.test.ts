import type pg from "pg";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { collectMonths } from "../src/collector/collect";
import { createPool } from "../src/db";
import { migrate } from "../src/migrate";
import type { RawItem } from "../src/molit/parse";
import { fakeApi, gatewayErrorXml, item } from "./helpers";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL이 필요합니다. README를 참고하세요.");

const schema = `test_${process.pid}_${Date.now()}`;
const admin = createPool(url);
let pool: pg.Pool;

beforeAll(async () => {
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = createPool(url, `-c search_path=${schema}`);
  await migrate(pool);
});
beforeEach(() => pool.query("TRUNCATE trades, complexes, collected_months, collection_runs"));
afterAll(async () => {
  await pool?.end();
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.end();
});

const collect = (
  data: Record<string, RawItem[]>,
  { months = ["202401"], intercept, allowEmpty }: {
    months?: string[]; intercept?: Parameters<typeof fakeApi>[1]; allowEmpty?: boolean;
  } = {},
) => collectMonths(pool, "11680", months, {
  serviceKey: "k", pageSize: 2, retryDelays: [], allowEmpty, fetch: fakeApi(data, intercept),
});
const amounts = async (table = "trades") =>
  (await pool.query(`SELECT amount_manwon FROM ${table} ORDER BY amount_manwon`)).rows.map((r) => r.amount_manwon);

test("같은 월을 다시 수집해도 건수가 유지되고, 내용이 같은 거래도 보존된다", async () => {
  const data = { "202401": [item(), item(), item({ floor: "8" })] };
  await collect(data);
  await collect(data);
  expect(await amounts()).toEqual([115000, 115000, 115000]);
  expect((await pool.query("SELECT previous_count, trade_count FROM collection_runs ORDER BY id")).rows).toEqual([
    { previous_count: null, trade_count: 3 }, { previous_count: 3, trade_count: 3 },
  ]);
});

test("정정, 해제, 추가, 삭제가 반영되고 해제 건은 집계 뷰에서 빠진다", async () => {
  await collect({ "202401": [item({ dealAmount: "100" }), item({ dealAmount: "200" }), item({ dealAmount: "300" })] });
  await collect({ "202401": [
    item({ dealAmount: "110" }), item({ dealAmount: "200", cdealType: "O", cdealDay: "24.02.01" }), item({ dealAmount: "400" }),
  ] });
  expect(await amounts()).toEqual([110, 200, 400]);
  expect(await amounts("active_trades")).toEqual([110, 400]);
  expect((await pool.query("SELECT cancelled_count FROM collected_months")).rows).toEqual([{ cancelled_count: 1 }]);
});

test("중간 페이지가 실패하면 기존 데이터를 유지하고 다음 달은 계속 수집한다", async () => {
  await collect({ "202401": [item({ dealAmount: "100" })] });
  const summary = await collect(
    { "202401": [item(), item(), item()], "202402": [item({ dealMonth: "2", dealAmount: "900" })] },
    { months: ["202401", "202402"], intercept: (m, p) => (m === "202401" && p === 2 ? new Response("", { status: 500 }) : undefined) },
  );
  expect(summary).toEqual({ succeeded: ["202402"], failed: ["202401"], skipped: [] });
  expect(await amounts()).toEqual([100, 900]);
  expect((await pool.query("SELECT deal_ym FROM collection_runs WHERE status = 'failed'")).rows).toEqual([{ deal_ym: "202401" }]);
});

test("DB 저장 도중 실패해도 기존 데이터를 유지한다", async () => {
  await collect({ "202401": [item({ dealAmount: "100" })] });
  const summary = await collect({ "202401": [item(), item({ dealAmount: "0" })] }); // CHECK 제약 위반
  expect(summary.failed).toEqual(["202401"]);
  expect(await amounts()).toEqual([100]);
  expect((await pool.query("SELECT trade_count FROM collected_months")).rows).toEqual([{ trade_count: 1 }]);
});

test("기존 데이터가 있는 달의 0건 응답은 명시적으로 허용해야 반영된다", async () => {
  await collect({ "202401": [item()] });
  expect((await collect({})).failed).toEqual(["202401"]);
  expect(await amounts()).toHaveLength(1);
  expect((await collect({}, { allowEmpty: true })).succeeded).toEqual(["202401"]);
  expect(await amounts()).toHaveLength(0);
});

test("한도 초과면 남은 달을 호출하지 않는다", async () => {
  const summary = await collect({}, {
    months: ["202403", "202402", "202401"], intercept: () => new Response(gatewayErrorXml("22", "LIMITED")),
  });
  expect(summary).toEqual({ succeeded: [], failed: ["202403"], skipped: ["202402", "202401"] });
});

test("이름이 같아도 단지를 구분하고, 과거 월이 최신 단지명을 덮어쓰지 않는다", async () => {
  await collect({ "202402": [item({ dealMonth: "2", aptNm: "새이름" }), item({ dealMonth: "2", aptNm: "새이름", aptSeq: "11680-2" })] }, { months: ["202402"] });
  await collect({ "202401": [item({ aptNm: "옛이름" })] });
  expect((await pool.query("SELECT apt_seq, name FROM complexes ORDER BY apt_seq")).rows).toEqual([
    { apt_seq: "11680-1", name: "새이름" }, { apt_seq: "11680-2", name: "새이름" },
  ]);
});

test("동시에 두 수집을 실행할 수 없다", async () => {
  const other = await admin.connect();
  try {
    await other.query("SELECT pg_advisory_lock(hashtext('real-estate-price:collect'))");
    await expect(collect({})).rejects.toThrow("다른 수집 작업");
  } finally {
    other.release(true);
  }
});
