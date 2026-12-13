import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RoadChoice } from '@core/hogbucks/road'

// Turning road packs on and off: the shop dialog's switch and Settings → Journeys → Your road.
let choice: RoadChoice = { weather: null, on: [] }
const setRoadPack = vi.fn(async (id: string, on: boolean) => {
  const { withRoadPack } = await import('@core/hogbucks/road')
  choice = withRoadPack(choice, id, on)
})
vi.mock('../../hogbucks/road', () => ({ useRoadChoice: () => choice, setRoadPack: (id: string, on: boolean) => setRoadPack(id, on) }))

const { hogbucksStore } = await import('../../hogbucks/store')
const { UseOnRides, YourRoadSection } = await import('./YourRoad')
const own = (...items: string[]) => hogbucksStore.setState({ owned: items.map((item) => ({ item, uses: 0, until: null })) })

afterEach(() => {
  cleanup()
  setRoadPack.mockClear()
  choice = { weather: null, on: [] }
})

describe('Your road', () => {
  it('is left out of Settings until the rider owns a road pack', () => {
    own('kit-googly')
    const { container } = render(<YourRoadSection />)
    expect(container.innerHTML).toBe('')
  })

  it('lists the owned packs: the weather as one choice, the rest as switches', () => {
    own('road-snow', 'road-fog', 'road-moon', 'road-crowd')
    choice = { weather: 'road-fog', on: ['road-moon'] }
    render(<YourRoadSection />)
    const weather = screen.getByTestId('road-weather') as HTMLSelectElement
    expect(weather.value).toBe('road-fog')
    expect([...weather.options].map((o) => o.text)).toEqual(['The ride’s own', 'Snow', 'Fog'])
    fireEvent.change(weather, { target: { value: 'road-snow' } })
    expect(setRoadPack).toHaveBeenCalledWith('road-snow', true)
    fireEvent.change(weather, { target: { value: '' } })
    expect(setRoadPack).toHaveBeenLastCalledWith('road-fog', false)
    expect(screen.getByText('Moon surface')).toBeTruthy()
    expect(screen.getByText('Crowds on the climbs')).toBeTruthy()
    expect(screen.queryByText('Mariachi band')).toBeNull()
    expect(screen.getAllByRole('switch')).toHaveLength(2)
  })

  it('says in the shop that one weather turns the other off, and that it is only the rider’s screen', () => {
    choice = { weather: 'road-rain', on: [] }
    render(<UseOnRides id="road-snow" />)
    expect(screen.getByTestId('road-use').textContent).toContain('this turns Rain off')
    expect(screen.getByTestId('road-use').textContent).toContain('never the grade, the trainer or your speed')
    fireEvent.click(screen.getByRole('switch'))
    expect(setRoadPack).toHaveBeenCalledWith('road-snow', true)
  })
})
