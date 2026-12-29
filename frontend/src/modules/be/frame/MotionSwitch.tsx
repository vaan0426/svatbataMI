import { t } from "@/i18n";
import { buttonClasses } from "@/ui";

import { toggleMotionAction } from "./motionAction";

// Един бутон, чийто надпис се сменя според признака на <html> (само CSS) — фокусът остава на
// него. Обикновена форма със Server Action: работи и без JavaScript. Когато самото устройство
// иска по-малко движение, бутонът няма какво да пусне и на мястото му стои изречение.

export function MotionSwitch() {
  return (
    <div className="flex basis-full justify-center text-center">
      <form action={toggleMotionAction} className="motion-reduce:hidden">
        <button type="submit" className={buttonClasses("quiet")}>
          <span className="in-data-[motion=off]:hidden">{t("nav.motion.stop")}</span>
          <span className="hidden in-data-[motion=off]:inline">{t("nav.motion.start")}</span>
        </button>
      </form>
      <p className="hidden min-h-11 items-center motion-reduce:flex">{t("nav.motion.device")}</p>
    </div>
  );
}
