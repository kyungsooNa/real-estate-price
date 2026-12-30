import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createPool } from "../src/db";
import { listUnlocatedSeoulComplexes, matchOpenAptLocations, saveOpenAptLocations } from "../src/openapt-locations";

async function main() {
  const { values } = parseArgs({
    options: { file: { type: "string" }, "dry-run": { type: "boolean" } },
  });
  if (!values.file) throw new Error("사용법: npm run openapt:locations -- --file <OA-15818 JSON> [--dry-run]");
  const data: unknown = JSON.parse(await readFile(values.file, "utf8"));
  const pool = createPool();
  try {
    const complexes = await listUnlocatedSeoulComplexes(pool);
    const matches = matchOpenAptLocations(complexes, data);
    console.log(`좌표가 없는 단지 ${complexes.length}곳 중 서울시 자료에서 ${matches.length}곳의 좌표를 확인했습니다.`);
    const byId = new Map(matches.map((match) => [match.aptSeq, match]));
    for (const complex of complexes) {
      const found = byId.get(complex.aptSeq);
      console.log(`  ${complex.name} (${complex.roadAddress ?? "도로명주소 없음"}) ${found?.openAptCode ?? "일치하는 좌표 없음"}`);
    }
    if (values["dry-run"]) console.log("점검만 했으며 저장하지 않았습니다.");
    else console.log(`${await saveOpenAptLocations(pool, matches)}곳의 위치를 저장했습니다.`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
