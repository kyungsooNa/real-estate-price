import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SiteFrame } from "./site-frame";
import { WatchProvider } from "./watch/watch-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "아파트 실거래가", template: "%s | 아파트 실거래가" },
  description: "국토교통부 실거래가로 보는 아파트 단지별 거래 내역과 가격 추이",
};

/** 접어 둔 메뉴가 펼쳐졌다 접히며 깜빡이지 않게, 화면을 그리기 전에 상태를 되살린다. */
const RESTORE_MENU = `try{if(localStorage.getItem("menu")==="closed")document.documentElement.dataset.menu="closed"}catch{}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: RESTORE_MENU }} />
        <WatchProvider>
          <SiteFrame localSystem={process.env.ESTATE_LOCAL_SYSTEM === "1"}>
            {children}
            <footer className="site-footer muted">
              <p>
                실거래가 자료:{" "}
                <a href="https://www.data.go.kr/data/15126468/openapi.do" target="_blank" rel="noreferrer">국토교통부 아파트 매매 실거래가</a>
              </p>
              <p>신고된 거래는 나중에 정정되거나 해제될 수 있습니다. 참고용으로만 봐 주세요.</p>
            </footer>
          </SiteFrame>
        </WatchProvider>
      </body>
    </html>
  );
}
