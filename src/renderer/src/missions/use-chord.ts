import { useEffect } from 'react'
import { ChordHold, type ChordKey } from '@core/missions/hoarfrost'
import { onShifterPress, onShifterRelease } from '../runtime/shifter'
import { askForHoarfrost, missionsShown } from './hoarfrost'

/** The other way in, while no ride records: a shifter's Easier and Harder (or the ↑ and ↓ keys) held together for two seconds. */
export function useHoarfrostChord(on: boolean): void {
  useEffect(() => {
    if (!on || !missionsShown()) return
    const chord = new ChordHold()
    const check = () => {
      if (chord.poll(performance.now())) askForHoarfrost()
    }
    const keyOf = (k: string): ChordKey | null => (k === 'ArrowUp' ? 'up' : k === 'ArrowDown' ? 'down' : null)
    const keyDown = (e: KeyboardEvent) => {
      const k = keyOf(e.key)
      if (k) chord.down(k, performance.now())
    }
    const keyUp = (e: KeyboardEvent) => {
      const k = keyOf(e.key)
      if (k) chord.up(k)
    }
    const offPress = onShifterPress((p) => p.direction && chord.down(p.direction, performance.now()))
    const offRelease = onShifterRelease((p) => p.direction && chord.up(p.direction))
    const blur = () => chord.reset()
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    window.addEventListener('blur', blur)
    const id = setInterval(check, 100)
    return () => {
      offPress()
      offRelease()
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
      window.removeEventListener('blur', blur)
      clearInterval(id)
    }
  }, [on])
}
