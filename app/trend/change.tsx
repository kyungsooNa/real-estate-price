import { formatChange, type ChangeSummary } from "../../src/price-change";

/** 변동률 한 칸. 방향을 말할 수 있을 때만 색을 넣는다. */
export function Change({ summary: { change, clear } }: { summary: ChangeSummary }) {
  if (change === null) return <span className="muted">표본 부족</span>;
  return (
    <>
      <strong className={!clear ? "flat" : change > 0 ? "up" : "down"}>{formatChange(change)}</strong>
      {!clear && <span className="muted"> 오차 범위 안</span>}
    </>
  );
}
