import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { Badge, ButtonLink, buttonClasses, CurtainLink, cx } from "@/ui";

import { Plate, PLATE_TITLE_ID, quietLink } from "./Plate";

// Картата накратко горе на началната страница — на мястото на поканата (StartBlock), когато има
// какво да се каже: кратко заглавие, каквото се знае, един златен бутон и тиха връзка. Без форми.
// Общият пробен профил носи знак „Пробен профил“ и изречението, че нищо не се записва.

export interface BriefLink {
  href: string;
  label: string;
}

export interface BriefCardProps {
  /** Малкият ред над заглавието. */
  eyebrow?: string;
  title: string;
  /** Златният бутон. Със starting пада завесата с този текст (само към планирането). */
  action: BriefLink & { starting?: string };
  /** Тихата връзка до него. */
  more?: BriefLink;
  isDemo?: boolean;
  /** Кратък ред под бутона (картата на върналия се посетител). */
  footer?: ReactNode;
  /** Само за мострата на /vizia: свое id на заглавието; бутонът и връзката не водят никъде. */
  sample?: { titleId: string };
  children?: ReactNode;
}

export function BriefCard({ eyebrow, title, action, more, isDemo = false, footer, sample, children }: BriefCardProps) {
  const titleId = sample?.titleId ?? PLATE_TITLE_ID;
  const Heading = sample ? "h3" : "h2";
  const wide = "w-full @min-[440px]:w-auto";
  return (
    <Plate>
      <section aria-labelledby={titleId} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          {eyebrow || isDemo ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {eyebrow ? <p className="text-13 font-bold uppercase tracking-[0.12em] text-main">{eyebrow}</p> : null}
              {isDemo ? <Badge tone="warning">{t("home.mine.demoMark")}</Badge> : null}
            </div>
          ) : null}
          <Heading id={titleId} className="font-display text-26 font-semibold text-main [overflow-wrap:anywhere]">
            {title}
          </Heading>
        </div>
        {children}
        <div className="flex flex-col gap-x-5 gap-y-1 pt-1 @min-[440px]:flex-row @min-[440px]:flex-wrap @min-[440px]:items-center">
          {sample ? (
            <span className={buttonClasses("primary", "lg", false, wide)}>{action.label}</span>
          ) : action.starting ? (
            <CurtainLink
              href={action.href}
              prefetch={false}
              starting={action.starting}
              className={buttonClasses("primary", "lg", false, wide)}
            >
              {action.label}
            </CurtainLink>
          ) : (
            <ButtonLink href={action.href} prefetch={false} size="lg" className={wide}>
              {action.label}
            </ButtonLink>
          )}
          {more ? (
            sample ? (
              <span className={cx(quietLink, "justify-center")}>{more.label}</span>
            ) : (
              <Link href={more.href} className={cx(quietLink, "justify-center hover:text-link-hover")}>
                {more.label}
              </Link>
            )
          ) : null}
        </div>
        {footer}
        {isDemo ? <p className="text-13 text-muted">{t("states.demoProfile")}</p> : null}
      </section>
    </Plate>
  );
}
