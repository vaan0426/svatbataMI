import Link from "next/link";
import { Suspense } from "react";

import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import { getSessionState } from "@/lib/session";
import { ButtonLink, Container, Logo } from "@/ui";

import { SignOutButton } from "../auth/SignOutButton";

import { MobileMenu } from "./MobileMenu";

// Горната лента на целия сайт: лого, основните връзки и входът.
// Посетител: „Вход“ и златната „Регистрация“. Влязъл: „Профил“ и „Изход“.
// „Моята сватба“ е вече в основните връзки, затова двойката я вижда само веднъж. За профил на фирма
// на нейно място стои „Моята фирма“.
// Менюто в ред се показва от 1024 px; под това е бутонът „Меню“ (иначе връзките не се побират).

const linkClass = "inline-flex min-h-11 items-center rounded-control px-3.5 font-semibold text-ink no-underline hover:text-main";

function NavLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className={linkClass}>
      {label}
    </Link>
  );
}

/** Средната връзка: за фирма — „Моята фирма“, за всички други — „Моята сватба“. */
async function OwnLink() {
  const state = await getSessionState();
  return state.status === "signed-in" && state.session.kind === "business" ? (
    <NavLink href={routes.myFirm} label={t("nav.account.myFirm")} />
  ) : (
    <NavLink href={routes.myWedding} label={t("nav.planner")} />
  );
}

// Докато сървърът каже кой е влязъл (и без JavaScript), средната връзка е тази на посетителя.
function MainLinks({ vertical = false }: { vertical?: boolean }) {
  return (
    <ul className={vertical ? "flex flex-col" : "flex items-center gap-1"}>
      <li>
        <NavLink href={routes.search} label={t("nav.search")} />
      </li>
      <li>
        <Suspense fallback={<NavLink href={routes.myWedding} label={t("nav.planner")} />}>
          <OwnLink />
        </Suspense>
      </li>
      <li>
        <NavLink href={routes.forFirms} label={t("nav.forFirms")} />
      </li>
    </ul>
  );
}

async function AccountLinks({ vertical = false }: { vertical?: boolean }) {
  const state = await getSessionState();
  const box = vertical ? "flex flex-col items-stretch gap-2 pt-2" : "flex items-center gap-2";
  if (state.status === "signed-out") {
    return (
      <div className={box}>
        <ButtonLink href={routes.signIn} variant="quiet" className="px-[22px]">
          {t("nav.signIn")}
        </ButtonLink>
        <ButtonLink href={routes.register}>
          {t("nav.register")}
        </ButtonLink>
      </div>
    );
  }
  if (state.status === "unavailable") {
    // Сървърът не отговаря — не знаем кой е влязъл; оставяме път към профила.
    return (
      <div className={box}>
        <Link href={routes.profile} className={linkClass}>
          {t("nav.account.profile")}
        </Link>
      </div>
    );
  }
  return (
    <div className={box}>
      <Link href={routes.profile} className={linkClass}>
        {t("nav.account.profile")}
      </Link>
      <SignOutButton />
    </div>
  );
}

/**
 * Входът в горната лента чака сървъра (кой е влязъл, до 25 s при заспал сървър) — затова е в
 * <Suspense>: лентата и самата страница не го чакат. Докато чака — празно място със същата височина.
 */
function AccountSlot({ vertical = false }: { vertical?: boolean }) {
  return (
    <Suspense fallback={<div aria-hidden="true" className={vertical ? "min-h-11 pt-2" : "min-h-11 min-w-24"} />}>
      <AccountLinks vertical={vertical} />
    </Suspense>
  );
}

export function SiteHeader() {
  return (
    <header className="relative bg-page">
      <Container className="flex items-center justify-between gap-4 py-3 max-[360px]:gap-2">
        <Logo />
        <nav aria-label={t("nav.main")} className="hidden items-center gap-4 lg:flex">
          <MainLinks />
          <AccountSlot />
        </nav>
        <MobileMenu>
          <nav aria-label={t("nav.main")}>
            <MainLinks vertical />
            <AccountSlot vertical />
          </nav>
        </MobileMenu>
      </Container>
    </header>
  );
}
