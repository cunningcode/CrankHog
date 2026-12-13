// A crew-mate in their kit, alive: breathing, blinking, glancing about and
// fidgeting as the avatar does on a profile (core/avatar/animate.ts
// AvatarClock), whole or as a head and shoulders. One frame loop for every
// figure on the page, at the Pixel Road's pace; a figure off screen, or with
// the window hidden, isn't drawn. Under Reduce Motion they stand still (an
// emote asked for, a cheer on a podium, still plays, as on the avatar).
import { useEffect, useMemo, useRef, useState } from 'react'
import { AvatarClock, type Emote } from '@core/avatar/animate'
import { type AvatarCard } from '@core/avatar/card'
import { drawFigure, drawPodiumFigure, figurePhoto } from '@core/avatar/figure'
import { PODIUM_CROP } from '@core/avatar/pets'
import { useReducedMotion } from '../../../ui/use-reduced-motion'
import { friendLook } from '../../../wardrobe/friend-look'
import { paintArtWithPhotos, usePhotoHead } from '../../../wardrobe/photo-head'
import { onFrame, seedOf } from './figure-loop'

/** The figure's ground line and middle in its own picture (core/avatar/figure.ts). */
const GROUND = 113
const CX = 80

/** What's cut out of the avatar's picture: the whole figure (room for arms up and a hop), or head and shoulders. */
const CROPS = {
  figure: { x: CX - 30, y: GROUND - 100, w: 60, h: 102 },
  head: { x: CX - 20, y: GROUND - 80, w: 40, h: 40 },
} as const
export type Crop = keyof typeof CROPS
/**
 * Head and shoulders round the secret rider's photo head (wardrobe/photo-head.ts), which stands taller and a little to
 * one side of the pixel head: the whole photo, the collar under it.
 */
const PHOTO_HEAD_CROP = { x: CX - 19, y: GROUND - 91, w: 44, h: 44 } as const

export interface LiveFigureProps {
  card: AvatarCard | null
  /** Seeds the figure's own rhythm (the rider's id). */
  seed: string
  crop?: Crop
  /** 0 worn out .. 1 fresh: a tired rider slumps and yawns, a fresh one hops. */
  mood?: number
  /** Played now and then: a winner's cheer. */
  emote?: Emote | null
  /** Played once when this changes (a click: a wave). */
  cue?: { emote: Emote; at: number } | null
  /** On a podium: the rider's pet beside them (the whole figure only, never a head and shoulders). */
  pet?: boolean
  className?: string
  style?: React.CSSProperties
  title?: string
}

export function LiveFigure({ card, seed, crop = 'figure', mood = 0.6, emote = null, cue = null, pet = false, className, style, title }: LiveFigureProps) {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const reduced = useReducedMotion()
  const look = useMemo(() => friendLook(card), [card])
  // its own clock for the life of the figure (the seed is the rider's id, which a figure keeps)
  const [clock] = useState(() => new AvatarClock(seedOf(seed), performance.now()))
  const withPet = pet && crop === 'figure' && look.pet.kind !== 'none'
  const photoHead = usePhotoHead(look)
  const box = withPet ? PODIUM_CROP : crop === 'head' && photoHead ? PHOTO_HEAD_CROP : CROPS[crop]

  useEffect(() => clock.setMood(mood), [clock, mood])
  useEffect(() => {
    if (cue) clock.play(cue.emote, performance.now())
  }, [clock, cue])

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    let visible = true
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting)) : null
    io?.observe(el)
    // a winner's cheer comes by itself only with motion on; under Reduce Motion only an emote asked for plays
    let nextEmote = reduced ? Infinity : performance.now() + 1500 + (seedOf(seed) % 3000)
    const out = new Uint32Array(box.w * box.h)
    // under Reduce Motion the figure stands still: drawn once, and again only while an emote plays (and once after)
    let still = false
    const draw = (now: number) => {
      if (!visible) return
      // a winner's cheer, every few seconds
      if (emote && now >= nextEmote) {
        clock.play(emote, now)
        nextEmote = now + 5000 + (seedOf(seed) % 4000)
      }
      const playing = clock.playing(now) !== null
      if (reduced && still && !playing) return
      still = reduced && !playing
      const pose = clock.pose(now, reduced)
      const art = withPet ? drawPodiumFigure(look, pose, reduced ? 0 : Math.floor(now / 110), photoHead) : drawFigure(look, pose, GROUND, { photoHead })
      out.fill(0)
      for (let y = 0; y < box.h; y++) {
        const sy = box.y + y
        if (sy < 0 || sy >= art.h) continue
        out.set(art.px.subarray(sy * art.w + box.x, sy * art.w + box.x + box.w), y * box.w)
      }
      // the secret rider's photo head, sharp over the pixels
      const photo = photoHead ? figurePhoto(look, pose, GROUND) : null
      paintArtWithPhotos(el, out, box.w, box.h, photo ? [{ ...photo, x: photo.x - box.x, y: photo.y - box.y }] : [])
    }
    draw(performance.now())
    const off = onFrame(draw)
    return () => {
      off()
      io?.disconnect()
    }
  }, [clock, look, reduced, emote, seed, box, withPet, photoHead])

  return (
    <canvas
      ref={canvas}
      width={box.w}
      height={box.h}
      className={className}
      style={{ imageRendering: 'pixelated', aspectRatio: `${box.w} / ${box.h}`, ...style }}
      title={title}
      aria-hidden={!title}
      role={title ? 'img' : undefined}
      aria-label={title}
    />
  )
}
