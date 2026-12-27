export interface TradeSnapshot {
  aptSeq: string;
  dealDate: string;
  areaM2: string;
  amountManwon: number;
  floor: number | null;
  isCancelled: boolean;
}

export interface TradeEvent extends Omit<TradeSnapshot, "isCancelled"> {
  type: "new" | "cancelled" | "removed";
}

/**
 * 같은 달의 이전 수집과 새 수집을 비교한다. 내용이 같은 거래가 여러 건일 수 있어 존재 여부가 아니라 건수로 비교한다.
 * 등기일·동처럼 나중에 채워지는 값은 비교하지 않는다. 금액 등이 정정되면 removed와 new가 함께 나온다.
 */
export function diffTrades(before: TradeSnapshot[], after: TradeSnapshot[]): TradeEvent[] {
  const groups = new Map<string, { trade: TradeSnapshot; active: number; cancelled: number }>();
  const add = (trades: TradeSnapshot[], sign: 1 | -1) => {
    for (const trade of trades) {
      const key = JSON.stringify([trade.aptSeq, trade.dealDate, Number(trade.areaM2), trade.amountManwon, trade.floor]);
      const group = groups.get(key) ?? { trade, active: 0, cancelled: 0 };
      group[trade.isCancelled ? "cancelled" : "active"] += sign;
      groups.set(key, group);
    }
  };
  add(before, -1);
  add(after, 1);

  const events: TradeEvent[] = [];
  for (const { trade: { isCancelled: _, ...trade }, active, cancelled } of groups.values()) {
    const push = (type: TradeEvent["type"], count: number) => {
      for (let i = 0; i < count; i++) events.push({ ...trade, type });
    };
    const turnedCancelled = Math.max(0, Math.min(-active, cancelled));
    push("new", active);
    push("cancelled", turnedCancelled);
    push("removed", -active - turnedCancelled);
  }
  return events;
}
