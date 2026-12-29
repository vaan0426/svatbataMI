"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState, type FormState } from "@/lib/forms";
import {
  ButtonLink,
  Checkbox,
  Field,
  Input,
  Notice,
  Select,
  SubmitButton,
  useFocusOnError,
  type SelectOption,
} from "@/ui";

import { addLineAction, updateLineAction } from "./actions";
import { TITLE_MAX, type LineValues } from "./form";

// Формата за разход, вписан на ръка: нов (под списъка) или промяна (отделна стъпка).
// Работи и без JavaScript.

export interface LineFormProps {
  wedding: number;
  /** Видовете фирми без залата: тя се смята отделно. */
  kinds: SelectOption[];
  /** Ред за промяна; без него — нов разход. */
  line?: { id: number; values: LineValues; hidden: boolean };
  /** Нов разход може да е скрит само при човек със свой личен списък. */
  canHide?: boolean;
  cancelHref?: string;
}

/** Трите суми и срокът — общи за двете форми за разход. */
export function AmountFields({
  state,
  value,
  names,
}: {
  state: FormState;
  value: (name: keyof LineValues) => string;
  names: ReadonlyArray<"planned" | "agreed" | "paid">;
}) {
  const errors = state.fieldErrors ?? {};
  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      {names.map((name) => (
        <Field key={name} label={t(`budget.form.${name}`)} hint={t("budget.form.amountHint")} error={errors[name]}>
          <Input name={name} inputMode="decimal" autoComplete="off" defaultValue={value(name)} />
        </Field>
      ))}
      <Field label={t("budget.form.due")} hint={t("budget.form.dueHint")} error={errors.due_date}>
        <Input name="due_date" type="date" defaultValue={value("due_date")} />
      </Field>
    </div>
  );
}

export function LineForm({ wedding, kinds, line, canHide = false, cancelHref }: LineFormProps) {
  const [state, action] = useActionState(line ? updateLineAction : addLineAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const value = (name: keyof LineValues) => state.values?.[name] ?? line?.values[name] ?? "";
  const errors = state.fieldErrors ?? {};

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />
      {line ? <input type="hidden" name="line" value={line.id} /> : null}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label={t("budget.form.title")} hint={t("budget.form.titleHint")} error={errors.title} required>
          <Input name="title" maxLength={TITLE_MAX} autoComplete="off" defaultValue={value("title")} />
        </Field>
        <Field label={t("budget.form.category")} hint={t("budget.form.categoryHint")} error={errors.category} required>
          <Select name="category" options={kinds} placeholder={t("budget.form.categoryNone")} defaultValue={value("category")} />
        </Field>
      </div>
      <p className="text-14 text-muted">{t("budget.form.amounts")}</p>
      <AmountFields state={state} value={value} names={["planned", "agreed", "paid"]} />
      {!line && canHide ? (
        <Checkbox
          name="hidden"
          label={t("budget.form.hidden")}
          hint={t("budget.form.hiddenHint")}
          defaultChecked={state.values?.hidden === "1"}
        />
      ) : null}
      {line?.hidden ? (
        <Checkbox
          name="share"
          label={t("budget.form.share")}
          hint={t("budget.form.shareHint")}
          error={errors.is_private}
          defaultChecked={state.values?.share === "1"}
        />
      ) : null}
      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{line ? t("common.save") : t("budget.form.add")}</SubmitButton>
        {cancelHref ? (
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        ) : null}
      </div>
    </form>
  );
}
