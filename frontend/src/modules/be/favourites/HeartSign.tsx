import { Icon } from "@/ui";

/** Знакът „сърце“: запълнен, когато фирмата е в любими. Думите до него казват същото. */
export function HeartSign({ filled }: { filled: boolean }) {
  return <Icon name="favourite" className={filled ? "size-6" : "size-6 [&_.fill-spot-rose]:fill-none"} />;
}
