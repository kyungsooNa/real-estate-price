import { parseItems } from "../../../src/compare";
import { getPool } from "../../../src/db";
import { respond } from "../../../src/http";
import { getEventCursor, getWatchUpdates } from "../../../src/queries";
import { MAX_WATCH } from "../../../src/watchlist";

export function GET(request: Request) {
  return respond(async () => {
    const items = parseItems(new URL(request.url).searchParams.getAll("item"), MAX_WATCH).flatMap(({ aptSeq, area }) =>
      area === null ? [] : [{ aptSeq, area }],
    );
    // 커서를 먼저 읽는다. 그 뒤에 생긴 변경은 다음에도 새 소식으로 남는다.
    const cursor = await getEventCursor(getPool());
    return { cursor, updates: await getWatchUpdates(getPool(), items) };
  });
}
