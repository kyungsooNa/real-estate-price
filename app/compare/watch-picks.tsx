"use client";

import Link from "next/link";
import { formatAreaGroup } from "../../src/area";
import { compareHref, type CompareItem } from "../../src/compare";
import { ComplexName } from "../complex-name";
import { LinkPending } from "../link-pending";
import { useWatch } from "../watch/watch-provider";

/** 관심 단지 중 아직 비교에 없는 곳을 바로 추가하게 한다. 관심 단지가 없으면 자리를 차지하지 않는다. */
export function WatchPicks({ items }: { items: CompareItem[] }) {
  const { data, items: watched } = useWatch();
  const picks = (data?.updates ?? []).filter(
    (u) => watched?.some((w) => w.aptSeq === u.aptSeq && w.area === u.area) && !items.some((i) => i.aptSeq === u.aptSeq),
  );
  if (picks.length === 0) return null;
  return (
    <section style={{ marginTop: 24 }}>
      <h3>관심 단지에서 고르기</h3>
      <nav className="chips" aria-label="관심 단지에서 고르기" style={{ marginTop: 8 }}>
        {picks.map((u) => (
          <Link key={`${u.aptSeq}:${u.area}`} href={compareHref([...items, { aptSeq: u.aptSeq, area: u.area }])}>
            <ComplexName name={u.name} /> {formatAreaGroup(u.area)}<LinkPending />
          </Link>
        ))}
      </nav>
    </section>
  );
}
