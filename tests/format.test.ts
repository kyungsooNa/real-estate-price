import { expect, test } from "vitest";
import { monthTicks, niceTicks } from "../src/chart-scale";
import { formatAmount, formatDong, formatLatestDayPrice, formatShortAmount } from "../src/format";
import { groupDistricts, matchRegions, placeName, regionName, regionsLabel } from "../src/regions";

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
  expect(regionsLabel(["41290"])).toBe("경기 과천시");
  expect(regionsLabel(["41135", "11680", "11380"])).toBe("서울 2개 구 · 경기 성남시 분당구");
  expect(regionsLabel(["41135", "11680", "41290"])).toBe("서울 강남구 · 경기 2개 시·군·구");
  expect(placeName({ sggCd: "41135", umdName: "정자동" })).toBe("성남시 분당구 정자동");
  expect([regionName("41"), regionName("41135"), regionName("99999")]).toEqual(["경기 전체", "경기 성남시 분당구", "99999"]);
});

test("시군구는 서울을 먼저, 시·도 안에서는 이름순으로 묶는다", () => {
  expect(groupDistricts(["41290", "11680", "41135", "11380", "11680"])).toEqual([
    { province: "11", label: "서울", districts: ["11680", "11380"] },
    { province: "41", label: "경기", districts: ["41290", "41135"] },
  ]);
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
  ["서울", ["11"]],
  ["경기도", ["41"]],
  ["강남구신사동", ["11680:신사동"]],
  ["성남시 분당구", ["41135"]],
  ["분당", ["41135"]],
  ["성남", ["41135", "41131"]],
  ["경기 분당 정자동", ["41135:정자동"]],
  ["성남 정자", []],
  ["과천", ["41290"]],
  ["와우리", ["41593:봉담읍 와우리"]],
  ["효행구 봉담읍 와우리", ["41593:봉담읍 와우리"]],
  ["중", []],
])("지역 이름 검색: %s", (query, expected) => {
  const neighborhoods = [["11140", "신당동"], ["11380", "신사동"], ["11380", "역촌동"], ["11680", "신사동"],
    ["41131", "신흥동"], ["41135", "정자동"], ["41290", "별양동"], ["41593", "봉담읍 와우리"]]
    .map(([sggCd, umdName]) => ({ sggCd: sggCd!, umdName: umdName! }));
  expect(matchRegions(query, neighborhoods).map((r) => r.region)).toEqual(expected);
});

test.each([["101", "101동"], ["A", "A동"], ["가", "가동"], ["가동", "가동"], ["101동", "101동"], ["제상가동", "제상가동"]])(
  "동 표기 %s", (value, expected) => expect(formatDong(value)).toBe(expected),
);
