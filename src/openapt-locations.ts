import type pg from "pg";
import { SEOUL_DISTRICTS } from "./regions";

interface SeoulComplex {
  aptSeq: string;
  name: string;
  sggCd: string;
  umdName: string;
  roadAddress: string | null;
}

interface OpenAptLocation {
  aptSeq: string;
  openAptCode: string;
  lng: number;
  lat: number;
}

const normalize = (value: string) => value.normalize("NFC").trim().replace(/\s+/g, " ");
const locationKey = (district: string, dong: string, address: string, name: string) =>
  [normalize(district), normalize(dong), normalize(address), normalize(name).replaceAll(" ", "")].join("|");

export async function listUnlocatedSeoulComplexes(pool: pg.Pool): Promise<SeoulComplex[]> {
  const { rows } = await pool.query<SeoulComplex>(
    `SELECT c.apt_seq AS "aptSeq", c.name, c.sgg_cd AS "sggCd", c.umd_nm AS "umdName", c.road_address AS "roadAddress"
     FROM complexes c
     WHERE c.sgg_cd = ANY($1::text[])
       AND EXISTS (SELECT 1 FROM active_trades t WHERE t.apt_seq = c.apt_seq)
       AND NOT EXISTS (SELECT 1 FROM complex_locations l WHERE l.apt_seq = c.apt_seq)
     ORDER BY c.apt_seq`,
    [Object.keys(SEOUL_DISTRICTS)],
  );
  return rows;
}

/** 서울시 OA-15818 JSON에서 단지명과 도로명주소가 일치하는 좌표를 찾는다. */
export function matchOpenAptLocations(complexes: SeoulComplex[], json: unknown): OpenAptLocation[] {
  const rows = (json as { DATA?: unknown } | null)?.DATA;
  if (!Array.isArray(rows) || rows.length === 0 || !rows.some((r) => typeof r?.apt_cd === "string")) {
    throw new Error("서울시 공동주택 아파트 정보(OA-15818) JSON 파일 형식이 아닙니다.");
  }
  const byAddress = new Map<string, Map<string, Omit<OpenAptLocation, "aptSeq">>>();
  for (const row of rows) {
    const { apt_cd: openAptCode, apt_nm: name, sgg_addr: district, emd_addr: dong,
      apt_rdn_addr: address, xcrd: x, ycrd: y } = row ?? {};
    if (typeof openAptCode !== "string" || !/^A\d+$/.test(openAptCode)) continue;
    if (typeof name !== "string" || typeof district !== "string" || typeof dong !== "string" || typeof address !== "string") continue;
    if (!["number", "string"].includes(typeof x) || !["number", "string"].includes(typeof y)) continue;
    const [lng, lat] = [Number(x), Number(y)];
    if (!(lng > 126.7 && lng < 127.25 && lat > 37.4 && lat < 37.75)) continue;
    const key = locationKey(district, dong, address, name);
    const candidates = byAddress.get(key) ?? new Map();
    candidates.set(`${openAptCode}:${lng}:${lat}`, { openAptCode, lng, lat });
    byAddress.set(key, candidates);
  }

  return complexes.flatMap(({ aptSeq, sggCd, umdName, roadAddress, name }) => {
    const district = SEOUL_DISTRICTS[sggCd];
    if (!district || !roadAddress) return [];
    const key = locationKey(district, umdName, `서울특별시 ${district} ${roadAddress}`, name);
    const matches = byAddress.get(key);
    if (matches?.size !== 1) return [];
    return [...matches.values()].map((match) => ({ aptSeq, ...match }));
  });
}

export async function saveOpenAptLocations(pool: pg.Pool, locations: OpenAptLocation[]): Promise<number> {
  const { rowCount } = await pool.query(
    `INSERT INTO complex_locations (apt_seq, lng, lat, source, source_ref)
     SELECT "aptSeq", lng, lat, 'seoul_openapt', "openAptCode"
     FROM jsonb_to_recordset($1::jsonb) AS t("aptSeq" text, lng float8, lat float8, "openAptCode" text)
     ON CONFLICT (apt_seq) DO NOTHING`,
    [JSON.stringify(locations)],
  );
  return rowCount ?? 0;
}
