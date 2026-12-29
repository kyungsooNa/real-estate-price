import Link from "next/link";
import { toAreaGroup } from "../src/area";
import { compareHref } from "../src/compare";
import { formatAmount, formatDate, formatFloor } from "../src/format";
import type { ComplexSearchResult } from "../src/queries";
import { placeName } from "../src/regions";
import { ComplexName } from "./complex-name";
import { LinkPending } from "./link-pending";

/** 단지와 거래 한 건을 보여주는 목록. 누르면 그 거래의 면적으로 상세 화면을 연다. */
export function ComplexList({ label, items, compareQuery }: { label: string; items: ComplexSearchResult[]; compareQuery?: string }) {
  return (
    <ul className={compareQuery ? "results home-results" : "results"} aria-label={label}>
      {items.map((c, i) => (
        <li key={i}>
          <Link href={`/complexes/${encodeURIComponent(c.aptSeq)}${c.latestDeal ? `?area=${toAreaGroup(c.latestDeal.areaM2)}` : ""}`}>
            <span>
              <strong><ComplexName name={c.name} /></strong>
              <span className="muted">
                {placeName(c)} {c.jibun}
                {c.buildYear && ` · ${c.buildYear}년`}
              </span>
            </span>
            <span className="price">
              {c.latestDeal ? (
                <>
                  <strong>{formatAmount(c.latestDeal.amountManwon)}</strong>
                  <span className="muted">
                    {c.latestDeal.areaM2}㎡ · {formatFloor(c.latestDeal.floor)}
                  </span>
                  <span className="muted">{formatDate(c.latestDeal.dealDate)}</span>
                </>
              ) : (
                <span className="muted">유효 거래 없음</span>
              )}
            </span>
            <LinkPending />
          </Link>
          {compareQuery && (
            <Link
              className="compare-start"
              aria-label={`${c.name} ${placeName(c)} 비교 시작`}
              href={compareHref([{ aptSeq: c.aptSeq, area: c.latestDeal ? toAreaGroup(c.latestDeal.areaM2) : null }], { q: compareQuery })}
            >
              비교 시작<LinkPending />
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}
