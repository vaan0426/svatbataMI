import Link from "next/link";

import { t } from "@/i18n";
import { inquiriesPath } from "@/lib/routes";
import { Notice } from "@/ui";

// Когато запитванията към задачите не са прочетени докрай: казва се, за да не изглежда, че
// под задачата няма изпратено запитване. „Опитайте пак“ е обикновена връзка: към същия адрес
// страницата трябва да се зареди наново.

const LINK = "inline-flex min-h-11 items-center font-bold underline";

export function SentFailedNote({ retryHref }: { retryHref: string }) {
  return (
    <Notice tone="warning">
      <p>{t("tasks.firm.sentFailed")}</p>
      <p className="flex flex-wrap gap-x-5">
        <Link href={inquiriesPath} prefetch={false} className={LINK}>
          {t("tasks.firm.toInquiries")}
        </Link>
        <a href={retryHref} className={LINK}>
          {t("states.retry")}
        </a>
      </p>
    </Notice>
  );
}
