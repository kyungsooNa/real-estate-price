"use client";

import { useState, type KeyboardEvent } from "react";
import { niceTicks } from "../../src/chart-scale";
import { formatMonth } from "../../src/format";
import type { MonthlyVolume } from "../../src/volume";

const NOTES = { complete: "", open: "신고 진행 중", missing: "일부 미수집" };
const count = (n: number) => `${n.toLocaleString("ko-KR")}건`;

/** 계약월별 거래량 막대. 값은 막대를 가리키거나 표를 펼쳐 볼 수 있다. */
export function VolumeChart({ volumes }: { volumes: MonthlyVolume[] }) {
  const [active, setActive] = useState<number | null>(null);
  const ticks = niceTicks(0, Math.max(...volumes.map((v) => v.tradeCount), 1), 3);
  const top = ticks.at(-1)!;
  const selected = active === null ? undefined : volumes[active];
  const has = (state: MonthlyVolume["state"]) => volumes.some((v) => v.state === state);

  function onKey(event: KeyboardEvent) {
    const last = volumes.length - 1;
    const next = {
      ArrowRight: active === null ? 0 : Math.min(active + 1, last),
      ArrowLeft: active === null ? last : Math.max(active - 1, 0),
      Home: 0, End: last, Escape: null,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
  }

  return (
    <>
      <div
        className="volume" role="img" tabIndex={0}
        aria-label={`최근 ${volumes.length}개월의 월별 거래량. 좌우 화살표로 달마다 볼 수 있고, 같은 내용이 아래 표에 있습니다.`}
        onKeyDown={onKey} onBlur={() => setActive(null)} onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && setActive((a) => a ?? volumes.length - 1)}
      >
        <div className="plot">
          {ticks.map((tick) => (
            <div key={tick} className="tick" style={{ bottom: `${(tick / top) * 100}%` }}><span>{tick.toLocaleString("ko-KR")}</span></div>
          ))}
          <div className="bars">
            {volumes.map((v, i) => (
              <div
                key={v.month} className={`slot ${v.state}${i === active ? " on" : ""}`}
                onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)}
              >
                <div className="bar" style={{ height: `${(v.tradeCount / top) * 100}%` }} />
              </div>
            ))}
          </div>
          {selected && (
            <div
              className="tooltip" role="status"
              style={active! < volumes.length / 2
                ? { top: 0, left: `calc(44px + (100% - 44px) * ${(active! + 1) / volumes.length} + 4px)` }
                : { top: 0, right: `calc((100% - 44px) * ${1 - active! / volumes.length} + 4px)` }}
            >
              <strong>{count(selected.tradeCount)}</strong>
              {formatMonth(selected.month)} 계약
              {NOTES[selected.state] && <><br />{NOTES[selected.state]}</>}
            </div>
          )}
        </div>
        <div className="months" aria-hidden="true">
          {volumes.map((v, i) => <span key={v.month}>{(volumes.length - 1 - i) % 3 === 2 && formatMonth(v.month).slice(2)}</span>)}
        </div>
      </div>
      <p className="muted">
        해제된 거래는 뺐습니다.
        {has("open") && " 흐린 막대는 신고 기한이 남아 더 늘어날 수 있는 달입니다."}
        {has("missing") && " 회색 배경은 아직 수집하지 않은 지역이 있는 달입니다."}
      </p>
      <details className="volume-table">
        <summary>표로 보기</summary>
        <table>
          <thead><tr><th>계약월</th><th>거래량</th><th>비고</th></tr></thead>
          <tbody>
            {volumes.toReversed().map((v) => (
              <tr key={v.month}><td>{formatMonth(v.month)}</td><td>{count(v.tradeCount)}</td><td className="muted">{NOTES[v.state]}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
