import { Fragment, type ReactNode } from "react";

// Текст от речника с части вътре (например връзки): "Приемам {terms} и {privacy}."
// → ["Приемам ", <връзка>, " и ", <връзка>, "."]. Непознато {име} остава както е.

export function richText(template: string, parts: Record<string, ReactNode>): ReactNode[] {
  return template.split(/(\{\w+\})/g).map((piece, index) => {
    const match = /^\{(\w+)\}$/.exec(piece);
    const name = match?.[1];
    if (name && Object.prototype.hasOwnProperty.call(parts, name)) {
      return <Fragment key={index}>{parts[name]}</Fragment>;
    }
    return <Fragment key={index}>{piece}</Fragment>;
  });
}
