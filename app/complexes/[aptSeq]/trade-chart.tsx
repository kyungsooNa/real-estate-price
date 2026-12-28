"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatAreaGroup } from "../../../src/area";
import { monthTicks, niceTicks } from "../../../src/chart-scale";
import { formatAmount, formatDate, formatFloor } from "../../../src/format";
import type { Trend } from "../../../src/queries";

const HEIGHT = 280;
const MARGIN = { top: 24, right: 12, bottom: 28, left: 52 };
/** 표본이 이보다 적으면 중위값 기준선을 긋지 않는다. */
const MIN_MEDIAN_SAMPLE = 3;

const time = (date: string) => Date.parse(`${date}T00:00:00Z`);

export function TradeChart({ trend }: { trend: Trend }) {
  const { points, recent, missingMonths } = trend;
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  if (points.length === 0) {
    return <div ref={box} className="chart"><p className="muted">이 기간에는 유효한 거래가 없습니다.</p></div>;
  }

  const amounts = points.map((p) => p.amountManwon);
  const ticks = niceTicks(Math.min(...amounts), Math.max(...amounts));
  const [low, high] = [ticks[0]!, ticks.at(-1)!];
  const [start, end] = [time(trend.from), time(trend.to)];
  const right = width - MARGIN.right;
  const bottom = HEIGHT - MARGIN.bottom;
  const x = (t: number) => MARGIN.left + ((Math.min(Math.max(t, start), end) - start) / (end - start || 1)) * (right - MARGIN.left);
  const y = (amount: number) => bottom - ((amount - low) / (high - low)) * (bottom - MARGIN.top);

  const median = recent.tradeCount >= MIN_MEDIAN_SAMPLE ? recent.medianManwon : null;
  const missing = missingMonths
    .map((ym) => {
      const [year, month] = [Number(ym.slice(0, 4)), Number(ym.slice(4))];
      return { ym, from: Date.UTC(year, month - 1, 1), to: Date.UTC(year, month, 1) };
    })
    .filter((m) => m.to > start && m.from < end);

  const selected = active === null ? undefined : points[active];
  // 같은 날 같은 금액의 거래는 한 점으로 겹치므로 툴팁에서 모두 알려준다.
  const stacked = selected && points.filter((p) => p.dealDate === selected.dealDate && p.amountManwon === selected.amountManwon);

  function onPointer(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const [px, py] = [event.clientX - rect.left, event.clientY - rect.top];
    let nearest = 0;
    let best = Infinity;
    points.forEach((p, i) => {
      const distance = Math.hypot(x(time(p.dealDate)) - px, y(p.amountManwon) - py);
      if (distance < best) [nearest, best] = [i, distance];
    });
    setActive(best <= 40 ? nearest : null);
  }

  function onKey(event: KeyboardEvent) {
    const last = points.length - 1;
    const next = {
      ArrowRight: active === null ? 0 : Math.min(active + 1, last),
      ArrowLeft: active === null ? last : Math.max(active - 1, 0),
      Home: 0,
      End: last,
      Escape: null,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
  }

  const tooltipX = selected ? x(time(selected.dealDate)) : 0;
  const tooltipY = selected ? y(selected.amountManwon) : 0;

  return (
    <div ref={box} className="chart">
      <svg
        height={HEIGHT} role="img" tabIndex={0}
        aria-label={`전용 ${formatAreaGroup(trend.area)} 실거래 ${points.length}건의 계약일별 금액. 좌우 화살표로 거래를 볼 수 있고, 같은 내용이 아래 거래 내역에 있습니다.`}
        onPointerMove={onPointer} onPointerDown={onPointer}
        onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && setActive((a) => a ?? points.length - 1)}
        onBlur={() => setActive(null)} onKeyDown={onKey}
      >
        {missing.map((m) => (
          <rect key={m.ym} x={x(m.from)} width={x(m.to) - x(m.from)} y={MARGIN.top} height={bottom - MARGIN.top} fill="var(--missing)" shapeRendering="crispEdges" />
        ))}
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={MARGIN.left} x2={right} y1={y(tick)} y2={y(tick)} stroke="var(--line)" />
            <text x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end">
              {Number((tick / 10_000).toFixed(2))}억
            </text>
          </g>
        ))}
        {monthTicks(trend.from, trend.to, Math.max(2, Math.floor((right - MARGIN.left) / 64))).map((tick) => (
          <text key={tick} x={Math.min(x(time(tick)), right - 20)} y={HEIGHT - 8} textAnchor="middle">
            {tick.slice(2, 7).replace("-", ".")}
          </text>
        ))}
        {median !== null && (
          <line
            x1={x(time(recent.from))} x2={right} y1={y(median)} y2={y(median)}
            stroke="var(--text-2)" strokeWidth={1.5} strokeDasharray="6 4"
          />
        )}
        {points.map((p, i) => (
          <circle
            key={i} cx={x(time(p.dealDate))} cy={y(p.amountManwon)} r={4}
            fill="var(--series)" stroke="var(--surface)" strokeWidth={1.5}
          />
        ))}
        {selected && (
          <circle cx={tooltipX} cy={tooltipY} r={6} fill="var(--series)" stroke="var(--text)" strokeWidth={2} />
        )}
      </svg>
      {selected && stacked && (
        <div
          className="tooltip" role="status"
          style={{
            top: tooltipY,
            left: tooltipX,
            transform: `translate(${tooltipX > width / 2 ? "calc(-100% - 12px)" : "12px"}, ${tooltipY > HEIGHT / 2 ? "-100%" : "0"})`,
          }}
        >
          <strong>{formatAmount(selected.amountManwon)}</strong>
          {formatDate(selected.dealDate)}
          <br />
          {stacked.length > 1 && `${stacked.length}건 · `}
          {stacked.slice(0, 5).map((p) => `${p.areaM2}㎡ ${formatFloor(p.floor)}`).join(", ")}
          {stacked.length > 5 && " 외"}
        </div>
      )}
      <p className="muted">
        점 하나가 거래 1건이며, 해제된 거래는 뺐습니다.
        {median !== null && ` 점선은 최근 12개월 중위값 ${formatAmount(median)}(${recent.tradeCount}건)입니다.`}
        {missing.length > 0 && " 회색 구간은 아직 수집하지 않은 달입니다."}
      </p>
    </div>
  );
}
