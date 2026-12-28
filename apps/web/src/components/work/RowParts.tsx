import { useGT } from "gt-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "~/lib/utils";
import { SidebarHeaderIconButton } from "../sidebar/SidebarThreadHeader";
import { SidebarMenuItem, useSidebar } from "../ui/sidebar";
import { LineInput } from "./LineInput";

/** Opens something, and puts the list away first where it covers the page. */
export function useGo() {
  const { isMobile, setOpenMobile } = useSidebar();
  return (open: () => unknown) => {
    if (isMobile) setOpenMobile(false);
    void open();
  };
}

/** The end of a row: its mark, or room for `buttons` buttons while they show. */
export function RowEnd(props: { readonly buttons: 0 | 1 | 2 | 3; readonly children?: ReactNode }) {
  if (props.buttons === 0) return <span className="flex shrink-0">{props.children}</span>;
  return (
    <>
      <span className="flex shrink-0 group-focus-within/menu-item:hidden group-hover/menu-item:hidden group-has-data-popup-open/menu-item:hidden empty:hidden not-pointer-fine:me-6">
        {props.children}
      </span>
      <span
        aria-hidden
        className={cn(
          "hidden shrink-0 group-focus-within/menu-item:block group-hover/menu-item:block group-has-data-popup-open/menu-item:block not-pointer-fine:hidden!",
          { 1: "w-5", 2: "w-11", 3: "w-17" }[props.buttons],
        )}
      />
    </>
  );
}

export function RowButtons({ children }: { readonly children: ReactNode }) {
  return (
    <div className="absolute inset-y-0 end-0.5 flex items-center opacity-0 group-hover/menu-item:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100 not-pointer-fine:opacity-100">
      {children}
    </div>
  );
}

/** A small button at the end of a row. Without a mouse only the menu is there. */
const rowButton = "size-6 [&>svg]:size-3.5";
const mouseButton = `${rowButton} not-pointer-fine:hidden`;

export function RowButton({
  isMouseOnly = false,
  ...props
}: Omit<ComponentProps<typeof SidebarHeaderIconButton>, "className"> & {
  readonly isMouseOnly?: boolean | undefined;
}) {
  return <SidebarHeaderIconButton {...props} className={isMouseOnly ? mouseButton : rowButton} />;
}

/** A row while its chat gets another title. */
export function RenameRow(props: {
  readonly title: string;
  readonly onSave: (title: string) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  return (
    <SidebarMenuItem>
      <LineInput
        text={props.title}
        label={gt`Chat title`}
        onSave={(title) => {
          props.onSave(title);
          props.onClose();
        }}
        onCancel={props.onClose}
      />
    </SidebarMenuItem>
  );
}
