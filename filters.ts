export type Triple = [number, number, number]
export interface Look {
  name: string
  lift: Triple; gamma: Triple; gain: Triple
  contrast: number; pivot: number
  curve: [number, number, number, number, number] // uscite per 0, .25, .5, .75, 1
  shadows: Triple; highlights: Triple               // split toning
  hueSat: [number, number, number, number, number, number] // R Y G C B M
  mono?: Triple
  grain: number; grainSize: number; vignette: number; halation: number; bloom: number
}
const neutral: Look = {
  name: 'Naturale', lift: [0,0,0], gamma: [1,1,1], gain: [1,1,1], contrast: 1, pivot: 0.5,
  curve: [0,0.25,0.5,0.75,1], shadows: [0,0,0], highlights: [0,0,0], hueSat: [1,1,1,1,1,1],
  grain: 0, grainSize: 1, vignette: 0, halation: 0, bloom: 0,
}
export const LOOKS: Look[] = [
  neutral,
  { ...neutral, name: 'Neon Deserto', lift: [0.02,0.045,0.065], gain: [1.05,0.98,0.91],
    contrast: 1.06, pivot: 0.45, curve: [0.02,0.24,0.5,0.76,0.98],
    shadows: [-0.05,0.02,0.05], highlights: [0.08,0.01,-0.08], hueSat: [1.1,0.9,0.6,1.15,0.9,0.75],
    grain: 0.035, vignette: 0.22, halation: 0.2, bloom: 0.35 },
  { ...neutral, name: 'Montmartre', lift: [0.02,0.015,0], gamma: [1.05,1.02,0.95], gain: [1.05,1,0.9],
    contrast: 1.08, curve: [0,0.23,0.52,0.78,1],
    shadows: [-0.01,0.015,-0.015], highlights: [0.045,0.02,-0.045], hueSat: [1.25,0.95,1.2,0.7,0.7,0.9],
    grain: 0.03, vignette: 0.28, halation: 0.25, bloom: 0.15 },
  { ...neutral, name: 'Fissione', mono: [0.38,0.52,0.1], contrast: 1.15, pivot: 0.44,
    curve: [0,0.19,0.5,0.8,0.99], shadows: [-0.004,0,0.008], highlights: [0.01,0.005,-0.008],
    grain: 0.05, grainSize: 0.8, vignette: 0.25, halation: 0.08 },
]
