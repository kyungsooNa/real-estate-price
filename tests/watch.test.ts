import type pg from "pg";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { GET } from "../app/api/watch/route";
import { diffTrades, type TradeSnapshot } from "../src/collector/diff";
import { replaceMonth } from "../src/collector/store";
import { getPool } from "../src/db";
import { parseTrade, type RawItem } from "../src/molit/parse";
import { parseWatchlist, unseenEvents } from "../src/watchlist";
import { createTestDb } from "./db";
import { item } from "./helpers";

const trade = (overrides: Partial<TradeSnapshot> = {}): TradeSnapshot => ({
  aptSeq: "A", dealDate: "2024-01-05", areaM2: "84.97", amountManwon: 100, floor: 7, isCancelled: false, ...overrides,
});
const types = (before: TradeSnapshot[], after: TradeSnapshot[]) => diffTrades(before, after).map((e) => `${e.type}:${e.amountManwon}`).sort();

test("변경 비교", () => {
  const cancelled = trade({ isCancelled: true });
  expect(types([trade({ areaM2: "84.9700" })], [trade()])).toEqual([]); // DB와 API의 소수점 표기 차이
  expect(types([], [trade(), trade()])).toEqual(["new:100", "new:100"]);
  expect(types([trade()], [trade(), trade()])).toEqual(["new:100"]); // 내용이 같은 별개 거래
  expect(types([trade(), trade()], [trade(), cancelled])).toEqual(["cancelled:100"]);
  expect(types([], [cancelled])).toEqual([]); // 알린 적 없는 거래의 해제
  expect(types([cancelled], [trade()])).toEqual(["new:100"]); // 해제 취소
  expect(types([trade()], [trade({ amountManwon: 110 })])).toEqual(["new:110", "removed:100"]); // 금액 정정
  expect(types([trade()], [])).toEqual(["removed:100"]);
});

test("저장된 관심 목록에서 올바른 항목만 읽는다", () => {
  const ok = { aptSeq: "A", area: 84, seen: 3 };
  expect(parseWatchlist(JSON.stringify([ok, null, 1, { aptSeq: "B" }, { ...ok, area: "x" }, { ...ok, extra: 1 }]))).toEqual([ok]);
  // 묶기 전 면적으로 저장된 항목
  expect(parseWatchlist(JSON.stringify([{ ...ok, area: 84.9231, seen: 5 }, { ...ok, area: 84.9984, seen: 2 }]))).toEqual([{ ...ok, seen: 2 }]);
  for (const bad of [null, "{", "{}", "null"]) expect(parseWatchlist(bad)).toEqual([]);
});

const db = createTestDb();
let pool: pg.Pool;
beforeAll(async () => {
  pool = await db.setup();
  vi.stubEnv("DATABASE_URL", db.url);
});
afterAll(async () => {
  await getPool().end();
  vi.unstubAllEnvs();
  await db.teardown();
});

test("관심 단지의 해당 면적 소식만 최신순으로 준다", async () => {
  const save = (items: RawItem[]) => replaceMonth(pool, "11680", "202401", items.map((i) => parseTrade(item(i), "11680", "202401")));
  const get = async (...items: string[]) => {
    const response = await GET(new Request(`http://test/?${new URLSearchParams(items.map((i) => ["item", i]))}`));
    return response.json();
  };
  await save([{ aptSeq: "A", dealAmount: "100" }, { aptSeq: "B" }]);
  expect(await get("A:84.97")).toMatchObject({ cursor: 0, updates: [{ aptSeq: "A", area: 84, events: [] }] });

  await save([{ aptSeq: "A", dealAmount: "100", cdealType: "O" }, { aptSeq: "A", dealAmount: "200", excluUseAr: "84.5" }, { aptSeq: "A", excluUseAr: "59.9" }, { aptSeq: "B" }]);
  const { cursor, updates } = await get("A:84.97", "B:84.97", "NONE:84.97", "bad:item:x");
  expect(cursor).toBe(3);
  expect(updates.map((u: { aptSeq: string }) => u.aptSeq).sort()).toEqual(["A", "B"]);
  const a = updates.find((u: { aptSeq: string }) => u.aptSeq === "A");
  const unseen = (seen: number, area = 84) => unseenEvents({ aptSeq: "A", area, seen }, updates).length;
  expect([unseen(0), unseen(a.events[1].id), unseen(cursor), unseen(0, 59)]).toEqual([2, 1, 0, 0]);
  expect(a.latestDeal.amountManwon).toBe(200);
  expect(a.events.map((e: { type: string }) => e.type).sort()).toEqual(["cancelled", "new"]);
  expect(a.events[0].id).toBeGreaterThan(a.events[1].id);
  expect((await get()).updates).toEqual([]);
});
