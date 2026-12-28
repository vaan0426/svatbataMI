"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Checkbox, Field, Input, Notice, SubmitButton, Textarea, useFocusOnError } from "@/ui";

import { createHallAction, updateHallAction } from "./actions";
import { NAME_MAX, type HallFormField } from "./form";
import { useShowSuccess } from "./useShowSuccess";

// Формата за залата: „create“ — нова; „edit“ — промяна. Работи и без JavaScript (Server Action).

export interface HallFormProps {
  mode: "create" | "edit";
  firm: number;
  /** Само за edit. */
  hall?: number;
  /** Валутата на фирмата; в евро етикетите казват „в евро“. */
  currency: string;
  initial?: Partial<Record<HallFormField, string>>;
  /** Само за edit: накъде води „Откажете“. */
  cancelHref?: string;
}

export function HallForm({ mode, firm, hall, currency, initial, cancelHref }: HallFormProps) {
  const [state, action] = useActionState(mode === "create" ? createHallAction : updateHallAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  useShowSuccess(formRef, state);
  const value = (field: HallFormField) => state.values?.[field] ?? initial?.[field] ?? "";
  const errors = state.fieldErrors ?? {};
  const money = (euroLabel: string, name: string) =>
    currency === "EUR" ? euroLabel : t("res.hall.currencyOther", { label: name, currency });
  const sizeHint = mode === "create" ? t("res.hall.sizeHint") : t("res.hall.sizeKeepHint");

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? (
        <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
          {state.message}
        </Notice>
      ) : null}
      <input type="hidden" name="firm" value={firm} />
      {hall === undefined ? null : <input type="hidden" name="hall" value={hall} />}

      <Field label={t("res.hall.name")} hint={t("res.hall.nameHint")} error={errors.name} required>
        <Input name="name" maxLength={NAME_MAX} autoComplete="off" defaultValue={value("name")} />
      </Field>

      <Field label={t("res.hall.description")} hint={t("res.hall.descriptionHint")} error={errors.description}>
        <Textarea name="description" rows={3} defaultValue={value("description")} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={money(t("res.hall.rentalPrice"), t("res.hall.rentalPriceName"))}
          hint={t("res.hall.rentalPriceHint")}
          error={errors.rental_price}
        >
          <Input name="rental_price" inputMode="decimal" autoComplete="off" defaultValue={value("rental_price")} />
        </Field>
        <Field
          label={money(t("res.hall.minSpend"), t("res.hall.minSpendName"))}
          hint={t("res.hall.minSpendHint")}
          error={errors.min_spend}
        >
          <Input name="min_spend" inputMode="decimal" autoComplete="off" defaultValue={value("min_spend")} />
        </Field>
      </div>

      <Checkbox
        name="prices_public"
        label={t("res.hall.showPrices")}
        hint={t("res.hall.showPricesHint")}
        defaultChecked={value("prices_public") === "1"}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("res.hall.width")} hint={sizeHint} error={errors.width_cm}>
          <Input name="width_cm" inputMode="numeric" autoComplete="off" defaultValue={value("width_cm")} />
        </Field>
        <Field label={t("res.hall.length")} hint={sizeHint} error={errors.length_cm}>
          <Input name="length_cm" inputMode="numeric" autoComplete="off" defaultValue={value("length_cm")} />
        </Field>
      </div>

      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{mode === "create" ? t("res.hall.addSubmit") : t("common.save")}</SubmitButton>
        {cancelHref ? (
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        ) : null}
      </div>
    </form>
  );
}
