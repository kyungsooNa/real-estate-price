import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { replaceMonth } from "../src/collector/store";
import { parseTrade } from "../src/molit/parse";
import { findShapefiles, listComplexPnus, locateParcels, projection, reportLocations, saveLocations } from "../src/parcels";
import { createTestDb } from "./db";
import { item } from "./helpers";

// 중부원점(EPSG:5186): 동경 127도, 북위 38도가 (200000, 600000)이다.
const PRJ = `PROJCS["Korea_2000_Korea_Central_Belt_2010",GEOGCS["GCS_Korea_2000",DATUM["D_Korea_2000",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",200000.0],PARAMETER["False_Northing",600000.0],PARAMETER["Central_Meridian",127.0],PARAMETER["Scale_Factor",1.0],PARAMETER["Latitude_Of_Origin",38.0],UNIT["Meter",1.0]]`;
type Ring = [number, number][];

/** 폴리곤 하나씩을 담은 최소한의 .shp와 .dbf */
function shapefile(parcels: { pnu: string; ring: Ring }[], field = "PNU") {
  const records = parcels.map(({ ring }, i) => {
    const content = Buffer.alloc(48 + ring.length * 16);
    content.writeInt32LE(5, 0);
    const [xs, ys] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
    [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].forEach((v, j) => content.writeDoubleLE(v, 4 + j * 8));
    content.writeInt32LE(1, 36);
    content.writeInt32LE(ring.length, 40);
    ring.flat().forEach((v, j) => content.writeDoubleLE(v, 48 + j * 8));
    const header = Buffer.alloc(8);
    header.writeInt32BE(i + 1, 0);
    header.writeInt32BE(content.length / 2, 4);
    return Buffer.concat([header, content]);
  });
  const shpHeader = Buffer.alloc(100);
  shpHeader.writeInt32BE(9994, 0);
  shpHeader.writeInt32BE((100 + Buffer.concat(records).length) / 2, 24);
  shpHeader.writeInt32LE(1000, 28);
  shpHeader.writeInt32LE(5, 32);

  const dbfHeader = Buffer.alloc(65);
  dbfHeader[0] = 3;
  dbfHeader.writeInt32LE(parcels.length, 4);
  dbfHeader.writeInt16LE(65, 8);
  dbfHeader.writeInt16LE(20, 10);
  dbfHeader.write(field, 32, "latin1");
  dbfHeader.write("C", 43, "latin1");
  dbfHeader[48] = 19;
  dbfHeader[64] = 13;
  return {
    shp: Buffer.concat([shpHeader, ...records]),
    dbf: Buffer.concat([dbfHeader, ...parcels.map((p) => Buffer.from(` ${p.pnu.padEnd(19)}`, "latin1")), Buffer.from([26])]),
  };
}

const square = (x: number, y: number, size: number): Ring => [[x, y], [x, y + size], [x + size, y + size], [x + size, y], [x, y]];
/** 무게중심이 필지 밖인 ㄷ자 */
const cShape: Ring = [[0, 0], [0, 100], [100, 100], [100, 90], [10, 90], [10, 10], [100, 10], [100, 0], [0, 0]]
  .map(([x, y]) => [200000 + x!, 600000 + y!]);
const PNU = { a: "1168010300100120003", c: "1168010300100990000", other: "1168010300100010000" };

const db = createTestDb();
let pool: pg.Pool;
let dir: string;
const write = async (name: string, { shp, dbf }: ReturnType<typeof shapefile>, prj: string | null = PRJ) => {
  await writeFile(path.join(dir, `${name}.shp`), shp);
  await writeFile(path.join(dir, `${name}.dbf`), dbf);
  if (prj) await writeFile(path.join(dir, `${name}.prj`), prj);
  return path.join(dir, `${name}.shp`);
};
beforeAll(async () => {
  pool = await db.setup();
  dir = await mkdtemp(path.join(tmpdir(), "parcels-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true });
  await db.teardown();
});

test("단지의 PNU로 필지를 찾아 위경도를 저장한다", async () => {
  const code = { umdCd: "10300", landCd: "1" };
  await replaceMonth(pool, "11680", "202401", [
    item({ aptSeq: "A", ...code, bonbun: "0012", bubun: "0003" }),
    item({ aptSeq: "GONE", aptNm: "없는필지", ...code, bonbun: "0500", bubun: "0000" }),
    item({ aptSeq: "NOCODE", aptNm: "코드없음" }),
  ].map((i) => parseTrade(i, "11680", "202401")));
  const file = await write("ok", shapefile([
    { pnu: PNU.other, ring: square(210000, 610000, 10) }, { pnu: PNU.a, ring: square(199990, 599990, 20) },
  ]));
  expect(await findShapefiles(dir)).toEqual([file]);

  const complexes = await listComplexPnus(pool);
  const { parcels, points } = await locateParcels(file, new Set(complexes.flatMap((c) => c.pnu ?? [])));
  expect(parcels).toBe(2);
  expect([...points.keys()]).toEqual([PNU.a]);
  const located = complexes.map((c) => ({ ...c, point: (c.pnu && points.get(c.pnu)) || null }));
  const report = reportLocations(parcels, located);
  expect(report).toContain("위치를 찾은 단지 1/3곳 (33.3%)");
  expect(report).toMatch(/지적도에 없는 단지 1곳\n {2}없는필지/);
  expect(report).toMatch(/만들 수 없는 단지 1곳\n {2}코드없음/);

  for (let i = 0; i < 2; i++) expect(await saveLocations(pool, located)).toBe(1); // 다시 실행해도 된다
  const { rows } = await pool.query("SELECT apt_seq, pnu, lng, lat FROM complex_locations");
  expect(rows).toEqual([{ apt_seq: "A", pnu: PNU.a, lng: expect.closeTo(127, 5), lat: expect.closeTo(38, 5) }]);
});

test("ㄷ자 필지도 필지 안쪽 점을 쓴다", async () => {
  const { points } = await locateParcels(await write("c", shapefile([{ pnu: PNU.c, ring: cShape }], "pnu")), new Set([PNU.c]));
  const { lng, lat } = points.get(PNU.c)!;
  const [x, y] = [(lng - 127) * 87_800, (lat - 38) * 111_000]; // 원점 근처의 대략적인 미터
  expect(x < 10 || y < 10 || y > 90).toBe(true);
});

test("다른 구가 같은 단지 일련번호로 신고해도 단지의 소속 구에서 좌표를 찾는다", async () => {
  const aptSeq = "11320-87";
  const save = (sggCd: string, month: string, aptNm: string) => replaceMonth(pool, sggCd, `2024${month}`, [
    parseTrade(item({ aptSeq, aptNm, sggCd, dealMonth: month, umdCd: "10800", landCd: "1", bonbun: "0642", bubun: "0000" }), sggCd, `2024${month}`),
  ]);
  await save("11305", "03", "구가 잘못 신고된 단지");
  await save("11320", "02", "현대성우");
  await save("11305", "04", "구가 잘못 신고된 단지");
  const { rows } = await pool.query("SELECT sgg_cd, name FROM complexes WHERE apt_seq = $1", [aptSeq]);
  expect(rows).toEqual([{ sgg_cd: "11320", name: "현대성우" }]);
  expect((await listComplexPnus(pool)).find((c) => c.aptSeq === aptSeq))
    .toMatchObject({ pnu: "1132010800106420000" });
});

test("필요한 파일이나 항목이 없거나 좌표계가 불확실하면 추측하지 않는다", async () => {
  const data = shapefile([{ pnu: PNU.a, ring: square(200000, 600000, 10) }]);
  await expect(locateParcels(await write("noprj", data, null), new Set())).rejects.toThrow("noprj.prj 파일이 없습니다");
  await expect(locateParcels(await write("nofield", shapefile([{ pnu: PNU.a, ring: square(0, 0, 1) }], "JIBUN")), new Set())).rejects.toThrow("항목: JIBUN");
  expect(() => projection(PRJ.replace("GRS_1980", "Bessel_1841"))).toThrow("지원하지 않는 좌표계");
  expect(() => projection(PRJ)([9_000_000, 9_000_000])).toThrow("우리나라 밖");
});
