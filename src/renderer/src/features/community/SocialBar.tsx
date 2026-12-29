// Kudos, reactions and comments under a feed card, the same on a ride as on a run, a swim or a gym session.
import { useState } from 'react'
import { MessageCircle, ThumbsUp, Trash2 } from 'lucide-react'
import type { Rider } from '@core/community/boards'
import { hasBlockedWords } from '@core/community/filter'
import { REACTION_KINDS, REACTION_LABEL, type ReactionKind } from '@core/community/social'
import { COMMENT_REFUSED, type Comment, type Kudos, type Reaction } from '@cloud/community'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/form'
import { cn } from '../../ui/cn'
import { ReactionIcon } from './reaction-icons'
import { ReportCommentButton } from './safety'
import { RiderFace } from './shared'

// eslint-disable-next-line react-refresh/only-export-components -- a stand-in the cards share
export const unknown = (userId: string): Rider => ({ userId, name: 'A friend', photo: null, ftpW: null, weightKg: null })

/** One card's kudos, comments and reactions, and what giving them does. */
export interface Social {
  kudos: Kudos[]
  comments: Comment[]
  reactions: Reaction[]
  onKudos: (on: boolean) => void
  onReact: (kind: ReactionKind, on: boolean) => void
  onComment: (body: string) => Promise<void>
  onDeleteComment: (id: string) => void
  /** After a report or a block: take the ride, a comment, or everything of a rider's off the feed. */
  onHide: (what: { activityId?: string; commentId?: string; userId?: string }) => void
}

/** Reactions beside kudos: one of each per rider, on anyone's ride but your own. */
function Reactions({ reactions, me, mine, names, onReact }: { reactions: Reaction[]; me: string | null; mine: boolean; names: Map<string, Rider>; onReact: (kind: ReactionKind, on: boolean) => void }) {
  return (
    <div className="flex items-center gap-0.5" role="group" aria-label="Reactions">
      {REACTION_KINDS.map((k) => {
        const these = reactions.filter((r) => r.kind === k)
        const gave = these.some((r) => r.userId === me)
        if (mine && these.length === 0) return null
        const who = these.map((r) => (r.userId === me ? 'you' : (names.get(r.userId)?.name ?? 'a friend'))).join(', ')
        return (
          <button
            key={k}
            type="button"
            disabled={mine}
            onClick={() => onReact(k, !gave)}
            aria-pressed={gave}
            aria-label={`${REACTION_LABEL[k]}${these.length ? `, from ${who}` : ''}`}
            title={these.length ? `${REACTION_LABEL[k]}: ${who}` : REACTION_LABEL[k]}
            className={cn('flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-ink-dim hover:bg-panel-2 disabled:hover:bg-transparent', gave && 'bg-panel-3 text-ink')}
            data-testid={`react-${k}`}
          >
            <ReactionIcon kind={k} className={cn('size-3.5', gave && k !== 'hog' && 'text-accent')} />
            {these.length > 0 && <span className="tabular-nums">{these.length}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** `of`: whose card it is, and `name` what friends call them. */
export function SocialBar({ of, name, names, me, startOpen, kudos, comments, reactions, onKudos, onReact, onComment, onDeleteComment, onHide }: Social & { of: string; name: string; names: Map<string, Rider>; me: string | null; startOpen: boolean }) {
  const mine = of === me
  const gave = kudos.some((k) => k.userId === me)
  const [open, setOpen] = useState(startOpen || comments.length > 0)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const send = async () => {
    if (!draft.trim()) return
    if (hasBlockedWords(draft)) {
      setSaid(COMMENT_REFUSED)
      return
    }
    setBusy(true)
    setSaid(null)
    try {
      await onComment(draft.trim())
      setDraft('')
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-line pt-2">
        <Button size="sm" variant="ghost" disabled={mine} onClick={() => onKudos(!gave)} className={cn(gave && 'text-accent')} aria-pressed={gave} data-testid="kudos">
          <ThumbsUp className={cn('size-3.5', gave && 'fill-current')} /> {kudos.length > 0 ? `${kudos.length} kudos` : 'Kudos'}
        </Button>
        <Reactions reactions={reactions} me={me} mine={mine} names={names} onReact={onReact} />
        <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)}>
          <MessageCircle className="size-3.5" /> {comments.length > 0 ? comments.length : 'Comment'}
        </Button>
        {kudos.length > 0 && (
          <span className="ml-auto truncate text-xs text-ink-faint" title={kudos.map((k) => (k.userId === me ? 'You' : (names.get(k.userId)?.name ?? 'A friend'))).join(', ')}>
            from {kudos.map((k) => (k.userId === me ? 'you' : (names.get(k.userId)?.name ?? 'a friend'))).join(', ')}
          </span>
        )}
      </div>
      {open && (
        <div className="mt-2 space-y-2">
          {comments.map((c) => (
            <div key={c.id} className="flex items-start gap-2 text-sm" data-testid="comment">
              <RiderFace rider={names.get(c.userId) ?? unknown(c.userId)} size="sm" />
              <div className="min-w-0 flex-1 rounded-xl bg-panel-2 px-3 py-2">
                <span className="font-semibold">{c.userId === me ? 'You' : (names.get(c.userId)?.name ?? 'A friend')}</span> {c.body}
              </div>
              {c.userId !== me && (
                <ReportCommentButton
                  commentId={c.id}
                  rider={{ userId: c.userId, name: names.get(c.userId)?.name ?? 'A friend' }}
                  onDone={(blocked) => onHide(blocked ? { userId: c.userId } : { commentId: c.id })}
                />
              )}
              {(c.userId === me || mine) && (
                <button type="button" onClick={() => onDeleteComment(c.id)} className="p-1 text-ink-faint hover:text-bad" aria-label="Delete comment">
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
          ))}
          <div className="flex gap-2">
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, 500))}
              onKeyDown={(e) => e.key === 'Enter' && void send()}
              placeholder={mine ? 'Add a note' : `Say something to ${name}`}
              aria-label="Comment"
            />
            <Button size="md" disabled={busy || !draft.trim()} onClick={() => void send()}>
              Post
            </Button>
          </div>
          {said && (
            <p className="text-xs text-bad" role="alert" data-testid="comment-refused">
              {said}
            </p>
          )}
        </div>
      )}
    </>
  )
}
