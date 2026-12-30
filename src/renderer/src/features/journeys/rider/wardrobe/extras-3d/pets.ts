// The pets that ride along in 3D (wardrobe slot `pet`). Each is modelled in pets/, all in code: a sculpted body over
// bones, covered in hide, scales, fur or feathers. Here is where each goes about the rider, how big it is, and what it
// does about the ride: the dragons' fire, the drone's flash, a goose's honk. `objs[0]` is the pet itself, at its place in
// the rider's frame (pet-acts-3d.ts wraps it for tricks and treats, a shop bike's seat holds it).
import * as THREE from 'three'
import type { Item3, Kx } from './frame'
import { soft, textSprite, world } from './kit'
import { crab } from './pets/crab'
import { croc } from './pets/croc'
import { dog } from './pets/dog'
import { adult, drake, elder, hatchling } from './pets/dragon'
import { drone } from './pets/drone'
import { ducks, geese, goose1, pigeon } from './pets/birds'
import { ghost } from './pets/ghost'
import type { Pet } from './pets/pet'
import { phoenix } from './pets/phoenix'
import { shark } from './pets/shark'
import { ufo } from './pets/ufo'

type At = readonly [number, number, number]
interface Along {
  make: () => Pet
  /** Its size next to the rider, times how it was modelled. */
  size?: number
  at: (t: number) => At
  /** How hard it breathes, 0 to 1. */
  breath?: (k: Kx, t: number) => number
  /** Anything more, made once and moved each frame; what it adds to the rider's frame comes back as `objs`. */
  more?: (k: Kx, holder: THREE.Group, pet: Pet) => { objs?: THREE.Object3D[]; update: (t: number, breath: number) => void }
}

function along(o: Along): Item3 {
  // the last one taken off, for whichever view wears it next (the Locker, then the ride): sculpting one takes a moment
  const spare: Pet[] = []
  return {
    build(k) {
      const pet = spare.pop() ?? o.make()
      const holder = new THREE.Group()
      // its size on a group of its own, as a bike's seat sets the holder's
      const sized = new THREE.Group()
      sized.scale.setScalar(o.size ?? 1)
      sized.add(pet.obj)
      holder.add(sized)
      const behind = new THREE.Group()
      if (pet.rest) {
        behind.scale.copy(sized.scale)
        behind.add(pet.rest)
      }
      const more = o.more?.(k, holder, pet)
      return {
        head: pet.head,
        objs: world(k, holder, ...(pet.rest ? [behind] : []), ...(more?.objs ?? [])),
        update(t) {
          holder.position.set(...o.at(t))
          behind.position.copy(holder.position)
          const breath = o.breath?.(k, t) ?? 0
          pet.update(t, breath)
          more?.update(t, breath)
        },
        dispose() {
          if (!spare.length) spare.push(pet)
        },
      }
    },
  }
}

/** A breath every 4.5 s, for nearly half of it, coming on and dying off. */
const inBreaths = (t: number): number => {
  const c = (t % 4.5) / 4.5
  return Math.max(0, Math.min(1, c / 0.05, (0.45 - c) / 0.08))
}
/** Working over FTP, or off the bike, where everything shows what it does. */
const overFtp = (k: Kx): boolean => !!(k.ride.preview || (k.ride.overFtp ?? k.ride.effort >= 1))
/** A light where the fire is, always there and dark between breaths: a light that came and went would recompile the scene. */
const fireLight =
  (colour: string, reach: number, bright: number, ahead: number) =>
  (_k: Kx, _holder: THREE.Group, pet: Pet): { update: (t: number, breath: number) => void } => {
    const light = (pet.head.obj.getObjectByName('firelight') as THREE.PointLight | undefined) ?? new THREE.PointLight(colour, 0, reach)
    light.name = 'firelight'
    light.position.set(0, 0, ahead)
    pet.head.obj.add(light)
    return { update: (_t, breath) => void (light.intensity = breath * bright) }
  }
/** HONK over its head, now and then, when the rider eases off. */
const honks =
  (h: number, at: At, every: number, long: number) =>
  (k: Kx): { objs: THREE.Object3D[]; update: (t: number) => void } => {
    const honk = textSprite('HONK', '#ffffff', h)
    honk.position.set(...at)
    return { objs: [honk], update: (t) => void (honk.visible = !k.ride.still && (k.ride.preview || k.ride.effort < 0.5) && t % every < long) }
  }

export const PET_ITEMS: Record<string, Item3> = {
  'pet.shark': along({ make: shark, at: () => [0.1, 0, -1.8] }),
  'pet.croc': along({ make: croc, at: (t) => [0.9, 1.6 + Math.sin(t * 1.3) * 0.1, -1.2] }),
  'pet.pigeon': along({ make: pigeon, size: 1.3, at: () => [0.1, 0, -1.7] }),
  'pet.dog': along({ make: dog, at: () => [0.1, 0, -1.8] }),
  'pet.crab': along({ make: crab, at: (t) => [0.1 + Math.sin(t * 3) * 0.25, 0, -1.7] }),
  'pet.goose': along({ make: goose1, size: 1.4, at: () => [0.15, 0, -1.9], more: honks(0.22, [0.15, 1.35, -1.7], 2, 0.9) }),
  'pet.geese': along({ make: geese, size: 1.35, at: () => [0.15, 0, -2.03], more: honks(0.24, [0.15, 1.45, -2.3], 1.4, 0.7) }),
  'pet.ducks': along({ make: ducks, size: 1.2, at: () => [0.1, 0, -1.69] }),
  'pet.drone': along({
    make: drone,
    size: 1.5,
    at: (t) => [-0.5 + Math.sin(t * 0.5) * 0.1, 1.5 + Math.sin(t * 1.4) * 0.06, -1.3],
    more(k, holder) {
      const flash = new THREE.PointLight('#ffffff', 0, 4)
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft(), blending: THREE.AdditiveBlending, depthWrite: false }))
      for (const o of [flash, glow]) {
        o.position.set(0, -0.05, 0.24)
        holder.add(o)
      }
      return {
        update(t) {
          // nose toward the rider's back, tipped down a little at them
          holder.rotation.set(0.12, Math.atan2(-holder.position.x, 0.2 - holder.position.z), 0, 'YXZ')
          // a flash now and then off the bike, and one every few seconds in a sprint on it, as on the Pixel Road; never
          // held on under Reduce Motion (its light stays lit: nothing blinks)
          const f = !k.ride.still && t > 0 && (k.ride.preview ? t % 2.5 > 1.2 && t % 2.5 < 1.32 : k.ride.effort >= 1.5 && t % 3 < 0.12)
          flash.intensity = f ? 6 : 0
          glow.scale.setScalar(f ? 0.8 : 0.001)
        },
      }
    },
  }),
  'pet.ghost': along({
    make: ghost,
    size: 1.2,
    at: (t) => [0.25 + Math.sin(t * 0.8) * 0.12, 0.6 + Math.sin(t * 1.6) * 0.08, -1.7],
    more(_k, holder) {
      const light = new THREE.PointLight('#bfe0ff', 0.8, 2)
      holder.add(light)
      return { update: () => undefined }
    },
  }),
  'pet.ufo': along({
    make: ufo,
    at: (t) => [0, 3.0 + Math.sin(t * 1.2) * 0.06, 0.1],
    more(k, holder, pet) {
      const pool = new THREE.Mesh(
        new THREE.CircleGeometry(0.75, 32),
        new THREE.MeshBasicMaterial({
          color: '#8fffb4',
          map: soft(),
          transparent: true,
          opacity: 0.3,
          // light added over the picture, leaving its alpha alone (the avatar's canvas is see-through)
          blending: THREE.CustomBlending,
          blendSrc: THREE.SrcAlphaFactor,
          blendDst: THREE.OneFactor,
          blendSrcAlpha: THREE.ZeroFactor,
          blendDstAlpha: THREE.OneFactor,
          depthWrite: false,
        }),
      )
      pool.rotation.x = -Math.PI / 2
      pool.position.set(0, 0.012, 0.1)
      return { objs: [pool], update: () => pet.drop?.(holder.position.y) }
    },
  }),
  'pet.hatchling': along({ make: hatchling, size: 1.6, at: () => [0.15, 0, -1.6] }),
  // smoke over FTP; the grown ones breathe fire, the elder on a climb
  'pet.drake': along({
    make: drake,
    size: 1.12,
    at: (t) => [1.5, 1.2 + Math.sin(t * 1.5) * 0.08, -0.8],
    breath: (k, t) => (overFtp(k) && (!k.ride.preview || t % 6 < 2.5) ? 1 : 0),
  }),
  'pet.dragon': along({
    make: adult,
    size: 1.15,
    at: (t) => [2.2, 2.6 + Math.sin(t) * 0.15, -0.5],
    breath: (k, t) => (!k.ride.noFire && overFtp(k) ? inBreaths(t) : 0),
    more: fireLight('#ff8a2a', 8, 4, 0.8),
  }),
  'pet.elder': along({
    make: elder,
    size: 1.12,
    at: (t) => [1.0, 4.0 + Math.sin(t * 0.7) * 0.2, 0.5],
    breath: (k, t) => (!k.ride.noFire && (k.ride.preview || k.ride.gradePct >= 3) ? inBreaths(t) : 0),
    more: fireLight('#ff9a3a', 14, 8, 0.9),
  }),
  'pet.phoenix': along({
    make: phoenix,
    at: (t) => [2.0, 2.4 + Math.sin(t * 1.2) * 0.15, -0.6],
    // its embers, out where nothing may burn (the bird flies on)
    breath: (k) => (k.ride.noFire ? 0 : 1),
    more(_k, holder) {
      holder.add(new THREE.PointLight('#ff9a3a', 3, 7))
      return { update: () => undefined }
    },
  }),
}
