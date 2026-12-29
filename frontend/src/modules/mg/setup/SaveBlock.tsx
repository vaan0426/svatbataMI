import { t } from "@/i18n";
import { buttonClasses, Card } from "@/ui";

import type { SetupAnswers } from "./answers";
import { saveToProfileAction } from "./saveActions";
import { weddingFromAnswers } from "./toWedding";

// „Запазете отговорите в профил“ на прегледа. Обикновени форми — работят и без JavaScript.
// Без писма от сайта няма бутон за регистрация, само честно изречение.

export function SaveBlock({
  answers,
  today,
  citySlugs,
  letters,
  pressed = false,
  sent = false,
}: {
  answers: SetupAnswers;
  today: string;
  citySlugs: readonly string[] | null;
  /** Праща ли сайтът писма. */
  letters: boolean;
  /** Човекът преди малко е натиснал „Запазете“. */
  pressed?: boolean;
  /** Тези отговори вече са пратени с регистрация. */
  sent?: boolean;
}) {
  const { skipped, savable } = weddingFromAnswers(answers, { today, citySlugs });
  return (
    <Card>
      <section aria-labelledby="save-title" className="flex flex-col gap-3">
        <h2 id="save-title" className="text-18">
          {t("answers.block.title")}
        </h2>
        <p className="text-16">{letters ? t("answers.block.text") : t("answers.block.lettersOff")}</p>
        {skipped.length > 0 ? (
          <div className="flex flex-col gap-1 text-14">
            <p className="font-bold">{t("answers.block.skippedTitle")}</p>
            <ul className="list-disc pl-5">
              {skipped.map((item) => (
                <li key={item}>{t(`answers.skipped.${item}`)}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {letters && !savable ? <p className="text-14 font-semibold">{t("answers.block.nothing")}</p> : null}
        {letters && savable ? (
          <form action={saveToProfileAction}>
            <input type="hidden" name="to" value="register" />
            <button type="submit" className={buttonClasses("accent", "lg", false, "w-full sm:w-auto")}>
              {t("answers.block.action")}
            </button>
          </form>
        ) : null}
        <form action={saveToProfileAction} className="flex flex-wrap items-center gap-x-2 text-14">
          <input type="hidden" name="to" value="signin" />
          <span className="text-muted">{t("answers.block.question")}</span>
          <button type="submit" className="inline-flex min-h-11 min-w-11 items-center font-bold text-link underline hover:text-link-hover">
            {t("answers.block.signIn")}
          </button>
        </form>
        {sent ? (
          <p className="text-13 text-muted">{t("answers.block.sent")}</p>
        ) : letters ? (
          <p className="text-13 text-muted">{pressed ? t("answers.block.pressed") : t("answers.block.moves")}</p>
        ) : null}
      </section>
    </Card>
  );
}
