"use client";

import Link from "next/link";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { formatAreaGroup } from "../src/area";
import { addRecent, parseRecent, type RecentComplex } from "../src/recent";
import { ComplexName } from "./complex-name";
import { LinkPending } from "./link-pending";

const KEY = "recent-complexes";
const CHANGED = "recent-complexes-changed"; // storage 이벤트는 다른 탭에만 온다

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(CHANGED, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(CHANGED, listener);
  };
}

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

/** 상세 화면에 두면 본 단지로 기록한다. 저장이 막힌 브라우저에서는 아무 일도 하지 않는다. */
export function RecordRecent({ aptSeq, area, name, place }: RecentComplex) {
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(addRecent(parseRecent(read()), { aptSeq, area, name, place })));
      window.dispatchEvent(new Event(CHANGED));
    } catch {}
  }, [aptSeq, area, name, place]);
  return null;
}

export function RecentComplexes() {
  const json = useSyncExternalStore(subscribe, read, () => "[]");
  const items = useMemo(() => parseRecent(json), [json]);
  if (items.length === 0) return null;

  function clear() {
    try {
      localStorage.removeItem(KEY);
      window.dispatchEvent(new Event(CHANGED));
    } catch {}
  }
  return (
    <section style={{ marginTop: 32 }}>
      <div className="section-head">
        <h2>최근 본 단지</h2>
        <button type="button" className="button" aria-label="최근 본 단지 기록 지우기" onClick={clear}>지우기</button>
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
