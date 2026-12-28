import type { ReactNode } from "react";

import { cx } from "./cx";
import { RoseSprig } from "./Roses";

// Заглавие на раздел с малка нарисувана клонка. align="left": клонката е вдясно и се крие
// на телефон; align="center": клонката е над заглавието. accent е кратка ръкописна дума-две.

export function SectionHeading({
  id,
  title,
  lead,
  accent,
  align = "left",
  ornament = true,
  as: Heading = "h2",
  className,
}: {
  /** id на заглавието — за aria-labelledby на раздела. */
  id?: string;
  title: ReactNode;
  lead?: ReactNode;
  accent?: ReactNode;
  align?: "left" | "center";
  ornament?: boolean;
  as?: "h2" | "h3";
  className?: string;
}) {
  const center = align === "center";
  return (
    <div className={cx("flex", center ? "flex-col items-center gap-3 text-center" : "items-end justify-between gap-6", className)}>
      {center && ornament ? <RoseSprig className="h-auto w-52" /> : null}
      <div className={cx("flex min-w-0 flex-col gap-2", center && "items-center")}>
        {accent ? <p className="font-script text-26 leading-none text-rose">{accent}</p> : null}
        <Heading id={id} className="font-display text-26 font-semibold text-main sm:text-34">
          {title}
        </Heading>
        {lead ? <p className="max-w-lead text-16 text-muted">{lead}</p> : null}
      </div>
      {!center && ornament ? <RoseSprig className="hidden h-auto w-52 shrink-0 sm:block" /> : null}
    </div>
  );
}
