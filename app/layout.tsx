import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "아파트 실거래가" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body style={{ fontFamily: "system-ui, sans-serif", maxWidth: 720, margin: "0 auto", padding: 16 }}>
        {children}
      </body>
    </html>
  );
}
