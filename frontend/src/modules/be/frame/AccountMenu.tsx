import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import type { Session } from "@/lib/session";

import { ActiveLink } from "./ActiveLink";

// Менюто след вход — според вида на профила.
// Личен (двойка): Моята сватба, Търсене на фирми, Профил. Фирма: Моята фирма, Профил.
// Избраното: светла подложка, букви в акцента и лента от 3 px вляво — не само цвят.

/** Видът на връзка в менюто — и мострата на /vizia ползва същите класове. */
export const MENU_ITEM_CLASSES = "flex min-h-11 items-center rounded-control px-3.5 font-semibold no-underline";
export const MENU_ITEM_ACTIVE_CLASSES =
  "relative bg-tint text-main before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-main hover:bg-tint hover:text-main";
const MENU_ITEM_IDLE_CLASSES = "text-ink hover:bg-tint hover:text-ink";

export function accountMenuItems(kind: Session["kind"]): Array<{ href: string; label: string }> {
  if (kind === "business") {
    return [
      { href: routes.myFirm, label: t("nav.account.myFirm") },
      { href: routes.profile, label: t("nav.account.profile") },
    ];
  }
  return [
    { href: routes.myWedding, label: t("nav.account.myWedding") },
    { href: routes.search, label: t("nav.account.search") },
    { href: routes.profile, label: t("nav.account.profile") },
  ];
}

export function AccountMenu({ session }: { session: Session }) {
  return (
    <nav
      aria-label={t("nav.account.menu")}
      className="flex flex-col gap-1 rounded-panel border border-line bg-surface p-3 shadow-card md:sticky md:top-4"
    >
      <p className="px-3.5 pb-1 text-13 text-muted [overflow-wrap:anywhere]">
        {t("nav.account.signedInAs", { email: session.user.email })}
      </p>
      <ul className="flex flex-col gap-1">
        {accountMenuItems(session.kind).map((item) => (
          <li key={item.href}>
            <ActiveLink
              href={item.href}
              className={MENU_ITEM_CLASSES}
              activeClassName={MENU_ITEM_ACTIVE_CLASSES}
              inactiveClassName={MENU_ITEM_IDLE_CLASSES}
            >
              {item.label}
            </ActiveLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
