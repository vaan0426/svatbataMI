"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Checkbox, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { saveAmenitiesAction } from "./actions";

// Градина и паркинг. Скритите had_… казват какво е било — праща се само сменената отметка.

export function AmenitiesForm({ firm, hasGarden, hasParking }: { firm: number; hasGarden: boolean; hasParking: boolean }) {
  const [state, action] = useActionState(saveAmenitiesAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const checked = (field: "has_garden" | "has_parking", current: boolean) =>
    state.values ? state.values[field] === "1" : current;

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-3">
      {state.message ? <Notice tone={state.ok ? "success" : "error"}>{state.message}</Notice> : null}
      <input type="hidden" name="firm" value={firm} />
      <input type="hidden" name="had_garden" value={hasGarden ? "1" : ""} />
      <input type="hidden" name="had_parking" value={hasParking ? "1" : ""} />
      <fieldset className="flex min-w-0 flex-col">
        <legend className="mb-1 text-13 font-bold text-muted">{t("res.search.amenities")}</legend>
        <Checkbox name="has_garden" label={t("res.search.garden")} defaultChecked={checked("has_garden", hasGarden)} />
        <Checkbox name="has_parking" label={t("res.search.parking")} defaultChecked={checked("has_parking", hasParking)} />
      </fieldset>
      <div>
        <SubmitButton>{t("res.search.submit")}</SubmitButton>
      </div>
    </form>
  );
}
