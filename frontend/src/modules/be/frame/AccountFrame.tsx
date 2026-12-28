import type { ReactNode } from "react";

import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import { currentPath, requireUserState } from "@/lib/session";
import { themeFor } from "@/lib/themes";
import { Container, ErrorState, Notice, PageSkeleton } from "@/ui";

import { VerifyEmailBanner } from "../auth/VerifyEmailBanner";

import { AccountMenu } from "./AccountMenu";

// Средата на рамката след вход (модул BE): менюто и страницата — или, когато сървърът не
// отговаря, спокойният текст с „Опитайте пак“ (зарежда страницата наново). Без вход →
// /vhod?next=<пътя>. Пробният профил: бележка над всяка страница, че е само за разглеждане.
//
// Темата по роли (src/lib/themes.ts) се слага тук, след като се разбере кой е влязъл:
// data-theme оцветява менюто и страницата, а по data-theme-area стиловете (globals.css)
// я пренасят и върху горната и долната лента. Публичните страници нямат тази рамка.

export async function AccountBody({ children }: { children: ReactNode }) {
  const state = await requireUserState();
  if (state.status === "unavailable") {
    return (
      <Container className="flex flex-1 flex-col py-6">
        <main id="main" className="min-w-0 flex-1">
          <h1 className="sr-only">{t("states.error")}</h1>
          <ErrorState retryHref={(await currentPath()) ?? routes.home} reload>
            {t("errors.unreachable")}
          </ErrorState>
        </main>
      </Container>
    );
  }
  const { session } = state;
  const theme = themeFor(session);
  // Основната тема (младоженци и гости) е без атрибут.
  const themed = theme !== "couple";
  return (
    <div data-theme={themed ? theme : undefined} data-theme-area={themed ? "" : undefined} className="flex flex-1 flex-col bg-page">
      <Container className="flex flex-1 flex-col gap-6 py-6 md:flex-row md:items-start">
        <aside className="md:w-56 md:shrink-0">
          <AccountMenu session={session} />
        </aside>
        <main id="main" className="min-w-0 flex-1">
          {session.isDemo ? (
            <Notice tone="warning" className="mb-4">
              {t("states.demoProfile")}
            </Notice>
          ) : null}
          {session.user.email_verified || session.isDemo ? null : <VerifyEmailBanner email={session.user.email} kind={session.kind} />}
          {children}
        </main>
      </Container>
    </div>
  );
}

export function AccountBodySkeleton() {
  return (
    <Container className="flex flex-1 flex-col py-6">
      <main id="main" className="min-w-0 flex-1">
        <PageSkeleton />
      </main>
    </Container>
  );
}
