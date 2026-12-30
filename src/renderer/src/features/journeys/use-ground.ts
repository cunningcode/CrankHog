import { useState } from 'react'
import type { JourneyCourse } from '@core/journeys/course'
import { useSettings } from '../../stores/settings'
import { realMapAllowed } from '../ride/ride-views'

/** After the real map fails to start (offline), it isn't tried again for this long. */
const RETRY_AFTER_MS = 5 * 60_000
let tilesFailedAt = 0

/**
 * What a view of a course stands on: `real`, the real map where Settings → Journeys allows it for this course and it can
 * be had; `made`, in 3D anywhere else, country made up on the device with nothing downloaded (made-ground.ts); `none`,
 * the road drawn as a line (the flat map without the real one, or a device that can't draw 3D at all).
 */
export type Ground = 'real' | 'made' | 'none'

export function useGround(course: JourneyCourse | null, view: 'map' | '3d'): { ground: Ground; allowed: boolean; fail: () => Ground } {
  const realMap = useSettings((s) => s.journeys.realMap)
  const [realFailed, setRealFailed] = useState(() => Date.now() - tilesFailedAt < RETRY_AFTER_MS)
  const [madeFailed, setMadeFailed] = useState(false)
  const allowed = course !== null && !course.madeUp && realMapAllowed(realMap, course.id, course.public)
  const without: Ground = view === '3d' && !madeFailed ? 'made' : 'none'
  const ground: Ground = allowed && !realFailed ? 'real' : without
  return {
    ground,
    allowed,
    /** The view on screen can't be drawn: says what goes in its place. */
    fail: () => {
      if (ground === 'real') {
        tilesFailedAt = Date.now()
        setRealFailed(true)
        return without
      }
      setMadeFailed(true)
      return 'none'
    },
  }
}
