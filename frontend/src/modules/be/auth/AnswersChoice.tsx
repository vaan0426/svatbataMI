import Link from "next/link";

import { t } from "@/i18n";
import { setupHref } from "@/lib/routes";
import { Checkbox } from "@/ui";

// Отметката „запазете отговорите ми за сватбата“ при регистрация и вход. Отметната е
// предварително; който не е отговарял (общо устройство), я маха. Скритото поле казва на
// действието, че отметката е била показана.

export function AnswersChoice({ screen, checked = true }: { screen: "register" | "signIn"; checked?: boolean }) {
  return (
    <div className="flex flex-col gap-1 rounded-control border border-line p-3">
      <input type="hidden" name="answers_offered" value="1" />
      <Checkbox
        name="keep_answers"
        defaultChecked={checked}
        label={t(`answers.${screen}.keep`)}
        hint={t(`answers.${screen}.hint`)}
      />
      <Link
        href={setupHref({ step: "pregled" })}
        className="ml-8 inline-flex min-h-11 items-center self-start text-14 font-bold text-link underline hover:text-link-hover"
      >
        {t("answers.register.review")}
      </Link>
    </div>
  );
}
