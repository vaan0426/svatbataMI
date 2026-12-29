"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type MouseEvent } from "react";

import { t, tn } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { newInquiryHref, routes, searchHref } from "@/lib/routes";
import {
  ButtonLink,
  buttonClasses,
  Card,
  DemoMark,
  EmptyState,
  Field,
  Input,
  KindChip,
  Notice,
  SubmitButton,
  Textarea,
  useFocusOnError,
} from "@/ui";

import { sendInquiryAction } from "./actions";
import { formatChoice } from "./choice";
import { draftKey, keepDraft, restoreDraft } from "./draft";
import { MESSAGE_MAX } from "./form";
import { withCarried } from "./searchHrefs";

// Формата за ново запитване. „Махнете“ работи на място, за да не се изгуби написаното, и
// сменя и адреса (без JavaScript е обикновена връзка).

export type ChosenFirm =
  | { id: number; gone: true }
  | { id: number; gone: false; name: string; category: string; city: string; isDemo: boolean };

export interface LinkedTask {
  id: number;
  title: string;
  isPrivate: boolean;
}

export interface NewInquiryFormProps {
  wedding: number;
  firms: ChosenFirm[];
  /** Колко фирми побира едно запитване. */
  max: number;
  /** Датата и броят гости от сватбата; "" — още ги няма. */
  date: string;
  guests: string;
  /** Датата още не е избрана (месец, възможни дни, период, сезон): какво пише под полето. */
  dateNote?: string;
  today: string;
  task: LinkedTask | null;
  taskMissing: boolean;
}

export function NewInquiryForm({ wedding, firms, max, date, guests, dateNote, today, task, taskMissing }: NewInquiryFormProps) {
  const [state, action] = useActionState(sendInquiryAction, initialFormState);
  const [removed, setRemoved] = useState<readonly number[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnError(formRef, state);
  const draft = draftKey(wedding, task?.id ?? null);
  // Връщане от търсенето: написаното преди „Добавете още фирми“ се слага обратно.
  useEffect(() => restoreDraft(draft, formRef.current), [draft]);

  const chosen = firms.filter((firm) => !removed.includes(firm.id));
  const kind = chosen.find((firm) => !firm.gone)?.category ?? null;
  const tooMany = chosen.length > max;
  const blocked = tooMany || chosen.some((firm) => firm.gone || firm.category !== kind);

  if (chosen.length === 0) {
    const search = withCarried(routes.search, { choice: "", task: task?.id ?? null });
    return (
      <EmptyState
        title={t("inquiries.form.none.title")}
        action={<ButtonLink href={search}>{t("inquiries.form.none.action")}</ButtonLink>}
      >
        {t("inquiries.form.none.text")}
      </EmptyState>
    );
  }

  const ids = chosen.map((firm) => firm.id);
  // Отказът за фирмите важи за тези, които са били изпратени — след махане се скрива.
  const stale = state.values?.firms !== undefined && state.values.firms !== ids.join(".");
  const errors = state.fieldErrors ?? {};
  const firmsError = stale ? undefined : errors.businesses;
  const message = stale && errors.businesses ? undefined : state.message;
  const value = (field: string, fallback: string) => state.values?.[field] ?? fallback;

  function remove(event: MouseEvent, id: number) {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const gone = [...removed, id];
    const rest = firms.filter((firm) => !gone.includes(firm.id)).map((firm) => firm.id);
    // С последната фирма формата изчезва — написаното се пази за след търсенето.
    if (rest.length === 0) keepDraft(draft, formRef.current);
    setRemoved(gone);
    window.history.replaceState(null, "", newInquiryHref(rest, task?.id));
    heading.current?.focus();
  }

  // Обратно в търсенето със същия вид, вече избраните фирми отметнати и задачата, ако има.
  const sameKind = chosen.filter((firm) => !firm.gone && firm.category === kind).map((firm) => firm.id);
  const addMore =
    kind && chosen.length < max
      ? withCarried(searchHref({ category: kind }), {
          choice: formatChoice({ kind, ids: sameKind }),
          task: task?.id ?? null,
        })
      : null;

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {message ? <Notice tone="error">{message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />
      <input type="hidden" name="category" value={kind ?? ""} />
      {task ? <input type="hidden" name="task" value={task.id} /> : null}

      <section aria-labelledby="inquiry-firms" className="flex flex-col gap-3">
        <h2 id="inquiry-firms" ref={heading} tabIndex={-1} className="text-21">
          {t("inquiries.form.firms")}
        </h2>
        {firmsError ? (
          <p role="alert" data-invalid tabIndex={-1} className="text-14 font-semibold text-error">
            {firmsError}
          </p>
        ) : null}
        {tooMany && !firmsError ? <Notice tone="warning">{tn("inquiries.form.tooMany", max)}</Notice> : null}
        <ul className="flex flex-col gap-3">
          {chosen.map((firm) => {
            const name = firm.gone ? t("inquiries.form.gone") : firm.name;
            const problem = firm.gone
              ? t("inquiries.form.goneHint")
              : firm.category !== kind
                ? t("inquiries.form.otherKind")
                : null;
            return (
              <Card as="li" key={firm.id} padding="sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1.5">
                    <p className="text-18 font-bold [overflow-wrap:anywhere]">{name}</p>
                    {firm.gone ? null : (
                      <div className="flex flex-wrap items-center gap-2">
                        <KindChip kind={firm.category} />
                        <span className="text-14 text-muted">{firm.city}</span>
                        {firm.isDemo ? <DemoMark /> : null}
                      </div>
                    )}
                    {firm.gone ? null : <input type="hidden" name="firm" value={firm.id} />}
                  </div>
                  <Link
                    href={newInquiryHref(
                      ids.filter((id) => id !== firm.id),
                      task?.id,
                    )}
                    prefetch={false}
                    onClick={(event) => remove(event, firm.id)}
                    aria-label={t("inquiries.form.removeName", { name })}
                    className={buttonClasses("quiet")}
                  >
                    {t("inquiries.form.remove")}
                  </Link>
                </div>
                {problem ? <p className="text-14 font-semibold text-error">{problem}</p> : null}
              </Card>
            );
          })}
        </ul>
        {addMore ? (
          <Link
            href={addMore}
            prefetch={false}
            onClick={() => keepDraft(draft, formRef.current)}
            className="inline-flex min-h-11 items-center self-start font-bold underline"
          >
            {t("inquiries.form.addMore")}
          </Link>
        ) : null}
      </section>

      <Card>
        {task ? (
          <Notice tone="info">
            <p>{t("inquiries.task.linked", { title: task.title })}</p>
            {task.isPrivate ? <p>{t("inquiries.task.private")}</p> : null}
          </Notice>
        ) : null}
        {taskMissing ? <Notice tone="warning">{t("inquiries.task.missing")}</Notice> : null}
        {errors.task ? <p className="text-14 font-semibold text-error">{errors.task}</p> : null}

        <Field label={t("inquiries.form.message")} hint={t("inquiries.form.messageHint")} error={errors.message} required>
          <Textarea name="message" rows={6} maxLength={MESSAGE_MAX} defaultValue={value("message", "")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t("inquiries.form.date")}
            hint={dateNote ?? (date ? t("inquiries.form.dateFromWedding") : t("inquiries.form.dateMissing"))}
            error={errors.event_date}
          >
            <Input name="event_date" type="date" min={today} defaultValue={value("event_date", date)} />
          </Field>
          <Field
            label={t("inquiries.form.guests")}
            hint={guests ? t("inquiries.form.guestsFromWedding") : t("inquiries.form.guestsMissing")}
            error={errors.guests_count}
          >
            <Input name="guests_count" inputMode="numeric" autoComplete="off" defaultValue={value("guests_count", guests)} />
          </Field>
        </div>

        <ul className="flex flex-col gap-2 rounded-control bg-lilac p-4 text-14">
          <li className="font-semibold">{t("inquiries.form.separate")}</li>
          <li>{t("inquiries.form.private")}</li>
          {chosen.some((firm) => !firm.gone && firm.isDemo) ? <li>{t("inquiries.form.demo")}</li> : null}
        </ul>

        <div className="flex flex-wrap items-center gap-3">
          {blocked ? (
            <Notice tone="warning">{t("inquiries.form.blocked")}</Notice>
          ) : (
            <SubmitButton size="lg">{t("inquiries.form.submit")}</SubmitButton>
          )}
        </div>
      </Card>
    </form>
  );
}
