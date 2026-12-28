import { parseArgs } from "node:util";
import { createPool } from "../src/db";
import { findShapefiles, listComplexPnus, locateParcels, reportLocations, saveLocations } from "../src/parcels";

async function main() {
  const { values } = parseArgs({
    options: { dir: { type: "string", default: "data" }, "dry-run": { type: "boolean", default: false } },
  });
  const files = await findShapefiles(values.dir);
  if (files.length === 0) {
    throw new Error(`${values.dir} 폴더에 .shp 파일이 없습니다. 연속지적도 압축을 이 폴더에 풀어 주세요.`);
  }
  const pool = createPool();
  try {
    const complexes = await listComplexPnus(pool);
    if (complexes.length === 0) throw new Error("저장된 단지가 없습니다. 실거래가를 먼저 수집해 주세요.");
    const wanted = new Set(complexes.flatMap((c) => c.pnu ?? []));
    const points = new Map<string, { lng: number; lat: number }>();
    let parcels = 0;
    for (const file of files) {
      console.log(`${file} 읽는 중...`);
      const result = await locateParcels(file, wanted);
      parcels += result.parcels;
      result.points.forEach((point, pnu) => points.set(pnu, point));
    }
    const located = complexes.map((c) => ({ ...c, point: (c.pnu && points.get(c.pnu)) || null }));
    console.log(reportLocations(parcels, located));
    if (values["dry-run"]) console.log("점검만 했으며 저장하지 않았습니다.");
    else console.log(`${await saveLocations(pool, located)}곳의 위치를 저장했습니다.`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
