// Everything the secret mode puts over the app: the ticker, the live rail (feed, runner, chat), bouncing talking
// heads, the cast popping in from the edges, caption bombs, sticker rain, aura on every click, the odd barrel roll,
// the pop quiz, and the entrance and way out. None of it takes a click meant for the app except the rail and the
// quiz; on the bike it calms down (no speech over the coach, no rolls, nothing big over the numbers), and under
// Reduce Motion nothing moves on its own.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { CAPTIONS, CHAT_LINES, CHAT_NAMES, CLICK_AURA, ENTER_LINES, EXIT_LINES, LIVE_VIEWERS, STICKERS, TICKER, YAPS, pick } from '@core/rot/pools'
import { useReducedMotion } from '../ui/use-reduced-motion'
import { useRide } from '../stores/ride'
import { useSettings } from '../stores/settings'
import { CAST_ART, FRAME_MOG, FRAT_LORD, MOGGER, randomCast, type CastArt, type TalkingHead } from './art'
import { addAura, useAura } from './aura'
import { Quiz } from './Quiz'
import { Runner } from './Runner'
import * as sfx from './sfx'
import { dropFrame, nextFrame } from '../features/journeys/next-frame'

export type Phase = 'enter' | 'on' | 'exit'

const FRAT_YAPS = ['Bro, I don\'t even lift. I just exist.', 'Frame check. You failed.', 'Shoulders this wide come from Zone 2.', 'ASU does not lose.', 'Type my name and the brainrot ends. You\'re welcome.']
const PALETTE = ['#fffb00', '#00ffea', '#ff2bd6', '#9dff00', '#ff7b00', '#ffffff', '#ff2a2a']

/** Runs `fn` again and again, a random time apart. */
function useEvery(fn: () => void, lo: number, hi: number, on = true): void {
  const ref = useRef(fn)
  useEffect(() => {
    ref.current = fn
  })
  useEffect(() => {
    if (!on) return
    let t: ReturnType<typeof setTimeout>
    const next = () => {
      t = setTimeout(() => {
        ref.current()
        next()
      }, lo + Math.random() * (hi - lo))
    }
    next()
    return () => clearTimeout(t)
  }, [lo, hi, on])
}

let nextId = 1
const uid = () => nextId++

export function RotLayer({ phase }: { phase: Phase }) {
  const riding = useRide((s) => s.active)
  const still = useReducedMotion()
  const volume = useSettings((s) => s.coach.volume)
  const voice = useSettings((s) => s.coach.voice)
  const [entering, setEntering] = useState(phase === 'enter')
  useEffect(() => sfx.setLevel(volume), [volume])
  useEffect(() => {
    if (!entering) return
    const t = setTimeout(() => setEntering(false), 2600)
    return () => clearTimeout(t)
  }, [entering])
  // speech only off the bike, so the coach is never talked over
  const talk = voice && !riding
  const staged = entering || phase === 'exit'
  return (
    <div className="rot-layer" data-rot-skip>
      <Ticker still={still} />
      <Rail still={still} riding={riding} />
      {!staged && (
        <>
          <Bouncers still={still} riding={riding} talk={talk} />
          <Popins riding={riding} talk={talk} still={still} />
          <Bombs riding={riding} still={still} />
          {!riding && !still && <Rain />}
          <ClickAura />
          {!riding && !still && <Chaos />}
          <Quiz riding={riding} />
        </>
      )}
      {entering && phase !== 'exit' && <Entrance still={still} />}
      {phase === 'exit' && <WayOut still={still} />}
    </div>
  )
}

function shuffled<T>(list: readonly T[]): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}

function Ticker({ still }: { still: boolean }) {
  const [text] = useState(() => shuffled(TICKER).join('     ✦     '))
  return (
    <div className="rot-ticker" aria-hidden>
      <div className={still ? '' : 'rot-run'} style={{ animationDuration: `${Math.round(text.length * 0.11)}s` }}>
        <span>{text}</span>
        <span>{text}</span>
      </div>
    </div>
  )
}

function Rail({ still, riding }: { still: boolean; riding: boolean }) {
  const aura = useAura()
  const [viewers, setViewers] = useState(6767)
  const [phonk, setPhonk] = useState(false)
  useEvery(() => setViewers((v) => (Math.random() < 0.06 ? pick(LIVE_VIEWERS) : Math.max(1, Math.round(v * (0.92 + Math.random() * 0.2))))), 1800, 3600)
  useEffect(() => {
    sfx.phonk(phonk)
    return () => sfx.phonk(false)
  }, [phonk])
  return (
    <aside className="rot-rail" aria-label="Live">
      <div className="rot-live">
        <b>● LIVE</b> {viewers.toLocaleString()} watching
      </div>
      <div className="rot-aura-total">
        AURA <b>{aura.toLocaleString()}</b>
      </div>
      <button type="button" className="rot-btn" onClick={() => setPhonk((p) => !p)}>
        {phonk ? '🔊 phonk: ON' : '🔇 phonk: off'}
      </button>
      <Feed still={still} />
      <Runner still={still || riding} />
      <Chat />
      <div className="rot-hint">only the ASU frat lord can save you now</div>
    </aside>
  )
}

function Feed({ still }: { still: boolean }) {
  const [cards] = useState(() => shuffled(CAST_ART).slice(0, 24).map((c) => ({ c, likes: `${(Math.random() * 99 + 1).toFixed(1)}K`, yaps: Math.floor(Math.random() * 6767) })))
  const list = (dup: boolean) =>
    cards.map(({ c, likes, yaps }) => (
      <button key={`${c.slug}${dup ? '-2' : ''}`} type="button" className="rot-card" aria-hidden={dup} tabIndex={dup ? -1 : 0} onClick={() => chant(c, true)}>
        <img src={c.src} alt="" loading="lazy" draggable={false} />
        <b>{c.name}</b>
        {c.chant && <i>“{c.chant}”</i>}
        <span>
          ❤️ {likes} · 💬 {yaps}
        </span>
      </button>
    ))
  return (
    <div className="rot-feed">
      <div className="rot-eyebrow">For You</div>
      <div className="rot-feed-window">
        <div className={still ? '' : 'rot-scroll'}>
          {list(false)}
          {!still && list(true)}
        </div>
      </div>
    </div>
  )
}

function chant(c: CastArt, talk: boolean): void {
  if (talk && c.chant) sfx.say(c.chant, c.lang === 'en' ? undefined : c.lang)
  else sfx.knock(2)
}

interface ChatMsg {
  id: number
  name: string
  text: string
  color: string
  tip?: string
}

function Chat() {
  const [msgs, setMsgs] = useState<ChatMsg[]>([])
  useEvery(
    () => {
      const tip = Math.random() < 0.05 ? `$${pick([6.7, 0.67, 67, 4.2, 69, 1])}` : undefined
      if (tip) sfx.cowbell()
      setMsgs((m) => [...m.slice(-30), { id: uid(), name: pick(CHAT_NAMES), text: pick(CHAT_LINES), color: pick(PALETTE), tip }])
    },
    350,
    1400,
  )
  return (
    <div className="rot-chat">
      <div className="rot-eyebrow">Live chat</div>
      <ol>
        {msgs.map((m) => (
          <li key={m.id} className={m.tip ? 'rot-tip' : undefined}>
            {m.tip && <em>💸 {m.tip} </em>}
            <b style={{ color: m.color }}>{m.name}</b> {m.text}
          </li>
        ))}
      </ol>
    </div>
  )
}

function Talking({ who, talking, size }: { who: TalkingHead | CastArt; talking: boolean; size: number }) {
  if ('jaw' in who) {
    return (
      <div className={talking ? 'rot-talk rot-talking' : 'rot-talk'} style={{ width: size, height: size }}>
        <img src={who.head} alt="" draggable={false} />
        <img className="rot-jaw" src={who.jaw} alt="" draggable={false} />
      </div>
    )
  }
  return <img className={talking ? 'rot-cast rot-talking' : 'rot-cast'} src={who.src} alt="" draggable={false} style={{ width: size, height: size }} />
}

interface Sprite {
  x: number
  y: number
  vx: number
  vy: number
  spin: number
  vs: number
}

function Bouncers({ still, riding, talk }: { still: boolean; riding: boolean; talk: boolean }) {
  const size = riding ? 72 : 124
  const [extra, setExtra] = useState<CastArt>(() => randomCast())
  const [mogger] = useState(() => pick(MOGGER))
  const cast: (TalkingHead | CastArt)[] = [mogger, FRAT_LORD, extra]
  const els = useRef<(HTMLDivElement | null)[]>([])
  const [yap, setYap] = useState<{ who: number; text: string } | null>(null)
  const [corner, setCorner] = useState<{ id: number; x: number; y: number } | null>(null)

  useEffect(() => {
    const W = () => window.innerWidth
    const H = () => window.innerHeight
    const sprites: Sprite[] = [0, 1, 2].map((i) => ({
      x: still ? [24, W() - size - (W() > 900 ? 200 : 24), 24][i]! : Math.random() * (W() - size),
      y: still ? [60, 60, H() - size - 60][i]! : Math.random() * (H() - size),
      vx: (Math.random() < 0.5 ? -1 : 1) * (110 + Math.random() * 90),
      vy: (Math.random() < 0.5 ? -1 : 1) * (90 + Math.random() * 80),
      spin: 0,
      vs: (Math.random() - 0.5) * 120,
    }))
    const place = () => sprites.forEach((s, i) => {
      const el = els.current[i]
      if (el) el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) rotate(${s.spin.toFixed(1)}deg)`
    })
    place()
    if (still) return
    let raf = 0
    let last = performance.now()
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const w = W() - size
      const h = H() - size - 30
      sprites.forEach((s, i) => {
        s.x += s.vx * dt
        s.y += s.vy * dt
        s.spin = Math.sin(now / 700 + i * 2) * s.vs * 0.25
        let hx = false
        let hy = false
        if (s.x < 0 || s.x > w) {
          s.x = Math.max(0, Math.min(w, s.x))
          s.vx = -s.vx
          hx = true
        }
        if (s.y < 0 || s.y > h) {
          s.y = Math.max(0, Math.min(h, s.y))
          s.vy = -s.vy
          hy = true
        }
        const nearX = s.x < 20 || s.x > w - 20
        const nearY = s.y < 20 || s.y > h - 20
        if ((hx && nearY) || (hy && nearX)) {
          sfx.horn()
          addAura(1000)
          setCorner({ id: uid(), x: s.x + size / 2, y: s.y + size / 2 })
        } else if ((hx || hy) && i === 2) {
          setExtra(randomCast())
        }
      })
      place()
      raf = nextFrame(loop)
    }
    raf = nextFrame(loop)
    return () => dropFrame(raf)
  }, [still, size])

  useEvery(
    () => {
      const who = Math.random() < 0.65 ? 0 : 1
      const text = who === 0 ? pick(YAPS) : pick(FRAT_YAPS)
      setYap({ who, text })
      if (talk) sfx.say(text)
      setTimeout(() => setYap((y) => (y?.text === text ? null : y)), Math.max(2200, text.length * 75))
    },
    9000,
    17000,
  )

  return (
    <>
      {cast.map((who, i) => (
        <div key={i} ref={(el) => void (els.current[i] = el)} className="rot-bouncer" style={{ width: size, height: size, opacity: riding ? 0.6 : 1 }}>
          <Talking who={who} talking={yap?.who === i} size={size} />
          {yap?.who === i && <div className="rot-bubble">{yap.text}</div>}
        </div>
      ))}
      {corner && (
        <div key={corner.id} className="rot-corner" style={{ left: corner.x, top: corner.y }}>
          CORNER HIT +1000 AURA
        </div>
      )}
    </>
  )
}

interface Pop {
  id: number
  c: CastArt
  side: 'left' | 'right' | 'bottom' | 'top'
  at: number
}

function Popins({ riding, talk, still }: { riding: boolean; talk: boolean; still: boolean }) {
  const [pops, setPops] = useState<Pop[]>([])
  useEvery(
    () => {
      const p: Pop = { id: uid(), c: randomCast(), side: pick(['left', 'right', 'bottom', 'top'] as const), at: 12 + Math.random() * 70 }
      setPops((all) => [...all.slice(-3), p])
      chant(p.c, talk)
      setTimeout(() => setPops((all) => all.filter((x) => x.id !== p.id)), 3600)
    },
    riding ? 15000 : 5000,
    riding ? 30000 : 11000,
  )
  return (
    <>
      {pops.map((p) => {
        const style: CSSProperties = p.side === 'left' || p.side === 'right' ? { top: `${p.at}%`, [p.side]: 0 } : { left: `${p.at}%`, [p.side]: p.side === 'bottom' ? 30 : 0 }
        return (
          <div key={p.id} className={`rot-pop rot-pop-${p.side}${still ? ' rot-still' : ''}`} style={style}>
            <img src={p.c.src} alt="" draggable={false} />
            <div className="rot-bubble">
              <b>{p.c.name}</b>
              {p.c.chant && <span> {p.c.chant}</span>}
            </div>
          </div>
        )
      })}
    </>
  )
}

interface Bomb {
  id: number
  text: string
  x: number
  y: number
  r: number
  size: number
  color: string
}

function Bombs({ riding, still }: { riding: boolean; still: boolean }) {
  const [bombs, setBombs] = useState<Bomb[]>([])
  useEvery(
    () => {
      const text = Math.random() < 0.25 ? Array.from({ length: 3 }, () => pick(STICKERS)).join('') : pick(CAPTIONS)
      const b: Bomb = { id: uid(), text, x: 8 + Math.random() * 70, y: 10 + Math.random() * 70, r: (Math.random() - 0.5) * 30, size: riding ? 22 : 28 + Math.random() * 40, color: pick(PALETTE) }
      setBombs((all) => [...all.slice(-4), b])
      const roll = Math.random()
      if (roll < 0.15) sfx.boom()
      else if (roll < 0.3) sfx.hit()
      else if (roll < 0.34) sfx.toot()
      else if (roll < 0.38) sfx.pipe()
      else if (roll < 0.41) sfx.bong()
      setTimeout(() => setBombs((all) => all.filter((x) => x.id !== b.id)), 2300)
    },
    riding ? 10000 : 2600,
    riding ? 20000 : 6500,
  )
  return (
    <>
      {bombs.map((b) => (
        <div key={b.id} className={still ? 'rot-bomb rot-still' : 'rot-bomb'} style={{ left: `${b.x}%`, top: `${b.y}%`, fontSize: b.size, color: b.color, '--r': `${b.r}deg` } as CSSProperties}>
          {b.text}
        </div>
      ))}
    </>
  )
}

function Rain() {
  const [drops, setDrops] = useState<{ id: number; items: { x: number; d: number; delay: number; s: string; size: number }[] } | null>(null)
  useEvery(
    () => {
      const id = uid()
      setDrops({ id, items: Array.from({ length: 28 }, () => ({ x: Math.random() * 100, d: 2 + Math.random() * 2, delay: Math.random() * 1.2, s: pick(STICKERS), size: 22 + Math.random() * 30 })) })
      setTimeout(() => setDrops((d) => (d?.id === id ? null : d)), 5200)
    },
    25000,
    55000,
  )
  if (!drops) return null
  return (
    <div className="rot-rain" key={drops.id}>
      {drops.items.map((d, i) => (
        <span key={i} style={{ left: `${d.x}%`, animationDuration: `${d.d}s`, animationDelay: `${d.delay}s`, fontSize: d.size }}>
          {d.s}
        </span>
      ))}
    </div>
  )
}

function ClickAura() {
  const [pops, setPops] = useState<{ id: number; x: number; y: number; n: number }[]>([])
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const n = pick(CLICK_AURA)
      addAura(n)
      const p = { id: uid(), x: e.clientX, y: e.clientY, n }
      setPops((all) => [...all.slice(-6), p])
      if (Math.random() < 0.35) sfx.hit()
      setTimeout(() => setPops((all) => all.filter((x) => x.id !== p.id)), 1100)
    }
    document.addEventListener('pointerdown', onDown, { capture: true, passive: true })
    return () => document.removeEventListener('pointerdown', onDown, { capture: true })
  }, [])
  return (
    <>
      {pops.map((p) => (
        <div key={p.id} className={p.n >= 0 ? 'rot-click rot-plus' : 'rot-click rot-minus'} style={{ left: p.x, top: p.y }}>
          {p.n >= 0 ? '+' : '−'}
          {Math.abs(p.n).toLocaleString()} aura
        </div>
      ))}
    </>
  )
}

/** Now and then the whole app does something stupid for a second or two. Never on the bike. */
function Chaos() {
  useEvery(
    () => {
      const move = pick(['rot-roll', 'rot-shake', 'rot-flip', 'scroll', 'rot-roll', 'rot-shake'] as const)
      if (move === 'scroll') {
        const el = [...document.querySelectorAll<HTMLElement>('#root main .overflow-auto')].find((e) => e.scrollHeight > e.clientHeight + 200)
        if (!el) return
        const from = el.scrollTop
        el.scrollBy({ top: 700, behavior: 'smooth' })
        sfx.scratch()
        setTimeout(() => el.scrollTo({ top: from, behavior: 'smooth' }), 1300)
        return
      }
      const html = document.documentElement
      html.classList.add(move)
      if (move === 'rot-flip') sfx.pipe()
      else sfx.boom()
      setTimeout(() => html.classList.remove(move), move === 'rot-flip' ? 2600 : 1300)
    },
    45000,
    110000,
  )
  return null
}

function Entrance({ still }: { still: boolean }) {
  const [line] = useState(() => pick(ENTER_LINES))
  useEffect(() => {
    sfx.boom()
    const t = setTimeout(() => sfx.pipe(), 900)
    return () => clearTimeout(t)
  }, [])
  return (
    <div className={still ? 'rot-stage rot-still' : 'rot-stage'} role="status">
      <div className="rot-rays" />
      <img className="rot-frame" src={FRAME_MOG} alt="" draggable={false} />
      <div className="rot-stage-line">{line}</div>
      <div className="rot-stage-sub">💀💀💀 type responsibly 💀💀💀</div>
    </div>
  )
}

function WayOut({ still }: { still: boolean }) {
  const [line] = useState(() => pick(EXIT_LINES))
  useEffect(() => {
    sfx.hush()
    sfx.scratch()
    const t = setTimeout(() => sfx.horn(), 500)
    return () => clearTimeout(t)
  }, [])
  return (
    <div className={still ? 'rot-stage rot-asu rot-still' : 'rot-stage rot-asu'} role="status">
      <div className="rot-rays" />
      <div className="rot-frat">
        <Talking who={FRAT_LORD} talking size={260} />
      </div>
      <div className="rot-stage-line">{line}</div>
      <div className="rot-stage-sub">aura restored. something followed you out.</div>
    </div>
  )
}
