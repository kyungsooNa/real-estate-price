"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatAreaGroup } from "../../src/area";
import { compareHref, MAX_COMPARE } from "../../src/compare";
import { formatAmount, formatDate, formatElapsed, formatFloor } from "../../src/format";
import { placeName } from "../../src/regions";
import { isSame, unseenEvents, type WatchItem } from "../../src/watchlist";
import { ComplexName } from "../complex-name";
import { LinkPending } from "../link-pending";
import { updateWatchlist } from "./use-watchlist";
import { useWatch } from "./watch-provider";

const LABELS = { new: "새 거래", cancelled: "거래 해제", removed: "정정·삭제" };

/** 화면을 다시 열 때 이보다 오래된 소식은 새로 받는다. */
const STALE_MS = 60_000;

function MoreEvents({ remaining, load }: { remaining: number; load: () => Promise<void> }) {
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  async function open() {
    setState("loading");
    try {
      await load();
      setState("idle");
    } catch {
      setState("error");
    }
  }
  return (
    <div className="actions">
      <button type="button" className="button" disabled={state === "loading"} onClick={open}>
        {state === "loading" ? "불러오는 중…" : `이전 소식 더 보기 (남은 ${remaining}건)`}
      </button>
      {state === "error" && <span role="alert">이전 소식을 불러오지 못했습니다. 다시 시도해 주세요.</span>}
    </div>
  );
}

export function WatchList() {
  const { items, key, data, failed, refresh, loadMore } = useWatch();
  useEffect(() => refresh(STALE_MS), [refresh]);
  const [picked, setPicked] = useState<string[]>([]);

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
        <button type="button" className="button" onClick={() => refresh(0)}>다시 시도</button>
      </p>
    );
  }
  if (!data || data.key !== key) return <p className="notice muted">불러오는 중입니다.</p>;

  const rows = items.map((item) => {
    const update = data.updates.find((u) => isSame(item, u));
    return { item, update, unseen: unseenEvents(item, data.updates) };
  });
  const keyOf = (item: WatchItem) => `${item.aptSeq}:${item.area}`;
  const comparable = rows.filter(({ update }) => update).length > 1;
  // 고른 뒤에 뺀 단지는 비교하지 않는다. 고른 순서대로 비교표에 놓는다.
  const chosen = picked.flatMap((k) => rows.find(({ item, update }) => update && keyOf(item) === k)?.item ?? []);
  const toggle = (item: WatchItem) => setPicked(
    chosen.some((c) => isSame(c, item)) ? chosen.filter((c) => !isSame(c, item)).map(keyOf) : [...chosen, item].map(keyOf),
  );
  const total = data.updates.reduce((sum, row) => sum + row.unreadCount, 0);
  const allLoaded = rows.every(({ update, unseen }) => !update || unseen.length === update.unreadCount);
  const remove = (target: WatchItem) => updateWatchlist((list) => list.filter((i) => !isSame(i, target)));
  const markSeen = () => updateWatchlist((list) => list.map((i) =>
    allLoaded && rows.some(({ item, unseen }) => unseen.length > 0 && isSame(item, i) && item.seen === i.seen)
      ? { ...i, seen: data.cursor } : i,
  ));

  return (
    <>
      <div className="section-head" style={{ marginTop: 16 }}>
        <p aria-live="polite">{total > 0 ? <strong>확인하지 않은 소식 {total}건</strong> : "새로운 소식이 없습니다."}</p>
        {total > 0 && <button type="button" className="button" disabled={!allLoaded} onClick={markSeen}>모두 확인</button>}
      </div>
      {!allLoaded && <p className="muted">이전 소식까지 모두 펼치면 읽음으로 표시할 수 있습니다.</p>}
      {rows.map(({ item, update, unseen }) => (
        <section className="card" key={`${item.aptSeq}:${item.area}`}>
          <div className="watch-head">
            <div>
              {update ? (
                <>
                  <h2><Link href={`/complexes/${encodeURIComponent(item.aptSeq)}?area=${item.area}`}><ComplexName name={update.name} /></Link></h2>
                  <p className="muted">{placeName(update)} {update.jibun} · 전용 {formatAreaGroup(item.area)}</p>
                  {update.latestDeal ? (
                    <>
                      <p className="amount">{formatAmount(update.latestDeal.amountManwon)}</p>
                      <p className="muted">
                        최근 실거래 {formatDate(update.latestDeal.dealDate)} ({formatElapsed(update.latestDeal.dealDate)}) · <span className="nowrap">{update.latestDeal.areaM2}㎡ · {formatFloor(update.latestDeal.floor)}</span>
                      </p>
                    </>
                  ) : (
                    <p>유효 거래 없음</p>
                  )}
                </>
              ) : (
                <p className="muted">단지를 찾을 수 없습니다. (전용 {formatAreaGroup(item.area)})</p>
              )}
            </div>
            <button type="button" className="button" aria-label={`${update?.name ?? "단지"} ${formatAreaGroup(item.area)} 관심 단지에서 빼기`} onClick={() => remove(item)}>
              빼기
            </button>
          </div>
          {comparable && update && (
            <label className="pick">
              <input
                type="checkbox" checked={chosen.some((c) => isSame(c, item))} onChange={() => toggle(item)}
                disabled={chosen.length >= MAX_COMPARE && !chosen.some((c) => isSame(c, item))}
              />
              <span>비교에 담기<span className="sr-only"> {update.name} {formatAreaGroup(item.area)}</span></span>
            </label>
          )}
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
          {update && unseen.length < update.unreadCount && (
            <MoreEvents remaining={update.unreadCount - unseen.length} load={() => loadMore(item, update, data)} />
          )}
        </section>
      ))}
      {comparable && chosen.length > 0 && (
        <div className="compare-bar" role="region" aria-label="비교할 단지">
          <p aria-live="polite">{chosen.length < 2 ? "한 곳 더 고르면 비교할 수 있습니다." : `${chosen.length}곳 고름 (최대 ${MAX_COMPARE}곳)`}</p>
          {chosen.length > 1 && <Link className="button" href={compareHref(chosen)}>비교하기<LinkPending /></Link>}
        </div>
      )}
    </>
  );
}
