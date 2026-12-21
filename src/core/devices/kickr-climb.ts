// The Wahoo KICKR CLIMB tilts the front of the bike. It pairs with the KICKR
// itself (hold the CLIMB's centre button, then hold its remote by the trainer),
// and the KICKR passes on the grade an app sends it. An app never connects to
// it, but its name starts with "KICKR", so it can turn up in the trainer list.

/** Whether a Bluetooth name is a KICKR CLIMB's, not a trainer's. */
export const isKickrClimb = (name: string | null | undefined): boolean => /^\s*(wahoo\s+)?kickr\s*climb\b/i.test(name ?? '')

/** Said when a rider picks the CLIMB as their trainer. */
export const CLIMB_NOT_A_TRAINER = 'The KICKR CLIMB pairs with your KICKR, not with CrankHog. Pair the KICKR here instead.'
