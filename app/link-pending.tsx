"use client";

import { useLinkStatus } from "next/link";

/** 누른 링크의 화면을 불러오는 동안 표시한다. Link 안에 둔다. */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return <span className="pending" data-pending={pending || undefined} aria-hidden="true" />;
}
