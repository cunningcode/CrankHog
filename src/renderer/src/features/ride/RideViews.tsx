import { useCallback, useEffect, useState } from 'react'
import { dialogOpen, isShortcut } from '../../app/hotkeys'
import { pulledPorkOnPage } from '../../brand/hog/pulled-pork-on-page'
import { RideAlongClock } from '../../coach/ride-along/GapReadout'
import { useRide } from '../../stores/ride'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { Segmented } from '../../ui/Segmented'
import { WatchDoor } from '../watch/HostSky'
import { JourneyMap } from '../journeys/JourneyMap'
import { PixelRoad } from '../pixel-road/PixelRoad'
import { ExpandedRide } from './ExpandedRide'
import { canExpand, expandableViews, VIEW_LABELS, type PanelView } from './ride-views'
import { usePanelView } from './use-panel-view'

/**
 * Keeps the rider's pick. On a ride with made-up 3D country (ride-views.ts `panelChoice`) 3D goes in `madeView` alone; the
 * Pixel Road or the flat map take `madeView` back off 3D and are kept as `view`, as everywhere.
 */
const chooser = (made: boolean) => (view: PanelView) => {
  const journeys = settingsStore.getState().journeys
  if (made && view === '3d') void patchSettings({ journeys: { ...journeys, madeView: '3d' } })
  else void patchSettings({ journeys: { ...journeys, view, ...(made ? { madeView: 'road' as const } : {}) } })
}

/** Whether the whole window is open, kept so the next ride can start the same way (Settings → Full-window view). */
const keepExpanded = (lastExpanded: boolean) => {
  const hud = settingsStore.getState().hud
  if (hud.cockpit.lastExpanded !== lastExpanded) void patchSettings({ hud: { ...hud, cockpit: { ...hud.cockpit, lastExpanded } } })
}

/**
 * The ride screen's panel: the 3D view and the Pixel Road on every ride, and
 * on a real road the map, one at a time behind tabs. The choice is kept for
 * the next ride. Each can be blown up to the whole window (F, or the expand
 * button): 3D always, the map where the real map is allowed, the Pixel Road during
 * a ride while it's open. A ride starts that way if the last one ended that
 * way, unless the rider would rather always start on the ride screen.
 */
export function RideViews() {
  const { views, shown, tiles, made } = usePanelView()
  const choose = chooser(made)
  const rideId = useRide((s) => s.rideId)
  const startIn = useSettings((s) => s.hud.cockpit.startIn)
  const lastExpanded = useSettings((s) => s.hud.cockpit.lastExpanded)
  const roadOpen = useSettings((s) => s.coach.rideAlong === 'open')
  const riding = useRide((s) => s.active && !s.saving && s.snapshot?.state !== 'finished')
  const roadReady = roadOpen && riding
  // the rider's own open or close this ride; until then, what the last ride ended in
  const [choice, setChoice] = useState<{ rideId: string | null; expanded: boolean } | null>(null)
  // the flat map's whole window is the real map: with it off, the panel stays as it is
  const expandable = canExpand(shown, views, { roadReady, tiles })
  const expanded = expandable && (choice && choice.rideId === rideId ? choice.expanded : startIn === 'last' && lastExpanded)
  const setExpanded = useCallback(
    (open: boolean) => {
      setChoice({ rideId, expanded: open })
      keepExpanded(open)
    },
    [rideId],
  )
  const close = useCallback(() => setExpanded(false), [setExpanded])

  // F opens the expanded view (the expanded view closes itself)
  useEffect(() => {
    if (!expandable || expanded) return
    const onKey = (e: KeyboardEvent) => {
      // not with a dialog up, nor while the pulled pork comes out: it would take the board's smoke with it
      if (!isShortcut(e) || (e.key !== 'f' && e.key !== 'F') || dialogOpen() || pulledPorkOnPage()) return
      e.preventDefault()
      setExpanded(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expandable, expanded, setExpanded])

  // no view to carry it: the door and the rider's shield still have their place all ride long
  if (shown === null) return <WatchDoor className="flex justify-end" compact />
  const switcher = views.length > 1 ? <Segmented ariaLabel="Ride view" value={shown} onChange={choose} options={views.map((v) => ({ value: v, ...VIEW_LABELS[v] }))} /> : null
  const expand = expandable ? () => setExpanded(true) : undefined
  if (shown === 'road' && !expanded) return <PixelRoad switcher={switcher} onExpand={expand} />
  return (
    <>
      {/* the coach keeps their place on the road while the map or 3D has the panel (the Pixel Road keeps it itself) */}
      {shown !== 'road' && <RideAlongClock />}
      {expanded ? (
        <ExpandedRide view={shown} views={expandableViews(views, { roadReady, tiles })} onView={choose} onClose={close} />
      ) : (
        shown !== 'road' && <JourneyMap view={shown} switcher={switcher} onExpand={expand} />
      )}
    </>
  )
}
