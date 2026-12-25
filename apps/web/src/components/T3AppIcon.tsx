import { AppWindowIcon } from "lucide-react";

/** Stands for the T3 Code app on GitHub. T3's own icon may not be in a changed window. */
export function T3AppIcon(props: { readonly className?: string }) {
  return <AppWindowIcon aria-hidden className={props.className} />;
}
