"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatAreaGroup } from "../../src/area";
import { formatAmount, formatDate, formatFloor } from "../../src/format";
import type { WatchUpdate } from "../../src/queries";
import { isSame, type WatchItem } from "../../src/watchlist";
import { updateWatchlist, useWatchlist } from "./use-watchlist";

const LABELS = { new: "새 거래", cancelled: "거래 해제", removed: "정정·삭제" };

interface Loaded {
  key: string;
  cursor: number;
  updates: WatchUpdate[];
}

export function WatchList() {
  const items = useWatchlist();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = items?.map((i) => `${i.aptSeq}:${i.area}`).join(",") ?? "";

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    setFailed(false);
    fetch(`/api/watch?${new URLSearchParams(key.split(",").map((item) => ["item", item]))}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        setData({ key, ...(await response.json()) });
      })
      .catch(() => !controller.signal.aborted && setFailed(true));
    return () => controller.abort();
  }, [key, attempt]);

  if (items === null) return <p className="notice muted">불러오는 중입니다.</p>;
  if (items.length === 0) {
    return (
      <p className="notice">
        아직 관심 단지가 없습니다. <Link href="/">단지를 검색</Link>해 상세 화면에서 추가해 보세요.
      </p>
    );
  }
  if (failed) {
    return (
      <p className="notice" role="alert">
        소식을 불러오지 못했습니다.{" "}
        <button type="button" className="button" onClick={() => setAttempt((n) => n + 1)}>다시 시도</button>
      </p>
    );
  }
  if (!data) return <p className="notice muted">불러오는 중입니다.</p>;

  const rows = items.map((item) => {
    const update = data.updates.find((u) => isSame(item, u));
    return { item, update, unseen: update?.events.filter((e) => e.id > item.seen) ?? [] };
  });
  // 목록이 막 바뀌어 아직 받지 못한 항목은 "찾을 수 없음"으로 보이지 않게 한다.
  const loading = data.key !== key;
  const total = rows.reduce((sum, r) => sum + r.unseen.length, 0);
  const remove = (target: WatchItem) => updateWatchlist((list) => list.filter((i) => !isSame(i, target)));
  const markSeen = () => updateWatchlist((list) => list.map((i) => ({ ...i, seen: Math.max(i.seen, data.cursor) })));

  return (
    <>
      <div className="section-head" style={{ marginTop: 16 }}>
        <p aria-live="polite">{total > 0 ? <strong>확인하지 않은 소식 {total}건</strong> : "새로운 소식이 없습니다."}</p>
        {total > 0 && <button type="button" className="button" onClick={markSeen}>모두 확인</button>}
      </div>
      {rows.map(({ item, update, unseen }) => (
        <section className="card" key={`${item.aptSeq}:${item.area}`}>
          <div className="watch-head">
            <div>
              {update ? (
                <>
                  <h2><Link href={`/complexes/${encodeURIComponent(item.aptSeq)}?area=${item.area}`}>{update.name}</Link></h2>
                  <p className="muted">{update.umdName} {update.jibun} · 전용 {formatAreaGroup(item.area)}</p>
                  <p>
                    {update.latestDeal
                      ? `최근 실거래 ${formatAmount(update.latestDeal.amountManwon)} · ${formatDate(update.latestDeal.dealDate)} · ${update.latestDeal.areaM2}㎡ · ${formatFloor(update.latestDeal.floor)}`
                      : "유효 거래 없음"}
                  </p>
                </>
              ) : (
                <p className="muted">{loading ? "불러오는 중입니다." : `단지를 찾을 수 없습니다. (전용 ${formatAreaGroup(item.area)})`}</p>
              )}
            </div>
            <button type="button" className="button" aria-label={`${update?.name ?? "단지"} ${formatAreaGroup(item.area)} 관심 단지에서 빼기`} onClick={() => remove(item)}>
              빼기
            </button>
          </div>
          {unseen.length > 0 && (
            <ul className="events" aria-label="확인하지 않은 소식">
              {unseen.map((e) => (
                <li key={e.id}>
                  <span className="badge">{LABELS[e.type]}</span>
                  <strong>{e.type === "new" ? formatAmount(e.amountManwon) : <s>{formatAmount(e.amountManwon)}</s>}</strong>
                  <span className="muted">{formatDate(e.dealDate)} 계약 · {e.areaM2}㎡ · {formatFloor(e.floor)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
