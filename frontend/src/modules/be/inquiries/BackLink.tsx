import Link from "next/link";

import { Icon } from "@/ui";

/** Връзката нагоре: „← Към всички запитвания“. */
export function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} prefetch={false} className="inline-flex min-h-11 items-center gap-1.5 self-start font-bold underline">
      <Icon name="back" className="size-[18px]" />
      {children}
    </Link>
  );
}
