import { AlertTriangleIcon, ChevronRightIcon, Trash2Icon } from "lucide-react";
import { cn } from "cn";
import type { MissingDependency, ModPack } from "@/api/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Switch } from "@/components/ui/switch";
import type { Messages } from "@/i18n";

/** One mod in the list: a switch, its name, and details that fold out. */
export function ModRow({
  mod,
  enabled,
  locked,
  missing,
  expanded,
  t,
  onToggle,
  onExpandedChange,
  onEnableMissing,
  onRemove,
}: {
  mod: ModPack;
  enabled: boolean;
  /** Vanilla has no mods, so there is nothing to switch. */
  locked: boolean;
  missing: MissingDependency[];
  expanded: boolean;
  t: Messages;
  onToggle: (enabled: boolean) => void;
  onExpandedChange: (expanded: boolean) => void;
  onEnableMissing: () => void;
  onRemove: () => void;
}) {
  return (
    <Collapsible open={expanded} onOpenChange={onExpandedChange}>
      <div
        className={cn(
          "flex items-center gap-3.5 px-4 py-3.5 transition-colors duration-200 hover:bg-accent/55",
          expanded && "bg-accent/35",
        )}
      >
        <Switch
          checked={enabled}
          disabled={locked}
          onCheckedChange={onToggle}
          aria-label={`Toggle ${mod.name}`}
        />

        <CollapsibleTrigger className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-medium">{mod.name}</span>
              {mod.version && (
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  v{mod.version}
                </span>
              )}
              {mod.sub_mods.length > 1 && (
                <Badge variant="secondary">{t.subModsCount(mod.sub_mods.length)}</Badge>
              )}
              {missing.length > 0 && (
                <Badge variant="warning">
                  <AlertTriangleIcon className="size-3" />
                  {missing.length}
                </Badge>
              )}
            </div>
            {mod.author && <p className="truncate text-xs text-muted-foreground">{mod.author}</p>}
          </div>

          <ChevronRightIcon
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
              expanded && "rotate-90 text-foreground",
            )}
          />
        </CollapsibleTrigger>
      </div>

      <CollapsibleContent>
        <div className="border-t border-border/50 bg-muted/35">
          <div className="translate-y-0 space-y-3 px-4 py-3.5 text-sm transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-data-[starting-style]/collapsible-content:-translate-y-1.5 group-data-[ending-style]/collapsible-content:-translate-y-1.5">
            {mod.description && (
              <p className="text-xs leading-relaxed text-muted-foreground">{mod.description}</p>
            )}

            {mod.sub_mods.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">
                  {t.subModsCount(mod.sub_mods.length)}
                </p>
                <div className="space-y-1">
                  {mod.sub_mods.map((sub) => (
                    <div
                      key={`${sub.relative_path}:${sub.unique_id}`}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate font-medium">{sub.name}</span>
                      <span className="font-mono truncate text-muted-foreground">
                        {sub.unique_id}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {missing.length > 0 && (
              <div className="space-y-2 rounded-lg border border-starlight/35 bg-starlight/10 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-starlight-ink">
                    {t.missingDepsBanner(missing.length)}
                  </span>
                  {missing.some((d) => d.available_mod_id) && (
                    <Button size="sm" variant="outline" onClick={onEnableMissing}>
                      {t.enableMissing}
                    </Button>
                  )}
                </div>
                {missing.map((dep) => (
                  <div
                    key={dep.required_unique_id}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-mono truncate">{dep.required_unique_id}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {dep.available_mod_name ?? t.notInLibrary}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="font-mono truncate text-xs text-muted-foreground select-text">
                {mod.unique_ids[0] ?? mod.folder_name}
              </span>
              <Button size="sm" variant="destructive" onClick={onRemove}>
                <Trash2Icon className="size-3.5" />
                {t.remove}
              </Button>
            </div>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
