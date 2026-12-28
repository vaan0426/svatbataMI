"use client";

import { useActionState, useRef, type ReactNode } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Field, Input, Notice, Select, SubmitButton, useFocusOnError } from "@/ui";

import { CORKAGE_UNITS, KITCHEN_ANSWERS, TERM_ANSWERS, type TermsField, type TermsValues } from "./terms";
import { saveTermsAction } from "./termsActions";
import { useShowSuccess } from "./useShowSuccess";

// Формата за условията на ресторанта. Всички осем полета са винаги във формата и се пращат.
// Полетата за таксите се виждат само при „срещу такса“ — това го прави CSS (:has), така че
// работи и без JavaScript и няма втори брояч на избраното, който да се разминава с формата.

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-4 border-t border-line pt-4">
      <legend className="float-left w-full text-18 font-bold">{title}</legend>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </fieldset>
  );
}

export function TermsForm({ firm, currency, initial }: { firm: number; currency: string; initial: TermsValues }) {
  const [state, action] = useActionState(saveTermsAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  useShowSuccess(formRef, state);
  const value = (field: TermsField) => state.values?.[field] ?? initial[field];
  const errors = state.fieldErrors ?? {};

  const notSaid = { value: "", label: t("res.terms.notSaid") };
  const drinks = [notSaid, ...TERM_ANSWERS.map((answer) => ({ value: answer, label: t(`res.terms.ownDrinksOptions.${answer}`) }))];
  const outside = [notSaid, ...TERM_ANSWERS.map((answer) => ({ value: answer, label: t(`res.terms.outsideOptions.${answer}`) }))];
  const units = CORKAGE_UNITS.map((unit) => ({ value: unit, label: t(`res.terms.corkageUnits.${unit}`) }));
  const kitchen = [notSaid, ...KITCHEN_ANSWERS.map((answer) => ({ value: answer, label: t(`res.terms.kitchenOptions.${answer}`) }))];
  const money = (inEuro: "res.terms.corkageFee" | "res.terms.foodFee", name: "res.terms.corkageFeeName" | "res.terms.foodFeeName") =>
    currency === "EUR" ? t(inEuro) : t("res.hall.currencyOther", { label: t(name), currency });

  return (
    <form ref={formRef} action={action} noValidate className="group/terms flex flex-col gap-5">
      {state.message ? (
        <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
          {state.message}
        </Notice>
      ) : null}
      <input type="hidden" name="firm" value={firm} />
      <p className="text-14 text-muted">{t("res.terms.explain")}</p>

      <Group title={t("res.terms.drinksTitle")}>
        <Field label={t("res.terms.ownDrinks")} error={errors.own_drinks} className="sm:max-w-md">
          <Select name="own_drinks" data-choice="drinks" options={drinks} defaultValue={value("own_drinks")} />
        </Field>
        <div className="hidden items-start gap-4 group-has-[[data-choice=drinks]_option[value=fee]:checked]/terms:grid sm:grid-cols-2">
          <Field label={money("res.terms.corkageFee", "res.terms.corkageFeeName")} error={errors.corkage_fee}>
            <Input name="corkage_fee" inputMode="decimal" autoComplete="off" defaultValue={value("corkage_fee")} />
          </Field>
          <Field label={t("res.terms.corkageUnit")} error={errors.corkage_unit}>
            <Select name="corkage_unit" placeholder={t("res.terms.choose")} options={units} defaultValue={value("corkage_unit")} />
          </Field>
        </div>
      </Group>

      <Group title={t("res.terms.foodTitle")}>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label={t("res.terms.outsideCake")} error={errors.outside_cake}>
            <Select name="outside_cake" data-choice="food" options={outside} defaultValue={value("outside_cake")} />
          </Field>
          <Field label={t("res.terms.outsideCatering")} error={errors.outside_catering}>
            <Select name="outside_catering" data-choice="food" options={outside} defaultValue={value("outside_catering")} />
          </Field>
        </div>
        <Field
          label={money("res.terms.foodFee", "res.terms.foodFeeName")}
          hint={t("res.terms.foodFeeHint")}
          error={errors.outside_food_fee}
          className="hidden group-has-[[data-choice=food]_option[value=fee]:checked]/terms:flex sm:max-w-md"
        >
          <Input name="outside_food_fee" inputMode="decimal" autoComplete="off" defaultValue={value("outside_food_fee")} />
        </Field>
      </Group>

      <Group title={t("res.terms.otherTitle")}>
        <Field label={t("res.terms.days")} hint={t("res.terms.daysHint")} error={errors.final_count_days} className="sm:max-w-md">
          <Input name="final_count_days" inputMode="numeric" autoComplete="off" defaultValue={value("final_count_days")} />
        </Field>
        <Field label={t("res.terms.kitchen")} error={errors.has_kitchen} className="sm:max-w-md">
          <Select name="has_kitchen" options={kitchen} defaultValue={value("has_kitchen")} />
        </Field>
      </Group>

      <div>
        <SubmitButton size="lg">{t("res.terms.submit")}</SubmitButton>
      </div>
    </form>
  );
}
