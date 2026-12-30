"use client";

import Link from "next/link";
import { useEffect } from "react";
import { parseLastFind } from "../../src/find";
import { browserStore } from "../browser-store";
import { LinkPending } from "../link-pending";

const store = browserStore("last-find");

/** 결과가 나온 조건을 기억한다. */
export function RememberFind({ query, label }: { query: string; label: string }) {
  useEffect(() => void store.write(JSON.stringify({ query, label })), [query, label]);
  return null;
}

/** 조건 없이 들어왔을 때 지난 조건으로 바로 가게 한다. */
export function LastFind() {
  const last = parseLastFind(store.useValue() ?? null);
  if (!last) return null;
  return (
    <p className="chips">
      <Link href={`/find?${last.query}`}>지난 조건: {last.label}<LinkPending /></Link>
    </p>
  );
}
