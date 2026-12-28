"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Field, Input, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { createLayoutAction, updateLayoutAction } from "./actions";
import { NAME_MAX } from "./form";
import { useShowSuccess } from "./useShowSuccess";

// Формата за подредбата: само име.

export function LayoutForm({
  mode,
  firm,
  hall,
  layout,
  initialName,
  cancelHref,
}: {
  mode: "create" | "edit";
  firm: number;
  hall: number;
  /** Само за edit. */
  layout?: number;
  initialName?: string;
  cancelHref?: string;
}) {
  const [state, action] = useActionState(mode === "create" ? createLayoutAction : updateLayoutAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  useShowSuccess(formRef, state);

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? (
        <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
          {state.message}
        </Notice>
      ) : null}
      <input type="hidden" name="firm" value={firm} />
      <input type="hidden" name="hall" value={hall} />
      {layout === undefined ? null : <input type="hidden" name="layout" value={layout} />}

      <Field label={t("res.layouts.name")} hint={t("res.layouts.nameHint")} error={state.fieldErrors?.name} required>
        <Input name="name" maxLength={NAME_MAX} autoComplete="off" defaultValue={state.values?.name ?? initialName ?? ""} />
      </Field>

      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{mode === "create" ? t("res.layouts.addSubmit") : t("common.save")}</SubmitButton>
        {cancelHref ? (
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        ) : null}
      </div>
    </form>
  );
}
