export function joystick(root, move) {
  const stick = root.querySelector(".stick"),
    knob = stick.firstElementChild
  let frame = 0,
    last,
    x = 0,
    y = 0
  function tick(t) {
    const dt = Math.min(45, t - last)
    last = t
    move(x * dt * 0.18, y * dt * 0.16)
    frame = requestAnimationFrame(tick)
  }
  function point(e) {
    const rect = stick.getBoundingClientRect()
    const dx = e.clientX - rect.left - rect.width / 2,
      dy = e.clientY - rect.top - rect.height / 2
    const length = Math.max(rect.width * 0.32, Math.hypot(dx, dy))
    x = dx / length
    y = dy / length
    knob.style.transform = "translate(" + x * 90 + "%," + y * 90 + "%)"
  }
  stick.onpointerdown = (e) => {
    stick.setPointerCapture(e.pointerId)
    point(e)
    last = performance.now()
    if (!frame) frame = requestAnimationFrame(tick)
  }
  stick.onpointermove = (e) => {
    if (stick.hasPointerCapture(e.pointerId)) point(e)
  }
  stick.onlostpointercapture = () => {
    cancelAnimationFrame(frame)
    frame = 0
    knob.style.transform = ""
  }
  stick.onkeydown = (e) => {
    const directions = {
      ArrowLeft: [-15, 0],
      ArrowRight: [15, 0],
      ArrowUp: [0, -15],
      ArrowDown: [0, 15],
    }
    if (directions[e.key]) {
      e.preventDefault()
      move(...directions[e.key])
    }
  }
}
