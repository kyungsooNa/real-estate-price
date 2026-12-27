"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LinkPending } from "./link-pending";

export function NavLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} aria-current={usePathname() === href ? "page" : undefined}>
      {children}<LinkPending />
    </Link>
  );
}
