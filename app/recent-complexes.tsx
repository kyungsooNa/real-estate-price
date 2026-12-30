"use client";

import Link from "next/link";
import { useEffect, useMemo } from "react";
import { formatAreaGroup } from "../src/area";
import { addRecent, parseRecent, type RecentComplex } from "../src/recent";
import { browserStore } from "./browser-store";
import { ComplexName } from "./complex-name";
import { LinkPending } from "./link-pending";

const store = browserStore("recent-complexes");

/** 상세 화면에 두면 본 단지로 기록한다. 저장이 막힌 브라우저에서는 아무 일도 하지 않는다. */
export function RecordRecent({ aptSeq, area, name, place }: RecentComplex) {
  useEffect(() => {
    store.write(JSON.stringify(addRecent(parseRecent(store.read()), { aptSeq, area, name, place })));
  }, [aptSeq, area, name, place]);
  return null;
}

export function RecentComplexes() {
  const json = store.useValue() ?? null;
  const items = useMemo(() => parseRecent(json), [json]);
  if (items.length === 0) return null;

  return (
    <section style={{ marginTop: 32 }}>
      <div className="section-head">
        <h2>최근 본 단지</h2>
        <button type="button" className="button" aria-label="최근 본 단지 기록 지우기" onClick={() => store.write(null)}>지우기</button>
      </div>
      <p className="muted">이 브라우저에만 저장됩니다.</p>
      <ul className="recent">
        {items.map((r) => (
          <li key={r.aptSeq}>
            <Link href={`/complexes/${encodeURIComponent(r.aptSeq)}?area=${r.area}`}>
              <strong><ComplexName name={r.name} /></strong>
              <span className="muted">{r.place} · <span className="nowrap">{formatAreaGroup(r.area)}</span></span>
              <LinkPending />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
