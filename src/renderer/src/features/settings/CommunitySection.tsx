import { useEffect, useState } from 'react'
import { Link, useSearch } from '@tanstack/react-router'
import { ExternalLink } from 'lucide-react'
import type { BlockedRider } from '@cloud/community'
import { hasBlockedWords } from '@core/community/filter'
import { HIDE_ENDS_M } from '@core/community/garmin-share'
import { agreedToTerms } from '@core/community/safety'
import { WORDS_REFUSED } from '@cloud/community'
import type { AppSettings } from '@shared/settings'
import type { SharePrefs } from '@core/community/share'
import { TERMS_URL } from '@core/support/contact'
import { DARE_CHOICES, DARE_MODE_LABELS, type DareMode } from '@core/hogbucks/tray'
import { community } from '../../community/client'
import { bookShown } from '../../community/crew-race'
import { dareModeHere, daresShown } from '../../hogbucks/dares-shown'
import { publishNow, refreshCommunity, useCommunity } from '../../community/runtime'
import { aiReady } from '../../coach/quips'
import { useCloud } from '../../cloud/runtime'
import { bridge } from '../../platform/bridge'
import { patchSettings, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Field, Input, Section, Select, Switch } from '../../ui/form'
import { RacePredictions } from '../community/RacePredictions'
import { RideTextsSection } from './RideTextsSection'
import { YourCloudSection } from '../hogbucks/YourCloud'
import { RiderFace } from '../community/shared'
import { SafetyDialogs } from '../community/safety'
import { BoardsOnMyRoad, NamesOnMyRoad } from '../hogbucks/Silly'
import { ContactEmail } from '../support/ContactEmail'

const OPTIONS: { key: keyof SharePrefs; label: string; hint: string }[] = [
  { key: 'details', label: 'The whole ride', hint: 'Friends can open a ride and see what you see in History: every number, the laps, time in zones and the power curve. Off: just the card in their feed.' },
  { key: 'charts', label: 'Charts', hint: 'Power, cadence, heart rate and speed through the ride, second by second.' },
  { key: 'heartRate', label: 'Heart rate', hint: 'Average and max, time in heart-rate zones, and the heart-rate chart.' },
  { key: 'ftpWeight', label: 'FTP and weight', hint: 'Your FTP and weight on your profile and on each ride, and the W/kg and intensity worked out from them. Off also takes you off the W/kg leaderboard.' },
  { key: 'notes', label: 'Notes and debrief', hint: 'Your effort rating, your notes, and the coach’s debrief.' },
]

const GARMIN_RIDES_HINT =
  'Everything Garmin Connect sends here (Settings, Connections), each with its page as you see it, under the switches above: rides in the feed like your CrankHog rides, and runs, swims and the rest on your profile (in the feed too with Every sport in Community on). Each is credited to Garmin and your device. They count in your profile’s totals, year, form and awards, and on friends’ leaderboards too (runs, swims and the rest only with Every sport in Community on). Off leaves Garmin out of everything friends see, and takes down what’s up, from every device; turned back on, the last five weeks go up again.'

const GARMIN_ROUTES_HINT =
  'The GPS track of your Garmin activities, drawn as an outline (in the feed and on each one’s page) on your friends’ own devices, never on a map service. Only friends see it: never crew-mates who aren’t friends, anyone watching you ride, your coach or Claude. Off takes the routes already shared down.'

const GARMIN_ENDS_HINT = `Leaves the first and last ${HIDE_ENDS_M} m off every route before it leaves this device, so a ride from your door doesn’t show where you live. A route under ${(HIDE_ENDS_M * 2) / 1000} km doesn’t go at all.`

const EVERY_SPORT_HINT =
  'Your runs, swims, gym sessions and the rest go in your friends’ feed, with kudos and comments, and on their leaderboards, beside your rides. Off, they stay on your profile alone, as before, and sessions you log yourself don’t go up at all.'

const SESSIONS_HINT =
  'Gym sessions you log on the Gym page, activities you type in, and runs, swims and others from FIT files: the sport, when, how long and how far, in the feed, on your profile and on friends’ leaderboards, under a plain name like “Strength training” or “Squash”. Never your title, notes, sets, effort or heart rate. The last five weeks go up; one your watch recorded too goes as Garmin’s instead. Off takes them down.'

const SYNCED_RIDES_HINT =
  'Rides you do outside CrankHog, outdoors or in another app, that intervals.icu syncs here (Settings, Connections). Their time, distance and climbing count on friends’ boards, in challenges and duels, in your crew’s race hours and in your year in review, and each is listed on your profile’s Activities tab unless you turn that off under Your profile. Never a map, power, heart rate or the ride’s own name, and they don’t go in the feed. Off takes the ones already shared down.'

const LIST_SYNCED_HINT =
  'Rides intervals.icu or Garmin Connect brought in that went up as totals only, each listed on your profile’s Activities tab: when it was, its time, distance and climbing, under its kind of ride (“Gravel ride”). Off, they still count on boards and in crew hours, but aren’t listed.'

const LIST_OLDER_HINT =
  'Your rides from 5 to 13 weeks before you made your account, which went up as totals only, listed the same way. Off, they still count in your crew’s race hours, but aren’t listed.'

/** The riders you blocked, each with Unblock. */
function BlockedRiders() {
  const [blocked, setBlocked] = useState<BlockedRider[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    community
      .blocks()
      .then((b) => live && setBlocked(b))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
  }, [])
  const unblock = async (r: BlockedRider) => {
    setBusy(r.userId)
    try {
      await community.unblock(r.userId)
      setBlocked((b) => (b ?? []).filter((x) => x.userId !== r.userId))
      await refreshCommunity()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  if (error) return <div className="pt-2 text-sm text-bad">{error}</div>
  if (!blocked) return <div className="pt-2 text-sm text-ink-faint">Loading…</div>
  if (blocked.length === 0) return <div className="pt-2 text-sm text-ink-dim">Nobody. Block a rider from the menu by their name in Community.</div>
  return (
    <ul className="divide-y divide-line" data-testid="blocked-riders">
      {blocked.map((r) => (
        <li key={r.userId} className="flex items-center gap-3 py-2">
          <RiderFace rider={r} size="sm" />
          <span className="min-w-0 flex-1 truncate text-sm">{r.name}</span>
          <Button size="sm" variant="ghost" disabled={busy === r.userId} onClick={() => void unblock(r)}>
            Unblock
          </Button>
        </li>
      ))}
    </ul>
  )
}

/** Blocked riders, the terms, and how to report something. */
function SafetySection() {
  const signedIn = useCloud((s) => s.status.signedIn)
  const agreed = useSettings((s) => agreedToTerms(s.community))
  return (
    <Section title="Blocking and reporting" description="Report a ride, comment or rider from the menu by it in Community. It disappears for you at once, and the developer acts on every report within 24 hours.">
      <Field label="Blocked riders" hint="They can’t see your rides or comments, or find or add you. Unblocking doesn’t make you friends again.">
        {signedIn ? <BlockedRiders /> : <div className="pt-2 text-sm text-ink-dim">Sign in to see them.</div>}
      </Field>
      {/* billboards friends bought for your road in the Hogbucks shop: report or take each down */}
      {signedIn && <BoardsOnMyRoad />}
      {signedIn && <NamesOnMyRoad />}
      <SafetyDialogs />
      <Field label="Community terms" hint={agreed ? 'You agreed to these.' : 'You’ll be asked to agree when you open Community.'}>
        <button type="button" className="inline-flex items-center gap-1 pt-2 text-sm text-accent underline underline-offset-2" onClick={() => void bridge().invoke('files.openUrl', { url: TERMS_URL })}>
          Read the terms <ExternalLink className="size-3.5" />
        </button>
      </Field>
      <Field label="Contact" hint="For a report, a question, or anything else.">
        <div className="pt-2 text-sm">
          <ContactEmail subject="CrankHog Community" />
        </div>
      </Field>
    </Section>
  )
}

/** Saves a Community setting and puts it in front of friends; `say` hears how that went, `done` is what it says after. */
type SaveCommunity = (patch: Partial<AppSettings['community']>, say?: (msg: string | null) => void, done?: string) => Promise<void>

/** Your profile page: what's on it, your status line, your race, and the coach's shout-outs. */
function ProfileSection({ save, signedIn }: { save: SaveCommunity; signedIn: boolean }) {
  const prefs = useSettings((s) => s.community)
  const me = useCommunity((s) => s.profile?.userId ?? null)
  const [status, setStatus] = useState(prefs.status ?? '')
  const [statusMsg, setStatusMsg] = useState<{ text: string; bad: boolean } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const saveProfile = (patch: Partial<AppSettings['community']>) => save(patch, setMsg, 'Your friends see your profile this way now.')
  const [ai, setAi] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    void aiReady()
      .then((r) => live && setAi(r))
      .catch(() => live && setAi(false))
    return () => {
      live = false
    }
  }, [])
  const saveStatus = async () => {
    const v = status.trim()
    if (v && hasBlockedWords(v)) return setStatusMsg({ text: WORDS_REFUSED, bad: true })
    setStatusMsg(null)
    // said beside the status line, not in Sharing with friends above
    await save({ status: v || null }, (m) => setStatusMsg(m ? { text: m, bad: false } : null), v ? 'Your friends see your new status now.' : 'Your status line is gone for your friends too.')
  }
  return (
    <Section
      title="Your profile"
      description={
        <>
          What friends see when they open your profile: your awards, lifetime totals, a year of training, your power curve, form, training levels and the journeys you’ve ridden, worked out on this device from your whole History.
          {signedIn && me && (
            <>
              {' '}
              <Link to="/you" className="text-accent underline underline-offset-2">
                See your profile
              </Link>
              .
            </>
          )}
        </>
      }
    >
      <Field label="Show my awards and totals" hint="Off: friends see your name, photo and status, and your rides in the feed, but not your profile card. The power curve goes only with “The whole ride” on.">
        <Switch checked={prefs.awards} onChange={(v) => void saveProfile({ awards: v })} label={prefs.awards ? 'On' : 'Off'} />
      </Field>
      <Field label="My next race" hint="Your next A race (or the nearest race) from the calendar, with a countdown, on your profile. Friends can send you a cheer for it, which waits on your Home screen.">
        <Switch checked={prefs.shareRace} disabled={!prefs.awards} onChange={(v) => void saveProfile({ shareRace: v })} label={prefs.shareRace ? 'On' : 'Off'} />
      </Field>
      {/* the profile's Activities tab: everything shared is listed; these two are the rides that went up as totals only */}
      <Field label="List my rides from elsewhere" hint={prefs.awards ? LIST_SYNCED_HINT : 'Needs Show my awards and totals on.'}>
        <Switch
          checked={prefs.activityList.synced}
          disabled={!prefs.awards}
          onChange={(v) => void saveProfile({ activityList: { ...prefs.activityList, synced: v } })}
          label={prefs.activityList.synced ? 'On' : 'Off'}
        />
      </Field>
      <Field label="List my older rides" hint={prefs.awards ? LIST_OLDER_HINT : 'Needs Show my awards and totals on.'}>
        <Switch
          checked={prefs.activityList.older}
          disabled={!prefs.awards}
          onChange={(v) => void saveProfile({ activityList: { ...prefs.activityList, older: v } })}
          label={prefs.activityList.older ? 'On' : 'Off'}
        />
      </Field>
      <Field label="Status line" hint="A few words under your name: what you’re training for, or why you’re quiet.">
        <div className="flex max-w-md gap-2 pt-1">
          <Input value={status} onChange={(e) => setStatus(e.target.value.slice(0, 80))} onKeyDown={(e) => e.key === 'Enter' && void saveStatus()} placeholder="Building for Leadville" aria-label="Status line" />
          <Button size="md" variant="secondary" disabled={(prefs.status ?? '') === status.trim()} onClick={() => void saveStatus()}>
            Save
          </Button>
        </div>
        {statusMsg && (
          <div className={statusMsg.bad ? 'pt-1 text-xs text-bad' : 'pt-1 text-xs text-ink-dim'} role={statusMsg.bad ? 'alert' : 'status'}>
            {statusMsg.text}
          </div>
        )}
      </Field>
      <Field
        label="Coach shout-outs"
        hint={
          ai === false
            ? 'Needs AI set up in Settings → Coach. Then, when you set a best, your coach writes a line about it and friends see it on the ride.'
            : 'When you set a best (a power best, a new FTP, an award), your coach writes a line about it, in their own voice, and friends see it on the ride.'
        }
      >
        <Switch checked={prefs.shoutouts} onChange={(v) => void saveProfile({ shoutouts: v })} label={prefs.shoutouts ? 'On' : 'Off'} />
      </Field>
      <Field label="Waves" hint="While you ride, friends can wave at you from your profile or their Friends list, and a note pops up with a wave back. Off, waves don’t show on any of your devices.">
        <Switch checked={prefs.waves} onChange={(v) => void patchSettings({ community: { waves: v } })} label={prefs.waves ? 'On' : 'Off'} />
      </Field>
      <Field label="Show when you’re on CrankHog" hint="Friends see “On CrankHog” while you’re using the app, then how long ago you were (“Active 2 h ago”), for up to a week. Off, they see neither, from any of your devices. “Riding now” is separate: it shows while you ride when Share my rides with friends is on.">
        <Switch checked={prefs.showActive} onChange={(v) => void patchSettings({ community: { showActive: v } })} label={prefs.showActive ? 'On' : 'Off'} />
      </Field>
      <Field
        label="Let riders find you by name"
        hint="Anyone signed in to CrankHog can search for your name under Community → Friends, see your name and photo (nothing else), and ask to be your friend. Off, only your friends and crew-mates find you that way; anyone can still add you by your email or friend code."
      >
        <Switch
          checked={prefs.findable}
          onChange={(v) => void save({ findable: v }, setMsg, v ? 'Riders can find you by name now.' : 'Only your friends and crew-mates can find you by name now.')}
          label={prefs.findable ? 'On' : 'Off'}
        />
      </Field>
      <Field label="The wire" hint={`The latest from your crew running across the top of a crew’s page: ${bookShown() ? 'bets, ' : ''}results, posts and lines on the move. Hidden there, it comes back here.`}>
        <Switch checked={prefs.wire} onChange={(v) => void patchSettings({ community: { wire: v } })} label={prefs.wire ? 'On' : 'Off'} />
      </Field>
      {msg && (
        <div className="py-2 text-sm text-ink-dim" role="status">
          {msg}
        </div>
      )}
    </Section>
  )
}

/** Ride with friends (core/community/ride-with-friends.ts): on, with watts, unless the rider says not. */
function RideWithFriendsSection() {
  const prefs = useSettings((s) => s.community)
  const r = prefs.rideWithFriends
  const set = (patch: Partial<typeof r>) => void patchSettings({ community: { rideWithFriends: { ...r, ...patch } } })
  return (
    <Section
      title="Ride with friends"
      description="Friends riding at the same time as you show up beside you on the Pixel Road and in 3D, as their own avatars, with their name and watts over their heads, and you beside them, whatever each of you is riding. Only friends, only while you’re both riding, and only if you’re showing up for them too. Untick Ride with friends on the Ride page to ride one alone."
    >
      <Field label="Ride with friends" hint={prefs.shareRides ? 'Off: friends never see you riding beside them, and you don’t see them, from any of your devices.' : 'Needs Share my rides with friends on.'}>
        <Switch checked={r.on && prefs.shareRides} disabled={!prefs.shareRides} onChange={(v) => set({ on: v })} label={r.on && prefs.shareRides ? 'On' : 'Off'} />
      </Field>
      <Field label="Show my watts" hint={prefs.watch.power ? 'Your watts over your head. Off: just your name.' : 'Off while Power and cadence is off under Watching you ride: your power stays with you.'}>
        <Switch checked={r.watts && prefs.watch.power} disabled={!r.on || !prefs.shareRides || !prefs.watch.power} onChange={(v) => set({ watts: v })} label={r.watts && prefs.watch.power ? 'On' : 'Off'} />
      </Field>
    </Section>
  )
}

/** What each "Watching you ride" switch leaves out (core/community/watch.ts WatchPrefs). */
const WATCH_OPTIONS: { key: 'power' | 'heartRate' | 'workout' | 'place' | 'cheers'; label: string; hint: string }[] = [
  { key: 'power', label: 'Power and cadence', hint: 'Off: they see your speed, distance and time.' },
  { key: 'heartRate', label: 'Heart rate', hint: 'Your heart rate as you ride.' },
  { key: 'workout', label: 'Your workout', hint: 'Its steps, the one you’re on and its target, and how far through you are.' },
  { key: 'place', label: 'Where you are on a journey', hint: 'Lets them watch in 3D on the journey you’re riding. Never a route you imported, which can start at your door.' },
  { key: 'cheers', label: 'Cheers and emotes', hint: 'What friends say pops up over their cloud, and their emotes fall out of it. Off, they can still watch.' },
]

/** Friends watching a ride live (core/community/watch.ts): on, and everything shown, unless the rider says not. */
function WatchingSection() {
  const prefs = useSettings((s) => s.community)
  const watch = prefs.watch
  const set = (patch: Partial<typeof watch>) => void patchSettings({ community: { watch: { ...watch, ...patch } } })
  return (
    <Section
      title="Watching you ride"
      description="While you ride, friends can watch live from your profile or their Friends list. They sit on clouds in your sky, on the Pixel Road, the map and in 3D, and can cheer you on and send gifts and pranks for Hogbucks. Wave to greet them. Point at a cloud to high five them or boot them off it; the eye in the corner of the full-window view closes a ride to anyone new. Only friends, and only while you ride."
    >
      <Field label="Let friends watch me ride" hint={prefs.shareRides ? 'Off: nobody can watch your rides, from any of your devices.' : 'Needs Share my rides with friends on.'}>
        <Switch checked={watch.on && prefs.shareRides} disabled={!prefs.shareRides} onChange={(v) => set({ on: v })} label={watch.on && prefs.shareRides ? 'On' : 'Off'} />
      </Field>
      {WATCH_OPTIONS.map((o) => {
        // heart rate goes only when rides share it too
        const held = o.key === 'heartRate' && !prefs.share.heartRate
        const on = watch[o.key] && !held
        const hint = held ? 'Off while Heart rate is off under Sharing with friends.' : o.key === 'workout' && !prefs.share.ftpWeight ? `${o.hint} Only its shape, with no watts, while FTP and weight is off above.` : o.hint
        return (
          <Field key={o.key} label={o.label} hint={hint}>
            <Switch checked={on} disabled={!watch.on || !prefs.shareRides || held} onChange={(v) => set({ [o.key]: v })} label={on ? 'On' : 'Off'} />
          </Field>
        )
      })}
      <WatchersFields off={!watch.on || !prefs.shareRides} />
    </Section>
  )
}

const ANYTHING = 'Gifts, pranks, dares, boars and tailwinds, after a friend’s first 20 seconds. Your shield is a switch beside the start button and all through the ride (or hold W): on, nothing that changes your resistance lands. It starts off for every ride. Dares hold off by themselves in FTP tests, with your heart rate over 95 % of max, in steps over 120 % of FTP and for five minutes after a safety check.'
const DARE_HINTS: Record<DareMode, string> = {
  off: `Friends can watch and cheer, but can’t send you gifts${daresShown() ? ', pranks or dares' : ' or pranks'}.`,
  pranks: 'Friends watching can send gifts and pranks for Hogbucks: a water bottle, tips, confetti, a cowbell, fog, a mustache and more. Nothing that changes your resistance, on any ride.',
  wave: ANYTHING,
  anytime: ANYTHING,
}

/** Friends who come to watch (core/hogbucks): what they may send, waving back, and the coach saying who came. */
function WatchersFields({ off }: { off: boolean }) {
  const w = useSettings((s) => s.community.watchers)
  const set = (patch: Partial<typeof w>) => void patchSettings({ community: { watchers: { ...w, ...patch } } })
  const mode = dareModeHere(w.dares)
  return (
    <>
      <Field label="What friends can send" hint={DARE_HINTS[mode]}>
        <Select value={mode === 'wave' ? 'anytime' : mode} disabled={off} onChange={(e) => set({ dares: e.target.value as DareMode })} aria-label="What friends can send" data-testid="watchers-dares">
          {DARE_CHOICES.filter((m) => dareModeHere(m) === m).map((m) => (
            <option key={m} value={m}>
              {DARE_MODE_LABELS[m]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Hands-free wave" hint="Spin up 15 rpm over your last ten seconds and hold it for two, and your rider waves at everyone who’s just come. W or the Wave button works too.">
        <Switch checked={w.handsFreeWave} disabled={off} onChange={(v) => set({ handsFreeWave: v })} label={w.handsFreeWave ? 'On' : 'Off'} />
      </Field>
      <Field label="Wave by coasting" hint="Stop pedalling for a second and a half to wave. Off by default: ERG sags your cadence, and Road mode coasts on its own.">
        <Switch checked={w.coastWave} disabled={off} onChange={(v) => set({ coastWave: v })} label={w.coastWave ? 'On' : 'Off'} />
      </Field>
      <Field label="Auto-wave" hint="Greets everyone who comes to watch for you, with no wave needed.">
        <Switch checked={w.autoWave} disabled={off} onChange={(v) => set({ autoWave: v })} label={w.autoWave ? 'On' : 'Off'} />
      </Field>
      <Field label="Coach announces arrivals" hint="Your coach says who’s come to watch. A soft chime plays either way, with the beeps.">
        <Switch checked={w.announce} disabled={off} onChange={(v) => set({ announce: v })} label={w.announce ? 'On' : 'Off'} />
      </Field>
      {daresShown() && (
        <Field label="Dare budget" hint="The most forced effort dares can give you in any ten minutes. One dare runs at a time, with up to three waiting.">
          <Select value={String(w.dareBudgetS)} disabled={off || w.dares === 'off' || w.dares === 'pranks'} onChange={(e) => set({ dareBudgetS: Number(e.target.value) })} aria-label="Dare budget" data-testid="watchers-budget">
            {[0, 30, 60, 90, 120, 150, 180].map((sec) => (
              <option key={sec} value={sec}>
                {sec === 0 ? 'None' : sec % 60 === 0 ? `${sec / 60} min` : `${Math.floor(sec / 60) ? `${Math.floor(sec / 60)} min ` : ''}${sec % 60} s`}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </>
  )
}

/** What friends get of your rides (everything starts on), your race predictions, and blocking and reporting. */
export function CommunitySection() {
  const signedIn = useCloud((s) => s.status.signedIn)
  // a crew race's pacing plan links here with Race predictions open
  // and WHOOP's morning text links here for the number, at Alerts when friends ride
  const { predictions, alerts } = useSearch({ from: '/settings' })
  const prefs = useSettings((s) => s.community)
  const agreed = agreedToTerms(prefs)
  const [msg, setMsg] = useState<string | null>(null)

  const save: SaveCommunity = async (patch, say = setMsg, done = 'Your friends see your rides this way now.') => {
    await patchSettings({ community: { ...prefs, ...patch } })
    if (!signedIn) return
    say('Updating what your friends see…')
    try {
      await publishNow()
      say(done)
    } catch {
      say('Saved. Your friends see the change after the next sync.')
    }
  }

  return (
    <>
      <Section
        title="Sharing with friends"
        description="What your friends see of your rides on the Community page. Only friends, and never simulated rides; where you rode only from Garmin, as Show my routes to friends says. Rides from the last five weeks go up; your rides from 5 to 13 weeks back that you did before you made your account go up too, as totals only (time, distance and climbing), so your hours count in a crew race from the start, and they’re listed on your profile’s Activities tab unless you turn that off under Your profile. Rides already shared stay shared after that. Changes reach your rides already shared within a minute."
      >
        <Field
          label="Share my rides with friends"
          hint={
            agreed || prefs.shareRides
              ? 'Off: friends don’t see your rides at all, and you drop off their time, distance and challenge boards.'
              : 'Agree to the Community terms on the Community page first.'
          }
        >
          {/* off any time; back on only once the rider has agreed to the terms */}
          <Switch checked={prefs.shareRides} disabled={!agreed && !prefs.shareRides} onChange={(v) => void save({ shareRides: v, sharingPaused: false })} label={prefs.shareRides ? 'On' : 'Off'} />
        </Field>
        {OPTIONS.map((o) => (
          <Field key={o.key} label={o.label} hint={o.hint}>
            <Switch
              checked={prefs.share[o.key]}
              disabled={!prefs.shareRides}
              onChange={(v) => void save({ share: { ...prefs.share, [o.key]: v } })}
              label={prefs.share[o.key] ? 'On' : 'Off'}
            />
          </Field>
        ))}
        <Field label="Rides from intervals.icu" hint={SYNCED_RIDES_HINT}>
          <Switch
            checked={prefs.shareSyncedRides}
            disabled={!prefs.shareRides}
            onChange={(v) => void save({ shareSyncedRides: v })}
            label={prefs.shareSyncedRides ? 'On' : 'Off'}
          />
        </Field>
        {/* `shareGarminRides` keeps its name: it covers every Garmin activity now */}
        <Field label="Activities from Garmin" hint={GARMIN_RIDES_HINT}>
          <Switch
            checked={prefs.shareGarminRides}
            disabled={!prefs.shareRides}
            onChange={(v) => void save({ shareGarminRides: v })}
            label={prefs.shareGarminRides ? 'On' : 'Off'}
          />
        </Field>
        <Field label="Every sport in Community" hint={EVERY_SPORT_HINT}>
          <Switch
            checked={prefs.everySport}
            disabled={!agreed || !prefs.shareRides}
            onChange={(v) => void save({ everySport: v })}
            label={prefs.everySport ? 'On' : 'Off'}
          />
        </Field>
        <Field label="Sessions I log myself" hint={SESSIONS_HINT}>
          <Switch
            checked={prefs.everySport && prefs.shareSessions}
            disabled={!agreed || !prefs.shareRides || !prefs.everySport}
            onChange={(v) => void save({ shareSessions: v })}
            label={prefs.shareSessions ? 'On' : 'Off'}
          />
        </Field>
        <Field label="Show my routes to friends" hint={GARMIN_ROUTES_HINT}>
          <Switch
            checked={prefs.garminShare.routes}
            disabled={!prefs.shareRides || !prefs.shareGarminRides}
            onChange={(v) => void save({ garminShare: { ...prefs.garminShare, routes: v } })}
            label={prefs.garminShare.routes ? 'On' : 'Off'}
          />
        </Field>
        <Field label="Hide where I start and finish" hint={GARMIN_ENDS_HINT}>
          <Switch
            checked={prefs.garminShare.hideEnds}
            disabled={!prefs.shareRides || !prefs.shareGarminRides || !prefs.garminShare.routes}
            onChange={(v) => void save({ garminShare: { ...prefs.garminShare, hideEnds: v } })}
            label={prefs.garminShare.hideEnds ? 'On' : 'Off'}
          />
        </Field>
        {msg && (
          <div className="py-2 text-sm text-ink-dim" role="status">
            {msg}
          </div>
        )}
      </Section>
      <RideWithFriendsSection />
      <RideTextsSection startHere={alerts === 'open'} />
      <WatchingSection />
      {signedIn && <YourCloudSection />}
      <ProfileSection save={save} signedIn={signedIn} />
      {signedIn && <RacePredictions startOpen={predictions === 'open'} />}
      <SafetySection />
    </>
  )
}
