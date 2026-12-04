import { XIcon } from "lucide-react";
import type { LanguageCode } from "@/api/client";
import { Button } from "@/components/ui/button";
import {
  EmojiPicker,
  EmojiPickerContent,
  EmojiPickerFooter,
  EmojiPickerSearch,
} from "@/components/ui/emoji-picker";
import type { Messages } from "@/i18n";
import { resolveOfflineEmojiData } from "@/lib/emojiData";

export function ProfileEmojiPicker({
  value,
  locale = "en",
  showLabel = true,
  onChange,
  t,
}: {
  value: string;
  locale?: LanguageCode;
  showLabel?: boolean;
  onChange: (next: string) => void;
  t: Messages;
}) {
  const selected = value.trim();

  return (
    <div className="space-y-2.5">
      {(showLabel || selected) && (
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {showLabel && (
              <span className="text-xs font-medium text-muted-foreground">
                {t.profileEmojiLabel}
              </span>
            )}
            {selected && (
              <span
                data-slot="selected-emoji-preview"
                className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-muted/50 py-0.5 pr-1.5 pl-2 text-sm leading-none"
              >
                <span>{selected}</span>
                <button
                  type="button"
                  aria-label={t.clearEmoji}
                  onClick={() => onChange("")}
                  className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <XIcon className="size-3" />
                </button>
              </span>
            )}
          </div>
          {selected && showLabel && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onChange("")}
              className="h-6 px-2 text-xs text-muted-foreground"
            >
              {t.clearEmoji}
            </Button>
          )}
        </div>
      )}

      <EmojiPicker
        locale={locale}
        columns={9}
        resolveEmojiData={resolveOfflineEmojiData}
        onEmojiSelect={({ emoji }) => onChange(emoji)}
        className="h-[296px] w-full"
      >
        <EmojiPickerSearch placeholder={t.searchEmoji} />
        <EmojiPickerContent />
        <EmojiPickerFooter />
      </EmojiPicker>
    </div>
  );
}
