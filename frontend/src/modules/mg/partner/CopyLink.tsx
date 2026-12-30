"use client";

import { useState, useSyncExternalStore } from "react";

import { t } from "@/i18n";
import { Button, Field, Input } from "@/ui";

const never = () => () => {};
const canCopy = () => Boolean(navigator.clipboard);

/**
 * Връзката на поканата за собственика: поле само за четене (маркира се и без JavaScript) и бутон
 * за копиране — само там, където браузърът може да копира.
 */
export function CopyLink({ link, hint }: { link: string; hint: string }) {
  const clipboard = useSyncExternalStore(never, canCopy, () => false);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Браузърът отказа: връзката стои в полето и се копира на ръка.
      setCopied(false);
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <Field label={t("partner.waiting.link")} hint={hint}>
        <Input name="link" type="text" readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
      </Field>
      {clipboard ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="quiet" onClick={copy}>
            {t("partner.waiting.copy")}
          </Button>
          <span role="status" className="text-14 text-muted">
            {copied ? t("partner.waiting.copied") : null}
          </span>
        </div>
      ) : null}
    </div>
  );
}
