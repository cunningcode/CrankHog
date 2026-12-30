import * as THREE from 'three'

// What the Spartan's armour is made of, painted by the shader as it's drawn: beaten bronze gone dark in its hollows and
// bright along its edges, leather, and torn wool. No picture files: the engraving is drawn on a canvas once.

const NOISE = /* glsl */ `
float mh(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float mn(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(mh(i), mh(i + vec3(1, 0, 0)), f.x), mix(mh(i + vec3(0, 1, 0)), mh(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(mh(i + vec3(0, 0, 1)), mh(i + vec3(1, 0, 1)), f.x), mix(mh(i + vec3(0, 1, 1)), mh(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return 0.5 * mn(p) + 0.25 * mn(p * 2.03 + 7.0) + 0.125 * mn(p * 4.1 + 3.0) + 0.0625 * mn(p * 8.3); }
vec3 mbump(vec3 n, vec3 view, float h) {
  vec3 sx = dFdx(view); vec3 sy = dFdy(view);
  vec3 a = cross(sy, n); vec3 b = cross(n, sx);
  float d = dot(sx, a);
  return normalize(abs(d) * n - sign(d) * (dFdx(h) * a + dFdy(h) * b));
}
`

/** A texture every Spartan shares: a rig going away leaves it for the rest (dispose.ts). */
function shared<T extends THREE.Texture>(t: T): T {
  t.userData = { ...t.userData, shared: true }
  return t
}

let sky: THREE.Texture | null = null
/** A small painted sky for the bronze to reflect: a pale zenith, a bright horizon, dry ground, and a few dark uprights that slide over it as he moves. */
function reflected(): THREE.Texture {
  if (sky) return sky
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 128
  const g = c.getContext('2d')!
  const fade = g.createLinearGradient(0, 0, 0, 128)
  for (const [at, colour] of [
    [0, '#c8dcf2'],
    [0.3, '#eef4fb'],
    [0.47, '#fff3dc'],
    [0.52, '#8d8672'],
    [0.6, '#5a5546'],
    [1, '#2c2a24'],
  ] as const)
    fade.addColorStop(at, colour)
  g.fillStyle = fade
  g.fillRect(0, 0, 256, 128)
  for (const [x, y, r, a] of [
    [65, 30, 25, 1],
    [190, 40, 18, 0.8],
  ] as const) {
    const glow = g.createRadialGradient(x, y, 2, x, y, r)
    glow.addColorStop(0, `rgba(255,255,255,${a})`)
    glow.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = glow
    g.fillRect(x - r, y - r, r * 2, r * 2)
  }
  g.fillStyle = 'rgba(40,46,58,0.5)'
  for (const x of [15, 110, 150, 230]) g.fillRect(x, 10, 13, 54)
  sky = shared(new THREE.CanvasTexture(c))
  sky.mapping = THREE.EquirectangularReflectionMapping
  sky.colorSpace = THREE.SRGBColorSpace
  return sky
}

const drawn = new Map<string, THREE.CanvasTexture>()
/** An engraving, white on black in a 1024 square, drawn the first time it's asked for. */
export function engraving(name: string, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const had = drawn.get(name)
  if (had) return had
  const c = document.createElement('canvas')
  c.width = c.height = 1024
  const g = c.getContext('2d')!
  g.fillStyle = '#000'
  g.fillRect(0, 0, 1024, 1024)
  g.strokeStyle = g.fillStyle = '#fff'
  g.lineCap = g.lineJoin = 'round'
  draw(g)
  const t = shared(new THREE.CanvasTexture(c))
  t.anisotropy = 8
  drawn.set(name, t)
  return t
}

/** A stem curling into a spiral, with leaves off it. */
export function scroll(g: CanvasRenderingContext2D, x: number, y: number, r: number, turn: number, dir: number, wide: number): void {
  const at = (t: number): [number, number, number] => {
    const a = turn + dir * t * Math.PI * 3.6
    const out = r * Math.pow(1 - t, 0.85)
    return [x + Math.cos(a) * out, y + Math.sin(a) * out, a]
  }
  g.lineWidth = wide
  g.beginPath()
  g.moveTo(at(0)[0], at(0)[1])
  for (let i = 1; i <= 70; i++) g.lineTo(at(i / 70)[0], at(i / 70)[1])
  g.stroke()
  g.beginPath()
  g.arc(x, y, wide * 1.1, 0, 7)
  g.fill()
  for (const t of [0.05, 0.2, 0.36]) {
    const [px, py, a] = at(t)
    g.save()
    g.translate(px, py)
    g.rotate(a - dir * 0.7)
    g.beginPath()
    g.ellipse(r * 0.17, 0, r * 0.18, r * 0.065, 0, 0, 7)
    g.fill()
    g.restore()
  }
}

export interface MetalLook {
  colour: string
  /** What's in its hollows, and what it's rubbed to along its edges. */
  dark: string
  bright: string
  /** How worn, 0 (new) to 1. */
  age: number
  rough: number
  /** How beaten its surface is. */
  hammer: number
}

export const BRONZE: MetalLook = { colour: '#b27a3b', dark: '#19120c', bright: '#f0c47c', age: 0.95, rough: 0.3, hammer: 1.3 }
/** Rims, studs and rails: the same metal, kept brighter. */
export const TRIM: MetalLook = { colour: '#c9954d', dark: '#22180f', bright: '#ffdc9c', age: 0.4, rough: 0.28, hammer: 0.7 }

interface MetalMore {
  /** Drawn into it by `guv` (a place with a `guv` under -5 has none). */
  engrave?: THREE.Texture
  /** Painted over it by `guv`, chipped where it's worn. */
  paint?: THREE.Texture
  paintColour?: string
}

/** Metal with its years on it. Its geometry says how hollow each place is (`cav`: 1 a hollow, -1 an edge) and where the engraving goes (`guv`). */
export function metal(look: MetalLook, more: MetalMore = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: look.colour, metalness: 1, roughness: look.rough, envMap: reflected(), envMapIntensity: 1.25, side: THREE.DoubleSide })
  const { engrave, paint } = more
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uDark: { value: new THREE.Color(look.dark) },
      uBright: { value: new THREE.Color(look.bright) },
      uAge: { value: look.age },
      uHammer: { value: look.hammer },
      uEngrave: { value: engrave ?? null },
      uPaint: { value: paint ?? null },
      uPaintColour: { value: new THREE.Color(more.paintColour ?? '#ffffff') },
    })
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float cav;\nattribute vec2 guv;\nvarying vec3 vAt;\nvarying float vCav;\nvarying vec2 vGuv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;\nvCav = cav;\nvGuv = guv;')
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vAt; varying float vCav; varying vec2 vGuv;
uniform vec3 uDark, uBright, uPaintColour;
uniform float uAge, uHammer;
uniform sampler2D uEngrave, uPaint;
${NOISE}
float mAge, mCut, mEdge, mPaint;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float blot = smoothstep(0.34, 0.78, fbm(vAt * 13.0) + 0.3 * mn(vAt * 70.0) - 0.08);
float fleck = smoothstep(0.69, 0.77, mn(vAt * 140.0) * 0.7 + fbm(vAt * 42.0) * 0.42);
mCut = ${engrave ? 'vGuv.x < -5.0 ? 0.0 : texture2D(uEngrave, vGuv).r' : '0.0'};
mEdge = clamp(-vCav, 0.0, 1.0);
mAge = clamp(max(max(blot * 0.75, fleck * 0.9) * uAge, max(clamp(vCav, 0.0, 1.0) * (0.45 + 0.5 * uAge), mCut * 0.82)) - mEdge * 0.7, 0.0, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb * (0.86 + 0.28 * mn(vAt * 31.0)), uDark, mAge);
diffuseColor.rgb = mix(diffuseColor.rgb, uBright, mEdge * 0.55 * (1.0 - 0.5 * blot));
mPaint = 0.0;
${
  paint
    ? `mPaint = texture2D(uPaint, vGuv).r * (1.0 - uAge * uAge * smoothstep(0.54, 0.66, fbm(vAt * 24.0) + 0.12 * mn(vAt * 120.0))) * (1.0 - mEdge * 0.7);
diffuseColor.rgb = mix(diffuseColor.rgb, uPaintColour * (0.7 + 0.45 * fbm(vAt * 20.0)) * (1.0 - 0.5 * fleck * uAge), mPaint);`
    : ''
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + mAge * 0.32 + 0.12 * (mn(vAt * 60.0) - 0.5) - mEdge * 0.08, 0.08, 1.0);
roughnessFactor = mix(roughnessFactor, 0.42, mPaint);`,
      )
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(1.0, 0.55, mAge) * (1.0 - mPaint);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  // the beating fades out where it's finer than a pixel
  float px = fwidth(vAt.y) + fwidth(vAt.x);
  float h = (mn(vAt * 55.0) * 0.0011 + mn(vAt * 150.0) * 0.00035) * uHammer - 0.0011 * mCut + 0.0022 * mPaint;
  normal = mbump(normal, -vViewPosition, h * (1.0 - smoothstep(0.003, 0.012, px)));
}`,
      )
  }
  m.customProgramCacheKey = () => `crankhog-spartan-metal-${!!engrave}-${!!paint}`
  return m
}

export function leather(colour: string): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.62, side: THREE.DoubleSide })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAt;\n${NOISE}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.62 + 0.7 * fbm(vAt * 38.0);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  float px = fwidth(vAt.y) + fwidth(vAt.x);
  normal = mbump(normal, -vViewPosition, (mn(vAt * 210.0) * 0.0005 + mn(vAt * 60.0) * 0.0009) * (1.0 - smoothstep(0.002, 0.008, px)));
}`,
      )
  }
  m.customProgramCacheKey = () => 'crankhog-spartan-leather'
  return m
}

/** Wool, faded in its folds; `torn` ragged and holed toward its hem, where `uv.y` nears 1. */
export function wool(colour: string, torn: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.95, side: THREE.DoubleSide })
  m.defines = { ...m.defines, USE_UV: '' }
  m.onBeforeCompile = (s) => {
    s.uniforms.uTorn = { value: torn }
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTorn;\n${NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float rag = fbm(vec3(vUv.x * 26.0, vUv.y * 7.0, 1.0)) * 0.75 + 0.35 * mn(vec3(vUv.x * 70.0, vUv.y * 9.0, 4.0));
if (vUv.y > 1.0 - uTorn * 0.484 * rag * rag) discard;
if (uTorn > 0.0 && vUv.y > 0.7 && fbm(vec3(vUv * vec2(22.0, 15.0), 9.0)) > 0.68) discard;
diffuseColor.rgb *= 0.72 + 0.5 * fbm(vec3(vUv * vec2(9.0, 12.0), 2.0));
diffuseColor.rgb *= 1.0 - 0.55 * uTorn * smoothstep(0.7, 1.0, vUv.y);`,
      )
      // a low sun would bleach it
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.2;')
  }
  m.customProgramCacheKey = () => 'crankhog-spartan-wool'
  return m
}
