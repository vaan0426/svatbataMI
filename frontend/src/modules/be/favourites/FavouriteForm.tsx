"use client";

import Link from "next/link";
import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { favouritesPath, tasksHref } from "@/lib/routes";
import { Field, Notice, RadioCards, SubmitButton, Textarea, useFocusOnError } from "@/ui";

import { CarryingLink } from "../inquiries/CarriedLinks";
import { ChoiceField } from "../inquiries/SearchChoice";

import { changeFavouriteAction } from "./actions";
import { NOTE_MAX, WHO_BOTH, WHO_MINE } from "./form";

// Стъпката „Променете“: бележката и кой вижда фирмата. Изборът и задачата от адреса остават и
// след записа (ChoiceField).

export function FavouriteForm({
  wedding,
  favourite,
  firm,
  note,
  isPrivate,
  canHide,
}: {
  wedding: number;
  favourite: number;
  firm: number;
  note: string;
  isPrivate: boolean;
  canHide: boolean;
}) {
  const [state, action] = useActionState(changeFavouriteAction, initialFormState);
  const form = useRef<HTMLFormElement>(null);
  useFocusOnError(form, state);
  return (
    <form ref={form} action={action} className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />
      <input type="hidden" name="favourite" value={favourite} />
      <input type="hidden" name="business" value={firm} />
      <ChoiceField />
      <Field
        label={t("favourites.edit.note")}
        hint={t(isPrivate ? "favourites.edit.noteHidden" : "favourites.edit.noteShared")}
        error={state.fieldErrors?.note}
      >
        <Textarea name="note" defaultValue={state.values?.note ?? note} maxLength={NOTE_MAX} />
      </Field>
      {canHide ? (
        <RadioCards
          name="who"
          variant="segmented"
          legend={t("favourites.edit.visibility")}
          hint={t("favourites.edit.visibilityHint")}
          options={[
            { value: WHO_BOTH, label: t("favourites.edit.both") },
            { value: WHO_MINE, label: t("favourites.edit.mine") },
          ]}
          defaultValue={state.values?.who ?? (isPrivate ? WHO_MINE : WHO_BOTH)}
          className="max-w-sm"
        />
      ) : (
        <div className="flex flex-col items-start">
          <p className="text-14 text-muted">{t("favourites.edit.cannotHide")}</p>
          <Link href={tasksHref({ plan: "moy" })} prefetch={false} className="inline-flex min-h-11 items-center text-14 font-bold underline">
            {t("favourites.edit.plan")}
          </Link>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <SubmitButton size="lg">{t("favourites.edit.submit")}</SubmitButton>
        <CarryingLink href={favouritesPath} className="inline-flex min-h-11 items-center font-bold underline">
          {t("favourites.edit.cancel")}
        </CarryingLink>
      </div>
    </form>
  );
}
