import { LOOKS, Look } from './filters'
import { LUT_SIZE, makeLut } from './lut'

const VS = `#version 300 es
uniform bool mirror, screen; out vec2 uv;
void main(){
  vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2);
  uv = screen ? vec2(mirror ? 1.0-p.x : p.x, 1.0-p.y) : p;
  gl_Position = vec4(p*2.0-1.0, 0, 1);
}`
const HEAD = `#version 300 es
precision highp float;
uniform sampler2D t; uniform vec2 px; uniform float exposure, temperature;
in vec2 uv; out vec4 o;
`
// alte luci in lineare, salvate con radice quadrata per non fare banding
const BRIGHT = HEAD + `void main(){
  vec3 sum = vec3(0);
  for(int x=0;x<4;x++) for(int y=0;y<4;y++){
    vec3 s = texture(t, uv + (vec2(x,y)-1.5)*px/4.0).rgb;
    vec3 c = mix(s/12.92, pow((s+0.055)/1.055, vec3(2.4)), step(0.04045,s)) * exp2(exposure);
    c *= vec3(1.0+0.15*temperature, 1.0, 1.0-0.15*temperature);
    sum += c * smoothstep(0.5, 0.95, dot(c, vec3(0.2126,0.7152,0.0722)));
  }
  o = vec4(sqrt(clamp(sum/16.0, 0.0, 1.0)), 1);
}`
const BLUR = HEAD + `void main(){
  float w[5] = float[](0.227, 0.195, 0.122, 0.054, 0.016);
  vec3 sum = vec3(0);
  for(int i=-4;i<=4;i++){ vec3 s = texture(t, uv + float(i)*px*1.5).rgb; sum += s*s*w[abs(i)]; }
  o = vec4(sqrt(sum), 1);
}`
const FS = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler2D src, glow; uniform sampler3D lut;
uniform float pivot, grainSize, halation, bloom;
uniform vec2 size; uniform float exposure, temperature, contrast, intensity, vignette, grain, seed;
in vec2 uv; out vec4 o;
vec3 toLin(vec3 c){ return mix(c/12.92, pow((c+0.055)/1.055, vec3(2.4)), step(0.04045,c)); }
vec3 toSrgb(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4))-0.055, step(0.0031308,c)); }
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*0.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
  vec3 c = toLin(texture(src, uv).rgb) * exp2(exposure);
  c *= vec3(1.0+0.15*temperature, 1.0, 1.0-0.15*temperature);
  vec3 g = texture(glow, uv).rgb;
  vec3 add = clamp(g*g*(vec3(bloom) + halation*vec3(1.0, 0.25, 0.05)), 0.0, 1.0);
  c = 1.0 - (1.0-clamp(c, 0.0, 1.0))*(1.0-add);
  c = toSrgb(c);
  c = clamp((c-pivot)*contrast+pivot, 0.0, 1.0);
  float n = ${LUT_SIZE}.0;
  c = mix(c, texture(lut, c*((n-1.0)/n)+0.5/n).rgb, intensity);
  c *= 1.0 - vignette*smoothstep(0.3, 0.75, distance(uv, vec2(0.5)));
  float luma = dot(c, vec3(0.2126,0.7152,0.0722));
  vec2 cell = floor(gl_FragCoord.xy / max(min(size.x,size.y)/1080.0, 1.0)*grainSize);
  c += (hash(cell+seed)-0.5) * grain * 4.0*luma*(1.0-luma);
  c += (hash(gl_FragCoord.xy+17.0) + hash(gl_FragCoord.xy+59.0) - 1.0)/255.0;
  o = vec4(c, 1);
}`

export type Source = HTMLVideoElement | ImageBitmap | HTMLCanvasElement

export class Renderer {
  private gl: WebGL2RenderingContext
  private program!: WebGLProgram
  private bright!: WebGLProgram
  private blur!: WebGLProgram
  private tex!: WebGLTexture
  private lutTex!: WebGLTexture
  private targets: { tex: WebGLTexture; fb: WebGLFramebuffer }[] = []
  private look: Look = LOOKS[0]
  private amount = 1
  private frame = 0
  readonly maxSize: number

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false })
    if (!gl) throw new Error('WebGL2 non disponibile. Aggiorna il browser o il sistema.')
    this.gl = gl
    const dims = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array
    this.maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), dims[0], dims[1])
    this.init()
  }

  private link(fs: string) {
    const gl = this.gl, program = gl.createProgram()!
    for (const [type, code] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(program, s)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error('Errore shader: ' + gl.getProgramInfoLog(program))
    return program
  }

  private texture(unit: number, target: number) {
    const gl = this.gl, t = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(target, t)
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(target, p, gl.LINEAR)
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(target, p, gl.CLAMP_TO_EDGE)
    return t
  }

  private set(program: WebGLProgram, name: string, ...v: number[]) {
    const gl = this.gl, loc = gl.getUniformLocation(program, name)
    if (v.length === 2) gl.uniform2f(loc, v[0], v[1])
    else if (['src', 'lut', 'glow', 't', 'mirror', 'screen'].includes(name)) gl.uniform1i(loc, v[0])
    else gl.uniform1f(loc, v[0])
  }

  /** Richiamata anche dopo il ripristino del contesto. */
  init() {
    const gl = this.gl
    this.program = this.link(FS); this.bright = this.link(BRIGHT); this.blur = this.link(BLUR)
    this.tex = this.texture(0, gl.TEXTURE_2D)
    this.lutTex = this.texture(1, gl.TEXTURE_3D)
    this.targets = [2, 3].map(unit => ({ tex: this.texture(unit, gl.TEXTURE_2D), fb: gl.createFramebuffer()! }))
    this.setLook(this.look, this.amount)
  }

  setLook(look: Look, amount: number) {
    const gl = this.gl
    this.look = look; this.amount = amount
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex)
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, LUT_SIZE, LUT_SIZE, LUT_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, makeLut(look))
  }

  /** Halation e bloom: sfocatura a 480 px, quindi uguale in anteprima e scatto. */
  private glow(w: number, h: number) {
    const gl = this.gl, k = 480 / Math.max(w, h)
    const bw = Math.max(1, Math.round(w * k)), bh = Math.max(1, Math.round(h * k))
    const [a, b] = this.targets
    for (const [i, t] of this.targets.entries()) {
      gl.activeTexture(gl.TEXTURE2 + i)
      gl.bindTexture(gl.TEXTURE_2D, t.tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, bw, bh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0)
    }
    gl.viewport(0, 0, bw, bh)
    const pass = (p: WebGLProgram, unit: number, fb: WebGLFramebuffer, x: number, y: number) => {
      gl.useProgram(p)
      this.set(p, 't', unit); this.set(p, 'screen', 0); this.set(p, 'px', x, y)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, a.tex)
    pass(this.bright, 0, a.fb, 1 / bw, 1 / bh)
    pass(this.blur, 3, b.fb, 1 / bw, 0)
    gl.bindTexture(gl.TEXTURE_2D, b.tex)
    pass(this.blur, 3, a.fb, 0, 1 / bh)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  /** Disegna e restituisce la risoluzione realmente allocata. */
  draw(source: Source, w: number, h: number, mirror: boolean): [number, number] {
    const gl = this.gl, c = this.canvas
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
    const rw = gl.drawingBufferWidth, rh = gl.drawingBufferHeight
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
    this.glow(rw, rh)
    const p = this.program, l = this.look, k = this.amount
    gl.useProgram(p)
    gl.viewport(0, 0, rw, rh)
    const values: Record<string, number> = {
      src: 0, lut: 1, glow: 2, screen: 1, mirror: mirror ? 1 : 0, intensity: k,
      contrast: 1 + (l.contrast - 1) * k, pivot: l.pivot, vignette: l.vignette * k,
      grain: l.grain * k, grainSize: l.grainSize, halation: l.halation * k, bloom: l.bloom * k,
      seed: this.frame++ % 64,
    }
    for (const [name, v] of Object.entries(values)) this.set(p, name, v)
    this.set(p, 'size', rw, rh)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    return [rw, rh]
  }
}

/** Limiti: MAX_TEXTURE_SIZE e area canvas di iOS (16.777.216 px). */
export function fit(w: number, h: number, maxSide: number) {
  const k = Math.min(1, maxSide / Math.max(w, h), Math.sqrt(16777216 / (w * h)))
  return [Math.floor(w * k), Math.floor(h * k)] as const
}
