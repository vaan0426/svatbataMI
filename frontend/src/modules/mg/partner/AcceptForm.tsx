"use client";

import { useActionState } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { routes } from "@/lib/routes";
import { ButtonLink, Notice, SubmitButton } from "@/ui";

import { acceptAction } from "./actions";

/** Приемането: връзката е в скрито поле; отказът на сървъра стои над бутона. */
export function AcceptForm({ link }: { link: string }) {
  const [state, action] = useActionState(acceptAction, initialFormState);
  return (
    <form action={action} className="flex flex-col gap-3">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="link" value={link} />
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton size="lg">{t("partner.page.accept")}</SubmitButton>
        <ButtonLink href={routes.home} variant="quiet">
          {t("partner.page.notNow")}
        </ButtonLink>
      </div>
    </form>
  );
}
