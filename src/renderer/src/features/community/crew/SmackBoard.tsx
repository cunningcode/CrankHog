// The crew's smack board: short posts, stickers and ride pictures for the
// whole crew, @mentions (they reach the mentioned rider's Inbox), the feed's
// four reactions, and lines the app adds when someone joins the race, bets,
// takes a bet, gives a result, runs the book or settles up. Everything goes
// through the word filter, can be reported and is reached by blocks and bans;
// whoever runs the crew can take any post down.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AtSign, Flag, Smile, Trash2 } from 'lucide-react'
import type { Crew } from '@cloud/community'
import type { AvatarCard } from '@core/avatar/card'
import { POST_REFUSED, type CrewPost } from '@cloud/crew-race'
import { timeAgo } from '@core/community/boards'
import { hasBlockedWords } from '@core/community/filter'
import { REACTION_KINDS, REACTION_LABEL, type ReactionKind } from '@core/community/social'
import { community } from '../../../community/client'
import { openReport } from '../../../community/safety'
import { Button } from '../../../ui/Button'
import { Card, CardBody } from '../../../ui/Card'
import { cn } from '../../../ui/cn'
import { Select } from '../../../ui/form'
import { useNow } from '../../../ui/useNow'
import { ReactionIcon } from '../reaction-icons'
import { SafetyMenu } from '../safety'
import { Empty } from '../shared'
import { readRaceFinish } from '@core/hogbucks/race-finish'
import { RaceFinishCard } from '../../hogbucks/RaceFinishCard'
import { BOOK_LINES, postLine } from './format'
import { Sticker, StickerPicker } from './Sticker'
import { LiveFigure } from './LiveFigure'
import { bookShown, onScreen } from './use-crew-race'
import { GoldName } from '../../hogbucks/Flair'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const POST_MAX = 280
const PAGE = 40

/** A post's picture, fetched when it comes into view. */
function PostPicture({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  // without an observer to ask (an old engine), it's in view at once
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')
  const box = useRef<HTMLDivElement | null>(null)
  // fetched only once it scrolls near the screen: a long board doesn't download every picture at once
  useEffect(() => {
    const el = box.current
    if (!el || seen) return
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setSeen(true), { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  useEffect(() => {
    if (!seen) return
    let live = true
    let made: string | null = null
    void community
      .crewPicture(path)
      .then((bytes) => {
        if (!live) return
        if (!bytes) return setUrl(null)
        made = URL.createObjectURL(new Blob([bytes.slice()], { type: 'image/jpeg' }))
        setUrl(made)
      })
      .catch(() => live && setUrl(null))
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [path, seen])
  if (url === null) return <div className="text-xs text-ink-faint">The picture isn’t there any more.</div>
  if (!url) return <div ref={box} className="aspect-video w-full max-w-md rounded-xl bg-panel-2 motion-safe:animate-pulse" />
  return <img src={url} alt="A ride picture" className="max-h-96 w-full max-w-md rounded-xl border border-line object-contain" />
}

/** The words of a post, with @mentions of crew-mates picked out. */
function Body({ text, mentioned }: { text: string; mentioned: readonly string[] }) {
  if (mentioned.length === 0) return <p className="whitespace-pre-wrap break-words text-sm">{text}</p>
  const names = [...mentioned].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const parts = text.split(new RegExp(`(@(?:${names.join('|')}))`, 'g'))
  return (
    <p className="whitespace-pre-wrap break-words text-sm">
      {parts.map((p, i) =>
        p.startsWith('@') && mentioned.includes(p.slice(1)) ? (
          <span key={i} className="font-semibold text-accent">
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </p>
  )
}

/** A crew-mate's pixel head in their helmet, alive (blinking, glancing about). */
function Head({ card, seed }: { card: AvatarCard | null; seed: string }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-panel-2">
      <LiveFigure card={card} seed={seed} crop="head" style={{ width: 40, height: 40 }} />
    </span>
  )
}

export function SmackBoard({ crew, me, people, avatars }: { crew: Crew; me: string | null; people: ReadonlyMap<string, string>; avatars: ReadonlyMap<string, AvatarCard | null> }) {
  const now = useNow(60_000)
  const [posts, setPosts] = useState<CrewPost[] | null>(null)
  const [more, setMore] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [mentions, setMentions] = useState<string[]>([])
  const [sticker, setSticker] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const owner = crew.owner === me
  /** A rider's name inside a sentence. */
  const name = useCallback((id: string) => (id === me ? 'you' : (people.get(id) ?? 'Rider')), [me, people])

  /** The newest page, keeping older pages already loaded below it. */
  const merge = useCallback((fresh: CrewPost[]) => {
    setPosts((had) => {
      const older = (had ?? []).filter((p) => fresh.length > 0 && p.at < fresh.at(-1)!.at)
      return [...fresh, ...older]
    })
    setError(null)
  }, [])
  const load = useCallback(() => community.crewPosts(crew.id, null, PAGE).then(merge, (e: unknown) => setError(errorText(e))), [crew.id, merge])

  useEffect(() => {
    let live = true
    const once = () =>
      community.crewPosts(crew.id, null, PAGE).then(
        (fresh) => live && merge(fresh),
        (e: unknown) => live && setError(errorText(e)),
      )
    void once()
    const t = setInterval(() => onScreen() && void once(), 30_000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [crew.id, merge])

  const older = async () => {
    const last = posts?.at(-1)
    if (!last) return
    const page = await community.crewPosts(crew.id, last.at, PAGE).catch(() => [])
    if (page.length < PAGE) setMore(false)
    setPosts((p) => [...(p ?? []), ...page.filter((x) => !(p ?? []).some((y) => y.id === x.id))])
  }

  const send = async () => {
    setMsg(null)
    const body = text.trim()
    if (!body && !sticker) return
    if (body && hasBlockedWords(body)) return setMsg(POST_REFUSED)
    setBusy(true)
    try {
      // only the crew-mates still named in the words
      const named = mentions.filter((id) => body.includes(`@${people.get(id) ?? ''}`))
      await community.crewPost(crew.id, { id: crypto.randomUUID(), body: body || null, sticker, picture: false, mentions: named })
      setText('')
      setMentions([])
      setSticker(null)
      setPicking(false)
      await load()
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const react = async (p: CrewPost, kind: ReactionKind, on: boolean) => {
    setPosts((ps) => (ps ?? []).map((x) => (x.id === p.id ? { ...x, reactions: on ? [...x.reactions, { userId: me ?? '', kind }] : x.reactions.filter((r) => !(r.userId === me && r.kind === kind)) } : x)))
    await community.reactCrewPost(p.id, kind, on).catch(() => void load())
  }

  const [removing, setRemoving] = useState<string | null>(null)
  const remove = async (p: CrewPost) => {
    setRemoving(null)
    setPosts((ps) => (ps ?? []).filter((x) => x.id !== p.id))
    await community.deleteCrewPost(p.id).catch(() => void load())
  }

  /** What an app line says. */
  const lineText = (p: CrewPost) => postLine(p, me, name)

  const crewMates = useMemo(() => [...people.entries()].filter(([id]) => id !== me), [people, me])
  const shown = (posts ?? []).filter((p) => !(BOOK_LINES.has(p.kind) && !bookShown()))

  return (
    <div className="space-y-4" data-testid="smack-board">
      <Card>
        <CardBody className="space-y-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, POST_MAX))}
            rows={2}
            placeholder="Say something to the crew"
            aria-label="Post to the smack board"
            className="w-full resize-none rounded-xl border border-line bg-panel px-3 py-2 text-sm"
            data-testid="smack-text"
          />
          {sticker && (
            <div className="flex items-center gap-2">
              <Sticker id={sticker} size={64} />
              <Button size="sm" variant="ghost" className="pointer-coarse:min-h-11" onClick={() => setSticker(null)}>
                Take it off
              </Button>
            </div>
          )}
          {picking && <StickerPicker onPick={(id) => (setSticker(id), setPicking(false))} />}
          <div className="flex flex-wrap items-center gap-2 pointer-coarse:[&_button]:min-h-11">
            <Button size="sm" variant="ghost" onClick={() => setPicking((p) => !p)} aria-pressed={picking} data-testid="smack-sticker">
              <Smile className="size-3.5" /> Sticker
            </Button>
            {crewMates.length > 0 && (
              <span className="inline-flex items-center gap-1">
                <AtSign className="size-3.5 text-ink-dim" />
                <Select
                  value=""
                  aria-label="Mention a crew-mate"
                  className="w-auto py-1 text-sm pointer-coarse:min-h-11"
                  onChange={(e) => {
                    const id = e.target.value
                    if (!id) return
                    setText((t) => `${t}${t && !t.endsWith(' ') ? ' ' : ''}@${people.get(id)} `.slice(0, POST_MAX))
                    setMentions((m) => [...new Set([...m, id])])
                  }}
                >
                  <option value="">Mention</option>
                  {crewMates.map(([id, n]) => (
                    <option key={id} value={id}>
                      {n}
                    </option>
                  ))}
                </Select>
              </span>
            )}
            <span className="ml-auto text-xs tabular-nums text-ink-faint">{POST_MAX - text.length}</span>
            <Button size="sm" variant="primary" disabled={busy || (!text.trim() && !sticker)} onClick={() => void send()} data-testid="smack-post">
              Post
            </Button>
          </div>
          {msg && <p className="text-sm text-bad">{msg}</p>}
        </CardBody>
      </Card>

      {error && <Empty title="Couldn’t load the smack board">{error}</Empty>}
      {posts && shown.length === 0 && <Empty title="Nothing said yet">Start it off.</Empty>}
      <ul className="space-y-3">
        {shown.map((p) => {
          if (p.kind === 'finish') {
            // a crew race finish: its own look, with the bike split the rider gave (never the race-day ride's numbers)
            const f = readRaceFinish(p.data)
            if (f)
              return (
                <li key={p.id} className="mx-auto max-w-md" data-testid="smack-finish">
                  <RaceFinishCard finish={f} who={p.author === me ? 'You' : p.name} />
                  <div className="mt-1 text-center text-xs text-ink-faint">{timeAgo(p.at, now)}</div>
                </li>
              )
          }
          if (p.kind !== 'post') {
            const t = lineText(p)
            if (!t) return null
            return (
              <li key={p.id} className="flex items-center justify-center gap-2 px-2 text-center text-xs text-ink-faint" data-testid="smack-line">
                <span className="h-px w-6 bg-line" aria-hidden />
                <span>{t}</span>
                <span aria-hidden>·</span>
                <span>{timeAgo(p.at, now)}</span>
                <span className="h-px w-6 bg-line" aria-hidden />
              </li>
            )
          }
          const mine = p.author === me
          const mentioned = p.mentions.map((id) => people.get(id)).filter((n): n is string => !!n)
          return (
            <li key={p.id} className={cn('group flex items-end gap-2', mine && 'flex-row-reverse')} data-testid="smack-post-row">
              <Head card={avatars.get(p.author) ?? null} seed={p.author} />
              <div className={cn('flex min-w-0 max-w-[80%] flex-col gap-1', mine && 'items-end')}>
                <div className={cn('flex items-baseline gap-2 px-1 text-xs', mine && 'flex-row-reverse')}>
                  <span className="font-semibold">{mine ? 'You' : <GoldName userId={p.author}>{p.name}</GoldName>}</span>
                  <span className="text-ink-faint">{timeAgo(p.at, now)}</span>
                </div>
                <div className={cn('space-y-2 rounded-2xl px-3 py-2', mine ? 'rounded-br-md bg-accent/15' : 'rounded-bl-md border border-line bg-panel')}>
                  {p.body && <Body text={p.body} mentioned={mentioned} />}
                  {p.sticker && (
                    <div className="motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:fade-in motion-safe:duration-300">
                      <Sticker id={p.sticker} size={96} />
                    </div>
                  )}
                  {p.picture && <PostPicture path={p.picture} />}
                </div>
                <div className={cn('flex flex-wrap items-center gap-1', mine && 'flex-row-reverse')}>
                  <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Reactions">
                    {REACTION_KINDS.map((k) => {
                      const these = p.reactions.filter((r) => r.kind === k)
                      const gave = these.some((r) => r.userId === me)
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() => void react(p, k, !gave)}
                          aria-pressed={gave}
                          title={REACTION_LABEL[k]}
                          aria-label={REACTION_LABEL[k]}
                          className={cn('flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs text-ink-dim hover:bg-panel-2 pointer-fine:min-h-0 pointer-fine:min-w-0 pointer-fine:px-1.5 pointer-fine:py-1', gave && 'bg-panel-3 text-ink')}
                        >
                          <ReactionIcon kind={k} className={cn('size-4 pointer-fine:size-3.5', gave && k !== 'hog' && 'text-accent')} />
                          {these.length > 0 && <span className="tabular-nums">{these.length}</span>}
                        </button>
                      )
                    })}
                  </div>
                  {/* faint until hovered with a mouse; on a touch screen, where nothing hovers, at full strength and full size */}
                  <div className="flex items-center pointer-fine:opacity-60 pointer-fine:transition-opacity pointer-fine:group-hover:opacity-100">
                  {(mine || owner) &&
                    (removing === p.id ? (
                      <span className="flex items-center gap-1 text-xs">
                        <button type="button" autoFocus className="min-h-11 rounded-lg px-3 py-1.5 font-semibold text-bad hover:bg-panel-2 pointer-fine:min-h-0 pointer-fine:px-2" onClick={() => void remove(p)} data-testid="confirm-remove-post">
                          {mine ? 'Delete' : 'Take it down'}
                        </button>
                        <button type="button" className="min-h-11 rounded-lg px-3 py-1.5 text-ink-dim hover:bg-panel-2 pointer-fine:min-h-0 pointer-fine:px-2" onClick={() => setRemoving(null)}>
                          Keep
                        </button>
                      </span>
                    ) : (
                      <button type="button" className="grid min-h-11 min-w-11 place-items-center rounded-lg text-ink-faint hover:text-bad pointer-fine:min-h-0 pointer-fine:min-w-0 pointer-fine:p-1" aria-label={mine ? 'Delete your post' : 'Take this post down'} title={mine ? 'Delete' : 'Take it down'} onClick={() => setRemoving(p.id)}>
                        <Trash2 className="size-4 pointer-fine:size-3.5" />
                      </button>
                    ))}
                  {!mine && (
                    <>
                      <button
                        type="button"
                        className="grid min-h-11 min-w-11 place-items-center rounded-lg text-ink-faint hover:text-bad pointer-fine:min-h-0 pointer-fine:min-w-0 pointer-fine:p-1"
                        aria-label="Report this post"
                        data-testid="report-post"
                        onClick={() => openReport({ kind: 'crew_post', id: p.id, rider: { userId: p.author, name: p.name } }, () => void load())}
                      >
                        <Flag className="size-4 pointer-fine:size-3.5" />
                      </button>
                      <SafetyMenu rider={{ userId: p.author, name: p.name }} onReported={() => void load()} onBlocked={() => void load()} className="pointer-coarse:size-11" />
                    </>
                  )}
                  </div>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
      {posts && posts.length >= PAGE && more && (
        <div className="text-center">
          <Button size="sm" variant="ghost" className="pointer-coarse:min-h-11" onClick={() => void older()}>
            Older posts
          </Button>
        </div>
      )}
    </div>
  )
}
