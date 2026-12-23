import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Dumbbell } from 'lucide-react'
import { gymNow } from '../../db/gym-repo'

/** A way back to the gym session under way, on Home and the Workouts page. */
export function GymResume() {
  const [s] = useState(gymNow)
  if (!s) return null
  const done = s.exercises.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0)
  return (
    <Link to="/gym" className="mt-4 flex items-center gap-3 rounded-2xl border border-accent/50 bg-panel px-5 py-3 text-sm hover:bg-panel-2" data-testid="gym-resume">
      <Dumbbell className="size-4 text-accent" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{s.name}</span> is under way: {done} set{done === 1 ? '' : 's'} done
      </span>
      <ArrowRight className="size-4 text-ink-faint" aria-hidden />
    </Link>
  )
}
