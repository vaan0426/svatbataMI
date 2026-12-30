import { t } from "@/i18n";
import { tasksHref } from "@/lib/routes";
import { buttonClasses, ButtonLink, Notice } from "@/ui";

import { forgetAnswersAction, hideSavedNoteAction } from "../setup/saveActions";
import { PLAN_VIEW } from "../tasks/view";

// Бележките в „Моята сватба“ за отговорите на въпросите за сватбата.

/** Сватбата е направена от отговорите; следващата стъпка е планът. */
export function SavedNote({ canHide }: { canHide: boolean }) {
  return (
    <Notice tone="success" title={t("answers.wedding.savedTitle")}>
      <div className="flex flex-col gap-3">
        <p>{t("answers.wedding.savedText")}</p>
        <div className="flex flex-wrap items-center gap-3">
          <ButtonLink href={tasksHref({ plan: PLAN_VIEW })} prefetch={false}>
            {t("answers.wedding.next")}
          </ButtonLink>
          {canHide ? (
            <form action={hideSavedNoteAction}>
              <button type="submit" className={buttonClasses("quiet")}>
                {t("answers.wedding.hide")}
              </button>
            </form>
          ) : null}
        </div>
      </div>
    </Notice>
  );
}

export function ForgetAnswers() {
  return (
    <form action={forgetAnswersAction}>
      <button type="submit" className={buttonClasses("quiet")}>
        {t("answers.wedding.forget")}
      </button>
    </form>
  );
}
