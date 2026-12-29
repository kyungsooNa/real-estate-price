import { expect, test } from "vitest";
import { monthTicks, niceTicks } from "../src/chart-scale";
import { formatAmount, formatLatestDayPrice, formatShortAmount } from "../src/format";
import { matchRegions, placeName, regionsLabel } from "../src/regions";

test.each([
  [2, 120000, 130000, "2건 · 12억~13억"],
  [2, 120000, 120000, "2건 · 12억"],
  [1, 120000, 120000, "12억원"],
  [3, 9500, 123200, "3건 · 9,500만원~12억 3,200만원"],
] as const)("최근 계약일 %i건, %i~%i만원", (dayCount, minAmountManwon, maxAmountManwon, expected) => {
  expect(formatLatestDayPrice({ dayCount, minAmountManwon, maxAmountManwon })).toBe(expected);
});

test.each([[9500, "9,500만원"], [10000, "1억원"], [115000, "11억 5,000만원"], [100050, "10억 50만원"]])(
  "금액 %i", (value, expected) => expect(formatAmount(value)).toBe(expected),
);

test.each([[100000, 130000], [115000, 115000], [100000, 100000], [98765, 98766], [1, 1], [50000, 1000000]])(
  "눈금은 %i~%i을 덮고 간격이 일정하다",
  (min, max) => {
    const ticks = niceTicks(min, max);
    expect(ticks[0]).toBeLessThanOrEqual(min);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(max);
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    expect(ticks.length).toBeLessThanOrEqual(7);
    expect(new Set(ticks.slice(1).map((t, i) => t - ticks[i]!)).size).toBe(1);
  },
);

test("월 눈금은 너비에 맞춰 간격을 넓힌다", () => {
  expect(monthTicks("2023-07-01", "2024-06-15", 4)).toEqual(["2023-07-01", "2023-10-01", "2024-01-01", "2024-04-01"]);
  expect(monthTicks("2021-07-01", "2024-06-15", 4)).toEqual(["2022-01-01", "2023-01-01", "2024-01-01"]);
});

test.each([[9500, "9,500만"], [149500, "14.95억"], [150000, "15억"], [1234500, "123.45억"]])(
  "짧은 금액 %i", (value, expected) => expect(formatShortAmount(value)).toBe(expected),
);

test("같은 이름의 동은 구 이름으로 구분하고, 수집 지역은 한마디로 줄인다", () => {
  expect(placeName({ sggCd: "11680", umdName: "신사동" })).toBe("강남구 신사동");
  expect(placeName({ sggCd: "11380", umdName: "신사동" })).toBe("은평구 신사동");
  expect(placeName({ sggCd: "99999", umdName: "신사동" })).toBe("신사동");
  expect(regionsLabel(["11680"])).toBe("서울 강남구");
  expect(regionsLabel(["11680", "11380"])).toBe("서울 2개 구");
  expect(regionsLabel(["11680", "99999"])).toBe("2개 지역");
});

test.each([
  ["강남구", ["11680"]],
  ["강남", ["11680"]],
  ["서울 강남구", ["11680"]],
  ["신사동", ["11380:신사동", "11680:신사동"]],
  ["신사", ["11380:신사동", "11680:신사동"]],
  ["강남구 신사동", ["11680:신사동"]],
  ["서울시 은평 신사동", ["11380:신사동"]],
  ["강남구 역촌동", []],
  ["신사동 래미안", []],
  ["서울", []],
  ["중", []],
])("지역 이름 검색: %s", (query, expected) => {
  const neighborhoods = [["11140", "신당동"], ["11380", "신사동"], ["11380", "역촌동"], ["11680", "신사동"]]
    .map(([sggCd, umdName]) => ({ sggCd: sggCd!, umdName: umdName! }));
  expect(matchRegions(query, neighborhoods).map((r) => r.region)).toEqual(expected);
});
