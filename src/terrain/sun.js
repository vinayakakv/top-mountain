// SunCalc returns geometric solar altitude. At standard sunset the centre is
// 34 arcminutes below the horizon from refraction, plus a 16' solar radius.
// https://aa.usno.navy.mil/faq/RST_defs
const arcminute = Math.PI / (180 * 60)
export const diskRadius = 16 * arcminute

export function apparentSun(position) {
  // Taper the horizon correction at higher altitudes.
  const altitude =
    position.altitude +
    (34 * arcminute) / (1 + Math.max(0, position.altitude) * 35)
  const h = Math.max(-1, Math.min(1, altitude / diskRadius))
  const visible = (Math.acos(-h) + h * Math.sqrt(1 - h * h)) / Math.PI
  return { ...position, altitude, visible }
}
