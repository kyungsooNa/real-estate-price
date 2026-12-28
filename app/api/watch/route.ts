import { parseItems } from "../../../src/compare";
import { getPool } from "../../../src/db";
import { HttpError, respond } from "../../../src/http";
import { getEventCursor, getWatchUpdates } from "../../../src/queries";
import { MAX_WATCH } from "../../../src/watchlist";

export function GET(request: Request) {
  return respond(async () => {
    const params = new URL(request.url).searchParams;
    const items = parseItems(params.getAll("item"), MAX_WATCH).flatMap(({ aptSeq, area }) =>
      area === null ? [] : [{ aptSeq, area, seen: readCursor(params.get(`seen.${aptSeq}:${area}`)) ?? 0 }],
    );
    const before = readCursor(params.get("before"));
    const snapshot = readCursor(params.get("cursor"));
    const cursor = Math.min(snapshot ?? Infinity, await getEventCursor(getPool()));
    return { cursor, updates: await getWatchUpdates(getPool(), items, cursor, before) };
  });
}

function readCursor(value: string | null): number | null {
  if (value === null) return null;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new HttpError(400, "잘못된 소식 번호입니다.");
  return Number(value);
}
