"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { formatAreaGroup } from "../src/area";

export function AreaSelect({ label, value, options, compact = false }: {
  label: string;
  value: number;
  /** 좁은 칸에서 건수가 잘리지 않게, 고른 면적에는 건수를 붙이지 않는다. */
  compact?: boolean;
  options: { area: number; count: number; href: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shown, show] = useOptimistic(value); // 새 화면을 불러오는 동안에도 고른 면적을 보여준다
  return (
    <select
      aria-label={label} value={shown} aria-busy={pending}
      onChange={(e) => {
        const next = options[e.target.selectedIndex]!;
        startTransition(() => {
          show(next.area);
          router.push(next.href, { scroll: false });
        });
      }}
    >
      {options.map((o) => (
        <option key={o.area} value={o.area}>{formatAreaGroup(o.area)}{!(compact && o.area === shown) && ` (${o.count})`}</option>
      ))}
    </select>
  );
}
