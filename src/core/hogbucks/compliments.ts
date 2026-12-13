// The coach compliment from the watch tray (core/hogbucks/tray.ts): the
// rider's own coach says something nice about them and names the friend who
// paid for it. Canned lines, never AI, said in the coach's voice. The friend's
// name goes through the word filter, and the line through the self-harm
// guardrail (core/persona/guardrails.ts), as every coach line does.
import { cleanText } from '../community/filter'
import { violatesGuardrails } from '../persona/guardrails'

const LINES: readonly string[] = [
  '{name} says you’re riding beautifully today. They paid me to say it, but I’d have said it anyway.',
  'A word from {name}: that pedal stroke is a thing of beauty.',
  '{name} wants you to know you look strong out there. I agree.',
  'Message from {name}: you make this look easy. Keep it up.',
  '{name} thinks you’re the smoothest rider they know. Don’t let it go to your head.',
  'Compliment incoming from {name}: legs like pistons, form like a pro.',
  '{name} says they’re proud of you for showing up today. So am I.',
  '{name} is watching and says you’re crushing it.',
]

/** The friend's name as the coach says it: through the word filter, kept short, "A friend" when there's nothing left. */
export function complimentName(name: string | null | undefined): string {
  const clean = cleanText((name ?? '').trim()).slice(0, 40).trim()
  return clean || 'A friend'
}

/** A small, steady hash of a send's id, so every screen picks the same line for it. */
function pick(id: string, n: number): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return (h >>> 0) % n
}

/** The compliment for a send (by its id), naming the friend who sent it. Never a line the guardrail stops. */
export function complimentLine(sendId: string, name: string | null | undefined): string {
  const who = complimentName(name)
  const start = pick(sendId, LINES.length)
  for (let k = 0; k < LINES.length; k++) {
    const line = LINES[(start + k) % LINES.length]!.replace('{name}', who)
    if (!violatesGuardrails(line)) return line
  }
  return 'A friend says you’re doing great.'
}

/** Every compliment line, for tests. */
export const COMPLIMENT_LINES = LINES
