"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import { t } from "@/i18n";
import { SETUP_STEPS, setupHref, type SetupStep } from "@/lib/routes";
import { cx, Icon, IconPad, type SignName } from "@/ui";

import { GOTO_FIELD, STEP_FORM_ID, stepName } from "./steps";

// Редът със стъпките над въпроса: по една на въпрос и прегледът. Докато е отворен въпрос, те са
// бутони за изпращане на неговата форма (атрибутът form): натиснатата стъпка тръгва в полето
// „goto“, saveStepAction записва написаното както при „Напред“ и отваря нея, а при грешка човекът
// остава. Така е и без JavaScript. На прегледа няма форма и стъпките са обикновени връзки.
// На телефон от 375 px шестте се събират на един ред; на по-тесен (и когато станат повече) редът се
// плъзга в своята рамка и част от следващата стъпка се подава, за да личи, че има още.
// Отделни адреси са, затова е навигация със списък, а не role="tablist". С sample (мострата на
// /vizia) стъпките са само показани: не се натискат и не водят никъде.

const icons: Record<SetupStep, SignName> = {
  kade: "place",
  byudzhet: "budget",
  gosti: "guests",
  koga: "date",
  imena: "names",
  pregled: "tasks",
};

export function StepTabs({
  open,
  answered,
  passed = [],
  sample = false,
}: {
  open: SetupStep;
  answered: readonly SetupStep[];
  /** Отговорени, но казаното време вече е минало: вместо отметка — знак за поглед. */
  passed?: readonly SetupStep[];
  sample?: boolean;
}) {
  const Frame = sample ? "div" : "nav";
  const strip = useRef<HTMLOListElement>(null);
  const pressed = useRef<SetupStep | null>(null);

  useEffect(() => {
    const list = strip.current;
    const current = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!list || !current) return;
    // На тесен екран редът се плъзга в своята рамка: отворената стъпка идва в средата му.
    const [frame, tab] = [list.getBoundingClientRect(), current.getBoundingClientRect()];
    list.scrollLeft += tab.left + tab.width / 2 - (frame.left + frame.width / 2);
    // Бутонът стана връзка (или обратно): клавиатурата остава на натиснатата стъпка.
    if (pressed.current === open && document.activeElement === document.body) current.focus({ preventScroll: true });
    pressed.current = null;
  }, [open]);

  return (
    <Frame aria-label={sample ? undefined : t("setup.tabs.label")} className="relative">
      {sample || open === "pregled" ? null : (
        // Enter в поле натиска първия бутон на формата: без този би отворил първата стъпка, а не следващата.
        <button type="submit" form={STEP_FORM_ID} tabIndex={-1} aria-hidden="true" className="sr-only" />
      )}
      <ol ref={strip} className="flex overflow-x-auto bg-tint px-0.5 pt-2 [scrollbar-width:thin] sm:px-3 sm:pt-3">
        {SETUP_STEPS.map((step) => {
          const current = step === open;
          const look = cx(
            "flex w-full flex-col items-center gap-1.5 rounded-t-control px-0 pt-2.5 pb-2 text-12 no-underline focus-visible:-outline-offset-3 sm:pt-3 sm:text-14",
            current ? "bg-surface font-extrabold text-main" : "font-semibold text-muted-strong",
          );
          const shared = {
            "aria-current": current ? ("step" as const) : undefined,
            onClick: () => {
              pressed.current = step;
            },
            className: cx(look, "hover:text-main"),
          };
          // Знакът се различава по форма, не само по цвят, а четецът казва и защо.
          const mark = passed.includes(step)
            ? ({ sign: "warning", color: "text-warning", words: "setup.tabs.passed" } as const)
            : answered.includes(step)
              ? ({ sign: "check", color: "text-icon", words: "setup.tabs.answered" } as const)
              : null;
          const content = (
            <>
              <span className="relative">
                <IconPad name={icons[step]} size="sm" className={current ? undefined : "bg-surface!"} />
                {mark ? (
                  <span className={cx("absolute -top-1 -right-1.5 rounded-full bg-surface", mark.color)}>
                    <Icon name={mark.sign} className="size-5" />
                  </span>
                ) : null}
              </span>
              <span className={cx("border-b-2 pb-0.5", current ? "border-main" : "border-transparent")}>{stepName(step)}</span>
              {mark ? <span className="sr-only">{t(mark.words)}</span> : null}
            </>
          );
          return (
            <li key={step} className="min-w-[62px] flex-1 min-[340px]:min-w-[58px] min-[375px]:min-w-[56px]">
              {sample ? (
                <span aria-current={shared["aria-current"]} className={look}>
                  {content}
                </span>
              ) : open === "pregled" ? (
                <Link href={setupHref({ step })} prefetch={false} {...shared}>
                  {content}
                </Link>
              ) : (
                <button type="submit" form={STEP_FORM_ID} name={GOTO_FIELD} value={step} {...shared}>
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </Frame>
  );
}
