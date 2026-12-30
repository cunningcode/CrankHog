// What the pets are covered in: hide, scales, feathers, fur and wet eyes, all worked out in code.
import { lite, shape } from './mould'
import * as THREE from 'three'
import { TAU, h3, v3, type P3 } from './math'
import type { Part } from './part'
import type { Rig } from './rig'

/** Noise and cells for the relief, and a bump worked out from how a height changes across the screen. */
const GLSL = /* glsl */ `
float ph(vec3 p){ p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float pn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f); return mix(mix(mix(ph(i),ph(i+vec3(1,0,0)),f.x),mix(ph(i+vec3(0,1,0)),ph(i+vec3(1,1,0)),f.x),f.y),mix(mix(ph(i+vec3(0,0,1)),ph(i+vec3(1,0,1)),f.x),mix(ph(i+vec3(0,1,1)),ph(i+vec3(1,1,1)),f.x),f.y),f.z); }
float pf(vec3 p){ return 0.5*pn(p)+0.27*pn(p*2.03)+0.15*pn(p*4.1)+0.08*pn(p*8.3); }
vec3 vor(vec3 x){ vec3 n = floor(x), f = fract(x); float a = 9.0, b = 9.0, id = 0.0; for (int k=-1;k<=1;k++) for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){ vec3 g = vec3(i,j,k); vec3 o = vec3(ph(n+g), ph(n+g+31.7), ph(n+g+77.3)); vec3 r = g + 0.15 + 0.7*o - f; float d = dot(r,r); if (d < a) { b = a; a = d; id = o.x; } else if (d < b) b = d; } return vec3(sqrt(a), sqrt(b), id); }
vec3 pbump(vec3 n, vec3 pos, float h){ vec3 sx = dFdx(pos), sy = dFdy(pos); vec3 r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1); det *= (float(gl_FrontFacing) * 2.0 - 1.0); vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2); return normalize(abs(det) * n - g); }
`

/**
 * Where the camera is, in the space the shader works in. The map's camera is one bare matrix with no view of its own
 * (rider-layer.ts), where three's "toward the camera" points at the scene's origin instead: shine and reflections
 * would slide about as the road goes by. The eye is the one point the matrix sends nowhere, whichever camera it is.
 */
export const EYE = /* glsl */ `
vec3 petEye() {
  mat4 p = transpose(projectionMatrix);
  vec3 a = p[0].xyz, b = p[1].xyz, c = p[3].xyz;
  float d = dot(a, cross(b, c));
  return abs(d) > 1e-20 ? -(p[0].w * cross(b, c) + p[1].w * cross(c, a) + p[3].w * cross(a, b)) / d : vec3(0.0);
}
`
type Shader = THREE.WebGLProgramParametersWithUniforms
/** Has a lit material look from where the camera really is. */
export function trueEye(s: Pick<Shader, 'vertexShader'>): void {
  s.vertexShader = s.vertexShader
    .replace('#include <common>', `#include <common>\n${EYE}`)
    .replace('#include <fog_vertex>', '#include <fog_vertex>\nvViewPosition = petEye() - mvPosition.xyz;')
}

let sky: THREE.Texture | null = null
/** A small painted sky for shiny things to reflect, one for every pet. */
export function skyEnv() {
  if (sky) return sky
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 256
  const g = c.getContext('2d')!
  const l = g.createLinearGradient(0, 0, 0, 256)
  for (const [u, q] of [
    [0, '#4f86c4'],
    [0.3, '#8dbbe8'],
    [0.47, '#e9f3fb'],
    [0.5, '#fff1d8'],
    [0.53, '#6f7d4a'],
    [0.7, '#59653a'],
    [1, '#3d4329'],
  ] as const)
    l.addColorStop(u, q)
  g.fillStyle = l
  g.fillRect(0, 0, 512, 256)
  const s = g.createRadialGradient(150, 56, 4, 150, 56, 46)
  s.addColorStop(0, '#ffffff')
  s.addColorStop(0.3, 'rgba(255,248,225,0.9)')
  s.addColorStop(1, 'rgba(255,248,225,0)')
  g.fillStyle = s
  g.fillRect(90, 0, 130, 120)
  g.fillStyle = 'rgba(255,255,255,0.75)'
  for (const [x, y, r] of [
    [300, 82, 26],
    [330, 76, 20],
    [360, 86, 24],
    [440, 60, 22],
    [466, 66, 26],
    [40, 90, 22],
  ] as const) {
    g.beginPath()
    g.ellipse(x, y, r * 1.6, r * 0.55, 0, 0, 7)
    g.fill()
  }
  sky = new THREE.CanvasTexture(c)
  sky.mapping = THREE.EquirectangularReflectionMapping
  sky.colorSpace = THREE.SRGBColorSpace
  sky.userData.shared = true
  return sky
}

type Relief = 'skin' | 'scales' | 'pits' | 'barbs' | 'horn' | 'metal' | 'none'
export interface HideOptions {
  rough?: number
  metal?: number
  clear?: number
  env?: number
  bump?: Relief
  /** How fine the relief is, how deep (m), and how much its colour wanders. */
  freq?: number
  depth?: number
  var?: number
  rim?: string
  rimK?: number
  two?: boolean
  glow?: number
  /** How much of the sun comes through it, as through a wing. */
  through?: number
}
const RELIEF: Record<Relief, string> = {
  none: 'gH = 0.0; tone = 0.5;',
  skin: 'gH = (pf(vAt * uFreq) - 0.5) * uDepth; tone = pf(vAt * uFreq * 0.35);',
  scales:
    'vec3 q = vor(vAt * uFreq); float ed = smoothstep(0.0, 0.28, q.y - q.x); gH = (ed * 0.8 + (1.0 - q.x) * 0.6) * uDepth; tone = q.z; diffuseColor.rgb *= mix(0.62, 1.0, ed);',
  pits: 'vec3 q = vor(vAt * uFreq); gH = (smoothstep(0.1, 0.45, q.x) + pf(vAt * uFreq * 0.5)) * uDepth; tone = pf(vAt * uFreq * 0.3);',
  barbs:
    'float r = abs(vUvP.x - 0.5); float w = sin((vUvP.y * 2.2 - r * 1.8) * uFreq); gH = (w * 0.3 + smoothstep(0.07, 0.0, r)) * uDepth; tone = 0.5 + 0.35 * w; diffuseColor.rgb *= 1.0 + 0.12 * smoothstep(0.05, 0.0, r) - 0.10 * smoothstep(0.36, 0.5, r);',
  horn: 'gH = (sin(vAt.z * uFreq + vAt.y * uFreq + 3.0 * pn(vAt * 30.0)) * 0.5 + pf(vAt * uFreq)) * uDepth; tone = pf(vAt * uFreq);',
  metal: 'gH = pf(vAt * uFreq) * uDepth; tone = pf(vAt * vec3(18.0, 60.0, 9.0));',
}

/** The one surface the pets are painted with: the shading baked in, fine relief in its rest pose, and a soft edge of sky. */
export function hide(o: HideOptions = {}): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: o.rough ?? 0.6,
    metalness: o.metal ?? 0,
    clearcoat: o.clear ?? 0,
    clearcoatRoughness: 0.18,
    envMap: skyEnv(),
    envMapIntensity: o.env ?? 0.35,
    side: o.two ? THREE.DoubleSide : THREE.FrontSide,
  })
  const bump = o.bump ?? 'none'
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uRim: { value: new THREE.Color(o.rim ?? '#bfe0ff') },
      uRimK: { value: o.rimK ?? 0.12 },
      uFreq: { value: o.freq ?? 60 },
      uDepth: { value: o.depth ?? 0.001 },
      uVar: { value: (o.var ?? 0.14) * 2 },
      uGlow: { value: o.glow ?? 0 },
      uThrough: { value: (o.through ?? 0) * 0.3183 },
    })
    trueEye(s)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aocc; varying float vOcc; varying vec3 vAt; varying vec2 vUvP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position; vOcc = aocc; vUvP = uv;')
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying float vOcc; varying vec3 vAt; varying vec2 vUvP; uniform vec3 uRim; uniform float uRimK, uFreq, uDepth, uVar, uGlow, uThrough; float gH; ${GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\n{ float tone; ${RELIEF[bump]} diffuseColor.rgb *= 1.0 + uVar * (tone - 0.5); diffuseColor.rgb *= mix(0.5, 1.0, vOcc); }`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * max(0.0, dot(-normal, directionalLights[0].direction)) * uThrough;
#endif`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{ float fr = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0); outgoingLight *= mix(0.55, 1.0, vOcc); outgoingLight += uRim * fr * uRimK * vOcc + diffuseColor.rgb * uGlow; }
#include <opaque_fragment>`,
      )
    if (bump !== 'none')
      s.fragmentShader = s.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        // gone by the time it's finer than a pixel, so nothing shimmers far off
        '#include <normal_fragment_maps>\n{ float px = length(fwidth(vAt)) * uFreq; normal = pbump(normal, -vViewPosition, gH * (1.0 - smoothstep(0.5, 1.6, px))); }',
      )
  }
  // the numbers are uniforms, so every pet shares a program for each kind of relief
  m.customProgramCacheKey = () => `pet-hide-${bump}`
  return m
}

/**
 * Fur: the skin drawn again in thin layers over itself, each a little further out, with hairs cut from each. `mask` is
 * how long the hair is at a point, as a share of `len`.
 */
export function fur(rig: Rig, part: Part, o: { len: number; layers?: number; freq?: number; lay?: P3; mask?: (p: P3) => number }): THREE.SkinnedMesh {
  const g = shape(() => {
    const layers = lite() ? Math.ceil((o.layers ?? 7) * 0.6) : (o.layers ?? 7)
    const skin = part.geometry(rig)
    // one skin drawn once a layer, not copied for each
    const g = new THREE.InstancedBufferGeometry()
    for (const [name, a] of Object.entries(skin.attributes)) g.setAttribute(name, a)
    g.setIndex(skin.index)
    g.instanceCount = layers
    g.setAttribute(
      'shell',
      new THREE.InstancedBufferAttribute(
        Float32Array.from({ length: layers }, (_, i) => (i + 1) / layers),
        1,
      ),
    )
    const long = new Float32Array(part.n)
    for (let q = 0; q < part.n; q++) long[q] = o.mask ? o.mask([part.pos[q * 3]!, part.pos[q * 3 + 1]!, part.pos[q * 3 + 2]!]) : 1
    g.setAttribute('hairLong', new THREE.BufferAttribute(long, 1))
    return g
  })
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, envMap: skyEnv(), envMapIntensity: 0.25 })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uLay: { value: v3(o.lay ?? [0, -0.3, -1]) }, uLen: { value: o.len }, uHairs: { value: o.freq ?? 260 } })
    trueEye(s)
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float shell, hairLong, aocc; uniform vec3 uLay; uniform float uLen; varying float vShell, vOcc, vLong; varying vec3 vAt;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvAt = position; vShell = shell; vOcc = aocc; vLong = hairLong; vec3 lay = uLay - normal * dot(uLay, normal); transformed += (normal * shell * 0.55 + lay * shell * shell * 0.95) * uLen * hairLong;',
      )
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uHairs; varying float vShell, vOcc, vLong; varying vec3 vAt; ${GLSL}`)
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n{ vec3 q = vor(vAt * uHairs); float r = 0.62 * (1.0 - vShell * vShell * (0.55 + 0.45 * q.z)); if (q.x > r || vLong < 0.05) discard; float clump = pf(vAt * 26.0); diffuseColor.rgb *= mix(0.42, 1.12, vShell) * (0.8 + 0.4 * q.z) * (0.72 + 0.56 * clump) * mix(0.45, 1.0, vOcc); }',
      )
  }
  m.customProgramCacheKey = () => 'pet-fur'
  const mesh = rig.add(new THREE.SkinnedMesh(g, m))
  mesh.castShadow = false
  return mesh
}

export interface EyeOptions {
  iris?: string
  iris2?: string
  white?: string
  pupil?: 'round' | 'slit'
  /** How much of the eye the iris takes, and the pupil of the iris. */
  size?: number
  ps?: number
}
const irises = new Map<string, THREE.CanvasTexture>()
/** An eye's white, iris and pupil. The sphere's pole faces out, so the texture's rows are rings; each is painted once. */
function iris(o: EyeOptions): THREE.CanvasTexture {
  const key = JSON.stringify(o)
  const had = irises.get(key)
  if (had) return had
  const N = 128
  const c = document.createElement('canvas')
  c.width = c.height = N
  const g = c.getContext('2d')!
  const S = (o.size ?? 0.62) * 0.5
  for (let y = 0; y < N; y++) {
    const a = y / N
    g.fillStyle = a < S * 0.96 ? (o.iris ?? '#8a5a24') : a < S * 1.06 ? '#17120e' : (o.white ?? '#f4efe6')
    g.fillRect(0, y, N, 1)
  }
  // streaks out from the pupil
  const rows = Math.ceil(S * 0.96 * N)
  g.globalAlpha = 0.3
  for (let x = 0; x < N; x++) {
    g.fillStyle = h3(x, 1, 2) > 0.5 ? (o.iris2 ?? '#c98d42') : 'rgba(20,12,6,0.6)'
    g.fillRect(x, Math.floor(rows * 0.4 * h3(x, 3, 1)), 1, Math.ceil(rows * (0.3 + 0.7 * h3(x, 5, 1))))
  }
  g.globalAlpha = 1
  const ps = o.ps ?? 0.5
  g.fillStyle = '#050506'
  if (o.pupil === 'slit')
    for (let x = 0; x < N; x++) {
      const q = (x / N) * TAU
      g.fillRect(x, 0, 1, S * N * 0.98 * (1 / Math.hypot(Math.cos(q) / 0.26, Math.sin(q) / 0.95)))
    }
  else g.fillRect(0, 0, N, S * ps * N)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.userData.shared = true
  irises.set(key, t)
  return t
}

/** A wet eye: painted, under a clear bright surface with a spark of light, facing `dir`. */
export function eye(at: P3, r: number, dir: P3, o: EyeOptions = {}): THREE.Group {
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(r, 24, 18),
    phys('#ffffff', { map: iris(o), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 0.9 }),
  )
  const d = v3(dir).normalize(),
    up = new THREE.Vector3(0, 1, 0),
    side = up.clone().cross(d).normalize()
  ball.quaternion.setFromUnitVectors(up, d)
  const spark = new THREE.Mesh(new THREE.SphereGeometry(r * 0.153, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' }))
  spark.position.copy(
    d
      .multiplyScalar(0.84)
      .addScaledVector(up, 0.42)
      .addScaledVector(side, 0.28)
      .normalize()
      .multiplyScalar(r * 0.93),
  )
  const g = new THREE.Group()
  g.add(ball, spark)
  g.position.set(...at)
  return g
}

/** Something smooth: metal, glass, lacquer. */
export function phys(color: string, o: THREE.MeshPhysicalMaterialParameters = {}): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ color, envMap: skyEnv(), envMapIntensity: 0.8, roughness: 0.4, ...o })
  m.onBeforeCompile = trueEye
  return m
}
