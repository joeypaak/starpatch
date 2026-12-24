import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import {
  arrayMove,
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ChevronDownIcon,
  CopyPlusIcon,
  GripVerticalIcon,
  PencilIcon,
  PlusIcon,
  SmilePlusIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import type { Profile } from "@/api/client";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Messages } from "@/i18n";
import { useReducedMotion } from "@/lib/motion";
import { cn } from "cn";

function SortableProfilePill({
  profile,
  selected,
  disabled,
  t,
  children,
}: {
  profile: Profile;
  selected: boolean;
  disabled: boolean;
  t: Messages;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: profile.id,
    disabled,
    transition: reducedMotion ? null : { duration: 180, easing: "ease" },
  });

  return (
    <div
      ref={setNodeRef}
      role="listitem"
      data-slot="profile-pill"
      data-profile-id={profile.id}
      data-selected={selected ? "" : undefined}
      data-dragging={isDragging ? "" : undefined}
      style={{
        // Keep each pill's natural size instead of scaling it to the drop target.
        transform: CSS.Translate.toString(transform),
        transition,
      }}
      className={cn(
        "relative flex h-9 shrink-0 items-center rounded-full border pr-1 pl-1 transition-colors has-[[data-slot=dropdown-menu-trigger]:focus-visible]:ring-2 has-[[data-slot=dropdown-menu-trigger]:focus-visible]:ring-ring",
        selected
          ? "text-foreground" // styles/design.css has the colors
          : "border-border bg-card text-muted-foreground hover:border-foreground/25 hover:bg-accent/70 hover:text-foreground",
        isDragging && "z-10 shadow-md ring-2 ring-primary/30",
      )}
    >
      <Button
        ref={setActivatorNodeRef}
        variant="ghost"
        size="icon-xs"
        {...attributes}
        {...listeners}
        disabled={disabled}
        aria-label={t.reorderProfile(profile.name)}
        aria-roledescription={t.sortableProfile}
        className="size-6 touch-none cursor-grab rounded-full p-0 text-muted-foreground hover:bg-foreground/5 active:cursor-grabbing"
      >
        <GripVerticalIcon aria-hidden="true" className="size-3.5" />
      </Button>
      {children}
    </div>
  );
}

export function ProfileStrip({
  profiles,
  activeProfileId,
  t,
  onSelectProfile,
  onReorderProfiles,
  onCreateProfile,
  onRenameProfile,
  onEditEmoji,
  onDuplicateProfile,
  onDeleteProfile,
}: {
  profiles: Profile[];
  activeProfileId: string;
  t: Messages;
  onSelectProfile: (id: string) => void;
  onReorderProfiles: (profileIds: string[]) => Promise<{ ok: boolean; code?: string; error?: string }>;
  onCreateProfile: () => void;
  onRenameProfile: (profile: Profile) => void;
  onEditEmoji?: (profile: Profile) => void;
  onDuplicateProfile: (id: string) => Promise<boolean>;
  onDeleteProfile: (profile: Profile) => void;
}) {
  const [openMenuProfileId, setOpenMenuProfileId] = useState<string | null>(null);
  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollFade, setScrollFade] = useState({ left: false, right: false });
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const orderedProfiles = useMemo(() => {
    if (!pendingOrder) return profiles;
    const order = new Map(pendingOrder.map((id, index) => [id, index]));
    return [...profiles].sort(
      (a, b) => (order.get(a.id) ?? profiles.length) - (order.get(b.id) ?? profiles.length),
    );
  }, [profiles, pendingOrder]);
  const updateScrollFade = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setScrollFade((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right },
    );
  }, []);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollFade();
    const observer = new ResizeObserver(updateScrollFade);
    observer.observe(el);
    return () => observer.disconnect();
  }, [orderedProfiles, updateScrollFade]);
  const scrollMask =
    scrollFade.left && scrollFade.right
      ? "linear-gradient(to right, transparent, black 28px, black calc(100% - 28px), transparent)"
      : scrollFade.left
        ? "linear-gradient(to right, transparent, black 28px)"
        : scrollFade.right
          ? "linear-gradient(to right, black calc(100% - 28px), transparent)"
          : undefined;
  const saving = pendingOrder !== null;
  const profileName = (id: string | number) =>
    profiles.find((profile) => profile.id === id)?.name ?? String(id);
  const positionAnnouncement = (id: string | number, overId: string | number) =>
    t.profileReorderPosition(
      profileName(id),
      orderedProfiles.findIndex((profile) => profile.id === overId) + 1,
      orderedProfiles.length,
    );

  const handleDragEnd = async ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id || saving) return;
    const from = orderedProfiles.findIndex((profile) => profile.id === active.id);
    const to = orderedProfiles.findIndex((profile) => profile.id === over.id);
    if (from < 0 || to < 0) return;
    const ids = arrayMove(orderedProfiles, from, to).map((profile) => profile.id);
    setPendingOrder(ids);
    try {
      const result = await onReorderProfiles(ids);
      if (!result.ok) {
        if (result.code === "UNKNOWN_COMMAND") {
          toast.error(t.profileReorderRestartRequired, {
            description: t.profileReorderRestartHint,
          });
        } else {
          toast.error(t.profileReorderFailed, { description: result.error });
        }
      }
    } catch (err) {
      toast.error(t.profileReorderFailed, {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setPendingOrder(null);
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToHorizontalAxis]}
      onDragStart={() => setOpenMenuProfileId(null)}
      onDragEnd={(event) => void handleDragEnd(event)}
      accessibility={{
        screenReaderInstructions: { draggable: t.profileReorderInstructions },
        announcements: {
          onDragStart: ({ active }) => t.profileReorderStarted(profileName(active.id)),
          onDragOver: ({ active, over }) =>
            over ? positionAnnouncement(active.id, over.id) : undefined,
          onDragEnd: ({ active, over }) =>
            over ? positionAnnouncement(active.id, over.id) : t.profileReorderCancelled,
          onDragCancel: () => t.profileReorderCancelled,
        },
      }}
    >
      <div className="flex shrink-0 items-center gap-2">
        <div data-slot="profile-strip" className="flex min-w-0 flex-1">
          <div
            ref={scrollRef}
            role="list"
            aria-label={t.profileOrder}
            aria-busy={saving}
            onScroll={updateScrollFade}
            style={
              scrollMask
                ? { maskImage: scrollMask, WebkitMaskImage: scrollMask }
                : undefined
            }
            className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto p-1"
          >
            <SortableContext
              items={orderedProfiles.map((profile) => profile.id)}
              strategy={horizontalListSortingStrategy}
            >
              {orderedProfiles.map((profile) => {
                const isSelected = profile.id === activeProfileId;
                return (
                  <SortableProfilePill
                    key={profile.id}
                    profile={profile}
                    selected={isSelected}
                    disabled={saving || profiles.length < 2}
                    t={t}
                  >
                    <DropdownMenu
                      modal={false}
                      open={isSelected && openMenuProfileId === profile.id}
                      onOpenChange={(nextOpen, eventDetails) => {
                        if (!isSelected) {
                          eventDetails.cancel();
                          if (nextOpen) {
                            setOpenMenuProfileId(null);
                            onSelectProfile(profile.id);
                          }
                          return;
                        }
                        setOpenMenuProfileId(nextOpen ? profile.id : null);
                      }}
                    >
                      <DropdownMenuTrigger
                        title={profile.name}
                        disabled={saving}
                        className="group/pill inline-flex h-full items-center gap-1.5 rounded-full pr-2.5 pl-1 text-[13px] font-medium outline-none disabled:opacity-50"
                      >
                        {profile.emoji && (
                          <span aria-hidden="true" className="shrink-0 leading-none">
                            {profile.emoji}
                          </span>
                        )}
                        <span className="max-w-[130px] truncate">{profile.name}</span>
                        <span className="text-xs opacity-70 tabular-nums">
                          {profile.is_builtin ? "·" : profile.enabled_mod_ids.length}
                        </span>
                        {isSelected && (
                          <ChevronDownIcon className="size-3 opacity-60 transition-transform duration-200 group-hover/pill:opacity-90 group-data-[popup-open]/pill:rotate-180 group-data-[popup-open]/pill:opacity-100" />
                        )}
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-44">
                        <DropdownMenuItem
                          disabled={profile.is_builtin}
                          onClick={() => onRenameProfile(profile)}
                        >
                          <PencilIcon className="size-4" />
                          {t.renameProfile}
                        </DropdownMenuItem>
                        {onEditEmoji && (
                          <DropdownMenuItem onClick={() => onEditEmoji(profile)}>
                            <SmilePlusIcon className="size-4" />
                            {t.setProfileEmoji}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          onClick={async () => {
                            if (await onDuplicateProfile(profile.id)) {
                              toast.success(`Duplicated "${profile.name}"`);
                            }
                          }}
                        >
                          <CopyPlusIcon className="size-4" />
                          {t.duplicateProfile}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={profile.is_builtin}
                          onClick={() => onDeleteProfile(profile)}
                        >
                          <Trash2Icon className="size-4" />
                          {t.deleteProfile}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </SortableProfilePill>
                );
              })}
            </SortableContext>
          </div>
        </div>
        <Button
          size="icon"
          variant="outline"
          disabled={saving}
          aria-label={t.newProfile}
          onClick={onCreateProfile}
        >
          <PlusIcon className="size-4" />
        </Button>
      </div>
    </DndContext>
  );
}
