"use client"

import { useEffect, useRef } from "react"
import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "cn"

import { draggable } from "@/lib/drag"
import { Jelly, stretched } from "@/lib/jelly"
import { reducedMotion } from "@/lib/motion"

// In px, the same as in the classes below.
const SIZES = {
  default: { knob: 20, travel: 18 }, // travel: how far the knob moves
  sm: { knob: 16, travel: 16 },
}
const STRETCH = 4 // how far the knob may stretch while dragged

/** An on/off switch. Click it, or drag the knob. styles/design.css colors it. */
function Switch({
  className,
  size = "default",
  ...props
}: SwitchPrimitive.Root.Props & {
  size?: "sm" | "default"
}) {
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    const root = ref.current!
    const thumb = root.querySelector<HTMLElement>('[data-slot="switch-thumb"]')!
    const { knob, travel } = SIZES[size]

    const draw = (x: number, stretch: number) => {
      const walls = { min: 0, max: travel + knob }
      const inside = Math.min(travel, Math.max(0, x))
      const shape = stretched(inside, knob, stretch, walls)
      thumb.style.transition = "none" // follow the pointer, don't trail it
      thumb.style.width = `${shape.width}px`
      thumb.style.translate = `${shape.left}px`
    }
    // Give the knob back to the stylesheet.
    const release = () => {
      thumb.style.transition = thumb.style.width = thumb.style.translate = ""
    }
    const jelly = new Jelly(draw, release)

    const stopDragging = draggable(root, () => {
      if (root.hasAttribute("data-disabled")) return null
      const isOn = root.hasAttribute("data-checked")
      const start = isOn ? travel : 0
      const at = (dx: number) => Math.min(travel, Math.max(0, start + dx))
      jelly.reset(start)
      return {
        move: (dx) => (reducedMotion() ? draw(at(dx), 0) : jelly.hold(at(dx), STRETCH)),
        end: (dx) => {
          const turnOn = dx === null ? isOn : at(dx) > travel / 2
          if (turnOn !== isOn) root.click()
          if (reducedMotion()) requestAnimationFrame(release)
          else jelly.glideTo(turnOn ? travel : 0, STRETCH)
        },
      }
    })
    return () => {
      stopDragging()
      jelly.stop()
    }
  }, [size])

  return (
    <SwitchPrimitive.Root
      ref={ref}
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 cursor-pointer items-center rounded-full p-[2px] transition-colors duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 data-[size=default]:h-[24px] data-[size=default]:w-[42px] data-[size=sm]:h-[20px] data-[size=sm]:w-[36px] data-disabled:cursor-not-allowed data-disabled:opacity-45",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block rounded-full group-data-[size=default]/switch:size-[20px] group-data-[size=sm]/switch:size-[16px] group-data-[size=default]/switch:data-checked:translate-x-[18px] group-data-[size=sm]/switch:data-checked:translate-x-[16px] data-unchecked:translate-x-0"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
