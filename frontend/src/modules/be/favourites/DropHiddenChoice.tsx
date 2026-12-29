"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { t } from "@/i18n";
import { CHOICE_PARAM, favouritesPath } from "@/lib/routes";
import { Notice } from "@/ui";

import { formatChoice, parseChoice } from "../inquiries/choice";

// В „Любими“ скрита фирма не се избира: запитването оттам може да е общо. Изборът от търсенето
// идва в адреса, затова скритите се махат от него — и се казва, че са махнати.

export function DropHiddenChoice({ firms }: { firms: number[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const choice = parseChoice(params?.get(CHOICE_PARAM));
  const kept = choice.ids.filter((id) => !firms.includes(id));
  // Новият адрес, когато има какво да се махне; иначе null.
  let cleaned: string | null = null;
  if (kept.length < choice.ids.length) {
    const next = new URLSearchParams(params?.toString());
    const value = formatChoice({ kind: choice.kind, ids: kept });
    if (value) next.set(CHOICE_PARAM, value);
    else next.delete(CHOICE_PARAM);
    const query = next.toString();
    cleaned = query ? `${favouritesPath}?${query}` : favouritesPath;
  }
  const [dropped, setDropped] = useState(false);
  if (cleaned !== null && !dropped) setDropped(true);

  useEffect(() => {
    // През рутера, а не с history.replaceState: при първото отваряне той още не следи адреса.
    if (cleaned !== null) router.replace(`${cleaned}${window.location.hash}`, { scroll: false });
  }, [cleaned, router]);

  return dropped ? <Notice tone="info">{t("favourites.list.droppedHidden")}</Notice> : null;
}
