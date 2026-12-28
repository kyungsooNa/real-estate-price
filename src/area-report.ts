import type pg from "pg";
import { formatAreaGroup, toAreaGroup } from "./area";

/** 이 차이(㎡) 안팎으로 묶음 규칙이 어긋나는 경우를 찾는다. */
const NEAR_M2 = 0.5;
const EXAMPLES = 10;

/** 저장된 거래로 면적 묶음 규칙이 맞는지 판단할 요약을 만든다. DB를 바꾸지 않는다. */
export async function reportAreas(pool: pg.Pool): Promise<string> {
  const { rows } = await pool.query<{ aptSeq: string; name: string; areas: number[]; counts: number[] }>(
    `SELECT apt_seq AS "aptSeq", c.name, array_agg(area ORDER BY area) AS areas, array_agg(count ORDER BY area) AS counts
     FROM (SELECT apt_seq, area_m2::float8 AS area, count(*)::int AS count FROM trades GROUP BY 1, 2) a
     JOIN complexes c USING (apt_seq) GROUP BY apt_seq, c.name ORDER BY c.name, apt_seq`,
  );
  let groups = 0;
  const [merged, wide, split]: [string[], string[], string[]] = [[], [], []];
  for (const { name, areas, counts } of rows) {
    const byGroup = Map.groupBy(areas.map((area, i) => ({ area, count: counts[i]! })), (a) => toAreaGroup(a.area));
    const show = (list: { area: number; count: number }[]) => `  ${name}: ${list.map((a) => `${a.area}(${a.count}건)`).join(", ")}`;
    groups += byGroup.size;
    for (const list of byGroup.values()) {
      if (list.length < 2) continue;
      merged.push(show(list));
      if (list.at(-1)!.area - list[0]!.area >= NEAR_M2) wide.push(show(list));
    }
    areas.slice(1).forEach((area, i) => {
      const before = areas[i]!;
      if (toAreaGroup(before) !== toAreaGroup(area) && area - before < NEAR_M2) {
        split.push(show([{ area: before, count: counts[i]! }, { area, count: counts[i + 1]! }]));
      }
    });
  }
  const section = (title: string, lines: string[]) => [`${title}: ${lines.length}`, ...lines.slice(0, EXAMPLES)];
  return [
    `단지 ${rows.length}곳, 면적 묶음 ${groups}개 (예: ${formatAreaGroup(84)})`,
    ...section("면적이 여러 개 합쳐진 묶음", merged),
    ...section(`그중 차이가 ${NEAR_M2}㎡ 이상이라 다른 평면일 수 있는 묶음`, wide),
    ...section(`차이가 ${NEAR_M2}㎡ 미만인데 경계에서 갈라진 면적`, split),
  ].join("\n");
}
