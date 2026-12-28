import { Icon } from "./Icon";

/** Ключалката за платеното — знакът „lock“ от общите икони, в цвета на текста. */
export function LockIcon({ className = "size-[18px]" }: { className?: string }) {
  return <Icon name="lock" className={className} />;
}
