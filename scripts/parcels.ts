import { parseArgs } from "node:util";
import type pg from "pg";
import { createPool } from "../src/db";
import {
  findRoadAddressPnus, findShapefiles, getMapCoverage, listComplexPnus, listPendingComplexPnus,
  locateParcels, reportLocations, saveLocations,
} from "../src/parcels";
import { applyVerifiedLocations } from "../src/verified-locations";

async function reportMapCoverage(pool: pg.Pool) {
  const { total, mapped } = await getMapCoverage(pool);
  if (total === 0) {
    console.log("지도 연결 현황을 집계할 유효 거래가 없습니다.");
    return;
  }
  const percent = ((mapped / total) * 100).toFixed(1);
  const missing = total - mapped;
  console.log(`지도 좌표 연결(유효 거래가 있는 단지) ${mapped.toLocaleString("ko-KR")}/${total.toLocaleString("ko-KR")}곳 (${percent}%), 좌표 미연결 ${missing.toLocaleString("ko-KR")}곳`);
}

async function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: "string", default: "data" },
      "dry-run": { type: "boolean", default: false },
      incremental: { type: "boolean", default: false },
      "if-present": { type: "boolean", default: false },
      "address-db": { type: "string" },
      "verified-only": { type: "boolean", default: false },
    },
  });
  if (values["verified-only"]) {
    const pool = createPool();
    try {
      const ids = await applyVerifiedLocations(pool, values["dry-run"]);
      console.log(`확인한 단지 좌표 ${ids.length}곳 ${values["dry-run"] ? "점검 완료" : "저장 완료"}`);
      for (const id of ids) console.log(`  ${id}`);
    } finally {
      await pool.end();
    }
    return;
  }
  const files = await findShapefiles(values.dir);
  if (files.length === 0) {
    if (values["if-present"]) {
      console.log(`${values.dir} 폴더에 연속지적도가 없어 지도 좌표 갱신을 건너뜁니다.`);
      return;
    }
    throw new Error(`${values.dir} 폴더에 .shp 파일이 없습니다. 연속지적도 압축을 이 폴더에 풀어 주세요.`);
  }
  const pool = createPool();
  try {
    const complexes = values.incremental ? await listPendingComplexPnus(pool) : await listComplexPnus(pool);
    if (values.incremental) {
      console.log(`지도 좌표 갱신 대상 ${complexes.length}곳`);
      if (complexes.length === 0) {
        if (!values["dry-run"]) await reportMapCoverage(pool);
        return;
      }
    } else if (complexes.length === 0) {
      throw new Error("저장된 단지가 없습니다. 실거래가를 먼저 수집해 주세요.");
    }
    const wanted = new Set(complexes.flatMap((c) => c.pnu ?? []));
    const addressPnus = values["address-db"] ? await findRoadAddressPnus(values["address-db"], complexes) : new Map<string, string>();
    for (const pnu of addressPnus.values()) wanted.add(pnu);
    const points = new Map<string, { lng: number; lat: number }>();
    let parcels = 0;
    for (const file of files) {
      if (values.incremental && wanted.size === 0) break;
      console.log(`${file} 읽는 중...`);
      const result = await locateParcels(file, wanted);
      parcels += result.parcels;
      result.points.forEach((point, pnu) => points.set(pnu, point));
    }
    let recovered = 0;
    const located = complexes.map((complex) => {
      const reported = complex.pnu && points.get(complex.pnu);
      if (reported) return { ...complex, point: reported };
      const pnu = addressPnus.get(complex.aptSeq);
      const point = pnu && points.get(pnu);
      if (!pnu || !point) return { ...complex, point: null };
      recovered++;
      return { ...complex, pnu, point };
    });
    console.log(reportLocations(parcels, located));
    if (values["address-db"]) console.log(`도로명주소로 위치를 추가 확인한 단지 ${recovered}곳`);
    if (values["dry-run"]) console.log("점검만 했으며 저장하지 않았습니다.");
    else {
      console.log(`${await saveLocations(pool, located)}곳의 위치를 저장했습니다.`);
      if (values.incremental) await reportMapCoverage(pool);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
