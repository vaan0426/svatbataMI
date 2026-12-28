import Link from "next/link";

import { t } from "@/i18n";
import { routes } from "@/lib/routes";

import { cx } from "./cx";

// Логото: двете преплетени халки и словото „svatbata“ + курсивно „MI“ в шрифта за заглавия.
// Цветовете му идват само от токените brand и brand-gold — не се сменят с темата на ролята.
// Подзаглавието е brand.tagline — сменя се само в речника.

export function Rings({ className = "h-6 w-9" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 72 48" className={className} fill="none" strokeWidth="4">
      <circle cx="26" cy="24" r="18" className="stroke-brand-gold" />
      <circle cx="46" cy="24" r="18" className="stroke-brand" />
    </svg>
  );
}

export function Logo({
  withTagline = true,
  href = routes.home,
  className,
}: {
  withTagline?: boolean;
  /** null — без връзка. */
  href?: string | null;
  className?: string;
}) {
  const content = (
    <>
      <span className="flex items-center gap-2">
        <Rings />
        <span className="font-display text-26 font-bold leading-none text-brand">
          svatbata<span className="italic">MI</span>
        </span>
      </span>
      {withTagline ? (
        <span className="text-12 font-semibold uppercase tracking-[0.1em] text-muted">
          {t("brand.tagline")}
        </span>
      ) : null}
    </>
  );
  const classes = cx("inline-flex min-h-11 flex-col justify-center gap-1 no-underline", className);
  if (href === null) return <span className={classes}>{content}</span>;
  return (
    <Link href={href} className={classes} aria-label={t("brand.homeLink")}>
      {content}
    </Link>
  );
}
