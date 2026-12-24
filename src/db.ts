import pg from "pg";

// date는 시간대 변환 없이 'YYYY-MM-DD' 문자열로 받는다.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export function createPool(connectionString = process.env.DATABASE_URL, options?: string) {
  if (!connectionString) throw new Error("DATABASE_URL이 설정되지 않았습니다.");
  return new pg.Pool({ connectionString, options });
}
