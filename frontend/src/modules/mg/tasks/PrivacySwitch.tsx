"use client";

import { useActionState, useId, useRef } from "react";

import { t } from "@/i18n";
import type { PersonalTrack } from "@/lib/api/tasks";
import { initialFormState } from "@/lib/forms";
import { cx, Notice, useFocusOnError } from "@/ui";

import { setVisibilityAction } from "./actions";

// Ключът „само аз / двамата“ на ред от моя план. Избраното е отбелязано, натиска се другото.
// Изречението под него казва какво вижда другият.

/** Какво вижда другият; `alone` — той още не влиза в сватбата. */
export function visibilityText(mine: PersonalTrack, hidden: boolean, alone: boolean): string {
  if (alone) return t(hidden ? `tasks.plan.switch.hiddenAlone.${mine}` : `tasks.plan.switch.sharedAlone.${mine}`);
  return t(hidden ? `tasks.plan.switch.hidden.${mine}` : `tasks.plan.switch.shared.${mine}`);
}

export function PrivacySwitch({
  wedding,
  task,
  hidden,
  mine,
  alone,
  view,
  describedBy,
}: {
  wedding: number;
  task: number;
  hidden: boolean;
  mine: PersonalTrack;
  alone: boolean;
  view: Record<string, string>;
  /** Заглавието на задачата — четецът на екран го казва след бутона. */
  describedBy: string;
}) {
  const [state, action, pending] = useActionState(setVisibilityAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const sayId = useId();

  // Натиснат избран бутон не праща нищо; другият праща обратното на сегашното.
  const choice = (selected: boolean, label: string) => (
    <button
      type={selected ? "button" : "submit"}
      aria-pressed={selected}
      aria-describedby={`${describedBy} ${sayId}`}
      className={cx(
        "min-h-11 rounded-full border-2 px-4 text-14 font-bold",
        selected ? "border-main bg-tint text-main" : "border-transparent text-ink hover:bg-tint",
      )}
    >
      {label}
    </button>
  );

  return (
    <form ref={formRef} action={action} aria-busy={pending || undefined} className="flex flex-col items-start gap-1.5">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />
      <input type="hidden" name="task" value={task} />
      <input type="hidden" name="hidden" value={hidden ? "0" : "1"} />
      {Object.entries(view).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div role="group" aria-label={t("tasks.plan.switch.label")} className="flex gap-1 rounded-full border border-line-control bg-surface p-1">
        {choice(hidden, t("tasks.plan.switch.mine"))}
        {choice(!hidden, t("tasks.plan.switch.both"))}
      </div>
      <p id={sayId} aria-live="polite" className="text-14 text-muted">
        {pending ? t("tasks.plan.switch.saving") : visibilityText(mine, hidden, alone)}
      </p>
    </form>
  );
}
