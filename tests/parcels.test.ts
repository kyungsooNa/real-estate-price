import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { replaceMonth } from "../src/collector/store";
import { parseTrade } from "../src/molit/parse";
import { listUnlocatedSeoulComplexes, matchOpenAptLocations, saveOpenAptLocations } from "../src/openapt-locations";
import {
  findRoadAddressPnus, findShapefiles, getMapCoverage, listComplexPnus, listPendingComplexPnus, locateParcels,
  projection, reportLocations, saveLocations,
} from "../src/parcels";
import { applyVerifiedLocations } from "../src/verified-locations";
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
  expect(report).toMatch(/이번에 필지 좌표를 찾지 못한 단지 1곳\n {2}없는필지/);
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

test("기존 좌표를 다시 저장하지 않고 새 단지와 지번이 바뀐 단지만 갱신한다", async () => {
  const code = { umdCd: "10300", landCd: "1", bubun: "0000" };
  const [keep, move, added] = ["REFRESH-KEEP", "REFRESH-MOVE", "REFRESH-NEW"] as const;
  const ids: string[] = [keep, move, added];
  const refreshTrades = (month: string, entries: [string, string][]) => replaceMonth(pool, "11680", `2024${month}`,
    entries.map(([aptSeq, bonbun]) => parseTrade(item({ ...code, aptSeq, bonbun, dealMonth: month }), "11680", `2024${month}`)));
  const pending = async () => (await listPendingComplexPnus(pool)).filter(({ aptSeq }) => ids.includes(aptSeq));

  await refreshTrades("06", [[keep, "1"], [move, "1"]]);
  await saveLocations(pool, (await pending()).map((c) => ({ ...c, point: { lng: 127, lat: 38 } })));
  expect(await pending()).toEqual([]);

  await refreshTrades("07", [[move, "99"], [added, "1"]]);
  const targets = await pending();
  expect(targets.map(({ aptSeq, pnu }) => [aptSeq, pnu]))
    .toEqual([[move, PNU.c], [added, PNU.other]]);
  const file = await write("refresh", shapefile([
    { pnu: PNU.c, ring: square(206000, 605000, 10) },
    { pnu: PNU.other, ring: square(205000, 605000, 10) },
  ]));
  const { points } = await locateParcels(file, new Set([PNU.c, PNU.other]));
  expect(await saveLocations(pool, targets.map((c) => ({ ...c, point: points.get(c.pnu!) ?? null })))).toBe(2);
  expect(await pending()).toEqual([]);

  const { rows } = await pool.query("SELECT lng, lat FROM complex_locations WHERE apt_seq = $1", [keep]);
  expect(rows).toEqual([{ lng: 127, lat: 38 }]);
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

test("도로명주소와 법정동까지 일치하고 하나의 지번만 있는 항목을 후보로 삼는다", async () => {
  const row = (main: string, sub: string, lot: string, options: { code?: string; dong?: string; underground?: string } = {}) =>
    ["서울특별시", options.code ?? "1168010300", options.dong ?? "가상동", "샘플로", options.underground ?? "0", main, sub, "0", lot, "3"].join("|");
  const file = path.join(dir, "addresses.txt");
  await writeFile(file, [
    "시도|법정동코드|법정동명|도로명|지하여부|건물번호본번|건물번호부번|산여부|지번본번|지번부번",
    row("10", "2", "12"),
    row("10", "2", "12"),
    row("10", "2", "13", { code: "1165010300" }),
    row("10", "2", "14", { dong: "다른동" }),
    row("10", "2", "15", { underground: "1" }),
    row("20", "0", "21"),
    row("20", "0", "22"),
  ].join("\r\n"));
  const complex = { name: "샘플", umdName: "가상동", jibun: "BL-1", pnu: null, sggCd: "11680" };
  expect(await findRoadAddressPnus(file, [
    { ...complex, aptSeq: "MATCH", roadAddress: "샘플로  10-2" },
    { ...complex, aptSeq: "AMBIGUOUS", roadAddress: "샘플로 20" },
    { ...complex, aptSeq: "DIFFERENT-SUBNUMBER", roadAddress: "샘플로 10" },
  ])).toEqual(new Map([["MATCH", PNU.a]]));
});

test("서울시 좌표는 일치하는 미연결 단지에만 추가하고 지적도 좌표를 우선한다", async () => {
  const parcelId = "OPENAPT-PARCEL";
  const ids = ["OPENAPT-MATCH", "OPENAPT-NAME", "OPENAPT-AMBIGUOUS", "OPENAPT-RANGE", parcelId];
  await replaceMonth(pool, "11680", "202409", ids.map((aptSeq, index) =>
    parseTrade(item({ aptSeq, dealMonth: "9", roadNmBonbun: String(10 + index) }), "11680", "202409")));
  const parcel = { name: "샘플아파트", umdName: "가상동", jibun: "12-3", pnu: PNU.a, point: { lng: 127.1, lat: 37.5 } };
  await saveLocations(pool, [{ ...parcel, aptSeq: parcelId }]);

  const row = (no: number, code: string) => ({
    apt_cd: code, apt_nm: "샘플 아파트", sgg_addr: "강남구", emd_addr: "가상동",
    apt_rdn_addr: `서울특별시 강남구 샘플로 ${no}-2`, xcrd: "127.05", ycrd: "37.51",
  });
  const dataset = { DATA: [
    row(10, "A1001"),
    { ...row(11, "A1002"), apt_nm: "다른아파트" },
    row(12, "A1003"), row(12, "A1004"),
    { ...row(13, "A1005"), ycrd: "34" },
    row(14, "A1006"),
  ] };
  const unlocated = await listUnlocatedSeoulComplexes(pool);
  const found = matchOpenAptLocations(unlocated, dataset);
  const match = { aptSeq: "OPENAPT-MATCH", openAptCode: "A1001", lng: 127.05, lat: 37.51 };
  expect(found).toEqual([match]);
  expect(await saveOpenAptLocations(pool, [...found, { ...match, aptSeq: parcelId }])).toBe(1);
  expect(await saveOpenAptLocations(pool, found)).toBe(0);
  const read = (id: string) => pool.query("SELECT pnu, source, source_ref FROM complex_locations WHERE apt_seq = $1", [id]);
  expect((await read(parcelId)).rows).toEqual([{ pnu: PNU.a, source: "parcel", source_ref: null }]);
  expect((await read(match.aptSeq)).rows).toEqual([{ pnu: null, source: "seoul_openapt", source_ref: "A1001" }]);
  await saveLocations(pool, [{ ...parcel, aptSeq: match.aptSeq }]);
  expect((await read(match.aptSeq)).rows).toEqual([{ pnu: PNU.a, source: "parcel", source_ref: null }]);
});

test("개별 확인 좌표는 주소가 일치할 때만 저장하고 재실행해도 기존 좌표를 유지한다", async () => {
  await replaceMonth(pool, "11170", "202410", [parseTrade(item({
    aptSeq: "11170-75", sggCd: "11170", aptNm: "용산동아파트", umdNm: "이태원동", dealMonth: "10",
    roadNm: "녹사평대로", roadNmBonbun: "250", roadNmBubun: "1",
  }), "11170", "202410")]);
  await replaceMonth(pool, "11380", "202410", [parseTrade(item({
    aptSeq: "11380-8598", sggCd: "11380", aptNm: "폭포동4단지힐스테이트(426~428동)BL3-11", umdNm: "진관동", dealMonth: "10",
    roadNm: "연서로44길", roadNmBonbun: "30", roadNmBubun: "0",
  }), "11380", "202410")]);

  expect(await applyVerifiedLocations(pool, true)).toEqual(["11170-75"]);
  expect((await pool.query("SELECT source FROM complex_locations WHERE apt_seq IN ('11170-75', '11380-8598')")).rows).toEqual([]);
  expect(await applyVerifiedLocations(pool, false)).toEqual(["11170-75"]);
  expect(await applyVerifiedLocations(pool, false)).toEqual([]);
  const { rows } = await pool.query("SELECT apt_seq, pnu, source, source_ref FROM complex_locations WHERE apt_seq IN ('11170-75', '11380-8598')");
  expect(rows).toEqual([{
    apt_seq: "11170-75", pnu: null, source: "verified_location", source_ref: "https://www.openstreetmap.org/way/822891090",
  }]);
});

test("지도 연결률은 대체 좌표가 있는 단지를 포함하고 해제 거래와 단지 중복을 제외한다", async () => {
  const before = await getMapCoverage(pool);
  const [parcel, alternative, missing, cancelled] = ["COVER-PARCEL", "COVER-ALT", "COVER-MISSING", "COVER-CANCELLED"];
  await replaceMonth(pool, "11680", "202411", [
    item({ aptSeq: parcel, dealMonth: "11", floor: "5" }),
    item({ aptSeq: parcel, dealMonth: "11", floor: "6" }),
    item({ aptSeq: alternative, dealMonth: "11" }),
    item({ aptSeq: missing, dealMonth: "11" }),
    item({ aptSeq: cancelled, dealMonth: "11", cdealType: "O" }),
  ].map((trade) => parseTrade(trade, "11680", "202411")));
  await saveLocations(pool, [parcel, cancelled].map((aptSeq) => ({
    aptSeq, name: "샘플아파트", umdName: "가상동", jibun: "12-3", pnu: PNU.a, point: { lng: 127.1, lat: 37.5 },
  })));
  await saveOpenAptLocations(pool, [{ aptSeq: alternative, openAptCode: "A2001", lng: 127.05, lat: 37.51 }]);
  expect(await getMapCoverage(pool)).toEqual({ total: before.total + 3, mapped: before.mapped + 2 });
});

test("필요한 파일이나 항목이 없거나 좌표계가 불확실하면 추측하지 않는다", async () => {
  const data = shapefile([{ pnu: PNU.a, ring: square(200000, 600000, 10) }]);
  await expect(locateParcels(await write("noprj", data, null), new Set())).rejects.toThrow("noprj.prj 파일이 없습니다");
  await expect(locateParcels(await write("nofield", shapefile([{ pnu: PNU.a, ring: square(0, 0, 1) }], "JIBUN")), new Set())).rejects.toThrow("항목: JIBUN");
  expect(() => projection(PRJ.replace("GRS_1980", "Bessel_1841"))).toThrow("지원하지 않는 좌표계");
  expect(() => projection(PRJ)([9_000_000, 9_000_000])).toThrow("우리나라 밖");
});
