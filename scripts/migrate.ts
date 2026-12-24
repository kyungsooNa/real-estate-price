import { createPool } from "../src/db";
import { migrate } from "../src/migrate";

const pool = createPool();
try {
  const applied = await migrate(pool);
  console.log(applied.length ? `적용: ${applied.join(", ")}` : "적용할 마이그레이션이 없습니다.");
} finally {
  await pool.end();
}
