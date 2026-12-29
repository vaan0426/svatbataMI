import Image from "next/image";
import Link from "next/link";

import { t } from "@/i18n";
import { routes } from "@/lib/routes";

import { cx } from "./cx";

// Логото: двете преплетени халки и словото „svatbata“ + курсивно „MI“ в шрифта за заглавия.
// Цветовете му идват само от токените brand и brand-gold — не се сменят с темата на ролята.
// Под името стои знакът XORA CORE — картинката на собственика (public/brand/xora-core.png,
// виж README.md там). Показва се цялата, квадратна (1 към 1): без изрязване, заобляне,
// сянка или преоцветяване. Тук се избира само колко е голяма на екрана.

/** Файлът на знака и истинският му размер — квадрат. */
export const MAKER_SIGN = { src: "/brand/xora-core.png", size: 1254 } as const;

/** Колко точки е знакът на най-широкия екран: от него Next.js избира колко голям файл да прати. */
const SIGN_SHOWN = 56;

export function Rings({ className = "h-6 w-9" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 72 48" className={className} fill="none" strokeWidth="4">
      <circle cx="26" cy="24" r="18" className="stroke-brand-gold" />
      <circle cx="46" cy="24" r="18" className="stroke-brand" />
    </svg>
  );
}

/** Знакът XORA CORE — винаги цял и квадратен. */
export function MakerSign({ className = "size-12 sm:size-14" }: { className?: string }) {
  return (
    <Image
      src={MAKER_SIGN.src}
      width={SIGN_SHOWN}
      height={SIGN_SHOWN}
      alt={t("brand.makerSign")}
      loading="eager"
      className={cx("aspect-square shrink-0 object-contain", className)}
    />
  );
}

export function Logo({
  withSign = true,
  href = routes.home,
  className,
}: {
  /** false — само името, без знака под него. */
  withSign?: boolean;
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
      {withSign ? <MakerSign /> : null}
    </>
  );
  const classes = cx("inline-flex min-h-11 flex-col justify-center gap-1.5 no-underline", className);
  if (href === null) return <span className={classes}>{content}</span>;
  return (
    <Link href={href} className={classes} aria-label={t("brand.homeLink")}>
      {content}
    </Link>
  );
}
