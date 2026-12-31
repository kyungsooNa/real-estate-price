import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { replaceMonth } from "../src/collector/store";
import { parseTrade, type RawItem } from "../src/molit/parse";
import { getRegionPrices } from "../src/region-price";
import { createTestDb } from "./db";
import { item } from "./helpers";

const db = createTestDb();
let pool: pg.Pool;
beforeAll(async () => { pool = await db.setup(); });
afterAll(() => db.teardown());
const NOW = new Date("2024-06-30T03:00:00Z");
const area = { min: 80, max: 90 };

test("면적대 안의 최근 12개월 유효 거래로 지역별 중위 거래가를 내고, 표본이 적으면 금액을 비운다", async () => {
  const save = (sggCd: string, ym: string, items: Partial<RawItem>[]) => replaceMonth(pool, sggCd, ym, items.map((i) =>
    parseTrade(item({ sggCd, dealYear: ym.slice(0, 4), dealMonth: String(Number(ym.slice(4))), ...i }), sggCd, ym)));
  const many = (count: number, dealAmount: string, rest: Partial<RawItem>) => Array.from({ length: count }, () => ({ dealAmount, ...rest }));
  const gangnam = { aptSeq: "11680-1", umdNm: "가동" };
  await save("11680", "202406", [
    ...many(6, "100,000", gangnam), ...many(6, "200,000", gangnam),
    ...many(9, "900,000", { aptSeq: "11680-2", umdNm: "나동" }),
    ...many(20, "10,000", { ...gangnam, excluUseAr: "59.9" }), ...many(20, "10,000", { ...gangnam, cdealType: "O" }),
  ]);
  await save("11680", "202306", many(20, "10,000", gangnam)); // 12개월 밖
  await save("11710", "202307", many(10, "300,000", { aptSeq: "11710-1", umdNm: "다동" }));

  expect(await getRegionPrices(pool, "11", area, NOW)).toEqual({
    total: { key: null, tradeCount: 31, medianManwon: 300000 },
    rows: [{ key: "11710", tradeCount: 10, medianManwon: 300000 }, { key: "11680", tradeCount: 21, medianManwon: 200000 }],
  });
  expect((await getRegionPrices(pool, "11680", area, NOW)).rows).toEqual([
    { key: "가동", tradeCount: 12, medianManwon: 150000 }, { key: "나동", tradeCount: 9, medianManwon: null },
  ]);
  expect(await getRegionPrices(pool, "41", area, NOW)).toEqual({ total: { key: null, tradeCount: 0, medianManwon: null }, rows: [] });
});
