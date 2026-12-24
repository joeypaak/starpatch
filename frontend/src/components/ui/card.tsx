import * as React from "react"
import { cn } from "cn"

/** A sheet with settings, mods or a message. styles/design.css gives it its shadow. */
function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn("overflow-hidden rounded-xl border bg-card", className)}
      {...props}
    />
  )
}

export { Card }
