/** 화면에서 쓰는 기간. 수집하는 지역마다 이만큼 있어야 빠진 달이 없는 것으로 본다. */
export const HISTORY_MONTHS = 36;

/** 한국 시간 기준으로 이번 달을 포함한 최근 count개월을 최신순 YYYYMM으로 돌려준다. */
export function recentMonths(count: number, now = new Date()): string[] {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() - i, 1));
    return date.toISOString().slice(0, 7).replace("-", "");
  });
}
