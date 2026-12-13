import "@fontsource-variable/jetbrains-mono/wght.css"
import "./terrain.css"
import "./viewer.css"
import { palette } from "./terrain/palette"
import { dismissOnTap } from "./dismiss"
import { start } from "./terrain/start"

const embed = new URLSearchParams(location.search).get("embed") === "true"
const root = document.querySelector<HTMLElement>(".terrain")!
if (embed) {
  root.classList.remove("playground")
  document
    .querySelectorAll("header, dialog, .orbit-pad, .controls, .geo, .credit")
    .forEach((el) => el.remove())
  root.querySelector<HTMLElement>(".caption")!.hidden = true
} else {
  document.body.classList.add("viewer")
  root.querySelector(".hero-camera")!.remove()
  const dialog = document.querySelector("dialog")!
  const about = document.getElementById("about")!
  about.onclick = () => dialog.showModal()
  dismissOnTap(
    dialog,
    () => dialog.open,
    () => dialog.close(),
  )
  for (const [key, value] of Object.entries(palette)) {
    root.querySelector<HTMLInputElement>(
      'input[name="' + key + '"]',
    )!.defaultValue = value
  }
}

type Update =
  | { status: string }
  | { camera: Record<"yaw" | "pitch" | "zoom" | "shift", number> }
function notify(update: Update) {
  if (embed && parent !== window) {
    // Only public scene information is shared with the embedding page.
    parent.postMessage({ type: "top-mountain", ...update }, "*")
  }
}
start(root, notify)
