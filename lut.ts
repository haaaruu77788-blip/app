import type { Look, Triple } from './filters'
export const LUT_SIZE = 33
const clamp = (x: number) => Math.min(Math.max(x, 0), 1)
const step = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const luma = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

/** Spline cubica monotona sui 5 punti (niente inversioni né spigoli). */
function curve(p: number[], x: number) {
  const d = [0,1,2,3].map(i => (p[i+1] - p[i]) * 4)
  const m = [0,1,2,3,4].map(i => {
    const a = d[Math.max(i-1, 0)], b = d[Math.min(i, 3)]
    return a * b > 0 ? 2 * a * b / (a + b) : 0
  })
  const i = Math.min(Math.floor(x * 4), 3), t = x * 4 - i, t2 = t * t, t3 = t2 * t
  return p[i]*(2*t3-3*t2+1) + m[i]*(t3-2*t2+t)/4 + p[i+1]*(-2*t3+3*t2) + m[i+1]*(t3-t2)/4
}

function hueFactor(c: number[], sat: number[]) {
  const max = Math.max(...c), d = max - Math.min(...c)
  if (d < 1e-6) return 1
  const [r, g, b] = c
  let h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d
  h = (h + 6) % 6
  const i = Math.floor(h), t = h - i
  return sat[i % 6] * (1 - t) + sat[(i + 1) % 6] * t
}

export function grade(input: Triple, look: Look): number[] {
  let c = input.map((v, i) => {
    const x = curve(look.curve, v)
    return Math.pow(Math.max(x * look.gain[i] + look.lift[i] * (1 - x), 0), 1 / look.gamma[i])
  })
  if (look.mono) {
    const y = c[0]*look.mono[0] + c[1]*look.mono[1] + c[2]*look.mono[2]
    c = [y, y, y]
  } else {
    const y = luma(c), s = hueFactor(c, look.hueSat)
    c = c.map(v => y + (v - y) * s)
  }
  const l = clamp(luma(c))
  c = c.map((v, i) => v + look.shadows[i] * (1 - l) ** 2 + look.highlights[i] * l ** 2)
  if (!look.mono) {
    // Incarnati: circa 123° sul vectorscope (BT.709)
    const y = luma(input), cb = (input[2] - y) / 1.8556, cr = (input[0] - y) / 1.5748
    const angle = Math.atan2(cr, cb) * 180 / Math.PI, chroma = Math.hypot(cb, cr)
    const w = 0.7 * Math.exp(-(((angle - 123) / 18) ** 2)) * step(0.02, 0.06, chroma) * (1 - step(0.2, 0.32, chroma))
    const out = luma(c)
    c = c.map((v, i) => v * (1 - w) + (out + input[i] - y) * w)
  }
  // roll-off delle alte luci
  return c.map(v => clamp(v > 0.85 ? 0.85 + 0.15 * Math.tanh((v - 0.85) / 0.15) : v))
}

export function makeLut(look: Look) {
  const n = LUT_SIZE, data = new Uint8Array(n * n * n * 4), identity = look.name === 'Naturale'
  let i = 0
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const x: Triple = [r / (n-1), g / (n-1), b / (n-1)]
    for (const v of identity ? x : grade(x, look)) data[i++] = Math.round(v * 255)
    data[i++] = 255
  }
  return data
}
