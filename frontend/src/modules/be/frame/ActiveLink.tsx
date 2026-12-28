"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { cx } from "@/ui";

/** Връзка в меню, която знае дали е текущата страница (aria-current="page"). */
export function ActiveLink({
  href,
  className,
  activeClassName,
  inactiveClassName,
  children,
}: {
  href: string;
  className?: string;
  activeClassName?: string;
  /** Само за останалите връзки — за да не се борят два цвята в един клас. */
  inactiveClassName?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cx(className, active ? activeClassName : inactiveClassName)}>
      {children}
    </Link>
  );
}
