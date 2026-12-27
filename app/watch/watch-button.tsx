"use client";

import { useState } from "react";
import { isSame, MAX_WATCH } from "../../src/watchlist";
import { updateWatchlist, useWatchlist } from "./use-watchlist";

export function WatchButton({ aptSeq, area, cursor }: { aptSeq: string; area: number; cursor: number }) {
  const items = useWatchlist();
  const [message, setMessage] = useState("");
  const target = { aptSeq, area };
  const watching = items?.some((i) => isSame(i, target)) ?? false;

  function toggle() {
    if (!watching && items!.length >= MAX_WATCH) {
      return setMessage(`관심 단지는 ${MAX_WATCH}개까지 저장할 수 있습니다.`);
    }
    const saved = updateWatchlist((list) => {
      const others = list.filter((i) => !isSame(i, target));
      return watching ? others : [...others, { ...target, seen: cursor }];
    });
    setMessage(saved ? "" : "브라우저 설정 때문에 저장하지 못했습니다.");
  }

  return (
    <>
      <button type="button" className="button" aria-pressed={watching} disabled={items === null} onClick={toggle}>
        {watching ? "★ 관심 단지" : "☆ 관심 단지에 추가"}
      </button>
      {message && <span className="muted" role="alert">{message}</span>}
    </>
  );
}
