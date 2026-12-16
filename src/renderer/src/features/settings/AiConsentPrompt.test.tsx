import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { aiConsent, aiConsentKey, setAiConsent } from '../../ai/cloud-consent'
import { db } from '../../db/db'
import { aiConsentFor, setAiConsentAccount } from '../../platform/ai-consent'
import { rideStore } from '../../stores/ride'
import { AiConsentPrompt } from './AiConsentPrompt'

beforeEach(async () => {
  await db().kv.clear()
  setAiConsentAccount(() => 'user-a')
})

afterEach(() => {
  cleanup()
  rideStore.setState({ active: false })
  setAiConsentAccount(() => null)
})

describe('the AI consent question (App Review 5.1.2(i))', () => {
  it('names the provider and keeps the yes for the account that gave it', async () => {
    render(<AiConsentPrompt />)
    const answer = aiConsentFor('anthropic', { ask: true })
    expect((await screen.findByTestId('ai-consent')).textContent).toContain('Never your name')
    expect(screen.getByText('Send your training data to Anthropic?')).toBeTruthy()
    fireEvent.click(screen.getByTestId('ai-consent-yes'))
    expect(await answer).toBe(true)
    expect(await aiConsent('anthropic', 'user-a')).toBe(true)
    expect((await db().kv.get(aiConsentKey('anthropic')))?.value).toMatchObject({ user: 'user-a' })
  })

  it('names Anthropic for AI set up by CrankHog, under CrankHog’s account, and keeps that yes on its own', async () => {
    render(<AiConsentPrompt />)
    const answer = aiConsentFor('crankhog', { ask: true })
    await screen.findByTestId('ai-consent')
    expect(screen.getByText('Send your training data to Anthropic?')).toBeTruthy()
    expect(document.body.textContent).toMatch(/which runs the AI CrankHog set up for you, under CrankHog’s account/)
    expect(document.body.textContent).not.toMatch(/your own API key/)
    fireEvent.click(screen.getByTestId('ai-consent-yes'))
    expect(await answer).toBe(true)
    expect(await aiConsent('crankhog', 'user-a')).toBe(true)
    // a yes for CrankHog's AI is no yes for the rider's own Anthropic key, nor the other way round
    expect(await aiConsent('anthropic', 'user-a')).toBe(false)
  })

  it('keeps nothing for Not now, and asks again next time', async () => {
    render(<AiConsentPrompt />)
    const first = aiConsentFor('openai', { ask: true })
    fireEvent.click(await screen.findByTestId('ai-consent-no'))
    expect(await first).toBe(false)
    expect(await aiConsent('openai', 'user-a')).toBe(false)
    void aiConsentFor('openai', { ask: true })
    expect(await screen.findByTestId('ai-consent')).toBeTruthy()
  })

  it('keeps nothing, and sends nothing, when another tab switched accounts while the question was open', async () => {
    render(<AiConsentPrompt />)
    const answer = aiConsentFor('anthropic', { ask: true })
    await screen.findByTestId('ai-consent')
    // in another tab, the rider signs out and someone else signs in: this tab's account follows
    setAiConsentAccount(() => 'user-b')
    fireEvent.click(screen.getByTestId('ai-consent-yes'))
    expect(await answer).toBe(false)
    expect(await db().kv.get(aiConsentKey('anthropic'))).toBeUndefined()
  })

  it('never comes up during a ride: the call just doesn’t go', async () => {
    rideStore.setState({ active: true })
    render(<AiConsentPrompt />)
    expect(await aiConsentFor('anthropic', { ask: true })).toBe(false)
    expect(screen.queryByTestId('ai-consent')).toBeNull()
  })

  it('never lets one account’s yes send another’s data, whatever the sync has got to', async () => {
    render(<AiConsentPrompt />)
    await setAiConsent('anthropic', 'user-a')
    expect(await aiConsentFor('anthropic', { ask: false })).toBe(true)
    // another rider signs in on this device before the first sync pass has dropped the old answers
    setAiConsentAccount(() => 'user-b')
    expect(await aiConsentFor('anthropic', { ask: false })).toBe(false)
    expect(await aiConsent('anthropic', 'user-b')).toBe(false)
    // and a withdrawal is no for everyone
    await setAiConsent('anthropic', null)
    setAiConsentAccount(() => 'user-a')
    expect(await aiConsentFor('anthropic', { ask: false })).toBe(false)
  })
})
