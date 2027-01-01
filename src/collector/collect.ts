import type pg from "pg";
import { fetchMonth, type ClientOptions } from "../molit/client";
import { MolitApiError } from "../molit/parse";
import { replaceMonth, type ReplaceResult } from "./store";

export interface CollectSummary {
  succeeded: string[];
  failed: string[];
  skipped: string[];
}

type CollectOptions = ClientOptions & { allowEmpty?: boolean; log?: (line: string) => void };

export async function collectMonths(
  pool: pg.Pool,
  sggCd: string,
  months: string[],
  options: CollectOptions,
): Promise<CollectSummary> {
  return (await collectDistricts(pool, [sggCd], months, options)).get(sggCd)!;
}

/** 한 번에 한 배치만 실행하고, 키·한도 등 API 오류가 나면 남은 구도 건너뛴다. */
export async function collectDistricts(
  pool: pg.Pool,
  districts: string[],
  monthsOf: string[] | ((sggCd: string) => string[]),
  options: CollectOptions,
): Promise<Map<string, CollectSummary>> {
  const log = options.log ?? (() => {});
  const summaries = new Map<string, CollectSummary>();
  let apiFailed = false;

  // 동시에 실행되면 먼저 받은 오래된 응답이 최신 데이터를 덮어쓸 수 있어 한 번에 하나만 실행한다.
  const lock = await pool.connect();
  let locked = false;
  try {
    const { rows } = await lock.query("SELECT pg_try_advisory_lock(hashtext('real-estate-price:collect')) AS ok");
    locked = rows[0].ok;
    if (!locked) throw new Error("다른 수집 작업이 실행 중입니다.");

    for (const sggCd of districts) {
      const summary: CollectSummary = { succeeded: [], failed: [], skipped: [] };
      summaries.set(sggCd, summary);
      const months = typeof monthsOf === "function" ? monthsOf(sggCd) : monthsOf;
      if (apiFailed) {
        summary.skipped = [...months];
        continue;
      }
      const prefix = districts.length === 1 ? "" : `${sggCd} `;
      for (const [index, dealYm] of months.entries()) {
        const startedAt = new Date();
        let result: ReplaceResult;
        try {
          const trades = await fetchMonth(sggCd, dealYm, options);
          result = await replaceMonth(pool, sggCd, dealYm, trades, { allowEmpty: options.allowEmpty, runStartedAt: startedAt });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          summary.failed.push(dealYm);
          await pool.query(
            `INSERT INTO collection_runs (sgg_cd, deal_ym, status, error, started_at)
             VALUES ($1, $2, 'failed', $3, $4)`,
            [sggCd, dealYm, message, startedAt],
          );
          log(`${prefix}${dealYm} 실패: ${message} (기존 데이터 유지)`);
          if (error instanceof MolitApiError) {
            apiFailed = true;
            summary.skipped = months.slice(index + 1);
            break;
          }
          continue;
        }
        summary.succeeded.push(dealYm);
        log(`${prefix}${dealYm} 성공: ${result.previousCount ?? "없음"} → ${result.count}건 (해제 ${result.cancelled}건, 변경 ${result.events}건)`);
      }
    }
    return summaries;
  } finally {
    // 연결 종료만으로는 해제 시점이 늦어 바로 이어지는 수집이 거부될 수 있으므로 직접 푼다.
    // 푸는 데 실패해도 연결을 닫으면 DB가 세션 잠금을 정리한다.
    if (locked) await lock.query("SELECT pg_advisory_unlock(hashtext('real-estate-price:collect'))").catch(() => {});
    lock.release(true);
  }
}
