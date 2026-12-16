import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_ALERTS, NO_RIDE_TEXTS } from '@core/community/ride-texts'
import { cloudStore } from '../../cloud/runtime'
import { community as client } from '../../community/client'
import * as alerts from '../../community/friend-alerts'
import { RideTextsSection } from './RideTextsSection'

const TEXTS = { ...NO_ALERTS, texts: true }
const KEY = 'B' + 'x'.repeat(86)

const CLOUD = cloudStore.getState()

beforeEach(() => {
  cloudStore.setState({ ...CLOUD, status: { ...CLOUD.status, available: true, signedIn: true } })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  cloudStore.setState(CLOUD, true)
})

describe('RideTextsSection', () => {
  it('isn’t shown where this device can’t be told and the server sends no texts', async () => {
    vi.spyOn(alerts, 'alertWay').mockReturnValue('web')
    const asked = vi.spyOn(client, 'rideTextsAvailable').mockResolvedValue(NO_ALERTS)
    vi.spyOn(client, 'rideTexts').mockResolvedValue(NO_RIDE_TEXTS)
    render(<RideTextsSection />)
    await waitFor(() => expect(asked).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByText('Alerts when friends ride')).toBeNull()
  })

  it('turns notifications on for this device without any texts', async () => {
    vi.spyOn(alerts, 'alertWay').mockReturnValue('web')
    vi.spyOn(alerts, 'alertsOn').mockResolvedValue(false)
    const on = vi.spyOn(alerts, 'turnAlertsOn').mockResolvedValue(undefined)
    vi.spyOn(client, 'rideTextsAvailable').mockResolvedValue({ ...NO_ALERTS, webPushKey: KEY })
    vi.spyOn(client, 'rideTexts').mockResolvedValue(NO_RIDE_TEXTS)
    render(<RideTextsSection />)
    await screen.findByText('Alerts when friends ride')
    expect(screen.queryByLabelText('Mobile number')).toBeNull()
    fireEvent.click(screen.getAllByRole('switch')[0]!)
    await waitFor(() => expect(on).toHaveBeenCalledWith('web', KEY))
  })

  it('texts a code to the number written in full, then checks it', async () => {
    vi.spyOn(alerts, 'alertWay').mockReturnValue('none')
    vi.spyOn(client, 'rideTextsAvailable').mockResolvedValue(TEXTS)
    vi.spyOn(client, 'rideTexts').mockResolvedValue(NO_RIDE_TEXTS)
    const code = vi.spyOn(client, 'rideTextsCode').mockResolvedValue(undefined)
    const verify = vi.spyOn(client, 'rideTextsVerify').mockResolvedValue({ ...NO_RIDE_TEXTS, phoneEnd: '5678', verified: true, on: true })
    render(<RideTextsSection />)
    await screen.findByText('Alerts when friends ride')
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '(555) 234-5678' } })
    fireEvent.click(screen.getByText('Text me a code'))
    await waitFor(() => expect(code).toHaveBeenCalledWith('+15552345678'))
    fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '042137' } })
    fireEvent.click(screen.getByText('Check'))
    await waitFor(() => expect(verify).toHaveBeenCalled())
    expect(verify.mock.calls[0]![0]).toBe('042137')
    expect(await screen.findByText('To the number ending 5678.')).toBeTruthy()
  })

  it('says what the server refused', async () => {
    vi.spyOn(alerts, 'alertWay').mockReturnValue('none')
    vi.spyOn(client, 'rideTextsAvailable').mockResolvedValue(TEXTS)
    vi.spyOn(client, 'rideTexts').mockResolvedValue(NO_RIDE_TEXTS)
    vi.spyOn(client, 'rideTextsCode').mockRejectedValue(new Error('That’s five codes today. Try again tomorrow.'))
    render(<RideTextsSection />)
    fireEvent.change(await screen.findByLabelText('Mobile number'), { target: { value: '5552345678' } })
    fireEvent.click(screen.getByText('Text me a code'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/five codes/)
  })
})
