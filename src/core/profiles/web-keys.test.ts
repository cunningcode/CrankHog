import { describe, expect, it } from 'vitest'
import { phoneFilesPlaceFor, phoneFilesRootFor } from './web-keys'
import { DEFAULT_PROFILE_ID } from './registry'

describe('a profile’s folder in the Files app', () => {
  it('is CrankHog inside the app’s own folder for the first profile, and its own folder for any other', () => {
    expect(phoneFilesPlaceFor(DEFAULT_PROFILE_ID, 'Rides')).toBe('Files → On My iPhone → CrankHog → CrankHog → Rides')
    expect(phoneFilesPlaceFor('jo1a2b3c')).toBe('Files → On My iPhone → CrankHog → CrankHog Profiles → jo1a2b3c')
    expect(phoneFilesRootFor('jo1a2b3c')).toBe('CrankHog Profiles/jo1a2b3c')
  })
})
