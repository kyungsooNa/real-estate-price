import type { Metadata } from "next";
import { WatchList } from "./watch-list";

export const metadata: Metadata = { title: "관심 단지" };

export default function WatchPage() {
  return (
    <main>
      <h1>관심 단지</h1>
      <p className="muted">
        추가한 뒤에 새로 신고되거나 해제된 거래를 모아 봅니다. 목록은 이 브라우저에만 저장됩니다.
      </p>
      <WatchList />
    </main>
  );
}
