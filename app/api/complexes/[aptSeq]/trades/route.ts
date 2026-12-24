import { requireComplex } from "../../../../../src/complex-request";
import { getPool } from "../../../../../src/db";
import { areaParam, intParam, respond } from "../../../../../src/http";
import { listTrades } from "../../../../../src/queries";

export function GET(request: Request, { params }: { params: Promise<{ aptSeq: string }> }) {
  return respond(async () => {
    const search = new URL(request.url).searchParams;
    const page = intParam(search, "page", 1, 100_000);
    const limit = intParam(search, "limit", 50, 200);
    const area = areaParam(search);
    const { aptSeq } = await requireComplex((await params).aptSeq);
    return { page, limit, ...(await listTrades(getPool(), aptSeq, { area, page, limit })) };
  });
}
