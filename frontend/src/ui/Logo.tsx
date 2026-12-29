import Image from "next/image";
import Link from "next/link";

import { t } from "@/i18n";
import { routes } from "@/lib/routes";

import { cx } from "./cx";

// Логото: знакът XORA CORE и след него словото „svatbata“ + курсивно „MI“ в шрифта за заглавия.
// Знакът е картинката на собственика с махнат черен фон (public/brand/xora-core-sign.png,
// виж README.md там): показва се цял и квадратен — без изрязване, заобляне, сянка, подложка
// или преоцветяване. Тук се избира само колко е голям на екрана.
// Името ползва само токена brand — не се сменя с темата на ролята.

/** Файлът на знака и истинският му размер — квадрат с прозрачен фон. */
export const MAKER_SIGN = { src: "/brand/xora-core-sign.png", size: 1139 } as const;

/** Колко точки е знакът на най-широкия екран: от него Next.js избира колко голям файл да прати. */
const SIGN_SHOWN = 48;

/** Знакът XORA CORE — винаги цял и квадратен, върху каквото има под него. */
export function MakerSign({ className = "size-11 sm:size-12" }: { className?: string }) {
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
  /** false — само името, без знака пред него. */
  withSign?: boolean;
  /** null — без връзка. */
  href?: string | null;
  className?: string;
}) {
  const content = (
    <>
      {withSign ? <MakerSign /> : null}
      <span className="font-display text-26 font-bold leading-none text-brand">
        svatbata<span className="italic">MI</span>
      </span>
    </>
  );
  const classes = cx("inline-flex min-h-11 items-center gap-2 no-underline", className);
  if (href === null) return <span className={classes}>{content}</span>;
  return (
    <Link href={href} className={classes} aria-label={t("brand.homeLink")}>
      {content}
    </Link>
  );
}
