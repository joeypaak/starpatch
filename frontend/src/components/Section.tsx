import type { ReactNode } from "react";
import { cn } from "cn";
import { Card } from "@/components/ui/card";

/** A title with a card of rows below it, and lines between the rows. */
export function Section({
  title,
  action,
  children,
}: {
  title: string;
  /** Something to press, next to the title. */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-xs font-medium text-muted-foreground">{title}</h2>
        {action}
      </div>
      <Card className="divide-y">{children}</Card>
    </section>
  );
}

/** One setting: what it is on the left, and what you change it with on the right. */
export function SettingRow({
  title,
  description,
  className,
  children,
}: {
  title: ReactNode;
  description?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-4 px-4 py-4", className)}>
      <div className="min-w-0 space-y-0.5">
        <div className="text-sm font-medium">{title}</div>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}
