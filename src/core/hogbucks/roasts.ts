// Hogbucks: the coach roast. A rider pays for their coach to roast a friend in
// the middle of the friend's next ride (hogbucks_roast). Only the number of one
// of these canned lines and the coach's id go through the database, so nothing
// anyone typed reaches the friend; the friend's app says it with the payer's
// name, as the database has it (word-filtered on the way in like every name).
// Every line is held to the self-harm guardrail by a test, as every coach line
// is. Lines are numbered by place: add new ones at the end, never reorder or
// remove one (a roast waiting in the database names its line by number).
import { violatesGuardrails } from '../persona/guardrails'

export const ROASTS: readonly string[] = [
  '{from} paid good Hogbucks for this, so here goes: your pedal stroke looks like someone stirring cold porridge.',
  'Message from {from}: they have seen faster things than you. Glaciers, mostly.',
  '{from} wants you to know your power numbers are giving warm-up energy. It is not the warm-up.',
  'This one is from {from}. Your cadence just filed a missing persons report.',
  '{from} bought this roast, so: I have seen more watts come out of a phone charger.',
  'Paid for by {from}: you ride like the trainer owes you money and you are scared to ask for it back.',
  '{from} says hello. They also say your sprint is a rumour nobody has confirmed.',
  'Courtesy of {from}: the hog is lapping you, and the hog is on a lunch break.',
  '{from} spent Hogbucks to tell you this. Pedal like you mean it, or at least like you have met a bicycle before.',
  'A word from {from}: that is not a tempo effort. That is a tour of the scenery.',
  '{from} wants me to say your FTP is short for Fairly Tepid Performance.',
  'From {from}, with love: I have seen livelier rides on a merry-go-round.',
  '{from} paid me to roast you, and honestly the ride is doing half the work for me.',
  'Delivered on behalf of {from}: your heart rate is the only thing in this room working hard.',
  '{from} says the sofa called. It wants its rider back.',
  'This roast was bought by {from}: your intervals have the intensity of a library on a Sunday.',
  '{from} would like to remind you that coasting is not a training zone.',
  'Special delivery from {from}: if effort were Hogbucks, you would be in the red.',
  '{from} paid for this, so listen up: the shopping cart rider is faster, and one of its wheels squeaks.',
  'Roast from {from}: you are not slow. You are just giving everyone else a head start. Every ride.',
  '{from} wants to know if you are training or just visiting.',
  'Paid in full by {from}: your legs look like they are reading the terms and conditions before every stroke.',
  '{from} says nice outfit. Shame about the watts.',
  'From {from}: Sir Loin asked me to tell you he is embarrassed to share a road with you.',
]

/** A roast's words for its number and the rider who paid; null for a number this build doesn't have (a newer app's line). */
export function roastText(line: number, from: string): string | null {
  const t = Number.isInteger(line) && line >= 0 ? ROASTS[line] : undefined
  if (!t) return null
  const text = t.replaceAll('{from}', from.trim() || 'A friend')
  // the one guardrail, held on the way out too
  return violatesGuardrails(text) ? null : text
}

/** A line to send, picked by `r` (0..1). */
export const pickRoast = (r: number): number => Math.min(ROASTS.length - 1, Math.max(0, Math.floor(r * ROASTS.length)))
