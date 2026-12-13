import { Link } from '@tanstack/react-router'
import { Eye } from 'lucide-react'
import { useCommunity } from '../../community/runtime'
import { Button } from '../../ui/Button'

/**
 * "Watch Jack ride": to a friend's ride, live (WatchPage), while they're riding with watching on and the door open
 * (friends_now's watch_open, read every minute while their row or profile is up). Nothing otherwise.
 */
export function WatchButton({ userId, name, variant = 'secondary', short = false }: { userId: string; name: string; variant?: 'primary' | 'secondary' | 'ghost'; short?: boolean }) {
  const open = useCommunity((s) => s.now.find((n) => n.userId === userId)?.watchOpen ?? false)
  if (!open) return null
  return (
    <Button asChild size="sm" variant={variant}>
      <Link to="/community/watch/$userId" params={{ userId }} aria-label={`Watch ${name} ride`} data-testid="watch-open">
        <Eye className="size-3.5" aria-hidden /> {short ? 'Watch' : `Watch ${name} ride`}
      </Link>
    </Button>
  )
}
