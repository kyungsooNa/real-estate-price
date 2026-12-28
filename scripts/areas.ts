import { reportAreas } from "../src/area-report";
import { createPool } from "../src/db";

const pool = createPool();
try {
  console.log(await reportAreas(pool));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
