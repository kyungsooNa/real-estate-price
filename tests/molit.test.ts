import { expect, test, vi } from "vitest";
import { recentMonths } from "../src/collector/months";
import { profileTrades } from "../src/collector/profile";
import { fetchMonth } from "../src/molit/client";
import { MolitApiError, parsePage, parseTrade } from "../src/molit/parse";
import { fakeApi, gatewayErrorXml, item, pageXml } from "./helpers";

const options = { serviceKey: "secret-key", pageSize: 2, retryDelays: [0, 0] };
const parse = (overrides = {}) => parseTrade(parsePage(pageXml([item(overrides)])).items[0]!, "11680", "202401");

test("거래 필드를 변환한다", () => {
  expect(parse()).toMatchObject({
    aptSeq: "11680-1", dealDate: "2024-01-05", areaM2: "84.97", amountManwon: 115000, floor: 7,
    roadAddress: "샘플로 10-2", aptDong: null, isCancelled: false, cancelledOn: null, registeredOn: null,
  });
});

test("해제 건과 등기일을 해석한다", () => {
  expect(parse({ cdealType: "O", cdealDay: "24.02.10", rgstDate: "24.03.02" })).toMatchObject({
    isCancelled: true, cancelledOn: "2024-02-10", registeredOn: "2024-03-02",
  });
  expect(parse({ cdealType: "O", cdealDay: "알 수 없음" })).toMatchObject({ isCancelled: true, cancelledOn: null });
});

test("일련번호가 없으면 주소와 이름으로 URL에 안전한 고정 ID를 만든다", () => {
  const id = parse({ aptSeq: " ", aptNm: "100%/별관" }).aptSeq;
  expect(id).toMatch(/^no-seq-[0-9a-f]{16}$/);
  expect(parse({ aptSeq: "", aptNm: "100%/별관", dealAmount: "1" }).aptSeq).toBe(id);
  expect(parse({ aptSeq: "", aptNm: "100%/별관", jibun: "9" }).aptSeq).not.toBe(id);
});

test.each([{ dealAmount: "비공개" }, { dealDay: "32" }, { dealMonth: "2" }, { sggCd: "11650" }, { excluUseAr: "" }])(
  "잘못된 거래 %o는 거부한다",
  (overrides) => expect(() => parse(overrides)).toThrow(),
);

test("모든 페이지를 받고, 내용이 같은 거래도 유지한다", async () => {
  const trades = await fetchMonth("11680", "202401", {
    ...options, fetch: fakeApi({ "202401": [item(), item(), item(), item(), item()] }),
  });
  expect(trades).toHaveLength(5);
});

test("0건인 달은 빈 목록이다", async () => {
  expect(await fetchMonth("11680", "202401", { ...options, fetch: fakeApi({}) })).toEqual([]);
});

test.each([
  ["빈 페이지", pageXml([], 2, 3)],
  ["전체 건수 변경", pageXml([item()], 2, 4)],
  ["같은 페이지 반복", pageXml([item(), item()], 1, 3)],
  ["초과 응답", pageXml([item(), item()], 2, 3)],
  ["XML이 아닌 응답", "<html><body>점검 중"],
])("페이지 검증: %s", async (_name, secondPage) => {
  const fetch = fakeApi({ "202401": [item(), item(), item()] }, (_m, p) => (p === 2 ? new Response(secondPage) : undefined));
  await expect(fetchMonth("11680", "202401", { ...options, fetch })).rejects.toThrow();
});

test("일시 오류만 재시도한다", async () => {
  let calls = 0;
  const flaky = fakeApi({ "202401": [item()] }, () => (++calls === 1 ? new Response("", { status: 503 }) : undefined));
  expect(await fetchMonth("11680", "202401", { ...options, fetch: flaky })).toHaveLength(1);

  const denied = vi.fn(async () => new Response(gatewayErrorXml("30", "SERVICE_KEY_IS_NOT_REGISTERED_ERROR")));
  await expect(fetchMonth("11680", "202401", { ...options, fetch: denied })).rejects.toThrow(MolitApiError);
  expect(denied).toHaveBeenCalledTimes(1);
});

test("HTTP 401은 API 오류로 처리하고, 인증키는 오류에 노출하지 않는다", async () => {
  const unauthorized = async () => new Response("SERVICE_KEY_IS_NULL", { status: 401 });
  await expect(fetchMonth("11680", "202401", { ...options, fetch: unauthorized })).rejects.toThrow("SERVICE_KEY_IS_NULL");

  const broken: typeof fetch = async (input) => { throw new Error(`failed ${input}`); };
  const error = await fetchMonth("11680", "202401", { ...options, fetch: broken }).catch((e: Error) => e);
  expect(String(error)).not.toContain("secret-key");
});

test("인코딩된 키를 이중 인코딩하지 않는다", async () => {
  const seen: string[] = [];
  const api = fakeApi({});
  const spy: typeof fetch = (input) => { seen.push(String(input)); return api(input); };
  await fetchMonth("11680", "202401", { ...options, serviceKey: "a%2Bb%3D%3D", fetch: spy });
  await fetchMonth("11680", "202401", { ...options, serviceKey: "a+b==", fetch: spy });
  expect(seen.every((url) => url.includes("serviceKey=a%2Bb%3D%3D&"))).toBe(true);
});

test("최근 월은 한국 시간 기준이다", () => {
  expect(recentMonths(3, new Date("2025-12-31T15:00:00Z"))).toEqual(["202601", "202512", "202511"]);
  expect(recentMonths(1, new Date("2025-12-31T14:59:59Z"))).toEqual(["202512"]);
});

test("응답 요약은 예상 밖 형식과 나뉜 면적을 드러낸다", () => {
  const report = profileTrades([
    parse(), parse(), parse({ excluUseAr: "84.93" }), parse({ aptSeq: " ", cdealType: "O", cdealDay: "2024/02/10" }),
  ]);
  expect(report).toContain("거래 4건, 단지 2곳, 해제 1건");
  expect(report).toContain("해석 못한 해제일 1건");
  expect(report).toContain("내용이 완전히 같은 거래 1건");
  expect(report).toContain("cdealDay 형식: (빈 값) ×3 | 9999/99/99 ×1");
  expect(report).toContain("샘플아파트: 84.93, 84.97");
  expect(profileTrades([])).toContain("거래 0건");
});
