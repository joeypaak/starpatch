import type { ReactNode } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/** A row of options, of which one is always chosen. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  /** What a screen reader calls it. */
  label?: string;
  value: T;
  options: readonly { value: T; content: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      spacing={0}
      className="shrink-0"
      onValueChange={([next]) => {
        // Pressing the chosen option again would leave none, so ignore that.
        if (next) onChange(next as T);
      }}
    >
      {options.map((option) => (
        <ToggleGroupItem key={option.value} value={option.value} className="text-xs">
          {option.content}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
