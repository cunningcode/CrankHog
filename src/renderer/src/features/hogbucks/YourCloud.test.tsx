import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SkyChoice } from '@core/hogbucks/sky'

// Your ride in the sky: the shop dialog's switch and Settings → Community's section.
let choice: SkyChoice = { ride: null, entrance: null }
const setSkyItem = vi.fn(async (id: string, on: boolean) => {
  const { withSkyItem } = await import('@core/hogbucks/sky')
  choice = withSkyItem(choice, id, on)
})
vi.mock('../../hogbucks/sky', () => ({ useSkyChoice: () => choice, setSkyItem: (id: string, on: boolean) => setSkyItem(id, on) }))

const { hogbucksStore } = await import('../../hogbucks/store')
const { UseInSky, YourCloudSection } = await import('./YourCloud')
const own = (...items: string[]) => hogbucksStore.setState({ owned: items.map((item) => ({ item, uses: 0, until: null })) })

afterEach(() => {
  cleanup()
  setSkyItem.mockClear()
  choice = { ride: null, entrance: null }
})

describe('Your ride in the sky', () => {
  it('is left out of Settings until the rider owns a ride or an entrance', () => {
    own('road-snow')
    const { container } = render(<YourCloudSection />)
    expect(container.innerHTML).toBe('')
  })

  it('offers the owned rides and entrances, one of each, with a plain cloud and floating in as the none', () => {
    own('cloud-blimp', 'cloud-ufo', 'entrance-rocket')
    choice = { ride: 'cloud-ufo', entrance: null }
    render(<YourCloudSection />)
    const ride = screen.getByTestId('sky-ride') as HTMLSelectElement
    expect(ride.value).toBe('cloud-ufo')
    expect([...ride.options].map((o) => o.text)).toEqual(['A plain cloud', 'Blimp', 'UFO'])
    fireEvent.change(ride, { target: { value: 'cloud-blimp' } })
    expect(setSkyItem).toHaveBeenCalledWith('cloud-blimp', true)
    fireEvent.change(ride, { target: { value: '' } })
    expect(setSkyItem).toHaveBeenLastCalledWith('cloud-ufo', false)
    const entrance = screen.getByTestId('sky-entrance') as HTMLSelectElement
    expect([...entrance.options].map((o) => o.text)).toEqual(['Floating in', 'Rocket entrance'])
  })

  it('says in the shop that one ride puts the other away, and that everyone sees it', () => {
    choice = { ride: 'cloud-tub', entrance: null }
    render(<UseInSky id="cloud-throne" />)
    expect(screen.getByTestId('sky-use').textContent).toContain('this puts away your Hot tub')
    expect(screen.getByTestId('sky-use').textContent).toContain('Everyone sees it')
    fireEvent.click(screen.getByRole('switch'))
    expect(setSkyItem).toHaveBeenCalledWith('cloud-throne', true)
  })

  it('calls an entrance’s switch Arrive this way', () => {
    render(<UseInSky id="entrance-rainbow" />)
    expect(screen.getByText('Arrive this way')).toBeTruthy()
  })
})
