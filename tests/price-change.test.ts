import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { replaceMonth } from "../src/collector/store";
import { parseTrade, type RawItem } from "../src/molit/parse";
import { changePeriod, formatChange, getMissingMonths, getPairChanges, groupChanges, summarizeChanges } from "../src/price-change";
import { getMonthlyVolume } from "../src/volume";
import { createTestDb } from "./db";
import { item } from "./helpers";

const db = createTestDb();
let pool: pg.Pool;
beforeAll(async () => { pool = await db.setup(); });
afterAll(() => db.teardown());
const NOW = new Date("2024-06-30T03:00:00Z");
const rows = (changes: number[]) => changes.map((change) => ({ change, tradeCount: 1, sggCd: "11680", umdName: "가동" }));

test("비교 기간은 한국 시간 오늘까지이고 겹치지 않는다", () => {
  expect(changePeriod(1, new Date("2024-06-30T16:00:00Z"))).toEqual({ baseFrom: "2024-04-02", from: "2024-06-25", to: "2024-07-01" });
});

test("표본이 적으면 수치를 내지 않고, 방향이 섞이면 뚜렷하다고 하지 않는다", () => {
  expect(summarizeChanges(rows(Array(9).fill(0.1)))).toMatchObject({ pairs: 9, change: null, clear: false });
  expect(summarizeChanges(rows(Array(10).fill(0.1)))).toMatchObject({ change: 0.1, clear: true });
  expect(summarizeChanges(rows(Array(10).fill(-0.1)))).toMatchObject({ change: -0.1, clear: true });
  const mixed = summarizeChanges(rows([-0.05, -0.04, -0.03, -0.02, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06]));
  expect(mixed.change).toBeCloseTo(0.015);
  expect(mixed.clear).toBe(false);
});

test("오른 곳, 오차 범위 안, 내린 곳, 표본 부족 순으로 놓는다", () => {
  const of = (umdName: string, count: number, change: number) => rows(Array(count).fill(change)).map((r) => ({ ...r, umdName }));
  const groups = groupChanges([...of("부족", 9, 0.5), ...of("내림", 10, -0.01), ...of("오름", 10, 0.02),
    ...of("나보합", 5, 0.3), ...of("나보합", 5, -0.1), ...of("가보합", 5, 0.1), ...of("가보합", 5, -0.1)], (r) => r.umdName);
  expect(groups.map((g) => g.key)).toEqual(["오름", "가보합", "나보합", "내림", "부족"]);
});

test.each([[0.0123, "+1.2%"], [-0.0251, "−2.5%"], [0.0004, "0.0%"], [-0.0004, "0.0%"]])("변동률 %d", (value, expected) => {
  expect(formatChange(value)).toBe(expected);
});

test("두 기간에 모두 거래된 같은 단지·면적만 비교하고 해제 거래는 뺀다", async () => {
  const save = (month: string, items: Partial<RawItem>[]) => replaceMonth(pool, "11680", `2024${month}`,
    items.map((i) => parseTrade(item({ dealYear: "2024", dealMonth: String(Number(month)), ...i }), "11680", `2024${month}`)));
  await save("05", [
    { aptSeq: "A", dealDay: "1", excluUseAr: "84.9", dealAmount: "100,000" },
    { aptSeq: "A", dealDay: "2", excluUseAr: "84.1", dealAmount: "120,000" },
    { aptSeq: "A", dealDay: "2", excluUseAr: "59.9", dealAmount: "70,000" },
    { aptSeq: "OLD", dealDay: "3", dealAmount: "90,000" },
  ]);
  await save("06", [
    { aptSeq: "A", dealDay: "28", excluUseAr: "84.9", dealAmount: "121,000" },
    { aptSeq: "A", dealDay: "29", excluUseAr: "84.9", dealAmount: "500,000", cdealType: "O" },
    { aptSeq: "NEW", dealDay: "28", dealAmount: "300,000" },
  ]);
  const period = changePeriod(1, NOW);
  const pairs = await getPairChanges(pool, "11", period);
  expect(pairs).toHaveLength(1);
  expect(pairs[0]).toMatchObject({ sggCd: "11680", tradeCount: 1 });
  expect(pairs[0]!.change).toBeCloseTo(0.1); // 11억 → 12억 1,000만원
  expect(await getPairChanges(pool, "41", period)).toEqual([]);
  expect(await getMissingMonths(pool, "11680", period)).toEqual(["202404"]);
});

test("월별 거래량은 해제를 빼고, 신고 기한이 남은 달과 수집하지 않은 달을 구분한다", async () => {
  const volumes = await getMonthlyVolume(pool, "11", undefined, NOW);
  expect(volumes).toHaveLength(12);
  expect(volumes.slice(-3)).toEqual([
    { month: "202404", tradeCount: 0, state: "missing" },
    { month: "202405", tradeCount: 4, state: "open" }, // 5월 31일 계약은 6월 30일까지 신고할 수 있다
    { month: "202406", tradeCount: 2, state: "open" },
  ]);
  const nextDay = await getMonthlyVolume(pool, "11680", undefined, new Date("2024-06-30T15:00:00Z")); // 한국 시간 7월 1일
  expect(nextDay.at(-3)).toEqual({ month: "202405", tradeCount: 4, state: "complete" });
});

test("전용면적 구간으로 좁힌다", async () => {
  const period = changePeriod(1, NOW);
  expect(await getPairChanges(pool, "11", period, { min: 80, max: 90 })).toHaveLength(1);
  expect(await getPairChanges(pool, "11", period, { min: 50, max: 70 })).toEqual([]);
  expect((await getMonthlyVolume(pool, "11", { min: 50, max: 70 }, NOW)).at(-2)).toMatchObject({ month: "202405", tradeCount: 1 });
});
