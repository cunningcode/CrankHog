import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

let phone = false
let here = false
vi.mock('@game/core', () => ({
  get GAME_HERE() {
    return here
  },
}))
vi.mock('../../platform/native', () => ({ isNative: () => phone }))
vi.mock('@tanstack/react-router', () => ({ Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a> }))
const { HomeHoggeymon } = await import('./HomeHoggeymon')

afterEach(cleanup)

describe('Hoggeymon on Home', () => {
  it('says it is coming soon and leads to its front door', () => {
    phone = false
    render(<HomeHoggeymon />)
    expect(screen.getByText('Coming soon')).toBeTruthy()
    expect(screen.getByRole('link').getAttribute('href')).toBe('/pokehog')
  })

  it('no longer says so in a build that has the game', () => {
    phone = false
    here = true
    render(<HomeHoggeymon />)
    here = false
    expect(screen.queryByText('Coming soon')).toBeNull()
  })

  it('is left out of the iPhone app', () => {
    phone = true
    const { container } = render(<HomeHoggeymon />)
    expect(container.innerHTML).toBe('')
  })
})
