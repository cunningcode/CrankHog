// Whether this build shows the bike fund (src/core/support/bike-fund.ts): every
// place it appears asks here. The iPhone app leaves it out: App Review reads tip
// links to the developer as payments for the app, which guideline 3.1.1 allows
// only through in-app purchase. The Mac and web apps keep it.
import { hasBikeFund } from '@core/support/bike-fund'
import { isNative } from '../../platform/native'

export const bikeFundShown = (): boolean => !isNative() && hasBikeFund()
