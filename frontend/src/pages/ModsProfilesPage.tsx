import { useMemo, useState } from "react";
import {
  AlertTriangleIcon,
  FolderArchiveIcon,
  FolderPlusIcon,
  PlusIcon,
  SearchIcon,
  UploadIcon,
} from "lucide-react";
import { Virtuoso } from "react-virtuoso";
import { toast } from "sonner";
import type {
  AppState,
  ImportConflict,
  ImportResult,
  MissingDependency,
  ModPack,
  Profile,
} from "@/api/client";
import { Choice } from "@/components/Choice";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ModRow } from "@/components/ModRow";
import { ProfileEmojiPicker } from "@/components/ProfileEmojiPicker";
import { ProfileStrip } from "@/components/ProfileStrip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import type { Messages } from "@/i18n";
import { showImportToast } from "@/lib/importToast";

type ModFilter = "all" | "enabled" | "issues";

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
  onReorderProfiles: (
    profileIds: string[],
  ) => Promise<{ ok: boolean; code?: string; error?: string }>;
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
          data-slot="drop-zone"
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

        <Choice
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", content: t.filterAll },
            { value: "enabled", content: t.filterEnabled },
            {
              value: "issues",
              content: (
                <>
                  {t.filterIssues}
                  {state.missing_dependencies.length > 0 && (
                    <span className="ml-1 text-starlight-ink">
                      {state.missing_dependencies.length}
                    </span>
                  )}
                </>
              ),
            },
          ]}
        />

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button size="default" variant="default" className="h-10 shrink-0 px-3.5 text-sm" />
            }
          >
            <PlusIcon className="size-4" />
            {t.addMod}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto">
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
        <Card className="flex shrink-0 items-center justify-between gap-3 px-4 py-3">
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
        </Card>
      )}

      {activeProfile.is_builtin && (
        <Card className="flex shrink-0 items-center justify-between gap-3 px-4 py-3">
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
        </Card>
      )}

      {!activeProfile.is_builtin && state.missing_dependencies.length > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-3 rounded-xl border border-starlight/40 bg-starlight/10 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2 text-sm text-starlight-ink">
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
      <Card className="min-h-0 flex-1">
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
            itemContent={(_index, mod) => (
              <ModRow
                mod={mod}
                enabled={!activeProfile.is_builtin && enabledSet.has(mod.id)}
                locked={activeProfile.is_builtin}
                missing={missingByModId.get(mod.id) ?? []}
                expanded={expandedModId === mod.id}
                t={t}
                onToggle={(enabled) => onToggleMod(activeProfile.id, mod.id, enabled)}
                onExpandedChange={(expanded) => setExpandedModId(expanded ? mod.id : null)}
                onEnableMissing={() => onEnableMissingDeps(activeProfile.id, mod.id)}
                onRemove={() => setModPendingRemove(mod)}
              />
            )}
          />
        )}
      </Card>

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
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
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
                {profileForEmoji
                  ? `${t.setProfileEmoji} — ${profileForEmoji.name}`
                  : t.setProfileEmoji}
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
            <Button variant="ghost" onClick={() => setProfileForEmoji(null)}>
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
            <Button variant="ghost" onClick={() => setProfileToRename(null)}>
              {t.cancel}
            </Button>
            <Button disabled={!profileNameDraft.trim()} onClick={() => void handleRenameSubmit()}>
              {t.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={profileToDelete !== null}
        title={profileToDelete ? t.deleteProfileConfirmTitle(profileToDelete.name) : ""}
        description={t.deleteProfileConfirmDesc}
        action={t.delete}
        destructive
        t={t}
        onCancel={() => setProfileToDelete(null)}
        onConfirm={async () => {
          if (!profileToDelete) return;
          const { id, name } = profileToDelete;
          const ok = await onDeleteProfile(id);
          setProfileToDelete(null);
          if (ok) toast.success(`Deleted "${name}"`);
        }}
      />

      <ConfirmDialog
        open={modPendingRemove !== null}
        title={t.removeModTitle}
        description={
          modPendingRemove ? t.removeModDesc(modPendingRemove.name, profilesUsingPendingMod) : ""
        }
        action={t.remove}
        destructive
        t={t}
        onCancel={() => setModPendingRemove(null)}
        onConfirm={async () => {
          if (!modPendingRemove) return;
          const { id, name } = modPendingRemove;
          const ok = await onRemoveMod(id);
          setModPendingRemove(null);
          if (ok) toast.success(`Removed "${name}"`);
        }}
      />

      {/* An imported mod has the UniqueID of one in the library */}
      <ConfirmDialog
        open={activeConflict !== null}
        title={t.conflictTitle}
        description={
          activeConflict
            ? t.conflictDesc(activeConflict.incoming_name, activeConflict.existing_name)
            : ""
        }
        action={t.replace}
        t={t}
        onCancel={onDismissConflicts}
        onConfirm={async () => {
          const res = await onResolveConflictReplace(pendingConflicts.map((c) => c.source_path));
          if (res) showImportToast(res);
        }}
      />
    </div>
  );
}
