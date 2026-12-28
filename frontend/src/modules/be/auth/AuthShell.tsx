import type { ReactNode } from "react";

import { Card, Container, PageHeader } from "@/ui";

// Общата рамка на страниците за вход и регистрация: тясна колона, заглавие и бяла карта.
// На телефон заема цялата ширина; на по-голям екран е около 58 знака широка.

export function AuthShell({
  title,
  lead,
  children,
  aside,
}: {
  title: ReactNode;
  lead?: ReactNode;
  children: ReactNode;
  /** Под картата: връзки към другите страници, пробният профил. */
  aside?: ReactNode;
}) {
  return (
    <Container>
      <div className="mx-auto flex w-full max-w-lead flex-col gap-4 pb-12">
        <PageHeader title={title} lead={lead} />
        <Card>{children}</Card>
        {aside ? <div className="flex flex-col gap-4">{aside}</div> : null}
      </div>
    </Container>
  );
}

/** Ред „Нямате профил? Регистрирайте се“. */
export function AuthSwitch({ question, children }: { question: ReactNode; children: ReactNode }) {
  return (
    <p className="text-14 text-muted">
      {question} {children}
    </p>
  );
}
