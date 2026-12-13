export function blur(src, stride, length) {
  const out = new Float32Array(src.length)
  const weights = [1, 4, 6, 4, 1]
  for (let i = 0; i < src.length; i++) {
    const pos = Math.floor(i / stride) % length
    for (let k = -2; k <= 2; k++)
      out[i] +=
        (src[i + stride * Math.max(-pos, Math.min(length - 1 - pos, k))] *
          weights[k + 2]) /
        16
  }
  return out
}
