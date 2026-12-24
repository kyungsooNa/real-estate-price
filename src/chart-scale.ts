/** 값 범위를 덮는 깔끔한 간격(1·2·5 × 10ⁿ)의 눈금. 값이 하나뿐이어도 위아래 여백을 둔다. */
export function niceTicks(min: number, max: number, target = 4): number[] {
  const span = max - min || Math.max(Math.abs(max) * 0.1, 1);
  const rough = span / target;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = magnitude * ([1, 2, 5, 10].find((m) => m * magnitude >= rough) ?? 10);
  const first = Math.floor(min / step);
  let last = Math.ceil(max / step);
  if (last === first) last++;
  const start = min === max && first * step === min ? first - 1 : first;
  return Array.from({ length: last - start + 1 }, (_, i) => (start + i) * step);
}

/** from~to 사이 매월 1일 중 눈금이 count개를 넘지 않도록 1·3·6·12개월 간격으로 고른다. */
export function monthTicks(from: string, to: string, count: number): string[] {
  const start = Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)) - 1;
  const end = Number(to.slice(0, 4)) * 12 + Number(to.slice(5, 7)) - 1;
  const step = [1, 3, 6, 12].find((s) => (end - start) / s < count) ?? 24;
  const ticks: string[] = [];
  for (let m = Math.ceil(start / step) * step; m <= end; m += step) {
    ticks.push(`${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-01`);
  }
  return ticks;
}
