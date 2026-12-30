import * as THREE from 'three'
import { birch, branchPicture, broadleaf, cypress, leafPicture, palm, pine, spruce } from './flora'

// The woods as they're drawn: near the camera the trees themselves (flora.ts), further off a picture of
// each, one card a tree that turns to the camera and is lit as a round thing would be. The two dissolve
// into each other over a few metres, so nothing pops. The pictures are taken once, of the trees
// themselves, the first time the layer draws.

/** Which tree, an index into the kinds below. */
export type TreeKind = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7
export const BROADLEAF: readonly TreeKind[] = [0, 1]
export const SPRUCE: readonly TreeKind[] = [2, 3]
export const PINE: TreeKind = 4
export const CYPRESS: TreeKind = 5
export const PALM: TreeKind = 6
export const BIRCH: TreeKind = 7
/** How many kinds there are, side by side in the far trees' picture. */
const KINDS = 8

export interface Tree {
  /** The foot of its trunk, scene metres. */
  x: number
  y: number
  z: number
  heightM: number
  /** Which way it's turned, radians. */
  turn: number
  kind: TreeKind
  /** Its own shade of green, multiplied into the picture's. */
  tint: readonly [number, number, number]
}

/** Trees are themselves out to this far from the camera, m: full, on a device that lost some shadows to keep up, and on one that lost them all. */
export const treesNearM = (shadowPx: number): number => (shadowPx >= 2048 ? 60 : shadowPx > 0 ? 45 : 30)
/** The dissolve between a tree and its picture, m. */
const BLEND_M = 10
/** Which trees are near is worked out again once the camera has gone this far, m. */
export const RESORT_M = 6
const MAX_NEAR = 420
export const MAX_TREES = 4_200
/** A picture of a tree, px, and how much of the tree's height its width covers. */
const SHOT_W = 256
const SHOT_H = 384
const SHOT_HALF_W = 0.42
const SHOT_TOP = 1.05

/** The trees within `reachM` of a spot, and the rest. The near ones overlap the far by the dissolve, on both sides. */
export function split(trees: readonly Tree[], x: number, z: number, nearM: number): { near: Tree[]; far: Tree[] } {
  const near: Tree[] = []
  const far: Tree[] = []
  for (const t of trees) {
    const d = Math.hypot(t.x - x, t.z - z)
    if (d < nearM + RESORT_M) near.push(t)
    if (d > nearM - BLEND_M - RESORT_M) far.push(t)
  }
  // the nearest first, so what they hide isn't coloured in for nothing
  near.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
  return { near, far }
}

const DISSOLVE = /* glsl */ `
// a fine, even scatter of pixels
float scatter() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
`

interface Shared {
  time: { value: number }
  eye: { value: THREE.Vector3 }
  nearM: { value: number }
  haze: { value: THREE.Color }
}

/** A tree's own material: lit by the crown's shape, glowing a little with the sun behind it, moving in the wind. */
function leafMaterial(map: THREE.Texture, shared: Shared, glow: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float time;\nuniform vec3 eye;\nvarying float vAway;\nvarying vec3 vFromEye;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vec3 foot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vAway = distance(foot.xz, eye.xz);
        vFromEye = (viewMatrix * vec4(foot - eye, 0.0)).xyz;
        // the whole tree leans with the wind, its top most, and the leaves shiver on it
        float gust = time * 1.1 + foot.x * 0.05 + foot.z * 0.07;
        float up = position.y * position.y;
        transformed.x += (sin(gust) + 0.4 * sin(gust * 2.3)) * 0.009 * up;
        transformed.z += cos(gust * 0.8) * 0.006 * up;
        transformed += normal * sin(time * 3.1 + position.x * 40.0 + position.y * 31.0 + foot.x) * 0.0035 * smoothstep(0.02, 0.12, length(position.xz));`,
      )
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float nearM;\nvarying float vAway;\nvarying vec3 vFromEye;\n${DISSOLVE}`)
      .replace('#include <map_fragment>', `if (scatter() < smoothstep(nearM - ${BLEND_M.toFixed(1)}, nearM, vAway)) discard;\n#include <map_fragment>`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `#if NUM_DIR_LIGHTS > 0
        float through = pow(saturate(dot(normalize(vFromEye), directionalLights[0].direction) * 0.5 + 0.5), 2.0);
        outgoingLight += diffuseColor.rgb * directionalLights[0].color * through * ${glow.toFixed(2)} * vec3(0.16, 0.2, 0.04);
        #endif
        #include <opaque_fragment>`,
      )
  }
  m.customProgramCacheKey = () => `ch-leaf-${glow}`
  return m
}

/** The far trees': a card turned to the camera, lit as if round, hazier the further off. */
function pictureMaterial(map: THREE.Texture, shared: Shared): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.3, side: THREE.DoubleSide })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 eye;\nattribute vec4 tree;\nattribute vec2 shot;\nvarying float vAway;\nvarying vec2 vRound;\nvarying vec3 vAcross;\nvarying vec3 vToward;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((shot.x + (uv.x - 0.5) * shot.y + 0.5) / KINDS.0, uv.y);'.replace('KINDS', String(KINDS)))
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        vec3 footAt = (modelMatrix * vec4(tree.xyz, 1.0)).xyz;
        vec2 toEye = eye.xz - footAt.xz;
        vAway = length(toEye);
        toEye /= max(vAway, 0.001);
        vec3 across = vec3(toEye.y, 0.0, -toEye.x);
        vRound = vec2(position.x / ${SHOT_HALF_W.toFixed(2)}, (position.y - 0.55) * 1.8);
        vAcross = normalize(mat3(viewMatrix) * across);
        vToward = normalize(mat3(viewMatrix) * vec3(toEye.x, 0.0, toEye.y));
        vec3 transformed = tree.xyz + (across * position.x + vec3(0.0, position.y, 0.0)) * tree.w;`,
      )
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float nearM;\nuniform vec3 haze;\nvarying float vAway;\nvarying vec2 vRound;\nvarying vec3 vAcross;\nvarying vec3 vToward;\n${DISSOLVE}`)
      .replace(
        '#include <map_fragment>',
        `if (scatter() >= smoothstep(nearM - ${BLEND_M.toFixed(1)}, nearM, vAway)) discard;
        #include <map_fragment>
        // the picture's edges come mixed with its empty background
        diffuseColor.rgb /= max(sampledDiffuseColor.a, 0.05);`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        /* glsl */ `float faceDirection = 1.0;
        vec3 upward = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        vec3 normal = normalize(vAcross * vRound.x * 0.9 + upward * (vRound.y * 0.6 + 0.35) + vToward * 0.55);
        vec3 nonPerturbedNormal = normal;`,
      )
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, haze, 0.22 * smoothstep(200.0, 1800.0, vAway));\n#include <opaque_fragment>')
  }
  m.customProgramCacheKey = () => 'ch-tree-picture'
  return m
}

/**
 * What throws the trees' shadows: their pictures again, each a card turned to the sun. The leaves themselves, card upon
 * card, made the shadow map the slowest thing in the view by far, for shadows that look the same.
 */
function casterMaterial(sun: { value: THREE.Vector3 }): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide })
  m.onBeforeCompile = (s) => {
    s.uniforms.sun = sun
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 sun;\nattribute vec4 tree;\nattribute vec2 shot;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((shot.x + (uv.x - 0.5) * shot.y + 0.5) / KINDS.0, uv.y);'.replace('KINDS', String(KINDS)))
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `vec2 flat2 = normalize(sun.xz + vec2(0.0001, 0.0));
        vec3 transformed = tree.xyz + (vec3(flat2.y, 0.0, -flat2.x) * position.x + vec3(0.0, position.y, 0.0)) * tree.w;`,
      )
  }
  m.customProgramCacheKey = () => 'ch-tree-shadow'
  return m
}

/** The layer only the sun's shadow camera sees (light.ts). */
export const SHADOWS_ONLY = 1

/** A card a tree, `most` of them, with where each stands and which picture it takes. */
function cards(most: number): THREE.InstancedBufferGeometry {
  const card = new THREE.InstancedBufferGeometry()
  const plane = new THREE.PlaneGeometry(SHOT_HALF_W * 2, SHOT_TOP).translate(0, SHOT_TOP / 2, 0)
  card.setIndex(plane.index)
  for (const a of ['position', 'normal', 'uv'] as const) card.setAttribute(a, plane.getAttribute(a))
  card.setAttribute('tree', new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4))
  card.setAttribute('shot', new THREE.InstancedBufferAttribute(new Float32Array(most * 2), 2))
  card.instanceCount = 0
  return card
}
/** Sets the cards out. Half of them the other way round, so a wood isn't one tree over and over. */
function setOut(g: THREE.InstancedBufferGeometry, trees: readonly Tree[]): void {
  const tree = g.getAttribute('tree') as THREE.InstancedBufferAttribute
  const shot = g.getAttribute('shot') as THREE.InstancedBufferAttribute
  trees.forEach((t, i) => {
    tree.setXYZW(i, t.x, t.y, t.z, t.heightM)
    shot.setXY(i, t.kind, t.turn > Math.PI ? -1 : 1)
  })
  g.instanceCount = trees.length
  tree.needsUpdate = shot.needsUpdate = true
}

/** Trees this far from the camera can throw a shadow into the box the sun's are drawn in, m, and at most this many. */
const CASTS_M = 125
const MAX_CASTING = 900

export class Trees {
  readonly group = new THREE.Group()
  private readonly shared: Shared = { time: { value: 0 }, eye: { value: new THREE.Vector3() }, nearM: { value: 60 }, haze: { value: new THREE.Color('#cfe4ff') } }
  private readonly near: THREE.InstancedMesh[]
  private readonly far: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>
  private readonly casters: THREE.Mesh<THREE.InstancedBufferGeometry>
  private readonly sun = { value: new THREE.Vector3(0, 1, 0) }
  private readonly shots: THREE.WebGLRenderTarget
  private readonly pictures: THREE.Texture[]
  private taken = false
  private trees: readonly Tree[] = []
  private readonly sortedAt = new THREE.Vector2(Infinity, Infinity)
  private sortedNear = 0

  constructor() {
    const leaf = leafPicture()
    const branch = branchPicture()
    this.pictures = [leaf, branch]
    const leaves = leafMaterial(leaf, this.shared, 0.4)
    const needles = leafMaterial(branch, this.shared, 0.3)
    this.near = [
      [broadleaf(3), leaves],
      [broadleaf(8, 0.78), leaves],
      [spruce(4), needles],
      [spruce(9, 0.8), needles],
      [pine(6), needles],
      [cypress(5), needles],
      [palm(4), needles],
      [birch(12), leaves],
    ].map(([g, m]) => {
      const mesh = new THREE.InstancedMesh(g as THREE.BufferGeometry, m as THREE.Material, MAX_NEAR)
      mesh.setColorAt(0, new THREE.Color())
      mesh.count = 0
      mesh.frustumCulled = false
      return mesh
    })
    this.shots = new THREE.WebGLRenderTarget(SHOT_W * KINDS, SHOT_H, { samples: 4, type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
    const card = cards(MAX_TREES)
    card.setAttribute('color', new THREE.InstancedBufferAttribute(new Float32Array(MAX_TREES * 3), 3))
    const pictured = pictureMaterial(this.shots.texture, this.shared)
    pictured.vertexColors = true
    this.far = new THREE.Mesh(card, pictured)
    this.far.frustumCulled = false
    // never drawn itself: the scene's camera doesn't see its layer
    this.casters = new THREE.Mesh(cards(MAX_CASTING), new THREE.MeshBasicMaterial({ map: this.shots.texture, alphaTest: 0.4, side: THREE.DoubleSide }))
    this.casters.customDepthMaterial = casterMaterial(this.sun)
    this.casters.castShadow = true
    this.casters.frustumCulled = false
    this.casters.layers.set(SHADOWS_ONLY)
    this.group.add(...this.near, this.far, this.casters)
  }

  /** The woods as they now stand. */
  lay(trees: readonly Tree[]): void {
    this.trees = trees.length > MAX_TREES ? trees.slice(0, MAX_TREES) : trees
    this.sortedAt.set(Infinity, Infinity)
  }

  /** Once a frame: `eye` the camera in the scene, `seconds` the wind's clock (held under Reduce Motion), `sun` toward it. */
  update(eye: THREE.Vector3, seconds: number, nearM: number, haze: THREE.Color, sun: readonly [number, number, number]): void {
    this.sun.value.set(...sun)
    this.shared.time.value = seconds
    this.shared.eye.value.copy(eye)
    this.shared.nearM.value = nearM
    this.shared.haze.value.copy(haze)
    // where the camera is among the trees, which were set down from an anchor of their own
    const x = eye.x - this.group.position.x
    const z = eye.z - this.group.position.z
    if (nearM === this.sortedNear && Math.hypot(x - this.sortedAt.x, z - this.sortedAt.y) < RESORT_M) return
    this.sortedAt.set(x, z)
    this.sortedNear = nearM
    this.sort(x, z, nearM)
  }

  private sort(x: number, z: number, nearM: number): void {
    const { near, far } = split(this.trees, x, z, nearM)
    const counts = new Array<number>(KINDS).fill(0)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const at = new THREE.Vector3()
    const size = new THREE.Vector3()
    const colour = new THREE.Color()
    for (const t of near) {
      const mesh = this.near[t.kind]!
      const i = counts[t.kind]!
      if (i >= MAX_NEAR) continue
      counts[t.kind] = i + 1
      mesh.setMatrixAt(i, m.compose(at.set(t.x, t.y, t.z), q.setFromAxisAngle(UP, t.turn), size.setScalar(t.heightM)))
      mesh.setColorAt(i, colour.setRGB(...t.tint))
    }
    this.near.forEach((mesh, k) => {
      mesh.count = counts[k]!
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
    })
    const g = this.far.geometry
    const tint = g.getAttribute('color') as THREE.InstancedBufferAttribute
    far.forEach((t, i) => tint.setXYZ(i, ...t.tint))
    tint.needsUpdate = true
    setOut(g, far)
    setOut(this.casters.geometry, this.trees.filter((t) => Math.hypot(t.x - x, t.z - z) < CASTS_M).slice(0, MAX_CASTING))
  }

  /** Takes the far trees' pictures, once. MapLibre's squeezed depth range (`range`) is put back after, as for the shadows (light.ts). */
  takePictures(renderer: THREE.WebGLRenderer, range: readonly [number, number]): void {
    if (this.taken) return
    this.taken = true
    const gl = renderer.getContext()
    const scene = new THREE.Scene()
    const made: THREE.Material[] = []
    this.near.forEach((n, k) => {
      const flat = new THREE.MeshBasicMaterial({ map: (n.material as THREE.MeshLambertMaterial).map, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide })
      made.push(flat)
      const one = new THREE.Mesh(n.geometry, flat)
      one.position.x = (k - (KINDS - 1) / 2) * SHOT_HALF_W * 2
      scene.add(one)
    })
    const wide = SHOT_HALF_W * KINDS
    const camera = new THREE.OrthographicCamera(-wide, wide, SHOT_TOP, 0, 0.1, 8)
    camera.position.z = 4
    camera.updateMatrixWorld()
    const was = renderer.getClearColor(new THREE.Color())
    const wasAlpha = renderer.getClearAlpha()
    gl.depthRange(0, 1)
    renderer.setClearColor(0x000000, 0)
    renderer.setRenderTarget(this.shots)
    renderer.clear()
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    renderer.setClearColor(was, wasAlpha)
    gl.depthRange(range[0], range[1])
    for (const m of made) m.dispose()
  }

  /** What disposeTree doesn't reach: the pictures' own target (their textures go with the materials). */
  dispose(): void {
    this.shots.dispose()
    this.casters.customDepthMaterial?.dispose()
    for (const p of this.pictures) p.dispose()
  }
}
const UP = new THREE.Vector3(0, 1, 0)
