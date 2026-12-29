"use client";

import { useActionState, useEffect, useRef } from "react";

import { t } from "@/i18n";
import type { PersonalTrack, TrackState } from "@/lib/api/tasks";
import { initialFormState } from "@/lib/forms";
import {
  ButtonLink,
  Field,
  Input,
  Notice,
  RadioCards,
  Select,
  SubmitButton,
  Textarea,
  useFocusOnError,
  type SelectOption,
} from "@/ui";

import { createTaskAction, updateTaskAction } from "./actions";
import { TASK_ADDED_EVENT } from "./ActionNote";
import { NOTES_MAX, TITLE_MAX, type ListChoice, type TaskFormField } from "./form";
import { visibilityText } from "./visibilityText";

// Формата на задачата: „create“ — нова; „edit“ — промяна. Работи и без JavaScript.
// Полетата са само тези, които сървърът приема и хората разбират.

/**
 * Изборите в „Чий списък“. Скрит ред може само в своя личен списък, затова вариантът
 * „скрита от …“ има само при него; който е избрал „скрито по подразбиране“, го вижда пръв.
 */
export function listOptions(myTrack: TrackState["my_track"], defaultHidden: boolean): SelectOption[] {
  const option = (value: ListChoice, label: string): SelectOption => ({ value, label });
  const bride =
    myTrack === "bride"
      ? [option("bride", t("tasks.form.listBrideShared")), option("bride_private", t("tasks.form.listBrideHidden"))]
      : [option("bride", t("tasks.form.listBride"))];
  const groom =
    myTrack === "groom"
      ? [option("groom", t("tasks.form.listGroomShared")), option("groom_private", t("tasks.form.listGroomHidden"))]
      : [option("groom", t("tasks.form.listGroom"))];
  if (defaultHidden) {
    bride.reverse();
    groom.reverse();
  }
  return [option("both", t("tasks.form.listBoth")), ...bride, ...groom];
}

export interface TaskFormProps {
  mode: "create" | "edit";
  wedding: number;
  /** Само за edit. */
  task?: number;
  /** Видовете фирми, които сайтът показва днес. */
  kinds: SelectOption[];
  myTrack: TrackState["my_track"];
  defaultHidden: boolean;
  /** Списъкът не може да се смени от този човек: казва се защо и полето го няма. */
  keptList?: "bride" | "groom" | "other";
  wasPrivate?: boolean;
  /** Нова задача в „Моят план“: списъкът е този, избира се само кой ще я вижда. */
  planTrack?: PersonalTrack;
  /** Другият от двойката още не влиза — казва се честно какво ще види. */
  alone?: boolean;
  /** Изгледът на списъка (филтри и страница), към който да се върнем. */
  view: Record<string, string>;
  initial?: Partial<Record<TaskFormField, string>>;
  cancelHref?: string;
}

export function TaskForm({
  mode,
  wedding,
  task,
  kinds,
  myTrack,
  defaultHidden,
  keptList,
  wasPrivate,
  planTrack,
  alone = false,
  view,
  initial,
  cancelHref,
}: TaskFormProps) {
  const [state, action] = useActionState(mode === "create" ? createTaskAction : updateTaskAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  // След добавяне формата остава на мястото си: бележката се показва и взима фокуса,
  // иначе на телефон не се вижда и човек натиска втори път.
  useEffect(() => {
    if (!state.ok || !state.message) return;
    const note = formRef.current?.querySelector<HTMLElement>('[role="status"]');
    if (!note) return;
    note.tabIndex = -1;
    window.dispatchEvent(new Event(TASK_ADDED_EVENT));
    // След като старата бележка горе е махната — иначе страницата се мести под нас.
    const timer = window.setTimeout(() => {
      note.scrollIntoView?.({ block: "nearest" });
      note.focus({ preventScroll: true });
    });
    return () => window.clearTimeout(timer);
  }, [state]);
  const value = (field: TaskFormField) => state.values?.[field] ?? initial?.[field] ?? "";
  const errors = state.fieldErrors ?? {};

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? (
        <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
          {state.message}
        </Notice>
      ) : null}
      <input type="hidden" name="wedding" value={wedding} />
      {task === undefined ? null : <input type="hidden" name="task" value={task} />}
      <input type="hidden" name="my_track" value={myTrack ?? ""} />
      {wasPrivate ? <input type="hidden" name="was_private" value="1" /> : null}
      {Object.entries(view).map(([name, fieldValue]) => (
        <input key={name} type="hidden" name={name} value={fieldValue} />
      ))}

      <Field label={t("tasks.form.title")} hint={t("tasks.form.titleHint")} error={errors.title} required>
        <Input name="title" maxLength={TITLE_MAX} autoComplete="off" defaultValue={value("title")} />
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label={t("tasks.form.due")} hint={t("tasks.form.dueHint")} error={errors.due_date}>
          <Input name="due_date" type="date" defaultValue={value("due_date")} />
        </Field>
        <Field label={t("tasks.form.category")} hint={t("tasks.form.categoryHint")} error={errors.category}>
          <Select name="category" options={kinds} placeholder={t("tasks.form.categoryNone")} defaultValue={value("category")} />
        </Field>
      </div>
      {planTrack ? (
        <RadioCards
          name="list"
          legend={t("tasks.plan.switch.label")}
          defaultValue={value("list") || (defaultHidden ? `${planTrack}_private` : planTrack)}
          error={errors.list}
          options={[
            {
              value: `${planTrack}_private`,
              label: t("tasks.plan.switch.mine"),
              description: visibilityText(planTrack, true, alone),
            },
            { value: planTrack, label: t("tasks.plan.switch.both"), description: visibilityText(planTrack, false, alone) },
          ]}
        />
      ) : keptList ? (
        <p className="text-14 text-muted">{t(`tasks.form.keptList.${keptList}`)}</p>
      ) : (
        <Field label={t("tasks.form.list")} error={errors.list}>
          <Select name="list" options={listOptions(myTrack, defaultHidden)} defaultValue={value("list") || "both"} />
        </Field>
      )}
      <Field label={t("tasks.form.notes")} hint={t("tasks.form.notesHint")} error={errors.notes}>
        <Textarea name="notes" rows={3} maxLength={NOTES_MAX} defaultValue={value("notes")} />
      </Field>

      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{mode === "create" ? t("tasks.form.add") : t("common.save")}</SubmitButton>
        {cancelHref ? (
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        ) : null}
      </div>
    </form>
  );
}
