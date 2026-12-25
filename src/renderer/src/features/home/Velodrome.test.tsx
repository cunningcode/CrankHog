import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Velodrome } from './Velodrome'
import { coachBody, CoachTalk } from './infield-coach'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** The hooks read `matchMedia`; happy-dom doesn't have one. */
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }))

const hog = { id: 'sir-loin', label: 'Sir Loin', lapS: 8.5 }
const rider = { id: 'ride-1', label: 'Tuesday', lapS: 9 }

describe('cranking Sir Loin on the velodrome', () => {
  it('says whether a click on the track landed on him', () => {
    const onCrank = vi.fn()
    render(<Velodrome riders={[rider]} hog={hog} head={<circle />} onCrank={onCrank} />)
    fireEvent.click(screen.getByTestId('velodrome-hog'))
    expect(onCrank).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByTestId('velodrome-rider'))
    expect(onCrank).toHaveBeenLastCalledWith(false)
    fireEvent.click(screen.getByRole('img'))
    expect(onCrank).toHaveBeenLastCalledWith(false)
    expect(onCrank).toHaveBeenCalledTimes(3)
  })

  it('takes no clicks where he can’t be cranked', () => {
    const { container } = render(<Velodrome riders={[]} hog={hog} head={<circle />} />)
    // nothing to hear the click, and nothing to break
    fireEvent.click(screen.getByTestId('velodrome-hog'))
    expect(container.querySelector('svg')).toBeTruthy()
  })
})

describe('the coach on the infield', () => {
  it('stands on the track, and a click on them is never a crank', () => {
    const onCrank = vi.fn()
    const onClick = vi.fn()
    const talk = new CoachTalk(1, 0)
    render(<Velodrome riders={[]} hog={hog} head={<circle />} coach={{ talk, body: coachBody('drill-sergeant', { name: 'Drill Sergeant' }), onClick }} onCrank={onCrank} />)
    const coach = screen.getByTestId('velodrome-coach')
    fireEvent.click(coach)
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(onCrank).not.toHaveBeenCalled()
  })

  it('isn’t there with the coach turned off', () => {
    render(<Velodrome riders={[]} hog={hog} head={<circle />} />)
    expect(screen.queryByTestId('velodrome-coach')).toBeNull()
  })
})

describe('name tags over the heads', () => {
  it('shows each rider’s tag, and none over Sir Loin', () => {
    const riders = [
      { ...rider, tag: { name: 'You', value: '24 mi' } },
      { id: 'friend-jo', label: 'Jo', lapS: 10, friend: true, tag: { name: 'Jo', value: '41 mi' } },
    ]
    render(<Velodrome riders={riders} hog={hog} head={<circle />} />)
    const tags = screen.getAllByTestId('velodrome-tag')
    expect(tags.map((t) => t.textContent)).toEqual(['Jo · 41 mi', 'You · 24 mi'])
    expect(screen.getAllByTestId('velodrome-friend')).toHaveLength(1)
  })

  it('puts a coin before the Hogbucks, a crown on the week’s top one, and riders over Sir Loin', () => {
    const riders = [
      { ...rider, tag: { name: 'You', value: '87', coin: true } },
      { id: 'friend-jo', label: 'Jo', lapS: 10, friend: true, crown: true, tag: { name: 'Jo', value: '412', coin: true } },
      { id: 'friend-sam', label: 'Sam', lapS: 11, friend: true, tag: { name: 'Sam' } },
    ]
    const { container } = render(<Velodrome riders={riders} hog={hog} head={<circle />} />)
    const tags = screen.getAllByTestId('velodrome-tag')
    expect(tags.map((t) => t.textContent)).toEqual(['Sam', 'Jo412', 'You87'])
    expect(tags.map((t) => !!t.querySelector('[data-part="coin"]'))).toEqual([false, true, true])
    expect(screen.getAllByTestId('velodrome-crown')).toHaveLength(1)
    const drawn = [...container.querySelectorAll('[data-rider]')].map((el) => el.getAttribute('data-testid'))
    expect(drawn[0]).toBe('velodrome-hog')
  })

  it('keeps every tag just under its own face, with no line off to it', () => {
    const riders = Array.from({ length: 15 }, (_, i) => ({ id: `friend-${i}`, label: `F${i}`, lapS: 10, friend: true, tag: { name: `F${i}`, value: '10', coin: true } }))
    const { container } = render(<Velodrome riders={[{ ...rider, tag: { name: 'You' } }, ...riders]} hog={hog} head={<circle />} />)
    expect(container.querySelector('line[data-tag-line]')).toBeNull()
    const spot = (el: Element | null) => (el?.getAttribute('transform') ?? '').match(/translate\(([-\d.]+) ([-\d.]+)\)/)!.slice(1).map(Number)
    for (const tag of container.querySelectorAll('[data-tag]')) {
      const i = Number(tag.getAttribute('data-tag'))
      const [hx, hy] = spot(container.querySelectorAll('[data-rider]')[i]!)
      const [tx, ty] = spot(tag)
      expect(tx).toBeCloseTo(hx!, 1)
      expect(ty! - hy!).toBeGreaterThan(20)
      expect(ty! - hy!).toBeLessThan(50)
    }
  })

  it('stacks the tags yours on top, then the week’s best down, and lifts the one pointed at', () => {
    const riders = [
      { ...rider, tag: { name: 'You' } },
      { id: 'friend-jo', label: 'Jo', lapS: 10, friend: true, tag: { name: 'Jo' } },
      { id: 'friend-sam', label: 'Sam', lapS: 11, friend: true, tag: { name: 'Sam' } },
    ]
    render(<Velodrome riders={riders} hog={hog} head={<circle />} />)
    const stack = () => screen.getAllByTestId('velodrome-tag').map((t) => t.textContent)
    expect(stack()).toEqual(['Sam', 'Jo', 'You'])
    fireEvent.pointerOver(screen.getAllByTestId('velodrome-friend')[1]!.querySelector('circle')!)
    expect(stack()).toEqual(['Jo', 'You', 'Sam'])
  })
})
