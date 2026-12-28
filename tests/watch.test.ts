import type pg from "pg";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { GET } from "../app/api/watch/route";
import { diffTrades, type TradeSnapshot } from "../src/collector/diff";
import { replaceMonth } from "../src/collector/store";
import { getPool } from "../src/db";
import { parseTrade, type RawItem } from "../src/molit/parse";
import { parseWatchlist, watchParams } from "../src/watchlist";
import type { WatchUpdate } from "../src/queries";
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
  const ok = { aptSeq: "A", area: 84.97, seen: 3 };
  expect(parseWatchlist(JSON.stringify([ok, null, 1, { aptSeq: "B" }, { ...ok, area: "x" }, { ...ok, extra: 1 }]))).toEqual([ok, ok]);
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
  expect(await get("A:84.97")).toMatchObject({ cursor: 0, updates: [{ aptSeq: "A", areaM2: 84.97, events: [] }] });

  await save([{ aptSeq: "A", dealAmount: "100", cdealType: "O" }, { aptSeq: "A", dealAmount: "200" }, { aptSeq: "A", excluUseAr: "59.9" }, { aptSeq: "B" }]);
  const { cursor, updates } = await get("A:84.97", "B:84.97", "NONE:84.97", "bad:item:x");
  expect(cursor).toBe(3);
  expect(updates.map((u: { aptSeq: string }) => u.aptSeq).sort()).toEqual(["A", "B"]);
  const a = updates.find((u: { aptSeq: string }) => u.aptSeq === "A");
  expect(a.latestDeal.amountManwon).toBe(200);
  expect(a.events.map((e: { type: string }) => e.type).sort()).toEqual(["cancelled", "new"]);
  expect(a.events[0].id).toBeGreaterThan(a.events[1].id);
  expect((await get()).updates).toEqual([]);
});

test("미확인 51건을 50+1건으로 열고 읽음 처리해도 조회 중 추가된 소식은 남는다", async () => {
  const aptSeq = "WATCH-51";
  const area = 84.97;
  await pool.query(`INSERT INTO complexes (apt_seq, sgg_cd, umd_nm, name, latest_deal_ym)
    VALUES ($1, '11680', '샘플동', '테스트단지', '202401')`, [aptSeq]);
  const insert = async (count: number, size = area) => {
    const result = await pool.query<{ id: number }>(
      `INSERT INTO trade_events (apt_seq, area_m2, type, deal_date, amount_manwon)
       SELECT $1, $2, 'new', DATE '2024-01-05', n FROM generate_series(1, $3::int) n RETURNING id::float8`,
      [aptSeq, size, count],
    );
    return result.rows.map((row) => row.id).sort((a, b) => b - a);
  };
  const read = async (seen: number, paging: Record<string, string> = {}) => {
    const params = watchParams([{ aptSeq, area, seen }]);
    for (const [key, value] of Object.entries(paging)) params.set(key, value);
    const response = await GET(new Request(`http://test/api/watch?${params}`));
    expect(response.status).toBe(200);
    const { cursor, updates }: { cursor: number; updates: WatchUpdate[] } = await response.json();
    return { cursor, update: updates[0]! };
  };

  const [seen] = await insert(1);
  const expected = await insert(51);
  await insert(1, 59);
  const first = await read(seen!);
  expect(first.update.unreadCount).toBe(51);
  expect(first.update.events.map((e) => e.id)).toEqual(expected.slice(0, 50));

  const [newId] = await insert(1);
  const second = await read(seen!, { cursor: String(first.cursor), before: String(first.update.events[49]!.id) });
  expect(second.cursor).toBe(first.cursor);
  expect(second.update.unreadCount).toBe(51);
  expect(second.update.events.map((e) => e.id)).toEqual(expected.slice(50));

  const remaining = await read(first.cursor);
  expect(remaining.update.unreadCount).toBe(1);
  expect(remaining.update.events.map((e) => e.id)).toEqual([newId]);
  expect((await read(remaining.cursor)).update).toMatchObject({ unreadCount: 0, events: [] });
});
