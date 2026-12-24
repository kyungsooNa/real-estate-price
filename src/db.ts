import pg from "pg";

// date는 시간대 변환 없이 'YYYY-MM-DD' 문자열로 받는다.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export function createPool(connectionString = process.env.DATABASE_URL, options?: string) {
  if (!connectionString) throw new Error("DATABASE_URL이 설정되지 않았습니다.");
  const pool = new pg.Pool({ connectionString, options });
  // 유휴 연결이 끊겨도 프로세스가 죽지 않게 한다. 다음 쿼리는 새 연결을 쓴다.
  pool.on("error", (error) => console.error("DB 유휴 연결 오류:", error.message));
  return pool;
}

const shared = globalThis as typeof globalThis & { appPool?: pg.Pool };

/** 웹 요청이 함께 쓰는 풀. 개발 서버가 모듈을 다시 읽어도 하나만 유지한다. */
export function getPool(): pg.Pool {
  return (shared.appPool ??= createPool());
}
