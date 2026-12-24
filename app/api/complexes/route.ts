import { getPool } from "../../../src/db";
import { HttpError, intParam, isValidSearchQuery, respond } from "../../../src/http";
import { searchComplexes } from "../../../src/queries";

export function GET(request: Request) {
  return respond(async () => {
    const params = new URL(request.url).searchParams;
    const query = params.get("q")?.trim() ?? "";
    if (!isValidSearchQuery(query)) {
      throw new HttpError(400, "검색어 q는 2~50자여야 합니다.");
    }
    return { complexes: await searchComplexes(getPool(), query, intParam(params, "limit", 20, 50)) };
  });
}
