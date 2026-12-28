import Link from "next/link";

import { t } from "@/i18n";
import { routes } from "@/lib/routes";

import { cx } from "./cx";

// Логото: двете преплетени халки и словото „svatbata“ + курсивно „MI“ (Philosopher).
// tone "light" — на светъл фон („MI“ лилаво); "dark" — на тъмен фон (бяло, „MI“ златно).
// Подзаглавието е brand.tagline — сменя се само в речника.

export function Rings({ className = "h-6 w-9", dark = false }: { className?: string; dark?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 72 48" className={className} fill="none" strokeWidth="4">
      <circle cx="26" cy="24" r="18" stroke="#F0B429" />
      <circle cx="46" cy="24" r="18" stroke={dark ? "#EADFF0" : "#5B2A6E"} />
    </svg>
  );
}

export function Logo({
  tone = "light",
  withTagline = true,
  href = routes.home,
  className,
}: {
  tone?: "light" | "dark";
  withTagline?: boolean;
  /** null — без връзка. */
  href?: string | null;
  className?: string;
}) {
  const dark = tone === "dark";
  const content = (
    <>
      <span className="flex items-center gap-2">
        <Rings dark={dark} />
        <span className={cx("font-display text-26 font-bold leading-none", dark ? "text-white" : "text-ink")}>
          svatbata<span className={cx("italic", dark ? "text-gold" : "text-main")}>MI</span>
        </span>
      </span>
      {withTagline ? (
        <span className={cx("text-12 font-semibold uppercase tracking-[0.1em]", dark ? "text-on-dark" : "text-muted")}>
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
