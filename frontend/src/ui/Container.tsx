import type { ElementType, ReactNode } from "react";

import { cx } from "./cx";

/** Съдържанието е най-много 1200 px широко, с отстъп отстрани (16 px на телефон). */
export function Container({
  as: Tag = "div",
  className,
  children,
}: {
  as?: ElementType;
  className?: string;
  children: ReactNode;
}) {
  return <Tag className={cx("mx-auto w-full max-w-content px-4 sm:px-6 lg:px-8", className)}>{children}</Tag>;
}
