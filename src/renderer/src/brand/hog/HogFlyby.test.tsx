import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FIRST_PASS_S, NEXT_PASS_S } from '@core/mascot/hog'
import { STUNTS, stuntWeights, type HogContext } from '@core/mascot/stunts'
import { DEFAULT_OUTFIT, resolveLook } from '@core/wardrobe'
import { WARDROBE_ACCENT, wardrobeStore } from '../../wardrobe/store'
import { HogFlyby } from './HogFlyby'
import { HogRaceReadout } from './HogRaceReadout'

const ROAD = wardrobeStore.getState().look
/** The rider in the rickshaw, with Sir Loin waving from its cab, or back on their road bike. */
const rickshaw = (on: boolean) =>
  act(() => wardrobeStore.setState({ look: on ? resolveLook({ ...DEFAULT_OUTFIT, bike: 'bike.rickshaw' }, WARDROBE_ACCENT) : ROAD }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  wardrobeStore.setState({ look: ROAD })
})

/** A flat road, mid-route, riding steadily, wheel to wheel with him. */
const road: HogContext = { gradePct: 0, progress: 0.4, intensity: 0.8, gapM: 0 }

/** The hooks read `matchMedia`; happy-dom doesn't have one. */
const reduceMotion = (on: boolean) =>
  vi.stubGlobal('matchMedia', () => ({ matches: on, addEventListener: () => undefined, removeEventListener: () => undefined }))

describe('Sir Loin coming past on a route', () => {
  it('stays away for the first few minutes', () => {
    reduceMotion(false)
    render(<HogFlyby elapsedS={30} moving context={road} />)
    expect(screen.queryByTestId('hog-flyby')).toBeNull()
    expect(screen.queryByTestId('hog-flyby-line')).toBeNull()
  })

  it('rides past, with a line, once the ride has got far enough', () => {
    reduceMotion(false)
    const { rerender } = render(<HogFlyby elapsedS={0} moving context={road} />)
    rerender(<HogFlyby elapsedS={FIRST_PASS_S.max} moving context={road} />)
    expect(screen.getByTestId('hog-flyby')).not.toBeNull()
    expect(screen.getByTestId('hog-flyby-line').textContent).toMatch(/Sir Loin|hog/i)
  })

  it('never comes past while the rider is stopped', () => {
    reduceMotion(false)
    const { rerender } = render(<HogFlyby elapsedS={0} moving={false} context={road} />)
    rerender(<HogFlyby elapsedS={FIRST_PASS_S.max * 4} moving={false} context={road} />)
    expect(screen.queryByTestId('hog-flyby')).toBeNull()
  })

  it('does something the road has asked for, and draws that stunt', () => {
    reduceMotion(false)
    // a wall: he grinds up it, or gives up and has lunch beside it
    const wall: HogContext = { ...road, gradePct: 11 }
    const allowed = stuntWeights(wall).map(([st]) => st)
    const { rerender } = render(<HogFlyby elapsedS={0} moving context={wall} />)
    rerender(<HogFlyby elapsedS={FIRST_PASS_S.max} moving context={wall} />)
    const stunt = screen.getByTestId('hog-flyby').getAttribute('data-stunt')
    expect(allowed).toContain(stunt)
    // and the line he says belongs to it
    expect(STUNTS[stunt as keyof typeof STUNTS].lines).toContain(screen.getByTestId('hog-flyby-line').textContent)
  })

  it('rides past the roadside stunts the other way, because you overtake those', () => {
    reduceMotion(false)
    // a long way up the road: every option there is one he is stopped for
    const waiting: HogContext = { ...road, gapM: 400 }
    const { rerender } = render(<HogFlyby elapsedS={0} moving context={waiting} />)
    rerender(<HogFlyby elapsedS={FIRST_PASS_S.max} moving context={waiting} />)
    const el = screen.getByTestId('hog-flyby')
    expect(STUNTS[el.getAttribute('data-stunt') as keyof typeof STUNTS].kind).toBe('roadside')
    expect(el.getAttribute('style')).toContain('hog-verge')
  })

  it('keeps the line but drops the animation under Reduce Motion', () => {
    reduceMotion(true)
    const { rerender } = render(<HogFlyby elapsedS={0} moving context={road} />)
    rerender(<HogFlyby elapsedS={FIRST_PASS_S.max} moving context={road} />)
    expect(screen.queryByTestId('hog-flyby')).toBeNull()
    expect(screen.getByTestId('hog-flyby-line')).not.toBeNull()
  })
})


describe('one Sir Loin on screen: the rickshaw', () => {
  it('lets a pass go by unseen while he rides in the rickshaw’s cab, and he comes past at the next one once it’s off', () => {
    reduceMotion(false)
    rickshaw(true)
    const { rerender } = render(<HogFlyby elapsedS={0} moving context={road} />)
    rerender(<HogFlyby elapsedS={FIRST_PASS_S.max} moving context={road} />)
    expect(screen.queryByTestId('hog-flyby')).toBeNull()
    expect(screen.queryByTestId('hog-flyby-line')).toBeNull()

    // off again: not the pass he missed, but the next one, at its usual time
    rickshaw(false)
    rerender(<HogFlyby elapsedS={FIRST_PASS_S.max + 1} moving context={road} />)
    expect(screen.queryByTestId('hog-flyby')).toBeNull()
    rerender(<HogFlyby elapsedS={FIRST_PASS_S.max + NEXT_PASS_S.max} moving context={road} />)
    expect(screen.getByTestId('hog-flyby')).not.toBeNull()
    expect(screen.getByTestId('hog-flyby-line')).not.toBeNull()
  })

  it('takes him off the road mid-pass when the rickshaw goes on, the line too', () => {
    reduceMotion(false)
    const { rerender } = render(<HogFlyby elapsedS={0} moving context={road} />)
    rerender(<HogFlyby elapsedS={FIRST_PASS_S.max} moving context={road} />)
    expect(screen.getByTestId('hog-flyby')).not.toBeNull()
    rickshaw(true)
    expect(screen.queryByTestId('hog-flyby')).toBeNull()
    expect(screen.queryByTestId('hog-flyby-line')).toBeNull()
  })

  it('drops the race readout while he’s in the cab, and puts it back as soon as it’s off', () => {
    reduceMotion(false)
    render(<HogRaceReadout />)
    expect(screen.getByTestId('hog-race')).not.toBeNull()
    rickshaw(true)
    expect(screen.queryByTestId('hog-race')).toBeNull()
    rickshaw(false)
    expect(screen.getByTestId('hog-race')).not.toBeNull()
  })
})
