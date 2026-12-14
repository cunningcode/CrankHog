// The iPhone app's Info.plist must explain every protected resource the web
// layer can reach, or iOS kills the app the moment it's touched. App Review
// found the first one: "Add a photo" offers Take Photo, which opens the camera.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const plistPath = join(import.meta.dirname, '../../ios/App/App/Info.plist')

/** The plist as JSON (plutil on macOS), or a plain-text fallback elsewhere. */
function keys(): Record<string, unknown> | string {
  try {
    return JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', plistPath], { encoding: 'utf8' })) as Record<string, unknown>
  } catch {
    return readFileSync(plistPath, 'utf8')
  }
}

describe('iOS Info.plist', () => {
  it.each(['NSBluetoothAlwaysUsageDescription', 'NSCameraUsageDescription'])('explains %s', (key) => {
    const p = keys()
    if (typeof p === 'string') expect(p).toContain(`<key>${key}</key>`)
    else expect(String(p[key] ?? '').length).toBeGreaterThan(20)
  })
})

// The privacy manifest says what App Store Connect's App Privacy answers say (docs/IOS.md): change both together.
const manifestPath = join(import.meta.dirname, '../../ios/App/App/PrivacyInfo.xcprivacy')
const APP_FUNCTIONALITY = ['EmailAddress', 'Name', 'Fitness', 'Health', 'PreciseLocation', 'PhotosorVideos', 'OtherUserContent', 'UserID']

describe('iOS privacy manifest', () => {
  it('declares the nine data types the account keeps, linked to the rider and never for tracking', () => {
    let manifest: { NSPrivacyTracking: boolean; NSPrivacyCollectedDataTypes: { NSPrivacyCollectedDataType: string; NSPrivacyCollectedDataTypeLinked: boolean; NSPrivacyCollectedDataTypeTracking: boolean; NSPrivacyCollectedDataTypePurposes: string[] }[]; NSPrivacyAccessedAPITypes: { NSPrivacyAccessedAPIType: string; NSPrivacyAccessedAPITypeReasons: string[] }[] }
    try {
      manifest = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', manifestPath], { encoding: 'utf8' }))
    } catch {
      // no plutil (not a Mac): the keys are there at least
      const text = readFileSync(manifestPath, 'utf8')
      for (const t of [...APP_FUNCTIONALITY, 'ProductInteraction']) expect(text).toContain(`<string>NSPrivacyCollectedDataType${t}</string>`)
      return
    }
    expect(manifest.NSPrivacyTracking).toBe(false)
    const types = manifest.NSPrivacyCollectedDataTypes
    expect(types.map((t) => t.NSPrivacyCollectedDataType).sort()).toEqual([...APP_FUNCTIONALITY, 'ProductInteraction'].map((t) => `NSPrivacyCollectedDataType${t}`).sort())
    for (const t of types) {
      expect(t.NSPrivacyCollectedDataTypeLinked).toBe(true)
      expect(t.NSPrivacyCollectedDataTypeTracking).toBe(false)
      expect(t.NSPrivacyCollectedDataTypePurposes).toEqual([t.NSPrivacyCollectedDataType === 'NSPrivacyCollectedDataTypeProductInteraction' ? 'NSPrivacyCollectedDataTypePurposeAnalytics' : 'NSPrivacyCollectedDataTypePurposeAppFunctionality'])
    }
    expect(manifest.NSPrivacyAccessedAPITypes).toEqual([{ NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] }])
  })
})
