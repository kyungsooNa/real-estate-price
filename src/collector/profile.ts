import type { Trade } from "../molit/parse";
import { pnuToJibun, toPnu } from "../molit/pnu";

/** 형식을 확인할 필드. 숫자는 9로 바꿔 '99.99.99'처럼 모양만 센다. */
const SHAPE_FIELDS = ["aptSeq", "cdealDay", "rgstDate", "dealAmount", "excluUseAr", "floor", "jibun", "umdCd", "bonbun", "bubun"];
const VALUE_FIELDS = ["cdealType", "dealingGbn", "landCd"];

/** 실응답이 파서의 가정과 맞는지 판단할 요약을 만든다. */
export function profileTrades(trades: Trade[]): string {
  const count = (test: (t: Trade) => boolean) => trades.filter(test).length;
  const lines = [
    `거래 ${trades.length}건, 단지 ${new Set(trades.map((t) => t.aptSeq)).size}곳, 해제 ${count((t) => t.isCancelled)}건`,
    `일련번호 없음 ${count((t) => t.aptSeq.startsWith("no-seq-"))}건`,
    `해석 못한 해제일 ${count((t) => !!t.raw.cdealDay && !t.cancelledOn)}건, 등기일 ${count((t) => !!t.raw.rgstDate && !t.registeredOn)}건`,
    `해제 표시와 해제일이 어긋남 ${count((t) => !!t.raw.cdealType !== !!t.raw.cdealDay)}건`,
    `내용이 완전히 같은 거래 ${trades.length - new Set(trades.map((t) => JSON.stringify(t.raw))).size}건`,
    `필드: ${[...new Set(trades.flatMap((t) => Object.keys(t.raw)))].sort().join(", ")}`,
  ];
  for (const field of SHAPE_FIELDS) {
    lines.push(`${field} 형식: ${tally(trades.map((t) => t.raw[field]?.replace(/\d/g, "9")))}`);
  }
  for (const field of VALUE_FIELDS) lines.push(`${field} 값: ${tally(trades.map((t) => t.raw[field]))}`);

  lines.push(...profilePnu(trades));

  // 전용면적을 정수 단위로 묶을지 판단할 자료: 같은 ㎡대에 여러 면적이 있는 단지
  const areas = new Map<string, { name: string; values: Set<string> }>();
  for (const t of trades) {
    const key = `${t.aptSeq}:${Math.floor(Number(t.areaM2))}`;
    const group = areas.get(key) ?? { name: t.aptName, values: new Set() };
    group.values.add(t.areaM2);
    areas.set(key, group);
  }
  const split = [...areas.values()].filter((g) => g.values.size > 1).sort((a, b) => b.values.size - a.values.size);
  lines.push(`같은 ㎡대에 면적이 여러 개인 경우: ${split.length}/${areas.size}`);
  for (const g of split.slice(0, 5)) lines.push(`  ${g.name}: ${[...g.values].sort().join(", ")}`);
  return lines.join("\n");
}

/** 지도 좌표를 필지고유번호로 연결할 수 있는지 단지 단위로 점검한다. */
function profilePnu(trades: Trade[]): string[] {
  const complexes = new Map<string, { trade: Trade; pnus: Set<string> }>();
  for (const trade of trades) {
    const complex = complexes.get(trade.aptSeq) ?? { trade, pnus: new Set() };
    const pnu = toPnu(trade.raw);
    if (pnu) complex.pnus.add(pnu);
    complexes.set(trade.aptSeq, complex);
  }
  const all = [...complexes.values()];
  const describe = ({ trade: { aptName, umdName, jibun, raw }, pnus }: (typeof all)[number]) =>
    `  ${aptName} (${umdName} ${jibun ?? "지번 없음"}): ` +
    ([...pnus].join(", ") || ["umdCd", "landCd", "bonbun", "bubun"].map((f) => `${f}=${raw[f] ?? "없음"}`).join(" "));
  const report = (label: string, found: typeof all) => [`${label} ${found.length}곳`, ...found.slice(0, 5).map(describe)];

  const made = all.filter((c) => c.pnus.size > 0);
  const percent = all.length ? ` (${((made.length / all.length) * 100).toFixed(1)}%)` : "";
  return [
    `PNU 생성 가능 단지 ${made.length}/${all.length}곳${percent}`,
    ...report("PNU를 만들 수 없는 단지", all.filter((c) => c.pnus.size === 0)),
    ...report("PNU가 여러 개인 단지", all.filter((c) => c.pnus.size > 1)),
    ...report(
      "PNU와 지번이 다른 단지",
      made.filter((c) => c.pnus.size === 1 && pnuToJibun([...c.pnus][0]!) !== c.trade.jibun?.replaceAll(" ", "")),
    ),
  ];
}

function tally(values: (string | undefined)[]): string {
  const counts = new Map<string, number>();
  for (const value of values) {
    const label = value === undefined ? "(필드 없음)" : value === "" ? "(빈 값)" : value;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  const rest = sorted.length > 6 ? ` 외 ${sorted.length - 6}종` : "";
  return sorted.slice(0, 6).map(([value, n]) => `${value} ×${n}`).join(" | ") + rest;
}
