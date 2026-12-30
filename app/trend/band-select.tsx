"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";

/** 고르면 바로 그 면적대의 화면으로 간다. */
export function BandSelect({ value, options }: { value: string; options: { key: string; label: string; href: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shown, show] = useOptimistic(value);
  return (
    <label className="band">
      <span className="muted">전용면적</span>
      <select
        value={shown} aria-busy={pending}
        onChange={(e) => {
          const next = options[e.target.selectedIndex]!;
          startTransition(() => {
            show(next.key);
            router.push(next.href, { scroll: false });
          });
        }}
      >
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
    </label>
  );
}
