"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { LinkPending } from "./link-pending";

export function NavLink({ href, badge, children }: { href: string; badge?: ReactNode; children: string }) {
  return (
    <Link href={href} aria-current={usePathname() === href ? "page" : undefined}>
      {children}{badge}<LinkPending />
    </Link>
  );
}
