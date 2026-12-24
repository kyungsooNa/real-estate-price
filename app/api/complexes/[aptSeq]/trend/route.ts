import { requireComplex } from "../../../../../src/complex-request";
import { getPool } from "../../../../../src/db";
import { areaParam, HttpError, intParam, respond } from "../../../../../src/http";
import { getTrend } from "../../../../../src/queries";

export function GET(request: Request, { params }: { params: Promise<{ aptSeq: string }> }) {
  return respond(async () => {
    const search = new URL(request.url).searchParams;
    const area = areaParam(search);
    if (area === null) throw new HttpError(400, "area가 필요합니다. 면적이 다른 거래는 한 추이로 섞지 않습니다.");
    const months = intParam(search, "months", 36, 120);
    const { aptSeq } = await requireComplex((await params).aptSeq);
    return getTrend(getPool(), aptSeq, { area, months });
  });
}
