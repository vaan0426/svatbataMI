import { t } from "@/i18n";
import type { MeBusiness } from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { firstPageFor } from "@/lib/session/firstPage";
import { DemoMark } from "@/ui";

import { BriefCard } from "./BriefCard";

// Профил за фирма (и пробният ресторант) горе на началната страница: името на фирмата и
// бутон към първата ѝ страница — обикновена връзка, без завесата. Въпроси за сватба няма;
// страницата остава в основната тема. Фирмата на пробния ресторант е примерна и носи знака си, както навсякъде.

export function FirmBrief({ businesses, isDemo }: { businesses: readonly MeBusiness[]; isDemo: boolean }) {
  const [first, ...others] = businesses;
  return (
    <BriefCard
      eyebrow={first ? t("home.mine.firm") : undefined}
      title={first ? first.name : t("home.mine.firm")}
      action={{ href: firstPageFor({ account_kind: "business" }), label: t("home.mine.toFirm") }}
      more={{ href: routes.search, label: t("home.mine.findFirms") }}
      isDemo={isDemo}
    >
      {first ? null : <p className="text-14 text-muted">{t("home.mine.noFirm")}</p>}
      {others.length > 0 ? (
        <ul className="flex flex-col gap-1 text-16 font-semibold text-ink [overflow-wrap:anywhere]">
          {others.map((business) => (
            <li key={business.id}>{business.name}</li>
          ))}
        </ul>
      ) : null}
      {isDemo && first ? <DemoMark className="self-start" /> : null}
    </BriefCard>
  );
}
