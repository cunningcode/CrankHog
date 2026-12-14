import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import { itemById, newlyUnlocked } from '@core/wardrobe'
import { useWardrobe } from '../../wardrobe/store'
import { unlocksOf } from '../../wardrobe/unlock-data'
import { itemTitle } from './item-title'

// What one ride unlocked in the wardrobe, in a line on the saved ride: the
// unlocks with the ride, against the unlocks as if it had never happened.

export function WardrobeUnlocksLine({ rideId }: { rideId: string }) {
  const data = useWardrobe((s) => s.data)
  const unlocks = useWardrobe((s) => s.unlocks)
  const opened = useMemo(() => {
    if (!data?.rides.some((r) => r.id === rideId)) return []
    return newlyUnlocked(unlocksOf(data, rideId), unlocks).flatMap((id) => {
      const i = itemById(id)
      return i ? [i] : []
    })
  }, [data, unlocks, rideId])
  if (opened.length === 0) return null
  return (
    <p className="mt-2 text-sm text-ink-dim" data-testid="wardrobe-unlocks-line">
      New in your Locker: {opened.map(itemTitle).join(', ')}.{' '}
      <Link to="/you" search={{ tab: 'locker' }} className="font-semibold text-accent hover:underline">
        Open your Locker
      </Link>
    </p>
  )
}
