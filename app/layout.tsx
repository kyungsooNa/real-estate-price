import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { NavLink } from "./nav-link";
import { WatchBadge, WatchProvider } from "./watch/watch-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "아파트 실거래가", template: "%s | 아파트 실거래가" },
  description: "국토교통부 실거래가로 보는 아파트 단지별 거래 내역과 가격 추이",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <WatchProvider>
          <div className="shell">
            <header className="site-header">
              <Link href="/">아파트 실거래가</Link>
              <nav aria-label="주요 메뉴">
                <NavLink href="/find">조건 검색</NavLink>
                <NavLink href="/compare">단지 비교</NavLink>
                <NavLink href="/watch" badge={<WatchBadge />}>관심 단지</NavLink>
                {process.env.ESTATE_LOCAL_SYSTEM === "1" &&
                  <a href="http://127.0.0.1:3001/" target="_blank" rel="noreferrer">시스템 관리</a>}
              </nav>
            </header>
            {children}
            <footer className="site-footer muted">
              <p>
                실거래가 자료:{" "}
                <a href="https://www.data.go.kr/data/15126468/openapi.do" target="_blank" rel="noreferrer">국토교통부 아파트 매매 실거래가</a>
              </p>
              <p>신고된 거래는 나중에 정정되거나 해제될 수 있습니다. 참고용으로만 봐 주세요.</p>
            </footer>
          </div>
        </WatchProvider>
      </body>
    </html>
  );
}
