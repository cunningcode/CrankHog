import { afterEach, describe, expect, it } from 'vitest'
import { startRelabel, stopRelabel } from './relabel'

describe('the secret mode’s labels', () => {
  afterEach(() => {
    stopRelabel()
    document.body.replaceChildren()
  })

  it('rewrites a whole label, never a piece of a line or anything marked to be left, and puts it back', () => {
    const line = document.createElement('p')
    line.append('2', ' ', 'ride', 's')
    const label = document.createElement('p')
    label.append('Ride')
    const face = document.createElement('p')
    face.dataset.rotSkip = ''
    face.append('You')
    document.body.append(line, label, face)
    startRelabel()
    expect([line, label, face].map((e) => e.textContent)).toEqual(['2 rides', 'LOCK IN', 'You'])
    stopRelabel()
    expect(label.textContent).toBe('Ride')
  })
})
