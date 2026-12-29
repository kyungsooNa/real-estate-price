import Link from "next/link";
import { formatAmount, formatDate, formatElapsed, formatFloor } from "../../src/format";
import type { FoundArea } from "../../src/queries";
import { placeName } from "../../src/regions";
import { ComplexName } from "../complex-name";
import { LinkPending } from "../link-pending";

export interface Budget {
  minAmount: number | null;
  maxAmount: number | null;
}

/** 조건 검색 결과 한 줄. 목록과 지도가 같은 내용을 보여준다. */
export function FoundItem({ result: r, budget: { minAmount, maxAmount } }: { result: FoundArea; budget: Budget }) {
  const latest = r.latestDeal.amountManwon;
  const outside =
    maxAmount !== null && latest > maxAmount ? "초과" : minAmount !== null && latest < minAmount ? "미만" : null;
  return (
    <li data-apt={r.aptSeq}>
      <Link href={`/complexes/${encodeURIComponent(r.aptSeq)}?area=${r.area}`}>
        <span>
          <strong><ComplexName name={r.name} /></strong>
          <span className="muted">
            {placeName(r)} {r.jibun}{r.buildYear && ` · ${r.buildYear}년`}
          </span>
          <span className="muted">
            {r.matchedCount === r.tradeCount ? `기간 내 거래 ${r.tradeCount}건` : `기간 내 ${r.tradeCount}건 중 ${r.matchedCount}건 충족`}
          </span>
          {outside && (
            <span className="changed">
              <span className="badge">예산 {outside}</span> 최근 거래는 {formatAmount(latest)} ({formatDate(r.latestDeal.dealDate)})
            </span>
          )}
        </span>
        <span className="price">
          <strong>{formatAmount(r.deal.amountManwon)}</strong>
          <span className="muted">{r.deal.areaM2}㎡ · {formatFloor(r.deal.floor)}</span>
          <span className="muted">{formatDate(r.deal.dealDate)} ({formatElapsed(r.deal.dealDate)})</span>
        </span>
        <LinkPending />
      </Link>
    </li>
  );
}
