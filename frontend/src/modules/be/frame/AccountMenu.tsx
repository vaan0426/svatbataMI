import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import type { Session } from "@/lib/session";

import { ActiveLink } from "./ActiveLink";

// Менюто след вход — според вида на профила.
// Личен (двойка): Моята сватба, Търсене на фирми, Профил. Фирма: Моята фирма, Профил.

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
      className="flex flex-col gap-1 rounded-panel border border-line bg-surface p-3 md:sticky md:top-4"
    >
      <p className="px-3.5 pb-1 text-13 text-muted [overflow-wrap:anywhere]">
        {t("nav.account.signedInAs", { email: session.user.email })}
      </p>
      <ul className="flex flex-col gap-1">
        {accountMenuItems(session.kind).map((item) => (
          <li key={item.href}>
            <ActiveLink
              href={item.href}
              className="flex min-h-11 items-center rounded-control px-3.5 font-semibold text-ink no-underline hover:bg-tint hover:text-ink"
              activeClassName="bg-main font-bold text-white hover:bg-main hover:text-white"
            >
              {item.label}
            </ActiveLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
