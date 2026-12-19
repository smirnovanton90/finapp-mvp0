"use client"

import * as React from "react"
import * as SwitchPrimitives from "@radix-ui/react-switch"

import { cn } from "@/lib/utils"
import { ACCENT, ACCENT_FILL_LIGHT, ACCENT_FILL_MEDIUM } from "@/lib/colors"

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, style, ...props }, ref) => {
  const mergedStyle = {
    // Заливка трека в выключенном состоянии — без обводки, как у квадратных кнопок
    "--switch-track-bg-off": ACCENT_FILL_LIGHT,
    // Заливка трека во включенном состоянии
    "--switch-track-bg-on": ACCENT_FILL_MEDIUM,
    // Заливка «движка» в выключенном состоянии
    "--switch-thumb-off": ACCENT_FILL_MEDIUM,
    // Заливка «движка» во включенном состоянии
    "--switch-thumb-on": ACCENT,
    ...(style as React.CSSProperties),
  } as React.CSSProperties

  return (
    <SwitchPrimitives.Root
      ref={ref}
      style={mergedStyle}
      className={cn(
        // Квадратный трек: скругление как у кнопки «добавить» на виджете
        "peer relative flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-[4px] border-0",
        // Состояния трека
        "bg-[color:var(--switch-track-bg-off)] transition-colors data-[state=checked]:bg-[color:var(--switch-track-bg-on)]",
        "hover:brightness-110 active:scale-95",
        // Фокус и disabled
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100",
        className
      )}
      {...props}
    >
      <SwitchPrimitives.Thumb
        className={cn(
          // Квадратная «пимпочка»
          "pointer-events-none absolute size-[22px] rounded-[3px]",
          // Вертикальное центрирование
          "top-1/2 -translate-y-1/2",
          // Цвет «движка» по состояниям
          "bg-[color:var(--switch-thumb-off)] data-[state=checked]:bg-[color:var(--switch-thumb-on)]",
          // Одинаковые отступы от краёв трека в обоих состояниях
          "data-[state=unchecked]:left-[3px] data-[state=checked]:left-[calc(100%-25px)]",
          "transition-all"
        )}
      />
    </SwitchPrimitives.Root>
  )
})

Switch.displayName = SwitchPrimitives.Root.displayName

export { Switch }
