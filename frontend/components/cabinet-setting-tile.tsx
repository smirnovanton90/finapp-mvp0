import type { ComponentProps, ReactNode } from "react";
import { AUTH_PRIMARY_STYLE } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { ACCENT_FILL_LIGHT_SOLID, ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

export function CabinetSettingTile({ title, status, action, children }: {
  title: string;
  status?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-3 rounded-[10px] p-4" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0 space-y-1">
          <p className="text-base" style={{ color: ACTIVE_TEXT_DARK }}>{title}</p>
          {status && <div className="break-words text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>{status}</div>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

export function CabinetSettingAction(props: Pick<ComponentProps<typeof Button>, "children" | "disabled" | "onClick" | "aria-expanded" | "aria-label">) {
  return (
    <Button
      {...props}
      type="button"
      variant="authPrimary"
      style={AUTH_PRIMARY_STYLE}
      className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm sm:w-auto"
    />
  );
}
