import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "아파트 실거래가", template: "%s | 아파트 실거래가" },
  description: "국토교통부 실거래가로 보는 아파트 단지별 거래 내역과 가격 추이",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <div className="shell">
          <header className="site-header">
            <Link href="/">아파트 실거래가</Link>
            <nav>
              <Link href="/find">조건 검색</Link>
              <Link href="/compare">단지 비교</Link>
              <Link href="/watch">관심 단지</Link>
            </nav>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
