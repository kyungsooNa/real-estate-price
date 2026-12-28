export interface Screen {
  x: number;
  y: number;
}

/** 금액표가 서로 가리지 않을 만큼의 간격(px) */
const GAP = { x: 64, y: 34 };

/** 화면에서 겹치는 표지를 하나로 모은다. 앞에 있는 항목이 묶음의 기준점이 된다. */
export function clusterByScreen<T>(items: T[], project: (item: T) => Screen): { at: T; members: T[] }[] {
  const clusters: { at: T; screen: Screen; members: T[] }[] = [];
  for (const item of items) {
    const screen = project(item);
    const near = clusters.find((c) => Math.abs(c.screen.x - screen.x) < GAP.x && Math.abs(c.screen.y - screen.y) < GAP.y);
    if (near) near.members.push(item);
    else clusters.push({ at: item, screen, members: [item] });
  }
  return clusters.map(({ at, members }) => ({ at, members }));
}
