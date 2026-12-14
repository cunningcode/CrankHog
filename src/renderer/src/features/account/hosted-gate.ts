// The iPhone app needs a CrankHog account (Hosted): with none, the sign-in
// (HostedGate.tsx) stands in place of the app. Each profile signs in on its
// own, so it's the open profile's sign-in that counts. The Mac and web apps
// never gate, and nor does a build without a cloud project.
import { rideHold, type RideHold } from '@core/web/stale-build'
import { useCloud } from '../../cloud/runtime'
import { isNative } from '../../platform/native'
import { webCloudConfig, webSessionKept } from '../../platform/web-cloud'
import { useRide } from '../../stores/ride'

export interface GateFacts {
  /** The iPhone app. */
  iphone: boolean
  /** The build carries a cloud project. */
  cloud: boolean
  /** The cloud says this profile is signed in. */
  signedIn: boolean
  /** This profile keeps a sign-in on the device, reachable or not (web-cloud.ts `webSessionKept`). */
  sessionKept: boolean
  /** A ride being recorded or saved, or an FTP test's result waiting for the rider. */
  hold: RideHold | null
}

/**
 * Whether the sign-in stands in place of the app. Only for want of a sign-in: a phone that's offline keeps its sign-in
 * (and an access token it can't refresh just now doesn't lose it), so it's never gated for that, and never over a ride.
 */
export function hostedGateShows(f: GateFacts): boolean {
  // the Mac and web apps work signed out; a build with no cloud project has nothing to sign in to, so it fails open
  if (!f.iphone || !f.cloud) return false
  if (f.signedIn || f.sessionKept) return false
  // a sign-in lost mid-ride waits for the ride to be saved and its FTP kept or skipped
  return f.hold === null
}

/** The open profile keeps a sign-in on this iPhone, whether or not the account could be reached just now. */
export function useSessionKept(): boolean {
  // read again on every change to the cloud's status: a sign-in, a sign-out, a refusal and a refresh each send one
  useCloud((s) => s.status)
  return isNative() && webSessionKept()
}

export function useHostedGate(): boolean {
  const signedIn = useCloud((s) => s.status.signedIn)
  const kept = useSessionKept()
  const hold = useRide((s) => rideHold(s))
  return hostedGateShows({ iphone: isNative(), cloud: webCloudConfig() !== null, signedIn, sessionKept: kept, hold })
}
