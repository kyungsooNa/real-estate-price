"use client";

import { useRouter } from "next/navigation";

export function AreaSelect({ label, value, options }: {
  label: string;
  value: number;
  options: { area: number; count: number; href: string }[];
}) {
  const router = useRouter();
  return (
    <select
      aria-label={label} value={value}
      onChange={(e) => router.push(options[e.target.selectedIndex]!.href, { scroll: false })}
    >
      {options.map((o) => (
        <option key={o.area} value={o.area}>{o.area}㎡ ({o.count})</option>
      ))}
    </select>
  );
}
