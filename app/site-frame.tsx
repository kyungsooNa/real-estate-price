"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { browserStore } from "./browser-store";
import { NavLink } from "./nav-link";
import { WatchBadge } from "./watch/watch-provider";

const store = browserStore("menu");
const WIDE = "(min-width: 960px)";

const MenuIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
);

/**
 * 왼쪽 메뉴와 본문. 넓은 화면에서는 본문 옆에 붙어 접고 펼 수 있고(이 브라우저에 기억),
 * 좁은 화면에서는 버튼을 눌렀을 때만 본문 위로 열린다.
 */
export function SiteFrame({ localSystem, children }: { localSystem: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);

  useEffect(() => setCollapsed(document.documentElement.dataset.menu === "closed"), []);
  useEffect(() => setDrawer(false), [pathname]);
  useEffect(() => {
    if (!drawer) return;
    closer.current?.focus();
    const wide = window.matchMedia(WIDE);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeDrawer(); };
    const onWide = () => setDrawer(false);
    window.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      window.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
    };
  }, [drawer]);

  function closeDrawer() {
    setDrawer(false);
    // 열려 있는 동안 본문은 초점을 받지 못하므로 다시 그린 뒤에 돌려준다.
    requestAnimationFrame(() => opener.current?.focus());
  }
  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    document.documentElement.dataset.menu = next ? "closed" : "open";
    store.write(next ? "closed" : null);
  }
  /** 다른 화면으로 갈 때는 그 화면이 준비되면 닫히고, 지금 화면이면 바로 닫는다. */
  function onMenuClick(e: MouseEvent<HTMLElement>) {
    const link = (e.target as Element).closest("a");
    if (link?.origin === location.origin && link.pathname === pathname) setDrawer(false);
  }

  return (
    <div className="frame" data-drawer={drawer || undefined}>
      {drawer && <div className="backdrop" onClick={closeDrawer} />}
      <aside className="sidebar" onClick={onMenuClick}>
        <div className="sidebar-head">
          <button
            ref={closer} type="button" className="menu-button" aria-controls="site-menu"
            aria-expanded={drawer || !collapsed}
            onClick={drawer ? closeDrawer : toggleSidebar}
          >
            <MenuIcon /><span className="sr-only">{drawer || !collapsed ? "메뉴 닫기" : "메뉴 열기"}</span>
            <span className="when-closed"><WatchBadge /></span>
          </button>
          <Link href="/" className="brand">아파트 실거래가</Link>
        </div>
        <nav id="site-menu" aria-label="주요 메뉴">
          <NavLink href="/find">조건 검색</NavLink>
          <NavLink href="/trend">시세 동향</NavLink>
          <NavLink href="/compare">단지 비교</NavLink>
          <NavLink href="/watch" badge={<WatchBadge />}>관심 단지</NavLink>
          {localSystem && <a href="http://127.0.0.1:3001/">시스템 관리</a>}
        </nav>
      </aside>
      <div className="content" inert={drawer}>
        <div className="shell">
          <header className="site-header">
            <button
              ref={opener} type="button" className="menu-button" aria-controls="site-menu" aria-expanded={drawer}
              onClick={() => setDrawer(true)}
            >
              <MenuIcon /><span className="sr-only">메뉴 열기</span><WatchBadge />
            </button>
            <Link href="/" className="brand">아파트 실거래가</Link>
          </header>
          {children}
        </div>
      </div>
    </div>
  );
}
