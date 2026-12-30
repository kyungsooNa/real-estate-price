"use client";

import { useSyncExternalStore } from "react";

/** 이 브라우저에만 두는 값 하나. 저장이 막힌 브라우저에서도 화면은 열려야 하므로 오류를 던지지 않는다. */
export function browserStore(key: string) {
  const changed = `${key}-changed`; // storage 이벤트는 다른 탭에만 오므로 같은 탭에는 직접 알린다

  function subscribe(listener: () => void) {
    window.addEventListener("storage", listener);
    window.addEventListener(changed, listener);
    return () => {
      window.removeEventListener("storage", listener);
      window.removeEventListener(changed, listener);
    };
  }
  function read(): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  /** 저장이 막혀 있으면 false. null이면 지운다. */
  function write(value: string | null): boolean {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      return false;
    }
    window.dispatchEvent(new Event(changed));
    return true;
  }
  /** 저장된 값이 없으면 null, 서버 렌더링 중이라 알 수 없으면 undefined */
  const useValue = () => useSyncExternalStore<string | null | undefined>(subscribe, read, () => undefined);
  return { read, write, useValue };
}
