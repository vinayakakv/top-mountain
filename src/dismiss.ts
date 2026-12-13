// Pointer capture on the terrain can produce a click even after a long drag.
export function dismissOnTap(
  panel: HTMLElement,
  isOpen: () => boolean,
  dismiss: () => void,
  trigger?: HTMLElement,
) {
  let start: PointerEvent | undefined
  function outside(event: MouseEvent) {
    if (trigger?.contains(event.target as Node)) return false
    // A native dialog receives its own backdrop events.
    const rect = panel.getBoundingClientRect()
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
  }
  document.addEventListener("pointerdown", (event) => {
    start =
      isOpen() && event.isPrimary && event.button === 0 && outside(event)
        ? event
        : undefined
  })
  document.addEventListener("pointermove", (event) => {
    if (
      start &&
      Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) >
        8
    )
      start = undefined
  })
  document.addEventListener("pointercancel", () => {
    start = undefined
  })
  document.addEventListener(
    "click",
    (event) => {
      const tap = start
      start = undefined
      if (tap && event.detail && isOpen() && outside(event)) dismiss()
    },
    true,
  )
}
