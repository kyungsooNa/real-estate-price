import type pg from "pg";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { GET as health } from "../app/api/health/route";
import { GET as search } from "../app/api/complexes/route";
import { GET as detail } from "../app/api/complexes/[aptSeq]/route";
import { GET as trades } from "../app/api/complexes/[aptSeq]/trades/route";
import { GET as trend } from "../app/api/complexes/[aptSeq]/trend/route";
import { replaceMonth } from "../src/collector/store";
import { createPool, getPool } from "../src/db";
import { parseTrade, type RawItem } from "../src/molit/parse";
import { getCoverage } from "../src/queries";
import { createTestDb } from "./db";
import { item } from "./helpers";

const db = createTestDb();
let pool: pg.Pool;

const save = (ym: string, items: RawItem[], options = {}) =>
  replaceMonth(pool, "11680", ym, items.map((i) =>
    parseTrade(item({ dealYear: ym.slice(0, 4), dealMonth: String(Number(ym.slice(4))), ...i }), "11680", ym)), options);

const get = async (handler: typeof detail, query = "", aptSeq = "A") => {
  const response = await handler(new Request(`http://test/?${query}`), { params: Promise.resolve({ aptSeq }) });
  return { status: response.status, body: await response.json() };
};
const find = async (q: string, extra = "") =>
  (await (await search(new Request(`http://test/?q=${encodeURIComponent(q)}${extra}`))).json()).complexes;

beforeAll(async () => {
  pool = await db.setup();
  vi.stubEnv("DATABASE_URL", db.url);
  // 한국 시간으로는 2024-06-15
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2024-06-14T16:00:00Z") });

  const a = { aptSeq: "A", aptNm: "래미안 샘플", umdNm: "가상동" };
  await save("202306", [{ ...a, dealAmount: "50,000" }]); // 최근 12개월(2023-07~) 밖
  await save("202307", [{ ...a, dealDay: "1", dealAmount: "100,000" }]);
  await save("202406", [
    { ...a, dealDay: "10", dealAmount: "120,000", floor: "3" },
    { ...a, dealDay: "10", dealAmount: "120,000", floor: "3" },
    { ...a, dealDay: "11", dealAmount: "130,000" },
    { ...a, dealDay: "12", dealAmount: "999,000", cdealType: "O", cdealDay: "24.06.13" },
    { ...a, dealDay: "13", dealAmount: "70,000", excluUseAr: "59.9" },
    { ...a, dealDay: "2", dealAmount: "300,000", excluUseAr: "120", cdealType: "O" },
    { aptSeq: "B", aptNm: "래미안샘플", umdNm: "다른동", jibun: "7" },
    { aptSeq: "C", aptNm: "100%_단지", umdNm: "가상동" },
    { aptSeq: "RANGE", dealDay: "9", dealAmount: "90,000" },
    { aptSeq: "RANGE", dealDay: "10", dealAmount: "120,000", floor: "3" },
    { aptSeq: "RANGE", dealDay: "10", dealAmount: "130,000", floor: "9" },
    { aptSeq: "RANGE", dealDay: "10", dealAmount: "150,000", cdealType: "O" },
    { aptSeq: "RANGE", dealDay: "11", dealAmount: "160,000", cdealType: "O" },
    { aptSeq: "RANGE", dealDay: "11", dealAmount: "80,000", excluUseAr: "59.9" },
  ]);
  await save("202405", [{ aptSeq: "GONE", aptNm: "사라진단지" }]);
  await save("202405", [], { allowEmpty: true });
});
afterAll(async () => {
  vi.useRealTimers();
  await getPool().end();
  vi.unstubAllEnvs();
  await db.teardown();
});

test("검색: 이름이 같은 단지를 법정동·주소와 함께 구분하고, 해제 건은 최근 거래로 쓰지 않는다", async () => {
  const result = await find("래미안샘플");
  expect(result.map((c: { aptSeq: string }) => c.aptSeq).sort()).toEqual(["A", "B"]);
  expect(result.find((c: { aptSeq: string }) => c.aptSeq === "A")).toMatchObject({
    umdName: "가상동", jibun: "12-3", roadAddress: "샘플로 10-2",
    latestDeal: { dealDate: "2024-06-13", areaM2: 59.9, amountManwon: 70000, floor: 7 },
  });
});

test.each([
  ["다른동 래미안", ["B"]],
  ["래미안 다른동", ["B"]],
  ["100%", ["C"]],
  ["%%", []],
  ["__", []],
  ["사라진단지", []],
])("검색: %s", async (q, expected) => {
  expect((await find(q)).map((c: { aptSeq: string }) => c.aptSeq)).toEqual(expected);
});

test("단지 상세: 전용면적별 유효 거래 수와 최근 실거래", async () => {
  const { body } = await get(detail);
  expect(body).toMatchObject({ aptSeq: "A", name: "래미안 샘플" });
  expect(body.areas).toEqual([
    { areaM2: 59.9, tradeCount: 1, latestDeal: { dealDate: "2024-06-13", areaM2: 59.9, amountManwon: 70000, floor: 7,
      dayCount: 1, minAmountManwon: 70000, maxAmountManwon: 70000 } },
    { areaM2: 84.97, tradeCount: 5, latestDeal: { dealDate: "2024-06-11", areaM2: 84.97, amountManwon: 130000, floor: 7,
      dayCount: 1, minAmountManwon: 130000, maxAmountManwon: 130000 } },
    { areaM2: 120, tradeCount: 0, latestDeal: null },
  ]);
});

test("단지 상세: 같은 전용면적의 최근 유효 계약일에 12억과 13억이 각각 한 건이다", async () => {
  const { body } = await get(detail, "", "RANGE");
  expect(body.areas).toMatchObject([
    { areaM2: 59.9, latestDeal: { dealDate: "2024-06-11", dayCount: 1, minAmountManwon: 80000, maxAmountManwon: 80000 } },
    { areaM2: 84.97, latestDeal: { dealDate: "2024-06-10", dayCount: 2, minAmountManwon: 120000, maxAmountManwon: 130000 } },
  ]);
});

test("거래 내역: 해제 건을 포함해 최신순으로 나누어 준다", async () => {
  const first = (await get(trades, "area=84.97&limit=2")).body;
  expect(first).toMatchObject({ page: 1, limit: 2, totalCount: 6 });
  expect(first.trades).toMatchObject([
    { dealDate: "2024-06-12", isCancelled: true, cancelledOn: "2024-06-13" },
    { dealDate: "2024-06-11", isCancelled: false },
  ]);
  const second = (await get(trades, "area=84.97&limit=2&page=2")).body;
  expect(second.trades.map((t: { dealDate: string }) => t.dealDate)).toEqual(["2024-06-10", "2024-06-10"]);
  expect((await get(trades)).body.totalCount).toBe(8);
});

test("추이: 해제 건을 뺀 개별 거래와 최근 12개월 중위값·표본 수", async () => {
  const { body } = await get(trend, "area=84.97&months=13");
  expect(body.points.map((p: { amountManwon: number }) => p.amountManwon)).toEqual([50000, 100000, 120000, 120000, 130000]);
  expect(body).toMatchObject({ areaM2: 84.97, from: "2023-06-01", to: "2024-06-15" });
  expect(body.recent).toEqual({ months: 12, from: "2023-07-01", to: "2024-06-15", tradeCount: 4, medianManwon: 120000 });
  expect(body.missingMonths).toEqual([
    "202308", "202309", "202310", "202311", "202312", "202401", "202402", "202403", "202404",
  ]);
});

test("추이: 표본이 없으면 중위값은 null", async () => {
  expect((await get(trend, "area=120")).body).toMatchObject({ points: [], recent: { tradeCount: 0, medianManwon: null } });
});

test("수집 범위", async () => {
  expect(await getCoverage(pool)).toMatchObject([{ sggCd: "11680", from: "202306", to: "202406" }]);
});

test("상태 확인: 이틀 넘게 수집되지 않았거나 데이터가 없으면 503", async () => {
  const status = async (age: string) => {
    await pool.query("UPDATE collected_months SET collected_at = $1::timestamptz - $2::interval", [new Date(), age]);
    return (await health()).status;
  };
  expect(await status("47 hours")).toBe(200);
  expect(await status("49 hours")).toBe(503);
  const empty = createTestDb();
  await empty.setup();
  const original = getPool();
  const shared = globalThis as { appPool?: pg.Pool };
  try {
    shared.appPool = createPool(empty.url);
    expect((await health()).status).toBe(503);
    await shared.appPool.end();
    expect((await health()).status).toBe(503); // DB를 쓸 수 없음
  } finally {
    shared.appPool = original;
    await empty.teardown();
  }
});

test("없는 단지는 404, 잘못된 입력은 400", async () => {
  for (const handler of [detail, trades]) expect((await get(handler, "", "없음")).status).toBe(404);
  expect((await get(trend, "area=84.97", "없음")).status).toBe(404);
  for (const query of ["limit=0", "limit=201", "page=-1", "page=x", "area=abc"]) {
    expect((await get(trades, query)).status, query).toBe(400);
  }
  for (const query of ["", "area=84.97&months=121"]) expect((await get(trend, query)).status, query).toBe(400);
  for (const query of ["", "q=a", `q=${"a".repeat(51)}`]) {
    expect((await search(new Request(`http://test/?${query}`))).status, query).toBe(400);
  }
});
