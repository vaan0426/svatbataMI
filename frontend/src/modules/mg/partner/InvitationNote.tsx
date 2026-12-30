import { t } from "@/i18n";
import { getMyInvitation } from "@/lib/api";
import { invitationPath } from "@/lib/routes";
import { ButtonLink, Notice } from "@/ui";

/**
 * „Имате покана“ горе в „Моята сватба“ — за регистриралия се след поканата: връзката не се носи
 * през регистрацията, сървърът я намира по потвърдения имейл. При неуспех — мълчание.
 * Вика се направо (не като елемент), както SummaryBlock.
 */
export async function InvitationNote({ token }: { token: string }) {
  const result = await getMyInvitation(token);
  if (!result.ok || !result.data.token) return null;
  return (
    <Notice
      action={
        <ButtonLink href={invitationPath(result.data.token)} prefetch={false} variant="quiet">
          {t("partner.note.action")}
        </ButtonLink>
      }
    >
      {t("partner.note.text")}
    </Notice>
  );
}
