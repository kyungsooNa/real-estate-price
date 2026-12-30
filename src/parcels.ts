import { createReadStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import type { Geometry, Position } from "geojson";
import type pg from "pg";
import polylabel from "polylabel";
import proj4 from "proj4";
import { open } from "shapefile";
import { toPnu } from "./molit/pnu";
import type { RawItem } from "./molit/parse";

export interface Located {
  aptSeq: string;
  name: string;
  umdName: string;
  jibun: string | null;
  pnu: string | null;
  point: { lng: number; lat: number } | null;
}

type ComplexParcel = Omit<Located, "point"> & { sggCd: string; roadAddress: string | null };

/** 폴더 안(하위 폴더 포함)의 모든 .shp 경로 */
export async function findShapefiles(dir: string): Promise<string[]> {
  const files = await readdir(dir, { recursive: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  return files.filter((f) => /\.shp$/i.test(f)).sort().map((f) => path.join(dir, f));
}

/** 단지의 소속 구에서 신고된 가장 최근 거래의 지번 코드로 PNU를 만든다. */
export async function listComplexPnus(pool: pg.Pool): Promise<ComplexParcel[]> {
  const { rows } = await pool.query<Omit<ComplexParcel, "pnu"> & { raw: RawItem | null }>(
    `SELECT DISTINCT ON (c.apt_seq) c.apt_seq AS "aptSeq", c.name, c.umd_nm AS "umdName", c.jibun,
            c.sgg_cd AS "sggCd", c.road_address AS "roadAddress",
            CASE WHEN t.sgg_cd = c.sgg_cd THEN t.raw END AS raw
     FROM complexes c JOIN trades t USING (apt_seq)
     ORDER BY c.apt_seq, (t.sgg_cd = c.sgg_cd) DESC, t.deal_date DESC, t.id DESC`,
  );
  return rows.map(({ raw, ...complex }) => ({ ...complex, pnu: raw ? toPnu(raw) : null }));
}

/** 저장된 좌표가 없거나 최신 거래에서 지번 코드가 바뀐 단지. */
export async function listPendingComplexPnus(pool: pg.Pool): Promise<ComplexParcel[]> {
  const [complexes, saved] = await Promise.all([
    listComplexPnus(pool),
    pool.query<{ aptSeq: string; pnu: string | null }>('SELECT apt_seq AS "aptSeq", pnu FROM complex_locations'),
  ]);
  const savedPnus = new Map(saved.rows.map(({ aptSeq, pnu }) => [aptSeq, pnu]));
  return complexes.filter(({ aptSeq, pnu }) => !savedPnus.has(aptSeq) || (pnu !== null && savedPnus.get(aptSeq) !== pnu));
}

/** 우정사업본부 지역별 주소 DB에서 동일 주소에 지번이 하나로 확인될 때만 후보로 쓴다. */
export async function findRoadAddressPnus(file: string, complexes: ComplexParcel[]): Promise<Map<string, string>> {
  const addressKey = (sgg: string, umd: string, road: string) => [sgg, umd.trim(), road.trim().replace(/\s+/g, " ")].join("|");
  const addresses = complexes.flatMap(({ aptSeq, sggCd, umdName, roadAddress }) =>
    roadAddress ? [{ aptSeq, key: addressKey(sggCd, umdName, roadAddress) }] : []);
  const matches = new Map(addresses.map(({ key }) => [key, new Set<string>()]));
  const lines = createInterface({ input: createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
  const fields = ["시도", "법정동코드", "법정동명", "도로명", "지하여부", "건물번호본번", "건물번호부번", "산여부", "지번본번", "지번부번"];
  let columns: number[] | undefined;
  for await (const line of lines) {
    const values = line.split("|");
    if (!columns) {
      columns = fields.map((name) => values.indexOf(name));
      if (columns.includes(-1)) throw new Error("우정사업본부 지역별 주소 DB의 열을 찾을 수 없습니다.");
      continue;
    }
    const [city = "", legalCode = "", dong = "", street = "", underground = "", main = "", sub = "",
      mountain = "", lotMain = "", lotSub = ""] = columns.map((i) => values[i]);
    if (city !== "서울특별시" || underground !== "0" || !/^\d{10}$/.test(legalCode)) continue;
    if (!/^[1-9]\d*$/.test(main) || !/^\d+$/.test(sub)) continue;
    const sgg = legalCode.slice(0, 5);
    const candidate = matches.get(addressKey(sgg, dong, `${street} ${main}${sub === "0" ? "" : `-${sub}`}`));
    if (!candidate) continue;
    const landCd = mountain === "0" ? "1" : mountain === "1" ? "2" : "";
    const pnu = toPnu({ sggCd: sgg, umdCd: legalCode.slice(5), landCd, bonbun: lotMain, bubun: lotSub });
    if (pnu) candidate.add(pnu);
  }
  if (!columns) throw new Error("우정사업본부 지역별 주소 DB가 비어 있습니다.");
  const result = new Map<string, string>();
  for (const { aptSeq, key } of addresses) {
    const candidates = matches.get(key)!;
    if (candidates.size === 1) result.set(aptSeq, [...candidates][0]!);
  }
  return result;
}

/** 필요한 PNU의 필지만 찾아 위경도로 바꾼다. 파일이 커도 한 건씩 읽는다. */
export async function locateParcels(shpPath: string, wanted: Set<string>) {
  const base = shpPath.slice(0, -4);
  const upper = shpPath.endsWith(".SHP");
  const sibling = (extension: string) => base + (upper ? extension.toUpperCase() : extension);
  for (const extension of [".dbf", ".prj"]) {
    if (!(await stat(sibling(extension)).catch(() => null))) {
      throw new Error(`${path.basename(sibling(extension))} 파일이 없습니다. 압축에 든 파일을 모두 같은 폴더에 풀어 주세요.`);
    }
  }
  const toLngLat = projection(await readFile(sibling(".prj"), "utf8"));
  const source = await open(shpPath, sibling(".dbf"), { encoding: "euc-kr" });

  const points = new Map<string, { lng: number; lat: number }>();
  let field: string | undefined;
  let parcels = 0;
  for (let next = await source.read(); !next.done; next = await source.read()) {
    const { properties, geometry } = next.value;
    parcels++;
    field ??= Object.keys(properties ?? {}).find((name) => name.toUpperCase() === "PNU");
    if (!field) throw new Error(`PNU 항목이 없습니다. 파일의 항목: ${Object.keys(properties ?? {}).join(", ")}`);
    const pnu = String(properties![field]).trim();
    if (!wanted.has(pnu) || !geometry) continue;
    const inside = pointInside(geometry);
    if (inside) points.set(pnu, toLngLat(inside));
  }
  return { parcels, points };
}

/** .prj의 좌표계를 위경도로 바꾸는 함수. 잘못 바꾸면 수백 m가 어긋나므로 확실한 좌표계만 받는다. */
export function projection(prj: string): (point: Position) => { lng: number; lat: number } {
  if (!/GRS[ _]?(19)?80|WGS[ _]?(19)?84/i.test(prj)) {
    throw new Error(`지원하지 않는 좌표계입니다. 이 내용을 알려 주세요: ${prj.slice(0, 300)}`);
  }
  const converter = proj4(prj.trim(), "WGS84");
  return (point) => {
    const [lng, lat] = converter.forward([point[0]!, point[1]!]) as [number, number];
    if (!(lng > 124 && lng < 132 && lat > 33 && lat < 39)) {
      throw new Error(`변환한 좌표가 우리나라 밖입니다(${lng}, ${lat}). 좌표계 정보가 파일과 맞지 않습니다.`);
    }
    return { lng, lat };
  };
}

/** 가장 넓은 조각의 안쪽 점. 무게중심은 ㄷ자 필지에서 바깥으로 나갈 수 있어 쓰지 않는다. */
function pointInside(geometry: Geometry): Position | null {
  const polygons =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  const largest = polygons.toSorted((a, b) => ringArea(b[0]!) - ringArea(a[0]!))[0];
  return largest ? [...polylabel(largest as [number, number][][], 1)] : null;
}

function ringArea(ring: Position[]): number {
  let sum = 0;
  ring.forEach(([x, y], i) => {
    const [nextX, nextY] = ring[(i + 1) % ring.length]!;
    sum += x! * nextY! - nextX! * y!;
  });
  return Math.abs(sum / 2);
}

export async function saveLocations(pool: pg.Pool, located: Located[]): Promise<number> {
  const rows = located.flatMap(({ aptSeq, pnu, point }) => (point ? [{ aptSeq, pnu, ...point }] : []));
  await pool.query(
    `INSERT INTO complex_locations (apt_seq, pnu, lng, lat)
     SELECT "aptSeq", pnu, lng, lat
     FROM jsonb_to_recordset($1::jsonb) AS t("aptSeq" text, pnu text, lng float8, lat float8)
     ON CONFLICT (apt_seq) DO UPDATE SET pnu = excluded.pnu, lng = excluded.lng, lat = excluded.lat,
       source = excluded.source, source_ref = excluded.source_ref, updated_at = now()`,
    [JSON.stringify(rows)],
  );
  return rows.length;
}

export async function getMapCoverage(pool: pg.Pool) {
  const { rows: [coverage] } = await pool.query<{ total: number; mapped: number }>(
    `SELECT count(*)::int AS total, count(l.apt_seq)::int AS mapped
     FROM (SELECT DISTINCT apt_seq FROM active_trades) a
     LEFT JOIN complex_locations l USING (apt_seq)`,
  );
  return coverage!;
}

export function reportLocations(parcels: number, located: Located[]): string {
  const missing = located.filter((l) => l.pnu && !l.point);
  const noPnu = located.filter((l) => !l.pnu);
  const found = located.filter((l) => l.point);
  const describe = (l: Located) => `  ${l.name} (${l.umdName} ${l.jibun ?? "지번 없음"}) ${l.pnu ?? ""}`.trimEnd();
  const percent = located.length ? ` (${((found.length / located.length) * 100).toFixed(1)}%)` : "";
  return [
    `지적도 필지 ${parcels.toLocaleString("ko-KR")}개`,
    `위치를 찾은 단지 ${found.length}/${located.length}곳${percent}`,
    ...found.slice(0, 3).map((l) => `${describe(l)} → ${l.point!.lat.toFixed(5)}, ${l.point!.lng.toFixed(5)}`),
    `이번에 필지 좌표를 찾지 못한 단지 ${missing.length}곳`,
    ...missing.slice(0, 10).map(describe),
    `PNU를 만들 수 없는 단지 ${noPnu.length}곳`,
    ...noPnu.slice(0, 5).map(describe),
  ].join("\n");
}
