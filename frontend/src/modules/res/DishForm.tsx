"use client";

import { useActionState, useId, useRef } from "react";

import { t } from "@/i18n";
import type { Allergen } from "@/lib/api/venues";
import { ButtonLink, Checkbox, Field, Input, Notice, Select, SubmitButton, useFocusOnError } from "@/ui";

import { NAME_MAX } from "./form";
import { createDishAction, updateDishAction, type DishState } from "./menuActions";
import { COURSES, DISH_DESCRIPTION_MAX, type DishFormField } from "./menuFields";
import { useShowSuccess } from "./useShowSuccess";

// Формата за ястието с 14-те алергена като отметки. Списъкът идва от сървъра —
// формата не се показва без него (иначе записът би изчистил отбелязаното).

const INITIAL: DishState = {};

export function DishForm({
  mode,
  firm,
  menu,
  dish,
  allergens,
  confirmed,
  initial,
  cancelHref,
}: {
  mode: "create" | "edit";
  firm: number;
  menu: number;
  /** Само за edit. */
  dish?: number;
  /** 14-те, в реда от сървъра. */
  allergens: readonly Allergen[];
  /** Има ли менюто отметката в момента. */
  confirmed: boolean;
  initial?: Partial<Record<DishFormField, string>>;
  cancelHref?: string;
}) {
  const [state, action] = useActionState(mode === "create" ? createDishAction : updateDishAction, INITIAL);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  useShowSuccess(formRef, state);
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const value = (field: DishFormField) => state.values?.[field] ?? initial?.[field] ?? "";
  const errors = state.fieldErrors ?? {};
  const courses = COURSES.map((course) => ({ value: course, label: t(`res.dish.courses.${course}`) }));
  const marked = new Set(value("allergens").split(",").filter(Boolean));
  const hintId = `a${id}-hint`;
  const errorId = errors.allergens ? `a${id}-error` : undefined;
  // Щом менюто е потвърдено наново, старото предупреждение вече не важи.
  const droppedNote = state.dropped && !confirmed ? ` ${t("res.dish.dropped")}` : null;

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? (
        <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
          {state.message}
          {droppedNote}
        </Notice>
      ) : null}
      <input type="hidden" name="firm" value={firm} />
      <input type="hidden" name="menu" value={menu} />
      {dish === undefined ? null : <input type="hidden" name="dish" value={dish} />}
      <input type="hidden" name="was_confirmed" value={confirmed ? "1" : ""} />

      {confirmed ? (
        <p className="text-14 font-semibold text-warning">
          {mode === "create" ? t("res.dish.warnAdd") : t("res.dish.warnEdit")}
        </p>
      ) : null}

      <Field label={t("res.dish.name")} error={errors.name} required>
        <Input name="name" maxLength={NAME_MAX} autoComplete="off" defaultValue={value("name")} />
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label={t("res.dish.course")} error={errors.course}>
          <Select name="course" options={courses} defaultValue={value("course") || "main"} />
        </Field>
        <Field label={t("res.dish.order")} hint={t("res.dish.orderHint")} error={errors.order}>
          <Input name="order" inputMode="numeric" autoComplete="off" defaultValue={value("order")} />
        </Field>
      </div>
      <Field label={t("res.dish.description")} hint={t("res.dish.descriptionHint")} error={errors.description}>
        <Input name="description" maxLength={DISH_DESCRIPTION_MAX} autoComplete="off" defaultValue={value("description")} />
      </Field>

      <fieldset aria-describedby={errorId ? `${hintId} ${errorId}` : hintId} className="flex min-w-0 flex-col">
        <legend className="mb-1 text-13 font-bold text-muted">{t("res.dish.allergens")}</legend>
        <p id={hintId} className="text-13 text-muted">
          {t("res.dish.allergensHint")}
        </p>
        <div className="grid grid-cols-2 items-start gap-x-3 sm:grid-cols-3">
          {allergens.map((allergen) => (
            <Checkbox
              key={allergen.code}
              name="allergens"
              value={allergen.code}
              label={allergen.label}
              defaultChecked={marked.has(allergen.code)}
              aria-describedby={errorId}
              data-invalid={errorId ? "" : undefined}
              className="min-w-0 [overflow-wrap:anywhere]"
            />
          ))}
        </div>
        {errorId ? (
          <p id={errorId} className="text-14 font-semibold text-error">
            {errors.allergens}
          </p>
        ) : null}
      </fieldset>

      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{mode === "create" ? t("res.dish.addSubmit") : t("common.save")}</SubmitButton>
        {cancelHref ? (
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        ) : null}
      </div>
    </form>
  );
}
