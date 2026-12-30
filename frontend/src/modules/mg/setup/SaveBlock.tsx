import Link from "next/link";

import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import { buttonClasses, Card } from "@/ui";

import type { SetupAnswers } from "./answers";
import type { SentMark } from "./draft";
import { saveToProfileAction } from "./saveActions";
import { weddingFromAnswers, type FromAnswersContext } from "./toWedding";

// „Запазете отговорите в профил“ на прегледа. Обикновени форми — работят и без JavaScript.
// Без писма от сайта няма бутон за регистрация, само честно изречение. Стои вътре в картата на
// прегледа, затова е светла подложка, а не втора карта. След изпращането блокът води към писмото:
// втора регистрация е само тих бутон („с друг имейл“), а непълните отговори не се изброяват:
// допълнени тук, те няма да влязат в изпратеното.

const quiet = "inline-flex min-h-11 min-w-11 items-center text-14 font-bold text-link underline hover:text-link-hover";

/** Показва ли се бутонът за регистрация — тогава златният бутон на прегледа е той. */
export function offersRegistration(answers: SetupAnswers, letters: boolean, context: FromAnswersContext): boolean {
  return letters && weddingFromAnswers(answers, context).savable;
}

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
  /** Пращани ли са с регистрация: тези отговори (true), предишните ("old") или вече не се пазят ("past"). */
  sent?: SentMark;
}) {
  const { skipped, savable } = weddingFromAnswers(answers, { today, citySlugs });
  // Обещава ли се още нещо за изпратеното. При "past" блокът предлага запазването наново, без да
  // твърди, че отговорите са само на устройството, и без „довършете регистрацията“: натискането
  // отпреди е свършило с нея. Под бутоните при "past" няма ред: изпратените вече не чакат, а за
  // копието на устройството казва „Започнете отначало“.
  const waits = sent === true || sent === "old";
  let title = t("answers.block.title");
  let text = t(letters ? "answers.block.text" : sent === "past" ? "answers.block.lettersOffPast" : "answers.block.lettersOff");
  if (sent === "old") {
    title = t("answers.block.changedTitle");
    text = t("answers.block.changedText");
  } else if (waits) {
    title = t("answers.block.sentTitle");
    text = t(letters ? "answers.block.sentText" : "answers.block.sentLettersOff");
  }
  return (
    <Card tone="tint" padding="sm">
      <section aria-labelledby="save-title" className="flex flex-col gap-3">
        <h2 id="save-title" className="text-18">
          {title}
        </h2>
        <p className="text-16">{text}</p>
        {waits ? (
          <p>
            <Link href={routes.checkEmail} className={quiet}>
              {t("nav.pages.checkEmail")}
            </Link>
          </p>
        ) : null}
        {!waits && skipped.length > 0 ? (
          <div className="flex flex-col gap-1 text-14">
            <p className="font-bold">{t("answers.block.skippedTitle")}</p>
            <ul className="list-disc pl-5">
              {skipped.map((item) => (
                <li key={item}>{t(`answers.skipped.${item}`)}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {letters && !waits && !savable ? <p className="text-14 font-semibold">{t("answers.block.nothing")}</p> : null}
        {letters && savable ? (
          <form action={saveToProfileAction}>
            <input type="hidden" name="to" value="register" />
            {waits ? (
              <button type="submit" className={buttonClasses("quiet")}>
                {t("answers.block.otherEmail")}
              </button>
            ) : (
              <button type="submit" className={buttonClasses("primary", "lg", false, "w-full py-2.5 sm:w-auto")}>
                {t("answers.block.action")}
              </button>
            )}
          </form>
        ) : null}
        <form action={saveToProfileAction} className="flex flex-wrap items-center gap-x-2 text-14">
          <input type="hidden" name="to" value="signin" />
          <span className="text-muted">{t("answers.block.question")}</span>
          <button type="submit" className={quiet}>
            {t("answers.block.signIn")}
          </button>
        </form>
        {waits ? (
          <p className="text-13 text-muted">{t("answers.block.sent")}</p>
        ) : letters && sent !== "past" ? (
          <p className="text-13 text-muted">{pressed ? t("answers.block.pressed") : t("answers.block.moves")}</p>
        ) : null}
      </section>
    </Card>
  );
}
