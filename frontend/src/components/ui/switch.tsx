"use client"

import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "cn"

function Switch({
  className,
  size = "default",
  ...props
}: SwitchPrimitive.Root.Props & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 cursor-pointer items-center rounded-full p-[2px] shadow-[inset_0_1px_2px_rgba(0,0,0,0.14)] transition-colors duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 data-[size=default]:h-[24px] data-[size=default]:w-[42px] data-[size=sm]:h-[20px] data-[size=sm]:w-[36px] data-checked:bg-primary data-unchecked:bg-[#d6d3cb] dark:data-unchecked:bg-[#2e374b] data-disabled:cursor-not-allowed data-disabled:opacity-45",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.22),0_0.5px_1px_rgba(0,0,0,0.12)] transition-[translate] duration-150 ease-out group-data-[size=default]/switch:size-[20px] group-data-[size=sm]/switch:size-[16px] group-data-[size=default]/switch:data-checked:translate-x-[18px] group-data-[size=sm]/switch:data-checked:translate-x-[16px] data-unchecked:translate-x-0"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
