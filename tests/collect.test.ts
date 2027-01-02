import type pg from "pg";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { collectDistricts, collectMonths } from "../src/collector/collect";
import { getCollectionStatus, listCollectedDistricts, listStaleMonths, needsCheck, summarizeStatus, type MonthStatus } from "../src/collector/status";
import { HISTORY_MONTHS, recentMonths } from "../src/collector/months";
import type { RawItem } from "../src/molit/parse";
import { createTestDb } from "./db";
import { fakeApi, gatewayErrorXml, item } from "./helpers";

const db = createTestDb();
let pool: pg.Pool;

beforeAll(async () => {
  pool = await db.setup();
});
beforeEach(() => pool.query("TRUNCATE complex_locations, trade_events, trades, complexes, collected_months, collection_runs"));
afterAll(() => db.teardown());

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

test("수집 현황: 어제 성공하고 오늘 실패한 계약월은 두 시각과 마지막 성공 건수를 보존한다", async () => {
  const yesterday = new Date("2026-12-26T23:58:00+09:00");
  const today = new Date("2026-12-27T00:02:00+09:00");
  await collect({ "202401": [item(), item({ cdealType: "O" })] });
  await pool.query("UPDATE collected_months SET collected_at = $1", [yesterday]);
  await pool.query("UPDATE collection_runs SET started_at = $1, finished_at = $1", [yesterday]);

  const result = await collect({}, {
    months: ["202401", "202402"], intercept: () => new Response("", { status: 503 }),
  });
  expect(result.failed).toEqual(["202401", "202402"]);
  await pool.query("UPDATE collection_runs SET started_at = $1, finished_at = $1 WHERE status = 'failed'", [today]);
  expect(await getCollectionStatus(pool)).toEqual([
    { sggCd: "11680", dealYm: "202402", tradeCount: null, cancelledCount: null,
      lastSuccessAt: null, latestResult: "failed", finishedAt: today },
    { sggCd: "11680", dealYm: "202401", tradeCount: 2, cancelledCount: 1,
      lastSuccessAt: yesterday, latestResult: "failed", finishedAt: today },
  ]);
});

test("수집 현황: 같은 계약월의 지역을 구분하고 0건 성공과 시도 이력이 없는 기존 자료를 표시한다", async () => {
  await collect({});
  await pool.query(`INSERT INTO collected_months VALUES ('11650', '202401', 3, 0, now())`);
  const [legacy, latest] = await getCollectionStatus(pool);
  expect(legacy).toMatchObject({ sggCd: "11650", tradeCount: 3, lastSuccessAt: expect.any(Date), latestResult: null, finishedAt: null });
  expect(latest).toMatchObject({ sggCd: "11680", tradeCount: 0, lastSuccessAt: expect.any(Date), latestResult: "success", finishedAt: latest?.lastSuccessAt });
});

test("수집 현황 요약: 구별로 기간·빠진 달·실패한 달을 모으고, 확인할 구를 앞에 둔다", () => {
  const at = (day: number) => new Date(Date.UTC(2026, 11, day));
  const ok = (sggCd: string, dealYm: string, day: number): MonthStatus =>
    ({ sggCd, dealYm, tradeCount: 10, cancelledCount: 1, lastSuccessAt: at(day), latestResult: "success", finishedAt: at(day) });
  const failed = (row: MonthStatus): MonthStatus => ({ ...row, latestResult: "failed" });
  const never = (sggCd: string, dealYm: string): MonthStatus =>
    ({ sggCd, dealYm, tradeCount: null, cancelledCount: null, lastSuccessAt: null, latestResult: "failed", finishedAt: at(9) });

  expect(summarizeStatus([
    ok("11110", "202511", 1), ok("11110", "202512", 5), ok("11110", "202601", 3), ok("11110", "202602", 2),
    ok("11380", "202511", 1), ok("11380", "202601", 2), // 202512가 비고, 다른 구보다 한 달 늦다
    never("11650", "202602"),
    failed(ok("11680", "202602", 4)), // 전에 성공한 달을 다시 받다가 실패
  ], new Date("2028-10-15"))).toEqual([
    { sggCd: "11380", from: "202511", to: "202601", collectedMonths: 2, tradeCount: 20, missingMonths: ["202602", "202512"], failedMonths: [], emptyMonths: [], lastSuccessAt: at(2) },
    { sggCd: "11650", from: null, to: null, collectedMonths: 0, tradeCount: 0, missingMonths: ["202602", "202601", "202512", "202511"], failedMonths: ["202602"], emptyMonths: [], lastSuccessAt: null },
    { sggCd: "11680", from: "202602", to: "202602", collectedMonths: 1, tradeCount: 10, missingMonths: ["202601", "202512", "202511"], failedMonths: ["202602"], emptyMonths: [], lastSuccessAt: at(4) },
    { sggCd: "11110", from: "202511", to: "202602", collectedMonths: 4, tradeCount: 40, missingMonths: [], failedMonths: [], emptyMonths: [], lastSuccessAt: at(5) },
  ]);
  expect(summarizeStatus([])).toEqual([]);
});

test("수집 현황: 거래가 0건인 달이 석 달 이상인 지역만 확인이 필요하다", () => {
  const month = (sggCd: string, dealYm: string, tradeCount: number): MonthStatus =>
    ({ sggCd, dealYm, tradeCount, cancelledCount: 0, lastSuccessAt: new Date(), latestResult: "success", finishedAt: new Date() });
  const regions = summarizeStatus([
    month("41570", "202601", 0), month("41570", "202602", 0), month("41570", "202603", 9), month("41570", "202604", 9),
    month("41597", "202601", 0), month("41597", "202602", 0), month("41597", "202603", 0), month("41597", "202604", 9),
  ], new Date("2028-12-15"));
  const [first, second] = ["41597", "41570"].map((code) => regions.find((r) => r.sggCd === code));
  expect(first).toMatchObject({ sggCd: "41597", emptyMonths: ["202603", "202602", "202601"] });
  expect([needsCheck(first!), needsCheck(second!)]).toEqual([true, false]);
});

test("지난 달 갱신: 빠진 달을 첫 수집 이전까지 먼저, 그다음 오래 갱신하지 않은 달을 고른다", async () => {
  await pool.query(`INSERT INTO collected_months VALUES
    ('11680', '202401', 1, 0, now() - interval '40 days'), ('11680', '202403', 1, 0, now() - interval '30 days'),
    ('11680', '202404', 1, 0, now() - interval '5 days'), ('41135', '202403', 1, 0, now() - interval '50 days')`);
  const months = ["202404", "202403", "202402", "202401"];
  const stale = async (limit: number) => [...await listStaleMonths(pool, ["11680", "41135"], months, limit)];
  expect(await stale(10)).toEqual([
    ["41135", ["202404", "202402", "202401", "202403"]], ["11680", ["202402", "202401", "202403"]],
  ]);
  expect(await stale(2)).toEqual([["41135", ["202404"]], ["11680", ["202402"]]]);

  // 방금 실패한 빠진 달은 사흘 동안 다른 달에 자리를 내준다
  await pool.query(`INSERT INTO collection_runs (sgg_cd, deal_ym, status, started_at, finished_at) VALUES
    ('41135', '202404', 'failed', now(), now() - interval '1 day'), ('41135', '202402', 'failed', now(), now() - interval '4 days')`);
  expect(await stale(2)).toEqual([["11680", ["202402"]], ["41135", ["202402"]]]);
});

test("경기 최초 수집이 중간에 끊기면 못 받은 달과 시작도 못 한 지역을 빠진 것으로 보고, 다음 수집에서 채운다", async () => {
  const now = new Date("2024-06-15T00:00:00Z");
  const months = recentMonths(HISTORY_MONTHS, now);
  let requests = 0;
  const options = { serviceKey: "k", retryDelays: [] };
  await collectDistricts(pool, ["41111", "41113", "41115"], months, {
    ...options, fetch: fakeApi({}, () => (++requests > 46 ? new Response(gatewayErrorXml("22", "LIMIT")) : undefined)),
  });

  const regions = summarizeStatus(await getCollectionStatus(pool), now);
  const missing = (code: string) => regions.find((r) => r.sggCd === code)!.missingMonths.length;
  expect(regions).toHaveLength(47);
  expect([missing("41111"), missing("41113"), missing("41115"), missing("41830")]).toEqual([0, 26, 36, 36]);

  const districts = await listCollectedDistricts(pool);
  expect(districts).toHaveLength(47);
  await pool.query("UPDATE collection_runs SET finished_at = now() - interval '4 days'");
  const stale = await listStaleMonths(pool, districts, months, 9999);
  expect([...stale.values()].flat()).toHaveLength(26 + 45 * 36);
  await collectDistricts(pool, ["41113"], (code) => stale.get(code) ?? [], { ...options, fetch: fakeApi({}) });
  expect(summarizeStatus(await getCollectionStatus(pool), now).find((r) => r.sggCd === "41113")!.missingMonths).toEqual([]);
});

test("지역마다 다른 달을 수집하고, 늦게 해제된 지난 거래를 반영한다", async () => {
  await collect({ "202401": [item()] });
  const summaries = await collectDistricts(pool, ["11680"], (code) => (code === "11680" ? ["202402", "202401"] : []), {
    serviceKey: "k", retryDelays: [],
    fetch: fakeApi({ "202401": [item({ cdealType: "O", cdealDay: "24.06.01" })], "202402": [item({ dealMonth: "2" })] }),
  });
  expect(summaries.get("11680")!.succeeded).toEqual(["202402", "202401"]);
  expect((await pool.query("SELECT deal_ym FROM active_trades")).rows).toEqual([{ deal_ym: "202402" }]);
});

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

test("성공 기록 저장 실패는 거래와 변경 소식까지 롤백하고 재시도 때 한 번만 반영한다", async () => {
  const original = item({ dealAmount: "100" });
  const updated = { "202401": [original, item({ dealAmount: "200" })] };
  await collect({ "202401": [original] });
  const month = () => pool.query("SELECT * FROM collected_months").then((result) => result.rows);
  const before = await month();
  await pool.query("ALTER TABLE collection_runs ADD CONSTRAINT reject_test_success CHECK (status <> 'success' OR trade_count <> 2)");
  try {
    expect((await collect(updated)).failed).toEqual(["202401"]);
    expect(await amounts()).toEqual([100]);
    expect(await month()).toEqual(before);
    expect((await pool.query("SELECT id FROM trade_events")).rowCount).toBe(0);
  } finally {
    await pool.query("ALTER TABLE collection_runs DROP CONSTRAINT reject_test_success");
  }
  expect((await collect(updated)).succeeded).toEqual(["202401"]);
  expect(await amounts()).toEqual([100, 200]);
  expect((await pool.query("SELECT amount_manwon FROM trade_events")).rows).toEqual([{ amount_manwon: 200 }]);
  expect((await pool.query("SELECT status, previous_count FROM collection_runs ORDER BY id")).rows).toEqual([
    { status: "success", previous_count: null }, { status: "failed", previous_count: null }, { status: "success", previous_count: 1 },
  ]);
});

test("한도 초과면 남은 달을 호출하지 않는다", async () => {
  const summary = await collect({}, {
    months: ["202403", "202402", "202401"], intercept: () => new Response(gatewayErrorXml("22", "LIMITED")),
  });
  expect(summary).toEqual({ succeeded: [], failed: ["202403"], skipped: ["202402", "202401"] });
});

test("여러 구 수집에서 일시적인 실패 뒤에도 다음 구를 수집한다", async () => {
  const summary = await collectDistricts(pool, ["11680", "11710"], ["202401"], {
    serviceKey: "k", retryDelays: [],
    fetch: async (input) => {
      const district = new URL(String(input)).searchParams.get("LAWD_CD");
      if (district === "11680") return new Response("", { status: 503 });
      return fakeApi({ "202401": [item({ sggCd: "11710", aptSeq: "11710-1" })] })(input);
    },
  });
  expect([...summary]).toEqual([
    ["11680", { succeeded: [], failed: ["202401"], skipped: [] }],
    ["11710", { succeeded: ["202401"], failed: [], skipped: [] }],
  ]);
  // 실패만 한 구는 수집한 지역이 아니다.
  expect(await listCollectedDistricts(pool)).toEqual(["11710"]);
});

test("구의 마지막 달에서 한도를 초과해도 그 뒤 구들은 호출하지 않는다", async () => {
  const requests: Array<string | null> = [];
  const summary = await collectDistricts(pool, ["11680", "11710", "11740"], ["202401"], {
    serviceKey: "k", retryDelays: [],
    fetch: async (input) => {
      requests.push(new URL(String(input)).searchParams.get("LAWD_CD"));
      return new Response(gatewayErrorXml("22", "LIMITED"));
    },
  });
  expect(requests).toEqual(["11680"]);
  expect([...summary]).toEqual([
    ["11680", { succeeded: [], failed: ["202401"], skipped: [] }],
    ["11710", { succeeded: [], failed: [], skipped: ["202401"] }],
    ["11740", { succeeded: [], failed: [], skipped: ["202401"] }],
  ]);
});

test("성공 후 출력이 실패해도 같은 시도를 수집 실패로 기록하지 않는다", async () => {
  await expect(collectMonths(pool, "11680", ["202401"], {
    serviceKey: "k", fetch: fakeApi({ "202401": [item()] }),
    log: (line) => { if (line.startsWith("202401 성공")) throw new Error("로그 출력 실패"); },
  })).rejects.toThrow("로그 출력 실패");
  expect((await pool.query("SELECT status FROM collection_runs")).rows).toEqual([{ status: "success" }]);
  expect(await amounts()).toEqual([115000]);
});

test("이름이 같아도 단지를 구분하고, 과거 월이 최신 단지명을 덮어쓰지 않는다", async () => {
  await collect({ "202402": [item({ dealMonth: "2", aptNm: "새이름" }), item({ dealMonth: "2", aptNm: "새이름", aptSeq: "11680-2" })] }, { months: ["202402"] });
  await collect({ "202401": [item({ aptNm: "옛이름" })] });
  expect((await pool.query("SELECT apt_seq, name FROM complexes ORDER BY apt_seq")).rows).toEqual([
    { apt_seq: "11680-1", name: "새이름" }, { apt_seq: "11680-2", name: "새이름" },
  ]);
});

test("동시에 두 수집을 실행할 수 없다", async () => {
  const other = await pool.connect();
  try {
    await other.query("SELECT pg_advisory_lock(hashtext('real-estate-price:collect'))");
    await expect(collect({})).rejects.toThrow("다른 수집 작업");
  } finally {
    other.release(true);
  }
});

test("재수집에서 발견한 변경만 기록하고, 최초 적재는 기록하지 않는다", async () => {
  const events = async () =>
    (await pool.query("SELECT type, amount_manwon AS amount FROM trade_events ORDER BY id")).rows.map((e) => `${e.type}:${e.amount}`);
  const feb = (o: RawItem = {}) => item({ dealMonth: "2", ...o });

  await collect({ "202402": [feb({ dealAmount: "100" }), feb({ dealAmount: "200" })], "202401": [item()] }, { months: ["202402", "202401"] });
  expect(await events()).toEqual([]);

  const changed = [feb({ dealAmount: "100", cdealType: "O" }), feb({ dealAmount: "200", rgstDate: "24.03.01", aptDong: "101" }), feb({ dealAmount: "300" })];
  await collect({ "202402": changed }, { months: ["202402"] });
  expect((await events()).sort()).toEqual(["cancelled:100", "new:300"]);
  await collect({ "202402": changed }, { months: ["202402"] });
  expect(await events()).toHaveLength(2);

  await collect({ "202403": [item({ dealMonth: "3", dealAmount: "400" })] }, { months: ["202403"] }); // 월이 바뀐 직후
  await collect({ "202312": [item({ dealYear: "2023", dealMonth: "12" })] }, { months: ["202312"] }); // 과거 추가 적재
  expect((await events()).slice(2)).toEqual(["new:400"]);
});

test("수집이 실패하면 변경도 기록하지 않는다", async () => {
  await collect({ "202401": [item()] });
  await collect({ "202401": [item({ dealAmount: "500" }), item({ dealAmount: "0" })] });
  expect((await pool.query("SELECT 1 FROM trade_events")).rowCount).toBe(0);
});
