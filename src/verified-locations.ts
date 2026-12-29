import type pg from "pg";

const VERIFIED_LOCATIONS = [
  {
    apt_seq: "11170-75",
    name: "용산동아파트",
    sgg_cd: "11170",
    umd_nm: "이태원동",
    road_address: "녹사평대로 250-1",
    lng: 126.9880066,
    lat: 37.5400437,
    source_ref: "https://www.openstreetmap.org/way/822891090",
  },
  {
    apt_seq: "11380-8598",
    name: "폭포동4단지힐스테이트(426~428동)BL3-11",
    sgg_cd: "11380",
    umd_nm: "진관동",
    road_address: "연서로44길 55",
    lng: 126.9327002,
    lat: 37.6292492,
    source_ref: "https://www.cpf.go.kr/ (시설번호 32115)",
  },
];

/** 공식 도로명주소로 확인한 단지의 대표점이다. 거래와 주소가 일치하고 좌표가 없는 경우에만 저장한다. */
export async function applyVerifiedLocations(pool: pg.Pool, dryRun: boolean): Promise<string[]> {
  const { rows } = await pool.query<{ apt_seq: string }>(
    `WITH matched AS (
       SELECT v.apt_seq, v.lng, v.lat, v.source_ref
       FROM jsonb_to_recordset($1::jsonb) AS v(
         apt_seq text, name text, sgg_cd text, umd_nm text, road_address text,
         lng float8, lat float8, source_ref text)
       JOIN complexes c USING (apt_seq, name, sgg_cd, umd_nm, road_address)
       WHERE EXISTS (SELECT 1 FROM active_trades t WHERE t.apt_seq = c.apt_seq)
         AND NOT EXISTS (SELECT 1 FROM complex_locations l WHERE l.apt_seq = c.apt_seq)
     )
     ${dryRun ? "SELECT apt_seq FROM matched" : `INSERT INTO complex_locations (apt_seq, lng, lat, source, source_ref)
       SELECT apt_seq, lng, lat, 'verified_location', source_ref FROM matched
       ON CONFLICT (apt_seq) DO NOTHING
       RETURNING apt_seq`}`,
    [JSON.stringify(VERIFIED_LOCATIONS)],
  );
  return rows.map(({ apt_seq }) => apt_seq).sort();
}
