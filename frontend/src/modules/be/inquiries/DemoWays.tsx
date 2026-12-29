import { t } from "@/i18n";
import { getBusiness, getSiteStatus } from "@/lib/api";
import { INQUIRY_FIRMS_PARAM, INQUIRY_TASK_PARAM, inquiriesPath, parseFirmId, searchHref } from "@/lib/routes";
import { signOutToRegisterAction } from "@/lib/session/actions";
import { ButtonLink, SubmitButton } from "@/ui";

import { formatChoice, parseFirmIds } from "./choice";
import { withCarried } from "./searchHrefs";

// Where the trial profile can go from the new inquiry it cannot send: back to the search with
// the same choice, to the inquiries of the trial wedding, or to a profile of its own.

export async function DemoWays({
  query,
  hasWedding,
}: {
  query: Record<string, string | string[] | undefined>;
  hasWedding: boolean;
}) {
  const ids = parseFirmIds(query[INQUIRY_FIRMS_PARAM]);
  const rawTask = query[INQUIRY_TASK_PARAM];
  const task = parseFirmId(typeof rawTask === "string" ? rawTask : "");
  // The address of the form has only numbers; the search needs the kind of the firms too.
  const first = ids[0] === undefined ? null : await getBusiness(ids[0]);
  const kind = first?.ok ? first.data.category : null;
  // Without letters a registration cannot be completed: leaving the trial profile would be for nothing.
  const { mail } = await getSiteStatus();
  const back = withCarried(searchHref({ category: kind }), { choice: formatChoice({ kind, ids }), task });
  return (
    <div className="flex flex-col gap-2 pt-3">
      <div className="flex flex-wrap items-center gap-3">
        {mail ? (
          <form action={signOutToRegisterAction}>
            <SubmitButton>{t("inquiries.gate.demoRegister")}</SubmitButton>
          </form>
        ) : null}
        <ButtonLink href={back} prefetch={false} variant="quiet">
          {t("inquiries.form.back")}
        </ButtonLink>
        {hasWedding ? (
          <ButtonLink href={inquiriesPath} prefetch={false} variant="quiet">
            {t("inquiries.gate.demoInquiries")}
          </ButtonLink>
        ) : null}
      </div>
      <p className="text-13">{t(mail ? "inquiries.gate.demoRegisterHint" : "inquiries.gate.demoRegisterOff")}</p>
    </div>
  );
}
