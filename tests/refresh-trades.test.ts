import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { refreshTrades } from "../scripts/refresh-trades";

const startDb = "node --env-file-if-exists=.env scripts/start-local-db.mjs";
const migrate = "npm run -s db:migrate";
const collect = "npm run -s collect -- --collected --months 3 --older 100";
const parcels = "npm run -s parcels -- --incremental";

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

test("로컬 DB를 준비하고 최근 3개월 수집을 마친 뒤 지도 좌표를 갱신한다", () => {
  const run = vi.fn(() => true);
  expect(refreshTrades(3, run)).toBe(true);
  expect(run.mock.calls).toEqual([[startDb], [migrate], [collect], [parcels]]);
});

test("일부 수집이 실패해도 저장된 거래로 좌표를 갱신하고 실패를 알린다", () => {
  const run = vi.fn((command: string) => command !== collect);
  expect(refreshTrades(3, run)).toBe(false);
  expect(run.mock.calls).toEqual([[startDb], [migrate], [collect], [parcels]]);
});

test("로컬 DB 시작에 실패하면 마이그레이션이나 수집을 하지 않는다", () => {
  const run = vi.fn(() => false);
  expect(refreshTrades(3, run)).toBe(false);
  expect(run.mock.calls).toEqual([[startDb]]);
});

test("DB 마이그레이션에 실패하면 수집을 시작하지 않는다", () => {
  const run = vi.fn((command: string) => command !== migrate);
  expect(refreshTrades(3, run)).toBe(false);
  expect(run.mock.calls).toEqual([[startDb], [migrate]]);
});

test("수집이 성공해도 지도 좌표 갱신이 실패하면 작업 실패를 알린다", () => {
  const run = vi.fn((command: string) => command !== parcels);
  expect(refreshTrades(3, run)).toBe(false);
  expect(run.mock.calls).toEqual([[startDb], [migrate], [collect], [parcels]]);
});

test("윈도우 메뉴에서는 연속지적도 파일이 없으면 좌표 갱신을 건너뛸 수 있다", () => {
  const run = vi.fn(() => true);
  expect(refreshTrades(36, run, true)).toBe(true);
  expect(run.mock.calls).toEqual([[startDb], [migrate], ["npm run -s collect -- --collected --months 36"], [parcels + " --if-present"]]);
});

test("경기 최초 적재는 경기만 수집한다", () => {
  const run = vi.fn(() => true);
  expect(refreshTrades(36, run, false, "gyeonggi")).toBe(true);
  expect(run.mock.calls).toContainEqual(["npm run -s collect -- --gyeonggi --months 36"]);
});
