"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatAmount, formatDate, formatFloor } from "../../src/format";
import type { WatchUpdate } from "../../src/queries";
import { isSame, watchParams, type WatchItem } from "../../src/watchlist";
import { updateWatchlist, useWatchlist } from "./use-watchlist";

const LABELS = { new: "새 거래", cancelled: "거래 해제", removed: "정정·삭제" };

interface Loaded {
  key: string;
  cursor: number;
  updates: WatchUpdate[];
}

async function fetchUpdates(query: string, signal?: AbortSignal): Promise<Omit<Loaded, "key">> {
  const response = await fetch(`/api/watch?${query}`, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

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
  const items = useWatchlist();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = watchParams(items ?? []).toString();

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    setFailed(false);
    fetchUpdates(key, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setData({ key, ...result }); })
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
  if (!data || data.key !== key) return <p className="notice muted">불러오는 중입니다.</p>;

  const rows = items.map((item) => {
    const update = data.updates.find((u) => isSame(item, { aptSeq: u.aptSeq, area: u.areaM2 }));
    return { item, update, unseen: update?.events ?? [] };
  });
  const total = data.updates.reduce((sum, update) => sum + update.unreadCount, 0);
  const allLoaded = data.updates.every((update) => update.events.length === update.unreadCount);
  const remove = (target: WatchItem) => updateWatchlist((list) => list.filter((i) => !isSame(i, target)));
  const markSeen = () => updateWatchlist((list) => list.map((i) =>
    allLoaded && rows.some(({ item, unseen }) => unseen.length > 0 && isSame(item, i) && item.seen === i.seen)
      ? { ...i, seen: data.cursor } : i,
  ));

  async function loadMore(item: WatchItem, update: WatchUpdate, snapshot: Loaded) {
    const before = update.events.at(-1)!.id;
    const params = watchParams([item]);
    params.set("cursor", String(snapshot.cursor));
    params.set("before", String(before));
    const { updates } = await fetchUpdates(params.toString());
    const older = updates[0]?.events;
    if (!older?.length) throw new Error("이전 소식이 없습니다.");
    setData((current) => {
      if (!current || current.key !== snapshot.key || current.cursor !== snapshot.cursor) return current;
      return { ...current, updates: current.updates.map((row) =>
        row.aptSeq === item.aptSeq && row.areaM2 === item.area && row.events.at(-1)?.id === before
          ? { ...row, events: [...row.events, ...older] } : row,
      ) };
    });
  }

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
                  <h2><Link href={`/complexes/${encodeURIComponent(item.aptSeq)}?area=${item.area}`}>{update.name}</Link></h2>
                  <p className="muted">{update.umdName} {update.jibun} · 전용 {item.area}㎡</p>
                  <p>
                    {update.latestDeal
                      ? `최근 실거래 ${formatAmount(update.latestDeal.amountManwon)} · ${formatDate(update.latestDeal.dealDate)} · ${formatFloor(update.latestDeal.floor)}`
                      : "유효 거래 없음"}
                  </p>
                </>
              ) : (
                <p className="muted">단지를 찾을 수 없습니다. (전용 {item.area}㎡)</p>
              )}
            </div>
            <button type="button" className="button" aria-label={`${update?.name ?? "단지"} ${item.area}㎡ 관심 단지에서 빼기`} onClick={() => remove(item)}>
              빼기
            </button>
          </div>
          {unseen.length > 0 && (
            <ul className="events" aria-label="확인하지 않은 소식">
              {unseen.map((e) => (
                <li key={e.id}>
                  <span className="badge">{LABELS[e.type]}</span>
                  <strong>{e.type === "new" ? formatAmount(e.amountManwon) : <s>{formatAmount(e.amountManwon)}</s>}</strong>
                  <span className="muted">{formatDate(e.dealDate)} 계약 · {formatFloor(e.floor)}</span>
                </li>
              ))}
            </ul>
          )}
          {update && unseen.length < update.unreadCount && (
            <MoreEvents remaining={update.unreadCount - unseen.length} load={() => loadMore(item, update, data)} />
          )}
        </section>
      ))}
    </>
  );
}
