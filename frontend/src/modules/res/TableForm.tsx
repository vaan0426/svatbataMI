"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Checkbox, Field, Input, Notice, Select, SubmitButton, useFocusOnError } from "@/ui";

import { createTableAction, updateTableAction } from "./actions";
import { LABEL_MAX, TABLE_SHAPES, type TableFormField } from "./form";
import { useShowSuccess } from "./useShowSuccess";

// Формата за масата: номер или име, места, форма и дали е масата на младоженците.

export function TableForm({
  mode,
  firm,
  hall,
  layout,
  table,
  initial,
  cancelHref,
}: {
  mode: "create" | "edit";
  firm: number;
  hall: number;
  layout: number;
  /** Само за edit. */
  table?: number;
  initial?: Partial<Record<TableFormField, string>>;
  cancelHref?: string;
}) {
  const [state, action] = useActionState(mode === "create" ? createTableAction : updateTableAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  useShowSuccess(formRef, state);
  const value = (field: TableFormField) => state.values?.[field] ?? initial?.[field] ?? "";
  const errors = state.fieldErrors ?? {};
  const shapes = TABLE_SHAPES.map((shape) => ({ value: shape, label: t(`res.tables.shapeOptions.${shape}`) }));

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? (
        <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
          {state.message}
        </Notice>
      ) : null}
      <input type="hidden" name="firm" value={firm} />
      <input type="hidden" name="hall" value={hall} />
      <input type="hidden" name="layout" value={layout} />
      {table === undefined ? null : <input type="hidden" name="table" value={table} />}

      <Field label={t("res.tables.label")} hint={t("res.tables.labelHint")} error={errors.label} required>
        <Input name="label" maxLength={LABEL_MAX} autoComplete="off" defaultValue={value("label")} />
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label={t("res.tables.seats")} error={errors.seats} required>
          <Input name="seats" inputMode="numeric" autoComplete="off" defaultValue={value("seats")} />
        </Field>
        <Field label={t("res.tables.shape")} error={errors.shape}>
          <Select name="shape" options={shapes} defaultValue={value("shape") || "round"} />
        </Field>
      </div>

      <Checkbox name="is_head" label={t("res.tables.isHead")} defaultChecked={value("is_head") === "1"} />

      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{mode === "create" ? t("res.tables.addSubmit") : t("common.save")}</SubmitButton>
        {cancelHref ? (
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        ) : null}
      </div>
    </form>
  );
}
