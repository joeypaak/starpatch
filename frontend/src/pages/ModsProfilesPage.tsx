import { useMemo, useState } from "react";
import {
  AlertTriangleIcon,
  ChevronRightIcon,
  FolderArchiveIcon,
  FolderPlusIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { Virtuoso } from "react-virtuoso";
import { cn } from "cn";
import { toast } from "sonner";
import type {
  AppState,
  ImportConflict,
  ImportResult,
  MissingDependency,
  ModPack,
  Profile,
} from "@/api/client";
import { ProfileEmojiPicker } from "@/components/ProfileEmojiPicker";
import { ProfileStrip } from "@/components/ProfileStrip";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Messages } from "@/i18n";

type ModFilter = "all" | "enabled" | "issues";

function showImportToast(result: ImportResult) {
  const added = result.imported.length;
  const replaced = result.replaced.length;
  if (added > 0 || replaced > 0) {
    const parts: string[] = [];
    if (added > 0) parts.push(`Imported ${added}`);
    if (replaced > 0) parts.push(`Updated ${replaced}`);
    toast.success(parts.join(", "));
  }
  for (const err of result.errors) {
    toast.error(err);
  }
}

export function ModsProfilesPage({
  state,
  activeProfile,
  pendingConflicts,
  isDraggingFiles,
  t,
  onSelectProfile,
  onCreateProfile,
  onRenameProfile,
  onSetProfileEmoji,
  onReorderProfiles,
  onDuplicateProfile,
  onDeleteProfile,
  onToggleMod,
  onEnableMissingDeps,
  onPickImport,
  onResolveConflictReplace,
  onDismissConflicts,
  onImportDefaultMods,
  onDismissFirstRunImport,
  onRemoveMod,
}: {
  state: AppState;
  activeProfile: Profile;
  pendingConflicts: ImportConflict[];
  isDraggingFiles: boolean;
  t: Messages;
  onSelectProfile: (id: string) => void;
  onCreateProfile: (name: string, emoji?: string | null) => Promise<boolean>;
  onRenameProfile: (id: string, name: string) => Promise<boolean>;
  onSetProfileEmoji: (id: string, emoji: string | null) => Promise<boolean>;
  onReorderProfiles: (profileIds: string[]) => Promise<{ ok: boolean; code?: string; error?: string }>;
  onDuplicateProfile: (id: string) => Promise<boolean>;
  onDeleteProfile: (id: string) => Promise<boolean>;
  onToggleMod: (profileId: string, modId: string, enabled: boolean) => void;
  onEnableMissingDeps: (profileId: string, modId?: string) => void;
  onPickImport: (mode: "archive" | "folder") => Promise<ImportResult | null>;
  onResolveConflictReplace: (paths: string[]) => Promise<ImportResult | null>;
  onDismissConflicts: () => void;
  onImportDefaultMods: () => Promise<ImportResult | null>;
  onDismissFirstRunImport: () => void;
  onRemoveMod: (modId: string) => Promise<boolean>;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ModFilter>("all");
  const [expandedModId, setExpandedModId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [profileToRename, setProfileToRename] = useState<Profile | null>(null);
  const [profileForEmoji, setProfileForEmoji] = useState<Profile | null>(null);
  const [profileToDelete, setProfileToDelete] = useState<Profile | null>(null);
  const [profileNameDraft, setProfileNameDraft] = useState("");
  const [profileEmojiDraft, setProfileEmojiDraft] = useState("");
  const [modPendingRemove, setModPendingRemove] = useState<ModPack | null>(null);

  const enabledSet = useMemo(
    () => new Set(activeProfile.enabled_mod_ids),
    [activeProfile.enabled_mod_ids],
  );

  const missingByModId = useMemo(() => {
    const map = new Map<string, MissingDependency[]>();
    for (const dep of state.missing_dependencies) {
      const list = map.get(dep.mod_id) ?? [];
      list.push(dep);
      map.set(dep.mod_id, list);
    }
    return map;
  }, [state.missing_dependencies]);

  const filteredMods = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.mods.filter((mod) => {
      if (filter === "enabled" && !enabledSet.has(mod.id)) return false;
      if (filter === "issues" && !missingByModId.has(mod.id)) return false;
      if (!q) return true;
      return (
        mod.name.toLowerCase().includes(q) ||
        mod.author.toLowerCase().includes(q) ||
        mod.unique_ids.some((uid) => uid.toLowerCase().includes(q))
      );
    });
  }, [state.mods, query, filter, enabledSet, missingByModId]);

  const firstModdedProfile = state.profiles.find((p) => !p.is_builtin);
  const enableableMissingCount = state.missing_dependencies.filter(
    (d) => d.available_mod_id !== null,
  ).length;

  const activeConflict = pendingConflicts[0] ?? null;

  const profilesUsingPendingMod = useMemo(() => {
    if (!modPendingRemove) return [];
    return state.profiles
      .filter((p) => !p.is_builtin && p.enabled_mod_ids.includes(modPendingRemove.id))
      .map((p) => p.name);
  }, [modPendingRemove, state.profiles]);

  const handleCreateSubmit = async () => {
    const trimmed = profileNameDraft.trim();
    if (!trimmed) return;
    const emoji = profileEmojiDraft.trim() || null;
    const ok = await onCreateProfile(trimmed, emoji);
    if (ok) {
      setCreateOpen(false);
      setProfileNameDraft("");
      setProfileEmojiDraft("");
      toast.success(`Created "${trimmed}"`);
    }
  };

  const handleRenameSubmit = async () => {
    const trimmed = profileNameDraft.trim();
    if (!trimmed || !profileToRename) return;
    const ok = await onRenameProfile(profileToRename.id, trimmed);
    if (ok) {
      setProfileToRename(null);
      setProfileNameDraft("");
      toast.success(`Renamed to "${trimmed}"`);
    }
  };

  const handleEmojiSubmit = async () => {
    if (!profileForEmoji) return;
    const emoji = profileEmojiDraft.trim() || null;
    const ok = await onSetProfileEmoji(profileForEmoji.id, emoji);
    if (ok) {
      setProfileForEmoji(null);
      setProfileEmojiDraft("");
    }
  };

  const handlePickImport = async (mode: "archive" | "folder") => {
    const res = await onPickImport(mode);
    if (res) showImportToast(res);
  };

  const handleImportExisting = async () => {
    const res = await onImportDefaultMods();
    if (res) showImportToast(res);
  };

  return (
    <div
      role="region"
      aria-label={t.modDropZone}
      className="relative flex h-full min-h-0 flex-col gap-3.5 overflow-hidden px-5 py-4"
    >
      {isDraggingFiles && (
        <div
          role="status"
          className="pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-primary bg-background/95 p-6 text-center"
        >
          <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <UploadIcon aria-hidden="true" className="size-6" />
          </div>
          <p className="text-base font-semibold">{t.dropModsTitle}</p>
          <p className="max-w-xs text-sm text-muted-foreground">{t.dropModsHint}</p>
        </div>
      )}
      {/* 1. Profile Switcher & CRUD Strip */}
      <ProfileStrip
        profiles={state.profiles}
        activeProfileId={activeProfile.id}
        t={t}
        onSelectProfile={onSelectProfile}
        onReorderProfiles={onReorderProfiles}
        onCreateProfile={() => {
          setProfileNameDraft("");
          setProfileEmojiDraft("");
          setCreateOpen(true);
        }}
        onRenameProfile={(profile) => {
          setProfileNameDraft(profile.name);
          setProfileToRename(profile);
        }}
        onEditEmoji={(profile) => {
          setProfileEmojiDraft(profile.emoji ?? "");
          setProfileForEmoji(profile);
        }}
        onDuplicateProfile={onDuplicateProfile}
        onDeleteProfile={setProfileToDelete}
      />

      {/* 2. Search, Filter & Add Mod Toolbar */}
      <div className="flex shrink-0 items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchMods}
            className="h-10 bg-card pl-9 text-sm"
          />
        </div>

        <ToggleGroup
          value={[filter]}
          multiple={false}
          variant="outline"
          size="default"
          spacing={0}
          onValueChange={(vals) => {
            const next = vals[0] as ModFilter | undefined;
            if (next) setFilter(next);
          }}
          className="shrink-0 bg-card"
        >
          <ToggleGroupItem value="all" className="h-10 px-3 text-xs">
            {t.filterAll}
          </ToggleGroupItem>
          <ToggleGroupItem value="enabled" className="h-10 px-3 text-xs">
            {t.filterEnabled}
          </ToggleGroupItem>
          <ToggleGroupItem value="issues" className="h-10 px-3 text-xs">
            {t.filterIssues}
            {state.missing_dependencies.length > 0 && (
              <span className="ml-1 text-[#8a570c] dark:text-[#f6c866]">
                {state.missing_dependencies.length}
              </span>
            )}
          </ToggleGroupItem>
        </ToggleGroup>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button size="default" variant="default" className="h-10 shrink-0 px-3.5 text-sm" />
            }
          >
            <PlusIcon className="size-4" />
            {t.addMod}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => void handlePickImport("archive")}>
              <FolderArchiveIcon className="size-4" />
              {t.importArchive}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void handlePickImport("folder")}>
              <FolderPlusIcon className="size-4" />
              {t.importFolder}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* 3. Contextual Banners */}
      {state.existing_default_mods_count > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
          <div className="min-w-0 space-y-0.5">
            <p className="truncate text-sm font-medium">
              {t.firstRunImportTitle(state.existing_default_mods_count)}
            </p>
            <p className="truncate text-xs text-muted-foreground">{t.firstRunImportDesc}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button size="sm" variant="ghost" onClick={onDismissFirstRunImport}>
              {t.dismiss}
            </Button>
            <Button size="sm" onClick={() => void handleImportExisting()}>
              {t.importExisting}
            </Button>
          </div>
        </div>
      )}

      {activeProfile.is_builtin && (
        <div className="flex shrink-0 items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-medium">{t.vanillaReadOnlyTitle}</p>
            <p className="text-xs text-muted-foreground">{t.vanillaReadOnlyDesc}</p>
          </div>
          {firstModdedProfile && (
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              onClick={() => onSelectProfile(firstModdedProfile.id)}
            >
              {t.switchToModded}
            </Button>
          )}
        </div>
      )}

      {!activeProfile.is_builtin && state.missing_dependencies.length > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-3 rounded-xl border border-starlight/40 bg-starlight/10 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2 text-sm text-[#8a570c] dark:text-[#f6c866]">
            <AlertTriangleIcon className="size-4 shrink-0" />
            <span className="truncate font-medium">
              {t.missingDepsBanner(state.missing_dependencies.length)}
            </span>
          </div>
          {enableableMissingCount > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              onClick={() => onEnableMissingDeps(activeProfile.id)}
            >
              {t.enableAllMissing}
            </Button>
          )}
        </div>
      )}

      {/* 4. Virtualized Mod List (react-virtuoso) */}
      <div className="min-h-0 flex-1 overflow-hidden rounded-xl border bg-card">
        {state.mods.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <UploadIcon className="size-5" />
            </div>
            <div className="max-w-sm space-y-1.5">
              <p className="text-base font-medium">{t.emptyLibraryTitle}</p>
              <p className="text-sm text-muted-foreground">{t.emptyLibraryDesc}</p>
            </div>
            <div className="flex items-center gap-2.5">
              <Button size="default" onClick={() => void handlePickImport("archive")}>
                <FolderArchiveIcon className="size-4" />
                {t.importArchive}
              </Button>
              <Button
                size="default"
                variant="outline"
                onClick={() => void handlePickImport("folder")}
              >
                <FolderPlusIcon className="size-4" />
                {t.importFolder}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{t.dropModsHint}</p>
          </div>
        ) : filteredMods.length === 0 ? (
          <div className="flex h-full items-center justify-center p-8 text-sm text-muted-foreground">
            {t.noSearchMatches}
          </div>
        ) : (
          <Virtuoso
            style={{ height: "100%" }}
            data={filteredMods}
            computeItemKey={(_index, mod) => mod.id}
            itemContent={(_index, mod) => {
              const isEnabled = !activeProfile.is_builtin && enabledSet.has(mod.id);
              const missing = missingByModId.get(mod.id) ?? [];
              const isExpanded = expandedModId === mod.id;

              return (
                <Collapsible
                  open={isExpanded}
                  onOpenChange={(open) => setExpandedModId(open ? mod.id : null)}
                  className="border-b border-border/60 last:border-b-0"
                >
                  <div
                    className={cn(
                      "flex items-center gap-3.5 px-4 py-3.5 transition-colors duration-200 hover:bg-accent/55",
                      isExpanded && "bg-accent/35",
                    )}
                  >
                    <Switch
                      checked={isEnabled}
                      disabled={activeProfile.is_builtin}
                      onCheckedChange={(checked) =>
                        onToggleMod(activeProfile.id, mod.id, checked)
                      }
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
                            <Badge
                              variant="outline"
                              className="border-starlight/45 bg-starlight/10 text-[#8a570c] dark:text-[#f6c866]"
                            >
                              <AlertTriangleIcon className="size-3" />
                              {missing.length}
                            </Badge>
                          )}
                        </div>
                        {mod.author && (
                          <p className="truncate text-xs text-muted-foreground">{mod.author}</p>
                        )}
                      </div>

                      <ChevronRightIcon
                        className={cn(
                          "size-4 shrink-0 text-muted-foreground transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
                          isExpanded && "rotate-90 text-foreground",
                        )}
                      />
                    </CollapsibleTrigger>
                  </div>

                  <CollapsibleContent>
                    <div className="border-t border-border/50 bg-muted/35">
                      <div className="translate-y-0 space-y-3 px-4 py-3.5 text-sm transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-data-[starting-style]/collapsible-content:-translate-y-1.5 group-data-[ending-style]/collapsible-content:-translate-y-1.5 motion-reduce:transition-none">
                        {mod.description && (
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            {mod.description}
                          </p>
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
                              <span className="text-xs font-medium text-[#8a570c] dark:text-[#f6c866]">
                                {t.missingDepsBanner(missing.length)}
                              </span>
                              {missing.some((d) => d.available_mod_id) && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => onEnableMissingDeps(activeProfile.id, mod.id)}
                                >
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
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => setModPendingRemove(mod)}
                          >
                            <Trash2Icon className="size-3.5" />
                            {t.remove}
                          </Button>
                        </div>
                      </div>
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              );
            }}
          />
        )}
      </div>

      {state.mods.length > 0 && (
        <p className="flex shrink-0 items-center justify-center gap-2 text-center text-xs text-muted-foreground">
          <UploadIcon aria-hidden="true" className="size-3.5 shrink-0" />
          {t.dropModsHint}
        </p>
      )}

      {/* Create Profile Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.newProfile}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <Input
              autoFocus
              value={profileNameDraft}
              onChange={(e) => setProfileNameDraft(e.target.value)}
              placeholder={t.profileNamePlaceholder}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreateSubmit();
              }}
            />
            <ProfileEmojiPicker
              value={profileEmojiDraft}
              locale={state.settings.language}
              onChange={setProfileEmojiDraft}
              t={t}
            />
          </div>
          <DialogFooter className="flex-row justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              {t.cancel}
            </Button>
            <Button disabled={!profileNameDraft.trim()} onClick={() => void handleCreateSubmit()}>
              {t.create}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Set Profile Emoji Dialog */}
      <Dialog
        open={Boolean(profileForEmoji)}
        onOpenChange={(open) => {
          if (!open) setProfileForEmoji(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {profileEmojiDraft.trim() && (
                <span className="text-lg leading-none">{profileEmojiDraft.trim()}</span>
              )}
              <span className="truncate">
                {profileForEmoji ? `${t.setProfileEmoji} — ${profileForEmoji.name}` : t.setProfileEmoji}
              </span>
            </DialogTitle>
          </DialogHeader>
          <ProfileEmojiPicker
            value={profileEmojiDraft}
            locale={state.settings.language}
            showLabel={false}
            onChange={setProfileEmojiDraft}
            t={t}
          />
          <DialogFooter className="flex-row justify-end gap-2">
            <Button variant="outline" onClick={() => setProfileForEmoji(null)}>
              {t.cancel}
            </Button>
            <Button onClick={() => void handleEmojiSubmit()}>{t.save}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename Profile Dialog */}
      <Dialog
        open={Boolean(profileToRename)}
        onOpenChange={(open) => {
          if (!open) setProfileToRename(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.renameProfile}</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={profileNameDraft}
            onChange={(e) => setProfileNameDraft(e.target.value)}
            placeholder={t.profileNamePlaceholder}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleRenameSubmit();
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setProfileToRename(null)}>
              {t.cancel}
            </Button>
            <Button disabled={!profileNameDraft.trim()} onClick={() => void handleRenameSubmit()}>
              {t.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Profile Confirmation */}
      <AlertDialog
        open={Boolean(profileToDelete)}
        onOpenChange={(open) => {
          if (!open) setProfileToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {profileToDelete ? t.deleteProfileConfirmTitle(profileToDelete.name) : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>{t.deleteProfileConfirmDesc}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                if (!profileToDelete) return;
                const { id, name } = profileToDelete;
                const ok = await onDeleteProfile(id);
                setProfileToDelete(null);
                if (ok) toast.success(`Deleted "${name}"`);
              }}
            >
              {t.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Remove Mod Confirmation */}
      <AlertDialog
        open={Boolean(modPendingRemove)}
        onOpenChange={(open) => {
          if (!open) setModPendingRemove(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.removeModTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {modPendingRemove
                ? t.removeModDesc(modPendingRemove.name, profilesUsingPendingMod)
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                if (!modPendingRemove) return;
                const name = modPendingRemove.name;
                const ok = await onRemoveMod(modPendingRemove.id);
                setModPendingRemove(null);
                if (ok) toast.success(`Removed "${name}"`);
              }}
            >
              {t.remove}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Duplicate UniqueID Conflict Prompt */}
      <AlertDialog
        open={Boolean(activeConflict)}
        onOpenChange={(open) => {
          if (!open) onDismissConflicts();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.conflictTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {activeConflict
                ? t.conflictDesc(activeConflict.incoming_name, activeConflict.existing_name)
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={onDismissConflicts}>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                const paths = pendingConflicts.map((c) => c.source_path);
                const res = await onResolveConflictReplace(paths);
                if (res) showImportToast(res);
              }}
            >
              {t.replace}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
