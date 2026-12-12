import type { Profile } from "@/api/client";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Messages } from "@/i18n";
import { cn } from "cn";

export function ProfileSelect({
  profiles,
  activeProfileId,
  onSelect,
  t,
  size = "sm",
  className,
  ariaLabel,
}: {
  profiles: Profile[];
  activeProfileId: string;
  onSelect: (profileId: string) => void;
  t: Messages;
  size?: "sm" | "default";
  className?: string;
  ariaLabel?: string;
}) {
  const active = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];

  return (
    <Select
      value={activeProfileId}
      onValueChange={(val) => {
        if (val) onSelect(val);
      }}
    >
      <SelectTrigger
        size={size}
        aria-label={ariaLabel ?? t.profile}
        className={cn("bg-card", className)}
      >
        <SelectValue className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          {active?.emoji && (
            <span aria-hidden="true" className="shrink-0 leading-none">
              {active.emoji}
            </span>
          )}
          <span className="min-w-0 truncate font-medium" title={active?.name}>
            {active?.name ?? t.profile}
          </span>
          {active && (
            <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
              {active.is_builtin ? t.profileBuiltin : `${active.enabled_mod_ids.length}`}
            </span>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false}>
        {profiles.map((profile) => (
          <SelectItem key={profile.id} value={profile.id} indicatorStyle="circle">
            {profile.emoji && (
              <span aria-hidden="true" className="shrink-0 leading-none">
                {profile.emoji}
              </span>
            )}
            <span className="min-w-0 flex-1 truncate font-medium" title={profile.name}>
              {profile.name}
            </span>
            <span className={cn(
              "shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] leading-none font-medium tabular-nums",
              profile.id === activeProfileId
                ? "border-current/25 bg-card text-card-foreground"
                : "border-border/80 text-muted-foreground",
            )}>
              {profile.is_builtin ? t.profileBuiltin : `${profile.enabled_mod_ids.length}`}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
