import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { replaceMonth } from "../src/collector/store";
import { AREA_BANDS, parseFind, findLabel, parseLastFind } from "../src/find";
import { parseTrade, type RawItem } from "../src/molit/parse";
import { clusterByScreen } from "../src/map-cluster";
import { findTrades, getLocations, hasLocations, listNeighborhoods, type TradeFilter } from "../src/queries";
import { createTestDb } from "./db";
import { item } from "./helpers";

const db = createTestDb();
let pool: pg.Pool;
const now = new Date("2024-06-14T16:00:00Z"); // 한국 시간 2024-06-15

const save = (ym: string, items: RawItem[]) =>
  replaceMonth(pool, "11680", ym, items.map((i) =>
    parseTrade(item({ dealYear: ym.slice(0, 4), dealMonth: String(Number(ym.slice(4))), ...i }), "11680", ym)));

const find = async (filter: Partial<TradeFilter> = {}, page = 1, limit = 10) => {
  const { results, ...rest } = await findTrades(pool, {
    sggCd: null, umdName: null, minArea: 80, maxArea: 90, minAmount: null, maxAmount: 150_000, months: 3, sort: "recent", ...filter,
  }, { page, limit, now });
  return { ...rest, results, ids: results.map((r) => `${r.aptSeq}:${r.area}`) };
};

beforeAll(async () => {
  pool = await db.setup();
  await save("202403", [{ aptSeq: "OLD", dealAmount: "100,000" }]); // 최근 3개월(4~6월) 밖
  await save("202404", [
    { aptSeq: "UP", dealDay: "3", dealAmount: "140,000" },
    { aptSeq: "UP", dealDay: "4", dealAmount: "150,000" },
    { aptSeq: "CHEAP", dealAmount: "90,000", umdNm: "다른동" },
    { aptSeq: "CANCELLED", dealAmount: "90,000", cdealType: "O" },
    { aptSeq: "EDGE", dealAmount: "90,000", excluUseAr: "90" },
  ]);
  await save("202406", [
    { aptSeq: "UP", dealAmount: "180,000" },
    { aptSeq: "IN", dealAmount: "149,000" },
    { aptSeq: "IN", dealAmount: "120,000", excluUseAr: "80" },
    { aptSeq: "OVER", dealAmount: "150,001" },
  ]);
});
afterAll(() => db.teardown());

test("기간·면적·예산에 맞는 거래를 단지와 면적별로 찾고 해제 건은 뺀다", async () => {
  const { ids, totalCount } = await find();
  expect(ids).toEqual(["IN:80", "IN:84", "CHEAP:84", "UP:84"]);
  expect(totalCount).toBe(4);
});

test("소수점만 다른 면적은 한 결과로 합친다", async () => {
  await save("202405", [{ aptSeq: "MIX", excluUseAr: "84.92", dealDay: "1", dealAmount: "100,000" }, { aptSeq: "MIX", excluUseAr: "84.99", dealDay: "2", dealAmount: "160,000" }]);
  const mix = (await find()).results.filter((r) => r.aptSeq === "MIX");
  expect(mix).toMatchObject([{ area: 84, deal: { areaM2: 84.92 }, matchedCount: 1, latestDeal: { areaM2: 84.99 }, tradeCount: 2 }]);
  await pool.query("DELETE FROM trades WHERE deal_ym = '202405'");
  await pool.query("DELETE FROM collected_months WHERE deal_ym = '202405'");
});

test("이후 예산을 벗어난 거래가 있으면 최근 거래로 함께 알려준다", async () => {
  const up = (await find()).results.find((r) => r.aptSeq === "UP")!;
  expect(up).toMatchObject({
    deal: { dealDate: "2024-04-04", amountManwon: 150000, areaM2: 84.97, floor: 7 }, matchedCount: 2,
    latestDeal: { dealDate: "2024-06-05", amountManwon: 180000 }, tradeCount: 3,
  });
});

test("지역, 최저 금액, 정렬, 기간, 페이지", async () => {
  expect((await find({ umdName: "다른동" })).ids).toEqual(["CHEAP:84"]);
  expect((await find({ sggCd: "11650" })).ids).toEqual([]);
  expect((await find({ sggCd: "11" })).ids).toEqual((await find({})).ids);
  expect((await find({ sggCd: "41" })).ids).toEqual([]);
  expect((await find({ minAmount: 130_000 })).ids.sort()).toEqual(["IN:84", "UP:84"]);
  expect((await find({ sort: "price" })).ids).toEqual(["CHEAP:84", "IN:80", "IN:84", "UP:84"]);
  expect((await find({ months: 6 })).ids).toContain("OLD:84");
  expect(await find({ sort: "price" }, 2, 3)).toMatchObject({ ids: ["UP:84"], totalCount: 4 });
});

test("수집하지 않은 달과 법정동 목록", async () => {
  expect((await find()).missingMonths).toEqual(["202405"]);
  expect((await listNeighborhoods(pool)).map((n) => n.umdName).sort()).toEqual(["가상동", "다른동"]);
});

test("조건 읽기", () => {
  expect(parseFind({})).toMatchObject({ submitted: false, form: { area: "84", months: "12" } });
  expect(parseFind({ region: "11680:대치동", area: "84", min: "", max: "12.55", months: "6" }).filter).toEqual({
    sggCd: "11680", umdName: "대치동", minArea: 80, maxArea: 90, minAmount: null, maxAmount: 125500, months: 6, sort: "recent",
  });
  expect(parseFind({ area: "", max: "15" }).filter).toMatchObject({ minArea: null, maxArea: null });
});

test.each([{ max: "abc" }, { max: "-1" }, { max: "1e2" }, { min: "16", max: "15" }, { area: "x" }, { months: "7" }, { region: "강남" }, { max: "1", sort: "x" }])(
  "잘못된 조건 %o", (params) => {
    const result = parseFind(params);
    expect(result.error).toBeTruthy();
    expect(result.filter).toBeUndefined();
  },
);

test("면적 구간은 빈틈없이 이어진다", () => {
  AREA_BANDS.slice(1).forEach((band, i) => expect(band.min).toBe(AREA_BANDS[i]!.max));
});

test("좌표는 요청한 순서로 주고, 저장 전이나 테이블이 없으면 지도를 쓰지 않는다", async () => {
  expect(await hasLocations(pool)).toBe(false);
  await pool.query("INSERT INTO complex_locations VALUES ('IN', '1', 127.1, 37.5), ('UP', '2', 127.2, 37.4)");
  expect(await hasLocations(pool)).toBe(true);
  expect(await getLocations(pool, ["UP", "CHEAP", "IN"])).toEqual([
    { aptSeq: "UP", lng: 127.2, lat: 37.4 }, { aptSeq: "IN", lng: 127.1, lat: 37.5 },
  ]);
  await pool.query("DROP TABLE complex_locations");
  expect(await hasLocations(pool)).toBe(false);
});

test("화면에서 겹치는 표지만 모은다", () => {
  const at = (x: number, y: number) => ({ x, y });
  const [a, b, c, d] = [at(0, 0), at(40, 10), at(40, 60), at(200, 0)];
  expect(clusterByScreen([a, b, c, d], (p) => p).map((g) => g.members)).toEqual([[a, b], [c], [d]]);
});

test("지난 조건은 지금도 올바를 때만 다시 쓴다", () => {
  const last = { query: "region=11680&area=84&min=&max=15&months=12&sort=recent", label: "서울 강남구 · 84㎡" };
  expect(parseLastFind(JSON.stringify(last))).toEqual(last);
  for (const broken of [null, "{", "[]", JSON.stringify({ query: 1, label: "" }), JSON.stringify({ ...last, query: "area=999" }), JSON.stringify({ ...last, query: "" })]) {
    expect(parseLastFind(broken)).toBeNull();
  }
});

test("조건을 한 줄로 적는다", () => {
  const label = (params: Record<string, string>) => findLabel(parseFind(params).form);
  expect(label({ region: "11680:신사동", area: "84", max: "15", sort: "price" })).toMatch(/^서울 강남구 신사동 · 84㎡.* · 15억 이하 · 최근 12개월 · 낮은 금액순$/);
  expect(label({ min: "5", max: "10" })).toMatch(/^전체 지역 · .* · 5억~10억 · /);
});
