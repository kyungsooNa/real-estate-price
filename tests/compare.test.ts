import { expect, test } from "vitest";
import { compareCautions, compareHref, comparePeriodStats, parseItems, pickArea } from "../src/compare";
import { formatElapsed } from "../src/format";

const area = (areaM2: number, tradeCount: number) => ({ areaM2, tradeCount, latestDeal: null });
const entry = (areaM2: number, dealDate: string | null) => ({
  areaM2, latestDeal: dealDate ? { dealDate, areaM2, amountManwon: 1, floor: 1 } : null,
});

test.each([
  [12, 0, null, "12개월 중 0개월 수집", "자료 없음", "자료 없음"],
  [4, 0, null, "12개월 중 8개월 수집", "수집분 0건", "–"],
  [4, 2, 125000, "12개월 중 8개월 수집", "수집분 2건", "수집분 12억 5,000만원"],
  [0, 0, null, "12개월 중 12개월 수집", "0건", "–"],
  [0, 2, 125000, "12개월 중 12개월 수집", "2건", "12억 5,000만원"],
] as const)("비교표: 미수집 %i개월, 유효 거래 %i건", (missing, tradeCount, medianManwon, coverage, trades, median) => {
  expect(comparePeriodStats({ months: 12, tradeCount, medianManwon }, missing)).toEqual({ coverage, trades, median });
});

test("비교 목록을 주소와 주고받고, 잘못된 값·중복·초과분은 버린다", () => {
  const items = [{ aptSeq: "11680-1", area: 84.97 }, { aptSeq: "no-seq-0a", area: null }];
  expect(parseItems(new URL(compareHref(items), "http://x").searchParams.getAll("item"))).toEqual(items);
  expect(parseItems(["a:84.97", "a:84.97", "b:x", "c\0", "", "d", "e", "f"]).map((i) => i.aptSeq)).toEqual(["a", "d", "e"]);
  expect(parseItems(undefined)).toEqual([]);
});

test("면적은 정확히 같은 것, 거래가 있는 비슷한 것, 거래가 많은 것 순으로 고른다", () => {
  const areas = [area(59.9, 9), area(84.5, 0), area(84.9, 3), area(114, 1)];
  expect(pickArea(areas, 84.5)?.areaM2).toBe(84.5);
  expect(pickArea(areas, 84.6)?.areaM2).toBe(84.9);
  expect(pickArea(areas, null)?.areaM2).toBe(59.9);
  expect(pickArea([area(84, 0)], 59)?.areaM2).toBe(84);
  expect(pickArea([], 84)).toBeUndefined();
});

test("거래 시점이나 면적이 크게 다르면 알린다", () => {
  expect(compareCautions([entry(84.9, "2026-12-01"), entry(84.5, "2026-02-01")])).toEqual([
    expect.stringContaining("약 10개월 차이"),
  ]);
  expect(compareCautions([entry(84.9, "2026-12-01"), entry(59.9, "2026-11-01")])).toEqual([
    expect.stringContaining("전용면적이 서로 달라"),
  ]);
  expect(compareCautions([entry(84.9, "2026-12-01"), entry(84.5, null)])).toEqual([]);
  expect(compareCautions([])).toEqual([]);
});

test.each([
  ["2026-12-25", "오늘"], ["2026-12-13", "12일 전"], ["2026-11-26", "29일 전"], ["2026-11-25", "1개월 전"],
  ["2026-02-10", "10개월 전"], ["2025-12-25", "1년 전"], ["2025-10-01", "1년 2개월 전"],
])("경과 시간 %s → %s", (date, expected) => {
  expect(formatElapsed(date, new Date("2026-12-24T15:30:00Z"))).toBe(expected); // 한국 시간 12월 25일
});
