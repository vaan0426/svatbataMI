"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Checkbox, Field, Input, Notice, Select, SubmitButton, Textarea, useFocusOnError } from "@/ui";

import { NAME_MAX } from "./form";
import { createMenuAction, updateMenuAction } from "./menuActions";
import { MENU_KINDS, type MenuFormField } from "./menuFields";
import { useShowSuccess } from "./useShowSuccess";

// Формата за менюто: „create“ — ново; „edit“ — промяна. Работи и без JavaScript.

export function MenuForm({
  mode,
  firm,
  menu,
  currency,
  initial,
  cancelHref,
}: {
  mode: "create" | "edit";
  firm: number;
  /** Само за edit. */
  menu?: number;
  currency: string;
  initial?: Partial<Record<MenuFormField, string>>;
  cancelHref?: string;
}) {
  const [state, action] = useActionState(mode === "create" ? createMenuAction : updateMenuAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  useShowSuccess(formRef, state);
  const value = (field: MenuFormField) => state.values?.[field] ?? initial?.[field] ?? "";
  const errors = state.fieldErrors ?? {};
  const kinds = MENU_KINDS.map((kind) => ({ value: kind, label: t(`res.menu.kinds.${kind}`) }));
  // Новото меню е действащо, докато човек не махне отметката.
  const active = state.values ? state.values.is_active === "1" : initial ? initial.is_active === "1" : true;

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? (
        <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
          {state.message}
        </Notice>
      ) : null}
      <input type="hidden" name="firm" value={firm} />
      {menu === undefined ? null : <input type="hidden" name="menu" value={menu} />}

      <Field label={t("res.menu.name")} hint={t("res.menu.nameHint")} error={errors.name} required>
        <Input name="name" maxLength={NAME_MAX} autoComplete="off" defaultValue={value("name")} />
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label={t("res.menu.kind")} hint={t("res.menu.kindHint")} error={errors.variant}>
          <Select name="variant" options={kinds} defaultValue={value("variant") || "standard"} />
        </Field>
        <Field
          label={
            currency === "EUR"
              ? t("res.menu.price")
              : t("res.hall.currencyOther", { label: t("res.menu.priceName"), currency })
          }
          error={errors.price_per_person}
          required
        >
          <Input name="price_per_person" inputMode="decimal" autoComplete="off" defaultValue={value("price_per_person")} />
        </Field>
      </div>
      <Field label={t("res.menu.description")} hint={t("res.menu.descriptionHint")} error={errors.description}>
        <Textarea name="description" rows={3} defaultValue={value("description")} />
      </Field>
      <Checkbox name="is_active" label={t("res.menu.active")} hint={t("res.menu.activeHint")} defaultChecked={active} />

      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{mode === "create" ? t("res.menu.addSubmit") : t("common.save")}</SubmitButton>
        {cancelHref ? (
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        ) : null}
      </div>
    </form>
  );
}
